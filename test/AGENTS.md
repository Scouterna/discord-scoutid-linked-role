# Tests

```bash
npm test                  # pure logic, no setup
docker compose up -d azurite
npm run test:integration  # the whole flow against real Table Storage
npm run test:all
```

The split is deliberate. `npm test` needs no container, no network and no
credentials, so it gets run — a suite that cannot run without setup stops being
run. `test/integration/` needs Azurite, because the link between Discord and
ScoutID lives in Table Storage and half the logic branches on whether it exists.

| File | Covers |
| --- | --- |
| `unit/config` | The env parsers — including that only numeric divisions are padded and that a name can apply to a category. They decide which role each member gets, from strings written by hand in a ConfigMap, so the tests also pin what happens with broken input |
| `unit/commands` | Whom a command acts on (`person` vs `personid`, and that both being set is an error), plus the whole `/refresh-scoutid alla:true` report as a pure function: that the rendering *matches* the change count — a result that only changes nicknames must show as a change and not as "Inga ändringar" — that neither half uses mentions, that the list is sorted by name with the nameless one last, and that the attachment's dry run marker carries no markup |
| `unit/nickname` | `fitNickname` — that the suffix is never what gets cut off, that the last name is shortened from the right, and that the result can be stripped and re-suffixed so a division change lands. Plus `{divnamn}`, and that a nameless division drops the placeholder *and* the separator |
| `unit/roles` | `getDesiredRoles` and `getNicknameSuffix` — fee → category → division role, zero-padding, flat markers, cancelled. Plus which old division roles the sync may remove: those the pattern yields, not a role that merely starts the same way, and nothing at all for a pattern without fixed text. Plus that a ScoutNet error *throws* instead of looking like an empty response, that `explainMissingRoles` keeps an outage separate from an absence, and that `grantRoles` distinguishes an account outside the server (404) from a denied write (403) from a role that does not exist, and does not rewrite a role the member already holds |
| `unit/metadata` | `isCurrent`, which lets the linking callback skip a push: Discord's string form of the same values is current, while a cleared connection, a missing `verified`, another ScoutID or another name are not. A wrong yes costs the member the Scout role |
| `unit/discord` | Pagination past the 1000 limit, 429 retry — including that Discord's `retry_after` wins over the backoff ladder — that a 504 or a missing response is retried but never for a POST, that errors carry their HTTP status, that mentions are always silenced, and that `memberWriteHint` reads 404 as the member and 403 as the permission — and does not guess at anything else |
| `unit/eventlog` | The three rules: never throws, never delays, never drops the buffer. Plus batching under 2000 characters, and that a link without roles carries its explanation while one with roles does not |
| `unit/memberscan` | The summary and the backward audit pagination |
| `unit/metrics` | The exposition format, that a group that has disappeared stops being reported, that every `outside` reason is present even as zero, that a failed round keeps the previous values — and that no names, member numbers or Discord IDs reach the rendered text |
| `unit/adoption` | That the grouping follows the config and nothing else: giving a category a division config splits it, removing it merges it, without a code change. Plus the division view: that a leader's scope comes from ScoutNet, that each person ends up in the step where the path broke, that someone who linked from two accounts is counted by the one that got furthest and named with that account's username, and that a response that does not fit drops the usernames before the names |
| `unit/scoutid` | Which claim is the member number – `scoutnet_member_no` on Keycloak, `profile` on SimpleSAMLphp, and never a username or another claim a member could set, since that would link them to someone else's roles – and that nothing but digits passes. Plus the ID-token fallback, userinfo winning over it, two different subjects refused, a linking stopped when there is no number, with claim names and not values in the error, and discovery: another issuer or a missing endpoint refused, a failure not cached, and concurrent linkings sharing one fetch |
| `unit/server` | The interactions endpoint over a real socket with a real ed25519 key pair: forged signatures are rejected, PING is answered, every command is ACKed within Discord's 3-second window, and the admin gate holds. Plus that the two health routes respond *differently*: liveness 200 with no storage within reach, readiness 503 |
| `integration/roles` | `syncUserRoles` — the verification gate, pattern removal of old division roles, 403 in the hierarchy, the 32-character limit, that a ScoutNet outage changes nothing, and that `note` distinguishes "already correct" from "never registered" |
| `integration/metadata` | That the push carries `verified: true` without contacting ScoutID, that a ScoutNet outage only costs the displayed name, that `utan token` is distinguished from `fel` — and `verifyConnection`'s three answers: an unreachable Discord is never a no, but a dead refresh token (`invalid_grant`) is |
| `integration/syncall` | `syncAllUserRoles` — that the guild state is fetched *once*, that an unchanged server writes nothing, and that a dry run does not write at all |
| `integration/health` | `/readyz` against a real table — the only way to test the response that matters: 200 when storage actually works |
| `integration/audit` | All 13 categories, and that the audit never writes. Plus that a ScoutNet outage in the middle of an audit is not read as "no drift", that the report writes names and never mentions, and that people are counted once each from the findings' IDs |
| `integration/linking` | `/scoutid-oauth-callback` over a real socket: that a failed metadata push still links, hands out roles and sets the nickname — and responds with the page that says what is missing instead of a `500`. That an account outside the server is stopped before anything is saved, in both callbacks, and gets *Fel Discord-konto* with its name escaped — but that an unanswered member query does not stop anyone. That the page and the log line go together: a link without roles never gets the success page or `✅`, and a ScoutNet outage says that the roles are coming instead of that they are missing. Plus that an expired state and a foreign cookie respond with a page and not a bare `400`/`403`. Plus that a linking run again at once pushes nothing Discord already holds and writes no role the member has, but that a connection Discord no longer holds is pushed again. Plus both ScoutID deployments: the Discord step redirects to the configured one's discovered endpoint, Keycloak links the same member number SimpleSAMLphp did, and a linking begun before a switch of `SCOUTID_ISSUER` is sent to start over without its code reaching the other ScoutID |
| `integration/memberscan` | The whole flow in sequence: what is saved when, and what must not be saved. Plus that a rejoin within an interval is reported, and that a snapshot without `joined_at` does not announce everyone |
| `integration/prune` | That a link outside the server is removed along with its tokens, and the two ways that could go wrong: a short member list read as absence, and an error read as a 404. Both keep the link |

