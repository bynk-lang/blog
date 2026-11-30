import type { SeriesId } from "./ladder";

// Each series' look, from the Bynk Blog design system (docs/design.md): a
// colour, which is one of the Bynk Playground tokens the site theme already
// defines, and a glyph, two to four blocks drawn on the bento mark's
// 336 × 240 grid. On the site the glyph follows the theme through the token;
// on the social card, which is always dark, it takes the dark value.

type Block = { x: number; y: number; w: number; h: number; outlined?: boolean; struck?: boolean };

export interface SeriesLook {
  /** The site theme's custom property for the series colour. */
  token: string;
  /** The token's dark-theme value, for the social card. */
  dark: string;
  glyph: Block[];
}

const f = (x: number, y: number, w: number, h: number): Block => ({ x, y, w, h });
const o = (x: number, y: number, w: number, h: number, struck = false): Block => ({ x, y, w, h, outlined: true, struck });

export const LOOK = {
  "build-it": { token: "--bynk-brand-text", dark: "#f2b134", glyph: [f(0, 160, 96, 80), f(120, 80, 96, 160), o(240, 0, 96, 240)] },
  "the-problem-with": { token: "--bynk-syn-number", dark: "#ffb08a", glyph: [o(0, 0, 336, 112, true), f(0, 128, 336, 112)] },
  "a-closer-look": { token: "--bynk-accent", dark: "#3cc4a6", glyph: [o(0, 160, 80, 80), f(96, 0, 240, 240)] },
  "inside-the-showcase": { token: "--bynk-syn-string", dark: "#a5dc86", glyph: [f(0, 0, 336, 64), o(64, 88, 272, 64), o(64, 176, 272, 64)] },
  "whats-new": { token: "--bynk-ink", dark: "#e8efe9", glyph: [o(0, 64, 200, 176), f(216, 0, 120, 120)] },
  "from-typescript": {
    token: "--bynk-syn-type",
    dark: "#6fd3e8",
    glyph: [o(0, 0, 144, 64), o(0, 88, 144, 64), o(0, 176, 144, 64), f(168, 0, 168, 240)],
  },
  "behind-the-decision": { token: "--bynk-syn-comment", dark: "#8a9c94", glyph: [f(0, 0, 336, 80), f(0, 96, 160, 144), o(176, 96, 160, 144)] },
} as const satisfies Record<SeriesId, SeriesLook>;

/** The glyph's blocks as SVG elements, in `colour` with outlined blocks over `raised`. */
export function glyphShapes(id: SeriesId, colour: string, raised: string): string {
  const stroke = 10;
  const inset = stroke / 2;
  return LOOK[id].glyph
    .map((b: Block) => {
      if (!b.outlined) return `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="14" fill="${colour}"/>`;
      const rect = `<rect x="${b.x + inset}" y="${b.y + inset}" width="${b.w - stroke}" height="${b.h - stroke}" rx="9" fill="${raised}" stroke="${colour}" stroke-width="${stroke}"/>`;
      const strike = b.struck
        ? `<line x1="${b.x + 28}" y1="${b.y + b.h - 28}" x2="${b.x + b.w - 28}" y2="${b.y + 28}" stroke="${colour}" stroke-width="${stroke}" stroke-linecap="round"/>`
        : "";
      return rect + strike;
    })
    .join("");
}
