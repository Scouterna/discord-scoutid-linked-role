/**
 * Reading ScoutID's answer: which claim is the member number, and what the
 * bot does when there is none. A link is keyed by that number, so a wrong read
 * stores a link that matches no participant and never syncs – silently.
 */
import test from "node:test";
import assert from "node:assert/strict";

process.env.DOTENV_CONFIG_QUIET = "true";
process.env.SCOUTID_ISSUER = "https://id.example.test/realms/scoutid/";

const scoutid = await import("../../src/scoutid.js");
const { memberNoFromClaims, nameFromClaims } = scoutid;

const SIMPLESAML = "https://scoutid.se";

test("Keycloak's scoutnet_member_no is the member number", () => {
  assert.equal(
    memberNoFromClaims({
      sub: "0d6c1f9e-5c43-4c1e-9d0b-2f1d3c4b5a69",
      scoutnet_member_no: "3259703",
      preferred_username: "3259703@scoutnet",
    }),
    "3259703",
  );
});

test("a number-valued claim is read as the same string", () => {
  // The link table stores strings; 3259703 and "3259703" must be one link.
  assert.equal(memberNoFromClaims({ scoutnet_member_no: 3259703 }), "3259703");
});

test("on Keycloak, no claim a member could set passes for the number", () => {
  // A link grants the roles of whoever the number belongs to. A local or
  // brokered account that could name itself `3259703@scoutnet`, or set its
  // `profile`, would otherwise link to someone else.
  assert.equal(
    memberNoFromClaims({
      preferred_username: "3259703@scoutnet",
      profile: "3259703",
    }),
    null,
  );
});

test("SimpleSAMLphp's profile claim is its member number, and only there", () => {
  assert.equal(
    memberNoFromClaims({ profile: "3259703" }, SIMPLESAML),
    "3259703",
  );
  assert.equal(
    memberNoFromClaims({ scoutnet_member_no: "3259703" }, SIMPLESAML),
    null,
  );
});

test("nothing that is not all digits passes for a member number", () => {
  // A UUID, a URL or a list stored as a link would match no participant.
  for (const value of [
    "0d6c1f9e-5c43-4c1e-9d0b-2f1d3c4b5a69",
    "https://example.test/u/3259703",
    " 3259703",
    ["3259703"],
    null,
  ]) {
    assert.equal(memberNoFromClaims({ scoutnet_member_no: value }), null);
  }
  assert.equal(memberNoFromClaims({}), null);
});

test("the name comes from given and family name, then name", () => {
  assert.equal(
    nameFromClaims({ given_name: "Sandra", family_name: "Gauffin" }),
    "Sandra Gauffin",
  );
  assert.equal(nameFromClaims({ name: "Sandra Gauffin" }), "Sandra Gauffin");
  // The old code printed "undefined undefined" into the nickname here.
  assert.equal(nameFromClaims({}), null);
});

test("the issuer is read without a trailing slash", () => {
  // Set with one above; discovery and the state row's issuer both build on it.
  assert.equal(scoutid.issuer(), "https://id.example.test/realms/scoutid");
});

/** Stand in for ScoutID: discovery, and userinfo answering `userinfo`. */
function fakeScoutID({ userinfo, discoveredIssuer = scoutid.issuer() }) {
  const base = `${scoutid.issuer()}/protocol/openid-connect`;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith("/.well-known/openid-configuration")) {
      return {
        ok: true,
        json: async () => ({
          issuer: discoveredIssuer,
          authorization_endpoint: `${base}/auth`,
          token_endpoint: `${base}/token`,
          userinfo_endpoint: `${base}/userinfo`,
        }),
      };
    }
    if (u === `${base}/userinfo`) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(userinfo),
      };
    }
    throw new Error(`unexpected fetch: ${u}`);
  };
  scoutid.resetDiscovery();
}

/** An unsigned JWT: getUserData reads its payload and nothing else. */
const idToken = (claims) =>
  `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;

test("userinfo's number wins over the ID token's", async () => {
  fakeScoutID({ userinfo: { sub: "x", scoutnet_member_no: "3259703" } });
  const user = await scoutid.getUserData({
    access_token: "at",
    id_token: idToken({ sub: "x", scoutnet_member_no: "1111111" }),
  });
  assert.equal(user.scoutid, "3259703");
});

test("userinfo and an ID token for different subjects are refused", async () => {
  fakeScoutID({ userinfo: { sub: "x", given_name: "Sandra" } });
  await assert.rejects(
    scoutid.getUserData({
      access_token: "at",
      id_token: idToken({ sub: "y", scoutnet_member_no: "3259703" }),
    }),
    /different subjects/,
  );
});

test("a member number only the ID token carries is still found", async () => {
  // A Keycloak mapper can add a claim to tokens and leave it out of userinfo.
  fakeScoutID({ userinfo: { sub: "x", given_name: "Sandra" } });
  const user = await scoutid.getUserData({
    access_token: "at",
    id_token: idToken({ sub: "x", scoutnet_member_no: "3259703" }),
  });
  assert.equal(user.scoutid, "3259703");
  assert.equal(user.name, "Sandra");
});

test("no member number anywhere stops the linking, naming claims, not values", async () => {
  fakeScoutID({
    userinfo: { sub: "0d6c1f9e", email: "s@example.com" },
  });
  await assert.rejects(
    scoutid.getUserData({ access_token: "at" }),
    (e) =>
      /no ScoutNet member number/.test(e.message) &&
      /email, sub/.test(e.message) &&
      !e.message.includes("s@example.com"),
  );
});

test("discovery naming another issuer is refused", async () => {
  // A mistyped SCOUTID_ISSUER that still serves some provider's document.
  fakeScoutID({
    userinfo: { scoutnet_member_no: "3259703" },
    discoveredIssuer: "https://elsewhere.example.test",
  });
  await assert.rejects(scoutid.getOidcAuthorizationUrl(), /names issuer/);
});

test("a failed discovery is tried again on the next linking", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return { ok: false, status: 503, statusText: "Unavailable" };
  };
  scoutid.resetDiscovery();
  await assert.rejects(scoutid.getOidcAuthorizationUrl(), /503/);
  await assert.rejects(scoutid.getOidcAuthorizationUrl(), /503/);
  assert.equal(calls, 2, "the failure was not cached");
});

test("a discovery document missing an endpoint is refused, not kept", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return {
      ok: true,
      json: async () => ({
        issuer: scoutid.issuer(),
        authorization_endpoint: "https://id.example.test/auth",
      }),
    };
  };
  scoutid.resetDiscovery();
  await assert.rejects(scoutid.getOidcAuthorizationUrl(), /no token_endpoint/);
  await assert.rejects(scoutid.getOidcAuthorizationUrl(), /no token_endpoint/);
  assert.equal(calls, 2);
});

test("linkings at once share one discovery fetch", async () => {
  let calls = 0;
  fakeScoutID({ userinfo: {} });
  const fake = globalThis.fetch;
  globalThis.fetch = (url, opts) => {
    calls += 1;
    return fake(url, opts);
  };
  await Promise.all([
    scoutid.getOidcAuthorizationUrl(),
    scoutid.getOidcAuthorizationUrl(),
    scoutid.getOidcAuthorizationUrl(),
  ]);
  assert.equal(calls, 1);
});
