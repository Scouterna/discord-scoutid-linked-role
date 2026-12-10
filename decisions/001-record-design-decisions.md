# 001. Record design decisions

Status: Accepted · 2026-12-10

## Context

The reasons behind this bot's design – why the gate has two proofs, why an
outage never strips anyone, why storage is a table – were written into the
agent instructions as prose, mixed with how-to and with the incidents that
caused them. A superseded decision left no trace but an edit, and the
instructions grew past a thousand lines.

## Decision

We record a choice as a numbered decision record in `decisions/` when it is
expensive to reverse, closes off an alternative someone will reasonably propose
again, or shapes more than one part of the code. A bug fix, a refactor, a
dependency bump or a choice local to one function does not earn one; its
commit message explains it.

An accepted record is never rewritten to say something else. A decision that
changes gets a new record, and the old one's status names its successor. A
record may be edited for clarity.

The `AGENTS.md` files keep the rules an agent must follow and link the record
that explains each, rather than repeating its reasoning.

## Consequences

- The reason for a rule is findable in one place, and survives the rule's
  wording changing.
- Writing a record is one more step for the changes that earn one.
