# 009. Answer liveness without dependencies, and readiness with storage

Status: Accepted · recorded 2026-12-10

## Context

Kubernetes restarts a pod that fails liveness, and stops routing to one that
fails readiness. A probe that read Table Storage for both would turn one
storage hiccup into every replica restarting at once – a degraded service made
into none. A pod that cannot reach the table, though, answers every interaction
wrongly and should not get traffic.

## Decision

We answer `/healthz` (liveness) from the process alone, and `/readyz`
(readiness) with a cheap read against Table Storage, cached for five seconds
with one shared call in flight.

## Consequences

- A storage outage takes the pods out of the Service but restarts nothing.
- A storage outage also blocks rollouts, because the rollout waits for a Ready
  pod.
