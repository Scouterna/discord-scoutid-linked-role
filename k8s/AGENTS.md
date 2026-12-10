# Build & Deploy

**This repo builds an image and nothing else.**
[.github/workflows/publish.yml](../.github/workflows/publish.yml) runs lint, format
and the tests and then pushes `ghcr.io/scouterna/discord-scoutid-linked-role:<sha7>`.
It deploys nothing: an instance pins a tag in its own infra repo and handles its
own secrets, its config and its operations. No CI here has cluster access, and
the repo is public and generic — instance-specific values, hostnames and
operational commands belong in the instance's repo, not here.

This directory is an **example**: a complete set of manifests (Deployment, PDB,
Service, Ingress, ConfigMap with made-up values, three CronJobs and a restore
job) that shows what an instance needs. `publish.yml` builds it with
`kustomize` so that it does not rot, but never applies it. The tag in the
kustomization is a deliberate placeholder, so an apply without a pinned tag
fails with `ImagePullBackOff` instead of shipping something unintended.

**Pin the git SHA, never `latest`.** The reason changed with the platform but
the rule stayed: on Container Apps a moving tag silently kept the old container
running; on Kubernetes it makes rollouts and rollbacks ambiguous, because two
different images share one name — and a GitOps engine does not see a moving tag
move.

**Register slash commands** (rarely; the definitions rarely change):

```bash
docker run --rm --env-file .env ghcr.io/scouterna/discord-scoutid-linked-role:<sha> node src/register.js
```

## Backup and restore

**Table Storage has no soft delete and no point-in-time restore** — unlike blobs.
An export is the only backup that exists, so
[k8s/backup-cronjob.yaml](backup-cronjob.yaml) runs daily at 03:15 UTC and
writes a JSON snapshot to a blob container on **a different storage account**
(`BACKUP_CONNECTION_STRING`), ideally in a different resource group and with
blob versioning and soft delete. A backup sitting beside the data does not
survive the case worth planning for — deletion of the account or its resource
group — and a delete lock on the data account may not be available to the
people running the bot. Expire old blobs with a lifecycle rule scoped to the
backup container's prefix: if the backup account holds anything else (Terraform
state, say), an unscoped rule deletes that too.

The `state` partition is excluded: OAuth state is ephemeral with a 10-minute
expiry. Everything else is kept — the `link` rows are the irreplaceable part,
since losing them means every user must re-verify, while tokens merely force a
re-auth.

Three properties worth preserving if this is ever edited: it paginates
explicitly (the service caps a page at 1000 entities and the CLI does not follow
the marker, so a single call silently truncates once enough people link), it
refuses to upload a snapshot containing zero `link` rows, and it hands the
marker back in the form the CLI takes it.

That last one is not obvious and cost twelve days of backups. `az storage entity
query` returns `nextMarker` as an object, `{nextpartitionkey, nextrowkey}`, but
`--marker` wants `nextpartitionkey=… nextrowkey=…` as separate words. The job
printed the object and passed that string back, which the CLI rejects — so the
pagination, written for the day the table passed 1000 entities, failed on that
very day, and every run after it. Nothing noticed: a failed Job notifies nobody
unless the cluster routes its failures somewhere. Test a change against a table
of more than 1000 entities, not an empty one.

**Restoring** — [k8s/backup-restore-job.yaml](backup-restore-job.yaml),
applied by hand, never part of the kustomization. It defaults to a scratch table
and refuses to touch the live table unless `ALLOW_PRODUCTION_RESTORE=yes`, so
running it unedited cannot overwrite production. **Under GitOps with self-heal,
never commit it where the sync picks it up**: after you delete the finished Job
the engine would recreate it and run the restore again.

Verified end to end in August 2026: every entity exported, restored into a
scratch table, and compared against the live table — byte-identical. Repeat
that comparison after changing either job; a backup that has never been restored
is not a backup.

## Why rollouts are safe

Four settings work together, and removing any one reintroduces dropped
requests. This was measured, not assumed — before the preStop hook a rollout
dropped 5 of 559 requests; after, 0 of 254.

- `maxUnavailable: 0` keeps a Ready pod throughout, so Discord's 3-second
  interaction ACK is always met. It does **not** stop traffic reaching a
  terminating pod — that is what the next item is for.
