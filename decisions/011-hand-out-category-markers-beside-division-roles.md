# 011. Hand out category markers beside division roles

Status: Accepted · 2026-08-17

## Context

Discord's AutoMod can only exempt roles, and at most 20 of them. A filter for
"everyone except participants" would need one exempt role per division, which
runs past the cap on any real event.

## Decision

We hand out a flat marker role per category (`SCOUTNET_CATEGORY_ROLES`) in
addition to the division role, so a leader in division 12 has both
`Ledare-12` and the leaders' marker. A category may deliberately have no
marker, because that absence is what lets a filter hit exactly that category.

## Consequences

- An AutoMod rule exempts a handful of markers instead of one role per
  division.
- A marker is a contract with the server: changing who gets one takes the
  bot's config first, then a full refresh, then the AutoMod change – the
  reverse blocks the exempted members in between. Renaming one in place is
  free, because AutoMod points at the role's id.
- A hoisted marker is shown as a heading in the member list, so its name is
  member-facing text.
