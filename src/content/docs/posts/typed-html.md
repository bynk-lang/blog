---
title: "Highlighting isn't checking"
description: "HTML in a string can look right and still carry an XSS hole. How Bynk's typed HTML escapes each value for where it lands, or refuses to compile."
date: 2027-01-06
authors: matthew
tags: [security, types, http]
excerpt: "Your editor can colour the markup inside a string. It can't tell you that one of the values will run as a script."
series: a-closer-look
level: building
showcase: typed-html
bynkVersion: 1.1.0
---

## What it's for

Here's a function that turns a customer's review into a piece of a web page:

```bynk nocheck
type Review = {
	author: String,
	website: String,
	body: String,
}

fn review(r: Review) -> String {
	"""html
	<article class="review">
		<h2><a href="\(r.website)">\(r.author)</a></h2>
		<p>\(r.body)</p>
	</article>
	"""
}
```

The `html` after the opening quotes is a language tag. It tells your editor
to colour the text as HTML, so the tags and attributes stand out and a
missing quote is easy to spot. It's a real help, and it's easy to feel that
something has read the markup and approved of it.

But nothing has. The value is a `String`, exactly as it would be without the
tag, and each `\(…)` drops its text in untouched. If someone signs their
review `<img src=x onerror=alert(1)>`, their script runs in the browser of
everyone who opens the page. That's cross-site scripting, or XSS.

The usual answer is to escape the values, and Bynk has functions for it:

```bynk nocheck
<h2><a href="\(escapeAttr(r.website))">\(escapeText(r.author))</a></h2>
<p>\(escapeText(r.body))</p>
```

Every value is now escaped, with the right function for its position. The
name shows up as harmless text. There's still a hole, though. Suppose the
reviewer gives their website as `javascript:alert(1)`. It has no character
that needs escaping, so it goes through unchanged, and it runs when a reader
clicks the name. I tried both versions in Chromium: the first ran its script
as soon as the page loaded, and the escaped one waited for the click.

So the author of a string has to remember to escape each value, choose the
escape that suits its position, and know the positions where no escape is
enough. **Typed HTML** gives that work to the compiler. It's experimental, so
its details may still change, but it's already in production: Agilearn builds
the HTML for its branded emails with it, and moved there from strings tagged
`"""html`, the same step this post takes.

## A tour

