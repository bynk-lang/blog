---
title: "The housekeeping you don't write"
description: "From a hand-written Cloudflare Durable Object to a Bynk agent: indexes, expiring entries and trimmed logs declared on the state, and the code Bynk emits."
date: 2027-01-03
authors: matthew
tags: [agents, data]
excerpt: "A Durable Object starts small, then grows an index, an expiry sweep and a log trimmer. A Bynk agent declares all three on its state."
series: from-typescript
level: building
showcase: storage-and-queries
bynkVersion: 0.940.0
---

A shop keeps its stockroom in a Durable Object, one per branch. At first it's
small: put a product, get a product. Then someone asks for "everything in the
drinks aisle", so you add an index. Customers can set an item aside, but only
for fifteen minutes, so you add an expiry and something to clear old holds.
Deliveries go into a history that nobody needs after thirty days, so you trim
it. Each of these is a few lines, and none of them is about the stockroom.

This post shows that class, then the Bynk version, where the index, the
expiry and the trimming are annotations on the state and the runtime keeps
them up to date.

## What you'd write today

A Durable Object is a class with storage attached. Each instance has its own
storage, and every call for the same id reaches the same instance, so it's a
good home for state that one thing owns, like a branch's stockroom. New
classes use the SQLite storage backend, which Cloudflare now recommends for
every new namespace, and it offers two APIs: SQL through `ctx.storage.sql`,
and a key-value API (`get`, `put`, `delete`, `list`) on `ctx.storage`.

With the key-value API, the index, the holds and their expiry look something
like this:

```ts
import { DurableObject } from "cloudflare:workers";

type Product = { sku: string; aisle: string; priceCents: number; onHand: number };
type Hold = { sku: string; expires: number };

export class Stockroom extends DurableObject {
  async shelve(p: Product) {
    const old = await this.ctx.storage.get<Product>(`product:${p.sku}`);
    await this.ctx.storage.transaction(async (txn) => {
      if (old && old.aisle !== p.aisle) await txn.delete(`aisle:${old.aisle}:${p.sku}`);
      await txn.put({ [`product:${p.sku}`]: p, [`aisle:${p.aisle}:${p.sku}`]: 1 });
    });
  }

  async hold(code: string, sku: string) {
    const expires = Date.now() + 15 * 60_000;
    await this.ctx.storage.put(`hold:${code}`, { sku, expires });
    const next = await this.ctx.storage.getAlarm();
    if (next === null || next > expires) await this.ctx.storage.setAlarm(expires);
  }

  async held(code: string) {
    const h = await this.ctx.storage.get<Hold>(`hold:${code}`);
    return h && h.expires > Date.now() ? h.sku : null;
  }

  async alarm() {
    const now = Date.now();
    let next: number | null = null;
    for (const [key, h] of await this.ctx.storage.list<Hold>({ prefix: "hold:" })) {
      if (h.expires <= now) await this.ctx.storage.delete(key);
      else next = Math.min(next ?? h.expires, h.expires);
    }
    if (next !== null) await this.ctx.storage.setAlarm(next);
  }
}
```

That's a reasonable class, and a lot of it is right. The key prefixes keep
the kinds of data apart. The transaction keeps a product and its index entry
in step. `held` checks the expiry itself, because the alarm might not have
run yet. And because an object has only one alarm at a time (`setAlarm`
"will override the existing alarm"), `hold` only moves it earlier, and the
alarm reschedules itself for the next hold due.

Still, look at what the class is mostly doing. There's an index you keep
by hand and must remember on every write, an expiry spread across three
methods, and a delivery log that would need its own trimming, which isn't
even written yet. On SQLite storage you could swap the hand-kept index for a
table and `CREATE INDEX`. That's a good choice, but the schema and the
queries are still yours to write, and the expiry is still yours to sweep.

## What Bynk declares instead

