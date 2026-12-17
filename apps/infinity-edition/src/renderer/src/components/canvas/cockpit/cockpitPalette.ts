// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitPalette — how a declared state is PAINTED (doc 110).
 *
 * Tony, 2026-09-08: « les daltoniens, on fait un setting qui permet de changer
 * les couleurs ». It lives HERE, in the host, and not in Ariadne: the host
 * draws every cockpit card and a module only publishes data, so a palette
 * owned by a module would let two modules paint the same state two different
 * colours on one board. Ariadne has no colour of its own by design — its own
 * stylesheet says it follows the theme.
 *
 * 🚨 A colour picker does not fix colour blindness, and shipping one as the
 * accessibility answer would be the app congratulating itself. Someone who
 * cannot separate red from green cannot pick the colours that would work for
 * them either. What works is a palette DESIGNED around which pairs collapse
 * for that kind of vision, plus a second channel that is not hue at all —
 * hence `glyphs`, which the accessible palettes turn on: at the zoom this
 * board is read at, a 10px word is ~5px of screen and unreadable, but a shape
 * inside the pill survives.
 *
 * ⚖️ Honest about what a palette can do: with FIVE states and, for a dichromat,
 * roughly TWO reliable hue poles, no palette separates all five by colour
 * alone. Each one below removes the collision that matters for that vision and
 * leaves the rest to the glyph and to lightness. That is the ceiling, not a
 * shortcut taken here.
 *
 * ⚠️ Colours are TOKENS only (rule 12), and only tokens `styles/globals.css`
 * actually defines — the pill spent two days grey because it asked for
 * `--accent-success`, which does not exist. A test asserts the shape of every
 * entry; the undefined-token family is guarded separately.
 *
 * ⚠️ Imports nothing but a TYPE, like `cockpitFields` imports nothing at all:
 * the card, the menu, the store and their tests all read this, and a module
 * that pulls a component in is the Fast Refresh mixed-export trap.
 */
import type { AgentState } from './cockpitModel';

/** The three colours one state's pill is painted with. */
export interface StateChip {
  /** The label, ON the fill. */
  text: string;
  /** The pill's fill. */
  bg: string;
  /** The pill's outline. */
  border: string;
}

export interface StatePalette {
  chips: Record<AgentState, StateChip>;
  /**
   * The same state drawn ON THE PANEL — the folded header's word, the header
   * dot. Kept explicit rather than derived from `chips`, because a chip's ink
   * can be the page colour (a solid fill needs that) and reusing it on the
   * panel would paint the word in the background colour.
   */
  ink: Record<AgentState, string>;
  /** Whether a shape rides beside the word. The second, non-hue channel. */
  glyphs: boolean;
}

export type PaletteId = 'default' | 'deuteranopia' | 'tritanopia' | 'mono';

export const PALETTE_IDS: readonly PaletteId[] = ['default', 'deuteranopia', 'tritanopia', 'mono'];

/**
 * One shape per state, language-free and unambiguous:
 *   ▶ running · ? it wants an answer from you · ✓ finished
 *   ! stuck   · · closed
 *
 * `?` and `!` are deliberately a pair: one asks you something, the other says
 * it cannot go on. Nothing here is an emoji — an emoji font that is missing
 * renders a box, and a box is not a state.
 */
export const STATE_GLYPH: Record<AgentState, string> = {
  working: '▶',
  waiting: '?',
  done: '✓',
  blocked: '!',
  closed: '·',
};

/**
 * The colours Tony asked for out loud, and the reason they are in this order:
 * the pill answers "do I have to go and look at this card?", so the scale is
 * ATTENTION, not sentiment. Red is `done` because a finished agent is the one
 * waiting to be read; green is "leave it alone, it is running".
 *
 * The fill is the `-border` token (0.15-0.30 alpha), not the `-bg` one
 * (0.06-0.10): a 6% wash is invisible at the zoom the board is read at, which
 * was the complaint. `blocked` is the only SOLID chip, so "finished" and
 * "stuck" — both red, both "stop" — are told apart by weight and not by a word
 * nobody can read from there. Its ink is `--bg-void`, near-black in the dark
 * theme and near-white in the light one, so one pair reads in both and no
 * on-accent token had to be invented.
 */
const DEFAULT_PALETTE: StatePalette = {
  chips: {
    working: { text: 'var(--accent-success-text)', bg: 'var(--accent-success-border)', border: 'var(--accent-success-text)' },
    waiting: { text: 'var(--accent-warning-text)', bg: 'var(--accent-warning-border)', border: 'var(--accent-warning-text)' },
    done: { text: 'var(--accent-danger-text)', bg: 'var(--accent-danger-border)', border: 'var(--accent-danger)' },
    blocked: { text: 'var(--bg-void)', bg: 'var(--accent-danger)', border: 'var(--accent-danger)' },
    closed: { text: 'var(--text-muted)', bg: 'transparent', border: 'var(--border-subtle)' },
  },
  ink: {
    working: 'var(--accent-success-text)',
    waiting: 'var(--accent-warning-text)',
    done: 'var(--accent-danger-text)',
    blocked: 'var(--accent-danger)',
    closed: 'var(--text-muted)',
  },
  glyphs: false,
};

/**
 * Red-green (deuteranopia / protanopia) — by far the common one, around one
 * man in twelve. Red and green both collapse towards a dull yellow-brown, so
 * the reliable poles are BLUE and AMBER: `working` moves off green onto blue
 * and everything else keeps its place.
 *
 * ⚖️ `waiting` (amber) and `done` (red) still sit on the same collapsed axis
 * and are separated by lightness and by the glyph, not by hue. Claiming
 * otherwise would be inventing a property this palette does not have.
 */
