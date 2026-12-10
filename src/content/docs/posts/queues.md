---
title: "Accepted is a promise"
description: "Cloudflare Queues in Bynk, read end to end: a route that enqueues work, a consumer that returns Ack or Retry, and tests that retry a job until stock arrives."
date: 2026-12-16
authors: matthew
tags: [concurrency, http, testing]
excerpt: "A warehouse takes orders now and packs them later. A walk through both ends of a Bynk queue, and what a consumer does with a job it can't finish."
series: inside-the-showcase
level: building
showcase: queues
bynkVersion: 0.909.1
---

When a web service answers `202 Accepted`, the customer hears a promise: the
work isn't done yet, but it's in hand. (HTTP itself calls 202 "intentionally
noncommittal", so the promise is the service's to keep.) The customer closes
the tab, and the service does the slow part later, from a queue.

That promise is only as good as two things. The work has to be on the queue
before the answer goes out, and whatever takes it off the queue has to know
what to do when it can't finish. This post reads the
[`queues`](https://github.com/bynk-lang/showcase/tree/main/queues) showcase
project from top to bottom to see how Bynk handles both ends.

## What it builds

A small warehouse. A customer posts an order over HTTP; the service puts a
packing job on a queue and answers at once. A *consumer*, the code that takes
messages off a queue, picks the job up later and packs it, if there's enough
stock on the shelf.

Along the way it shows:

- **`Queue` as a capability**, the producer end, named in the route's `given`
  like any other effect.
- **`service … from queue`**, the consumer end, with a handler that returns a
  *verdict* rather than calling an acknowledge API.
- **`.detach()`**, for an effect the handler doesn't wait for.
- **Queue tests at the `system` tier**, which deliver messages through the
  same entry point Cloudflare calls.

One thing to know before you start: sending to a queue is still
**experimental** in Bynk. The project's `bynk.toml` opts in:

```toml
[unstable]
allow = ["bynk.cloudflare.Queue"]
```

## The layout

The whole service is one context, `warehouse.packing`, in
`src/warehouse/packing.bynk`, with two test suites beside it:

- `tests/warehouse/packing.bynk` runs in process, with recording doubles for
  the queue and the logger.
- `tests/warehouse/system.bynk` runs at the `system` tier, through the
  Worker's real `queue` entry point.

Inside the context, the pieces line up like this:

```text
POST /orders ──sendValue──▶ "packing" queue ──message──▶ packer
                                                           │
                                                     Shelf(sku).take
```

The `api` service takes orders and restocks shelves, the `packer` service
consumes the queue, and a `Shelf` agent (Bynk's unit of state, a Durable
Object on Cloudflare) holds the stock for each item.

## A walk through the code

### Two shapes for one order

The file starts with two types that look almost the same. An `Order` is what a
customer posts, and its fields are *refined types*, types with a rule
attached:

```bynk
type Sku = String where Matches("[A-Z]{3}-[0-9]{3}")
type Quantity = Int where InRange(1, 99)
type Order = {
	sku: Sku,
	quantity: Quantity,
}
```

A `PackJob` is what travels on the queue, and its fields are plain on
purpose:

```bynk
type PackJob = {
	sku: String,
	quantity: Int,
}
```

Why loosen the type on the way in? Because a queue isn't an HTTP boundary.
At `POST /orders`, a bad order is refused with a `400` and the customer can
fix it. A message on a queue has no one to answer to, and the route isn't
the only possible sender: as we'll see, the consumer accepts messages from
any producer on the Cloudflare account, including an older version of this
one still running mid-deploy. If `PackJob` carried
refined fields, a job with a bad SKU would fail to decode before the
consumer's handler ever saw it. At this version that never loops (the
generated entry doesn't retry a body that can't be decoded; it drops it as a
fault, or moves it to a dead-letter queue), but the handler can't decide what
happens to it or say why. With plain fields, the consumer reads the job,
checks it itself, and drops a bad one deliberately, with a warning of its
own.

### The producer end

The queue is a capability, declared in one line:

```bynk
capability Packing = Queue @name("packing")
```

and the route names it in `given`, Bynk's list of the effects a handler may
use (`by Visitor` says anyone may call it over HTTP):

```bynk
on POST("/orders") (body: Order)
	-> Effect[HttpResult[String]]
	by Visitor
	given Packing, Logger
{
	let _ <- Packing.sendValue(PackJob { sku: body.sku, quantity: body.quantity })
	do Logger.info("queued \(body.quantity) x \(body.sku)").detach()
	Accepted("queued")
}
```

The two effects in the body are written differently, and the difference is
the point of the route.

`let _ <- Packing.sendValue(…)` waits for the send to finish (`<-` runs an
effect and waits for its result; `_` throws the result away). Only once the
job is on the queue does the route answer `Accepted`. If the send fails, the
handler fails, and the customer gets an error instead of a promise nobody
will keep.

`do Logger.info(…).detach()` doesn't wait. (`do x` is the short way to
write `let _ <- x`; it's `.detach()` that stops it waiting.) `detach` hands a
running effect to the runtime and carries on (on Workers, through
`ctx.waitUntil`), so the effect may finish after the response has
gone. Nothing depends on the log line, so there's no reason to hold the
answer for it. And if a detached effect fails, it isn't lost: the runtime
reports the failure itself, since there's no caller left to hand it to.

To be fair to the logger, the Book points out that `Logger.info` writes
before it returns, so it doesn't need detaching to be cheap. The showcase
detaches it to show the shape side by side with the send. `detach` earns its
keep on work that really is slow, such as a call to another service.

### The consumer end

The consumer is a service bound to the queue:

```bynk
service packer from queue("packing") {
```

Its one handler takes a `PackJob` and returns a `QueueResult`, a verdict on
the message:

- **`Ack`**: done with it; the message is removed from the queue.
- **`Retry(reason)`**: deliver it again later. The reason is logged.

(There's a third, `RetryAfter(reason, delay)`, which retries after a delay.
The showcase doesn't use it; it comes up again under *Make it yours*.)

The handler first admits the job's fields through the same refined types the
route used. A job that can't pass is dropped, with a warning:

```bynk
on message(job: PackJob) -> Effect[QueueResult] by Producer given Logger {
	match Sku.of(job.sku) {
		Err(_) => {
			do Logger.warn("dropping a job for unknown SKU \(job.sku)").detach()
			Ack
		},
```

(`by Producer` says who may send to this queue: here, any producer on the
Cloudflare account.)

A well-formed SKU then goes through the same check for the quantity, a
nested `match` on `Quantity.of(job.quantity)`, and a job asking for 0 or 500
of something is dropped the same way. A job that passes both asks its
`Shelf` for the stock:

```bynk
Ok(quantity) => {
	let taken <- Shelf(sku).take(quantity)
	if taken {
		do Logger.info("packed \(quantity) x \(sku)").detach()
		Ack
	} else {
		Retry("not enough \(sku) in stock")
	}
},
```

This is where the verdict earns its place. It isn't a success or failure
flag. A job whose SKU isn't even well formed *failed*, but it's `Ack`ed, because
retrying it can never help: it would only use up the retry limit and then be
deleted anyway. A job that's short of stock hasn't failed at all, but it's
retried, because a restock might arrive before the next delivery. The
handler says what should happen to the message, and the framework turns that
into the platform's acknowledge or retry call.

That matters because of how Cloudflare Queues behaves underneath. Delivery
is *at least once*, so a message can arrive more than once. A consumer gets
three retries by default, after which a message is deleted unless the
consumer has a dead-letter queue. And when a consumer throws, the whole batch
of messages it was handed is retried, unless each message was acknowledged
or retried on its own. Bynk's generated entry settles every message from its
verdict, one by one, so one bad job doesn't drag its neighbours round again.
If the handler itself fails before reaching a verdict (say the `Shelf` call
faults), the entry reports the fault and retries that one message, and the
rest of the batch is settled as usual.

Two limits are worth naming. "Well formed" isn't "exists": a SKU such as
`ZZZ-999` passes `Sku.of`, finds an empty shelf, and is retried until the
limit deletes it, which is one more reason to want the dead-letter queue
below. And at least once means a job can be packed twice: if `take`
succeeds but the acknowledgement is lost, the redelivery takes the stock
again. The showcase accepts that to stay small. A real packer would carry an
order id on the job and claim it before taking stock, as
[*The order that arrived twice*](../idempotency/) does for HTTP retries.

## The tests

### At the `system` tier

`tests/warehouse/system.bynk` runs the consumer as it will be deployed. Each
`packer.message(…)` serialises the job, sends it through a JSON round trip and
delivers it through the Worker's real `queue` entry point, and the case reads
back the verdict. State carries through a case, which makes the most useful
test possible:

```bynk
case "a job waits for stock, then is packed on redelivery" {
	let first <- packer.message(PackJob { sku: "MUG-001", quantity: 3 })
	expect first is Retry("not enough MUG-001 in stock")
	let _ <- api.POST("/stock/:sku", "MUG-001", 3) by Visitor
	let second <- packer.message(PackJob { sku: "MUG-001", quantity: 3 })
	expect second is Ack
	let left <- api.GET("/stock/:sku", "MUG-001") by Visitor
	expect left is Ok(0)
}
```

The first delivery finds an empty shelf and asks to be retried. The shelf is
restocked over HTTP, the same job is delivered again, and this time it's
packed and the stock is gone. The test plays the platform's part, delivering
the message twice, so the whole retry story runs in milliseconds.

The other `system` cases drop a job for an unknown SKU and one for 500 mugs
(both `Ack`ed, with the stock untouched), and send an order with a quantity
of `0` over the wire to show the HTTP boundary refusing it before anything is
queued.

### In process

`tests/warehouse/packing.bynk` runs without the Worker. Here the queue
producer and the logger are recording doubles, so a case can check what the
route did rather than what happened downstream:

```bynk
case "an order is put on the queue and accepted at once" {
	let r <- api.POST("/orders", Order { sku: "MUG-001", quantity: 2 }) by Visitor
	expect r is Accepted("queued")
	expect Packing.sendValue called once
	expect Logger.info called once
}
```

Nothing sent in a test reaches the consumer. That's deliberate: a route test
checks that the route sent one message, and a consumer test delivers the
messages it wants, so each end is tested on its own terms. It's also why the
consumer cases call `packer.message(…)` themselves.

## Make it yours

### Keep what the retries give up on

Run `bynk check .` in the project and you'll see a warning:

```text
[bynk.queue.no_dead_letter] Warning: queue consumer `packer` has no dead-letter queue, so a message that reaches the retry limit is deleted
```

A job that waits for stock that never comes is retried three times and then
silently deleted. That's probably not what a warehouse wants. Add a
`delivery { }` section to the consumer, which Bynk writes into the generated
`wrangler.toml`:

```bynk nocheck
service packer from queue("packing") {
	delivery {
		retries: 5,
		deadLetter: "packing-dlq",
	}
```

The warning goes away, and `bynk deploy` creates `packing-dlq` if it's
missing. A message that exhausts its five retries now lands there for a
person, or another consumer, to look at. (If deleting really is what you
want, `deadLetter: None` says so and silences the warning.)

### Back off between retries

Retrying at once is optimistic when the shelf is empty. The handler can take
the delivery's metadata as a second parameter, a `QueueDelivery` (add it to
`consumes bynk.cloudflare { … }`), and wait longer each time:

```bynk nocheck
on message(job: PackJob, delivery: QueueDelivery) -> Effect[QueueResult] by Producer given Logger {
```

```bynk nocheck
RetryAfter("not enough \(sku) in stock", 30.seconds * delivery.attempts)
```

`bynk check` is happy with that, but `bynk test` isn't:

```text
✗ a job waits for stock, then is packed on redelivery
  expect first is Retry("not enough MUG-001 in stock")
first was {"tag":"RetryAfter","reason":"not enough MUG-001 in stock","delay":30000}
```

The verdict changed, so the test that pinned it down fails, which is what
you'd want. Change the expectation to
`RetryAfter("not enough MUG-001 in stock", 30.seconds)` and it passes again.

### Run it

```sh
git clone https://github.com/bynk-lang/showcase
cd showcase/queues
bynk test .
bynk dev
```

To go further:

- [Process a queued message](https://bynk-lang.org/book/guides/entry-points/queue/),
  the guide in the Bynk book
- [The queue reference](https://bynk-lang.org/reference/queue/), for
  verdicts, the delivery policy and dead-letter queues
- [Synchronous and asynchronous sends](https://bynk-lang.org/book/concepts/effects-and-capabilities/synchronous-and-asynchronous-sends/),
  for `<-`, `do` and `.detach()`

The route waits for the queue because `Accepted` is a promise. The consumer
keeps it by saying, for every job, whether it's done, worth another try, or
never going to happen.
