// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeColours — in the arcade, a grey star wears a colour nobody else wears.
 *
 * Grey is the malus (arcadeSpines), and the shipped taxonomy draws REFERENCE and
 * DOC_WATCH ("Inbox") in grey: a memory fed mostly by DocWatch played mostly
 * stars that cost points. So, for the arcade only, every spine whose colour is
 * grey (or unreadable) is given a colour of its own:
 *
 *   - the bonus family worn by the FEWEST spines on the board (green first,
 *     it only had three), so the automatic colours even the game out;
 *   - inside that family, the hue furthest from every hue already worn, so the
 *     new colour is never one that is taken.
 *
 * 🚨 The colour is what the human sees coming, so the map draws the star in it
 * (the frame, the minimap) AND the hit reads it: one lookup, `colourIn`.
 * 🚨 Stable: a spine keeps its colour for as long as the arcade is on; a spine
 * that appears later only takes what is still free.
 * ⛔ The map outside the arcade, and the Spine Manager's colours, are untouched.
 */
import { bonusOfColor, type SpineBonus } from './arcadeSpines';

/** The families an automatic colour can join (never the malus). */
const FAMILIES: ReadonlyArray<Exclude<SpineBonus, 'malus'>> = ['life', 'bomb', 'double', 'shield', 'weapon'];

/** Each family's hue range in degrees, as bonusOfColor reads it (weapon wraps past 360). */
const HUE_RANGE: Readonly<Record<Exclude<SpineBonus, 'malus'>, [number, number]>> = {
  weapon: [335, 375], double: [25, 60], life: [70, 155], bomb: [165, 245], shield: [255, 325],
};

/** The saturation and lightness of an automatic colour: vivid, readable on both themes. */
const AUTO_SAT = 0.7;
const AUTO_LIGHT = 0.6;
const HUE_STEP = 5;

/** The arcade's colours: which spine was given which colour, and for which set of spines. */
export interface ArcadePalette {
  /** Spine → the colour it plays and is drawn in (only the recoloured ones). */
  given: Map<string, string>;
  /** The spines already looked at (recoloured or not). */
  seen: Set<string>;
}

/** An empty palette (the arcade just switched on). */
export function createPalette(): ArcadePalette {
  return { given: new Map(), seen: new Set() };
}

/** `#rrggbb` for a hue in degrees at the automatic saturation and lightness. */
export function hexOfHue(hue: number): string {
  const h = ((hue % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * AUTO_LIGHT - 1)) * AUTO_SAT;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = AUTO_LIGHT - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
    : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

function hueOfHex(hex: string): number | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m?.[1]) return null;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (d === 0) return null;
  let h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  if (h < 0) h += 360;
  return h;
}

const gap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};

/**
 * Looks at the spines on the board and gives every grey one not yet coloured a
 * colour of its own. `baseOf` is the spine's usual colour (getSpineColor).
 * Spines already seen keep what they have.
 */
export function assignColours(p: ArcadePalette, spines: Iterable<string>, baseOf: (spine: string) => string): void {
  const fresh = [...new Set(spines)].filter((s) => !p.seen.has(s)).sort();
  if (fresh.length === 0) return;
  for (const s of fresh) p.seen.add(s);
  // What is worn now: every seen spine's colour, as the arcade shows it.
  const count: Record<string, number> = { life: 0, bomb: 0, double: 0, shield: 0, weapon: 0 };
  const hues: number[] = [];
  const grey: string[] = [];
  for (const s of p.seen) {
    const shown = p.given.get(s) ?? baseOf(s);
    const family = bonusOfColor(shown);
    if (family === null || family === 'malus') {
      if (!p.given.has(s) && fresh.includes(s)) grey.push(s);
      continue;
    }
    count[family] = (count[family] ?? 0) + 1;
    const h = hueOfHex(shown);
    if (h !== null) hues.push(h);
  }
  for (const s of grey) {
    // The family the fewest spines wear (ties: FAMILIES order, green first).
    let family: (typeof FAMILIES)[number] = 'life';
    for (const f of FAMILIES) if ((count[f] ?? 0) < (count[family] ?? 0)) family = f;
    // Its hue furthest from every hue already worn.
    const [lo, hi] = HUE_RANGE[family];
    let best = lo;
    let bestGap = -1;
    for (let h = lo; h <= hi; h += HUE_STEP) {
      const g = hues.length === 0 ? 360 : Math.min(...hues.map((t) => gap(h, t)));
      if (g > bestGap) { bestGap = g; best = h; }
    }
    const hue = best % 360;
    p.given.set(s, hexOfHue(hue));
    hues.push(hue);
    count[family] = (count[family] ?? 0) + 1;
  }
}

/** The colour a spine plays and is drawn in during the arcade. */
export function colourIn(p: ArcadePalette | undefined, spine: string, baseOf: (spine: string) => string): string {
  return p?.given.get(spine) ?? baseOf(spine);
}
