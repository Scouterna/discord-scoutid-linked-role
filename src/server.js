import express from "express";
import cookieParser from "cookie-parser";

import config from "./config.js";
import * as discord from "./discord.js";
import * as scoutid from "./scoutid.js";
import * as storage from "./storage.js";
import * as scoutnet from "./scoutnet.js";
import * as roles from "./roles.js";
import * as eventlog from "./eventlog.js";
import { handlers } from "./commands.js";
import { updateMetadata, RELINK_PATH } from "./metadata.js";
import { Registry, serveMetrics } from "./metrics.js";
import { startAdoptionMetrics } from "./adoptionmetrics.js";
import {
  getSuccessPageHTML,
  getIncompletePageHTML,
  getNotInServerPageHTML,
  getNoRolesPageHTML,
  getLinkFailedPageHTML,
} from "./templates.js";

/**
 * The HTTP surface: three health routes, the three-legged OAuth flow, and
 * Discord's interactions endpoint.
 *
 * Exported as `app` and listens only as the process entrypoint, so tests can
 * bind their own port and drive the routes exactly as deployed.
 */

const app = express();
app.use(cookieParser(config.COOKIE_SECRET));

// --- Health checks ---
//
// The difference between the three is the point.
//
// `/` is the landing page a human might hit.
//
// `/healthz` is liveness and depends on nothing outside the process. Liveness
// restarts the pod, so hanging it on Table Storage would turn a storage blip
// into every replica restarting at once — a degraded service made into none.
//
// `/readyz` is readiness and does depend on storage, because a pod that cannot
// reach the table answers every interaction with an error, and taking it out of
// the endpoint list is exactly right. Two consequences: with `maxUnavailable: 0`
// a storage outage also blocks rollouts, which is the correct answer to "should
// we deploy into this?"; and `failureThreshold` is what keeps one slow request
// from evicting a healthy pod.

app.get("/", (req, res) => {
  res.send("👋");
});

app.get("/healthz", (req, res) => {
  res.type("text/plain").send("ok");
});

// The probe fires every 10s per pod. The result is cached for slightly less than
// that so a burst of probes cannot become a burst of storage requests, and the
// in-flight promise is shared so a *hung* table does not stack probes on top of
// each other until the pod runs out of sockets.
const READY_CACHE_MS = 5000;
const READY_TIMEOUT_MS = 3000;
let readyCache = { at: 0, ok: false, error: null };
let readyInFlight = null;

// A storage blip fails every probe on every replica, and a line per probe made
// a one-minute Azure hiccup the largest source of error lines in the log. The
// log gets the change of state instead, and a reminder while it lasts, so a
// long outage still shows up in a tail of the last few minutes.
const READY_FAILURE_REMINDER_MS = 5 * 60 * 1000;
let readyLog = { ok: true, at: 0 };

function logReadiness({ ok, error }) {
  const now = Date.now();
  if (ok) {
    if (!readyLog.ok) console.log("Readiness restored: Table Storage answers.");
    readyLog = { ok: true, at: now };
    return;
  }
  if (readyLog.ok || now - readyLog.at >= READY_FAILURE_REMINDER_MS) {
    console.error(`Readiness check failed: ${error}`);
    readyLog = { ok: false, at: now };
  }
}

