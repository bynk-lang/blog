---
title: "Where should the rule live?"
description: "Start a Bynk project with bynk new, model an event as a record, and put its rules in refined types that the compiler and a first test both check."
date: 2026-12-05
authors: matthew
tags: [getting-started, types, validation]
excerpt: "Part 1 of Turn up: an empty folder, a record for an event, and rules that live on the types instead of in a function you have to remember to call."
series: build-it
level: first-steps
repo: turn-up/01-an-event
bynkVersion: 1.0.0
---

An event needs a title and a number of places. "Fifty places" is fine.
"Minus three places" isn't, and nor is "a hundred thousand places" for a
workshop in a room above a pub. The usual fix is a function that checks,
which everyone has to remember to call. This post puts the rule somewhere it
can't be forgotten.

*Updated on 24 December 2026 for Bynk 1.0.0: `bynk new` now makes a first
test and ignores `out/` for you, so the steps are a little shorter. The types
and their rules haven't changed.*

## Where we are

Nowhere yet: this part starts from an empty folder. If you haven't used Bynk
before, [Getting started with Bynk](../getting-started/) shows a finished
project in half an hour, and the Book's
[tutorial](https://bynk-lang.org/book/tutorials/first-program/) teaches the
language one feature at a time. You don't need either to follow along, but
you'll need Bynk 1.0.0 installed.

Over this series we'll build *Turn up*, a sign-up service for small events.
An organiser creates an event with a limited number of places, people sign up
over HTTP, a full event keeps a waiting list, and attendees get an email when
they're in and a reminder the day before. Each part adds one piece:

| Part | What you build |
|---|---|
| 1 | An event, and the rules it keeps (this post) |
| 2 | An HTTP service to create and read events |
| 3 | Sign-ups, refused when the event is full |
| 4 | Only the organiser can create events |
| 5 | Cancelling, and a waiting list |
| 6 | An email when you're in |
| 7 | A reminder the day before |
| 8 | A retried sign-up keeps one place |
| 9 | Deploy it, watch it and roll it back |

The finished code for every part is in
[bynk-lang/turn-up](https://github.com/bynk-lang/turn-up), one folder per
part.

## What you'll build

A project with a `Gathering` type that can't hold an impossible capacity or
title, and a test suite that proves it:

```text
gatherings:
  ✓ a gathering with a good title and capacity
  ✓ a capacity of 0 is refused
  ✓ a capacity of 501 is refused
  ✓ a capacity's bounds are inclusive
  ✓ a title must be at least three characters
  ✓ a literal capacity is checked when it compiles

turnup:
  ✓ the home page greets the visitor

7 passed, 0 failed.
```

## The steps

### 1. Create the project

`bynk new` makes a project. Try it with the name you'd expect:

```sh
bynk new turn-up
```

```text
bynk: error: `turn-up` isn't a valid Bynk name.
      A name must be a single identifier — a letter followed by letters, digits, or underscores (no dashes or dots).
      Pass `--name <ident>` to choose the project's identifier.
```

The folder can be called anything, but the project's name is used in the
code, and a dash isn't allowed in a Bynk name. Keep the folder name and give
the project a name of its own:

```sh
bynk new turn-up --name turnup
cd turn-up
```

Here's what it made:

```text
turn-up/
  .gitattributes
  .gitignore
  bynk.toml
  src/
    turnup.bynk
  tests/
    turnup.test.bynk
```

`bynk.toml` marks the root of the project. Your code lives under `src/`, and
tests under `tests/`. `src/turnup.bynk` holds a small HTTP service that says
hello, and `tests/turnup.test.bynk` checks that it does: leave them both
alone for now, because part 2 explains them and puts them to work.

Run the tests:

```sh
bynk test
```

```text
Running tests...

turnup:
  ✓ the home page greets the visitor

1 passed, 0 failed.
```

One test already, and it passes. We'll add our own beside it.

### 2. Describe an event

Make a new file, `src/gatherings.bynk`, and describe an event the obvious way:

```bynk nocheck
commons gatherings

type Gathering = {
	title: String,
	capacity: Int,
	startsAt: Instant,
}
```

Three things are new here:

- **`commons`** starts a module of shared, pure declarations: types and
  functions, with no state and no side effects. Later, an HTTP service will
  create events and a notifications service will email people about them, so
  both need to agree on what an event is. A commons is where that shared
  vocabulary goes ([how a program is shaped](https://bynk-lang.org/book/concepts/program-structure/how-a-program-is-shaped/)).
- **`type … = …`** gives a type a name, and `{ … }` makes it a **record**: a
  type made of named fields ([model your data](https://bynk-lang.org/book/tutorials/modelling-data/)).
- **`Instant`** is a point in time.

Why `Gathering` and not `Event`? In this series an *event* is the thing
people sign up for, but in part 6 we'll meet Bynk's own events, messages
between contexts (the deployable parts of a program, which part 2
introduces), and one word mustn't mean two things in the code.

Run `bynk check`. It says nothing, which means it's happy. Job done?

Not quite. Look at what this record still allows: a capacity of 0, of -5 or
of 2,000,000, and a title that's empty. As far as `Int` and `String` are
concerned, those are all fine values. You could write a `validate` function,
but then every place that makes a `Gathering` has to remember to call it, and
the one that forgets lets the bad value in.

### 3. Put the rule on the capacity

Instead, put the rule on the type. Add this above the record:

```bynk
type Capacity = Int where InRange(1, 500)
```

`where` makes `Capacity` a **refined type**: a base type, `Int`, plus a rule
that every value has to keep. `InRange(1, 500)` is a predicate, a rule that's
true or false for each value, and both ends are included. If you've used
TypeScript, it's close to a branded type and the function that makes one,
except that the language writes the function and knows the rule. Now use it
in the record:

```bynk nocheck
type Gathering = {
	title: String,
	capacity: Capacity,
	startsAt: Instant,
}
```

There's no way to make a `Gathering` with a capacity of 0 now, because
there's no `Capacity` of 0 to give it. Run `bynk check` again.

### 4. Put a rule on the title

The title works the same way: a `String` from three to eighty characters
long. Add it beside `Capacity`, and use it in the record:

```bynk
type Title = String where MinLength(3) && MaxLength(80)

type Gathering = {
	title: Title,
	capacity: Capacity,
	startsAt: Instant,
}
```

`&&` combines two rules: a title must keep both. The
[refined types reference](https://bynk-lang.org/reference/refined-types/)
lists the predicates you can use.

### 5. Say why

The types say *what* the rules are, but not *why*. Why 500? Someone reading
this later will want to know. Bynk's documentation comments start with three
dashes, `---`. A longer one sits between two `---` lines, and a single
sentence can follow the dashes on one line. Either way it attaches to the
declaration below it, and your editor shows it when you hover over the name.
Add one to each type:

```bynk
---
How many places a gathering has.

At least one, or nobody could come; at most 500, the most Turn up is built
for. The rule is part of the type, so a `Capacity` that exists is already
in range.
---
type Capacity = Int where InRange(1, 500)

--- A gathering's title: something to read, short enough for a list.
type Title = String where MinLength(3) && MaxLength(80)

---
Something people sign up for: a talk, a workshop, a club night.

In prose this is an *event*. The code calls it a `Gathering`, because Bynk
has events of its own: messages between contexts, which Turn up meets in
part 6.
---
type Gathering = {
	title: Title,
	capacity: Capacity,
	startsAt: Instant,
}
```

A `//` comment is still there for notes to whoever edits the code. `---` is
documentation, for whoever uses it.

### 6. Make a gathering from unchecked values

An event's details will arrive from outside, as plain text and numbers, and
they may break the rules. Add a function that makes a `Gathering` from them:

```bynk
---
A gathering from unchecked values, such as a form or a request.

Each refined field goes through its `.of`, which returns a `Result`; `?`
hands back the first rule that fails.
---
fn gathering(title: String, capacity: Int, startsAt: Instant)
	-> Result[Gathering, ValidationError]
{
	let t = Title.of(title)?
	let c = Capacity.of(capacity)?
	Ok(Gathering { title: t, capacity: c, startsAt: startsAt })
}
```

`fn` declares a function, and the type after `->` is what it returns; its
last expression is the value it returns. Every refined type has an `.of`,
which checks a value against the rule. That can fail, so it returns a
**`Result`**: either `Ok` with a `Capacity` inside, or `Err` with a
`ValidationError` saying which rule was broken. `let` names a value, and `?`
after a `Result` unwraps an `Ok`, or returns the `Err` from the function
straight away, as it does in Rust. So `gathering` either builds the record, or reports the first
field that's wrong ([handle failure with Result](https://bynk-lang.org/book/tutorials/failure-and-result/)).

### 7. Break the rule yourself

`.of` is for values from outside. What about a number you write in the code?
Add a function to the end of `src/gatherings.bynk` for a small room, with a
deliberate mistake: no places at all. (Its doc comment already describes the
fixed version.)

```bynk nocheck
---
The capacity a room in the starter venue holds.

`12` is a literal in a `Capacity` position, so the compiler checks it against
`InRange(1, 500)` when it compiles: no `.of`, no `Result`. Writing `0` or
`501` here would be a compile error, not a test failure.
---
fn smallRoom() -> Capacity {
	0
}
```

Run `bynk check`:

```text
[bynk.refine.literal_violates] Error: literal 0 does not satisfy `InRange` required by type `Capacity`
    ╭─[ src/gatherings.bynk:52:2 ]
    │
 52 │     0
    │     ┬
    │     ╰── literal 0 does not satisfy `InRange` required by type `Capacity`
────╯
```

A literal, a value typed into the code, is checked against the rule when the
code compiles, so there's no `.of` and no `Result` to handle: a bad one never
gets as far as running. With the Bynk extension, your editor underlines it
before you've even saved. Twelve is fine:

```bynk
fn smallRoom() -> Capacity {
	12
}
```

Run `bynk check` again, and it's quiet.

### 8. Write the tests

Make a file `tests/gatherings.bynk`:

```bynk
suite gatherings {
	--- Seven in the evening, 1 January 2027 (UTC).
	fn opening() -> Instant {
		Instant.fromEpochMillis(1798830000000)
	}

	case "a gathering with a good title and capacity" {
		expect gathering("Bynk for beginners", 50, opening()) is Ok(_)
	}

	case "a capacity of 0 is refused" {
		expect gathering("Bynk for beginners", 0, opening()) is Err(_)
	}

	case "a capacity of 501 is refused" {
		expect gathering("Bynk for beginners", 501, opening()) is Err(_)
	}

	case "a capacity's bounds are inclusive" {
		expect Capacity.of(1) is Ok(_)
		expect Capacity.of(500) is Ok(_)
	}

	case "a title must be at least three characters" {
		expect gathering("Hi", 50, opening()) is Err(_)
	}

	case "a literal capacity is checked when it compiles" {
		expect smallRoom() == 12
	}
}
```

A **`suite`** groups tests, and each **`case`** is one test with a name. A
suite names the commons or context it tests, so `suite gatherings` tests
`commons gatherings`, and can use `gathering` and `Capacity` directly. Give it
a name that isn't a commons or context, and `bynk test` refuses it. `expect …
is Ok(_)` passes when the value has that shape, whatever is inside it. Every
case needs a start time, and a suite can't hold a `let` of its own, so
`opening()` is a small helper function that makes one. The last case calls
`smallRoom()`, which only compiles because 12 is in range.

## Check it works

Run both commands:

```sh
bynk check
bynk test
```

`bynk check` says nothing, and `bynk test` runs your six tests and the
project's first one:

```text
Running tests...

gatherings:
  ✓ a gathering with a good title and capacity
  ✓ a capacity of 0 is refused
  ✓ a capacity of 501 is refused
  ✓ a capacity's bounds are inclusive
  ✓ a title must be at least three characters
  ✓ a literal capacity is checked when it compiles

turnup:
  ✓ the home page greets the visitor

7 passed, 0 failed.
```

There's no service to call with `curl` yet: that's the next part. Your
project should now match
[01-an-event](https://github.com/bynk-lang/turn-up/tree/main/01-an-event).

## What you've learned

- A **record** gathers named fields into one type, and a **commons** holds
  the types and functions the rest of the program shares
  ([model your data](https://bynk-lang.org/book/tutorials/modelling-data/)).
- A **refined type** is a base type plus a rule, written after `where`, so
  the rule travels with every value
  ([make illegal states unrepresentable](https://bynk-lang.org/book/tutorials/refined-types/)).
- A value from outside goes through **`.of`**, which returns a `Result`; a
  **literal** in the code is checked when it compiles
  ([check once, trust everywhere](../validation/)).
- Tests are **`suite`** and **`case`** blocks, run by `bynk test`
  ([write tests](https://bynk-lang.org/book/tutorials/testing/)).

For everything refined types can do, and where they stop, see
[One rule, everywhere it reaches](../refined-types/).

## Next time

Part 2 opens the doors with an HTTP service, and these rules start turning
bad requests away. This part's finished code is in
[01-an-event](https://github.com/bynk-lang/turn-up/tree/main/01-an-event).
