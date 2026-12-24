---
title: "Which failure did you get?"
description: "Promise.all and Promise.race: why the error you see depends on timing, what keeps running after you answer, and how Bynk's par, race and within behave."
date: 2026-12-29
authors: matthew
tags: [concurrency, errors]
excerpt: "Run three calls at once and the error you see depends on which failed first. Bynk's par reports the same one every time, and says plainly what it doesn't cancel."
series: the-problem-with
level: designing
showcase: concurrency
bynkVersion: 0.940.0
---

A product page needs three things: how many are in stock, the price, and a
delivery estimate. Each comes from a different service, so the page asks for
all three at once. Then a bad deploy goes out, and the page starts failing.
On Monday the log says the stock service timed out. On Thursday, same deploy,
it says the price lookup was refused. Which one was the real problem?

Both were. Which one you saw came down to which happened to fail first, and
that was luck. This post is about why, what else is quietly going on when it
happens, and what Bynk does instead.

## The problem

Three lookups in a row cost the sum of their latencies. If stock takes 80 ms,
price 120 ms and delivery 200 ms, the page waits 400 ms. None of them needs
another's answer, so the obvious move is to start all three together and wait
for the slowest. In TypeScript that's `Promise.all`:

```ts
const [stock, price, delivery] = await Promise.all([
  stock.level(sku),
  prices.get(sku),
  couriers.estimate(sku),
]);
```

That cuts the wait to 200 ms. It also brings two surprises when something
goes wrong.

**The error depends on timing.** MDN puts it exactly: `Promise.all` "rejects
when any of the input's promises rejects, with this first rejection reason".
*First* means first in time, not first in the list. If the stock and price
lookups both fail, the one you see is whichever failed sooner on that
particular request. Two requests broken by the same bug can report two
different errors, as the page above did.

**The other calls keep going.** When `Promise.all` rejects, it stops waiting,
but nothing stops the work. The delivery lookup is still running, and its
result, or its own failure, goes nowhere. On Cloudflare Workers, where Bynk
deploys, there's a further twist: the runtime's documentation says that an
async call "that is neither awaited nor passed to `ctx.waitUntil()` can be
canceled when the invocation ends". So work left behind may finish, or may be
cut off part way through, and which one happens isn't up to you. For a read,
that's waste. For a write, it can be half a write.

There's a mirror-image problem with `Promise.race`, which you might reach for
to ask two copies of the price service and take whichever answers first. It
"settles with the eventual state of the first promise that settles", success
or not. So if one mirror is down and refuses instantly, that refusal wins the
race, and the healthy mirror's answer a moment later is thrown away. That's
the opposite of what asking twice was meant to achieve.

## How it's usually handled

JavaScript has the pieces to fix each of these, and many teams use them well.

- **`Promise.allSettled`** waits for every promise and hands back an array
  of outcomes, each `"fulfilled"` or `"rejected"`. Nothing is left running,
  and you can pick the error to report by position rather than by timing. The
  cost is that you write that picking yourself, every time.
- **`Promise.any`** is the right tool for asking two mirrors. It fulfils
  with the first *success*, and only rejects, with an `AggregateError`
  holding every reason, if they all fail.
- **`AbortController`** lets you tell work to stop. You pass its `signal` to
  `fetch` (or to anything else that accepts one) and call `abort()` when you
  no longer need the answer. It's cooperative: each function has to accept
  the signal and check it, and anything that doesn't simply carries on.
- **Structured concurrency** goes further, and it's worth naming because it's
  where much of the thinking comes from. Kotlin's coroutine scopes, Swift's
  task groups, Python's `asyncio.TaskGroup` and Java's `StructuredTaskScope`
  share one rule: concurrent work started inside a scope finishes inside it.
  None of it outlives the block that started it. When one task fails, the
  usual policy is to cancel its siblings and wait for them to wind down.
  Java's version has taken a while to settle: it's still a preview API in
  JDK 27, and becomes final in JDK 28, due in March 2027.

Where does JavaScript stop short? Each piece is a choice you make at every
call site, and the default you reach for first, `Promise.all`, is the one with
both surprises. Cancellation is opt-in and only as deep as the code that
honours the signal. And on a Worker, `waitUntil` adds its own rules about
what survives the response.

