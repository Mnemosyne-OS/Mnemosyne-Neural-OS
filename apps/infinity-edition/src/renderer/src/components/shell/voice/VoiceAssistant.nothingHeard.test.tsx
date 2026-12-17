// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb gives up listening without one sentence since it was started.
 * Field 2026-10-17: a microphone sending silence, Whisper writing
 * « Sous-titrage ST' 501 » fifty times, and the orb never said a word → it
 * says « I hear nothing, check your mic ».
 * Field 2026-10-22: Tony kept quiet and the orb told him to check his mic,
 * three times on screen → it says so only when the microphone carried no
 * sound at all, and once.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, waitFor } from '@testing-library/react';
import type { ListenLevel } from './useConversationListen';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
// The loader measures an SVG path, which jsdom does not lay out.
vi.mock('../InfinityLoader', () => ({ default: () => null }));

/** Each time the session opens the microphone: where its sentence and its refusal go. */
const mic = {
  results: [] as Array<(text: string, wav: ArrayBuffer | null) => void>,
  errors: [] as Array<(code: string, level?: ListenLevel) => void>,
};
vi.mock('./useConversationListen', async (importOriginal) => {
  const real = await importOriginal<typeof import('./useConversationListen')>();
  return {
    ...real,
    useConversationListen: () => ({
      listening: false,
      start: async (_lang: string | undefined, onResult: (text: string, wav: ArrayBuffer | null) => void, onError: (code: string, level?: ListenLevel) => void) => {
        mic.results.push(onResult); mic.errors.push(onError);
      },
      stop: () => {},
    }),
  };
});

import { VoiceAssistant } from './VoiceAssistant';
import { ORB_DRAIN_EVENT, resetOrbSimForTests, setOrbQuiet } from './orbSimState';

const WARNING = /Check your microphone|Vérifie ton micro/g;
const note = () => window.mnemo.logs.note as unknown as ReturnType<typeof vi.fn>;
const warned = () => note().mock.calls.some(([line]) => String(line).includes('told to check the mic'));
const restedQuietly = () => note().mock.calls.some(([line]) => String(line).includes('rest, unannounced'));

/** A mic that sends zeros, and one in a room where nobody speaks. */
const DEAD: ListenLevel = { peakRms: 0, stalled: false };
const ROOM: ListenLevel = { peakRms: 0.004, stalled: false };

function mount() {
  return render(<VoiceAssistant open variant="inline" orbSize={120} onClose={() => {}} lang="fr" widgets={[]} onAction={() => {}} />);
}

/** The listen opened `n` times so far ends on silence, with what the mic carried. */
async function silence(n: number, level: ListenLevel | undefined) {
  await waitFor(() => expect(mic.errors.length).toBe(n));
  act(() => { mic.errors[n - 1]!('no-speech', level); });
}

let drained = 0;
const onDrain = () => { drained += 1; };
beforeEach(() => { mic.results = []; mic.errors = []; drained = 0; note().mockClear(); window.addEventListener(ORB_DRAIN_EVENT, onDrain); });
afterEach(() => { window.removeEventListener(ORB_DRAIN_EVENT, onDrain); setOrbQuiet(false); resetOrbSimForTests(); });

describe('VoiceAssistant — nothing heard since the orb was started', () => {
  it('three listens of a mic that sends no sound: the orb says to check the microphone, once on screen', async () => {
    const view = mount();
    await silence(1, DEAD);
    await silence(2, { peakRms: null, stalled: true });
    expect(warned()).toBe(false);
    await silence(3, DEAD);
    await waitFor(() => expect(warned()).toBe(true));
    await waitFor(() => expect(view.container.textContent?.match(WARNING)?.length).toBe(1));
    // It rests: no fourth listen is opened behind the warning.
    expect(mic.errors.length).toBe(3);
  });

  it('🚨 a person who keeps quiet in a real room: the orb rests without blaming the microphone', async () => {
    const view = mount();
    await silence(1, ROOM);
    await silence(2, ROOM);
    await silence(3, ROOM);
    await waitFor(() => expect(restedQuietly()).toBe(true));
    expect(warned()).toBe(false);
    expect(view.container.textContent).not.toMatch(WARNING);
  });

  it('one listen that carried sound is enough: the mic is alive, whatever the others did', async () => {
    const view = mount();
    await silence(1, DEAD);
    await silence(2, ROOM);
    await silence(3, DEAD);
    await waitFor(() => expect(restedQuietly()).toBe(true));
    expect(view.container.textContent).not.toMatch(WARNING);
  });

  it('a level nobody read proves nothing: no warning', async () => {
    const view = mount();
    await silence(1, undefined);
    await silence(2, undefined);
    await silence(3, undefined);
    await waitFor(() => expect(restedQuietly()).toBe(true));
    expect(warned()).toBe(false);
    expect(view.container.textContent).not.toMatch(WARNING);
  });

  it('a sentence heard earlier: the same silence ends at rest without the warning', async () => {
    const view = mount();
    await waitFor(() => expect(mic.results.length).toBe(1));
    // jsdom plays no audio: quiet, the turn drains at once.
    setOrbQuiet(true);
    act(() => { mic.results[0]!('mets en plein écran', null); });
    await waitFor(() => expect(drained).toBeGreaterThan(0));
    setOrbQuiet(false);
    // The silent chain after it (the listen's refusal is the session's one onErr).
    const refuse = mic.errors[0]!;
    for (let i = 0; i < 3; i++) act(() => { refuse('no-speech', DEAD); });
    await new Promise((r) => setTimeout(r, 50));
    expect(warned()).toBe(false);
    expect(view.container.textContent).not.toMatch(WARNING);
  });
});
