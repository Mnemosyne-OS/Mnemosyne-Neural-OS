// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * What the person says to the orb reaches the avatar's face (doc 180 §46: she
 * mirrors their tone faintly); an agent's simulated turn through the agent door
 * is not the person's words and reaches nothing. The microphone is stubbed, the
 * model answers at once.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, waitFor } from '@testing-library/react';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));

const mic = { results: [] as Array<(text: string, wav: ArrayBuffer | null) => void> };
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => ({
    listening: false,
    start: async (_lang: string | undefined, onResult: (text: string, wav: ArrayBuffer | null) => void) => { mic.results.push(onResult); },
    stop: () => {},
  }),
}));

import { VoiceAssistant } from './VoiceAssistant';
import { notePendingDetail } from './orbDriveRoute';
import { __resetGuideSession } from './guidedDoors';
import { beginOrbSim, ORB_DRAIN_EVENT, resetOrbSimForTests, setOrbQuiet } from './orbSimState';
import { __resetUserVoiceForTests, freshUserWords } from '../../../lib/userVoice';

const ANSWER = 'Avec plaisir, à bientôt.';
type Chunk = { text: string; done: boolean };
let chunkCb: ((c: Chunk) => void) | null = null;
let drained = 0;
const onDrain = () => { drained += 1; };
const originals = { infer: window.mnemo.model.infer, onChunk: window.mnemo.model.onChunk };

function mount() {
  const onTurn = vi.fn();
  render(<VoiceAssistant open variant="inline" orbSize={120} onClose={() => {}} lang="fr" widgets={[]} onAction={() => {}} onTurn={onTurn} />);
  return onTurn;
}
/** A sentence heard by the microphone, through to the end of the answer; `first` runs once the microphone is up. */
async function hear(text: string, first?: () => void) {
  await waitFor(() => expect(mic.results.length).toBeGreaterThanOrEqual(1));
  first?.();
  setOrbQuiet(true);
  const before = drained;
  act(() => { mic.results[0]!(text, null); });
  await waitFor(() => expect(drained).toBeGreaterThan(before));
}

beforeEach(() => {
  mic.results = []; drained = 0;
  notePendingDetail(null, undefined);
  __resetGuideSession();
  __resetUserVoiceForTests();
  localStorage.clear();
  window.addEventListener(ORB_DRAIN_EVENT, onDrain);
  window.mnemo.model.onChunk = vi.fn((cb: (c: Chunk) => void) => { chunkCb = cb; return () => { chunkCb = null; }; }) as never;
  window.mnemo.model.infer = vi.fn(async (req: { prefetchOnly?: boolean }) => {
    if (req.prefetchOnly) return { success: true };
    chunkCb?.({ text: ANSWER, done: false });
    chunkCb?.({ text: '', done: true });
    return { success: true, text: ANSWER };
  }) as never;
});
afterEach(() => {
  window.removeEventListener(ORB_DRAIN_EVENT, onDrain);
  setOrbQuiet(false);
  resetOrbSimForTests();
  __resetUserVoiceForTests();
  window.mnemo.model.infer = originals.infer;
  window.mnemo.model.onChunk = originals.onChunk;
});

describe('VoiceAssistant — their words reach the face', () => {
  it('what the person says to the orb is handed to the face', async () => {
    mount();
    await hear('Merci, c’est parfait');
    expect(freshUserWords()?.text).toBe('Merci, c’est parfait');
  });

  it('an agent’s simulated turn is not the person’s words: the face gets nothing', async () => {
    mount();
    // The agent door drives the turn once the orb listens (a silent simulation never starts the microphone).
    await hear('Merci, c’est parfait', () => beginOrbSim(true));
    expect(freshUserWords()).toBeNull();
  });
});
