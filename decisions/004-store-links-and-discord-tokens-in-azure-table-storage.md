# 004. Store links and Discord tokens in Azure Table Storage

Status: Accepted · 2026-05-26

## Context

The bot keeps one irreplaceable thing: the link between a Discord account and a
member number. Losing it means every member verifies again. It also keeps each
member's Discord OAuth tokens, whose refresh tokens last for months and let the
bot push metadata in the background and probe whether a grant is alive
([ADR 006](006-gate-verification-on-two-proofs.md)). Access is light: writes at
linking, reads in the nightly sync and the audit.

The first store was Azure Cache for Redis on the Basic tier, which has no
persistence. On 2026-05-26 a node restart wiped every link and token.

## Decision

We store links, Discord tokens and OAuth state in Azure Table Storage with
locally redundant storage. State carries an `expiresAt` field and expires
lazily, because the service has no TTL. The ScoutNet participant list is cached
in process memory instead, because it exceeds the 64 KB property limit and is
cheap to fetch again.

## Consequences

- The data survives restarts and maintenance, and the storage costs almost
  nothing.
- Table Storage has no soft delete and no point-in-time restore, so a daily
  export to another account is the only backup (see `k8s/AGENTS.md`).
- The table stays where it is when the compute moves, so a platform move needs
  no data migration.
