---
slug: whats-new-0-940
series: whats-new
workingTitle: "What's new in Bynk: 0.902 to 0.940"
level: building
showcase: [agent-state-machine, actors-and-authorisation, queues]
tags: [deployment, testing, agents, tooling]
status: published
pr: https://github.com/bynk-lang/blog/pull/57
published: 2026-12-12
video: none
---

## Brief

The third *What's new* post, for v0.940.0 (released 12 December 2026, and
again as v1.0.0-rc.1 the same evening with only the version changed). It
covers v0.903.0 to v0.940.0, 191 versions in five releases (v0.909.1,
v0.909.12, v0.915.0, v0.923.1, v0.940.0), and leads with gradual
deployments (`bynk deploy --percentage`, `--promote`, `bynk revert`) and
seeding an agent's stored record in a test to prove a `migrate` step.

## Hook

Both headlines are about the moment a change meets real users and real data:
a new build for a share of the traffic first, and a migration proved against
an older build's records before it runs. A stored-shape change is exactly
what a split refuses, so it's the one most worth testing first.

## Outline

Follows the series' shape. *Behind the decisions* uses ADR 1227 (the
audited splittable surface: a closed list, refused until audited, and no
override flag).

## Code to quote

The showcase moved to 0.940.0 on 12 December. The Moderator actor, its
string-`"true"` test and the reformatted `queues` handler are quoted and
checked. No showcase project has a `migrate` step, so the help desk's
version 2 is ` ```bynk nocheck `, adapted from `agent-state-machine` and
checked with `bynk check`, `bynk fmt --check` and `bynk test` at 0.940.0
(the seed case fails as expected when the step drops the engineer). Replace
it if the showcase gains a migration.

## Facts to check

- Every version number against the release pages and the Upgrading page.

## Sources

- Release pages: [v0.909.1](https://bynk-lang.org/reference/releases/v0-909-1/) to [v0.940.0](https://bynk-lang.org/reference/releases/v0-940-0/)
- Book: [Roll out a release gradually](https://bynk-lang.org/book/guides/projects-build-and-deployment/gradual-deployments/), [Test a migration](https://bynk-lang.org/book/guides/agents-and-state/stateful-agent/#test-a-migration), [Upgrading](https://bynk-lang.org/reference/upgrading/)
- Decision records 1223, 1226, 1227, 1231 and 1243 in `bynk-lang/bynk`

## Video angle

None planned.
