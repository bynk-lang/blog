# Design

The blog's look is written down in the **Bynk Blog** design system:
<https://claude.ai/artifact/YCPEaFSuiidS5h6AnZsHkJ>. It sits on top of the
**Bynk Playground** design system
(<https://claude.ai/artifact/DFhShAMS2u7E6JF5u9QG5M>), which owns the palette,
the type families, spacing, radii and the bento mark, and which
`@bynk-lang/site-theme` implements for the site. Neither lives in this
repository; this file is the summary that code and agents here follow. When
the two disagree, the design system wins: fix this file.

## Layers

1. **Bynk Playground**: colours, fonts, the mark. Never redefine a
   Playground token in the blog.
2. **The blog**: the post kicker, the series list, the social card
   (`src/lib/og.ts`), the YouTube thumbnail and the video frames.
3. **Each series**: one colour, one glyph and one device. A series never adds
   a font, a radius or a new hue.

## Palette

The Playground tokens the blog uses, on the dark theme every card,
thumbnail and video is drawn on. The site follows the reader's theme through
`@bynk-lang/site-theme`.

| Token | Dark | Use |
|---|---|---|
| `surface-ground` | `#0e1513` | The ground of every card, thumbnail and frame |
| `surface-panel` | `#151e1b` | Code boxes and terminal panels in video |
| `surface-raised` | `#1d2825` | The mark's fourth block; chips; outlined glyph blocks |
| `line-strong` | `#5f7a70` | Outlines: the mark's fourth block, code boxes, chips |
| `ink` | `#e8efe9` | Titles and text |
| `ink-muted` | `#9fb0a8` | Secondary text, labels, the footnote |
| `brand` | `#f2b134` | The brand bar, the mark's first block, the full stop |
| `accent` | `#3cc4a6` | Worked or passed; the mark's second block |
| `danger` | `#ff8a78` | Failed, with ✕ or the word |

## Getting the brand files

The bento mark (`bynk-bento-on-dark.svg`, `-on-light.svg`, `-tile.svg`) and
the series glyph files aren't in this repository. They are in the design
systems' asset groups linked above; if you can't open those links, ask the
blog's maintainers for the files, as for the video pipeline.

## Rules everywhere

- British English, sentence case, no exclamation marks, no emoji (YouTube
  descriptions included: label links in words).
- Social cards, thumbnails and video are always the dark theme, on
  `#0e1513`, with the amber (`#f2b134`) brand bar along the top.
- Amber is the brand: the bar, the mark, the wordmark's full stop and, on a
  thumbnail, at most one word of the title. Teal accent (`#3cc4a6`) means
  worked or passed; danger (`#ff8a78`, not `#ff6b6b`) means failed, always
  with ✕ or the word.
- A series colour colours only its kicker link, its glyph and its device's
  outline: never a title, a heading, body text or a background.
- Code boxes in video are `surface-panel` (`#151e1b`) with a 2px `#5f7a70`
  border, not `#0b1210`. Subtitles are ink (`#e8efe9`) on
  `rgba(14,21,19,0.88)`, not white on black.

## Series

| Series | id | Colour (dark / light) | Glyph | Device |
|---|---|---|---|---|
| Build it with Bynk | `build-it` | `brand-text` `#f2b134` / `#7a4f00` | Three blocks rising, the last outlined | Part strip: nine blocks, parts so far filled |
| The problem with… | `the-problem-with` | `syn-number` `#ffb08a` / `#a3410f` | Struck outlined block over a filled one | The usual way, struck, with ✕ |
| A closer look | `a-closer-look` | `accent` `#3cc4a6` / `#0b6b5c` | Small outlined block beside its enlargement | The lens: one construct, large |
| Inside the showcase | `inside-the-showcase` | `syn-string` `#a5dc86` / `#2f6b17` | A folder over two indented files | The tree: folder and key files |
| What's new in Bynk | `whats-new` | `ink` `#e8efe9` / `#1b2421` | Outlined block with a filled tag | The version range, large |
| Coming from TypeScript | `from-typescript` | `syn-type` `#6fd3e8` / `#0a5f78` | Three outlined lines beside one block | TypeScript idiom beside the Bynk declaration |
| Behind the decision | `behind-the-decision` | `syn-comment` `#8a9c94` / `#5f6b65` | A bar over two options, one chosen | The record's number and status |

Each series' section in the design system says how its card, thumbnail,
title card and video use these. The glyph files (`series-<id>-on-dark.svg`,
`-on-light.svg`) are in its Series asset group, for video and thumbnails.

## Where the code is

- `src/lib/series-look.ts`: each series' colour token and glyph geometry.
  Keep it in step with the table above.
- `src/components/SeriesGlyph.astro`: the glyph inline, in the series colour
  for the reader's theme. It sits before the series name in the post kicker
  (`PageTitle.astro`), before each series heading on the home page
  (`SeriesSections.astro`), and above the blurb on each series' page.
- `src/lib/og.ts`: the social card's eyebrow takes the series glyph and the
  colour's dark value.

## Not built yet

The video templates in the Remotion projects (kept outside this repository)
still show the series line and title card kicker in teal with no glyph, errors
in `#ff6b6b`, code boxes in `#0b1210` and subtitles white on black. Update them
when the next video is made.
