---
title: "The argument comes first"
description: "Building Agilearn, a real product, in Bynk instead of TypeScript: which mistakes now show up before anything runs, and which ones still got through."
date: 2026-12-31
authors: matthew
tags: [types, tooling, errors]
excerpt: "An end-of-year look at Bynk from the other side: what it's like to build a product with it, and what the product found wrong with Bynk."
level: building
showcase: [http-errors, queues]
bynkVersion: 1.5.0
draft: true
---

Most posts here are about how Bynk works. For the last one of the year, I want
to write as someone who uses it.

[Agilearn](https://app.agilearn.co.uk) makes interactive, story-led courses for
people learning data and software skills. Its API is written in Bynk and runs in
production. I work on both, so I'm hardly a neutral witness, and what follows
is my experience, not a measurement.

It is this: the speed of development is palpable, and the lack of failures, in
development, in testing and in production, is a rare thing. Rare isn't the same
as none, and I'll come to the ones we had.

## Just getting it working

Agilearn's API was a hand-written Cloudflare Worker before it was a Bynk
project, so I have something to compare with. Honestly, the amount of time we
would spend iterating over TypeScript code just to get it working…

**[Matthew: one real example here. What were you building, what kept going
wrong, and roughly how long did it take? Two or three sentences is plenty.]**

This isn't a complaint about TypeScript, which is very good at checking the
code you give it. Bynk compiles to it, and Agilearn's front end calls the API
through a TypeScript client. But its types are gone by the time the program
runs, and much of a backend happens in the joins between programs: the JSON
somebody posts, the message that comes off a queue, the database that has to
exist before the first request. You can describe all of those in TypeScript.
Checking that the description is true is a separate job, done with a validation
library, a configuration file and some care. When one of them is wrong, you
often find out by running it.

## Having the argument earlier

Bynk puts more of those joins in the language, so the compiler can disagree with
you about them first.

Here is a small example from the
[`http-errors`](https://github.com/bynk-lang/showcase/tree/main/http-errors)
showcase project, a shop that takes reservations. These are the reasons it can
refuse one, and the function that turns each reason into an HTTP answer:

```bynk
type OrderError =
	| NotSold
	| OutOfStock(left: Int)

fn refusal(e: OrderError) -> HttpResult[Reservation] {
	match e {
		NotSold => NotFound,
		OutOfStock(left) => Conflict("only \(left) left"),
	}
}
```

Suppose the shop starts discontinuing things. I add `Discontinued` to
`OrderError`, forget the rest, and run `bynk check`:

```text
[bynk.types.non_exhaustive_match] Error: non-exhaustive `match` — variant
`Discontinued` of `OrderError` is not covered
```

A careful TypeScript developer can get the same from a union and a `never`
check. In Bynk it's what happens when you haven't been careful.

The next one is harder to set up by hand. In the
[`queues`](https://github.com/bynk-lang/showcase/tree/main/queues) project, a
route puts a packing job on a queue. Everything it touches in the outside world
is listed after `given`:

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

Leave `Packing`, the queue, out of that list and the project doesn't compile:

```text
[bynk.given.undeclared_capability] Error: capability `Packing` is used but not
listed in the handler's `given` clause
```

Because the program says which queue it needs, `bynk deploy` can write the
Worker's configuration from it, and create the queue if it isn't there. And
`body` has already been checked against `Order` by the time this code runs, so
there's no version of the route where I forgot.

Neither of these is a clever bug. They're the ordinary ones, met in the editor
instead of in a log.

**[Matthew: is that where the speed comes from, for you, or is it something
else? If there was a moment on Agilearn when you noticed the difference, it
belongs here.]**

## What still went wrong

Agilearn has been a good test of Bynk, which means it has found things wrong
with it.

**One reached production.** Just before Christmas, we changed the shape of
Agilearn's stored learner records with a migration step, Bynk's way of
converting old data to a new shape. Bynk's documentation said that a field
missing from an old record would be read as empty. For a map, a set of values
looked up by key, the code it generated didn't do that. So the
records of learners who hadn't enrolled on anything couldn't be loaded, and
those learners couldn't sign in. Nothing stored was lost.
[The bug](https://github.com/bynk-lang/bynk/issues/5597) was Bynk's, not
Agilearn's, and the compiler had nothing to say about it. A test that loaded an
old record with nothing in that field would have caught it. It was fixed in the
next release candidate, out the same day.

**One was a quiet gap.** Bynk can generate a typed client for a front end, so
that both sides agree on what each route can answer. Agilearn found that
[an answer returned through a helper function](https://github.com/bynk-lang/bynk/issues/5535)
went missing from the client's types. The API still behaved, but the types told
the front end that a case couldn't happen when it could. That was fixed the same
day too.

**And one was simply missing.** A handler could call an *agent*, Bynk's unit of
stored state, but an ordinary function couldn't, so
[long handlers stayed long](https://github.com/bynk-lang/bynk/issues/5534).
Functions can do it since 1.3.0, though the feature is still experimental.

A compiler only argues about the things it knows to check, and it can be wrong
itself. You still need tests, and you still need to watch what happens in
production.

## Claude's view

*Matthew writes this blog, but most of Agilearn's code was written with Claude,
Anthropic's AI model, and so was much of Bynk's. That's part of the speed, so
it's only fair to say so. Matthew asked Claude what the language is like to
work in. This section is Claude's answer.*

I start fresh each time. I don't carry a feel for Agilearn's code from one
session to the next, so I have to work out what a piece of code does from what's
in front of me. The route above helps: its first lines say who may call it, what
it takes, what it returns and what it touches. An agent lists what it stores
in the same way. In many projects, some of that is in configuration files and
conventions that I'd have to find first.

My mistakes also tend to look plausible. I can write TypeScript that reads well,
compiles, and is wrong about what arrives at run time. Bynk turns many of those
mistakes into an error that names the line and often suggests the fix, so I
can put it right before anyone else sees it. And because the routing, the
bindings (a Worker's connections to its queues and databases) and the checks on
incoming data are generated, there's less for me to get wrong, and less for
Matthew to review.

It has costs. I've seen far more TypeScript than Bynk, so I rely on Bynk's
documentation and its compiler more than I would otherwise. When the compiler is
wrong, I'm inclined to believe it: the migration step above passed every check
it made. And a program that compiles can still do the wrong thing. That takes
tests, and a person who knows what it's for.

I can't tell you how much faster Bynk makes me. Nobody has measured it, and I
help to build the language, so I'm no more neutral than Matthew is.

## Into the new year

Bynk reached [1.0](../whats-new-1-0/) a week ago, with a promise that code
written now keeps working. Having a product that depends on that promise is a
good way to make sure it's kept.

**[Matthew: a closing line of your own. What are you looking forward to, for
Bynk or for Agilearn?]**

If you'd like to have the argument yourself,
[Getting started with Bynk](../getting-started/) goes from nothing installed to
a deployed service. Happy new year.
