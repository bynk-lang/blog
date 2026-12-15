---
title: "The escape hatch we removed"
description: "Why Bynk's refined types have no unchecked .unsafe constructor: a design review, a hole found in the emitted TypeScript, and decision record 0182."
date: 2026-12-21
authors: matthew
tags: [types, validation]
excerpt: "A review asked Bynk to confine the unchecked door into its refined types. Looking closer, the door was already shut in Bynk, and open somewhere else."
series: behind-the-decision
level: designing
showcase: refined-types
bynkVersion: 0.940.0
---

Almost every type system that checks your values also gives you a way round
the check. TypeScript has `as`. Rust has `unsafe`. TypeScript's `!` and
Kotlin's `!!` say "trust me, this isn't null". These hatches exist for good
reasons: sometimes you know something the compiler can't.

So the interesting question about an escape hatch is rarely whether a
language has one. It's who can reach it. This post is about a design review
that asked that question of Bynk's refined types, and about the answer, which
turned out to be somewhere nobody had been looking.

## The question

A *refined type* is a type with a rule attached. The
[`refined-types`](https://github.com/bynk-lang/showcase/tree/main/refined-types)
showcase project has two:

```bynk
type Sku = String where Matches("[A-Z]{3}-[0-9]{4}")
type Quantity = Int where InRange(1, 99)
```

The promise of a refined type is the one
[*Check once, trust everywhere*](../validation/) made: a value is checked
where it's created, and every function after that can rely on it. This one
does no checking at all, because it doesn't need to:

```bynk
fn linePrice(line: Line) -> Int {
	line.qty * UnitPence
}
```

That promise is only as strong as the ways in. If any code anywhere can make
a `Quantity` of 240 without the check, then `linePrice` can't trust its
argument, and nor can anything else that takes a `Quantity`. One unchecked
door undoes the type.

In July 2026, a design review of Bynk looked at exactly this. It found that
refined types had a `.unsafe` constructor, an unchecked way to make a value,
and called it "the largest credibility hole in the refinement guarantee",
because it was globally unrestricted. Its recommendation: confine `.unsafe`
to the unit that defines the type, as Bynk already did for *opaque* types
(types whose underlying value is hidden from the rest of the program; see
[*A brand the compiler keeps*](../opaque-types/)).

## The options

**Keep it, as the documented escape hatch.** At the time, the language
specification, the reference pages and two guides all described refined
`.unsafe` as "the deliberate escape hatch". There's a real case for that. A
value you've just read back from your own database, which you wrote after
checking it, doesn't need checking again, and an unchecked constructor lets
you skip the cost.

**Confine it, as the review proposed.** Only the code that defines the type
may skip its check. That's how many languages handle the same tension. Rust's
book shows it in *Creating Custom Types for Validation*: a `Guess` type keeps
its `value` field private, so that "code outside the `guessing_game` module
*must* use the `Guess::new` function to create an instance", and `new` checks
the range. Haskell calls the pattern a *smart constructor*: a module exports
the type and a checking function, but hides the real constructors, "otherwise
a reckless user could bypass the smart constructor", as the Haskell wiki puts
it. In both, the module that owns the type keeps a way round the check, and
nobody else does.

The review also offered a fallback: keep the door, but have the build list
every place `.unsafe` is used, so a reviewer can audit them. The record
rejects it as orthogonal, worth having for auditing opaque `.unsafe` but with
"no refined `.unsafe` sites to summarise".

**Remove it.** No unchecked door at all: every refined value comes through a
check.

## What was decided

Before choosing, the investigation behind
[decision record 0182](https://github.com/bynk-lang/bynk/blob/main/design/decisions/0182-refined-no-user-unsafe.md)
looked at where `.unsafe` actually was. It found three layers that disagreed.

**In Bynk source, the door was already shut.** The compiler only recognised
`.unsafe` on opaque types. Writing `Quantity.unsafe(0)` anywhere, even inside
the type's own unit, was refused, and had been since v0.62. Today it reads:

```bynk nocheck
fn firstQuantity() -> Quantity {
	Quantity.unsafe(0)
}
```

```text
[bynk.resolve.unknown_static_member] Error: type `Quantity` has no static method or variant named `unsafe`
```

**In the emitted TypeScript, it was open.** Bynk compiles to TypeScript, and
every refined type's generated module exported an `unsafe(value)` whose whole
body was `return value as T`. The compiler used it itself, for literals. But
any hand-written TypeScript (a host program, or an adapter binding a platform
API) could import the module and call it, minting a `Quantity` of 240. Only a
convention, from an earlier record (0014), said bindings shouldn't.

**And the documentation described a door that didn't exist.** The spec and
the guides talked about refined `.unsafe` as if Bynk code could use it.

So the review's premise, that any code anywhere could write `Quantity.unsafe(0)`,
was false for Bynk source and true for the TypeScript around it. The record
puts it plainly: "The real, reachable hole was the exported `.unsafe` on
refined types in emitted code."

That changed the choice. Confining `.unsafe` would first have meant *adding*
a constructor Bynk code didn't have, then gating it: in the record's words,
"net-widening the trusted surface to close a hole better closed by removal".
Fixing only the documentation would have left the real hole open. So 0182,
shipped in v0.156 in July 2026, removed the hatch:

> A refined or alias type has no `.unsafe`. Its only construction paths are
> `.of` (run-time check, `Result`) and compile-time literal admission.

An alias type, a new name over another type such as `type Id = Int`, follows
the same rule.

That leaves two doors, and the showcase uses both. A literal written where a
`Quantity` is expected is checked by the compiler and admitted as it is:

```bynk
fn firstQuantity() -> Quantity {
	1
}
```

(Write `0` there and the project doesn't build.) Anything computed at run
time goes through `.of`, which returns a `Result` the caller has to handle.
Arithmetic on a `Quantity` gives a plain `Int`, so adding one means checking
again:

```bynk
fn addOne(line: Line) -> Result[Line, ValidationError] {
	let qty = Quantity.of(line.qty + 1)?
	Ok(Line { sku: line.sku, qty: qty })
}
```

(`?` passes an `Err` straight back to the caller.)

The emitted TypeScript changed to match. In a build of the showcase at Bynk
0.940.0, `Quantity`'s constructor object has `of` and its check, and no
`unsafe`. The admitted literal in `firstQuantity` becomes an inline cast
where it's used:

```ts
return (1 as Quantity);
```

That's the same `as` the old `unsafe` contained, but written by the compiler
at a site it has already checked, not offered as a function anyone can call.

Why do opaque types keep their `.unsafe`? The record gives the reason: an
opaque type hides its representation, so its own unit needs a constructor
that works on that representation, one nobody else can reach. A refined
type's representation *is* its base type, always constructible through the
checking `.of`, "so an unchecked hatch would only subtract a check".

## What it costs

- **No skipping a check you know is redundant.** That value read back from
  your own database goes through `.of` again, and you handle a `Result` whose
  `Err` you expect never to see. For a pattern or a range, the check is cheap;
  the `Result` handling is the real cost.
- **Host TypeScript pays the same.** The record is frank that this was a
  breaking change for hand-written TypeScript that called `unsafe` on
  generated code, "exactly the bypass ADR 0014 forbade by convention". A
  binding that produces refined values calls `.of` and treats an `Err` as a
  bug, as 0014 always asked; now it has no other choice.
- **It closes the door, not the wall.** The record says no code, "Bynk **or**
  host TypeScript", can now mint a refined value without its rule being
  checked. That holds for every constructor Bynk generates. But the emitted
  type is still a TypeScript brand, `number & { readonly __brand: "Quantity" }`,
  and hand-written TypeScript can still write `240 as Quantity`, as it can
  with any brand. What 0182 removed is the *offered* way round: there's no
  longer a function in the generated API that skips the check, so a bypass
  has to be written out in full, where a reviewer can see it.
- **No room left to revisit.** The record leaves the opaque hatch as the one
  unchecked constructor, and gives no route back for the refined one.

## Read the record

- [0182: a refined type has no `.unsafe`](https://github.com/bynk-lang/bynk/blob/main/design/decisions/0182-refined-no-user-unsafe.md),
  the record this post follows
- [0001](https://github.com/bynk-lang/bynk/blob/main/design/decisions/0001-literal-admission-set.md),
  on the closed set of literals the compiler admits against a refined type,
  and [0014](https://github.com/bynk-lang/bynk/blob/main/design/decisions/0014-refined-ids-privileged-constructor.md),
  on boundary ids constructed through `.of`, its two neighbours
- [Refined types](https://bynk-lang.org/reference/refined-types/) in the
  reference, and
  [Refined literal admission](https://bynk-lang.org/book/concepts/type-system/refined-literal-admission/)
  in the Book
- The [`refined-types`](https://github.com/bynk-lang/showcase/tree/main/refined-types)
  showcase, with `bynk test .`

The review asked who could reach the escape hatch. The answer was nobody in
Bynk, and anybody next to it, so the hatch came out rather than getting a
lock.
