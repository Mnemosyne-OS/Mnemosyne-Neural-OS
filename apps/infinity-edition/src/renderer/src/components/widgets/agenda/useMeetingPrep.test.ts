// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The trigger of the meeting card (doc 154 lot 1).
 *
 * 🚨 It lives on the CANVAS: these tests mount the hook alone, with no Agenda
 * window anywhere, and the agenda file read by the store the way the canvas
 * reads it. One card per occurrence, also across a reload; retired at the end
 * of the meeting; nothing when the gear says « off ».
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { prepTick, settlePrep, useMeetingPrep, type PrepDeps } from './useMeetingPrep';
import { resetAgendaStore } from './agendaStore';
import { writePrepLeadMinutes } from './agendaPrefs';
import type { AgendaEvent } from './agendaShared';

const MIN = 60_000;
const t = (k: string) => k;

function seedAgenda(events: unknown[]): void {
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify({ events }) } as never);
}

function fakeDeps() {
  const publish = vi.fn(async (): Promise<'placed' | 'dismissed' | 'refused'> => 'placed');
  const retire = vi.fn();
  const deps = async (): Promise<PrepDeps> => ({ publish, retire });
  return { publish, retire, deps };
}

beforeEach(() => {
  localStorage.clear();
  resetAgendaStore();
  vi.clearAllMocks();
});

describe('prepTick', () => {
  const now = new Date(2026, 9, 15, 13, 50).getTime();
  const e: AgendaEvent = { id: 'a', title: 'Point', startAt: now + 5 * MIN, endAt: now + 35 * MIN, attendees: [{ email: 'a@x.io' }] };

  it('raises an occurrence once, then retires it at the end of the meeting', () => {
    const fired = new Map<string, number>();
    const live = new Map<string, number>();
    const pending = new Set<string>();
    const [due] = prepTick([e], now, 10, fired, live, pending).raise;
    expect(due?.key).toBe(`a@${e.startAt}`);
    // Pending while the publisher works: never raised twice meanwhile.
    expect(prepTick([e], now + 1000, 10, fired, live, pending).raise).toEqual([]);
    settlePrep(due!, 'placed', fired, live, pending);
    expect(prepTick([e], now + MIN, 10, fired, live, pending).raise).toEqual([]);
    expect(prepTick([e], now + 34 * MIN, 10, fired, live).retire).toEqual([]);
    expect(prepTick([e], now + 35 * MIN, 10, fired, live).retire).toEqual([`a@${e.startAt}`]);
  });

  it('« off » raises nothing', () => {
    expect(prepTick([e], now, null, new Map(), new Map()).raise).toEqual([]);
  });
});

