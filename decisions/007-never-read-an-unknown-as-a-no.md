# 007. Never read an unknown as a no

Status: Accepted · 2026-10-06

## Context

Most of the bot's answers remove something. "Not registered for the event"
removes the event, category and division roles; "grant revoked" strips a member
at the gate. Twice, an answer the bot did not actually have was read as one of
those. A ScoutNet outage was swallowed and answered as "not registered", so a
full refresh stripped everyone it reached and reported success. A Discord 403 on
the grant probe was read as revoked and stripped a member nine minutes after they
linked – but revocation gives 401; a 403 is a live token refused for another
reason, and a refresh cannot change it.

## Decision

We make every source that can fail answer "unknown" distinctly from "no", and
change nothing on unknown:

- Fetching what a member should have throws when ScoutNet cannot be reached,
  and a sync aborts before its first write. A bulk sync fetches once up front
  and fails once.
- The grant probe answers accepted, rejected (401 after a refresh, or
  `invalid_grant`) or unknown (no answer, or 403).
- Stripping a member who has lost the Scout role still runs during an outage,
  because it needs no ScoutNet.

The one exception is the linking flow, which only adds roles: there an
incomplete answer may grant what it can, rather than fail a verification that
otherwise went through.

## Consequences

- An outage delays changes; it never makes them.
- A sync during an outage fails loudly instead of succeeding wrongly.
- Every new data source needs its own unknown, decided before its first use.
