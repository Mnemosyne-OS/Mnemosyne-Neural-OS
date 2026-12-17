// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A reasoning model's scratchpad is never spoken (2026-11-04: LFM3, local, read
 * its English `<think>` aloud before a French answer). The microphone is stubbed,
 * the model streams through the preload's chunk channel, split mid-tag on purpose.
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
import { ORB_DRAIN_EVENT, ORB_SAID_EVENT, resetOrbSimForTests, setOrbQuiet } from './orbSimState';
import { assistantThought } from '../../../lib/assistantThinking';

const THOUGHT = 'We need to parse the user message. The user asks whether we hear them, so we answer warmly.';
const ANSWER = "Oui, je t'entends très bien. Qu'est-ce qui te ferait plaisir ce soir ?";

type Chunk = { text: string; done: boolean };
let chunkCb: ((c: Chunk) => void) | null = null;
let stream: string[] = [];
/** When set, the model streams only once the test calls it (the wait before the answer, watched). */
let held: { think: () => void; release: () => void } | null = null;
/** When set, every chunk is delivered to the turn before infer resolves (the streamed path). */
let streamFirst = false;

let drained = 0;
const onDrain = () => { drained += 1; };
let said: string[] = [];
const onSaid = (e: Event) => { said.push((e as CustomEvent<{ text: string }>).detail.text); };

function mount() {
  const onTurn = vi.fn();
  render(<VoiceAssistant open variant="inline" orbSize={120} onClose={() => {}} lang="fr" widgets={[]} onAction={() => {}} onTurn={onTurn} />);
  return onTurn;
}
async function say(text: string) {
  await waitFor(() => expect(mic.results.length).toBeGreaterThanOrEqual(1));
  setOrbQuiet(true);
  const before = drained;
  act(() => { mic.results[0]!(text, null); });
  await waitFor(() => expect(drained).toBeGreaterThan(before));
}

const originals = { infer: window.mnemo.model.infer, onChunk: window.mnemo.model.onChunk };

beforeEach(() => {
  mic.results = []; drained = 0; said = []; held = null; streamFirst = false;
  notePendingDetail(null, undefined);
  __resetGuideSession();
  localStorage.clear();
  window.addEventListener(ORB_DRAIN_EVENT, onDrain);
  window.addEventListener(ORB_SAID_EVENT, onSaid);
  window.mnemo.model.onChunk = vi.fn((cb: (c: Chunk) => void) => { chunkCb = cb; return () => { chunkCb = null; }; }) as never;
  window.mnemo.model.infer = vi.fn(async (req: { prefetchOnly?: boolean }) => {
    if (req.prefetchOnly) return { success: true };
    const send = () => {
      for (const text of stream) chunkCb?.({ text, done: false });
      chunkCb?.({ text: '', done: true });
    };
    const text = stream.join('');
    if (streamFirst) {
      // The chunks reach the live subscriber BEFORE infer resolves, as on the real stream:
      // otherwise the turn reads `chunks === 0` and takes `res.text` whole.
      send();
      return { success: true, text };
    }
    if (held) {
      const h = held;
      // `think` streams the first chunk only, `release` the rest and the end of the answer.
      return new Promise(resolve => {
        h.think = () => { chunkCb?.({ text: stream[0]!, done: false }); };
        h.release = () => { for (const c of stream.slice(1)) chunkCb?.({ text: c, done: false }); chunkCb?.({ text: '', done: true }); resolve({ success: true, text }); };
      });
    }
    setTimeout(send, 0);
    return { success: true, text };
  }) as never;
});
afterEach(() => {
  window.removeEventListener(ORB_DRAIN_EVENT, onDrain);
  window.removeEventListener(ORB_SAID_EVENT, onSaid);
  setOrbQuiet(false);
  resetOrbSimForTests();
  window.mnemo.model.infer = originals.infer;
  window.mnemo.model.onChunk = originals.onChunk;
});

