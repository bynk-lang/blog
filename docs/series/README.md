# Series and schedule

The blog publishes in a few series, each with its own shape, plus the odd
post that stands on its own. This folder holds a plan for each series.
[writing-a-post.md](../writing-a-post.md) covers what every post shares: the
frontmatter, the code rules and the style.

| Series | `series` id | What a post does | Plan |
|---|---|---|---|
| Build it with Bynk | `build-it` | Builds one small service step by step, from `bynk new` to a deployment | [build-it.md](build-it.md) |
| The problem with… | `the-problem-with` | Takes one problem, how it's usually handled, Bynk's answer and its costs | [the-problem-with.md](the-problem-with.md) |
| A closer look | `a-closer-look` | Explores one feature of the language or its tools in depth | [a-closer-look.md](a-closer-look.md) |
| Inside the showcase | `inside-the-showcase` | Reads one showcase project from top to bottom | [inside-the-showcase.md](inside-the-showcase.md) |
| What's new in Bynk | `whats-new` | Looks back over recent releases | [whats-new.md](whats-new.md) |
| Coming from TypeScript | `from-typescript` | Shows what Bynk declares in place of something a TypeScript developer writes by hand | [from-typescript.md](from-typescript.md) |
| Behind the decision | `behind-the-decision` | Tells the story of one design decision record | [behind-the-decision.md](behind-the-decision.md) |

A post with no `series` stands alone. "Getting started with Bynk" was
written as one, and is now the prologue to *Build it with Bynk*.

The titles in each plan are working titles that name the topic. A post's
published title is its own point, chosen when it's written: see
[Title and file name](../writing-a-post.md#title-and-file-name).

## Schedule

A post goes out every **three, five or seven days**. Varying the gap keeps
the rhythm from feeling mechanical, and the longer gaps leave room for a post
that needs more research. Mix the series: try not to publish two posts from
the same series in a row while another series has one ready.

`date` in a post's frontmatter is its publication date, and a finished post
can be merged ahead of it. Until its date, a post is treated as a draft: a
production build leaves it out, and `npm run dev` shows it with a draft badge.
The site is rebuilt every morning (05:17 UTC), so the post appears on its
date without another commit. Keep `draft: true` for a post that isn't
finished, whatever its date.

The first four posts were backdated when the blog launched, so it opened with
some content.

| Date | Post | Series | Gap |
|---|---|---|---|
| 31 Oct 2026 | Getting started with Bynk | Build it with Bynk (prologue) | |
| 5 Nov 2026 | Who gets the penny? | The problem with… | 5 days |
| 12 Nov 2026 | Missing isn't the same as wrong | The problem with… | 7 days |
| 15 Nov 2026 | Check once, trust everywhere | The problem with… | 3 days |
| 18 Nov 2026 | One rule, everywhere it reaches | A closer look | 3 days |
| 21 Nov 2026 | Who really sent this? | The problem with… | 3 days |
| 24 Nov 2026 | The checkout that doesn't know who's listening | Inside the showcase | 3 days |
| 27 Nov 2026 | A diagram that can't go out of date | A closer look | 3 days |
| 2 Dec 2026 | Events you can count on | What's new in Bynk | 5 days (the v0.884.8 release day) |
| 5 Dec 2026 | Where should the rule live? | Build it with Bynk | 3 days |
| 8 Dec 2026 | The order that arrived twice | The problem with… | 3 days |
| 13 Dec 2026 | A brand the compiler keeps | Coming from TypeScript | 5 days |
| 16 Dec 2026 | Accepted is a promise | Inside the showcase | 3 days |
| 21 Dec 2026 | The escape hatch we removed | Behind the decision | 5 days |
| 24 Dec 2026 | What you write now keeps working | What's new in Bynk | 3 days (the v1.0.0 release day) |
| 29 Dec 2026 | Which failure did you get? | The problem with… | 5 days |
| 31 Dec 2026 | The argument comes first | (stands alone) | 2 days (the end of the year) |
| 3 Jan 2027 | The housekeeping you don't write | Coming from TypeScript | 3 days |
| 6 Jan 2027 | Highlighting isn't checking | A closer look | 3 days |

The next post is due three, five or seven days after the last one in the
table above. Add each post to the table when it's published.

What comes next is decided by the [backlog](../backlog/README.md): an
ordered queue of posts written up and ready to draft. The series plans hold
the longer lists of ideas, and an idea joins the backlog when it's written up.

## Adding a series

1. Add its id to `series` in [`src/content.config.ts`](../../src/content.config.ts),
   so a post's frontmatter can name it.
2. Add its title and a one-sentence blurb to `SERIES` in
   [`src/lib/ladder.ts`](../../src/lib/ladder.ts). Once the series has a
   published post, the home page lists it (in that order), and it gets its
   own page at `/blog/series/<id>/`.
3. Write its plan here: what a post in it does, its shape (the headings every
   post uses), and a list of candidate posts.
4. Add it to the table above.
5. Give it a colour, glyph and device in the Bynk Blog design system and
   in [design.md](../design.md#series).
