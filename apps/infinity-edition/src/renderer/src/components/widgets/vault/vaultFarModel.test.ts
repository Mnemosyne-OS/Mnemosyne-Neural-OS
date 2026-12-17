// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * vaultFarModel.test.ts — what the vault window is ALLOWED to claim from afar.
 *
 * The rules here decide the retrieval scope the interface reports, so the tests
 * are mostly about the two ways of lying: calling a hand-tuned mix a preset,
 * and calling an absence a zero.
 */
import { describe, it, expect } from 'vitest';
import {
  attentionState, orderForFar, countText, selectorLabel, type VaultFarItem,
} from './vaultFarModel';

const BLUE = 'rgba(10, 132, 255, 1)';
const TEAL = 'rgba(0, 190, 220, 1)';

const ITEMS: VaultFarItem[] = [
  { id: 'dev', name: 'Dev', count: 1240, isApp: false, accent: BLUE },
  { id: 'perso', name: 'Perso', count: 0, isApp: false, accent: TEAL },
  { id: 'research', name: 'Research', count: null, isApp: false, accent: BLUE },
];

const ALL = { dev: 100, perso: 100, research: 100 };
const SOLO_PERSO = { dev: 0, perso: 100, research: 0 };
const MIX = { dev: 70, perso: 30, research: 100 };
const MUTED = { dev: 0, perso: 0, research: 0 };

describe('attentionState', () => {
  it('reads every vault at full attention as "all"', () => {
    expect(attentionState(ITEMS, ALL)).toEqual({ kind: 'all' });
  });

  it('treats a vault with no stored weight as untouched, not as muted', () => {
    // The Pad's default is 100. Reading a missing entry as 0 would report a
    // silenced board to anyone who has never opened the panel.
    expect(attentionState(ITEMS, {})).toEqual({ kind: 'all' });
    expect(attentionState(ITEMS, { dev: 0 })).toEqual({ kind: 'mixed' });
  });

  it('reads one vault answering and the rest silent as solo', () => {
    expect(attentionState(ITEMS, SOLO_PERSO)).toEqual({ kind: 'solo', id: 'perso' });
  });

  it('still calls it solo when the one vault sits below 100', () => {
    // 60/0/0 is still "only this one" — the dial's value is not the question.
    expect(attentionState(ITEMS, { dev: 0, perso: 60, research: 0 }))
      .toEqual({ kind: 'solo', id: 'perso' });
  });

  it('refuses to describe a hand-tuned mix as either preset', () => {
    // 🚨 Claiming "all vaults" while three of them sit at 30 would be the
    // interface lying about where the next answer comes from.
    expect(attentionState(ITEMS, MIX)).toEqual({ kind: 'mixed' });
    expect(attentionState(ITEMS, { dev: 100, perso: 100, research: 0 })).toEqual({ kind: 'mixed' });
  });

  it('has its own word for a board that is entirely muted', () => {
    expect(attentionState(ITEMS, MUTED)).toEqual({ kind: 'muted' });
  });

  it('says nothing when there is nothing to say', () => {
    expect(attentionState([], ALL)).toEqual({ kind: 'unknown' });
  });

  it('is unmoved by a weight for a vault that is not in the list', () => {
    // A stale entry from a deleted vault must not turn "all" into "mixed".
    expect(attentionState(ITEMS, { ...ALL, ghost: 0 })).toEqual({ kind: 'all' });
  });
});

describe('selectorLabel', () => {
  it('hands back the VAULT when one is answering — name and colour with it', () => {
    const label = selectorLabel({ kind: 'solo', id: 'perso' }, ITEMS, false);
    expect(label).toEqual({ kind: 'vault', vault: ITEMS[1] });
  });

  it('hands back a WORD for every state, so the badge cannot colour it', () => {
    // 🚨 The two cases are different shapes on purpose: a state is not a place,
    // and the render has no way to paint one in a vault's colour by accident.
    expect(selectorLabel({ kind: 'all' }, ITEMS, false)).toEqual({ kind: 'state', key: 'vaultWidget.far.all' });
    expect(selectorLabel({ kind: 'muted' }, ITEMS, false)).toEqual({ kind: 'state', key: 'vaultWidget.far.muted' });
    expect(selectorLabel({ kind: 'mixed' }, ITEMS, false)).toEqual({ kind: 'state', key: 'vaultWidget.far.mixed' });
  });

  it('says it is reading before it says anything about the vaults', () => {
    // Loading outranks everything: "no vault yet" for one poll is a lie the eye
    // believes.
    expect(selectorLabel({ kind: 'all' }, ITEMS, true)).toEqual({ kind: 'state', key: 'vaultWidget.far.loading' });
    expect(selectorLabel({ kind: 'unknown' }, [], true)).toEqual({ kind: 'state', key: 'vaultWidget.far.loading' });
  });

  it('says there is none once it has actually looked', () => {
    expect(selectorLabel({ kind: 'unknown' }, [], false)).toEqual({ kind: 'state', key: 'vaultWidget.emptyTitle' });
  });

  it('falls back to the honest word when solo names a vault that is gone', () => {
    // Deleted between the weights and the tree: an empty badge would be worse
    // than a word that is true.
    expect(selectorLabel({ kind: 'solo', id: 'ghost' }, ITEMS, false))
      .toEqual({ kind: 'state', key: 'vaultWidget.far.mixed' });
  });
});

describe('orderForFar', () => {
  it('keeps the vaults a human made above the ones an install made', () => {
    // The order must not depend on counts that arrive from a poll, or the menu
    // would rearrange itself under the cursor as the numbers land.
    const mixed: VaultFarItem[] = [
      { id: 'app1', name: 'MnemoReader', count: 5, isApp: true, accent: BLUE },
      { id: 'dev', name: 'Dev', count: 1, isApp: false, accent: BLUE },
      { id: 'app2', name: 'BMAD', count: null, isApp: true, accent: BLUE },
      { id: 'perso', name: 'Perso', count: 900, isApp: false, accent: TEAL },
    ];
    expect(orderForFar(mixed).map(i => i.id)).toEqual(['dev', 'perso', 'app1', 'app2']);
  });

  it('keeps the relative order inside each half', () => {
    expect(orderForFar(ITEMS).map(i => i.id)).toEqual(['dev', 'perso', 'research']);
  });

  it('does not mutate what it is handed', () => {
    const input = [...ITEMS];
    orderForFar(input);
    expect(input.map(i => i.id)).toEqual(['dev', 'perso', 'research']);
  });
});

describe('countText', () => {
  it('renders an unmeasured count as an absence, never as a zero', () => {
    // 🚨 At badge size a big confident 0 is the number nobody zooms in to check.
    expect(countText(null)).toBe('—');
  });

  it('still renders a real zero as zero', () => {
    expect(countText(0)).toBe('0');
    expect(countText(1240)).toBe('1240');
  });
});