**`server.js` now exports `app` and only listens as the entrypoint.** When
imported it binds no port and installs no signal handler, so the tests can
start it on their own ephemeral port and exercise the routes exactly as they
are deployed — without adding an HTTP client as a dependency. Should the gate
ever go wrong, it shows immediately: the pod would exit without listening,
`rollout status` would fail, and `maxUnavailable: 0` would keep the old pods in
traffic.

Three properties are worth understanding before changing them.

**A clean guild must yield zero findings** (`integration/audit`). Every false
positive in any of the 13 categories shows up immediately, and a noisy audit is
one nobody reads. It is a stronger test than it looks.

**The signature check is tested from both sides.** The test generates a real
ed25519 key pair and signs the way Discord does, so both the valid and the
forged path run. One of the cases signs one body and sends another — that is
the check standing between `/interactions` and anyone on the internet posting a
made-up admin command.

**The audit must not write.** The stub refuses every non-GET and the test
asserts that the list is empty, so the property is enforced instead of assumed
— it is what makes it safe to run the audit locally against prod credentials.

Every integration case exists because it caught something real, and they are
labeled with what. Bugs they found: silent UTF-8 corruption in the chunking,
`process.exit` as control flow in the middle of a function, a name error that
produced `<@undefined>`, a zero reported for a disabled category, a dry run
that still wrote to the channel, and the first kick in a guild being swallowed
by the marker seeding. Leave the labels in place — they describe the bugs, not
just the code.

Azurite is found by [test/helpers/azurite.mjs](helpers/azurite.mjs), which
tries four addresses in order and exits with instructions if none responds.
`AZURITE_TABLE_HOST` takes precedence over everything.

The fourth is the one that makes `docker compose up -d azurite` usable **from
inside the devcontainer**, and it is not obvious: compose puts Azurite on its
own network, which this container is not part of, and publishes the port on the
Docker *host*. So neither `azurite` nor `127.0.0.1` reaches it — but the
default gateway does. The helper reads it from `/proc/net/route` (and tries
`host.docker.internal` first, for Docker Desktop). Replacing
`globalThis.fetch` does not interfere with storage: the Table Storage SDK goes
through Node's `http` module, not through global fetch.
