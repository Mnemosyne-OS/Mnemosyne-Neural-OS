// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The three layer rules of doc 158 §11 the suite once missed (verification
 * pass 080a9895: mutants M54, M55 and M56 of
 * docs/verifications/158_chantier.mutations.json survived without this file).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import CockpitHudLayer from './CockpitHudLayer';
import CockpitPlaneLayer from './CockpitPlaneLayer';
import { publishCards, pinCard, resetCockpitForTests } from './cockpitStore';
import { resetCockpitFieldsForTests } from './useCockpitFields';
import { resetCockpitPaletteForTests } from './useCockpitPalette';

const STATS = { files: 3, transcript: 'C:/t/s.jsonl' };

beforeEach(() => {
  resetCockpitForTests();
  resetCockpitFieldsForTests();
  resetCockpitPaletteForTests();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => cleanup());

describe('probe: the HUD when EVERY pinned card is a coding session', () => {
  it('draws nothing for the one that waits: the chubi tell it now (doc 265 §6), not a pill', () => {
    publishCards('agent:coding', [{ id: 'coding', title: 'Coding session', tone: 'live', state: 'waiting', stats: STATS }], Date.now());
    pinCard('agent:coding', 'coding', { level: 'hud', at: { x: 10, y: 10 } });
    const { container } = render(<CockpitHudLayer hidden={false} />);
    expect(container.textContent).toBe('');
  });

  it('draws no finished dock for a coding session that said done (the dock would fly to a card drawn nowhere)', () => {
    publishCards('agent:coding', [{ id: 'coding', title: 'Coding session', tone: 'live', state: 'done', stats: STATS }], Date.now());
    pinCard('agent:coding', 'coding', { level: 'hud', at: { x: 10, y: 10 }, byModule: true });
    const { container, queryByLabelText } = render(<CockpitHudLayer hidden={false} />);
    expect(container.textContent).not.toContain('Coding session');
    // The dock is a collapsed button « N finished: show the list » when it exists at all.
    expect(queryByLabelText(/finished: show the list/)).toBeNull();
    // A Hermes run that said done IS docked: the probe discriminates.
    cleanup();
    resetCockpitForTests();
    publishCards('agent:hermes-run:1', [{ id: 'hermes-run:1', title: 'Hermes done', tone: 'idle', state: 'done', actions: [{ id: 'once' }] }], Date.now());
    pinCard('agent:hermes-run:1', 'hermes-run:1', { level: 'hud', at: { x: 10, y: 10 }, byModule: true });
    const docked = render(<CockpitHudLayer hidden={false} />);
    expect(docked.queryByLabelText(/finished: show the list/)).not.toBeNull();
  });
});

describe('probe: the plane never draws a coding-session card', () => {
  it('a placed plane pin of a coding session is not drawn; a Hermes run at the same place is', () => {
    publishCards('agent:coding', [{ id: 'coding', title: 'Coding session', tone: 'live', state: 'working', stats: STATS }], Date.now());
    pinCard('agent:coding', 'coding', { level: 'plane', at: { x: 100, y: 100 } });
    publishCards('agent:hermes-run:1', [{ id: 'hermes-run:1', title: 'Hermes asks', tone: 'alert', actions: [{ id: 'once' }] }], Date.now());
    pinCard('agent:hermes-run:1', 'hermes-run:1', { level: 'plane', at: { x: 100, y: 400 } });
    const { container } = render(<CockpitPlaneLayer showCards />);
    expect(container.textContent).toContain('Hermes asks');
    expect(container.textContent).not.toContain('Coding session');
  });
});
