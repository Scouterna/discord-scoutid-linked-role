# Decisions

The bot's design decisions, one record per decision: the context, the choice,
and what it costs. [ADR 001](001-record-design-decisions.md) says which choices
earn a record and how one changes. Copy [template.md](template.md) to the next
number to write one, and add its row here.

| ADR                                                                            | Decision                                                      | Status   |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------- | -------- |
| [001](001-record-design-decisions.md)                                          | Record design decisions                                       | Accepted |
| [002](002-keep-the-app-generic-and-each-instance-in-its-own-repository.md)     | Keep the app generic, and each instance in its own repository | Accepted |
| [003](003-pin-the-image-by-commit-sha.md)                                      | Pin the image by commit SHA                                   | Accepted |
| [004](004-store-links-and-discord-tokens-in-azure-table-storage.md)            | Store links and Discord tokens in Azure Table Storage         | Accepted |
| [005](005-keep-no-scoutid-tokens-and-take-the-name-from-scoutnet.md)           | Keep no ScoutID tokens, and take the name from ScoutNet       | Accepted |
| [006](006-gate-verification-on-two-proofs.md)                                  | Gate verification on two proofs                               | Accepted |
| [007](007-never-read-an-unknown-as-a-no.md)                                    | Never read an unknown as a no                                 | Accepted |
| [008](008-run-periodic-work-as-cronjobs.md)                                    | Run periodic work as CronJobs                                 | Accepted |
| [009](009-answer-liveness-without-dependencies.md)                             | Answer liveness without dependencies, and readiness with storage | Accepted |
| [010](010-serve-metrics-on-a-port-of-their-own.md)                             | Serve metrics on a port of their own, as counts only          | Accepted |
| [011](011-hand-out-category-markers-beside-division-roles.md)                  | Hand out category markers beside division roles               | Accepted |
| [012](012-keep-the-nightly-sync-silent-when-nothing-changed.md)                | Keep the nightly sync silent when nothing changed             | Accepted |
| [013](013-choose-scoutid-by-issuer-and-trust-one-member-number-claim.md)     | Choose ScoutID by issuer, and trust one member-number claim   | Accepted |
