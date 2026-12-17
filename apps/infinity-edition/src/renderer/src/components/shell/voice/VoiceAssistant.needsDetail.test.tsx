// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb asks for a missing detail and takes the answer back to the drive
 * (doc 149 §19.4), on the REAL session: the microphone is stubbed, the
 * sentences go through the real router, `orb:drive` is main's mock.
 *
 * Field 2026-10-13/15: « crée une nouvelle scène dans Jardin » with Vitrine
 * open came back from the chat as « dis "Irina, …" ». The pieces are pinned
 * one by one in orbDrive/orbDriveTurn/orbDriveRoute tests; this one exercises
 * the cable between them in VoiceAssistant.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, waitFor } from '@testing-library/react';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
// The loader measures an SVG path, which jsdom does not lay out.
vi.mock('../InfinityLoader', () => ({ default: () => null }));

/** Each time the session opens the microphone, the callback its next sentence goes to. */
const mic = { results: [] as Array<(text: string, wav: ArrayBuffer | null) => void> };
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => ({
    listening: false,
    start: async (_lang: string | undefined, onResult: (text: string, wav: ArrayBuffer | null) => void) => { mic.results.push(onResult); },
    stop: () => {},
  }),
}));

import { VoiceAssistant } from './VoiceAssistant';
import { notePendingDetail, pendingDetail } from './orbDriveRoute';
import { ORB_DRAIN_EVENT, resetOrbSimForTests, setOrbQuiet } from './orbSimState';

const REQUEST = 'crée une nouvelle scène dans Jardin';
const asked = { success: true, data: { ok: false, error: 'NEEDS_DETAIL', ask: 'Quelle pièce voulez-vous mettre en scène ?', detail: 'asked', apps: ['@mnemosyne-plugins/artisan-studio'], steps: [], planMs: 800, runMs: 0 } };
const done = { success: true, data: { ok: true, say: 'Scène du vase bleu créée.', apps: ['@mnemosyne-plugins/artisan-studio'], steps: [{ cartridgeId: '@mnemosyne-plugins/artisan-studio', action: 'createScene', ok: true, ms: 40 }], planMs: 900, runMs: 40 } };

function session(open: boolean, onTurn: (turn: unknown) => void) {
  return <VoiceAssistant open={open} variant="inline" orbSize={120} onClose={() => {}} lang="fr" widgets={[]} onAction={() => {}} onTurn={onTurn} />;
}
function mount() {
  const onTurn = vi.fn();
  render(session(true, onTurn));
  return onTurn;
}

/**
 * Says a sentence into the microphone and waits for the end of its turn. The
 * orb is quiet once the microphone opened: jsdom plays no audio, so a spoken
 * line would never end and the next sentence would be dropped as « still
 * speaking »; quiet, the line drains at once (orbSimState).
 */
let drained = 0;
const onDrain = () => { drained += 1; };
async function say(text: string, { drain = true } = {}) {
  await waitFor(() => expect(mic.results.length).toBeGreaterThanOrEqual(1));
  setOrbQuiet(true);
  const before = drained;
  act(() => { mic.results[0]!(text, null); });
  if (drain) await waitFor(() => expect(drained).toBeGreaterThan(before));
}

const drive = () => window.mnemo.orb.drive as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => { mic.results = []; drained = 0; notePendingDetail(null, undefined); window.addEventListener(ORB_DRAIN_EVENT, onDrain); });
afterEach(() => { window.removeEventListener(ORB_DRAIN_EVENT, onDrain); setOrbQuiet(false); resetOrbSimForTests(); drive().mockReset(); drive().mockResolvedValue({ success: true, data: { ok: false, error: 'NOT_DRIVABLE', apps: [], steps: [], planMs: 0, runMs: 0 } }); });

describe('VoiceAssistant — a gesture missing a detail (doc 149 §19.4)', () => {
  it('says the planner question, never hands it to the chat, and sends the answer back with the request', async () => {
    drive().mockResolvedValueOnce(asked).mockResolvedValueOnce(done);
    const onTurn = mount();
    await say(REQUEST);
    expect(onTurn).toHaveBeenCalledWith(expect.objectContaining({ role: 'assistant', content: 'Quelle pièce voulez-vous mettre en scène ?' }));
    expect(drive().mock.calls[0]![0]).not.toHaveProperty('answers');
    await say('le vase bleu');
    expect(drive()).toHaveBeenCalledTimes(2);
    expect(drive().mock.calls[1]![0]).toMatchObject({ text: REQUEST, answers: [{ ask: 'Quelle pièce voulez-vous mettre en scène ?', answer: 'le vase bleu' }] });
    expect(onTurn).toHaveBeenCalledWith(expect.objectContaining({ role: 'assistant', content: 'Scène du vase bleu créée.' }));
  });

  it('a question answered by something else is let go once the planner gives the sentence back', async () => {
    drive().mockResolvedValueOnce(asked)
      .mockResolvedValueOnce({ success: true, data: { ok: false, error: 'NO_STEPS', say: '', apps: [], steps: [], planMs: 700, runMs: 0 } });
    mount();
    await say(REQUEST);
    expect(pendingDetail()?.ask).toBe('Quelle pièce voulez-vous mettre en scène ?');
    // Sent as an answer (the planner decides), it ends NO_STEPS and goes on to the chat
    // (whose answer jsdom never finishes: the turn is not waited for).
    await say('quelle heure est-il', { drain: false });
    await waitFor(() => expect(drive()).toHaveBeenCalledTimes(2));
    expect(drive().mock.calls[1]![0]).toMatchObject({ text: REQUEST, answers: [{ answer: 'quelle heure est-il' }] });
    await waitFor(() => expect(pendingDetail()).toBeNull());
  });

  it('a sentence the router sends elsewhere lets the question go', async () => {
    drive().mockResolvedValueOnce(asked);
    mount();
    await say(REQUEST);
    expect(pendingDetail()).not.toBeNull();
    // A window command never reaches the drive: it does not answer « Quelle pièce ? ».
    await say('mets en plein écran');
    expect(drive()).toHaveBeenCalledTimes(1);
    expect(pendingDetail()).toBeNull();
  });

  it('a new opening of the orb starts with no question waiting', async () => {
    const onTurn = vi.fn();
    const view = render(session(true, onTurn));
    await waitFor(() => expect(mic.results.length).toBeGreaterThanOrEqual(1));
    notePendingDetail({ text: REQUEST, fromAsk: true }, { error: 'NEEDS_DETAIL', ask: 'Quelle pièce ?' });
    view.rerender(session(false, onTurn));
    expect(pendingDetail()).not.toBeNull();
    view.rerender(session(true, onTurn));
    expect(pendingDetail()).toBeNull();
  });

  it('a question that arrives after a tap was never said, so nothing waits for its answer', async () => {
    let answer: (r: unknown) => void = () => {};
    drive().mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const onTurn = vi.fn();
    const view = render(session(true, onTurn));
    await say(REQUEST, { drain: false });
    await waitFor(() => expect(drive()).toHaveBeenCalledTimes(1));
    // The orb thinks; the person taps it.
    act(() => { (view.container.querySelector('button[data-orb-anchor]') as HTMLButtonElement).click(); });
    await act(async () => { answer(asked); await Promise.resolve(); });
    await new Promise((r) => setTimeout(r, 20));
    expect(onTurn).not.toHaveBeenCalledWith(expect.objectContaining({ content: 'Quelle pièce voulez-vous mettre en scène ?' }));
    expect(pendingDetail()).toBeNull();
  });
});
