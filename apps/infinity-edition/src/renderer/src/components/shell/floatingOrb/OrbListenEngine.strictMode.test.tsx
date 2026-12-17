// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The continuous listen under the app's StrictMode (doc 31 §14.14, found by the
 * cold logic verifier). main.tsx renders the whole app under <React.StrictMode>:
 * in development React mounts every effect, runs its cleanup and mounts it
 * again. The engine said the listen « lost » in its unmount cleanup (§14.11),
 * and the board mounts the engine only once a listen is asked for, so that
 * simulated unmount fell during `starting`: every listen died the instant its
 * engine mounted. Main's journal of 2026-10-16: 8 presses, 8 « asked for » then
 * « stopped on its own: lost after 0 sentence(s) » within 5 to 150 ms, and no
 * stream ever started.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StrictMode } from 'react';
import { render, waitFor, act } from '@testing-library/react';

type OnResult = (text: string, wav: ArrayBuffer | null) => void;
type OnError = (e: string) => void;
const listen = {
  listening: false,
  calls: [] as Array<{ onResult: OnResult; onError: OnError }>,
  start: vi.fn(),
  stop: vi.fn(),
};
vi.mock('../voice/useConversationListen', () => ({
  useConversationListen: () => listen,
  resolveEngine: async () => 'stream',
}));
vi.mock('../../canvas/builtinApps/notesAgentHandlers', () => ({
  notesRoot: async () => '/w/notes',
  noteFileName: (s: string) => s,
}));
vi.mock('../../widgets/chat/micDevice', async (orig) => ({
  ...(await orig<typeof import('../../widgets/chat/micDevice')>()),
  openMics: () => [],
  subscribeMics: () => () => {},
}));

import OrbListenEngine from './OrbListenEngine';
import { orbListenState, requestOrbListen, resetOrbListenForTests, useOrbListenActive } from './orbListenStore';

/** The board's gate, as SpatialCanvas mounts the engine: only while a listen is asked for. */
function Gate() {
  const listening = useOrbListenActive();
  return listening ? <OrbListenEngine talking={false} /> : null;
}

let disk: Record<string, string> = {};

beforeEach(() => {
  resetOrbListenForTests();
  disk = {};
  listen.calls = [];
  listen.start.mockReset().mockImplementation(async (_lang: string, onResult: OnResult, onError: OnError) => { listen.calls.push({ onResult, onError }); });
  listen.stop.mockReset();
  vi.mocked(window.mnemo.dialog.writeFile).mockReset().mockImplementation(async (p: string, c: string) => { disk[p] = c; return { success: true }; });
  vi.mocked(window.mnemo.dialog.readFile).mockReset().mockImplementation(async (p: string) => (p in disk ? { success: true, content: disk[p] } : { success: false, error: 'File does not exist' }));
});

const outcome = () => {
  const s = orbListenState();
  return { phase: s.phase, error: s.error?.key ?? null, micOpened: listen.start.mock.calls.length };
};

describe('the listen engine mounted by the board\'s gate', () => {
  it('without StrictMode: the microphone opens, the listen is not lost', async () => {
    render(<Gate />);
    act(() => { requestOrbListen(); });
    await waitFor(() => expect(listen.start).toHaveBeenCalledTimes(1));
    expect(outcome()).toEqual({ phase: 'starting', error: null, micOpened: 1 });
  });

  it('under StrictMode (main.tsx): the same request reaches the microphone once, never declared lost', async () => {
    render(<StrictMode><Gate /></StrictMode>);
    act(() => { requestOrbListen(); });
    await waitFor(() => expect(listen.start).toHaveBeenCalledTimes(1));
    await new Promise(r => setTimeout(r, 30));
    expect(outcome()).toEqual({ phase: 'starting', error: null, micOpened: 1 });
  });

  it('a real unmount under StrictMode still says the listen lost (§14.11)', async () => {
    const view = render(<StrictMode><Gate /></StrictMode>);
    act(() => { requestOrbListen(); });
    await waitFor(() => expect(listen.start).toHaveBeenCalledTimes(1));
    view.unmount();
    await waitFor(() => expect(orbListenState().error?.key).toBe('lost'));
    expect(listen.stop).toHaveBeenCalled();
  });
});
