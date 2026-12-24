# What's new in Bynk

Each post looks back over recent releases: what changed, why it changed, and
what it means for code people have already written.

## What a post covers

Since v1.0.0, only a release has a version: a merged change waits on
`unreleased.md` until a release carries it. A minor release (1.1.0) may add
features, and a patch (1.0.1) adds nothing a program can depend on. So a post
usually covers a minor release and the patches before it.

Before v1.0.0, every merge got its own version, so the first posts each
covered a **span** of them. Either way, the title is the post's own point, as
for every post (see
[Title and file name](../writing-a-post.md#title-and-file-name)). Name the
release or the span in the opening paragraphs instead, and in the slug and
the description.

Roughly one post a month is enough. Write one sooner if a notable change
lands, such as a new capability, a breaking change, or a feature leaving
experimental.

## Sources

- The [release pages](https://bynk-lang.org/reference/releases/)
  (`site/src/content/docs/reference/releases/` in `bynk-lang/bynk`): one page
  per release, one row per increment, with the increments not yet released on
  `unreleased.md`.
- The decision records in `design/decisions/` in `bynk-lang/bynk`, for why a
  change was made and what else was considered.
- The VS Code extension's `CHANGELOG.md`, for changes to the editor.

The release pages are exhaustive. The post is a selection: pick the handful of
changes a Bynk developer would notice, and leave out internal ones, such as a
change to how the compiler builds its output that doesn't change what the
output does.

## Shape

Use these as headings.

1. **The headline.** The one or two changes that matter most in this span,
   and who they matter to.
2. **What changed.** The rest of the selection, grouped: the language, the
   tools (the compiler, `bynk` and the editor), and the platform (what runs
   on Cloudflare). A sentence or two each, with a link to the Book page.
3. **If you're upgrading.** The breaking changes, with what to change in
   your code. Over a short span, list every one. Over a long span, list the
   ones most projects will meet and link the Book's Upgrading page for the
   rest. Say "none" if there aren't any: that's worth knowing too.
4. **Behind the decisions.** One change explained in more depth, from its
   decision record: the problem, the options and why this one won.
5. **Try it.** How to upgrade, and the showcase projects that show the new
   features.

Don't promise what comes next. The Book's roadmap page says what's planned,
and a link to it is enough.

## Notes for writers

- **Code.** Quote from a showcase project that uses the new feature, as in
  every series. If none does yet, a ` ```bynk nocheck ` block is acceptable
  here, but say so in the pull request, and replace it once the showcase
  catches up.
- **Version.** Set `bynkVersion` to the last version the post covers.

## Plan

| # | Covers | Notes |
|---|---|---|
| 1 | From 0.639.1, the version the first posts were written against, to whatever is current when it's written | Read the release rows since 0.639.1 and pick what a developer would notice. Published as [whats-new-0-884](../backlog/whats-new-0-884.md), covering v0.639.2 to v0.884.8 |
| 2 | From v0.884.9 to v0.902.18 (released 4 December 2026) | Published as [whats-new-0-902](../backlog/whats-new-0-902.md), on the release day |
| 3 | From v0.903.0 to v0.940.0 (released 12 December 2026) | Published as [whats-new-0-940](../backlog/whats-new-0-940.md), on the release day |
| 4 | From v0.940.0 to v1.0.0 (released 24 December 2026) | Published as [whats-new-1-0](../backlog/whats-new-1-0.md), on the release day. Opens with a short introduction to Bynk, since 1.0 brings new readers |
