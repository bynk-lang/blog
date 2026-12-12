---
title: "Before everyone sees it"
description: "Bynk 0.903 to 0.940: gradual deployments that send a share of traffic to a new build, tests that start from an agent's old stored state, and how to upgrade."
date: 2026-12-12
authors: matthew
tags: [deployment, testing, agents, tooling]
excerpt: "191 versions in eight days: a new build for one request in ten, a test that proves a migration against an older build's records, and a checklist for upgrading."
series: whats-new
level: building
showcase: [agent-state-machine, actors-and-authorisation, queues]
bynkVersion: 0.940.0
---

The last *What's new*, [Lists that know their limits](../whats-new-0-902/),
covered 58 versions in two days. This one covers more than three times as
many. Bynk 0.940.0, released today, covers **v0.903.0 to v0.940.0**:
191 versions, shipped in five releases over eight days. The
[release pages](https://bynk-lang.org/reference/releases/v0-940-0/) list
every one, and this post picks out the ones you'd notice.

A few hours after 0.940.0, the same code went out again as
**v1.0.0-rc.1**, the first release candidate for 1.0. Nothing changed but
the version number, so everything here applies to it too.

Two of the changes belong together. Both are about the moment a change
meets real users and real data: trying a new build on a share of the
traffic before all of it, and proving that records in an older build's
shape still load before the new build ever reads one.

## The headline

### A new build for one request in ten

Until now, `bynk deploy` had one speed. Every deploy put the new build in
front of all of a Worker's traffic at once, and if it was wrong, everyone
found out together. `bynk revert` could put the old build back, but only
after the damage.

Cloudflare has a way round that, called a
[gradual deployment](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/gradual-deployments/):
two versions of one Worker serving traffic at the same time, split by
percentage. Since v0.913.1, `bynk deploy` drives it. Bynk calls it a
**split**: the version that's live now is the *stable*, and the new build is
the *candidate*.

```bash
bynk deploy --percentage 10 --dry-run   # every check, nothing uploaded
bynk deploy --percentage 10             # upload the candidate, send it 10% of requests
bynk tail --format json                 # watch both versions
bynk deploy --percentage 50             # send it more, without uploading again
bynk deploy --promote                   # the candidate becomes the only version
```

The first `--percentage` run uploads the build to Cloudflare as a new
version, records it in `bynk.deploy.lock`, then deploys it to the share you
asked for and reads the account back to confirm. A second run with another number only moves the
share. `--promote` uploads nothing: the candidate is already on the account,
so it simply takes all the traffic. And `bynk revert` puts the stable back at
100% (v0.918.10).

Watching a split means telling the two versions apart. Every event
`bynk tail --format json` writes now carries the `version` that handled it
(v0.908.18), and an `invocation` event for every request, queue batch or
cron firing, whether or not it logged anything (v0.929.2). Counting those by
`version` shows the share each build really got, and the errors each one
threw.

The part that takes most of the code is deciding when **not** to split.
Two builds side by side is safe for some things and quietly wrong for
others. A queue message can be taken by either version. Each agent instance (a
Durable Object, on Cloudflare) is pinned to one version, so while a split is
open some instances run the old code and some the new. That's only safe if
both builds store state the same way. Bynk refuses the risky cases before anything is uploaded, `--dry-run` included, with a code
that says why:

- **An agent whose surface changed** can't be split: what it stores, its
  `migrate` steps, or its handlers' names and signatures
  (`bynk.split.agent_schema`, `bynk.split.agent_surface_changed`). A change
  inside a handler's body is fine. Make the other kind with an ordinary
  deploy, and split the next one.
- **A queue consumer, an event publisher or subscriber, an email handler or
  static assets** can't be split yet (`bynk.split.unsupported_surface`). The
  section below on the decision explains why that list is closed.
- **A plain `bynk deploy` waits** while a split is open for a Worker it would
  replace (`bynk.split.open`), so nobody ends a split by accident (v0.920.1).

A split may change a contract between two contexts that call each other,
such as a new optional field in a response. The candidate callee is built to
answer the stable callers too. When the caller is split as well, its
candidate is pinned to the callee's candidate, so a call from the new build
never reaches an old one that can't answer it (v0.925.1, v0.925.2). The
Book's [Roll out a release gradually](https://bynk-lang.org/book/guides/projects-build-and-deployment/gradual-deployments/)
guide has a worked example, and the share the callee ends up with, which is
more than you'd guess.

### A test that starts from an older build's records

An agent's stored state outlives the code that wrote it. When you change
what an agent stores, Bynk asks for a **migration step**: a `migrate from N`
block that turns a record stored by version N into the current shape. The
compiler checks that the step accounts for every change. What it couldn't
check is whether the step does the right thing, because no test could start
from a record an older build wrote.

Since v0.914.0, a test can, with `seed`. Here is the help desk from the
[`agent-state-machine`](https://github.com/bynk-lang/showcase/tree/main/agent-state-machine)
showcase project, changed so that a ticket remembers every engineer who has
worked on it, not just one. Version 1 stored `assignee`. The new version
stores `assignees`, and its migration step carries the old value across.
`TicketV1` names only the fields of version 1 that the step reads, and the
build checks it against what version 1 really stored. `status` and
`reopens` didn't change, so they're carried over as they are:

```bynk nocheck
--- The field of version 1 that the migration step reads.
type TicketV1 = {
	assignee: Option[Engineer],
}

agent Ticket {
	key id: TicketId

	store status: Cell[Status] = Open
	store assignees: Cell[List[Engineer]] = []
	store reopens: Cell[Int]

	migrate from 1 (old: TicketV1) {
		assignees := match old.assignee {
			Some(e) => [e],
			None => [],
		}
	}
}
```

The test writes a version-1 record into the instance's storage, then calls
the agent as any caller would:

```bynk nocheck
case "a version-1 ticket keeps its engineer" {
	seed Ticket("t-old") at 1 {
		status: InProgress,
		assignee: Some("ada"),
		reopens: 0,
	}
	let v <- Ticket(Val[TicketId]("t-old")).view()
	expect v.status == InProgress
	expect v.assignees == [Val[Engineer]("ada")]
}
```

`seed` writes the record as it's stored, so its values are plain: the key
is `"t-old"` and the engineer is `"ada"`. A call takes the agent's real
types, `TicketId` and `Engineer`, which a test makes with `Val[T](…)`, a
value of `T` checked against its rule when the test compiles.

`seed` only writes the record. The call then loads it the way a deployed instance
would, through the version check and the `migrate from 1` step, so the test
adds no second way of loading state. If the step dropped the engineer, the
case would fail with `actual: [] == ["ada"]`. The record is checked against
the shape `bynk.schema.lock` recorded for version 1, so a field that version
never stored is an error (`bynk.test.seed_unknown_field`), and so is one it
stored that the seed leaves out (v0.918.0, v0.919.0).

There's also a raw form for records no build should have written, such as
one from a newer version than the code. `seed Ticket("t-new") raw "{…}"`
writes the JSON as given, and `expect … faults` proves the load refuses it.
In a `system` suite, which runs the real Workers, a participant's agent is
seeded by its full path (v0.915.0), and its D1 database with `D1.seed`
(v0.913.0).

The two headlines meet here. A change to what an agent stores is exactly
the change a split refuses, so it goes out to everyone at once. That makes
it the change most worth proving first. The Book's
[Test a migration](https://bynk-lang.org/book/guides/agents-and-state/stateful-agent/#test-a-migration)
section has the rest, including which field types a typed seed can write.

## What changed

The rest of the selection, a sentence or two each.

### The language

- **`List.range(start, end)`** builds the integers from `start` up to but
  not including `end`, for "do this N times" (v0.912.0).
- **`Option.any(p)`** is `true` when there's a value and `p` holds for it,
  as `List.any` is for a list (v0.934.0).
- **A trailing comma after a call's last argument** is accepted, as it
  already was in a record or a list (v0.910.0).
- **Fewer annotations inside lambdas.** The type a call is expected to
  produce now reaches the lambda you pass to a collection method, so
  `xs.map((x) => Ok(x))` checks without a `let` annotation (v0.909.21,
  v0.911.0).
- **Declaration keywords are ordinary names** everywhere but where they open
  a declaration. A field or a local can be called `service`, `context` or
  `queue` (v0.909.0).
- **A new warning for a failure turned into an absence.** `Err(_) => None`
  throws an error away and answers "there was nothing". That's now
  `bynk.option.error_discarded`. Keep the `Result`, or write `.ok()` if the
  discard is deliberate (v0.917.0).

### Testing

- **Contracts are tested over records too.** `bynk test` used to try to
  break a function's `requires` and `ensures` only when every parameter was a
  plain value. Now records, sums, lists, maps and `Option` are drawn as well
  (v0.920.0), and a method's contract is enforced, as a function's always
  was (v0.924.20).
- **`expect <call> violates <name>`** claims that a call was refused by one
  particular precondition, rather than by any fault (v0.925.0).
- **Failures read like Bynk.** A failed `expect` prints `Ok(x)`, `Declined`
  or `Circle(radius: 5)` rather than JSON, and a failed `&&` names the parts
  that failed (v0.921.1, v0.921.2).
- **Each case keeps its own logs.** A passing case prints none, a failing one
  prints them under the failure, and `--logs` prints them all (v0.921.0).
- **Wider draws.** A property's `Int` is now drawn across every power of ten
  up to a billion, and the edges of the constants your clauses name are tried
  too (v0.920.3, v0.921.3).

### The tools

- **The editor opens the standard library.** Go to definition on a
  first-party function such as `Ordering.then` opens its source, read-only
  (v0.926.0). The Book has a page for every first-party unit as well
  (v0.931.2).
- **"Why does this need" follows the chain.** On a `given` entry, the hover
  now walks from the use through every provider that supplies it, each step
  a link (v0.924.12).
- **`bynk tail` watches several Workers** with `--context a,b` or `--all`,
  and its JSON gains the event time, the Worker and the deployed version
  (v0.908.12 to v0.908.18).
- **`bynk check --fix` keeps going** when a fix reveals a new warning. Only
  a new error that it can't fix stops it (v0.925.13).
- **The package registry is live** at `registry.bynk-lang.dev`, and a
  package can state the oldest `bynk` it compiles with (v0.939.3, v0.927.0).
- **`bynk book --search`** finds the new recipes in Bynk by Example by the
  words you'd ask in (v0.927.1, v0.930.1).

### Experimental

Three new features are behind `[unstable] allow` in `bynk.toml` while they
settle. Each has a decision record and a page in the Book.

- **Outbound TCP** with `Tcp` and `withConnection`, for talking to a server
  that doesn't speak HTTP. A connection can't leave the closure it's given
  (v0.937.0, v0.939.0, v0.940.0).
- **`HtmlRewriter`**, Cloudflare's streaming HTML rewriter, with its edits
  checked at compile time (v0.930.0 to v0.938.0).
- **Tail Workers**: a `from tail` service that receives other Workers'
  trace events, on Cloudflare's Workers Paid plan (v0.934.2 to v0.936.0).

## If you're upgrading

This span has more breaking changes than the last one. Here are the ones
most projects will meet. The Reference's
[Upgrading](https://bynk-lang.org/reference/upgrading/) page has every one
in full.

- **`hasClaim` and `claimEquals` are gone** (v0.907.0). The last post said
  they were deprecated. Now a call to either is the error
  `bynk.actor.claim_predicate_retired`. `bynk check --fix` still rewrites
  `claimEquals`, and `hasClaim` is still yours to decide. The
  `actors-and-authorisation` showcase project made its choice:

  ```bynk
  actor Moderator = Author where claims.getBool("moderator") == Some(true)
  ```

  It added a test for the case the choice rules out, a token whose claim is
  the string `"true"` rather than the boolean. `TokenClaims.of` takes each
  claim as a `"name: value"` line, and every line is a string claim:

  ```bynk
  case "a moderator claim that is the string true is forbidden" {
  	let r <- api.DELETE(
  		"/authors/:id/bio",
  		"bob"
  	) by Author("ada", TokenClaims.of(["moderator: true"]))
  	expect r is Forbidden
  }
  ```

- **The `bynk.list`, `bynk.map`, `bynk.set` and `bynk.string` commons are
  removed** (v0.929.0). Their functions are methods now: `xs.reverse()`, not
  `reverse(xs)`. **Run the fixes before you upgrade**, because they don't
  exist on 0.940.0: `bynk check --fix=bynk.list.deprecated_function` on a
  release that still has the commons (v0.928 at the latest), and the same
  for `map`, `set` and `string`. Then delete the `uses` lines. The
  Upgrading page has the details.
- **`Secret.of` with a literal is refused** outside a test, even through a
  `let` (`bynk.secret.literal_in_source`, v0.928.0, v0.932.0). Read a
  credential with `Secrets.get`. `Secret.of` is now for one the program
  computes, such as a token it signed.
- **A method's `requires` and `ensures` are enforced** in the dev and test
  build (v0.924.20). They were accepted and never checked, so a test that
  relied on breaking one now fails.
- **Tests can fail that passed.** Contracts over records are now attacked,
  `Int` draws are wider, and a property whose `where` rejects every draw
  fails instead of passing having checked nothing (v0.919.1, v0.920.0,
  v0.920.3). A property that only restates a type's rule, such as
  `expect q >= 1 && q <= 1000` over `InRange(1, 1000)`, no longer compiles
  (v0.923.0).
- **`stub` refuses a seam it can't reach.** A seam is a capability a test
  can replace with a stub. At the `unit` tier, where tests run in process
  without Workers, a stub of a capability the context doesn't declare or
  name in `consumes` is `bynk.stub.not_a_seam`. It used to be accepted and silently do nothing
  (v0.922.0).
- **A tool that reads `bynk test --format json`** sees values in Bynk syntax
  in `actual` (v0.921.1), and one that reads `bynk tail --format json` sees
  new event kinds (v0.929.2).
- **`bynk fmt` lays out long signatures by clause** (v0.908.8), so run it
  once after upgrading and commit the result. In the `queues` showcase
  project, a handler now reads:

  ```bynk
  on POST("/orders") (body: Order)
  	-> Effect[HttpResult[String]]
  	by Visitor
  	given Packing, Logger
  {
  ```

## Behind the decisions

The rules for what may be split come from
[decision record 1227](https://github.com/bynk-lang/bynk/blob/main/design/decisions/1227-gradual-deployments-audited-splittable-surface.md).

**The problem.** A split puts two builds in front of real traffic, and for
an agent, two builds on one set of stored instances. Live probes on a
scratch Cloudflare account showed what happens. An agent instance is pinned
to one version. A cron runs once per firing, on one version or the other. A
queue's messages are taken by both. And when one Worker calls another,
nothing on the call says which version of the callee answers: all four
pairings happen. (Pinning a split caller to its callee's candidate, above,
came later, in v0.925.2, and covers only the pairs a contract change makes
unsafe.) Some of that is clearly safe, and some of it wasn't understood
yet.

**The options.** The cautious one was to refuse every Worker that hosts an
agent, and every cron. That would have shipped sooner, and been useless to
a project in which every context hosts an agent. The
other was to allow exactly what the probes and the platform's documentation
showed to be safe: HTTP routes, `on call` services, the storage bindings,
agents whose surface (what they store, their `migrate` steps and their
handlers' signatures) is unchanged, and crons whose
schedule is unchanged (with a warning, since both versions run scheduled
work). Everything else would be refused, by name.

**Why this one won.** The second option makes splits useful to the projects
that need them, at the cost of recording a hash of each agent's surface in
the deploy facts. But the record's more important choice is in how the list
is kept. It's closed: a construct isn't allowed because Cloudflare doesn't
forbid it, but because someone has checked how it behaves with two versions
live. A new construct is refused until then. And there's no flag to
override a refusal. Bynk has flags for facts you can know and it can't, such
as `--accept-schema-ahead`, which says your database migrations are
additive. Whether a given agent instance or queue message reaches the old
build or the new one isn't such a fact, so a flag would only be a guess with
a name. Each refused construct comes off the list in its own change, after
its own live check.

## Try it

The Book's [Install](https://bynk-lang.org/book/introduction/install/) page
has the release binaries and how to check them; the tag is `v0.940.0`. Then
read the [Upgrading](https://bynk-lang.org/reference/upgrading/) entries
between your version and this one. Run the fixes for `bynk.list`, `bynk.map`,
`bynk.set` and `bynk.string` before you move,
and let `bynk check --fix` make the rest of the changes it can.

The [showcase](https://github.com/bynk-lang/showcase) moved to 0.940.0
this afternoon, so the `actors-and-authorisation` and `queues` code above is quoted
from it and checked on every release. No showcase project has a migration
step yet, so the help desk's version 2 is adapted from
[`agent-state-machine`](https://github.com/bynk-lang/showcase/tree/main/agent-state-machine)
and checked against 0.940.0 with `bynk check`, `bynk fmt --check` and
`bynk test`, rather than quoted. For what's planned, see the
[roadmap](https://bynk-lang.org/project/versioning-and-roadmap/). Next time a
change reaches real users, it can reach a few of them first.
