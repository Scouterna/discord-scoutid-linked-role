# 005. Keep no ScoutID tokens, and take the name from ScoutNet

Status: Accepted · 2026-08-21

## Context

The bot stored each member's ScoutID tokens after linking. Nothing could use
them: the access token expires within an hour and nothing refreshed it, so every
later call failed – 16 of 16 when it was measured. All they could fetch was a
name and an email, outside the Linked Role schema. The name that matters is
ScoutNet's: the nickname is built from it, and the audit compares against it.

## Decision

We use ScoutID only at linking, with a token seconds old, to learn the
person's scoutid, and store no ScoutID token. The connection card's
`platform_username` is set to the ScoutNet name, which the nickname already
shows in the server – never the scoutid, which is admin-facing. A failure to
fetch that name never stops the metadata push.

## Consequences

- No credential is kept that nothing can use.
- A push during a ScoutNet outage empties the displayed name until the next
  successful push, because Discord's `PUT` replaces the whole object.
- The retired `scoutid-token` partition's old rows are inert.
