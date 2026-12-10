# 006. Gate verification on two proofs

Status: Accepted · 2026-08-20

## Context

The bot decides who is verified, and strips every bot-managed role from anyone
who is not. The strongest proof is the `Scout` role: a connection-gated role
Discord grants through its own Link flow and revokes when the user disconnects
the app, which the bot cannot forge. But Discord grants it only when a user
clicks Link, so it cannot be backfilled – when the role was rebuilt on
2026-08-20, all 18 members who had it lost it, and no API could give it back.

## Decision

We treat a member as verified when either proof holds:

1. They have the Scout role.
2. Discord answers for their stored OAuth token – the same grant, seen from the
   other side.

The role is checked first because it is free; the network probe runs only for
those without it. The probe has three answers – accepted, rejected, unknown –
and unknown changes nothing ([ADR 007](007-never-read-an-unknown-as-a-no.md)). A
missing token counts as rejected, or `/link-scoutid` would be a permanent way
around the gate. A member who fails both is stripped and given `Overifierad`,
and their link is kept so they can verify again without an admin.

## Consequences

- No member has to verify again when the role is rebuilt or migrated.
- Each sync costs one Discord request per member without the role.

## Alternatives considered

- Both proofs required – during a migration most members have a grant and no
  role, and every one of them would be stripped.
