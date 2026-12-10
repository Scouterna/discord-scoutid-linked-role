import crypto from "crypto";
import config from "./config.js";

/**
 * ScoutID OIDC client — the identity half of the linking flow.
 *
 * The only thing this flow needs from ScoutID is the person's scoutid, read from
 * a token seconds old. ScoutID's tokens are deliberately not stored: the access
 * token expires within the hour and nothing refreshes it.
 *
 * Which ScoutID is `SCOUTID_ISSUER`, and its endpoints come from discovery, so
 * the SimpleSAMLphp deployment and its Keycloak successor run the same code.
 */

/** The ScoutID this process links against. */
export function issuer() {
  return config.SCOUTID_ISSUER.replace(/\/+$/, "");
}

/** The SimpleSAMLphp ScoutID, the only one whose `profile` is the number. */
const SIMPLESAML_ISSUER = "https://scoutid.se";

/** A ScoutID that never answers would otherwise hold a linking for minutes. */
const TIMEOUT_MS = 10_000;

let discovery = null;

/**
 * The provider's discovery document, fetched on first use and kept for the
 * life of the process. Fetched lazily rather than at startup, so a ScoutID
 * outage costs linkings and not the pod's liveness. A failed fetch is not
 * kept, so the next linking tries again.
 */
async function endpoints() {
  if (discovery) return discovery;
  const pending = (async () => {
    const url = `${issuer()}/.well-known/openid-configuration`;
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(
        `Error fetching ScoutID discovery from ${url}: [${response.status}] ${response.statusText}`,
      );
    }
    const doc = await response.json();
    // A mistyped issuer that still serves some provider's document would
    // otherwise send members to log in somewhere else entirely.
    if (doc.issuer?.replace(/\/+$/, "") !== issuer()) {
      throw new Error(
        `ScoutID discovery at ${url} names issuer ${doc.issuer}, not ${issuer()}`,
      );
    }
    // Checked before the document is kept, or one missing endpoint would fail
    // every linking until a restart.
    for (const key of [
      "authorization_endpoint",
      "token_endpoint",
      "userinfo_endpoint",
    ]) {
      if (!doc[key]) {
        throw new Error(`ScoutID discovery at ${url} has no ${key}`);
      }
    }
    return doc;
  })().catch((e) => {
    // Only this attempt's own failure is forgotten, not a newer attempt's.
    if (discovery === pending) discovery = null;
    throw e;
  });
  discovery = pending;
  return pending;
}

/** Test seam: forget the cached discovery document. */
export function resetDiscovery() {
  discovery = null;
}

/** The URL the user is sent to in order to approve the app and see the scopes. */
export async function getOidcAuthorizationUrl() {
  const { authorization_endpoint } = await endpoints();
  const state = crypto.randomUUID();
  const nonce = crypto.randomUUID();
  const codeVerifier = crypto.randomBytes(64).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");

  const url = new URL(authorization_endpoint);
  url.searchParams.set("client_id", config.SCOUTID_CLIENT_ID);
  url.searchParams.set("redirect_uri", config.SCOUTID_REDIRECT_URI);
  url.searchParams.set("response_type", "code");
  url.searchParams.set(
    "scope",
    config.SCOUTID_SCOPES || "openid profile email",
  );
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");

  return { state, nonce, codeVerifier, url: url.toString() };
}

/** Exchange an authorization code for tokens, completing the PKCE handshake. */
export async function getOidcTokens({ code, codeVerifier }) {
  if (!code) throw new Error("Missing authorization code");
  if (!codeVerifier) throw new Error("Missing PKCE code_verifier");

  const { token_endpoint } = await endpoints();
  const response = await fetch(token_endpoint, {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.SCOUTID_CLIENT_ID,
      client_secret: config.SCOUTID_CLIENT_SECRET,
      grant_type: "authorization_code",
      code,
      redirect_uri: config.SCOUTID_REDIRECT_URI,
      code_verifier: codeVerifier,
    }),
  });
  if (!response.ok) {
    throw new Error(
      `Error fetching ScoutID OIDC tokens: [${response.status}] ${response.statusText} - ${await response.text()}`,
    );
  }
  return await response.json();
}

/**
 * The ScoutNet member number in a set of claims, or null.
 *
 * Read from the one claim each deployment fills from ScoutNet itself:
 * `profile` on the SimpleSAMLphp ScoutID, `scoutnet_member_no` on any other.
 * Never from a claim a member could set – a username, or Keycloak's `profile` –
 * because a link grants the roles of whoever the number belongs to. Only an
 * all-digit string or number counts, since anything else would store a link
 * that matches no participant and never syncs.
 */
export function memberNoFromClaims(claims, from = issuer()) {
  const value =
    from === SIMPLESAML_ISSUER ? claims.profile : claims.scoutnet_member_no;
  if (typeof value !== "string" && typeof value !== "number") return null;
  return /^\d+$/.test(String(value)) ? String(value) : null;
}

/** The person's name from standard claims, or null when ScoutID gave none. */
export function nameFromClaims(claims) {
  const parts = [claims.given_name, claims.family_name].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : claims.name || null;
}

/**
 * The ID token's payload, unverified. That is sound only because it came
 * straight from the token endpoint over TLS, in exchange for this client's
 * secret and PKCE verifier (OIDC Core 3.1.3.7) – never accept one from a
 * browser this way.
 */
function idTokenClaims(tokens) {
  const payload = tokens.id_token?.split(".")[1];
  if (!payload) return {};
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return {};
  }
}

/**
 * The user's profile — `{ name, scoutid, email }`, where `scoutid` is the
 * ScoutNet member number everything else keys off. Throws when ScoutID named
 * no member number, rather than link to nothing.
 *
 * Not `response.json()` straight off: SimpleSAMLphp answers a token it no longer
 * accepts with **HTTP 200 and an HTML page**, so `ok` is true and the parse
 * throws `Unexpected token '<'` — an error that says nothing about the cause.
 * This is the path that has to work, so when it fails it should say why.
 */
export async function getUserData(tokens) {
  const { userinfo_endpoint } = await endpoints();
  const response = await fetch(userinfo_endpoint, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!response.ok) {
    throw new Error(
      `Error fetching ScoutID user data: [${response.status}] ${response.statusText} - ${await response.text()}`,
    );
  }

  const body = await response.text();
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    const peek = body.slice(0, 60).replace(/\s+/g, " ");
    throw new Error(
      `ScoutID svarade HTTP ${response.status} men inte med JSON (\`${peek}…\`) — access-tokenet gäller sannolikt inte längre`,
    );
  }

  // Userinfo first; the ID token covers a Keycloak mapper that adds the member
  // number to tokens but not to userinfo. Merged only when both name the same
  // subject (OIDC Core 5.3.2).
  const idClaims = idTokenClaims(tokens);
  if (idClaims.sub && data.sub && idClaims.sub !== data.sub) {
    throw new Error("ScoutID userinfo and ID token name different subjects");
  }
  const claims = { ...idClaims, ...data };
  const scoutid = memberNoFromClaims(data) ?? memberNoFromClaims(idClaims);
  if (!scoutid) {
    // Claim names only: the values are personal data.
    throw new Error(
      `ScoutID gave no ScoutNet member number. Claims present: ${Object.keys(claims).sort().join(", ")}`,
    );
  }

  return { name: nameFromClaims(claims), scoutid, email: claims.email };
}
