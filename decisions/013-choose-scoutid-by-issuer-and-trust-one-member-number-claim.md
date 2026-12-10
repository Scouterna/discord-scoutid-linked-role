# 013. Choose ScoutID by issuer, and trust one member-number claim

Status: Accepted · 2026-12-10

## Context

ScoutID is moving from a SimpleSAMLphp deployment to Keycloak. The bot had the
old endpoints hard-coded and read the member number from the `profile` claim.
Keycloak serves the same number as `scoutnet_member_no`, filled from ScoutNet,
and also in a `<number>@scoutnet` username, while its own `profile`, when set,
is a URL. Every link is keyed by the member number and grants the roles of
whoever it belongs to. A switch that reads it from anywhere else strands every
linked member, and a claim a member can set – a chosen username, an editable
attribute – would let one member link to another's number.

## Decision

We choose the deployment with one setting, `SCOUTID_ISSUER`, and take its
endpoints from discovery. The member number is read from one claim per
deployment: `profile` on the SimpleSAMLphp issuer, `scoutnet_member_no` on any
other, from userinfo and then from the ID token, and only as all digits.
Without one the linking fails. Each OAuth state row records its issuer, and a
callback from another issuer is sent to start over without its code being
redeemed.

## Consequences

- Switching ScoutID is a config change, with no migration of links, as long as
  both deployments give the same number.
- It rests on `scoutnet_member_no` being set by the ScoutNet federation and not
  editable by members, which is the realm's to guarantee, not the bot's.
- A linking in flight at the switch starts over once. The member sees the same
  page a failed token exchange would show; what the check buys is a log line
  that names the switch, and no code sent to the other provider. Rows written
  before the field existed carry no issuer and are let through, so shipping the
  image before the switch is what makes that log line appear.
- The first linking after a start fetches discovery, with a timeout. A failed
  fetch, or a document missing an endpoint, is not kept, so an outage costs
  linkings, not the pod.
- The ID token is read without checking its signature, which holds only because
  it comes straight from the token endpoint over TLS, and is merged with
  userinfo only when both name the same subject.

## Alternatives considered

- Reading the first all-digit value of several claims, including the
  `@scoutnet` username – it treats shape as trust, and a username is a value a
  realm may let members choose.
- A setting naming the claim – each deployment has exactly one trustworthy
  claim, so the issuer already decides it.
- Accepting callbacks from both deployments during the switch – it needs both
  clients' secrets at once for a window of minutes, and starting over costs a
  member one more login.
