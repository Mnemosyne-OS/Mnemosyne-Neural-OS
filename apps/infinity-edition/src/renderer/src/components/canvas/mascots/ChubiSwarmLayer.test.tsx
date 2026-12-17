// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import ChubiSwarmLayer from './ChubiSwarmLayer';
import { publishCards, resetCockpitForTests } from '../cockpit/cockpitStore';
import { OPEN_DEV_WINDOW_EVENT } from '../../../lib/hubDeepLink';
import { MASCOT_RIGHTS_KEY, askMascotTest, resetMascotRights } from '../../../lib/mascotRights';
import { CHUBI_BAND_KEY, resetChubiBand, setBandMember } from '../../../lib/chubiBand';

// Records which look each drawn chubi wears.
const drawn = vi.hoisted(() => [] as string[]);
vi.mock('./chubiDraw', async (importOriginal) => {
  const real = await importOriginal<typeof import('./chubiDraw')>();
  return { ...real, drawChubi: (...args: Parameters<typeof real.drawChubi>) => { drawn.push(args[1].id); } };
});

const STATS = { files: 3, transcript: 'C:/t/s.jsonl' };

beforeEach(() => {
  resetCockpitForTests();
  window.localStorage.removeItem(MASCOT_RIGHTS_KEY);
  resetMascotRights();
  window.localStorage.removeItem(CHUBI_BAND_KEY);
  resetChubiBand();
  drawn.length = 0;
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => cleanup());

const chubi = () => [...document.querySelectorAll<HTMLElement>('[data-chubi]')];
const firstChubi = (): HTMLElement => {
  const el = chubi()[0];
  if (!el) throw new Error('no chubi on screen');
  return el;
};

describe('ChubiSwarmLayer', () => {
  it('sends one chubi for a conversation already waiting, and none for herdr or Hermes cards', () => {
    publishCards('agent:claude-1', [{ id: 'claude-1', title: 'Système OBD', tone: 'live', state: 'waiting', stats: STATS, declaredBy: 'agent-cockpit' }], Date.now());
    publishCards('agent:hermes-run:1', [{ id: 'hermes-run:1', title: 'Hermes asks', tone: 'alert', state: 'waiting', actions: [{ id: 'once' }] }], Date.now());
    render(<ChubiSwarmLayer />);
    expect(chubi()).toHaveLength(1);
    expect(firstChubi().getAttribute('data-chubi')).toContain('agent:claude-1');
    expect(screen.getByRole('button', { name: /Système OBD/ })).toBeTruthy();
  });

  it('a click says « seen » and opens nothing: no Chantier, no window', () => {
    publishCards('agent:claude-1', [{ id: 'claude-1', title: 'Système OBD', tone: 'live', state: 'waiting', stats: STATS, declaredBy: 'agent-cockpit' }], Date.now());
    const asked: string[] = [];
    const answer = (e: Event) => {
      const detail = (e as CustomEvent<{ id: string; outcome?: string }>).detail;
      asked.push(detail.id);
      detail.outcome = 'opened';
    };
    window.addEventListener(OPEN_DEV_WINDOW_EVENT, answer);
    render(<ChubiSwarmLayer />);
    expect(screen.getByRole('button', { name: /Système OBD: seen/ })).toBeTruthy();
    fireEvent.click(firstChubi());
    window.removeEventListener(OPEN_DEV_WINDOW_EVENT, answer);
    expect(asked).toEqual([]);
  });

  it('draws nothing while no agent asks and nothing works', () => {
    publishCards('agent:claude-1', [{ id: 'claude-1', title: 'Done', tone: 'idle', state: 'done', stats: STATS, declaredBy: 'agent-cockpit' }], Date.now());
    render(<ChubiSwarmLayer />);
    expect(screen.queryByTestId('chubi-swarm')).toBeNull();
  });

  it('« Try » sends a test band: three for a waiting agent', () => {
    render(<ChubiSwarmLayer />);
    act(() => askMascotTest('agent-waiting'));
    expect(chubi()).toHaveLength(3);
  });

  it("draws the chubi of the person's band, and a new band at once", () => {
    // Reduced motion paints in the effect itself: no animation frame to wait for.
    const still = (q: string) => ({ matches: q.includes('reduce'), media: q, onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false });
    const mm = vi.spyOn(window, 'matchMedia').mockImplementation(still as unknown as typeof window.matchMedia);
    setBandMember('chubi', false);
    setBandMember('chuba', false);
    setBandMember('random', false);
    publishCards('agent:claude-1', [{ id: 'claude-1', title: 'Système OBD', tone: 'live', state: 'waiting', stats: STATS, declaredBy: 'agent-cockpit' }], Date.now());
    render(<ChubiSwarmLayer />);
    expect(drawn.length).toBeGreaterThan(0);
    expect(new Set(drawn)).toEqual(new Set(['one']));
    drawn.length = 0;
    act(() => { setBandMember('chuba', true); setBandMember('one', false); });
    expect(new Set(drawn)).toEqual(new Set(['chuba']));
    mm.mockRestore();
  });
});
