---
slug: whats-new-0-902
series: whats-new
workingTitle: "What's new in Bynk: 0.884 to 0.902"
level: building
showcase: [queues, actors-and-authorisation]
tags: [types, validation, security, tooling]
status: published
pr: https://github.com/bynk-lang/blog/pull/50
published: 2026-12-04
video: none
---

## Brief

The second *What's new* post, written on the release day of v0.902.18
(4 December 2026). It covers v0.884.9 to v0.902.18, 58 versions merged in the
two days after v0.884.8, and leads with length refinements on `List`, `Set`,
`Map` and `Bytes` and the queue `on batch` handler.

## Hook

A rule written on a type now holds in more places: on a list as well as a
string, on a record built in code as well as one decoded, and on an event as
it's emitted.

## Outline

Follows the series' shape. *Behind the decisions* uses ADR 1206, on why
`bynk check --fix` rewrites `claimEquals` but leaves `hasClaim` alone.

## Code to quote

The showcase is pinned to 0.902.18 but doesn't use these features yet, so the
post's blocks are ` ```bynk nocheck `, adapted from `queues` and
`actors-and-authorisation` and checked with `bynk check` and `bynk test` at
0.902.18. Replace them once the showcase adopts the features.

## Facts to check

- Every version number against the v0.902.18 release page and the Upgrading
  page.

## Sources

- Release page: [v0.902.18](https://bynk-lang.org/reference/releases/v0-902-18/)
- Book: [Upgrading](https://bynk-lang.org/reference/upgrading/), [refined types](https://bynk-lang.org/reference/refined-types/), [Process a queued message](https://bynk-lang.org/book/guides/entry-points/queue/)
- Decision records 1200, 1201, 1202 and 1206 in `bynk-lang/bynk`

## Video angle

None planned.