- A **PodDisruptionBudget** ([k8s/pdb.yaml](pdb.yaml)), `minAvailable: 1`,
  because `maxUnavailable: 0` only constrains what the Deployment controller
  does to its own ReplicaSets. A node drain is a different mechanism — a
  managed node image upgrade, an autoscaler scale-down, a `kubectl drain` by a cluster
  admin — and it evicts pods without consulting the rollout strategy at all.
  The anti-affinity is `preferred`, so both replicas may share a node and go
  together. A shared cluster is upgraded by someone who is not watching this
  app.
- A **10s `preStop` sleep**, because pod deletion and endpoint removal are
  concurrent: traefik keeps routing here briefly after termination begins.
- A **SIGTERM handler** in [src/server.js](../src/server.js) that drains open
  connections *and* waits for background work. Slash commands ACK immediately
  and do the real work ~1s later, so that work outlives the HTTP response;
  without the wait a deploy kills it after the user was told it was accepted.
  This requires `CMD ["node", …]` (exec form) so node is PID 1 and receives the
  signal at all — under `npm start` it never arrives.

## The health probes answer differently on purpose

`/healthz` is liveness and does **not** depend on anything outside the process.
`/readyz` is readiness and does a cheap read against Table Storage. `/` is
unchanged, the landing page.

The difference is the whole point. Liveness restarts the pod, so a Table
Storage hiccup on a shared readiness probe would have restarted every replica
at once — a degraded service turned into no service. Readiness, on the other
hand, *should* depend on storage: a pod that cannot reach the table answers
every interaction wrongly, and taking it out of the Service is exactly right.

Two consequences to know about before they are changed:

- **A storage outage also blocks rollouts**, because `maxUnavailable: 0` waits
  for a Ready pod. That is the right answer to "should we deploy into this?",
  but surprising in the moment. A secret rotation still goes through: the new
  pod has the new connection string and becomes Ready.
- `failureThreshold: 3` × 10 s is what keeps a single slow read from evicting a
  healthy pod. The app also caches the response for 5 seconds and shares an
  in-flight call, so a *hanging* table does not stack probes on top of each
  other.

After a release: poll `/readyz` over the public host, that is, all the way from
the ingress to the data. If that fails while the pods are Ready, it is the
route or the certificate, not the app.

## Metrics on a separate port — [src/adoptionmetrics.js](../src/adoptionmetrics.js)

`METRICS_PORT` set → the server also answers `GET /metrics` on that port, with
the adoption as gauges (the table in the README, *Metrics*). Three decisions:

- **Separate port, never `PORT`.** The ingress routes `PORT`. A `/metrics` route
  on the Express app would have put adoption per division (avdelning) on the
  public internet.
- **Only counts leave the process.** `computeAdoption` carries names and member
  numbers in `missing` and under `outside`; `adoptionSeries` picks out the
  numbers and nothing else. Metrics end up in the same organization-wide
  storage as stdout, and `unit/metrics` feeds in real names and numbers and
  requires that none of them appear in the rendered text.
- **Timer, not per scrape.** Every ten minutes, in each replica separately. A
  scrape every 30 seconds per replica would have read the whole link table just
  as often. The replicas compute the same values, so a dashboard takes `max`,
  not `sum`. A failed round keeps the previous values and increments
  `scoutid_adoption_failures_total`; the age of `…_last_success_…` tells how
  old the numbers are.

`prom-client` is not used: the text format fits in `src/metrics.js`, and one
more dependency is one more to keep patched.

## Hardening in the pod spec

The image already drops to `node` (uid 1000). `securityContext` in
[k8s/deployment.yaml](deployment.yaml) and
[k8s/memberscan-cronjob.yaml](memberscan-cronjob.yaml) makes it *enforced*
rather than intended: `runAsNonRoot` refuses to start an image that has been
changed to run as root, and the rest is what a `restricted` Pod Security
Standard requires. A namespace that enforces `baseline` or `restricted` therefore
lets it through unchanged, also on the day the level is tightened.

`readOnlyRootFilesystem: true` requires a writable `/tmp` (emptyDir). The backup
and restore jobs are deliberately excluded: they run the `azure-cli` image,
which writes freely.