describe('VoiceAssistant — a reasoning model on a spoken turn', () => {
  it('speaks and records the answer only, never the <think> block, even split mid-tag', async () => {
    const whole = `<think>${THOUGHT}</think>${ANSWER}`;
    // Cut inside the opening tag, inside the thought and inside the closing tag.
    stream = [whole.slice(0, 4), whole.slice(4, 40), whole.slice(40, THOUGHT.length + 10), whole.slice(THOUGHT.length + 10)];
    streamFirst = true;
    const onTurn = mount();
    await say("Est-ce que tu m'entends ?");
    await waitFor(() => expect(onTurn).toHaveBeenCalledWith(expect.objectContaining({ role: 'assistant', content: ANSWER })));
    await waitFor(() => expect(said.join(' ')).toContain('je t\'entends'));
    expect(said.join(' ')).not.toMatch(/parse|user|think/i);
  });

  it('records and speaks the answer after a lone </think> (no opening tag, LFM3 thinking off)', async () => {
    // Streamed in two steps, as the model does: the trace first, then the tag and the answer.
    // What streamed before the tag may already be spoken; the turn still records the answer only.
    stream = [THOUGHT, `</think>${ANSWER}`];
    held = { think: () => {}, release: () => {} };
    const onTurn = mount();
    await waitFor(() => expect(mic.results.length).toBeGreaterThanOrEqual(1));
    setOrbQuiet(true);
    const before = drained;
    act(() => { mic.results[0]!("Est-ce que tu m'entends ?", null); });
    await waitFor(() => expect(window.mnemo.model.infer).toHaveBeenCalled());
    act(() => { held!.think(); });
    await new Promise(r => setTimeout(r, 20));
    act(() => { held!.release(); });
    await waitFor(() => expect(onTurn).toHaveBeenCalledWith(expect.objectContaining({ role: 'assistant', content: ANSWER })));
    await waitFor(() => expect(drained).toBeGreaterThan(before));
    expect(said.join(' ')).toContain("je t'entends");
  });

  it('drops the unspoken tail of a trace when a lone </think> arrives', async () => {
    // No final period: this trace is still waiting in the sentence buffer when the tag lands.
    stream = ['The user greets us so we answer warmly', `</think>${ANSWER}`];
    held = { think: () => {}, release: () => {} };
    const onTurn = mount();
    await waitFor(() => expect(mic.results.length).toBeGreaterThanOrEqual(1));
    setOrbQuiet(true);
    act(() => { mic.results[0]!("Est-ce que tu m'entends ?", null); });
    await waitFor(() => expect(window.mnemo.model.infer).toHaveBeenCalled());
    act(() => { held!.think(); });
    await new Promise(r => setTimeout(r, 20));
    act(() => { held!.release(); });
    await waitFor(() => expect(onTurn).toHaveBeenCalledWith(expect.objectContaining({ role: 'assistant', content: ANSWER })));
    await waitFor(() => expect(said.join(' ')).toContain("je t'entends"));
    expect(said.join(' ')).not.toMatch(/warmly/);
  });

  it('never says nor records a lone </think> when the stream stops on it', async () => {
    stream = ['We need to parse the user message. The user asks whether we hear them.', '</think>'];
    streamFirst = true;
    const onTurn = mount();
    await say("Est-ce que tu m'entends ?");
    await new Promise(r => setTimeout(r, 50));
    expect(said.join(' ')).not.toMatch(/<\/?think/i);
    const recorded = onTurn.mock.calls.map(c => (c[0] as { role: string; content: string }))
      .filter(t => t.role === 'assistant').map(t => t.content).join(' ');
    expect(recorded).not.toMatch(/<\/?think|parse the user/i);
  });

  it('says text before an opening tag cut in two only once', async () => {
    stream = ['Voici la réponse. ', '<thin', 'k>une pensée', '</think>', ' Suite de la réponse.'];
    streamFirst = true;
    const onTurn = mount();
    await say("Est-ce que tu m'entends ?");
    await waitFor(() => expect(onTurn).toHaveBeenCalledWith(expect.objectContaining({ role: 'assistant' })));
    await waitFor(() => expect(said.join(' ')).toContain('Suite de la réponse'));
    expect(said.join(' ').match(/Voici la réponse/g)?.length).toBe(1);
  });

  it('leaves an answer without any block exactly as it was', async () => {
    stream = [ANSWER.slice(0, 20), ANSWER.slice(20)];
    const onTurn = mount();
    await say("Est-ce que tu m'entends ?");
    await waitFor(() => expect(onTurn).toHaveBeenCalledWith(expect.objectContaining({ role: 'assistant', content: ANSWER })));
  });

  it('the face searches her memory from the end of the sentence to the first spoken word, then stops (doc 180 §44)', async () => {
    stream = [`<think>${THOUGHT}`, `</think>${ANSWER}`];
    held = { think: () => {}, release: () => {} };
    const onTurn = mount();
    await waitFor(() => expect(mic.results.length).toBeGreaterThanOrEqual(1));
    setOrbQuiet(true);
    expect(assistantThought()).toBe(false);
    const before = drained;
    act(() => { mic.results[0]!("Est-ce que tu m'entends ?", null); });
    // The model has not answered yet: she thinks, as a recall.
    await waitFor(() => expect(window.mnemo.model.infer).toHaveBeenCalled());
    await waitFor(() => expect(assistantThought()).toBe('recall'));
    // The model is inside its `<think>`: nothing said yet, still thinking.
    act(() => { held!.think(); });
    await new Promise(r => setTimeout(r, 20));
    expect(said).toEqual([]);
    expect(assistantThought()).toBe('recall');
    // The answer comes: the first word spoken ends the thought.
    act(() => { held!.release(); });
    await waitFor(() => expect(onTurn).toHaveBeenCalledWith(expect.objectContaining({ role: 'assistant', content: ANSWER })));
    await waitFor(() => expect(drained).toBeGreaterThan(before));
    expect(said.join(' ')).toContain("je t'entends");
    expect(assistantThought()).toBe(false);
  });
});