The [`typed-html`](https://github.com/bynk-lang/showcase/tree/main/typed-html)
showcase project is a page of reviews. To follow along in a project of your
own, allow the feature in `bynk.toml`, and add `uses bynk.html` to the file:

```toml
[unstable]
allow = ["bynk.html.typed"]
```

**Move the word.** Take the first version of `review`, put `html` in front of
the quotes instead of after them, and return `Html`:

```bynk nocheck
fn review(r: Review) -> Html {
	html"""
	<article class="review">
		<h2><a href="\(r.website)">\(r.author)</a></h2>
		<p>\(r.body)</p>
	</article>
	"""
}
```

It looks almost the same, and it no longer compiles:

```text
[bynk.template.context_type] Error: `String` cannot be the whole value of `href`
    ╭─[ src/shop/a.bynk:14:18 ]
    │
 14 │        <h2><a href="\(r.website)">\(r.author)</a></h2>
    │                       ────┬────
    │                           ╰────── `String` cannot be the whole value of `href`
```

The compiler has found the hole that careful escaping left open. It has
nothing to say about `r.author` or `r.body`. Those sit in ordinary text,
where a `String` is fine, and it escapes them itself.

**Say what a link may be.** The whole value of an `href` has to be an `Href`,
a URL that was checked when it was made. `Href.of` takes a string and returns
an `Option`: `None` for `javascript:`, and for every other scheme except
`http`, `https`, `mailto` and `tel`. (An address with no scheme, such as
`/about`, is fine.) So the code has to say what happens when the website
isn't one we'd link to:

```bynk
fn byline(r: Review) -> Html {
	match Href.of(r.website) {
		Some(url) => html"<a href=\"\(url)\" rel=\"nofollow\">\(r.author)</a>",
		None => Html.text(r.author),
	}
}
```

A reviewer with a web address gets a link. Anyone else gets their name as
plain text, which is what `Html.text` makes from a `String`.

**Put the pieces together.** `review` can now use `byline`:

```bynk
fn review(r: Review) -> Html {
	html"""
	<article class="review">
		<h2>\(byline(r))</h2>
		<p>\(r.body)</p>
	</article>
	"""
}
```

The two holes look alike, but they're treated differently. `byline(r)` is
`Html`, so it goes in as markup. `r.body` is a `String`, so it's escaped.

With plain strings, both would be `String`, and only a naming convention or a
good memory would tell you which had been escaped already. Get it wrong one
way and you have an XSS hole. Get it wrong the other way and your readers see
`&lt;` where a `<` should be. Here the type carries the answer. You can't return a
`String` where `Html` is expected, or drop `Html` into an ordinary string by
mistake: both are compile errors.

A list of reviews is a list of fragments, joined:

```bynk
fn reviewList(reviews: List[Review]) -> Html {
	if reviews.isEmpty() { html"<p>No reviews yet.</p>" } else { Html.join(reviews.map(review)) }
}
```

**Keep the big markup in a file.** For a whole page, a `template` reads a
real `.html` file and checks it by the same rules. Its placeholders are the
fields of a record:

```bynk
type PageFields = {
	title: String,
	content: Html,
}

template shell: PageFields = "embeds/page.html"
```

In the file they're written the same way, as `<title>\(title)</title>`.
Misspell one and the build fails, and so does declaring a field the page
never uses.

**Serve it.** A handler returns the finished markup with `Page`:

```bynk
service web from http {
	security {
		csp: computed,
	}

	--- Every review, on one page.
	on GET("/") () -> Effect[HttpResult[()]] by Visitor {
		Page(page("Reviews", reviewList(sampleReviews())))
	}
}
```

The `security` block is something a string couldn't offer. A Content Security
Policy tells the browser which scripts and styles a page may use. The compiler
has read all the markup, so it can write the policy itself, listing a hash of
each inline script and style it found. Any other inline script is blocked,
which gives you a second line of defence if something does slip through.

## How it works

When you build, the compiler splits the markup into tags, attributes and text
by the rules a browser follows, and notes where each hole sits. That position
decides what may go there:

| Where the hole is | What it takes | What happens to it |
|---|---|---|
| Text between tags | A `String`, a number and so on | Escaped as text |
| Text between tags | `Html` | Inserted as it is |
| A quoted attribute | A `String`, a number and so on | Escaped for an attribute |
| The whole of an `href` | An `Href` | Already checked, then escaped |
| Part of a URL, as in `/orders/\(id)` | A `String`, a number and so on | Percent-encoded, then escaped |
| An unquoted attribute, an `onclick`, a `style`, most of `<script>` | Nothing | A compile error |

The last row matters as much as the others. In `<span title=\(r.author)>`, a
space in the name would end the attribute and start another one, so the
compiler asks for quotes. Inside a script, the value would be part of a
program, and no escape makes that safe in general. Where the compiler can't
be sure, it refuses.

None of this checking is left for run time. Here is the TypeScript that Bynk
1.1.0 generates for `review`:

```ts
export function review(r: Review): Html {
  return `<article class="review">\n\t<h2>${byline(r)}</h2>\n\t<p>${escapeText(r.body)}</p>\n</article>` as Html;
}
```

It's a string being put together, with the escape already chosen. The page
isn't parsed when it's served, and there's no template engine to ship.

Other tools solve parts of this well. Go's `html/template` also chooses an
escape by position, and replaces an unsafe URL with a harmless one when the
page is rendered. React escapes text for you, and since version 19 it blocks
`javascript:` URLs, again as it renders. Bynk moves the decision earlier:
you hear about the `href` when you build, before a hostile review exists.

## Its limits

- **It's experimental.** The guarantee is settled, but the names and syntax
  around it can change in any release, which is why a project has to opt in.
- **The two spellings are easy to confuse.** `"""html` still compiles, and
  still gives you a plain `String`. The compiler reports a hint that the tag
  is "not checked or escaped". Your editor can show that, but in version 1.1.0
  a plain `bynk check` prints nothing. The type is the reliable sign: a
  function that returns `Html` can't return the tagged string.
- **There's a way round it.** Some markup only exists at run time, such as
  rendered Markdown. `Html.unsafe(markup, "reason")` accepts it with no check
  at all, and the reason has to be written out at the call. `bynk check
  --unsafe-html` lists every use, dependencies included, so you can review
  them. Making that markup safe is still your job.
- **Some valid HTML is refused.** You can't put a value in a `style`
  attribute, an inline event handler or `srcset`, or anywhere inside an
  `<svg>`. You'll sometimes have to restructure: a class instead of a style,
  for example.
- **A safe link isn't a trustworthy one.** `Href` keeps scripts out. It
  doesn't know whether `https://` leads anywhere you'd want to send a reader.
- **It stops at the page you send.** A script of your own that takes text from
  the page and writes it to `innerHTML` can still create a hole in the
  browser, where the compiler can't see it.

And if a string isn't going to a browser, such as a snippet of HTML in a
test's expected output, a plain `"""html` string is still a fine choice. The
colours are useful. They just aren't a check.

## Try it

- Run the [`typed-html`](https://github.com/bynk-lang/showcase/tree/main/typed-html)
  showcase with `bynk dev`. One of its two sample reviews is hostile, with a
  script in the name, the website and the body. View the page's source to see
  what became of each.
- Then break it. Take the quotes off an attribute, or put `r.website` straight
  into the `href`, and read what the compiler says.
- [Understand HTML safety](https://bynk-lang.org/book/concepts/html/understand-html-safety/)
  sets out exactly what is guaranteed and what isn't, and
  [Serve a page from an HTML file](https://bynk-lang.org/book/guides/entry-points/serve-a-page/)
  is the step-by-step guide.
- If you have a page in a tagged string today, move `html` to the other side
  of the quotes and change the return type. The errors you get are a list of
  the places worth looking at.
