# AGENTS.md

How to work in the Discord ScoutID Linked Role Bot, and why it is built the way
it is. [README.md](README.md) says what the bot does and how to set up an
instance; this file is for changing it. Each `CLAUDE.md` holds only
`@AGENTS.md`, which Claude Code reads as an import, so every harness reads the
same rules. It is not a symlink, because a checkout with `core.symlinks` off –
any clone made on Windows – writes a symlink as a file holding its target's
name, and Claude Code then loads no rules at all.

The specifics live beside what they govern. Read them before you write there:

| Before you write in                       | Read                                   |
| ----------------------------------------- | -------------------------------------- |
| `k8s/`, the Dockerfile, or a workflow     | [`k8s/AGENTS.md`](k8s/AGENTS.md)       |
| `test/`                                   | [`test/AGENTS.md`](test/AGENTS.md)     |
| Anything else                             | This file, all of it that the change touches |

This repository is public and generic. It builds an image and nothing else;
every instance's identity – its event, host, namespace, role mapping and
deployment – lives in that instance's own infrastructure repository, and CI
fails on a name that creeps back in.

## The documentation is part of the change

**If you change behavior, change the documentation in the same commit.** The
`AGENTS.md` files and the README describe *why* the code looks the way it does,
and a description that has stopped being true is worse than none at all: it is
read as true and leads you astray.

This is not hypothetical. An infra repo next to this one carried a rule about
channel names while the channels were named the other way around, and this
repo's config section was headed "current prod config" with four of five
spot-checked keys wrong.

Three habits that keep it true:

- **Never duplicate a value that can change.** Describe the shape and point to
  the source. Every copy is a second truth, and it loses — that is exactly how
  the config section broke. If a copy cannot be avoided (like
  `SCOUTNET_DIVISION_NAMES`, which often has to exist both in the bot's config
  and where the Discord server is built), state in both places that the other
  one exists.
- **Search for what you just made false.** If you have changed a name, a flag, a
  suffix or a rule — `grep -rn "<the old one>" --include=*.md .` before you
  commit. It takes seconds and is the only thing that catches a sentence three
  files away.
- **Leave the reason in place, not just the result.** The lines here are written
  to describe which mistake they exist to prevent. If you replace one, replace
  it with something that explains as much.

## Working in the repository

`npm install` is the only setup step. It installs the dependencies and points
git at [.githooks/](.githooks).

**Before handing work back, run every check** – `npm run check:lint`,
`check:format`, `check:markdown`, `npm test`, and, when the change touches
storage, a route or a command, `npm run test:integration` against Azurite
(`docker compose up -d azurite`) – as separate commands, so one pass reports
every failure. `npm run format` repairs formatting; lint and Markdown findings
are fixed by hand. The same checks run in
[tests.yml](.github/workflows/tests.yml) as separate steps, `commit-msg` holds
the message to the rules below, and `pre-push` runs the checks again.

Dependencies are pinned to exact versions; add one with `npm install -E`, and
raise it before adding it – a dependency is a decision, and one more to keep
patched. Development happens partly behind an internal registry mirror that
serves a release only once it is about 14 days old, which is why Dependabot
waits that long. When `npm ci` answers 404 for a tarball, that is the mirror
lagging, not a network glitch: stay on what it serves. The lockfile rule is
under [Architecture](#architecture).

Nothing here talks to a real Discord, ScoutNet or Table Storage in a test.
Running anything against a live instance – a refresh, an audit, the metadata
script, registering commands – is something you ask for first, and a dry run
comes before a real one.

## Comments

- A comment earns its place by saying something the code cannot – why a rule is
  switched off, why a value is what it is, what breaks without it.
- Write a comment that survives a rename or a refactor: the reason, the
  invariant or the constraint, not symbol names, counts or call sequences.
- A comment describes the code as it is now. History – what was tried, what was
  removed, the incident that motivated it – goes in the commit message, or here
  when it is the reason a rule exists.
- Where a fact is documented where it is implemented, do not repeat it on every
  caller.
- Write sentences, not labels. "An unknown is never read as a no, because a
  no strips roles", not "unknown ≠ no".

## Language and writing

Code, comments, logs meant for maintainers, the `AGENTS.md` files, the README,
commit messages and pull requests are English. Everything a member or an admin
reads in Discord or on the bot's pages is Swedish, and quoted here verbatim.

Everything here is read by someone who has the code open. Write the least that
says what the code and the diff cannot. Never write:

- A restatement of the task, the diff, or the files touched
- Summary, Overview, Conclusion, or Next steps sections
- A testing section saying the checks passed – CI shows that
- Filler and inflation – "robust", "comprehensive", "seamless", "ensures"
- Hedges on facts you checked, and offers of further help

American English, the Oxford comma, short sentences. Markdown: a blank line
before every list, ATX headings, one H1, fenced code blocks with a language.

## Git workflow

- Never commit unless explicitly asked. Never push or open a pull request
  unless explicitly asked.
- Never skip a hook with `--no-verify`. A failing hook is fixed, not bypassed.
- Never add AI attribution – no co-author trailers, no "generated by" lines.
- Branches are `<type>/<slug>`, for example `feat/adoption-usernames`, cut from
  an up-to-date `main`.
- All changes reach `main` through a pull request, merged with a merge commit.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/), enforced by
`commit-msg`: `<type>(<scope>): <description>`, the scope optional.

- Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`,
  `ci`, `chore`, `revert`. A breaking change is `!` after the type or scope.
- Subject: imperative, no trailing period, 72 characters at most.
- Body: most commits have one, because a change worth making has a reason the
  diff cannot show. One `-` bullet per decision, each a full sentence wrapped at
  about 72 characters with continuation lines indented two spaces, and a blank
  line between bullets. A bullet that only says what changed is the diff in
  prose – give it the reason or cut it.

```text
fix(audit): read the gathered participants, and name people

- The drift check fetched ScoutNet again mid-audit, and an outage there
  read as "no drift"; it now uses what the audit already gathered, so an
  outage fails the whole audit visibly.
