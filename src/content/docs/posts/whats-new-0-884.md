---
title: "Events you can count on"
description: "Bynk 0.639 to 0.884: durable event delivery with retries and dead letters, typed HTML pages, API keys and rate limits, and what to change to upgrade."
date: 2026-12-02
authors: matthew
tags: [deployment, security, http, tooling]
excerpt: "More than 560 versions in one look back: events that retry and dead-letter, HTML the compiler reads, and a checklist for upgrading."
series: whats-new
level: building
showcase: events
bynkVersion: 0.884.8
---

Last week, [The checkout that doesn't know who's listening](../events/)
ended with a candid list of what Bynk's events didn't do yet. A listener that
failed wasn't tried again. Every listener heard every event, however narrow its
pattern. And a listener that also called its publisher couldn't be deployed.
Bynk 0.884.8, released today, crosses most of that list off.

This is the first post in *What's new in Bynk*, and it covers every release
since the version the earlier posts were written against: **v0.639.2 to
v0.884.8**. Bynk doesn't have big releases. Every change that's merged gets a
version of its own, so this span is more than 560 increments, and the
[release pages](https://bynk-lang.org/reference/releases/) list every one.
Here are the ones you'd notice.

## The headline

### Events that retry, and a place for the ones that don't

On Cloudflare, each service that listens for an event now has a Cloudflare
Queue of its own, and a dead-letter queue (where a message goes when it has
failed too many times) beside it. The compiler creates and names both, and
`bynk deploy` provisions them. The publisher sends each event to the queue of
every listener whose pattern matches it, and each listener's Worker takes
events off its own queue.

That one change fixes three items on the events post's list. Ordering is
the exception, and it comes up below.

- **A listener that faults is run again.** By default it's retried three
  times, with a growing wait between attempts, and then the event goes to the
  listener's dead-letter queue, where you can
  [redrive it by hand](https://bynk-lang.org/book/guides/events/redrive-a-dead-lettered-event/)
  once the fault is fixed. One listener's failures don't hold up the others,
  because each has its own queue.
- **A pattern filters the delivery, not just the handler.** Since v0.884.0 the
  publisher checks a listener's pattern before it sends, so an international
  order no longer reaches the domestic-only loyalty scheme at all.
- **A listener can call its publisher.** The publisher sends to a queue rather
  than calling the listener directly, so there's no longer a cycle for
  `bynk deploy` to refuse.

A listener tunes its retries, batching and concurrency in a `delivery { }`
section. Here is the loyalty scheme from the
[`events`](https://github.com/bynk-lang/showcase/tree/main/events) showcase
project, asking for five retries, at least half a minute apart:

```bynk nocheck
service AwardPoints from Events(OrderPlaced { region: Region.Domestic, .. }) {
	delivery { retries: 5, retryDelay: 30.seconds }

	on event(e: OrderPlaced) -> Effect[()] {
		Points(e.customer).award(e.orderId, e.totalPence / PencePerPoint)
	}
}
```

The section is the same one a queue consumer gained in v0.661.0, without a
`deadLetter` key, since an event's dead-letter queue is always the one Bynk
made for it.

The guarantee behind it is **at least once**. An agent (a piece of state with
the handlers that change it) writes each event it emits to an *outbox* in the
same transaction as its state, so an event from a handler that committed can't
be lost between the commit and the send. A service, which has no state of its
own, sends its events before its handler returns, or faults if it can't. The
publisher waits for the hand-off to the queues, and never for a listener to
run.

Two things are given up in return. Events are no longer delivered in the
order they were emitted, and a single event's message can be at most 127,000
bytes. There's more on the first under
[Behind the decisions](#behind-the-decisions), and the
[events chapter](https://bynk-lang.org/book/concepts/events/understand-events/)
of the Book has the rest. Replay, reading back events you missed from a
durable log, is still to come.

### Pages the compiler has read

The second headline is experimental, behind `bynk.html.typed`, but it's the
biggest new piece of the language. Bynk can now build HTML pages, and it reads
their markup at compile time the way a browser would.

A page's shell can live in an ordinary `.html` file, declared as a `template`
whose `\(name)` placeholders are the fields of a record. Smaller pieces can be
written in code, as `html"…"` fragments. Either way, the compiler knows what
each placeholder sits in, and escapes the value for that place: text, a quoted
attribute or a URL. A value it can't make safe is a compile error, not a
guess. Escaping by context is familiar from Go's `html/template`, and JSX
escapes text by default. What Bynk adds is that it all happens at compile
time, with types: a URL has to be an `Href`, so it's checked once, where
it's made, rather than sanitised on the way out:

```bynk nocheck
type Item = {
	name: String,
	link: Href,
}

fn row(item: Item) -> Html {
	html"<li><a href=\"\(item.link)\">\(item.name)</a></li>"
}
```

`item.name` lands in element text, so a `String` is fine, and it's escaped as
text. The `href` is a URL, so it takes an `Href`, a URL checked when it's
made: `Href.of(s)` returns `None` for a `javascript:` link, so one can never
reach the page. Leave the quotes off the `href` and the build fails, because a
space in the value could end the attribute.

Around that, `Page(html)` and `PageError(status, html)` send a page from an
HTTP handler (v0.861.0), and a service can ask for `security { csp: computed }`
(v0.864.0): a Content Security Policy built from the pages themselves, listing
a hash of every inline script and style, so any other inline code doesn't run.
The editor highlights the markup and knows what fills each placeholder. The
Book's [Serve a page from an HTML file](https://bynk-lang.org/book/guides/entry-points/serve-a-page/)
walks through it, and
[Understand HTML safety](https://bynk-lang.org/book/concepts/html/understand-html-safety/)
says exactly what it guarantees and what it doesn't.

## What changed

The rest of the selection, a sentence or two each.

### The language

- **`pattern as name`** binds the whole value a pattern matched, so a `match`
  can check a value's shape and keep it too (v0.808.0).
- **`?` on an `Option`** returns `None` early, as it already returned an `Err`
  early on a `Result` (v0.712.0).
- **`uses` takes a list and an alias**, as in `uses lib.y { Status as YStatus }`
  or `uses lib.y as Y`, so two libraries that share a name no longer clash
  (v0.727.0).
- **Constants can differ by environment.** `const X: T = env(NAME, default)`
  reads its value from `bynk.toml` for each deploy environment (v0.717.0), and
  `bynk check --env staging` finds a value an environment forgot to set
  (v0.748.0).
- **Renaming a stored field keeps its data.** `name: T replaces old` says that
  a field had an earlier name, so an agent's stored state, and every kind of
  store collection, reads back across the rename (v0.791.0 onwards).
- **Wire names.** `@name("…")` sets the name a field or variant has on the
  wire, and `@discriminator("…")` the key that carries a sum's variant, so a
  third party's JSON can be decoded as it is (v0.800.0).
- **A `Secret` type.** `Secrets.get` returns an opaque `Secret` that no log,
  error, test diff or comparison can show; `reveal()` gets the text where it
  must leave, and `matches` compares in constant time (v0.776.0).
- **`CallOutcome`.** `.outcome(args)` on a call to another context, or to an
  agent, says whether it was `Handled`, `Rejected`, `Faulted` or `Unreachable`,
  so a caller can recover from a failed call instead of faulting with it
  (v0.656.0, v0.682.0).
- **Smaller things:** `Ordering` and `compare` (v0.664.0); new methods on
  `String`, `List`, `Map` and `Set`, which replace the old `bynk.string`,
  `bynk.list`, `bynk.map` and `bynk.set` functions; and `Instant` and
  `Duration` that print as `2026-11-22T10:00:00.000Z` and `1h30m`
  (v0.706.0).

### HTTP and security

- **Rate limits.** `@rateLimit(Limiter, key: clientIp)` answers `429` with a
  `Retry-After` before the body is read (v0.743.0), and `key: identity`
  counts per signed-in caller (v0.759.0).
- **API keys** (experimental). An `ApiKey` actor lets your customers mint, list
  and revoke their own keys, stored only as hashes salted with a server-side secret, with no key
  handling written by hand (v0.824.0 onwards). The Book's
  [Issue API keys to your customers](https://bynk-lang.org/book/guides/actors/issue-api-keys-to-your-customers/)
  shows a whole service.
- **Problem details.** `errors { format: problem }` answers errors as
  `application/problem+json` (RFC 9457), and `bynk openapi` and the generated
  client describe them (v0.705.0, v0.711.0).
- **Routes.** A route's last segment can be a `*rest` segment
  (`on GET("/files/*key")`, v0.820.0), routes are tried in a defined order
  (v0.659.0), and an `on ANY(…)` route can pass a request through to another
  origin (v0.831.0).
- **Safer defaults.** A request body is capped at 1 MiB unless the route
  raises it (v0.684.0), a response to a signed-in caller is
  `Cache-Control: private` (v0.687.0), and an HTML page can't be framed by
  another site unless you name it (v0.692.0).
- **Cryptography.** Password hashing and key derivation (v0.801.0), and
  authenticated encryption with `Crypto.seal` and `open` (v0.804.0).

### The tools

- **`bynk new` writes a test**, so a brand-new project's `bynk test` has
  something to pass (v0.763.0).
- **`bynk eval`** runs a snippet and reports each `expect` beside its value,
  and can run it as a `system` case, against a route's real HTTP boundary
  (v0.873.0, v0.879.0).
- **Machine-readable output.** `bynk check --format json` (v0.772.0),
  `bynk tail --format json` (v0.869.0) and bundle sizes in
  `bynk build --format json` (v0.870.0), for scripts and CI.
- **The editor** renames a context everywhere it's written (v0.780.0), shows
  each environment's value of an `env(…)` constant on hover (v0.753.0), and
  offers to write an agent's migration step when its state changes shape
  (v0.872.0).
- **`bynk fmt`** with no paths formats the whole project (v0.770.0).

### Testing

- **`expect <call> violates <name>`** checks that a named invariant refused a
  call's commit (v0.737.0).
- **`for all`** draws values across their realistic range: wide integers,
  strings with whitespace and emoji, real calendar dates and members of a
  regex (v0.673.0, v0.685.0).
- **Stubs reach further.** A test can stub a consumed context's service
  (v0.649.0) and make an agent's operation fault (v0.699.0), and a commons
  declared `for tests` holds the helpers several suites share (v0.710.0).

### The platform

- **Queues.** A queue consumer's `delivery { }` section sets its retries,
  batching and dead-letter queue (v0.661.0), a consumer can ask for a message
  again later with `RetryAfter` (v0.679.0), and a message that can't be
  decoded goes straight to the dead-letter queue instead of being retried
  (v0.675.0).
- **Tracing.** Every request carries a trace id across contexts, written on
  every log line (v0.735.0, v0.760.0); Workers Logs is on by default
  (v0.714.0); and `trace_sample` records a sample of a deployed Worker's
  requests (v0.880.0).
- **AI.** `Ai.generateValue[T]` asks a model for JSON matching a Bynk type and
  decodes the reply, refinements included (v0.806.0), and
  `Ai.generateStream` streams a reply as it's written (v0.821.0).
- **Data residency.** An agent or a D1 database can be kept in one Cloudflare
  jurisdiction, such as the EU (v0.787.0, v0.789.0).
- **One tested Wrangler.** When you don't have Wrangler installed, `bynk dev`
  and `bynk deploy` use one exact, tested version, instead of whatever is
  newest (v0.884.4).

## If you're upgrading

This span has a lot of breaking changes, as you'd expect of more than 560
versions before 1.0. The Book's
[Upgrading](https://bynk-lang.org/reference/upgrading/) page lists every one,
newest first, with its fix. These are the ones most projects will meet:

- **Every handler names its actor.** An `on call` handler (v0.642.0), a queue
  `on message` (v0.709.0) and an email `on message` (v0.724.0) need a `by`
  clause. `bynk check --fix` inserts the one that means what the old default
  did.
- **Deploys need a Cloudflare API token.** `bynk deploy` now manages queues,
  KV namespaces, R2 buckets, D1 databases and Vectorize indexes through
  Cloudflare's API, so a project that uses them needs `CLOUDFLARE_API_TOKEN`
  and `CLOUDFLARE_ACCOUNT_ID` set; `wrangler login` alone is no longer enough
  (v0.807.0 to v0.825.0).
- **Event delivery changes meaning** with no change to your source
  (v0.857.0, v0.866.0). A listener can be sent an event more than once, but
  a repeat of an `eventId` its handler has already handled is skipped.
  A handler that faulted part-way is run again with the same `eventId`, so
  what it did before the fault must be safe to repeat. Events also arrive
  in any order, and an event over
  127,000 bytes faults its publisher. A whole-project `bynk deploy` puts
  things in the right order for you. A `--context` deploy of just a
  publisher is refused until each of its listeners has been deployed once
  on this version, so that every listener is reading its queue before
  events start waiting in it.
- **Secrets are `Secret`s.** `Secrets.get` returns `Effect[Option[Secret]]`,
  not a `String`. Call `reveal()` where the text must leave, and compare with
  `matches` (v0.776.0).
- **Some `match`es need another arm.** `HttpResult` is now extensible, so a
  `match` that lists its variants needs a wildcard (v0.809.0), and
  `QueueResult` and `BoundaryRejection` gained variants (v0.675.0, v0.679.0,
  v0.743.0).
- **Some types got stricter.** `Kv.putTtl` takes a `KvTtl` (`1.day`), not a
  number of seconds (v0.667.0); a queue's send delay is a `QueueDelay`
  (v0.688.0); and a cron handler's time is an `Instant` (v0.644.0).
- **`parTraverse` that returns nothing is `parForEach`**, on a `List`
  (v0.646.0) and on a stored `Map` (v0.680.0, which `bynk check --fix`
  renames).
- **`toString` on time.** `Instant` and `Duration` print as text, not as a
  count of milliseconds; code that read the number back should use
  `toEpochMillis()` or `toMillis()` (v0.706.0).
- **HTTP defaults** (v0.684.0, v0.687.0, v0.692.0, above). Raise the body cap
  with `@limit`, and name a site that may frame your pages in
  `security { frameAncestors }`.
- **A WebSocket service declares `on close`** (v0.781.0), and a frame over
  1 MiB is closed unless the service raises `limits { maxFrame }`
  (v0.802.0).

## Behind the decisions

The events work is a set of decision records in the `bynk` repository, and
the one with the hardest trade-off is
[1110](https://github.com/bynk-lang/bynk/blob/main/design/decisions/1110-event-ordering-best-effort.md),
on ordering.

**The problem.** Events used to be delivered by one Durable Object (a
Cloudflare object with storage of its own, which handles its requests one at
a time) per publishing context, which sent them to each listener in turn.
Because it worked through them one at a time, it gave two partial promises: the events one handler
emitted arrived in the order it emitted them, and so did the events of one
agent's successive calls. Bynk documented both. But the same design was why a
failed delivery was logged and dropped, why the publisher waited for every
listener, and why every event of a context went through one bottleneck. Cloudflare Queues
fix all three, and promise no order at all, not even within one batch sent to
one queue.

**The options.** One was to keep the order by serialising delivery: a
consumer that runs one message at a time, with a buffer to put messages back
in order. That brings the bottleneck back. Another was to send all the events
one handler emits to a listener as a single message, which keeps the first
promise. But then one failed event retries all of them. Skipping the ones that
had already succeeded would need a second, per-event system of claims, and
the size limit would apply to their total.

**Why this one won.** Ordering became *best effort*, and each event became one
message with its own acknowledgement, retries and dead-letter fate. A
documented guarantee was withdrawn, which isn't done lightly, but the advice
for a listener that needs an order didn't change: carry a sequence number in
the event. The record leaves room for an opt-in order later, numbered from the
agent's outbox, for the listeners that need it.

Its siblings tell the rest of the story:
[1108](https://github.com/bynk-lang/bynk/blob/main/design/decisions/1108-event-delivery-queue-per-subscriber.md)
on why each listener gets its own queue, rather than one per context or per
event type, and
[1109](https://github.com/bynk-lang/bynk/blob/main/design/decisions/1109-event-delivery-at-least-once-from-commit.md)
on the at-least-once guarantee. 1108 also records one cost worth knowing
before you deploy: on the Workers Free plan, the daily allowance of queue
operations caps a project at about 3,300 deliveries a day, so a production
event workload needs Workers Paid.

## Try it

The Book's [Install](https://bynk-lang.org/book/introduction/install/) page
has the release binaries and how to check them; the tag is `v0.884.8`. Then
read the [Upgrading](https://bynk-lang.org/reference/upgrading/) entries
between your version and this one, and let `bynk check --fix` make the changes
it can.

The [showcase](https://github.com/bynk-lang/showcase) projects are still
pinned to 0.639.1, so they don't show these features yet. That's why the
code in this post was adapted from the Book and from the
[`events`](https://github.com/bynk-lang/showcase/tree/main/events) project,
and checked against 0.884.8 rather than quoted from the showcase. For what's
planned, see the
[roadmap](https://bynk-lang.org/project/versioning-and-roadmap/).
