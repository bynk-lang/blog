---
title: "What you write now keeps working"
description: "Bynk 1.0 is out: what the compatibility promise covers and what it leaves out, why Int arithmetic now faults on overflow, and how to upgrade from 0.940."
date: 2026-12-24
authors: matthew
tags: [getting-started, tooling, data, deployment]
excerpt: "Bynk's first stable release makes a promise about your code and your data, and one last breaking change to be able to keep it."
series: whats-new
level: building
showcase: [agent-state-machine, results-and-optionals]
bynkVersion: 1.0.0
---

Bynk 1.0.0 is released today. It isn't the release with the most new
features. It's the one that makes a promise: **a program that compiles on
1.0.0, and uses nothing experimental, keeps compiling and keeps its documented
behaviour on every later 1.x release.**

Until now, there was no such promise. The last *What's new*,
[Before everyone sees it](../whats-new-0-940/), had a long list of breaking
changes, and the one before it had its own. That's a fair price for a language
still finding its shape, but a poor thing to build a business on.

This post covers **v0.940.0 to v1.0.0**, twelve days and eight release
candidates. The [release page](https://bynk-lang.org/reference/releases/v1-0-0/)
lists the changes since the last candidate and links to
the page for each one before it.

## If you're new here

Bynk is a statically typed language for building backend services. The parts
of a service that usually live in a diagram, such as who may call it, what
state it keeps and what may never happen to that state, are written in the
language and checked by its compiler. It compiles to TypeScript and runs on
Cloudflare Workers.

Here is part of a help desk, from the
[`agent-state-machine`](https://github.com/bynk-lang/showcase/tree/main/agent-state-machine)
showcase project. An **agent** is an object with a key and its own stored
state. Each ticket is one:

```bynk
agent Ticket {
	key id: TicketId

	store status: Cell[Status] = Open
	store assignee: Cell[Option[Engineer]]
	store reopens: Cell[Int]

	--- Nobody works on a ticket without an owner.
	invariant worked_has_assignee:
		(status == InProgress || status == Resolved) implies assignee.isSome()
```

The `store` fields are saved between requests, with no database to set up. The
`invariant` is a rule about them: a request that would break it fails, and
nothing it changed is saved. If you'd like to try it,
[Getting started with Bynk](../getting-started/) goes from nothing installed
to a deployed service.

## The headline

### One promise, in three parts

A service that's running has more to lose in an upgrade than its source
code. The ticket above shows why:

- **Your code keeps compiling.** The language that agent is written in, the
  built-in types and the `bynk.*` standard modules don't break within 1.x.
  Changing them incompatibly would take a Bynk 2.0. Newer areas, such as
  events, queries and WebSockets, still grow, but only by addition.
- **Your data stays readable.** The tickets already stored are still there
  after you upgrade. If a 1.x release changes how state is encoded, it has to
  ship the step that converts what's stored.
- **Your contexts keep talking.** A context is a part of a system that's
  deployed on its own, as a Worker. The format one uses to call another has
  its own version number, so a new compiler can't quietly change it.

There are three exceptions: a security fix that can't be made any other way,
a change Cloudflare makes to its platform, and a hole in the checker, where the
compiler accepted a program that breaks a guarantee the documentation already
made. Each one gets an entry on the
[Upgrading](https://bynk-lang.org/reference/upgrading/) page.

If you've used Go, this will sound familiar. The
[Go 1 promise](https://go.dev/doc/go1compat) has the same aim, and a similar
list of exceptions.

### What it leaves out

Some of what you may want to use isn't covered yet. Parts of the standard
library are still **experimental**, and an experimental item may change or
disappear in any release. Today that includes `R2`, `Postgres`, `MySql`, `Ai`,
`Email`, `RateLimit`, sending to a queue by hand with `Queue`, and
`bynk.crypto`. `D1`, Cloudflare's SQL database, is stable.

You can't use one by accident. The compiler refuses an experimental item until
your project's `bynk.toml` names it:

```toml
[unstable]
allow = ["bynk.cloudflare.R2"]
```

So the edge of the promise is written in your own repository. If there's no
`[unstable]` list, all of your Bynk code is covered. The
[full list](https://bynk-lang.org/reference/bynk-capabilities/#stability) is in
the Reference.

The TypeScript the compiler writes isn't promised either, nor are the command
line's flags and output, or the layout `bynk fmt` produces. The
[Stability and compatibility](https://bynk-lang.org/reference/stability/) page
has all of it, and it's short.

### The last break: numbers that were quietly wrong

A promise to keep documented behaviour also keeps the behaviour you wish you'd
changed. So one breaking change went in before the door closed.

Bynk's `Int` is a whole number up to 9,007,199,254,740,991 (2^53 − 1) in
either direction, the range in which a JavaScript number can hold every
integer exactly. Past it, JavaScript rounds, and until now so did Bynk. This function
multiplies by a number and divides by it again, so it ought to change nothing:

```bynk nocheck
fn roundTrip(a: Int, b: Int) -> Int {
	a * b / b
}
```

On 0.940.0, `roundTrip(471_157_297, 19_136_945)` returned `471157296`. The
product was too big, so it was rounded, and the division brought the wrong
answer back into range. It's an ordinary-looking number, one less than it
should be, and nothing downstream could tell. On 1.0.0 the same call stops:

```text
BynkIntOverflow: Int overflow: 471157297 * 19136945 is past the safe Int range
```

`+`, `-`, `*` and `sum` all do this now, for `Int` and for the two time types,
`Duration` and `Instant`. In a running service it's a fault like any other: an
HTTP route answers `500`, and an agent saves nothing.

The check has a cost. A loop that does nothing but arithmetic pays about four
nanoseconds an item, according to the measurements in
[the decision record](https://github.com/bynk-lang/bynk/blob/main/design/decisions/1267-int-arithmetic-faults-on-overflow.md).
In the `orders` example service, the difference to a request was smaller than
the variation between runs.

## What changed

The rest of the selection. The candidates were mostly for finding problems,
so this list is shorter than usual.

### The tools

- **`bynk upgrade-notes --from <version>`** prints what to change between the
  version you're leaving and the one you've installed, oldest first. It works
  offline.
- **`bynk check --int-overflow`** lists the multiplications whose types would
  allow an overflow.
- **Failed tests print records as Bynk writes them**, such as
  `{ order: "o1", amount: 2500 }`, in every kind of report. Some still
  printed JSON.
- **Sequence diagrams draw concurrent calls side by side.** A `par` block or a
  `.race(…)` is now a parallel block, and the calls inside a `.race(…)` or a
  `.within(…)` are no longer missing.
- **The generated client knows more statuses.** The TypeScript client and the
  OpenAPI document now include a status that a route reaches through a helper
  function.

### Deployment and stored data

- **`bynk migrate sweep` uses the right account.** A sweep wakes every stored
  agent so that its data moves to the current shape. It now runs each
  environment on that environment's own Cloudflare account, which
  `bynk deploy` records.
- **Migrations read more old maps.** A `migrate from` step can now read a map
  that was empty, or whose keys aren't text or an `Int`. *Behind the
  decisions*, below, has the story of the first.

### The language

- **`bynk.toml` takes an `edition`**, and `"2027"` is the only one. It does
  nothing today. It's there so that, if a second edition ever comes, projects
  can opt in to it one at a time, much as Rust's editions work. None is planned.

### Experimental

- **`sql"…"` literals** turn each hole into a bound parameter, so a value from
  a request reaches the database as a value and never as SQL. If you've used a
  tagged template for SQL in TypeScript, it's the same idea, built in for
  `D1`, `Postgres` and `MySql`:

  ```bynk nocheck
  fn byOwner(owner: String, minTotal: Int) -> Sql {
  	sql"SELECT id, total FROM orders WHERE owner = \(owner) AND total >= \(minTotal)"
  }
  ```

  The Book's [Writing SQL statements](https://bynk-lang.org/book/guides/effects-and-capabilities/write-sql-statements/)
  guide shows how to run one, and how to test it without a database.
- **Email attachments go out as bytes.** `Email` used to send them as base64
  text, so an image or a PDF couldn't be opened.
- **A unit test can script a TCP connection**, so code that uses `Tcp` can be
  tested without a server.

## If you're upgrading

From 0.940.0, the `Int` change is the only breaking one, and most programs need
no edit. All 34 projects in the
[showcase](https://github.com/bynk-lang/showcase) pass their checks and tests
on the last candidate without a line changed.

1. Run `bynk check --int-overflow` once. It's a list of places to look, not a
   list of mistakes. In the showcase's
   [`results-and-optionals`](https://github.com/bynk-lang/showcase/tree/main/results-and-optionals)
   project, it names two lines. This one prices an order at a till:

   ```bynk
   Ok(Priced { quantity: n, pence: product.pence * n })
   ```

   `n` is a `Quantity`, a type limited to between 1 and 20, but `product.pence`
   is a plain `Int`, so the compiler can't rule an overflow out. A till's
   prices won't get there, so the line can stay as it is.
2. Where real data *could* get there, give the number a type with a limit,
   such as `Int where InRange(0, 1_000_000)`, or use `Decimal` if it's really
   that large.
3. If you have a `migrate from` step that reads a stored map, don't deploy it
   from a release before 1.0.0-rc.28. Earlier releases can fail to load a record
   whose map was empty, or whose keys aren't text or an `Int`. The next section
   tells the story of the first.
4. If `CLOUDFLARE_ACCOUNT_ID` is set, your next `bynk deploy` adds the account's
   ID to `bynk.deploy.lock`. It isn't a secret, so commit the file as usual.

From an older version, install 1.0.0 and let `bynk upgrade-notes --from` print
the list. Some fixes have to run *before* you move, on the release you're
leaving, and the notes say which.

## Behind the decisions

A promise is easy to write down. The harder question is what stops a
well-meant change from breaking it in six months' time.

**The problem.** Bynk's tests and examples move with the language.
When a change breaks an example, the same pull request fixes the example. That's
right for a test, and useless for a promise, because nothing was left standing
in for the program *you* wrote, or the data it had stored.

**What was decided.** The repository now holds
[26 whole projects](https://github.com/bynk-lang/bynk/tree/main/bynk-tests/compat)
as they were at 1.0.0, along with records their agents stored, written by the
1.0.0 build. Every change to Bynk has to compile those projects, pass their tests and
load that data. Now that 1.0.0 is out, the directory can't be edited. A change
that fails there is the thing that's wrong, unless it's one of the three
exceptions, which are listed in a file with a reason for each. The
[decision record](https://github.com/bynk-lang/bynk/blob/main/design/decisions/1269-frozen-compatibility-corpus.md)
explains why it's a frozen copy and not a check against live projects: a live
project gets upgraded when something breaks it, and that break is exactly what
has to be reported.

**What the candidates found.** The other half of the promise is that upgrading
works outside the repository. So before 1.0.0, three applications already
in production moved from one candidate to the next across the `Int` change,
using only the published notes. None needed an edit. One of them then ran a migration on its live
data, which was only two records, and
[it still found a bug](https://github.com/bynk-lang/bynk/issues/5597). An
agent with an empty map stores nothing for it, the migration step didn't
expect that, and so a record with an empty map failed to load. No data was
lost, because a load that fails writes nothing back. The fix is in
1.0.0-rc.28, and it's the reason for step 3 above.

All three applications are ones Bynk's own maintainer works on, so
this shows that the route works, not that a newcomer will find it easy. If you
upgrade and the notes let you down,
[please say so](https://github.com/bynk-lang/bynk/issues/new?template=bug_report.yml).

## Try it

New to Bynk? Start with [Getting started](../getting-started/), or read
[What is Bynk?](https://bynk-lang.org/book/introduction/what-is-bynk/) in the
Book. To upgrade, the [Install](https://bynk-lang.org/book/introduction/install/)
page has the binaries; the tag is `v1.0.0`.

The help desk and the till are quoted from the showcase. The rounding example
isn't: it was run on 0.940.0 and on the last candidate to get the two results
above. The `sql` literal follows the Book's guide.

Version numbers mean something different from here. Every merged change used to
get its own, which is how one post could cover 191 of them. Now only a release
does: a patch, such as 1.0.1, has nothing new to depend on, and a minor, such
as 1.1.0, may. Either way, what you write now keeps working.