const DEUTERANOPIA_PALETTE: StatePalette = {
  chips: {
    working: { text: 'var(--accent-info-text)', bg: 'var(--accent-info-border)', border: 'var(--accent-info-text)' },
    waiting: { text: 'var(--accent-warning-text)', bg: 'var(--accent-warning-border)', border: 'var(--accent-warning-text)' },
    done: { text: 'var(--accent-danger-text)', bg: 'var(--accent-danger-border)', border: 'var(--accent-danger)' },
    blocked: { text: 'var(--bg-void)', bg: 'var(--accent-danger)', border: 'var(--accent-danger)' },
    closed: { text: 'var(--text-muted)', bg: 'transparent', border: 'var(--border-subtle)' },
  },
  ink: {
    working: 'var(--accent-info-text)',
    waiting: 'var(--accent-warning-text)',
    done: 'var(--accent-danger-text)',
    blocked: 'var(--accent-danger)',
    closed: 'var(--text-muted)',
  },
  glyphs: true,
};

/**
 * Blue-yellow (tritanopia) — rare, and the opposite problem: red and green
 * separate cleanly, blue and amber do not. So green stays where it is and
 * `waiting` leaves amber for violet, which reads on the red side.
 */
const TRITANOPIA_PALETTE: StatePalette = {
  chips: {
    working: { text: 'var(--accent-success-text)', bg: 'var(--accent-success-border)', border: 'var(--accent-success-text)' },
    waiting: { text: 'var(--accent-violet)', bg: 'var(--accent-soft)', border: 'var(--accent-violet)' },
    done: { text: 'var(--accent-danger-text)', bg: 'var(--accent-danger-border)', border: 'var(--accent-danger)' },
    blocked: { text: 'var(--bg-void)', bg: 'var(--accent-danger)', border: 'var(--accent-danger)' },
    closed: { text: 'var(--text-muted)', bg: 'transparent', border: 'var(--border-subtle)' },
  },
  ink: {
    working: 'var(--accent-success-text)',
    waiting: 'var(--accent-violet)',
    done: 'var(--accent-danger-text)',
    blocked: 'var(--accent-danger)',
    closed: 'var(--text-muted)',
  },
  glyphs: true,
};

/**
 * No hue at all — a lightness ladder plus the glyphs. The one that works for
 * every kind of vision, monochromacy included, and the honest fallback when a
 * palette cannot promise five separable hues.
 *
 * The ladder is mostly the FILL: none, none, medium, strong, solid, in the
 * order closed, working, waiting, done, blocked. ⚠️ The bottom two rungs are
 * BOTH unfilled — the palette has no neutral token faint enough to sit under
 * `--border-subtle` — so `closed` and `working` are separated by their outline
 * and their ink, and finally by their glyph. Said plainly rather than
 * described as a five-step ladder it is not.
 *
 * It survives the theme swap on its own, because `--text-*` is dark on light
 * and light on dark while `--bg-void` does the reverse — so the inverted chips
 * keep their contrast in both without a second table.
 */
const MONO_PALETTE: StatePalette = {
  chips: {
    working: { text: 'var(--text-secondary)', bg: 'transparent', border: 'var(--text-muted)' },
    waiting: { text: 'var(--text-primary)', bg: 'var(--border-subtle)', border: 'var(--text-secondary)' },
    done: { text: 'var(--bg-void)', bg: 'var(--text-muted)', border: 'var(--text-secondary)' },
    blocked: { text: 'var(--bg-void)', bg: 'var(--text-primary)', border: 'var(--text-primary)' },
    closed: { text: 'var(--text-muted)', bg: 'transparent', border: 'var(--border-subtle)' },
  },
  ink: {
    working: 'var(--text-secondary)',
    waiting: 'var(--text-primary)',
    done: 'var(--text-primary)',
    blocked: 'var(--text-primary)',
    closed: 'var(--text-muted)',
  },
  glyphs: true,
};

export const PALETTES: Record<PaletteId, StatePalette> = {
  default: DEFAULT_PALETTE,
  deuteranopia: DEUTERANOPIA_PALETTE,
  tritanopia: TRITANOPIA_PALETTE,
  mono: MONO_PALETTE,
};

export const PALETTE_KEY = 'mnemo_cockpit_palette_v1';
export const PALETTE_CHANGE_EVENT = 'mnemo:cockpit-palette-changed';

/**
 * 🎭 Anything that is not one of the four falls back to `default`, never to an
 * accessible palette: a person who never chose one must not be handed a board
 * that looks like it is compensating for something, and a corrupt value is an
 * UNKNOWN, not a diagnosis.
 */
export function parsePaletteId(raw: string | null): PaletteId {
  return PALETTE_IDS.includes(raw as PaletteId) ? (raw as PaletteId) : 'default';
}

export function paletteOf(id: PaletteId): StatePalette {
  return PALETTES[id] ?? DEFAULT_PALETTE;
}

/** The pill's three colours for one state. */
export function chipFor(id: PaletteId, state: AgentState): StateChip {
  return paletteOf(id).chips[state];
}

/** The same state drawn on the panel: the folded word, the header dot. */
export function inkFor(id: PaletteId, state: AgentState): string {
  return paletteOf(id).ink[state];
}

/** The shape beside the word, or none when this palette does not draw them. */
export function glyphFor(id: PaletteId, state: AgentState): string | null {
  return paletteOf(id).glyphs ? STATE_GLYPH[state] : null;
}
