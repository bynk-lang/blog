---
title: "A brand the compiler keeps"
description: "Branded types in TypeScript stop a room id going where a user id belongs, until an as cast mints one. What Bynk's opaque types declare instead, and emit."
date: 2026-12-13
authors: matthew
tags: [types, getting-started]
excerpt: "A branded string keeps two ids apart, until any cast makes one. Bynk's opaque types give the brand an owner."
series: from-typescript
level: first-steps
showcase: websocket
bynkVersion: 0.909.1
---

A chat service has a function that adds someone to a room. It takes two ids,
a user's and a room's, and both are strings:

```ts
function join(userId: string, roomId: string) { /* ... */ }

join(room.id, user.id); // compiles, and puts the room into the user
```

Someone swaps the arguments, and TypeScript is happy, because a string is a
string. The bug shows up later as a room nobody can find.

If you've met this before, you've probably reached for a branded type. This
post is about what that trick gets right, where it stops, and what Bynk
declares in its place.

## What you'd write today

TypeScript's type system is *structural*: two types with the same shape are
the same type, whatever they're called. That's usually what you want, but it
means `type UserId = string` is only a new name for `string`, and a `RoomId`
of the same kind would be interchangeable with it.

The usual fix gives each id a shape of its own. The TypeScript Playground's
[nominal typing example](https://www.typescriptlang.org/play/typescript/language-extensions/nominal-typing.ts.html)
shows the pattern: combine the string with `&` ("both at once") and an
object type carrying a `__brand` property, which it calls a convention.

```ts
type UserId = string & { readonly __brand: "UserId" };
type RoomId = string & { readonly __brand: "RoomId" };

function roomId(raw: string): RoomId {
  // check the format here, if there is one
  return raw as RoomId;
}

function join(userId: UserId, roomId: RoomId) { /* ... */ }
```

Now `join(room.id, user.id)` is a compile error, and a plain string can't be
passed either. This is a good pattern, and it earns its popularity:

- **It costs nothing at run time.** The brand exists only in the type
  checker. A `RoomId` is a plain string in the running program.
- **The errors are good.** TypeScript says exactly which brand it expected.
- **It's ordinary TypeScript.** No library is needed, though several, such
  as Effect's `Brand` module, package it up.

Where it stops is the `as` inside `roomId`. The brand is just a claim, and
`as` makes it anywhere: a test helper that writes `"lobby" as RoomId`, a
second module that defines its own `roomId` function without the check, or a
`as unknown as UserId` that turns a room into a user. Nothing ties the brand
to the one function that was meant to make it. The language has no
first-class brand feature to tie it to, and nominal typing has been an open
discussion for a long time
([TypeScript issue #202](https://github.com/Microsoft/TypeScript/issues/202)).

## What Bynk declares instead

Bynk's Book has a [table of translations for TypeScript developers](https://bynk-lang.org/book/introduction/coming-from-typescript/),
and this is one of its rows: the brand becomes an **opaque type**. The
[`websocket`](https://github.com/bynk-lang/showcase/tree/main/websocket)
showcase project, a chat room, declares both ids in `src/chat/room.bynk`:

```bynk
type RoomId = opaque String
type UserId = opaque String
```

Each is a string underneath, but each is its own type: a `RoomId` is not a
`String`, and not a `UserId`. The difference from a brand is who may make
one. An opaque value can be constructed only in the unit that defines it, here
the `chat.room` context (a named part of the program that owns its types,
roughly a module):

- **`RoomId.of(s)`** checks the value and returns a `Result`: `Ok` with a
  `RoomId`, or `Err` with what was wrong. (`RoomId` has no rule to check yet,
  so this one always succeeds; an opaque type can carry a rule, as in
  `opaque String where MaxLength(64)`.)
- **`RoomId.unsafe(s)`** makes one without a check. It's the escape hatch, and
  it's confined to the defining unit and its tests.

A bare string literal never becomes a `RoomId` either. Bynk lets a literal
stand in for a *refined* type, a type with a rule attached, when the
compiler can check the rule there and then (see
[*Check once, trust everywhere*](../validation/)). Opaque types are excluded:
`"lobby"` is a `String`, and a `RoomId` has to be made.

The rest of the file uses the ids as you'd hope. A participant is a signed-in
user whose identity is a `UserId`:

```bynk
actor Participant { auth = Bearer(secret = "AUTH_SECRET"), identity = UserId }
```

and each room is an agent, Bynk's unit of state (a Durable Object on
Cloudflare), keyed by a `RoomId`:

```bynk
agent Room {
	key id: RoomId
```

When someone connects, the gateway hands their connection to their room:

```bynk
on open(roomId: RoomId) -> Effect[()] by user: Participant {
	let _ <- connection.send(ServerFrame { text: "welcome" })
	let _ <- Room(roomId).join(user.identity, connection)
}
```

(`Effect[()]` marks a handler that does work and returns nothing,
`by user: Participant` says only a signed-in participant may connect and
names them `user`, and `let _ <-` waits for each step and ignores its
result.)

Pass the user's id where the room's belongs, and the program doesn't
compile:

```bynk nocheck
let _ <- Room(user.identity).join(user.identity, connection)
```

```text
[bynk.agent.key_mismatch] Error: agent `Room` key is `RoomId`, but a value of type `UserId` was given
```

And the escape hatch stays where it was declared. The showcase's tests use it
to make ids for a case, which is allowed because the suite tests `chat.room`
itself:

```bynk
let room = RoomId.unsafe("lobby")
let _ <- ChatGateway.open(alice, room) by Participant(UserId.unsafe("alice"))
```

A second context that tried the same would be refused. In a scratch copy of
the project, a `chat.lobby` context that consumes `RoomId` and calls
`RoomId.unsafe("lobby")` fails with
`bynk.types.opaque_unsafe_outside`, and with
`bynk.context.external_construction`: `RoomId` is owned by `chat.room`, so
values of it are made there.

### Where do the ids come from?

If only `chat.room` can make a `RoomId`, how does one arrive from the
outside? The `roomId` in `on open` is a route parameter of the connection
request, and the edge decodes every route parameter through its type's
`.of`, answering `400` if it fails. So the boundary makes it, through the one
checked door.

That's worth being honest about: here `.of` checks nothing beyond "it's a
string", so any string a client puts in the URL becomes a `RoomId`. The
opaque type keeps room ids and user ids apart inside the program; it doesn't
make a room id trustworthy. If the format matters, put the rule on the type
(`opaque String where ...`) and the edge enforces it. The `UserId` is
different again: it comes from the participant's verified bearer token, so the
handler never decodes one from a client at all.

## What the compiler emits

There's no magic in the output. This is the TypeScript `bynk build` writes
for `RoomId` (from `out/chat/room.ts`, at Bynk 0.909.1):

```ts
export type RoomId = string & { readonly __brand: "chat.room.RoomId" };

export const RoomId = {
  __bynkCheck(value: string): Result<RoomId, ValidationError> {
    return Ok(value as RoomId);
  },
  of(value: string): Result<RoomId, ValidationError> {
    return RoomId.__bynkCheck(value);
  },
  unsafe(value: string): RoomId {
    return value as RoomId;
  },
};
```

It's the branded type you'd have written by hand, with the brand qualified by
its context, and a constructor object beside it. The `as` is still there. The
difference is that only the compiler writes it, and Bynk code can only reach
it from the unit that owns the type.

That also means the confinement holds in Bynk source, not in the emitted
TypeScript. To hand-written TypeScript that imports the generated module, a
`RoomId` is an ordinary brand: it can call the exported `unsafe`, or write
`"lobby" as RoomId`, exactly as in the first section. Bynk keeps the brand
for Bynk code; it can't take `as` away from TypeScript.

Bynk's decision record
[0182](https://github.com/bynk-lang/bynk/blob/main/design/decisions/0182-refined-no-user-unsafe.md)
narrowed the generated surface for refined types. Bynk source had refused
`.unsafe` on a refined type since v0.62; 0182 stopped the emitted TypeScript
exporting one too, so no Bynk code and no generated constructor makes a
refined value without checking its rule. Opaque types keep `unsafe`, and the
record gives the reason: an opaque type hides its representation from other
contexts, so its owner needs a constructor that works on that
representation directly, while a refined type's base is always
constructible through its checking `.of`.

## What you give up

- **Ceremony at the edges.** A value has to be wrapped where it enters and
  unwrapped where it leaves the owning unit, and another context can't
  construct one at all: it receives them from the owner's services.
- **No literal shortcut, even in tests.** `Room("lobby")` doesn't compile;
  you write `RoomId.unsafe("lobby")`, inside the defining unit's tests, or
  get a value from somewhere that made one.
- **No ordering for free.** An opaque type isn't `Ord` (comparable with `<`,
  so sortable) outside its defining unit unless it says `derives Ord`, so
  another context can't sort by it without the owner's say-so.
- **A string by any other name.** As with a brand, an opaque type with no
  rule only separates values; it checks nothing about them.
- **The brand only holds in Bynk.** TypeScript that imports the generated
  code sees an ordinary brand, so it can call `unsafe`, or write `as RoomId`,
  as before.

## Try it

```sh
git clone https://github.com/bynk-lang/showcase
cd showcase/websocket
bynk test .
```

Then open `src/chat/room.bynk`, change `Room(roomId)` in `on open` to
`Room(user.identity)`, and run `bynk check .` to see the error above. In VS
Code with the Bynk extension, **Bynk: Show Compiled Output** shows the
generated TypeScript beside the source.

To go further:

- [Opaque types](https://bynk-lang.org/reference/types/#opaque-types) in the
  types reference
- [Coming from TypeScript](https://bynk-lang.org/book/introduction/coming-from-typescript/)
  in the Bynk book, for the rest of the translation table
- [*Check once, trust everywhere*](../validation/), for refined types and
  `.of`

The swapped call at the top compiled because the brand was a promise anyone
could make. In Bynk, the brand belongs to the code that declares it.
