# 008. Run periodic work as CronJobs

Status: Accepted · 2026-08-19

## Context

The nightly role sync and the member scan run on a schedule. The server runs
two replicas, so it stays up through rollouts and node drains. An interval
inside the server would run once per replica – syncing every member twice, and
reporting every join twice.

## Decision

We run each scheduled task as a Kubernetes CronJob that starts the image with
its own entry point (`src/refresh.js`, `src/memberscan.js`), and the matching
slash command runs the same function on demand. Inside the server, a timer is
used only for work whose result is per replica, such as the adoption metrics.

## Consequences

- Each task runs once, whatever the replica count, and its history and failures
  are visible as Jobs.
- A failed Job notifies nobody unless the cluster routes its failures
  somewhere – an instance's concern, not the app's.