async function withTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} svarade inte inom ${ms} ms`)),
          ms,
        );
      }),
    ]);
  } finally {
    // Or the timer keeps the event loop alive for its full duration, which at
    // shutdown means the process lingers for no reason.
    clearTimeout(timer);
  }
}

async function isReady() {
  if (Date.now() - readyCache.at < READY_CACHE_MS) return readyCache;
  readyInFlight ??= (async () => {
    try {
      await withTimeout(storage.ping(), READY_TIMEOUT_MS, "Table Storage");
      readyCache = { at: Date.now(), ok: true, error: null };
    } catch (e) {
      readyCache = { at: Date.now(), ok: false, error: e.message };
    }
    logReadiness(readyCache);
    return readyCache;
  })().finally(() => {
    readyInFlight = null;
  });
  return readyInFlight;
}

app.get("/readyz", async (req, res) => {
  const { ok } = await isReady();
  if (ok) {
    res.type("text/plain").send("ready");
    return;
  }
  // The reason goes to the log, not the body: the ingress routes `/` as a
  // prefix, so this route answers the public internet, and Azure's errors carry
  // endpoint names and request ids. A probe only needs the status code.
  res.status(503).type("text/plain").send("storage unreachable");
});

// --- OAuth flow, step 1: redirect to Discord ---

/**
 * A callback whose state does not match the cookie. Almost always a member, not
 * a fault: an older tab finishing after a newer linking has replaced the cookie,
 * or a link left open past its five minutes. The member gets the "expired" page
 * either way, so this is an info line, worded so it does not read as an error
 * in the pod log. An error-panel filter counts any line naming errors, and these
 * came in bursts beside the linkings that did succeed.
 */
const STALE_STATE_LOG =
  "OAuth state does not match the cookie: an older tab or an expired link.";

app.get("/linked-role", async (req, res) => {
  const { url, state } = discord.getOAuthUrl();
  res.cookie("clientState", state, { maxAge: 1000 * 60 * 5, signed: true });
  res.redirect(url);
});

// --- OAuth flow, step 2: Discord callback → redirect to ScoutID ---

app.get("/discord-oauth-callback", async (req, res) => {
  try {
    const { clientState } = req.signedCookies;
    // Both must be present: with neither, `undefined === undefined` would let a
    // request carrying someone else's code through, and link this browser's
    // ScoutID to the Discord account that code belongs to.
    if (!clientState || clientState !== req.query["state"]) {
      console.log(STALE_STATE_LOG);
      return res
        .status(403)
        .send(
          getLinkFailedPageHTML({ relinkPath: RELINK_PATH, expired: true }),
        );
    }

    const tokens = await discord.getOAuthTokens(req.query["code"]);
    const { user } = await discord.getUserData(tokens);
    const userId = user.id;
    const discordUsername = user.global_name ?? user.username;

    // An account outside the server stops here, before ScoutID and before its
    // tokens are stored: a link it made could give it nothing.
    if (
      (await discord.isGuildMember(config.DISCORD_GUILD_ID, userId)) === false
    ) {
      eventlog.logLinkRefused({ discordUserId: userId, name: discordUsername });
      return res.send(
        getNotInServerPageHTML({
          discordUsername,
          relinkPath: RELINK_PATH,
          serverName: config.DISCORD_SERVER_NAME,
        }),
      );
    }

    // Before the tokens are stored, so an unreachable ScoutID leaves nothing.
    const { state, codeVerifier, url } =
      await scoutid.getOidcAuthorizationUrl();

    await storage.storeDiscordTokens(userId, {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: Date.now() + tokens.expires_in * 1000,
    });

    res.cookie("clientState", state, { maxAge: 1000 * 60 * 5, signed: true });
    // The username rides along so a linking from the wrong account can name
    // the account on the page — see getNotInServerPageHTML. The issuer rides
    // along so a linking that spans a switch of ScoutID is told to start over.
    await storage.storeStateData(state, {
      discordUserId: userId,
      discordUsername,
      codeVerifier,
      issuer: scoutid.issuer(),
    });
    res.redirect(url);
  } catch (e) {
    console.error(e);
    res
      .status(500)
      .send(getLinkFailedPageHTML({ relinkPath: RELINK_PATH, expired: false }));
  }
});

// --- OAuth flow, step 3: ScoutID callback → link, roles, nickname ---

/**
 * Which page a completed callback lands on. The same facts decide the event-log
 * line, and that is the point: the page used to look at `metadataFailed` alone,
 * so a linking the log reported as "inga roller — kontot är inte med i servern"
 * showed the member a success page. A participant linked five times on
 * 2026-09-26 from an account outside the server and was told it worked each time.
 *
 * In order, because the first that applies is the one worth telling:
 *
 *   not-in-server  every write 404'd — nothing else matters until the right
 *                  account links, so this outranks a failed metadata push.
 *                  The membership check before the link is stored makes this
 *                  rare: it needs the member to leave in between
 *   no-roles       nothing granted, for any other reason
 *   incomplete     roles granted, but Discord holds no `verified`
 *   linked         everything the member came for
 */
export function outcomeOf({ granted, grantStatus, metadataFailed }) {
  if (grantStatus === 404) return "not-in-server";
  if (granted.length === 0) return "no-roles";
  if (metadataFailed) return "incomplete";
  return "linked";
}

app.get("/scoutid-oauth-callback", async (req, res) => {
  const failed = (status, expired) =>
    res
      .status(status)
      .send(getLinkFailedPageHTML({ relinkPath: RELINK_PATH, expired }));
  try {
    const state = req.query["state"];
    // Null once the ten-minute state has expired, or for a state never issued.
    // Destructuring it unchecked answered a bare 500, six times in four days.
    const stateData = await storage.getStateData(state);
    if (!stateData) {
      console.error("OAuth state missing or expired.");
      return failed(400, true);
    }
    const { discordUserId, discordUsername, codeVerifier } = stateData;

    const { clientState } = req.signedCookies;
    if (clientState !== state) {
      console.log(STALE_STATE_LOG);
      return failed(403, true);
    }

    // Only the ScoutID that issued the code redeems it, so a linking that spans
    // a switch of SCOUTID_ISSUER is sent to start over instead of failing at the
    // token exchange. A row without an issuer was written by a version that
    // knew only the default, and is let through.
    if (stateData.issuer && stateData.issuer !== scoutid.issuer()) {
      console.log(
        `OAuth state from ScoutID ${stateData.issuer}, now linking against ${scoutid.issuer()}; asked to start over.`,
      );
      return failed(409, false);
    }

    // ScoutID's tokens are deliberately not stored: the access token expires
    // within the hour, nothing refreshes it, and the one thing this flow needs
    // from ScoutID — the scoutid itself — is read here from a token seconds old.
    const tokens = await scoutid.getOidcTokens({
      code: req.query["code"],
      codeVerifier,
    });
    const scoutIDUser = await scoutid.getUserData(tokens);

    // Checked again before anything is stored: the Discord step already checked,
    // but the member may have left since, and a link for an account outside the
    // server only produces a 404 on every sync.
    const member = await discord.findGuildMember(
      config.DISCORD_GUILD_ID,
      discordUserId,
    );
    if (member === false) {
      eventlog.logLinkRefused({
        discordUserId,
        name: discordUsername,
        scoutId: scoutIDUser.scoutid,
      });
      return res.send(
        getNotInServerPageHTML({
          discordUsername,
          relinkPath: RELINK_PATH,
          serverName: config.DISCORD_SERVER_NAME,
        }),
      );
    }

    console.log(`Linked Discord user ${discordUserId}`);

    await storage.setLinkedScoutIDUserId(discordUserId, scoutIDUser.scoutid);

    // The metadata push is caught, and everything below runs without it. What
    // must not happen is claiming success: with no `verified` stored, Discord
    // evaluates the Scout requirement as unmet and grants nothing, so the member
    // has to come back — which is what the incomplete page says.
    let metadataFailed = false;
    try {
      await updateMetadata(discordUserId, { skipIfCurrent: true });
    } catch (e) {
      metadataFailed = true;
      console.error(
        `Could not push metadata for ${discordUserId}, linking continues:`,
        e.message,
      );
    }

    // `allowIncomplete`: this path only adds roles, so a ScoutNet outage must
    // not fail a verification that otherwise succeeded. The member gets the
    // Scout marker now and the rest at the next sync.
    let assignedRoles = [];
    let grantProblem = null;
    let grantStatus = null;
    try {
      const desiredRoles = await roles.getDesiredRoles(scoutIDUser.scoutid, {
        allowIncomplete: true,
      });
      if (desiredRoles.length > 0) {
        ({
          granted: assignedRoles,
          problem: grantProblem,
          status: grantStatus,
        } = await roles.grantRoles(discordUserId, desiredRoles, {
          heldRoleIds: new Set(member?.roles ?? []),
        }));
      }
    } catch (e) {
      console.error(`Error assigning roles for ${discordUserId}:`, e.message);
    }

    // An override names the member even when ScoutID gave no name.
    const nickname =
      scoutnet.nameOverride(scoutIDUser.scoutid) ?? scoutIDUser.name;
    if (nickname) {
      const suffix = await roles.getNicknameSuffix(scoutIDUser.scoutid, {
        allowIncomplete: true,
      });
      await roles.setNickname(discordUserId, nickname, suffix);
    }

    // Nothing granted — say why, in the line someone reads two hours later.
    // Two sources, in this order: ScoutNet explains a member there was nothing
    // to give, and `explainMissingRoles` returns null for a live, mapped one —
    // then the writes themselves explain it, from the statuses they saw.
    //
    // The old fallback asked "finns de i servern?" for every such case. On
    // 2026-09-21 that was answered fifteen times by someone whose roles all
    // existed and who was not herself in the server, on an account she had
    // linked from by mistake — the one question the line could not raise.
    const reason =
      assignedRoles.length === 0
        ? ((await roles.explainMissingRoles(scoutIDUser.scoutid)) ??
          grantProblem ??
          "rollerna kunde inte delas ut")
        : null;

    eventlog.logLinked({
      discordUserId,
      scoutId: scoutIDUser.scoutid,
      name: scoutIDUser.name,
      roles: assignedRoles,
      reason,
      metadataFailed,
    });

    const outcome = outcomeOf({
      granted: assignedRoles,
      grantStatus,
      metadataFailed,
    });
    const page = {
      "not-in-server": () =>
        getNotInServerPageHTML({
          discordUsername,
          relinkPath: RELINK_PATH,
          serverName: config.DISCORD_SERVER_NAME,
        }),
      "no-roles": () =>
        getNoRolesPageHTML({
          scoutnetUnreachable: reason === roles.SCOUTNET_UNREACHABLE,
          eventName: config.SCOUTNET_EVENT_NAME,
        }),
      incomplete: () =>
        getIncompletePageHTML({
          relinkPath: RELINK_PATH,
          scoutRole: config.SCOUTNET_SCOUT_ROLE,
        }),
      linked: () => getSuccessPageHTML(),
    }[outcome];
    res.send(page());
  } catch (e) {
    console.error(e);
    failed(500, false);
  }
});

// --- Discord interactions ---

/**
 * Slash commands acknowledge within Discord's 3-second window and do the real
 * work a moment later. That work outlives the HTTP response, so it is tracked
 * here and awaited at shutdown — otherwise a rollout kills it after the user has
 * been told the command was accepted.
 */
const pendingWork = new Set();

function scheduleBackground(fn, delayMs = 1000) {
  const task = new Promise((resolve) => {
    setTimeout(() => {
      Promise.resolve().then(fn).catch(console.error).finally(resolve);
    }, delayMs);
  });
  pendingWork.add(task);
  // task only ever resolves – fn's rejection is caught inside it – so there is
  // nothing for this chain to catch.
  // eslint-disable-next-line promise/catch-or-return
  task.finally(() => pendingWork.delete(task));
  return task;
}

app.post(
  "/interactions",
  // Raw, not parsed: the signature covers the exact bytes Discord sent, and
  // re-serialising a parsed body would change them.
  express.raw({ type: "application/json" }),
  (req, res) => {
    const rawBody = req.body.toString();
    const verified = discord.verifyInteraction(
      config.DISCORD_PUBLIC_KEY,
      req.headers["x-signature-ed25519"],
      req.headers["x-signature-timestamp"],
      rawBody,
    );
    if (!verified) return res.sendStatus(401);

    const interaction = JSON.parse(rawBody);
    if (interaction.type === 1) return res.json({ type: 1 }); // PING

    const handler =
      interaction.type === 2 ? handlers[interaction.data.name] : null;
    if (!handler) return res.sendStatus(400);

    // Type 5 is "thinking", flag 64 is ephemeral — an audit report must not land
    // in the channel it was run from.
    res.json({ type: 5, data: { flags: 64 } });
    scheduleBackground(() => handler(interaction));
  },
);

export { app };

// --- Entrypoint and graceful shutdown ---
//
// Everything below only happens under `node src/server.js`, which is what the
// Dockerfile's exec-form CMD runs. Importing this module binds no port and
// installs no signal handler.
//
// Kubernetes sends SIGTERM, then SIGKILLs after terminationGracePeriodSeconds
// (60). The preStop hook spends the first 10 of those keeping the pod in service
// while its endpoint removal propagates, so the budget here is ~50s. Node
// installs no default SIGTERM handler and as PID 1 would otherwise ignore the
// signal entirely — this handler is what makes the grace period mean anything.

const isEntrypoint = process.argv[1]?.endsWith("server.js");
const SHUTDOWN_TIMEOUT_MS = 40_000;

let server = null;
let metricsServer = null;
if (isEntrypoint) {
  const port = process.env.PORT || 3000;
  server = app.listen(port, () => console.log(`App listening on port ${port}`));

  // Off unless set. A port of its own, never PORT: the Ingress routes PORT,
  // and adoption per group is not for the public internet.
  if (process.env.METRICS_PORT) {
    const registry = new Registry();
    startAdoptionMetrics(registry);
    metricsServer = serveMetrics(registry, Number(process.env.METRICS_PORT));
  }
}

let shuttingDown = false;

async function drain() {
  // Stop accepting new connections. Idle keep-alives are closed explicitly —
  // server.close() alone waits for them and would stall the whole drain.
  const closed = new Promise((resolve) => server.close(resolve));
  server.closeIdleConnections();
  metricsServer?.close();
  await closed;

  if (pendingWork.size > 0) {
    console.log(`waiting for ${pendingWork.size} background task(s)`);
  }
  await Promise.allSettled([...pendingWork]);

  // Event-log lines are buffered for a few seconds, so they are flushed *after*
  // the background work that produces them — flushing first would miss whatever
  // a slash command logs on its way out.
  await eventlog.flushEventLog().catch(() => {});
}

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, draining`);

  // Backstop: never let a wedged request hold the pod open past the grace
  // period, where it would be SIGKILLed mid-write instead.
  const forceExit = setTimeout(() => {
    console.error(
      `Drain exceeded ${SHUTDOWN_TIMEOUT_MS}ms, exiting with work outstanding`,
    );
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  drain().then(
    () => {
      console.log("drain complete, exiting");
      process.exit(0);
    },
    (e) => {
      console.error("error while draining:", e);
      process.exit(1);
    },
  );
}

if (isEntrypoint) {
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
