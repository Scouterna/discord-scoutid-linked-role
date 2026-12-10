# 002. Keep the app generic, and each instance in its own repository

Status: Accepted · 2026-08-13

## Context

The bot serves any Discord server whose members register through ScoutNet. It
started inside one event's deployment, with its Terraform, DNS, storage
account, role mapping and manifests in this repository. One event's
infrastructure inside a generic, public app made every other use a fork, and
put hostnames and operational detail where anyone could read them.

## Decision

We build an image here and nothing else. An instance – its event, host,
namespace, storage, role mapping, secrets and manifests – lives in that
instance's own infrastructure repository, which pins an image tag. `k8s/` is a
complete example with made-up values that CI builds but never applies, and CI
fails on names that belong to a particular deployment.

## Consequences

- A new instance needs no change here, and this repository can stay public.
- No CI here has cluster or cloud access.
- A change that needs a matching instance change – a new env var, a new role –
  is two pull requests in two repositories, and the README is the contract
  between them.