## Bynk's answer

The [`concurrency`](https://github.com/bynk-lang/showcase/tree/main/concurrency)
showcase project is the product page from the top of this post. It uses three
tools, each a small, fixed rule.

### `par`: wait for everything, report in source order

The handler issues its three lookups in a `par` block:

```bynk
	on call(sku: Int) -> Effect[String] by Caller given Stock, Prices, Couriers {
		par {
			let stock <- Stock.level(sku)
			let price <- fastestPrice(sku)
			let delivery <- deliveryNote(sku)
		}
		let shelf = if stock > 0 { "\(stock) in stock" } else { "out of stock" }
		Effect.pure("£\(price), \(shelf), \(delivery)")
	}
```

`<-` waits for an *effect* (Bynk's word for work that touches the outside
world, such as a call to another service). Inside `par`, the three effects
are started together, in the order written, and the names they bind are in
scope from the closing brace on.

The difference from `Promise.all` is what happens on failure. If an effect
*faults* (fails in a way the code didn't return as a value; in TypeScript
terms, its promise rejects), the block still waits for the others to settle.
Then it raises the **first fault in source order**: the first in the code,
not the first in time. Any other faults are attached to it as `suppressed`,
so a log shows them all. Swap two lines and you change which fault wins;
nothing else does.

If you're coming from TypeScript, the generated code will look familiar. The
block compiles to a call to a small runtime helper that runs
`Promise.allSettled` over the three calls, then throws the first rejection in
array order:

```ts
const [stock, price, delivery] = await __bynkSettleAll([() => deps.Stock.level(sku), () => fastestPrice(sku, deps, deps.__exec), () => deliveryNote(sku, deps, deps.__exec)]);
```

So `par` is the careful `allSettled` pattern, written once, in the compiler.
Like structured concurrency, the block doesn't finish until every branch has
settled. Unlike most of it, `par` doesn't cancel the siblings when one fails:
it lets them finish, for a reason we'll come to. (`race` and `within`, below,
are the deliberate exception: a branch that uses one can settle while the call
it gave up on is still running.)

### `race`: first to succeed

The price comes from two regional mirrors, and `fastestPrice` asks both:

```bynk
fn fastestPrice(sku: Int) -> Effect[Int] given Prices {
	Prices.get("east", sku).race(Prices.get("west", sku))
}
```

`a.race(b)` takes the first side to *succeed*, as `Promise.any` does. A
mirror that refuses instantly doesn't win; the race waits for the other. If
both fault, you get the first in source order, with the other suppressed,
the same rule as `par`. And a tie, two answers at the same instant, goes to
the side written first.

### `within`: a deadline

The delivery estimate is a nicety, so the page gives the courier two seconds
and then renders without it:

```bynk
fn deliveryNote(sku: Int) -> Effect[String] given Couriers {
	let r <- Couriers.estimate(sku).within(EstimateBudget)
	match r {
		Ok(days) => Effect.pure("delivery in \(days) days"),
		Err(TimedOut { .. }) => Effect.pure("delivery date to follow"),
	}
}
```

`e.within(d)` turns any effect into one that returns a `Result`: `Ok` with
the answer, or `Err(TimedOut)` if the deadline passed first. Because it's an
ordinary `Result`, the compiler makes you say what happens on a timeout, here
a gentler line on the page. (`TimedOut` comes from Bynk's standard library,
which is why the unit says `consumes bynk { TimedOut }`.)

### What none of them does: cancel

Here's the part that surprises people. When `race` picks a winner, the loser
is **not cancelled**. When `within` gives up waiting, the courier call is
**not cancelled** either. Each is handed to the Worker's `waitUntil`, which
keeps it alive after the response goes out so that it can finish. The
showcase's tests say so in so many words:

```bynk
	// The loser was not cancelled: it was asked too.
	expect Prices.get called 2 times
```

