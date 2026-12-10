# 012. Keep the nightly sync silent when nothing changed

Status: Accepted · 2026-08-24

## Context

The nightly sync wrote a summary to the log channel every night, on the
argument that a scheduled job that logs nothing cannot be told apart from one
that has stopped. That is true, but it cost 365 lines a year saying nothing
happened, and a channel that mostly says that is one people stop reading.

## Decision

We write to the log channel only when a sync changed something. A stopped job
shows as an old last schedule on the CronJob, and failed Jobs are kept.

## Consequences

- A line in the channel always means something moved.
- Noticing a dead job takes someone looking at the cluster.

## Alternatives considered

- A nightly summary – the noise described above.
- A weekly heartbeat – a hundredth of the noise and no state; the fallback if
  silence proves too quiet.