In Bynk, the stockroom is an *agent*: a keyed piece of state with handlers
that read and change it. On Cloudflare, each agent compiles to a Durable
Object, and the key picks the instance. The
[`storage-and-queries`](https://github.com/bynk-lang/showcase/tree/main/storage-and-queries)
showcase project declares it like this:

```bynk
agent Stockroom {
	key branch: String

	store products: Map[Sku, Product] @indexed(by: aisle)
	store keepers: Map[Aisle, Keeper] @unique(by: name)
	store holds: Cache[HoldCode, Sku] @ttl(15.minutes)
	store deliveries: Log[Delivery] @retain(30.days)
```

Each `store` field has a *kind* that says how its data lives:

- **`Map`** holds keyed records. `@indexed(by: aisle)` asks the runtime to
  keep a second index by aisle, and `@unique(by: name)` refuses a write that
  would give one person two aisles.
- **`Cache`** is a `Map` whose entries lapse after `@ttl`, the "time to
  live".
- **`Log`** is an append-only history, stamped with the time of each entry.
  `@retain` trims anything older than the window.

The handlers read like code that has none of that to worry about:

```bynk
	on call hold(code: HoldCode, sku: Sku) -> Effect[()] given Clock {
		do holds.put(code, sku)
	}

	on call held(code: HoldCode) -> Effect[Option[Sku]] given Clock {
		holds.get(code)
	}
```

`given Clock` is the only sign that time is involved: a `Cache` stamps an
expiry when you write and checks it when you read, so its handlers declare
the clock they use. A lapsed hold reads as `None`, the same as one that was
never there.

Every write a handler makes is collected and committed together, in one
transaction, when the handler returns. A handler that faults (fails partway
through) commits nothing. Index updates and trimming are part of that same
commit, so the index can't drift from the data.

Reads over a `Map` or a `Log` are *queries*, `Query[T]`, built from the same
methods a `List` has. This one lists an aisle's products, cheapest first:

```bynk
	on call aisle(name: Aisle) -> Effect[List[Product]] {
		products.filter((p) => p.aisle == name).sortBy((p) => p.priceCents).collect()
	}
```

`filter` and `sortBy` build the query, and `collect` runs it. Because the
filter is an equality test on the indexed field, the compiler turns it into
an index lookup. You don't call the index by name, and you don't change the
query to use it.

Aggregates are queries too. `groupBy` takes a key and a function that builds
one row per group:

```bynk
	on call byAisle() -> Effect[List[AisleStock]] {
		products.groupBy((p) => p.aisle, (a, rows) => AisleStock {
			aisle: a,
			products: rows.count(),
			units: rows.sum((r) => r.onHand),
		}).sortBy((s) => s.aisle).collect()
	}
```

## What the compiler emits

There's no hidden service behind this. `bynk build --target workers` writes
an ordinary Durable Object class and a `wrangler.toml` that binds it. This
is the binding, from a build at 0.940.0:

```toml
[[durable_objects.bindings]]
name = "STOCKROOM"
class_name = "Stockroom"

[exports.Stockroom]
type = "durable-object"
storage = "sqlite"
```

The class keeps its state through the same key-value API as the hand-written
one, `this.state.storage`, with each `Map` entry, `Cache` entry, `Log` entry
and index posting under a storage key of its own. The three annotations that
replace the class's housekeeping turn
into a few plain lines. The index is declared once, on the field's initial
value:

```ts
products: new __StoreMap<Product>([{ index: "aisle", of: (__v) => String(__v.aisle) }]),
```

The `aisle` query becomes a lookup through it:

```ts
return __bynkThen(((() => __bynkThen(((() => __state.products.byIndex("aisle", String(name))))(), (__q) => [...__q].sort((__a, __b) => {
```

`hold` stores the expiry beside the value (fifteen minutes is 900,000
milliseconds), and `held` checks it on the way out:

```ts
await __state.holds.put(String(code), { v: sku, exp: __now + 900000 });
```

```ts
return (__e !== undefined && __e.exp > __now) ? Some(__e.v) : None;
```

And `restock`, which appends a delivery, trims the log in the same breath
(thirty days is 2,592,000,000 milliseconds):

```ts
await __state.deliveries.append({ sku: sku, qty: qty }, __now);
await __state.deliveries.prune(__now - 2592000000);
```

None of these writes reaches storage straight away. They're staged, and the
runtime writes them all, index postings included, in one
`storage.transaction` when the handler finishes. When a product changes
aisle, the runtime's `reindex` deletes the old posting and puts the new one
in that same set of writes.

There's one thing the generated code adds that a hand-written class would
need as soon as a method awaited anything other than storage. Each instance runs one handler at a time, through a queue the
runtime keeps. Durable Objects protect you while a storage operation is in
flight, but, as Bynk's decision record
[0781](https://github.com/bynk-lang/bynk/blob/main/design/decisions/0781-serialise-agent-handlers.md)
found, a handler that awaits anything else, such as a call to another
service, lets a second request run against the same instance. In a local
run before the queue existed, a handler that waited on a timer lost four of
six expected increments that way. The queue is what makes "committed when the handler returns" hold
even when a handler waits on something slow.

## What you give up

- **A fixed set of storage kinds.** `Cell`, `Map`, `Set`, `Cache` and `Log`,
  and a handful of annotations. There's no SQL, no table of your own design, and no
  choosing the storage keys. You can't hand-tune the storage calls the
  runtime makes.
- **One handler at a time.** Every handler on an instance waits for the ones
  ahead of it, read-only ones included. A handler that awaits a slow call
  holds its instance for that long. After 30 seconds in the queue, a call
  gives up with `AgentBusy`, which an HTTP handler answers as
  `503 Service Unavailable` with `Retry-After: 1` (record
  [0930](https://github.com/bynk-lang/bynk/blob/main/design/decisions/0930-agent-busy-503.md)).
  `@busyAfter(d)` can shorten that wait, but not lengthen it. And because a
  handler would be waiting for itself, agents can't call each other in a
  loop: if `X` calls `Y` and `Y` calls the same `X` back, that call faults at
  once with `ReentrantAgentCall`.
- **Expired entries go on a commit, not on a timer.** A lapsed `Cache` entry reads as
  absent straight away. It's only deleted when a handler that uses the cache
  commits, at most 64 entries per commit, and a handler that only reads, like
  `held`, has nothing to commit. So a cache that's only read, or not touched
  at all, keeps its expired entries, and a big backlog drains 64 at a time.
  `@retain` prunes when you append, so a log that stops growing stops being
  trimmed.
- **Scans read everything.** A keyed read touches one entry, but a filter on
  a field without an index, an aggregate or a `groupBy` reads the whole
  collection. The Book's advice is to key agents finely, one per branch
  rather than one for the whole shop, and to use D1 for a large or unbounded
  table.
- **Changes to stored shapes are checked.** The compiler records each
  agent's stored shape in a schema lock and refuses a change that would
  break the data already stored, unless you write a migration. That's a
  safety net, but it's also a step you can't skip.

## Try it

```sh
git clone https://github.com/bynk-lang/showcase
cd showcase/storage-and-queries
bynk test .
```

The tests drive the agent directly. One stubs the clock to read a hold a
millisecond before its fifteen minutes are up, then exactly on them, when
it has lapsed. To see the emitted class for yourself, run
`bynk build --target workers` and open `out/workers/stockroom-shop/handlers.ts`.
Then try adding a handler, say one that lists products dearer than some
price, and see which queries the index can serve.

To go further:

- [The agent model](https://bynk-lang.org/book/concepts/agents-and-state/the-agent-model/)
  in the Bynk book
- [Agents](https://bynk-lang.org/reference/agents/) in the reference, for the
  storage kinds, the annotations and one handler at a time
- [Coming from TypeScript](https://bynk-lang.org/book/introduction/coming-from-typescript/),
  for the rest of the translation table

The stockroom still has an index, an expiry and a trimmed history. You just
don't write the code that looks after them.
