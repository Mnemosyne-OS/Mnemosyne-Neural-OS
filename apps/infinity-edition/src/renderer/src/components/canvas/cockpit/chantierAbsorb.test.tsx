// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chantierAbsorb.test.tsx — which cards the board never draws because the
 * Chantier carries them (doc 158 §4, §11). The pill that stood in for them is
 * gone: the chubi tell a waiting agent now (doc 265 §6, chubiSwarm.test.ts).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import CockpitHudLayer from './CockpitHudLayer';
import { absorbedByChantier } from './chantierAbsorb';
import { publishCards, pinCard, resetCockpitForTests, getCockpitState } from './cockpitStore';
import { sanitizeCard } from './cockpitModel';

const STATS = { files: 3, transcript: 'C:/t/s.jsonl' };

function card(extra: Record<string, unknown>) {
  const c = sanitizeCard({ id: 's', title: 'x', tone: 'live', ...extra });
  if (!c) throw new Error('card refused');
  return c;
}

beforeEach(() => { resetCockpitForTests(); localStorage.setItem('mnemo_lang', 'en'); });
afterEach(() => cleanup());

describe('absorbedByChantier', () => {
  it('takes a coding session: agent door, measured stats, nothing to press', () => {
    expect(absorbedByChantier('agent:s', card({ stats: STATS }))).toBe(true);
  });
  it('leaves every card that asks for a gesture the frise does not carry', () => {
    expect(absorbedByChantier('agent:hermes-run:1', card({ stats: STATS, actions: [{ id: 'once' }] }))).toBe(false);
    expect(absorbedByChantier('agent:s', card({ stats: STATS, deadlineAt: new Date().toISOString() }))).toBe(false);
    expect(absorbedByChantier('agent:herdr:1', card({ stats: STATS, replyable: true }))).toBe(false);
  });
  it('leaves what is not a measured coding session', () => {
    expect(absorbedByChantier('agent:hermes-run:1', card({}))).toBe(false);
    expect(absorbedByChantier('@mnemosyne-plugins/ariadne', card({ stats: STATS }))).toBe(false);
  });
});

describe('the HUD layer: coding-session cards are never drawn', () => {
  it('draws only the card that asks for a gesture, and keeps both pins', () => {
    publishCards('agent:coding', [{ id: 'coding', title: 'Coding session', tone: 'live', state: 'waiting', stats: STATS }], Date.now());
    publishCards('agent:hermes-run:1', [{ id: 'hermes-run:1', title: 'Hermes asks', tone: 'alert', actions: [{ id: 'once' }] }], Date.now());
    pinCard('agent:coding', 'coding', { level: 'hud', at: { x: 10, y: 10 } });
    pinCard('agent:hermes-run:1', 'hermes-run:1', { level: 'hud', at: { x: 10, y: 200 } });
    const { container } = render(<CockpitHudLayer hidden={false} />);
    expect(container.textContent).not.toContain('Coding session');
    expect(container.textContent).toContain('Hermes asks');
    // A drawing rule: the agent door still answers « pinned » and holds the flash.
    expect(Object.keys(getCockpitState().pins)).toHaveLength(2);
  });
});
