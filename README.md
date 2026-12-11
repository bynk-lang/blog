# Bynk blog

The thinking behind [Bynk](https://bynk-lang.org), one idea at a time.

The blog is an [Astro](https://astro.build) site using
[Starlight](https://starlight.astro.build) and
[starlight-blog](https://github.com/HiDeoo/starlight-blog). Its look comes
from the Bynk site theme ([bynk-lang/site-theme](https://github.com/bynk-lang/site-theme)),
which bynk-lang.org uses too. It's built to be served at **bynk-lang.org/blog/**.

## Writing

Posts live in [`src/content/docs/posts/`](src/content/docs/posts/). Read
[docs/writing-a-post.md](docs/writing-a-post.md) before writing one, and see
[docs/series/](docs/series/) for the series, the publishing rhythm and what's
coming.

The blog's home page, [`src/content/docs/index.mdx`](src/content/docs/index.mdx),
points newcomers to "Getting started", then lists the latest posts and each
series. Every series with a published post also has its own page,
`/blog/series/<id>/` ([`src/pages/series/`](src/pages/series/)), listing its
posts in reading order. A post shows its series, level and Bynk version above
its title, and ends with the previous and next posts in its series. All of
this is built from post frontmatter (`series`, `level` and `bynkVersion`), so
a new post appears everywhere without editing a page.
[`src/content/docs/about.mdx`](src/content/docs/about.mdx) is the About page,
linked from the bottom of the home page.

## Running it

The site theme, `@bynk-lang/site-theme`, comes from GitHub Packages, which
needs a token even to read. Create a classic personal access token with only
the `read:packages` scope, and add it to your user-level `~/.npmrc` (never
this repository's):

```ini
//npm.pkg.github.com/:_authToken=YOUR_TOKEN
```

The project's [`.npmrc`](.npmrc) already says where `@bynk-lang` packages
live. CI uses the workflow's own token.

```sh
npm install
npm run dev       # http://localhost:4321/blog/
npm run check     # type-check the config, components and pages
npm run build     # into dist/
```

On bynk-lang.org the blog's search also covers the docs site: the deploy sets
`BYNK_MERGE_SEARCH`, and the search then loads the docs site's Pagefind index
from `/pagefind/` too, at half weight so posts lead (the docs site does the
same with the blog's). A local build leaves it off, because Pagefind returns
nothing at all when a merged index fails to load. Every blog page gives search
the title "Blog · <title>" (`src/components/PageTitle.astro`), so its results
stand out in the docs site's search. Keep Pagefind on the same minor version
as the docs site's: CI warns when they differ, and the deploy then leaves the
merge off, so search covers the blog alone until they match. The check runs
only when the blog builds: if the docs site later moves to a different minor
version, the blog's search returns nothing until the blog next deploys (the
daily build at the latest), so bump both together. A build for any host other
than bynk-lang.org/blog/ never merges.

The blog publishes its newest posts at `/blog/posts.json`
(`src/pages/posts.json.ts`): title, URL, summary, date, and the series,
level and Bynk version from each post's front matter, newest first, with
scheduled posts left out. The docs site's home page reads it when it builds,
for its "From the blog" cards.

## Bynk code is checked

Every ` ```bynk ` block in a post must be quoted from the
[showcase](https://github.com/bynk-lang/showcase) project (or projects) the
post names in its `showcase` field, or from the repository it names in `repo`. The showcase's own CI formats, type-checks and tests
every project, and the org canary re-runs them on each Bynk release, so a
quoted snippet is code that compiles and is tested.

```sh
git clone https://github.com/bynk-lang/showcase ../showcase
npm run check:snippets -- ../showcase
```

CI runs this on every pull request. The
[snippet canary](.github/workflows/snippets-canary.yml) runs it weekly, and
on each `bynk-canary` dispatch once this repository is enrolled with the org
dispatcher, and keeps a `snippets` issue open while a post has drifted.

## Deploying

Two pieces, each with its own workflow, both gated on the
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets. Until the secrets
exist, each builds and skips the upload.

- **The site.** [`deploy.yml`](.github/workflows/deploy.yml) builds the site
  after CI passes on `main`, and every morning at 05:17 UTC, and uploads
  `dist/` to the `bynk-blog` Cloudflare Pages project. A post dated in the
  future is left out of a build until its date, so the daily build is what
  publishes a post merged ahead of time. GitHub pauses a scheduled workflow
  after 60 days without activity in the repository.
- **The proxy.** [`proxy/`](proxy/) is a small Worker on the routes
  `bynk-lang.org/blog` and `bynk-lang.org/blog/*`. It strips `/blog` and
  fetches each page from the Pages project, so the blog appears at
  bynk-lang.org/blog/ while the main site stays its own project.
  [`deploy-proxy.yml`](.github/workflows/deploy-proxy.yml) deploys it when it
  changes. See [proxy/README.md](proxy/README.md) for setting it up.

Every URL sits under `/blog/`. To serve the blog from a subdomain instead, set
the `BLOG_SITE` and `BLOG_BASE` repository variables (for example
`https://blog.bynk-lang.org` and `/`) and drop the proxy.

## Posting to Bluesky

Every post ends with a **Share on Bluesky** link, which opens Bluesky's compose
page with the post's title and address, and a link to follow
[@bynk-lang.bsky.social](https://bsky.app/profile/bynk-lang.bsky.social). The
header links the account too.

[`bluesky.yml`](.github/workflows/bluesky.yml) posts each new post to that
account, every morning at 08:30 UTC, after the daily deploy. It runs
[`scripts/post-to-bluesky.mjs`](scripts/post-to-bluesky.mjs), which posts each
post dated today or in the two days before whose page is live, as a link card with the
post's social preview image. Before posting, it reads the account's recent
posts and skips any post one of them already links to, so a post never goes out
twice, and sharing one by hand first is fine.

To turn it on, create an app password for the account (Bluesky: Settings →
Privacy and security → App passwords; it needs no access to direct messages),
and add it to this repository as the Actions secret `BLUESKY_APP_PASSWORD`.
Until it exists, every run is a dry run that says what it would post. If the
account's handle changes, change it in
[`src/lib/bluesky.ts`](src/lib/bluesky.ts): the links and the workflow both
read it from there.

To try it, run the workflow by hand (Actions → Bluesky → Run workflow): with
**dry run** ticked it posts nothing. Give **post slug** (a post's file name
without `.md`) to post one older post that the schedule would skip.

## Licence

The posts (`src/content/docs/`) and the guides (`docs/`) are licensed under
[CC BY 4.0](LICENSE-CC-BY-4.0.md). The site's code is licensed under
[MIT](LICENSE-MIT). Code quoted from the showcase keeps its own licence (MIT
or Apache-2.0).

## The look

The colours, type, wordmark, header and Bynk highlighting all come from the
site theme, added as a Starlight plugin in
[`astro.config.mjs`](astro.config.mjs). Change them in
[bynk-lang/site-theme](https://github.com/bynk-lang/site-theme), release it,
and update the dependency here. Only blog-specific styles live in this
repository, in [`src/styles/blog.css`](src/styles/blog.css).
