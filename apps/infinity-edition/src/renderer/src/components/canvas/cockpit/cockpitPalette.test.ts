// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * cockpitPalette.test.ts — the decisions a future reading will want to undo.
 *
 * The colour mapping is one Tony asked for out loud and it looks wrong at
 * first sight (red for "finished"), so it is pinned with its reason. The rest
 * guards the shape every palette has to keep, and the token slip that painted
 * the pill grey for two days.
 */
import { describe, it, expect } from 'vitest';
import {
  PALETTES, PALETTE_IDS, STATE_GLYPH, parsePaletteId, chipFor, inkFor, glyphFor, paletteOf,
  type PaletteId,
} from './cockpitPalette';
import { AGENT_STATES, type AgentState } from './cockpitModel';

describe('the default palette', () => {
  /**
   * The mapping the human asked for (field, 2026-09-08), pinned because it is
   * a DECISION and not an implementation detail: the pill answers "do I have
   * to go and look at this card?", so red is `done`, not failure. Anyone
   * reading the table for the first time will want to swap red and green
   * back; this test is why they should not.
   */
  it('is red for finished, green for running, orange for waiting on you', () => {
    expect(chipFor('default', 'done').text).toContain('danger');
    expect(chipFor('default', 'done').bg).toContain('danger');
    expect(chipFor('default', 'working').text).toContain('success');
    expect(chipFor('default', 'working').bg).toContain('success');
    expect(chipFor('default', 'waiting').text).toContain('warning');
    expect(chipFor('default', 'waiting').bg).toContain('warning');
  });

  it('tells "finished" and "stuck" apart without the word', () => {
    // Both are red — they are the same "stop" — so the only thing separating
    // them at plane zoom is the weight of the fill. `blocked` is the solid one.
    expect(chipFor('default', 'blocked').bg).toBe('var(--accent-danger)');
    expect(chipFor('default', 'blocked').bg).not.toBe(chipFor('default', 'done').bg);
    // On a solid fill the ink is the page colour; on the PANEL (the folded
    // header, the header dot) it has to be the red itself.
    expect(chipFor('default', 'blocked').text).toBe('var(--bg-void)');
    expect(inkFor('default', 'blocked')).not.toBe(chipFor('default', 'blocked').text);
  });

  it('draws no glyph, because nobody asked the default board to change', () => {
    // The shapes are an accessibility channel, not a redesign of a board the
    // human just called finished. They arrive WITH a palette that needs them.
    expect(PALETTES.default.glyphs).toBe(false);
    for (const st of AGENT_STATES) expect(glyphFor('default', st)).toBeNull();
  });
});

