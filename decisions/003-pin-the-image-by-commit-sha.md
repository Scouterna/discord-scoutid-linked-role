# 003. Pin the image by commit SHA

Status: Accepted · 2026-08-12

## Context

An instance runs an image tag from this repository. A tag that moves – `latest`
– names two different images over time. On the earlier platform that silently
kept an old container running; on Kubernetes it makes a rollout and a rollback
ambiguous, and a GitOps engine cannot see a moving tag move.

## Decision

We tag every published image with the short commit SHA it was built from, and
publish no moving tag. The example kustomization carries a deliberate
placeholder, so an apply without a pinned tag fails on `ImagePullBackOff`
instead of shipping something unintended.

## Consequences

- What runs is exactly one commit, and a rollback is a one-line change.
- A release is a commit in the instance's repository, never something that
  happens on its own.