describe('useMeetingPrep on the canvas', () => {
  it('🚨 publishes the card with NO Agenda window, from the file the store reads', async () => {
    seedAgenda([{ id: 'ev1', title: 'Point devis', startAt: Date.now() + 5 * MIN, attendees: [{ name: 'Marie', email: 'marie@acme.fr' }] }]);
    const { publish, deps } = fakeDeps();
    const { unmount } = renderHook(() => useMeetingPrep({ enabled: true, t, lang: 'fr', deps }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect((publish.mock.calls[0] as unknown as [{ event: { id: string } }])[0].event.id).toBe('ev1');
    unmount();
  });

  it('one card per occurrence, also across a reload of the canvas', async () => {
    seedAgenda([{ id: 'ev1', title: 'Point', startAt: Date.now() + 5 * MIN, meetUrl: 'https://meet.google.com/a-b-c' }]);
    const first = fakeDeps();
    const a = renderHook(() => useMeetingPrep({ enabled: true, t, lang: 'fr', deps: first.deps }));
    await waitFor(() => expect(first.publish).toHaveBeenCalledTimes(1));
    a.unmount();
    const second = fakeDeps();
    const b = renderHook(() => useMeetingPrep({ enabled: true, t, lang: 'fr', deps: second.deps }));
    await new Promise((r) => setTimeout(r, 30));
    expect(second.publish).not.toHaveBeenCalled();
    b.unmount();
  });

  it('a card raised before a reload is retired at the end of its meeting', async () => {
    localStorage.setItem('mnemo:agenda-prep-fired', JSON.stringify([{ key: 'old@1', end: Date.now() - 1000 }]));
    seedAgenda([]);
    const { retire, deps } = fakeDeps();
    const { unmount } = renderHook(() => useMeetingPrep({ enabled: true, t, lang: 'fr', deps }));
    await waitFor(() => expect(retire).toHaveBeenCalledWith('old@1'));
    expect(localStorage.getItem('mnemo:agenda-prep-fired')).toBe('[]');
    unmount();
  });

  it('switched off in the gear: no card', async () => {
    writePrepLeadMinutes(null);
    seedAgenda([{ id: 'ev1', title: 'Point', startAt: Date.now() + 5 * MIN, attendees: [{ email: 'a@x.io' }] }]);
    const { publish, deps } = fakeDeps();
    const { unmount } = renderHook(() => useMeetingPrep({ enabled: true, t, lang: 'fr', deps }));
    await new Promise((r) => setTimeout(r, 30));
    expect(publish).not.toHaveBeenCalled();
    unmount();
  });

  it('a secondary window raises nothing (one window raises the card)', async () => {
    seedAgenda([{ id: 'ev1', title: 'Point', startAt: Date.now() + 5 * MIN, attendees: [{ email: 'a@x.io' }] }]);
    const { publish, deps } = fakeDeps();
    const { unmount } = renderHook(() => useMeetingPrep({ enabled: false, t, lang: 'fr', deps }));
    await new Promise((r) => setTimeout(r, 30));
    expect(publish).not.toHaveBeenCalled();
    unmount();
  });
});

describe('a card that did not go up is tried again', () => {
  const now = new Date(2026, 9, 15, 13, 50).getTime();
  const e: AgendaEvent = { id: 'a', title: 'Point', startAt: now + 5 * MIN, attendees: [{ email: 'a@x.io' }] };

  it('🚨 refused by the store, or thrown: the occurrence is free again; dismissed by the human: final', () => {
    for (const outcome of ['refused', undefined] as const) {
      const fired = new Map<string, number>();
      const live = new Map<string, number>();
      const pending = new Set<string>();
      const [due] = prepTick([e], now, 10, fired, live, pending).raise;
      settlePrep(due!, outcome, fired, live, pending);
      expect(prepTick([e], now + MIN, 10, fired, live, pending).raise).toHaveLength(1);
    }
    const fired = new Map<string, number>();
    const pending = new Set<string>();
    const [due] = prepTick([e], now, 10, fired, new Map(), pending).raise;
    settlePrep(due!, 'dismissed', fired, new Map(), pending);
    expect(prepTick([e], now + MIN, 10, fired, new Map(), pending).raise).toEqual([]);
  });

  it('a publish that throws is published again after a remount', async () => {
    seedAgenda([{ id: 'ev1', title: 'Point devis', startAt: Date.now() + 5 * MIN, attendees: [{ email: 'a@x.io' }] }]);
    const failing = vi.fn(async (): Promise<'placed' | 'dismissed' | 'refused'> => { throw new Error('chunk failed'); });
    const a = renderHook(() => useMeetingPrep({ enabled: true, t, lang: 'fr', deps: async () => ({ publish: failing, retire: vi.fn() }) }));
    await waitFor(() => expect(failing).toHaveBeenCalledTimes(1));
    a.unmount();
    const { publish, deps } = fakeDeps();
    const b = renderHook(() => useMeetingPrep({ enabled: true, t, lang: 'fr', deps }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    b.unmount();
  });

  it('a remembered key whose meeting ended over a day ago is forgotten without loading the publisher', async () => {
    localStorage.setItem('mnemo:agenda-prep-fired', JSON.stringify([{ key: 'ancient@1', end: Date.now() - 2 * 86_400_000 }]));
    seedAgenda([]);
    const loader = vi.fn(async (): Promise<PrepDeps> => ({ publish: vi.fn(), retire: vi.fn() }));
    const { unmount } = renderHook(() => useMeetingPrep({ enabled: true, t, lang: 'fr', deps: loader }));
    await new Promise((r) => setTimeout(r, 30));
    expect(loader).not.toHaveBeenCalled();
    unmount();
  });
});