describe('every palette', () => {
  it('paints all five states, on the chip and on the panel', () => {
    for (const id of PALETTE_IDS) {
      for (const st of AGENT_STATES) {
        const chip = chipFor(id, st);
        expect(chip?.text, `${id}/${st} text`).toBeTruthy();
        expect(chip?.border, `${id}/${st} border`).toBeTruthy();
        expect(chip?.bg, `${id}/${st} bg`).toBeTruthy();
        expect(inkFor(id, st), `${id}/${st} ink`).toBeTruthy();
      }
    }
  });

  it('never paints a label in its own fill', () => {
    // 🎭 A chip whose ink equals its fill is a pill with nothing written on
    // it — the state would read as missing rather than as unreadable.
    for (const id of PALETTE_IDS) {
      for (const st of AGENT_STATES) {
        const chip = chipFor(id, st);
        expect(chip.text, `${id}/${st}`).not.toBe(chip.bg);
      }
    }
  });

  it('takes every colour from a bare token, never from a var() fallback', () => {
    /**
     * 🪤 The defect this whole file exists downstream of: the pill asked for
     * `var(--accent-success, …)`, a token `globals.css` never defines, so it
     * silently rendered its grey fallback for two days. A fallback in any of
     * these strings is the same accident waiting to happen again — a bare
     * token is checked by the undefined-token guard, a fallback hides from it.
     */
    for (const id of PALETTE_IDS) {
      for (const st of AGENT_STATES) {
        const chip = chipFor(id, st);
        for (const v of [chip.text, chip.bg, chip.border, inkFor(id, st)]) {
          expect(v, `${id}/${st}: ${v}`).not.toContain(',');
        }
      }
    }
  });

  it('separates the states an accessible palette exists to separate', () => {
    /**
     * ⚖️ The honest ceiling, asserted rather than claimed: with five states
     * and roughly two reliable hue poles, no palette separates all five by
     * colour. What each one must do is remove the collision IT is for, and
     * carry the glyph for the rest.
     */
    // Red-green: `working` must not be green any more.
    expect(chipFor('deuteranopia', 'working').text).not.toContain('success');
    expect(chipFor('deuteranopia', 'working').text).toContain('info');
    // Blue-yellow: neither blue nor amber may carry a state here.
    for (const st of AGENT_STATES) {
      const chip = chipFor('tritanopia', st);
      expect(chip.text, `tritanopia/${st}`).not.toContain('info');
      expect(chip.text, `tritanopia/${st}`).not.toContain('warning');
    }
    // No hue at all: the last resort must not smuggle one in.
    for (const st of AGENT_STATES) {
      const chip = chipFor('mono', st);
      for (const v of [chip.text, chip.bg, chip.border]) {
        for (const hue of ['success', 'warning', 'danger', 'info', 'violet']) {
          expect(v, `mono/${st}: ${v}`).not.toContain(hue);
        }
      }
    }
  });

  it('gives every accessible palette the second, non-hue channel', () => {
    for (const id of PALETTE_IDS) {
      if (id === 'default') continue;
      expect(PALETTES[id].glyphs, id).toBe(true);
      const seen = new Set(AGENT_STATES.map(st => glyphFor(id, st)));
      // One shape per state, all different: a shared glyph would put two
      // states back on hue alone, which is what the palette is here to avoid.
      expect(seen.size).toBe(AGENT_STATES.length);
    }
  });

  it('has a glyph for every state, and not an emoji', () => {
    for (const st of AGENT_STATES) {
      const g = STATE_GLYPH[st];
      expect(g, st).toBeTruthy();
      // 🪤 A missing emoji font renders a box, and a box is not a state.
      // Everything here is a single BMP character, no variation selector and
      // no surrogate pair.
      expect([...g].length, `${st}: ${g}`).toBe(1);
      expect(g.codePointAt(0)! <= 0xffff, `${st}: ${g}`).toBe(true);
    }
  });
});

describe('reading the stored choice', () => {
  it('falls back to the default, never to an accessible palette', () => {
    // 🎭 A corrupt value is an UNKNOWN, not a diagnosis: nobody must be handed
    // a board that looks like it is compensating for something they never said.
    expect(parsePaletteId(null)).toBe('default');
    expect(parsePaletteId('')).toBe('default');
    expect(parsePaletteId('deuteranopie')).toBe('default');
    expect(parsePaletteId('__proto__')).toBe('default');
    expect(parsePaletteId(JSON.stringify({ id: 'mono' }))).toBe('default');
  });

  it('keeps every id it advertises', () => {
    for (const id of PALETTE_IDS) expect(parsePaletteId(id)).toBe(id);
  });

  it('answers with the default for an id that is not one, rather than throwing', () => {
    // The card calls these on every paint; a bad value must degrade, not crash
    // the layer that draws the whole board.
    const bogus = 'nope' as PaletteId;
    expect(paletteOf(bogus)).toBe(PALETTES.default);
    expect(chipFor(bogus, 'done' as AgentState)).toEqual(chipFor('default', 'done'));
    expect(glyphFor(bogus, 'done' as AgentState)).toBeNull();
  });
});