The reason is the Workers behaviour from earlier. A promise left running when
the response returns can be cut off part way. So for Bynk, dropping the
abandoned effect wouldn't mean "it didn't happen"; it would mean "it might
have half happened". Decision record
[0687](https://github.com/bynk-lang/bynk/blob/main/design/decisions/0687-effect-within-timeout.md),
which added `within`, chose to let the work finish: the cost is that "you
cannot assume it did not", as the Book puts it, but the work gets the chance
to finish, within the platform's limits, rather than being cut off as soon as
the response goes out. [0691](https://github.com/bynk-lang/bynk/blob/main/design/decisions/0691-effect-race.md)
made the same choice for `race`.

Real cancellation, of the kind structured concurrency offers, was considered
and set aside as a non-goal: it "would need an abort signal through every
capability, adapter and binding". For the one case where work must truly stop,
an HTTP request, `Fetch` has its own `timeout`, which aborts the request.

That's also why `par` waits rather than cancels. It's the same trade: a fast
failure waits for a slow sibling, so no branch is still unsettled when the
block ends.

## The trade-offs

- **Nothing is cancelled.** A race does the work twice and pays for it twice,
  and the loser's side effects happen. Race reads, and writes that are
  idempotent (safe to repeat). Racing two payment calls pays twice. Bynk
  can't warn you, because the compiler can't tell a read from a write.
- **A timeout means "I didn't wait to find out".** `Err(TimedOut)` doesn't
  mean nothing happened. The call may still finish after the handler has
  moved on, so a retry after a timeout can do the work twice.
- **A fast failure waits for a slow sibling.** In a `par` block, the
  handler doesn't hear about a fault until everything else has settled. With
  a 200 ms courier and a stock lookup that fails at once, the page still
  takes 200 ms to fail. That's the price of a fault that doesn't depend on
  timing. If a sibling might hang, give it a `within`: while one branch never
  settles, the block never raises another's fault.
- **The cut-off isn't Bynk's.** `waitUntil` keeps the abandoned work alive,
  but only within the platform's limits: Cloudflare gives it up to 30 seconds
  after the response, shared across a request, and cancels anything still
  unsettled after that. A loser that faults later is logged by the platform,
  not handled by your code.
- **The bindings in a `par` can't use each other.** A call that needs
  another's result goes after the block. The compiler refuses one that
  mentions a sibling's name.
- **`race` takes two sides at a time.** You can chain it,
  `a.race(b).race(c)`, but there's no race over a list yet. 0691 names a
  `raceAll` as a possible follow-up.
- **Not everywhere.** `race` and `within` need somewhere to hand the
  abandoned work, so they're refused in an agent handler, a provider and a
  WebSocket handler, which have no execution context to give it to.

## See it working

The tests in
[`concurrency`](https://github.com/bynk-lang/showcase/tree/main/concurrency)
run every case on virtual time. A stub can answer after a delay, or never,
and the test harness moves its clock forward instead of sleeping, so the
suite takes no real time and gives the same result on every run:

```bynk
	stub Prices.get("east", _) returns 13 after 2.seconds
	stub Prices.get("west", _) returns 12 after 1.second
```

Alongside the faster mirror winning, the cases cover a mirror that fails fast
and still loses to one that answers three seconds later, a courier that
`never` answers, an estimate that lands exactly on the deadline (a tie goes
to the effect), and a join where the stock lookup faults. That last one checks
that the page faults, and that its siblings had already been asked:

```bynk
	expect page.call(7) faults
```

```sh
git clone https://github.com/bynk-lang/showcase
cd showcase/concurrency
bynk test .
```

To go further:

- [Run independent calls at the same time](https://bynk-lang.org/book/guides/effects-and-capabilities/run-independent-calls-at-the-same-time/),
  [Ask two sources and take the first answer](https://bynk-lang.org/book/guides/effects-and-capabilities/ask-two-sources-and-take-the-first-answer/)
  and [Bound how long a call may take](https://bynk-lang.org/book/guides/effects-and-capabilities/bound-how-long-a-call-may-take/),
  the guides in the Bynk book
- [What a join guarantees on failure](https://bynk-lang.org/book/concepts/effects-and-capabilities/what-a-join-guarantees-on-failure/)
  and [What a timeout stops](https://bynk-lang.org/book/concepts/effects-and-capabilities/what-a-timeout-stops/),
  for the reasoning
- [Testing: latency and virtual time](https://bynk-lang.org/reference/testing/#stub-latency)

Back on the product page, the same bad deploy now gives the same error every
time: the stock lookup's, because it's first in the code.
