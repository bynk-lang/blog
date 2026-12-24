---
slug: whats-new-1-0
series: whats-new
workingTitle: "What's new in Bynk: 1.0"
level: building
showcase: [agent-state-machine, results-and-optionals]
tags: [getting-started, tooling, data, deployment]
status: published
pr: https://github.com/bynk-lang/blog/pull/65
published: 2026-12-24
video: none
---

## Brief

The fourth *What's new* post, for v1.0.0 (released 24 December 2026). It covers
v0.940.0 to v1.0.0 and its eight release candidates, and leads with the
compatibility promise: what it covers, what it leaves out, and the `Int`
overflow change that went in before it. Because 1.0 brings new readers, it
opens with a short introduction to Bynk.

## Hook

1.0 isn't the release with the most features. It's the one that makes a
promise, after three posts that each listed breaking changes.

## Outline

Follows the series' shape, with *If you're new here* before the headline.
*Behind the decisions* uses ADR 1269 (the frozen compatibility corpus) and what
the release candidates found in production.

## Code to quote

The help desk's `Ticket` agent and the till's price line are quoted from the
showcase and checked. Two blocks are ` ```bynk nocheck `: `roundTrip`, run on
0.940.0 and 1.0.0-rc.28 to get the two results the post gives, and a `sql`
literal, checked and tested on 1.0.0-rc.28. Replace the second if the showcase
starts to use `sql` literals.

## Facts to check

- The scope of the promise and its exceptions, against the Stability page.
- The experimental items, against the Reference's list.
- All 34 showcase projects on the new version, unchanged.

## Sources

- Reference: [Stability and compatibility](https://bynk-lang.org/reference/stability/), [v1.0.0](https://bynk-lang.org/reference/releases/v1-0-0/), [Upgrading](https://bynk-lang.org/reference/upgrading/)
- Decision records 1266, 1267, 1269 and 1271 in `bynk-lang/bynk`
- bynk-lang/bynk issues 3055 (the 1.0 evidence) and 5597 (the migration bug)
- [Go 1 and the Future of Go Programs](https://go.dev/doc/go1compat) and the [Rust Edition Guide](https://doc.rust-lang.org/edition-guide/editions/)

## Video angle

None planned.
