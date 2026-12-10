# 010. Serve metrics on a port of their own, as counts only

Status: Accepted · 2026-12-10

## Context

Adoption per division is useful on a dashboard and not something to publish.
The ingress routes the app's `PORT` to the internet, and whatever metrics carry
ends up in storage the whole organization can read. The adoption computation
holds names and member numbers.

## Decision

We serve `/metrics` only on `METRICS_PORT`, never on `PORT`, and only counts
leave the process – a test feeds in real names and numbers and requires that
none appear in the output. Each replica computes the values on a ten-minute
timer rather than per scrape, and the text format is written by hand rather
than with `prom-client`.

## Consequences

- Nothing about a person can reach the metrics, by construction rather than by
  care.
- Replicas report the same values, so a dashboard takes `max`, not `sum`.
- One less dependency to keep patched, and one small formatter to keep correct.