```

## Pull requests

The title is a sentence with no type prefix. The description opens with a
sentence or two saying what is true now, then only the parts the change has:

- **Worth a close read** – the decisions and the non-obvious parts, a bullet
  each. A dependency added or removed always gets one.
- **A closing paragraph** – what could break, and anything the verification
  took that CI does not run, such as a dry run against a live instance.

No inventory of files, no checklist, no testing section. A small change is a
title and a sentence. The description can be short because the commits are not.

## Where agent material lives

Working scratch for one piece of work – requirements, a design, a plan – goes in
`.agents/specs/<branch>/`, where `<branch>` is the branch name with `/` replaced
by `-`. It is gitignored: the durable record is the code, these files and the
commit messages. `docs/` is gitignored too, for local notes that can quote
operational detail a public repository does not need.

## Tools in the devcontainer

`actionlint` statically checks `.github/workflows/` — undefined `needs`,
misspelled `${{ secrets.* }}`, invalid `runs-on` labels — and runs
`shellcheck` on every `run` block. **Run it before you push a workflow
change.** It was added after one such change had to be validated by pushing it
to a branch and seeing what happened, which is a slow way to find a typo. The
same binary now also runs as the first step in CI, because a linter that only
exists locally gets skipped.

```bash
actionlint                 # all of .github/workflows/
yq '.spec.template.spec.containers[0].image' k8s/deployment.yaml
```

**`chmod +x` does not reach a commit here.** The workspace is a bind mount from
Windows and git is set to `core.filemode=false`, so the file mode is ignored
entirely — a script that works locally lands as `100644` and fails in CI with
"Permission denied". It took a failed deploy to discover that. Record the mode
explicitly, and invoke scripts via `bash` in workflows so they do not depend on
the bit surviving:

```bash
git update-index --chmod=+x scripts/nytt-skript.sh
```

`yq` is there for the k8s manifests and kustomize output. `python3-yaml` is
there as a fallback — the image has no `pip`, so apt is the only route to a YAML
parser.

### ESLint and Prettier

```bash
npm run check:lint      # eslint .
npm run check:format    # prettier --check .
npm run check:markdown  # markdownlint, structure but not line length
npm run format          # prettier --write .
```

All of them fail CI, in their own steps next to the tests, and therefore the
image too. That they fail instead of warn is deliberate: what they report is
caused by the very commit being built and is fixed by editing it. Drift that no
code change caused is the case for only warning; this is not that.

**The ESLint extension was installed long before the configuration existed.**
It comes with the `javascript-node` base image, along with a global `eslint`,
and ESLint 9+ requires a flat config — so it threw `Could not find config file`
for every file it looked at: 175 errors in a single session's log, none of them
about the code. [eslint.config.js](eslint.config.js) is the file that was
missing.

It stays close to `recommended` and contains **nothing stylistic** — Prettier
owns formatting, so there is no conflict to separate and therefore no need for
`eslint-config-prettier`. The additions say something about intent or about a
mistake the code can make, never about layout: `eqeqeq` with `null: "ignore"`
(`!= null` is the idiom here — a `cancelled_date` is either a date string or
absent), `no-var`, `prefer-const`, and the plugins `promise`, `n`, `regexp`
and `no-secrets`. Why each one is there, and why `process.exit` is allowed, is
stated in the configuration.

**Hooks.** `npm install` sets `core.hooksPath` to [.githooks/](.githooks).
`commit-msg` runs commitlint ([commitlint.config.js](commitlint.config.js):
Conventional Commits, scope allowed, warnings as errors). `pre-push` runs the
same checks as CI and the unit tests, and the integration tests when the tests'
own Azurite lookup finds an emulator — otherwise they are skipped with a
message, never silently.

[prettier.config.mjs](prettier.config.mjs) has no overrides, because all the
defaults already matched: the code was handwritten at ~80 columns with double
quotes and semicolons. Spelling them out would only have created something to
drift from. **Markdown is the exception** in [.prettierignore](.prettierignore),
and it is the only real judgment call there: the `AGENTS.md` files and README.md *are* the
documentation, hand-wrapped at 80 columns, and Prettier would rewrite `*så*` to
`_så_` and realign every table — 153 lines without a single sentence becoming
clearer. The formatting of the prose belongs to the author, that of the code to
Prettier.

Prettier is a workspace-side extension, so one installed on the Windows host
**does not run in the container**. That is why `esbenp.prettier-vscode` is in
`devcontainer.json`, and why `editor.defaultFormatter` is set explicitly
instead of depending on whatever the host happened to sync: without it, a
synced setting pointing at Prettier left format-on-save silently inert, which
read as Prettier being broken.

## Architecture

- Node.js 24 + Express 5 + Azure Table Storage (ESM modules). Node 20 went out
  of maintenance in April 2026 while it was still running here; 24 is LTS until
  April 2028. The bump immediately exposed an incompatibility: from Node 22 on,
  positional arguments to `node --test` are interpreted as glob patterns, so
  `node --test test/unit/` stopped finding anything and failed on `Cannot find
  module`. The scripts in `package.json` therefore expand
  `test/unit/*.test.mjs` in the shell instead, which works on both
- Built to run on Kubernetes behind an ingress with a TLS certificate (example
  in `k8s/`), images in GHCR. Storage is Azure Table Storage even when the
  compute is elsewhere — it is durable, costs öre, and when the bot left Azure
  Container Apps, keeping it meant no data migration and a free rollback
- **No Terraform and no deployment live in this repository.** The storage
  account, the DNS record, the Discord server's roles and the manifests an
  instance actually runs belong to that instance's own infrastructure repo.
  Infrastructure for one deployment should not live inside a generic app
- Docker build pulls from registry.npmjs.org unless a gitignored `.npmrc` overrides it (installed in a separate build stage, so it never lands in the image). On a network that TLS-intercepts npmjs, `npm ci` half-installs while still exiting 0 — so a local `.npmrc` pointing at a reachable mirror is required there. The Dockerfile verifies every dependency landed and fails the build otherwise
- **`package-lock.json` must record `registry.npmjs.org` in every `resolved`,
  never the mirror.** npm rewrites the registry host at install time, so an
  npmjs-pinned lockfile works on both networks — but running `npm install`
  behind the mirror writes *its* host into every entry, and GitHub's runners
  cannot resolve it. The symptom is `ENOTFOUND` on a random transitive
  dependency, a minute into `npm ci`, which reads like a runner glitch. Rewrite
  the host back before committing, and note that the host in the tarball URLs is
  **not** the one configured in `.npmrc` — the mirror answers from a different
  name, so grepping for the configured registry finds nothing:

  ```bash
  grep -o '"resolved": "https://[^/"]*' package-lock.json | sort -u   # what is in there
  sed -i 's|https://<mirror-host>/npm/|https://registry.npmjs.org/|g' package-lock.json
  ```

  [tests.yml](.github/workflows/tests.yml) checks this before `npm ci`, and the
  check asserts the property rather than blacklisting a hostname — the mirror's
  name does not belong in a public repository
- Local dev uses the Azurite storage emulator (see `docker-compose.yml`). The
  Table Storage SDK refuses a plain-http endpoint unless
  `allowInsecureConnection` is passed, so `storage.js` sets it — but only when
  the connection string itself says http, which the real account never does.
  Without that, every local run died on "Cannot connect to
  `http://azurite:10002/...` while allowInsecureConnection is false"

## Key design decisions

- Fee-to-role mapping is fully configurable via env vars, not hardcoded
- **Flat category markers (`SCOUTNET_CATEGORY_ROLES`) are handed out in
  addition to the division role** — a leader in division 12 gets both
  `Ledare-12` and `Avdelningsledare`. They exist for AutoMod, which can only
  *exempt* roles, and at most 20 of them: "everyone except participants" would
  have required one role per division, but becomes a handful with the markers.
  A category can deliberately lack a marker — the absence *is* then what makes
  an AutoMod filter hit exactly that category. If the assignment of a marker
  that AutoMod reads changes, the order must be kept: the bot's config first,
  `/refresh-scoutid alla:true`, then the AutoMod change. The reverse order
  blocks the exempted members in the meantime. Do *not* wait for the nightly
  sync for the intermediate step — it will come, but "in the meantime" is then
  up to a day long

  **Renaming a marker is not such a change**, and the order is free there. A
  role renamed in place keeps its id — AutoMod's exemption list points at the
  id and notices nothing, and no member loses the role. The only gap is that
  the half that still has the old name in the config does not find the role
  and silently skips *new* assignments; the next sync after both sides have
  landed fixes it

- **A hoisted marker is read by members.** A hoisted role is shown as its own
  heading above Online in the member list, so its name in the config is
  member-facing text in the same way as `SCOUTNET_SCOUT_ROLE` — spell it out,
  even when the per-division roles next to it remain as `Ledare-{nr}` and only
  show up in the role settings. Hoisting shows a member's *highest* hoisted
  role, and the marker is handed out regardless of division, so even someone
  on the waiting role ends up under the heading
- Each fee category can have its own ScoutNet question ID for division assignment
- **A division is the answer to a ScoutNet question, not necessarily a
  number.** Numeric answers are zero-padded to two digits (`normalizeDivision`
  in [src/config.js](src/config.js)), so `7` and `07` are the same role.
  Everything else — a patrol name, a letter — is used as is: padded, `A` would
  have become `0A`, a role nobody created, and the member would silently have
  gotten nothing. Multiple-choice questions answer with opaque option ids, and
  then it is `SCOUTNET_DIVISION_NAMES` that turns the id into a name — in a
  role pattern without `{div}` (`Patrull-{divnamn}`) the value itself remains
  when the name is missing, otherwise every group would have gotten the same
  role. What a division is *called* in replies and reports, and what the slash
  option is named, is controlled by `SCOUTNET_DIVISION_LABEL`
- **Old division roles are removed by the whole pattern, never by prefix**
  (`divisionPattern` in [src/guild.js](src/guild.js)). The prefix matching
  removed every role that happened to start the same way, and a pattern that
  starts with `{div}` has the empty prefix — which matches *every* role the
  member has. The sync would then have taken the moderator role from everyone
  it ranks above. Now `Deltagare-{div}` matches `Deltagare-07` and
  `Deltagare-Väntande` but not `Deltagarstöd`, and a pattern without fixed text
  (`{div}` alone) hands out its roles but never removes any, with a warning in
  the log. What remains is that a hand-made role that *fits* the pattern —
  `Deltagare-Extra` — is treated as a division and removed
- **The nickname is shortened in the name, never in the suffix**
  (`fitNickname` in [src/guild.js](src/guild.js)). Discord allows 32
  characters, and with the division name in the suffix they are not enough for
  everyone: measured against a real event, around one in ten with a division
  needed shortening. Previously the code did
  `(base + suffix).substring(0, 32)`, so it chopped off the *suffix* — and a
  chopped suffix lacks its closing parenthesis, which `stripNickSuffix` needs
  to find it again. The consequence was permanent: every later sync built the
  same string, compared it with itself and reported no change, so anyone who
  switched division showed the old one forever. Instead the name folds, in the
  order a person folds their own: the last name down to one letter, then the
  part before it, and only when nothing is left is the rest chopped. The first
  name is never abbreviated, and **neither is a name part of at most three
  characters** — `af`, `van der`, `Dos`, `Lé` and `Gao` save one or two
  characters by being shrunk and cost a whole name part; in one of the nine
  cases `Gao` is the entire last name.

  Two consequences: **the audit's category 6 must know the rule** — it
  compares nicknames against ScoutNet names and would otherwise have reported
  every shortened one as a name mismatch — and the linking path's
  `setNickname` takes name and suffix *separately*, so it does not reintroduce
  the same bug by joining them itself.
- The bot cannot modify users above it in Discord's role hierarchy (403 is expected for admins)
- `register.js` only needs Discord API, but imports storage.js which connects to Table Storage — storage errors during registration are harmless
- Interaction responses use a 1-second delay before processing to avoid race conditions with Discord's deferred response handling
- **The verification boundary has two proofs, and either one suffices**
  (`syncUserRoles`). If both are missing, all bot-managed roles are stripped
  and `Overifierad` is set. The storage link is kept so the user can re-verify
  without an admin needing to ask for the scoutid again.

  1. **The Scout role** — a connection-gated role that Discord hands out via
     its own Link flow and revokes when the user disconnects the app.
     Strongest, and nothing the bot can forge.
  2. **A live OAuth grant** — if Discord answers for the user's token, the app
     is still authorized. The same fact seen from the other side.

  The second proof exists because the first **cannot be backfilled**: Discord
  hands out a connection role only when the user clicks Link, so when the
  `Scout` role was rebuilt on 2026-08-20 all 18 lost it and nobody could get it
  back through any API. `OR` and not `AND` — during the migration most have a
  live grant but no role, and `AND` would have stripped every one of them.

  The role is checked first because it is free; the network probe runs only
  for those who lack the role. **`verifyConnection` has three answers, not
  two**: `accepted`, `rejected` (401 even after refresh, or `invalid_grant` —
  the user has revoked), and `unknown` (Discord did not answer, or answered
  403). On `unknown` nothing changes, for the same reason a ScoutNet error
  throws. **A 403 is not a no**: revocation kills the token and gives 401,
  while 403 is a live token denied for some other reason, and a refresh cannot
  change that. Read as a no, it stripped a member nine minutes after she
  linked, 2026-10-01.
  A *missing* token counts as `rejected`, deliberately the less generous
  reading — otherwise there is no path from there to verified and
  `/link-scoutid` becomes a permanent bypass of the boundary.
- **A ScoutNet error must never look like an empty answer.**
  `getDesiredRoles` **throws** when ScoutNet cannot be reached. Previously it
  swallowed the error and answered `[scout]` — the same answer as "not
  registered for the event", and that answer *means* remove the event,
  category and division roles. A ScoutNet outage during
  `/refresh-scoutid alla:true` thus stripped everyone it managed to reach, and
  reported success while it happened. The same mistake as a truncated member
  snapshot read as an absent one: an *unknown* must not be allowed to look
  like a known no.

  `syncUserRoles` therefore aborts **before the first write**, but *below* the
  verification gate — stripping someone who has lost the Scout role needs no
  ScoutNet and must keep working during an outage. `syncAllUserRoles` fetches
  the list once up front and fails once instead of once per user.

  `allowIncomplete: true` exists for the only call site that only *adds*
  roles — the linking flow, where the alternative is to fail a verification
  that otherwise went through. If you propose setting that flag anywhere else,
  the answer is no.
- **Discord's** OAuth tokens (`discord-token`) and links (`link`) are stored
  durably in Azure Table Storage (no TTL). OAuth state (`state`) has an
  `expiresAt` field (lazy expiry, 10 min) because Table Storage lacks native
  TTL. Discord's refresh tokens are valid for months, and persistent storage
  is what lets `updateMetadata` run in the background — and, since
  2026-08-21, what the gate's second proof reads.
- **ScoutID's tokens are not stored** (the `scoutid-token` partition is
  retired, old rows are inert). Nothing could use them: the access token
  expires within an hour and nothing refreshes it, so every call with a stored
  token failed — 16 of 16 when it was measured. Refreshing would not have
  helped, because the only things they could fetch were name and email, and
  **the name that matters comes from ScoutNet**: it is what the nickname is
  built from and what the audit compares against. `name`/`email` were also
  outside the Linked Role schema, so no requirement read them. The field
  Discord actually *shows* on the connection card is `platform_username`, and
  it is now set — to the **ScoutNet name**, since that is already visible in
  the server through the nickname and so exposes nothing new. Deliberately
  *not* the scoutid number: it is admin-facing today, and a connection card
  can be seen more widely than the channels. The fetch is wrapped in a
  try/catch and the push happens anyway — a ScoutNet outage must not cost
  anyone their `verified` flag, for exactly the same reason the ScoutID call
  was removed. The price is that a push during an outage empties the displayed
  name until the next successful push, since `PUT` replaces the whole object.
  What remains of ScoutID is the one thing that was needed: `getUserData` at
  linking, with a token that is seconds old, to get the person's scoutid.
- The ScoutNet participant list is cached in process memory (10 min), not in Table Storage — the whole list exceeds the 64 KB per-property limit. A cache miss after a restart costs only one extra ScoutNet fetch.
- **Why not Redis:** Azure Redis Basic tier lacks persistence and loses ALL data on every node restart/maintenance. On 2026-05-26 all links+tokens were wiped by such a restart. Table Storage (LRS) is durable and cheaper for this access pattern (only read/write at linking + audit).

## ScoutNet API

- Participants endpoint: `https://scoutnet.se/api/project/get/participants?id={EVENT_ID}&key={API_KEY}`
- Response has `participants` object keyed by member_no
- Each participant has: `fee_id`, `cancelled`, `cancelled_date`, `questions`
  (object of questionId → answer)
- **Cancellation has two fields, and the boolean is the broader one.** In a real
  event's data, more records had `cancelled: true` than a `cancelled_date` — and
  none had a date without the flag. So a date implies the flag, never the
  reverse. Therefore read
  `scoutnet.isCancelled()` and never the fields directly; the predicate exists so
  the six read sites can't drift apart again. The ones in the gap were
  unconfirmed and unpaid registrations (`fee_id: null`, `confirmed: false`) that
  had been cancelled administratively without a date. None of them was linked and
  none had a fee, so nothing came of it — but a person with the flag *and* a fee
  would have kept their division role and their channels, and neither the sync
  nor the audit's category 5 would have seen it
- Participant data is cached in process memory for 10 minutes (see `src/storage.js`)

## Discord Developer Portal

- **General Information** → Linked Roles Verification URL: `https://<host>/linked-role`
- **General Information** → Interactions Endpoint URL: `https://<host>/interactions`
- **OAuth2** → Redirect: `https://<host>/discord-oauth-callback`
- ScoutID's client registration: redirect `https://<host>/scoutid-oauth-callback`

`<host>` is the instance's public host; `DISCORD_REDIRECT_URI`,
`DISCORD_VALIDATION_URL` and `SCOUTID_REDIRECT_URI` in the config must match
exactly.

### `verified`, and why the order relative to Server Settings is mandatory

The schema in [src/register.js](src/register.js) declares **one** key: `verified`
(boolean_eq). It is what the requirement on the `Scout` role reads, and
`updateMetadata` must push it. That a constant `true` carries no information is
the whole point — the **absence** does the job: Discord deletes the metadata when
the user disconnects the app, and that is exactly the revocation `Scout` exists
to represent.

Until 2026-08-20 nothing pushed `verified`. So Discord held no value, the
requirement could never be met, and the requirement was therefore **turned off**
in Server Settings → Roles → `Scout` → Links. The consequence was silent but
serious: with the requirement off, Discord evaluates nothing, so `Scout` stops
being a boundary and becomes a frozen snapshot of who qualified the last time the
requirement was on. New links never got the role — they got access at linking
and lost it at the next `syncUserRoles`.

**Never turn on the requirement before the code.** With the requirement on and
`verified` unpushed, Discord evaluates it as unmet for every user whose metadata
is re-pushed, takes `Scout` away from them, and the nightly sync strips them
according to the verification gate. `/link-scoutid` re-pushes in the background,
so no bulk action is needed for it to start rolling.

#### The lock, and the way around it

The requirement **cannot** be turned on after the fact: Discord refuses to put a
requirement on a role that members already have. And the role can't be emptied
first, because it is connection-managed — neither the bot nor an admin can
remove it. Chicken and egg.

The way out is a role that *starts* empty, and the decisive reason to prefer it
is that **nothing is taken from anyone until the replacement is proven to
work**:

1. Deploy the code that pushes `verified: true`
2. `node src/metadata.js --dry-run`, then without the flag. The metadata hangs on
   the *application*, not on the role, so this can be done before the new role
   exists. **Read the `utan Discord-token` list** — they can't be fixed from here
   and lose the role when the requirement is turned on (the audit's category 3)
3. Create a new role in Discord with zero members and set the requirement
   `Verifierad = true` on it
4. Watch it fill up. The count should match those pushed. **Moment of truth** —
   if it doesn't work, nobody's access has been touched
5. Pause the nightly job (`suspend: true` on `discord-scoutid-refresh`, under
   GitOps via a commit — a hand patch gets reverted)
6. Point `SCOUTNET_SCOUT_ROLE` at the new name in the configmap and deploy
7. `/refresh-scoutid alla:true dryrun:true` → **must show zero strips.**
   Otherwise: roll back the configmap, nothing has been written
8. Unpause the nightly job. The old `Scout` can be removed only once nothing names it

**The landmine in step 6:** if the role that `SCOUTNET_SCOUT_ROLE` points at
doesn't exist, `isVerified` becomes false for *everyone*, and the sync strips the
whole server. That is why the nightly job is paused across the switch and why the
dry run stands between the deploy and letting the job loose again.

An alternative that is *not* recommended: delete the requirement entirely from
`Scout` (not just turn it off), whereupon the role probably stops being
connection-managed and can be removed from everyone — and then put the
requirement back on an empty role. It avoids a new role, but between "removed
from everyone" and "Discord has handed it out again" the gate sees no one as
verified, and if Discord doesn't re-grant automatically there is no way back.

**Opening the verification URL is not enough to get the role.** `Scout` is
connection-gated, so Discord hands it out *only* when the user clicks Länka on
the role from inside Discord — proven by elimination on 2026-08-20: neither an
API push nor a direct visit to the URL gave the role, but the Länka button did.
The URL is still not pointless: it renews the metadata and the token, which is
exactly what the gate's second proof reads. The user-facing texts therefore say
`Kanaler och roller → Scout → Länka` and not "run `/linked-role`", which
described an HTTP route as a slash command — the wording now lives in one place,
`RELINK_INSTRUCTION` in [src/metadata.js](src/metadata.js), because five copies
had drifted apart into all being wrong in the same way.

**The linking path cannot apply the verification gate**, and it is not a flaw
that can be fixed: Discord hands out the Linked Role role after the user has
finished on *its* side, that is, after our callback has run and the success page
has been rendered. A check there would have failed for every first-time link.
What *has* been fixed, however, is that the report no longer claims the
opposite — `roles.grantRoles` skips managed roles and returns `{ granted,
problem }`, that is, what was *actually* granted, so the event log line shows
`participant, cmt` without claiming `scout`. If `scout` is missing from the line,
Discord's half of the flow didn't complete. The skipped `scout` is deliberately
**not a `problem`**: flagging it would have put a warning on every healthy link.

##### An empty role result says which side is missing

`problem` is read from **the status codes the writes just got**, never by asking
Discord again afterwards — the answer can only be known while they happen, and a
second round would have been a second truth about the same question. A 404 means
the *account* is not in the server, a 403 that the write was denied, and a role
that didn't exist in the guild is named.

The fallback used to ask `finns de i servern?` about every such case. That
question was answered 15 times on 2026-09-21 for a leader whose four roles all
existed: she had linked from a second Discord account, created seven minutes
before the first attempt, that had never joined the server — while she herself
sat in the server on her usual account without a single role. Which account had
linked was exactly the question the line couldn't ask. The same day, the pod log
mixed it up the other way: `(bot role may be too low in hierarchy)` was attached
to *every* failed role write, so three 404s were read as a hierarchy problem and
pointed at Server Settings. `discord.memberWriteHint` now owns that
interpretation, and the hierarchy is mentioned only on the 403 that actually
means it.

The nickname write moreover swallowed its error entirely (`catch { return false }`),
and both callers read `false` as "nothing to report" — so a failed rename left
*no* line at all, just the absence of the successful one.

#### A failed metadata push no longer tears down the whole link

`await updateMetadata(...)` sat unguarded in the callback, so a *transient* error
on that single call reached the outer catch and answered a member whose link was
already saved with a bare `500`: no roles, no nickname, no line in the event log,
and nothing that told her what to do. She did the only thing the page allowed and
retried — three times in ten seconds on 2026-08-24, two of which went through,
which is why the log channel got the same line twice.

The push is now caught, and everything that doesn't depend on it runs anyway.
What deliberately does *not* happen is claiming it went well: without `verified`
at Discord, the `Scout` requirement is evaluated as unmet and the role isn't
handed out, so the member has to come back. Hence a page of its own
([src/templates/linked-incomplete.html](src/templates/linked-incomplete.html))
that says exactly that, and a `⚠️` line in the event log instead of `✅`.

#### The page and the log line are chosen by the same outcome

The page used to be chosen by `metadataFailed` alone, so every link where the
push went through got the success page — even when the roles were never handed
out. The log line wrote `inga roller — kontot är inte med i servern`, under a
`✅`, while the member was told everything had gone well. A participant linked
five times on 2026-09-26 from an account that wasn't in the server and got the
same message every time. The test for "not registered in the event" moreover
required the success page, so the bug was written in as specification.

`outcomeOf` in [src/server.js](src/server.js) now chooses the page, and the log
line's icon follows the same facts: `✅` only for what the member got the success
page for. The outcomes, in the order where the first match wins:

| Outcome | When | Page |
| --- | --- | --- |
| `not-in-server` | the writes got 404 — see below, nowadays almost only an in-between case | *Fel Discord-konto*, with the account's name |
| `no-roles` | nothing was granted, for another reason | *Inga roller*, or *Rollerna kommer senare* during a ScoutNet outage |
| `incomplete` | roles yes, but `verified` is missing | *Nästan klart* |
| `linked` | everything | the success page |

`not-in-server` goes before `incomplete` because nothing else matters until the
right account links. **The account name is what makes the page useful**: both
times it has happened, the person sat in the server on another account, and the
question "which account did I use?" was the only one no page answered. The name
is fetched in the Discord callback and travels along in the OAuth state; it is
text someone else chose, so it is escaped. The outage variant is recognized by
`roles.SCOUTNET_UNREACHABLE` and not by the wording.

#### An account outside the server is stopped before anything is saved

`not-in-server` used to save the link anyway, "the half that worked". But a link
for an account that isn't in the server can't give anything, and every sync
reported its 404 — twelve of 1,051 links on 2026-10-06, most of them other
accounts that had linked by mistake. `discord.isGuildMember` is therefore asked
twice: in the Discord callback, before tokens are saved and before the member is
sent to ScoutID, and in the ScoutID callback before the link is saved. If it
answers `false`, *Fel Discord-konto* is shown directly and the event log line
becomes `⛔ … ingenting sparat`. The second question exists for whoever leaves
between the steps.

**Only Discord's own 404 stops it.** An error or missing response is `null`, and
then the linking continues — a Discord outage must not lock out someone who is a
member, for the same reason `verifyConnection` distinguishes `unknown` from
`rejected`. What remains of the old behavior is the case where the account leaves
*after* the question: the writes' 404 then gives the same page via `outcomeOf`,
and the link stays.

Links that already exist for accounts outside the server are removed with
[src/prune.js](src/prune.js), by hand and never scheduled: whoever leaves and
comes back has to relink once the link is gone, so the removal is a decision. Two
proofs are required, because a missing member must never be read from a list
that came back short — the same mistake as a truncated snapshot read as absence.
The member list must have at least half as many members as there are links,
otherwise the run aborts, and each candidate is removed only on its own 404. The
link and the account's Discord tokens disappear together, and the event log gets
the scoutid for each, so a mistake can be restored with `/link-scoutid`.

```bash
node src/prune.js --dry-run
```

The same pass removed two more bare responses: an expired state gave `500`
(`getStateData` returns `null` after ten minutes, and the destructuring
threw — six times in four days), and a cookie from another flow gave
`403`. Both, like the outer catches and the Discord callback's
state check, now answer with *Länkningen gick inte igenom*
and the way back. All problem pages share
[src/templates/linked-problem.html](src/templates/linked-problem.html).

**The role name in member-facing text comes from the config.** The page and every
sentence about the role read `SCOUTNET_SCOUT_ROLE` instead of spelling "Scout"
themselves — an HTML file is the easiest place for such a copy to hide, since
nothing that imports it would ever fail. The consequence is that the value in the
configmap is now *read by members*: that is why it says `Scout` and not `scout`,
while the lookup against the guild remains case-insensitive.

#### The retry respects Discord's `retry_after`

`retryWithBackoff` waited `2^attempt * 1000` blindly, that is, it guessed at the
answer to exactly the question Discord had already answered — and guessed low, so
every retry came before the window had opened. Measured 2026-08-24: the push got
the wait notice 3.584 s and was retried after 1 s, then 2.402 s and was retried
after 2 s, and gave up. Three calls, all denied, on something that would have
succeeded once.

Since the refactoring on 2026-08-25, every Discord call goes through `request` in
[src/http.js](src/http.js), which sets `retryAfterMs` on the error — no call site
can forget it, because there is only one — and `retryDelayMs` lets Discord's
number win, clamped between 250 ms (never a hot loop) and 10 s (two retries at
the cap plus 10 s preStop fit within the pod's 60 s
`terminationGracePeriodSeconds`, so a rate limit can't hold up a
rollout).

#### A transient error is retried, but only where it is harmless

Until 2026-10-09 only 429 was retried. A **504 Gateway Timeout** on the role list
during a link on 2026-10-08 therefore fell straight through: the member got no
roles, the line said `rollerna kunde inte skrivas`, and the only thing that ever
retried the call was the nightly sync ten hours later. Discord was answering
again a second later.

`request` now also retries **502, 503, 504 and a missing response** (reset
connection, timeout), with the same backoff ladder — but **only for GET, PUT,
DELETE and PATCH**. A transient error doesn't say whether the call got through,
and a POST that did is not harmless to send again: a token refresh rotates the
refresh token, so the retry would have gotten `invalid_grant` — which the
verification gate reads as a revoked grant and strips on. A 429 is retried
regardless of method, since Discord refused before anything was done. A 500 is
not retried: it is an error in Discord's handling of that particular call, not in
the path there.

`explainNothingGranted` moreover writes the status in the log line (`HTTP 504`).
The pod log has it too, but it only survives until the next deploy unless the
cluster collects logs.

## Config format reference

**The values live in the instance's own config, and only there** — for the
example in [k8s/configmap.yaml](k8s/configmap.yaml), with made-up values. This
section describes the *shape*; the instance's file carries the values and the
reasoning behind each individual choice.

The list used to be a copy of a prod config, headed "current". It did not hold
up: in a spot check, four of five keys had drifted — a duplicated `fee_id`, a
role name with the wrong case relative to the guild, and two that were never
updated when the troop names were rolled out the same day. A copy of a value
that changes is a second source of truth, and it always loses.

| Key | Form |
| --- | --- |
| `LOG_CHANNEL_ID` | channel id; empty = event log off, everything else unchanged |
| `LOG_MEMBER_EVENTS` | `join,leave,nickname,roles` — `off` or empty turns the scanner off |
| `SCOUTNET_SCOUT_ROLE` | role name. **Read by members**, so the guild's case |
| `SCOUTNET_EVENT_ROLE` | role name |
| `SCOUTNET_FEE_ROLES` | `feeId:kategori,…` |
| `SCOUTNET_DIVISION_ROLES` | `kategori:frågeId:rollMedDiv:rollUtanDiv,…`; `rollMedDiv` contains `{div}`, `{divnamn}` or both, and must have fixed text around them so that old roles can be removed |
| `SCOUTNET_CATEGORY_ROLES` | `kategori:rollnamn,…` — flat marker *in addition to* the division role |
| `SCOUTNET_ADOPTION_SCOPE` | `kategori:kategori+kategori,…` — which categories the members of the first one see in `/adoption-scoutid`, in their *own* troop. `kategori:*` sees everything, like an admin. Empty = admins only |
| `SCOUTNET_NICKNAME_SUFFIXES` | `kategori:suffixMedDiv:suffixUtanDiv,…`; `{div}` and `{divnamn}` are filled in |
| `SCOUTNET_DIVISION_LABELS` | `kategori:etikett,…` — a category whose division is called something else (`ist-a:ist-patrull`). Each distinct label becomes its own `/adoption-scoutid` option, and only admins and `*` scope cross between them. If it changes, the commands must be re-registered |
| `SCOUTNET_DIVISION_LABEL` | word, `avdelning` by default — what a division is called in replies and reports, and the name of the `/adoption-scoutid` option. A single word in indefinite form ("ingen patrull"). If it changes, the commands must be re-registered |
| `SCOUTNET_DIVISION_NAMES` | `värde:namn` or `kategori/värde:namn`, comma-separated — what `{divnamn}` looks up; the category's own row wins. Often a **second copy** of names that also build the server's channels; nothing detects the drift, so write out in both places that the other one exists |
| `SCOUTNET_NAME_OVERRIDES` | `medlemsnr:Förnamn:Efternamn,…` — replaces the ScoutNet name for someone who cannot get it changed there. Applied to the participant list in `getParticipants`, so nickname, audit and link cards see the same name; linking reads `nameOverride`. Personal data: only in a private ConfigMap or Secret |

The parsers live in [src/config.js](src/config.js) and are pinned by
`unit/config`, including what happens with broken input. The role configuration
used to live in `terraform.tfvars`, but those variables were removed when the
Container App was decommissioned: Terraform no longer manages anything the bot
reads.

Read a value from a running instance when you need the exact one:

```bash
kubectl -n <namespace> get cm discord-scoutid-config -o jsonpath='{.data.SCOUTNET_NICKNAME_SUFFIXES}'
```

## Nightly role sync — [src/refresh.js](src/refresh.js)

A CronJob ([k8s/refresh-cronjob.yaml](k8s/refresh-cronjob.yaml), 04:10 UTC)
runs `syncAllUserRoles` against the whole server and reports to the log channel.

**Why it exists:** nothing propagated ScoutNet changes on its own. A
participant who was assigned a troop stayed on `Deltagare-Väntande` until an
admin happened to type `/refresh-scoutid alla:true` — and the closer the event,
the more the assignments move. The work was already written; what was missing
was something that ran it without being told to.

**A CronJob and not a timer in the server**, for the same reason as the member
scanner: the Deployment runs `replicas: 2`, so an interval inside it would have
synced everything twice.

```bash
node src/refresh.js --dry-run          # show what it would change
kubectl -n <namespace> get cronjob discord-scoutid-refresh
```

From Discord, `/refresh-scoutid alla:true` does the same thing, without needing
cluster access.

Three properties that must hold if this changes:

- **Guild state is fetched once per run, not once per user.**
  `syncUserRoles` used to fetch the whole role list itself, so a run over 2,500
  linked people asked for a couple of hundred roles 2,500 times to conclude that
  nothing had changed. Now it takes `roleMap` and `member` from the caller, and
  `syncAllUserRoles` fetches both once. Pinned in `integration/syncall`.
- **The pause between writes is taken only when something was actually written.**
  200 ms per user regardless is eight minutes of sleep at 2,500 people to report
  that nothing happened. The real rate limit protection is the 429 retry in
  `http.js`.
- **The nightly job is silent when nothing changed.** It used to write a
  summary every night, on the argument that a scheduled job that logs nothing
  cannot be told apart from one that has stopped running. True — but the price
  was 365 lines a year saying nothing happened, and a channel that mostly says
  that is a channel people stop reading. Silence is therefore the normal state;
  a line means something moved.

  What replaces the heartbeat: a dead CronJob shows up as an old `LAST SCHEDULE`
  in `kubectl get cronjob`, and failures stay around via
  `failedJobsHistoryLimit`. If that is not enough, a *weekly heartbeat* restores
  the signal at a hundredth of the noise, and it needs no state — just a
  day-of-week check.

**Three formatters describe a sync result, and they must say the same thing.**
`describeChanges` in eventlog.js, `formatRefreshSummary` in refresh.js and
`formatChanges` in commands.js. The last one forgot the nickname while
`changedAnything` counted it — and a suffix change moves *every* member without
touching a single role, so the dry run ahead of the troop names on 2026-09-21
reported "240 med ändringar" and then wrote "Inga ändringar" 240 times. The one
run whose entire purpose was to show what would happen thus showed nothing.
`unit/commands` now pins that rendering and counting stay in step.

**The attachment carries its own dry run marker.** Over 2,000 characters the
report becomes a file, and the file is the half that gets saved and forwarded —
but `dryRunPrefix` was only on the message. A dry-run file therefore could not be
told apart from a live one, and the question it left open — were 240 people just
renamed? — could not be answered from the report at all. `dryRunPlain` is the
same marker without markup, for the same reason `formatAuditText` exists.

`/refresh-scoutid dryrun:true` runs the same thing from Discord without writing.
`dryRun` is a **parameter, never a module flag**: the server handles requests
concurrently, so a process-global flag would have silenced a real link that
happened to run at the same time. A dry run also never writes to the event
log — that channel is the record of what the bot *did*, and "would have done"
lines make it unreliable for the one question it exists for.

## Event log to Discord

[src/eventlog.js](src/eventlog.js) writes what the bot *did*, when it happened,
to a channel — preferably a moderator-only channel, since the lines carry names
and scoutids. `LOG_CHANNEL_ID` controls it; an empty value means the log is off
and everything else behaves identically.

**Why it exists:** the information was only in `kubectl logs`, that is, only as
long as the pod lived. Every deploy threw away who had linked, which roles they
got, and who had lost the Scout role and been stripped — exactly the questions
asked afterwards, when someone cannot see a channel and nobody remembers whether
the person even verified. `/audit-scoutid` answers the *state* question, never
the history, because nothing saved history.

Logged: successful `/linked-role` linking (with assigned roles), `/link-scoutid`
with who linked whom, role sync per user, and `/refresh-scoutid
alla:true` as a summary line plus one line per *changed* user.
`Overifierad` being set gets its own clearer line, since it is the only error an
admin cannot fix for the user.

**The event log writes names, never mentions.** A `<@id>` renders as
`@okänd-användare` for every client that does not happen to have the member
cached — in a guild this size, most of them, most of the time. The cause is the
silencing: `allowed_mentions: { parse: [] }` also leaves the user objects out of
the posted message, so the client has only the bare id. Such a mention cannot be
clicked either, so it cost the line its name and gave nothing back. The
silencing stays for a different reason: the lines are built from Discord nicks
and ScoutNet names, text chosen by others, and an `@everyone` in there would have
addressed the whole server from the bot.

`who()` in [src/eventlog.js](src/eventlog.js) is the shape: `**Namn**`, and **raw
id in code style** when the name is missing — it can be pasted into
`/status-scoutid personid:`, which the placeholder never could. That is why the
member scanner's `displayName` now returns `null` instead of `"okänd"`: a
placeholder would both have named nobody and hidden the id behind it.

The name sources: the member scanner resolves them from the snapshot (the audit
log only gives ids) and looks in `previous` for anyone who has already left. The
sync and refresh lines get theirs from the result — `syncUserRoles` and
`stripUnlinkedMember` return `name` from the member they already fetched, and
`syncAllUserRoles` fills it in even in its catch branches, which never reach
that return. The caller's name comes from `interaction.member` in `handler`. The
nickname line deliberately uses the *account* name: the nick is what changes and
already appears twice in the line.

The shape is now shared by `/refresh-scoutid alla:true` and `/audit-scoutid`, and `reportName` /
`reportNamePlain` in [src/guild.js](src/guild.js) is its only home — it used to
live only in eventlog.js, and the report wrote raw ids in the attachment and
`<@id>` in the message. The attachment's variant carries **no markup but keeps
the id next to the name**: a file renders nothing, and the file is the long list
an admin reads through and goes to when they need an id to paste into
`personid:`. The report is also sorted by name — 240 lines in storage order are
not readable even with names.

**A link that granted no roles says why.** The line used to end in
`→ inga roller`, which is the same text for "not registered for the event",
"cancelled registration" and "the roles do not exist in the server" — so it
logged that something was wrong without logging what, and the answer cannot be
reconstructed afterwards since it is a state in ScoutNet that has since changed.
It cost one person an evening on 2026-08-24: she linked, got only `Scout`, and
neither the log nor `/refresh-scoutid person:` ("Inga ändringar") mentioned that
she was not in the participant list.

The explanation comes from `roles.explainMissingRoles`, and two properties are
the whole point of its existence:

- **A ScoutNet outage is reported as an outage, never as absence.**
  The linking path queries with `allowIncomplete`, so "not registered" and
  "could not ask" both come back as `[scout]` — this is the only place that can
  still tell them apart. Writing out the unknown as a known no would only have
  moved `getDesiredRoles`' original bug into the log.
- **It never throws**, and it never carries `e.message` from ScoutNet: the
  string ends up in a Discord channel, and the API key is in the query string of
  the call that just failed. The detail belongs in the pod log.

`syncUserRoles` returns the same explanation as `note`, and `/refresh-scoutid
person:` appends it after "Inga ändringar" — which is true both for someone who
already has everything and for someone who could never get anything, that is,
the least useful true answer there is. It is only consulted when the wish list is
the bare marker, so someone who has their roles gets no note.

### Member events — [src/memberscan.js](src/memberscan.js)

Joins and leaves in the same channel, from a CronJob that fetches the member list
every ten minutes and compares it against the previous run. The snapshot lives in
Table Storage.

**Polling, not events**, because the bot speaks HTTP interactions and has no
gateway to receive `guildMemberAdd` on. The price is up to one interval of
delay, and that a kick cannot be told apart from leaving voluntarily — that
requires the audit log. The gain is that no second bot is needed, no privileged
gateway intent, and no process that must have been connected at the right
second: a gateway bot that has been down for an hour has lost that hour forever;
this one reports the change on the next run.

**A rejoin within the same interval shows up in `joined_at`.** The id is in both
snapshots, so the diff used to see only a cleared nickname — on 2026-10-08 a
linked participant left and rejoined within ten minutes, and nothing explained
why they suddenly lacked roles until the nightly sync. The snapshot therefore
carries `joined_at` as a third element (base-36 seconds, for size), and a
changed time is reported as `lämnade servern och gick med igen`, with a note
about the roles for someone who is linked. A snapshot without the field — written
before it existed — is not compared on it, otherwise the first run would have
announced everyone.

**A CronJob and not a timer in the server** because the Deployment runs
`replicas: 2` — an interval inside it would report every join twice. That is
also why the snapshot must live in Table Storage and not in process memory.

`LOG_MEMBER_EVENTS` selects what is reported: `join`, `leave`, `nickname`,
`roles`; `off` or empty turns the scanner off entirely.

**`roles` reports only role changes made by someone *other than the bot***, read
from Discord's audit log and filtered on the bot's own user id. The bot already
logs its own changes the moment they happen, so a diff-based report would mostly
have repeated itself — a `/refresh-scoutid alla:true` would have become one line
per user, twice. What remains is the one thing the event log can never see: a
moderator changing roles in Discord's UI, with the name of who did it.

The audit log is also the only source that *knows* who did something, and that
requires **View Audit Log** on the bot's role (+128 → `402653312`). The role is a
managed integration role, so the bit is set by hand in Server Settings → Roles;
Terraform does not own it. If it is missing, the scanner logs a warning and
skips the category — nothing else is affected. It is off by default for exactly
that reason.

**Kick and ban are told apart from leaving voluntarily** with the same
permission. Without an audit entry the departure is genuinely unknown — that
covers both leaving voluntarily and an unreadable audit log — so the line says
`är inte längre medlem` and claims nothing. With an entry it becomes
`kickad av @X — anledning: …` or `bannad av @X`. Ban beats kick when both exist
for the same person; reporting "kickad" for someone who ended up banned
understates what happened. The categories degrade **differently** without the
permission, on purpose: role changes are *skipped* (falling back to the diff
would have produced the bot's own echo), while departures are reported anyway,
just without the breakdown.

**One cursor per action type**, not one shared across the whole log. A shared
one would have let a burst of one type crowd out another: `/refresh-scoutid
alla:true` writes one entry per changed user, and a kick in the same window would
have fallen under the cap and been skipped forever when the cursor moved past
it. Per type, each fetch can also filter on the server side, so a chatty type
costs a quiet one nothing.

**An empty log seeds to the beginning, not to "now".** Kicks and bans are rare,
so a guild that has never had one returns `null` — and seeding `null` leaves the
cursor `null`, which makes the next run seed again on the very first kick that
happens and swallow it. If there is no history, there is nothing to skip.

**The cursor is an audit log id, not a timestamp**, and it is stored in the same
entity as the snapshot. Two entities could have fallen out of step after a
partial failure, and the mismatch would either have duplicated or lost entries.
Pagination goes *backwards* with `before`: Discord returns newest first, so
`?after=X&limit=100` gives the 100 newest entries above X — if 150 had
accumulated, the 50 closest to X are missing, and moving the cursor past them
skips them forever. A `/refresh-scoutid alla:true` writes one entry per changed
user, so filling a 100 window is an ordinary Tuesday here.

Two properties that must hold:

- **The snapshot is saved only after the report has been written.** If the
  write fails, it is left untouched, so the next run reports the same diff
  again. In an audit log, a duplicate on retry is cheaper than a gap. That is why
  the code throws an error instead of calling `process.exit(1)` in the middle of
  the function — saving is the next statement, and control flow that relies on
  exit aborting is one refactoring away from writing anyway.
- **The first run seeds a baseline silently.** Announcing every existing
  member as newly arrived would bury the channel and teach everyone to ignore it.

`/scan-scoutid` runs the same `runMemberScan` as the CronJob, directly, for
anyone who does not want to wait for the schedule. `dryrun:true` shows what it
would report without posting or moving the snapshot — the lines come back in
the reply instead.

**Dry run collects lines in a sink, not via a global flag.** The formatters
return strings (`formatMemberJoined` etc.) instead of logging themselves.
They used to log internally, so `dryrun:true` queued the lines and the flush
timer posted them a few seconds later — a dry run that was not dry. A
process-global dry-run flag would have been the wrong fix: the server handles
requests concurrently, so it would have silenced a link that happened to log
right then. A manual run can overlap the CronJob;
the worst case is that the same change is reported twice, which is the
trade-off the whole log makes on purpose.

```bash
node src/memberscan.js --dry-run      # print what it would report
kubectl -n <namespace> get cronjob discord-scoutid-memberscan
```

**The snapshot is chunked across properties and checksummed on length.** A
Table Storage property holds 32K UTF-16 *characters*, not 64K bytes as is often
written. Exactly 32768 characters is rejected with `PropertyValueTooLarge`; at
16384 characters Azurite returned the data *silently corrupted* (an `ä` came back
as two replacement characters), while 8192 round-tripped 2500 members
identically. Hence 8192, and hence `chars` is stored: a snapshot that does not
have the right length is treated as absent, so the scanner seeds a new baseline
instead of reporting a diff full of members who never joined and never left.

Three properties that must hold if the file changes:

- **Never throws on to the caller.** A failed log write must not turn a
  successful link into an error for the user.
- **Never delays the caller.** `logEvent` buffers and returns; the write
  happens on a timer, so a sluggish Discord API cannot slow down
  `/refresh-scoutid`.
- **The buffer is flushed on shutdown.** `flushEventLog()` is awaited in the
  SIGTERM chain in [src/server.js](src/server.js), *after* `pendingWork` — flush
  before it and you miss whatever a slash command logs on its way out.

The bot's role needs only Manage Roles + Manage Nicknames (`402653184`, plus
View Audit Log for the member scanner), that is, neither View Channels nor Send
Messages globally. So it can write to the log channel only thanks to a channel
overwrite there. **A 403 here means the overwrite is missing, not that the token
is wrong.**

## Audit and consistency checks

The audit logic lives in [src/audit.js](src/audit.js) and runs either via a slash command or on a schedule.

### Categories that are checked

1. **Scout role without a storage link** — users with the Scout role but no ScoutID link in Table Storage
2. **Missing the Scout role *and* has no valid Discord connection** — the Discord Linked Role has dropped off (disconnected app, left/rejoined the server). The user must re-verify via `/linked-role` themselves since Scout is a managed role
3. **Linked without stored Discord tokens** — the link is enough for roles and nicknames but not for talking to Discord on the user's behalf, so `updateMetadata` cannot push Linked Role metadata. The failure is silent: everything works until the Scout role drops off, and then neither an admin nor the bot can fix it — the person must rerun `/linked-role` themselves. **`/link-scoutid` does not fix this**, it only creates the link. Exactly what the Redis wipe on 2026-05-26 left behind, since links and tokens disappeared together
4. **Storage link without a guild member** — old links for users who have left the server. Cleaned up with `node src/prune.js`; new ones cannot arise from the linking flow, only from someone leaving
5. **Cancelled in ScoutNet** — linked users with `cancelled_date` set
6. **Name mismatches** — the Discord nickname does not match the ScoutNet name
7. **Missing static roles** — roles the bot would assign that do not exist in the guild
8. **Missing division roles** — `Deltagare-{nr}` etc. that ScoutNet refers to but that do not exist
9. **Unknown fee_id** — a `fee_id` in ScoutNet without a mapping in `SCOUTNET_FEE_ROLES`
10. **Bot hierarchy/permissions** — roles above the bot's position, or missing `MANAGE_ROLES`/`MANAGE_NICKNAMES`
11. **Role drift** — per user: which roles are missing / which should not be there, from the same `planRoles` the sync writes from
12. **Multiple division roles** — users who have e.g. `Deltagare-05` and `Deltagare-07` at the same time
13. **Wrong nickname suffix** — users where the `(X)` in the nick does not match the expected value

The audit is entirely read-only — no `addRole`/`removeRole`/nickname calls — so it
can be run locally against prod credentials when the slash command is not enough. Since
the gate got two proofs, **category 2 asks both**: a member without the Scout role but
with a live OAuth grant is not a finding, but a line in the category's `note`. Before that
it listed 17 people who were in no danger at all, with identical advice none of
them needed — and an audit that shouts as loudly about a non-problem as about a
problem is one nobody reads. The probe is a `GET`, so the audit is still read-only.

**A finding is data, not a line.** Each category returns items as
`{ userId, text }` — `userId` omitted for findings that do not concern a member — and
the formatters put the name in front: `reportName` in the message, `reportNamePlain`
in the attachment, the same form as `/refresh-scoutid alla:true`. Previously each
category wrote `<@id> (nick)` itself, the mention rendered as @okänd-användare, and
the attachment had to resolve it again with a regex. Over 2,000 characters the report becomes a
`.txt`; `formatAuditText` strips markup from the text and underlines the headings.
A category that could not run sets `skipped` instead of a
parenthetical line among the findings.

**The heading counts people, not just findings.** One person can appear in four
categories, so "23 avvikelser" ("23 deviations") read as an emergency when the truth was two
members who needed to do something. `totals.affectedUsers` is the number of unique
`userId` among the findings. It was previously picked out of the rendered text by
matching `<@id>` — a parser over the program's own output.

### Commands

**One command per question.** They grew together, and two of them answered the same thing:
`/status-scoutid` without arguments ran `runAudit()` and wrote its summary —
the same computation over the same data as `/audit-scoutid`, just shorter. A person
must therefore be given since 2026-08-21.

| Command | Verb | The question it answers |
| --- | --- | --- |
| `/refresh-scoutid` | **changes** | what the roles should be, and sets them (`dryrun:true` shows without changing) |
| `/audit-scoutid` | inspects | what is inconsistent, right now |
| `/adoption-scoutid` | inspects | how many of those registered have linked, per group — for a leader: where each person in the troop stands, with `@username` for those who are in the server |
| `/status-scoutid person:` | inspects | everything the bot knows about a person |
| `/scan-scoutid` | **changes** | what has happened since the last run (member events) |

#### `personid:` — the way around the person picker

`/refresh-scoutid`, `/status-scoutid` and `/link-scoutid` take **`personid:`**
(a raw Discord user id) alongside `person:`. The reason is that the picker does not
reach everyone: the server has a rules gate (`MEMBER_VERIFICATION_GATE_ENABLED`), and a
member who has not accepted the rules is `pending` — Discord hides them from
every person picker and from mention autocomplete. They are in the guild, can carry a
link, roles and a nickname, and are thus exactly the ones an admin most often needs to fix.
In a server with a rules gate a significant share of the members can be pending —
measured once at just over a fifth — and an incorrect link could not be
corrected because the person could not be selected.

Three properties to keep:

- **Both `person:` and `personid:` set is an error, not a choice.** They can point
  to different people, and letting one win would have changed the wrong user
  about every other time.
- **`scoutid:` comes first in `/link-scoutid`.** Discord rejects a required
  argument placed after an optional one, and neither of the two person variants
  can be required when either one will do.
- **The replies mention the rules gate when it is set.** A pending member receives
  roles and nicknames just like everyone else and still sees no channel, so a
  successful sync and an ineffective sync look the same from the outside. `pendingNote`
  is what tells them apart, and it never throws — it comments on a reply that
  is correct without it.

The definitions live in [src/discord.js](src/discord.js), so **a change here
requires the commands to be re-registered** — the code alone is not enough:

```bash
docker run --rm --env-file .env ghcr.io/scouterna/discord-scoutid-linked-role:<sha> node src/register.js
```

**The audit's role drift and the sync compute with the same function**, `roles.planRoles`.
Category 11 previously reimplemented the computation, and the two said different things:
the audit did not count `Overifierad` as wrongly held, the sync removed it. It
deliberately does *not* call the whole dry-run sync — that runs the verification probe, which can
renew and save a token and thus write, and it computes nicknames that
categories 6 and 13 already check. What differed was the role computation, and it
now lives in one place. Kept as an intentional difference: the audit skips
members the bot cannot change, since their drift is a finding nobody can act on.

**Role drift and suffix read the participants the audit has already fetched**, via
`getDesiredRoles(id, { participants })` and the same option on
`getNicknameSuffix`. They previously fetched per member, inside `catch { continue }`:
if the cache expired mid-audit and ScoutNet was down, every member was skipped,
and the category said "ingen drift" ("no drift") — exactly the answer an outage must never give. With
the snapshot there is no second fetch that can fail; an outage fails the audit
where the participants are fetched, visibly.

- `/audit-scoutid` — full report (admin). File attachment if >2000 characters.
- `/scan-scoutid` — runs the member scanner now (admin). `dryrun:true` = show without posting.
- `/refresh-scoutid` — sync roles. `person:` one user, `alla:true` the whole
  server (admin), `dryrun:true` shows without changing. The slash commands' flags
  are named **`dryrun`**, not `torrkör` — the name is an interface admins type.
- `/status-scoutid person:` — detailed status for one user. Either
  `person:` or `personid:` is required.
- `/adoption-scoutid` — how many of those registered have linked, per group (admin), or for a leader their own troop and for an IST their own patrol. `avdelning:12` shows a troop as its leaders see it (admin), `ist-patrull:07` a patrol — the value or its name from `SCOUTNET_DIVISION_NAMES`, and the option is named whatever `SCOUTNET_DIVISION_LABEL` says.
  `saknas:true` lists the names.

  **Troops and patrols are different kinds, each with its own option**
  (`divisionKinds` in [src/config.js](src/config.js)). Each distinct
  category set in `SCOUTNET_ADOPTION_SCOPE` is a view, and the view's *label* —
  `SCOUTNET_DIVISION_LABELS` for its first category, otherwise
  `SCOUTNET_DIVISION_LABEL` — is its option: `avdelning:` and `ist-patrull:`.
  Troops and patrols are both numbered from 01, so a shared option would have
  made `avdelning:07` a report over two groups that have nothing to do with
  each other — and let a troop leader read a patrol. **The boundary is
  crossed only by admins and `*` scope**: a leader who asks for `ist-patrull:` is denied
  just like one who asks for another troop, and likewise an IST who asks for
  `avdelning:` (`planDivisionRequest`, pure and tested). The own view is looked
  up by the *set*, not by the first category, so that a scoped member who lists
  `ist-b+ist-a` does not get the wrong label. A name opens only the group the name belongs
  to: the lookup falls back to the shared names, and without that
  check a shared name would have opened every group with the same value.

  **The grouping comes entirely from the config** — [src/adoption.js](src/adoption.js)
  names no category. `SCOUTNET_FEE_ROLES` gives the category,
  `SCOUTNET_DIVISION_ROLES` decides whether it is split and on which question, and
  `SCOUTNET_CATEGORY_ROLES` gives the heading name. A category without division config is
  *one* group; if it gets a row in `SCOUTNET_DIVISION_ROLES` it is split without a
  code change. That is exactly what is needed the day a category's split exists
  in a ScoutNet question — until then it cannot be split, and several
  `fee_id` pointing to the same category say nothing about who does what.

  The heading mirrors the config: a category without a flat role is labeled with its key,
  so `1003:cmt` gives "cmt" and `1003:CMT` gives "CMT". The role lookup is
  case-insensitive, so the choice is free.

  **Anyone who does not land in any group is counted under "Utanför grupperna" ("Outside the groups"), with a reason.**
  The groups alone answer "how many have linked" and silently leave out each
  one the grouping could not place — that is, exactly those for whom something is wrong. Four
  reasons, with four different owners, and they are kept apart for that reason:

  | Reason | What it means |
  | --- | --- |
  | Cancelled in ScoutNet | Outside `total` too — they are not anyone we are waiting for, so counting them would have pushed the coverage figure down with people who are not missing. Listed only if they are linked anyway: they keep their roles until the sync runs |
  | Without `fee_id` | Unconfirmed and unpaid registration. ScoutNet's side, and may resolve itself |
  | `fee_id` without mapping | Our side: the row is missing in `SCOUTNET_FEE_ROLES`. The two look the same in the data, and are told apart here or nowhere |
  | Linked without registration | Has a link but is not in the participant list. Carries their Discord id, since that is what `/status-scoutid personid:` takes |

  **Leaders see their own troop.** The command is therefore no longer hidden from
  non-admins (`default_member_permissions` is absent), and the gate sits in the
  handler: an admin without arguments gets the whole report, an admin with `avdelning:` one
  troop, and anyone whose category has a row in `SCOUTNET_ADOPTION_SCOPE` their
  own. Everyone else is denied. If you want to hide the command in the picker for participants, that is done
  in Server Settings → Integrations; the gate in the code applies regardless.

  **`*` instead of a category list sees everything**, just like an admin: the whole
  report, and any troop at all with `avdelning:`. It exists for the
  event's staff (`cmt:*`), who need the overview without being
  Discord administrators — granting Administrator for the sake of a report would have granted
  far more than the report. Same rule as for the leaders: the category is read from
  ScoutNet via their own link, not from the role, so a CMT member who has not linked
  is denied.

  The troop is read from **ScoutNet via the leader's own link**, not from the roles —
  the roles are derived from the same response but can lag a night behind. A leader who has not
  linked can thus not run it, which is right: without a link the bot does not know
  who they are.

  The view lists where each person is *stuck*, in the order the path goes, since each
  step has a different next action: not linked · linked but not in the server ·
  not accepted the rules · `Overifierad` · in. **Everyone is named, including those who
  are in**, one per line: the first version only counted those in and wrote the
  others as a comma-separated paragraph, and a leader could neither see who
  had gotten in nor find a name among 34. The explanations are in Discord's
  small text (`-#`) so the names carry the weight. Two limitations are deliberate:

  - **"Not linked" cannot be split** into "in the server but not linked" and
    "never joined". Without a link there is nothing that ties a Discord account to
    a scoutid, and guessing on nicknames would have given confident answers that are wrong.
    The page says so outright.
  - **`Overifierad` is read from the role, not from the OAuth probe.** The probe can renew
    and save a token, thus write, and the report must be read-only. The price
    is up to a day's lag — the sync's own pace.

  **Anyone who is in the server is followed by their Discord username**, as
  `@name`. That is what a leader types to mention someone the name does not
  find: the nickname is ScoutNet's name and Discord's search matches only from the
  start, so a surname alone gives no hit and a common first name
  drowns among thirty. It is shown as code, since a username may
  contain `__` and would otherwise have been shown underlined — that is, as a name nobody
  can type. The username is read from the member list, so a linked account that
  is not in the server has nothing here, and it cannot be mentioned anyway. What is
  shown are the accounts that *reached* the step: for someone who is in, a second,
  stray account is not what anyone should look for.

  **The usernames give way before the names** (`divisionReply`, pure and tested). A
  username is up to 32 characters and a full troop forty people, so
  they can be what takes the reply over Discord's limit of 2000. The list of who
  stands where is what the leader asked for, and a username is looked up for one
  person now and then — so a reply that does not fit drops the usernames from the
  message first and has them in the attached file, and becomes a
  summary line with everything in the file only if not even the names fit.

  Two things to keep if the file changes: **an empty category writes no lines**
  (four empty headings teach people to skim past them the day one of them is not empty), and
  **no markup in the attachment** — Discord renders nothing in a file, so a backtick
  comes out as a backtick. The same thing `formatAuditText` exists for.

## Requirements on the Discord server

**The bot creates no roles.** The roles must exist in the server with the names
the config specifies — `SCOUTNET_SCOUT_ROLE`, `SCOUTNET_EVENT_ROLE`, every
`rollMedDiv`/`rollUtanDiv` in `SCOUTNET_DIVISION_ROLES` for every division
ScoutNet can respond with, every role in `SCOUTNET_CATEGORY_ROLES`, and one role per
category without division config, named after the category. The bot looks them up by
name (case-insensitively) and **silently** skips one that does not exist, so a role
renamed on one side simply stops being handed out — the audit's categories 7 and 8 are
what see it. Who owns the roles (by hand or Terraform) is the
instance's business; write in that repo which config row each role corresponds to.

`SCOUTNET_SCOUT_ROLE` is special: a **managed Linked Role**, created in
Discord's interface against the `verified` metadata — never by the bot and not by
Terraform. See the section on the Developer Portal for why the requirement must not be turned on
before the code.

**Two categories can share a division pattern** — e.g. two travel groups whose
patrols share numbering, both `IST-Patrull-{div}`, each with its own flat
marker that is also the category's pending role (`+` in `SCOUTNET_CATEGORY_ROLES`).
The marker is then handed out directly and stays when the division arrives. Two things
follow: `divisionPatterns` returns each pattern once, otherwise an old
division role was removed twice; and `getDesiredRoles` deduplicates, since
the marker is requested both as a marker and as a pending role. Both are pinned in
`integration/roles`.

**Deleting a role the bot has handed out requires an order**: change the config and
sync first, then delete. A deleted role disappears from everyone at once, and
if it does so while the bot is still managing it, it shows up in no log.
