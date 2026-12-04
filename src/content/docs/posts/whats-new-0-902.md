---
title: "Lists that know their limits"
description: "Bynk 0.884 to 0.902: length limits on lists, maps, sets and bytes, queue consumers that take a whole batch, open actor predicates, and how to upgrade."
date: 2026-12-04
authors: matthew
tags: [types, validation, security, tooling]
excerpt: "58 versions in two days: collections with a length limit, a queue consumer that takes the whole batch, and a checklist for upgrading."
series: whats-new
level: building
showcase: [queues, actors-and-authorisation]
bynkVersion: 0.902.18
---

Two days ago, [Events you can count on](../whats-new-0-884/) covered more than
560 versions in one go. This one is much shorter. Bynk 0.902.18, released
today, covers **v0.884.9 to v0.902.18**: 58 versions, every one of them
merged since Wednesday. As before, the
[release pages](https://bynk-lang.org/reference/releases/v0-902-18/) list
each one, and this post picks out the ones you'd notice.

Most of them share a theme. A rule you write on a type now holds in more of
the places a value can come from: on a list as well as a string, on a record
you build as well as one you decode, and on an event as it's emitted rather
than when it arrives.

## The headline

### A length limit on a list, a map, a set or bytes

A refined type is a type with a rule attached, such as
`String where MaxLength(280)`. Until now, the length rules (`NonEmpty`,
`MinLength(n)`, `MaxLength(n)` and `Length(n)`) applied only to a `String`.
There was no way to say in a type that an order holds at most fifty lines,
so the only limit Bynk enforced on a list in a request was the 1 MiB cap on
the whole body.

Since v0.901.0, the same four rules apply to a `List`, a `Set` and a `Map`,
and since v0.902.0 to `Bytes`. Here is a bulk order for the warehouse in the
[`queues`](https://github.com/bynk-lang/showcase/tree/main/queues) showcase
project, which takes between one and fifty lines:

```bynk nocheck
type Sku = String where Matches("[A-Z]{3}-[0-9]{3}")
type Quantity = Int where InRange(1, 99)

type Line = {
	sku: Sku,
	quantity: Quantity,
}

type Lines = List[Line] where NonEmpty && MaxLength(50)

type BulkOrder = {
	reference: String where NonEmpty,
	lines: Lines,
}
```

A `List` and a `Set` count their elements, a `Map` its entries, and a
`Bytes` its octets. The rule can go on a named type, as `Lines` does here,
or straight on a record field, as `lines: List[Line] where MaxLength(50)`.
Each element keeps its own rules too, so every line is still checked for a
valid SKU and quantity.

If you've used Zod, `z.array(line).min(1).max(50)` is the nearest thing in
TypeScript. The difference is where the rule lives. In Bynk it's part of the
type, so every way in applies it: a request body, `Json.decode`, the typed
client, `Lines.of(…)`, and a record you build in code. The count is also
checked **before** any element is decoded. An order with ten thousand lines
is still parsed as JSON, but it's refused on its count, without checking ten
thousand lines against `Line`. It's refused with a
`400` that names the rule and never echoes the value back:

```json
{
  "kind": "RefinementViolation",
  "path": "$.lines",
  "violation": {
    "field": "Lines",
    "message": "must have at most 50 elements",
    "rule": { "kind": "MaxLength", "limit": 50 }
  }
}
```

The limit is part of the contract, too. JSON Schema, OpenAPI and the schema
a model's structured output is held to all write it as `minItems` and
`maxItems`. When `bynk deploy` compares a context's contract with the one
its callers were built against, adding a limit to a request counts as a
breaking change, and adding one to a response doesn't. A limit on a field an agent stores is part
of its stored-state schema, so changing it warns, as changing a string's
limit already did. Property tests written with `for all` draw values inside
the limit.

A named collection such as `Lines` is built with `Lines.of(xs)`, which
returns a `Result`, or narrowed with `xs is Lines`. There's no list literal
for it. Reading a `Lines` works like reading any list. But anything that
might change its length, such as `lines.append(l)`, gives back a plain
`List[Line]`, because the result may no longer be within the limit.

For `Bytes` the limit counts octets, not base64 characters. An upload's size
is worked out from the length of its base64 text and its padding, so an
oversized one is refused without decoding a single byte. The Reference's
[refined types](https://bynk-lang.org/reference/refined-types/#list-set-and-map)
page has the details for both.

This also closes a loop from the last post. An event travels as one queue
message of at most 127,000 bytes. The compiler can't know an event's size
until it runs, but it warns (`bynk.event.unbounded_payload`) about the fields
large events usually come from: a `Bytes`, or a list, map or set of records,
with no limit. Now you can give such a field a limit, and the warning goes
away:

```bynk nocheck
type OrderLine = {
	sku: String where MaxLength(20),
	quantity: Int,
}

event OrderPlaced = {
	orderId: String,
	customer: String,
	region: Region,
	totalPence: Int,
	lines: List[OrderLine] where MaxLength(50),
}
```

The limit caps how many lines there are, not how many bytes they take, and
a plain `String` such as `customer` doesn't warn at all. So the warning
points at the likely culprits rather than proving an event fits. Here each
line is small, with its SKU capped too, so fifty of them fit in one message
with plenty to spare.

### A queue consumer that takes the whole batch

Cloudflare delivers queue messages in batches, but an `on message` handler
sees them one at a time. That's right when each message stands alone. It's
wasteful when the work is cheaper done together, such as one database
statement for many rows or one call to an API for many ids.

Since v0.891.0, a queue consumer can take the batch whole with `on batch`.
The handler gets a list of `Queued` messages. Each one has its `message`,
its `delivery` details and a `handle`. The handler answers with a
`BatchResult` naming the handles of the messages to retry. Everything it
doesn't name is acknowledged. Here's the warehouse's packer, taking a batch
of jobs and retrying only the ones whose shelf is short:

```bynk nocheck
service packer from queue("packing") {
	delivery { batchSize: 50, deadLetter: "packing-failed" }

	on batch(jobs: List[Queued[PackJob]]) -> Effect[BatchResult] by Producer {
		let short <- jobs.parTraverse((j) => {
			let taken <- Shelf(j.message.sku).take(j.message.quantity)
			let retry: Option[Handle] = if taken { None } else { Some(j.handle) }
			retry
		})
		BatchResult { retry: short.filterMap((h) => h) }
	}
}
```

A `Handle` can't be made up. It has no constructor and can't be stored,
sent or put in an event (`bynk.queue.handle_escapes`), so the only handles a
handler can name are the ones from the batch it was given. A message that
couldn't be decoded never reaches the handler: as with `on message`, it goes
to the dead-letter queue instead of being retried, and it isn't in the list. If the handler faults instead of answering, Bynk can't tell which
messages it finished, so it retries the whole batch. That's the safe way to
fail, because acknowledging a message that should have been retried would
lose it. As with any retried work, what the handler does should be safe to
do twice.

A test addresses the consumer with `packer.batch([...])`, passing plain
messages, which the test wraps as `Queued` for you. It gets back a
`BatchOutcome`: the positions in the list that were acknowledged, the ones
that were retried, and the ones skipped because the handler never saw them,
such as a message that couldn't be decoded.

```bynk nocheck
case "only the job the shelf can't fill is retried" {
	let _ <- Shelf("MUG-001").restock(5)
	let r <- packer.batch([
		PackJob { sku: "MUG-001", quantity: 3 },
		PackJob { sku: "CUP-002", quantity: 1 },
	])
	expect r.acked == [0]
	expect r.retried == [1]
}
```

This packer still makes one call per job, so it shows the shape rather than
the saving. The Book's
[Process a batch](https://bynk-lang.org/book/guides/entry-points/queue/#process-a-batch)
guide has a billing example, and says when to choose `on batch` over
`on message`. In short, keep `on message` when each message needs its own
verdict or its own back-off. Per-message `RetryAfter` and a `by` with
several kinds of caller are `on message` only.

## What changed

The rest of the selection, a sentence or two each.

### Types and refinements

- **A record's field rules hold wherever it's built.** A rule written on a
  field, such as `qty: Int where Positive` on a `Restock` record, used to be
  checked only when a record was decoded. Now `Restock { qty: 0, … }` is a compile error
  (`bynk.refine.literal_violates`), and a value that breaks the rule at run
  time faults the handler where the record is built (v0.897.0).
- **An event's field rules are checked when it's emitted**, on every target,
  so an event that breaks them is never published. Before, it reached
  in-process listeners and was refused only by a Workers listener's decode
  (v0.893.0). The rules themselves are now validated like a record's, so
  `String where Positive` on an event field is an error (v0.890.1).

### Actors and security

- **An actor's `where` is an ordinary expression.** A refinement actor, an
  actor narrowed by a rule such as "a signed-in author who is a moderator",
  used to accept only `hasClaim` and `claimEquals`. Now its rule is any pure
  `Bool` expression over the token's `identity` and `claims`, with new
  `claims.getBool` and `claims.getList` for claims that aren't strings
  (v0.887.0). An `Oidc` actor can be refined too (v0.890.0):

  ```bynk nocheck
  actor Moderator = Author where claims.getBool("moderator") == Some(true)

  actor Editor = Author where claims.getList("roles") is Some(roles) && roles.contains("editor")
  ```

  A rule that throws while it runs is a `403`, never an admission. The
  Reference's [`by` clause](https://bynk-lang.org/reference/actors/#the-by-clause)
  section covers the rest, and `bynk token` and `system` tests mint tokens
  for the common forms (v0.892.0).

### The tools

- **The editor renames an agent's `store` fields** everywhere they're used,
  and finds their references (v0.902.16). It also offers `replaces` after a
  `Map` or `Cache` store field, and no longer says those can't use it
  (v0.902.11).
- **The editor knows the new forms**: completion and hover for length rules
  on collections and `Bytes` (v0.902.3), and for `on batch`, `Queued`,
  `Handle` and `BatchResult` (v0.898.0).
- **The language server tells an editor what an agent's stored shape is**,
  beside what `bynk.schema.lock` recorded for it (v0.902.13, v0.902.17), and
  the diagnostic for a stored-state change that isn't additive carries the
  details as data (v0.902.18). These are for editor authors: with them, an
  editor can show what a migration step has to carry without reading the
  lock file itself.
- **`bynk explain` covers 18 more diagnostics**, including the ones reported
  with no source file (v0.902.4, v0.902.9, v0.902.15).
- **`bynk deploy --dry-run --format json`** lists the static assets each
  Worker will upload, with their count and size (v0.902.12).
- **`bynk fmt`** keeps a test suite's `uses` lines together, as it does in a
  context's header (v0.902.7).

### Testing

- **A suite's own `uses` works on its own.** `uses bynk.decode` in a suite
  now brings `DecodeErrorKind` into its cases even when the context under
  test doesn't use it, and likewise `bynk.ordering` and `bynk.validation`
  (v0.902.5).
- **`svc.batch(messages)`** addresses an `on batch` consumer at every tier,
  through the Worker's real `queue` entry at `system` (v0.894.0, v0.895.0).

## If you're upgrading

This span is short, so here is every breaking change. The Reference's
[Upgrading](https://bynk-lang.org/reference/upgrading/) page has each one in
full.

- **A record literal that breaks a field's rule no longer compiles**, and a
  record built at run time from a value that breaks it faults
  (v0.897.0). Use a value inside the rule, or loosen the rule.
- **An event that breaks its field rules faults the handler that emits it**,
  with a `RefinementViolation`, so nothing it emitted is published
  (v0.893.0).
- **An event field's rule must fit its type.** `String where Positive`, or a
  pair of bounds that contradict each other, is now an error, as it already
  was on a record (v0.890.1).
- **A listener's Worker no longer answers the old event route.** A publisher
  last deployed before v0.884 can't reach a listener deployed with this
  release. A whole-project `bynk deploy` is unaffected. A `--context` deploy
  of just the listener is refused while such a publisher is left out
  (`bynk.deploy.event_publisher_pre_cutover`), so redeploy the publisher
  first (v0.888.0).
- **A token that fails both an actor's rule and its identity's own rule is
  now a `401`, not a `403`**, because the identity is checked first. No
  source change is needed (v0.887.0).

Two more changes won't break a build, but will show up in one:

- **`hasClaim` and `claimEquals` are deprecated**, with a warning,
  `bynk.actor.claim_predicate_deprecated`, and will be removed in a later
  release (v0.890.0). `bynk check --fix` rewrites `claimEquals` for you. It
  won't touch a rule that uses `hasClaim`, for the reason below. The
  `actors-and-authorisation` showcase project has one, and gets the warning:

  ```bynk nocheck
  actor Moderator = Author where hasClaim("moderator")
  ```

  Check what type of value your identity provider puts in the claim, then
  write the test for that type, such as `claims.getBool("moderator") == Some(true)`.
- **`bynk fmt` reformats a test suite with two or more `uses` once**, to keep
  them together (v0.902.7). Nothing about the suite's meaning changes.

## Behind the decisions

The actor changes come from a set of decision records in the `bynk`
repository, and the one that explains why `--fix` leaves `hasClaim` alone is
[1206](https://github.com/bynk-lang/bynk/blob/main/design/decisions/1206-admission-predicate-open-pure.md).

**The problem.** An actor's rule used to come from a closed list of two
functions. `claimEquals("tier", "gold")` asks whether a claim is exactly a
string. `hasClaim("admin")` asks whether a claim is present and *truthy*, in
JavaScript's sense: `true`, a non-empty string, a non-zero number, and every
array and object, an empty `[]` included. A closed list can't grow to cover
every rule people need, so the record replaces it with ordinary expressions.
That raises the question of what to do with the rules already written.

**The options.** `claimEquals` was easy: it means exactly
`claims.get("tier") == Some("gold")`, so the fix writes that. `hasClaim` has
no exact match. `claims.has("admin")` lets in more tokens than before,
including ones where the claim is `false`, `0` or `""`. A boolean test,
`claims.getBool("admin") == Some(true)`, lets in fewer, and locks out a
claim that's a string or a list, which is the shape identity providers
commonly use for groups. Under a `!`, each of those errors flips direction.
A third option was a bridge method, `claims.truthy("admin")`, that would keep
the old meaning exactly.

**Why this one won.** An authorisation rule is the last place a tool should
guess. A fix that quietly widened who gets in would be a security bug, and
one that quietly narrowed it would lock out real users with no warning. A
`truthy` method would have kept JavaScript's truthiness in the language for
good, just to avoid one edit. So the warning suggests a test for each type a
claim could have, and leaves the choice to the person who knows what their
identity provider sends. The evaluation itself fails closed: the generated
check is wrapped so that a rule that throws is a `403`, whatever the rule
says.

## Try it

The Book's [Install](https://bynk-lang.org/book/introduction/install/) page
has the release binaries and how to check them; the tag is `v0.902.18`. Then
read the [Upgrading](https://bynk-lang.org/reference/upgrading/) entries
between your version and this one, and let `bynk check --fix` make the
changes it can.

The [showcase](https://github.com/bynk-lang/showcase) moved to 0.902.18 this
morning, but none of its projects use these features yet. So the code in
this post was adapted from the
[`queues`](https://github.com/bynk-lang/showcase/tree/main/queues) and
[`actors-and-authorisation`](https://github.com/bynk-lang/showcase/tree/main/actors-and-authorisation)
projects and checked against 0.902.18 with `bynk check` and `bynk test`,
rather than quoted from the showcase. For what's planned, see the
[roadmap](https://bynk-lang.org/project/versioning-and-roadmap/). And a
list can finally say how long it's allowed to be.
