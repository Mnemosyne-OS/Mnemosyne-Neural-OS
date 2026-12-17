// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceTurnStatus.test — the title bar never says « À l'écoute » while the orb
 * is loading (field, Tony, 2026-10-15).
 *
 * 🚨 The rule under test: « listening » comes from ONE fact (the listener live
 * while the orb is in its listening phase). Every other step — a model start,
 * the final transcription, a stage of the answer, a voice being made — names
 * what it waits on, with a clock, and a failed start is said.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  isOrbMic, isWarming, islandRoom, ISLAND_MIN_PX, noteVoiceStage, orbStep, publishVoiceStep, resetVoiceStatusForTests,
  shortModelName, trackWarmup, voiceIslandLine, waitForWarmup, voiceStatus, ORB_BARGE_IN_MIC, ORB_LISTEN_MIC,
  type OrbFacts, type VoiceStatus, type VoiceStep,
} from './voiceTurnStatus';

/** Keys and params, so a test reads WHICH sentence was chosen in any language. */
const t = (key: string, p?: Record<string, string | number>) =>
  p ? `${key}(${Object.values(p).join(',')})` : key;

const LISTENING = 'voiceAgent.island.listening';

const base: OrbFacts = {
  open: true, phase: 'idle', listening: false, transcribing: false, error: null,
  voiceLoading: false, voicePlaying: false,
  stt: { id: 'faster-whisper-large-v3-turbo', name: 'Whisper Large v3 Turbo' },
  tts: { id: 'xtts', name: 'XTTS-v2' },
  ttsWarming: false,
};
const step = (f: Partial<OrbFacts>) => orbStep({ ...base, ...f });
const status = (s: VoiceStep, since = 0, warmups: VoiceStatus['warmups'] = []): VoiceStatus => ({ step: s, since, warmups });
/** Lets a settled warm-up's `.then` run. */
const flush = () => new Promise<void>(r => setTimeout(r, 0));

beforeEach(() => resetVoiceStatusForTests());

describe('orbStep — the step comes from facts the orb already holds', () => {
  it('🚨 waiting for Whisper is never listening, even if the listener flag is already up', () => {
    // The flag can land one render before the phase flips: the phase decides.
    expect(step({ phase: 'loading' })).toEqual({ kind: 'waking', engine: 'stt', id: base.stt.id, name: base.stt.name });
    expect(step({ phase: 'loading', listening: true })?.kind).toBe('waking');
  });

  it('listening = the listener live AND the orb in its listening phase', () => {
    expect(step({ phase: 'listening', listening: true })).toEqual({ kind: 'listening' });
    expect(step({ phase: 'listening', listening: false })).toBeNull();
  });

  it('🚨 after the sentence, the final pass is « transcription » although the listener flag is still up', () => {
    // useConversationListen keeps `listening` true until cleanup, after the final text.
    expect(step({ phase: 'thinking', listening: true, transcribing: true })).toEqual({ kind: 'transcribing' });
    expect(step({ phase: 'thinking', listening: true })).toEqual({ kind: 'thinking' });
  });

  it('a voice being made (no audio yet) is voicing, audio playing is speaking', () => {
    expect(step({ phase: 'thinking', voiceLoading: true })).toEqual({ kind: 'voicing', id: 'xtts', name: 'XTTS-v2' });
    expect(step({ phase: 'speaking', voicePlaying: true })).toEqual({ kind: 'speaking' });
  });

  it('an error outranks everything', () => {
    expect(step({ phase: 'listening', listening: true, error: 'ENGINE_TIMEOUT' })).toEqual({ kind: 'error', message: 'ENGINE_TIMEOUT' });
  });

  it('🚨 while the voice engine starts, the orb waits and names it, never « À l’écoute » (Tony, 2026-10-18)', () => {
    expect(step({ phase: 'loading', ttsWarming: true })).toEqual({ kind: 'waking', engine: 'tts', id: 'xtts', name: 'XTTS-v2' });
    const line = voiceIslandLine(
      status({ kind: 'waking', engine: 'tts', id: 'xtts', name: 'XTTS-v2' }, 0,
        [{ engine: 'tts', id: 'xtts', name: 'XTTS-v2', since: 0, state: 'pending' }]),
      24_000, t, false);
    expect(line.tone).toBe('busy');
    expect(line.text).toContain('voiceAgent.island.loading(XTTS-v2)');
    expect(line.text).not.toContain(LISTENING);
  });

  it('closed or at rest, the orb shows nothing', () => {
    expect(step({ open: false, phase: 'listening', listening: true })).toBeNull();
    expect(step({ phase: 'idle' })).toBeNull();
  });
});

describe('the store', () => {
  it('a step that does not change keeps its clock', () => {
    publishVoiceStep('orb', { kind: 'transcribing' }, 1_000);
    publishVoiceStep('orb', { kind: 'transcribing' }, 5_000);
    expect(voiceStatus()?.since).toBe(1_000);
    publishVoiceStep('orb', { kind: 'thinking' }, 6_000);
    expect(voiceStatus()?.since).toBe(6_000);
  });

  it('🚨 a stage tick only refines a THINKING orb (the pause prefetch ticks while listening)', () => {
    publishVoiceStep('orb', { kind: 'listening' }, 0);
    noteVoiceStage({ stage: 'memory_search' }, 10);
    expect(voiceStatus()?.step).toEqual({ kind: 'listening' });
    publishVoiceStep('orb', { kind: 'thinking' }, 20);
    noteVoiceStage({ stage: 'embedding' }, 30);
    expect(voiceStatus()).toMatchObject({ step: { kind: 'thinking', stage: 'embedding' }, since: 30 });
    // The plain step derived again on the next render must not wipe the stage.
    publishVoiceStep('orb', { kind: 'thinking' }, 40);
    expect(voiceStatus()?.step).toMatchObject({ stage: 'embedding' });
  });

  it('an orb at rest does not erase the one that talks', () => {
    publishVoiceStep('chat', { kind: 'listening' }, 0);
    publishVoiceStep('overlay', null);
    expect(voiceStatus()?.step).toEqual({ kind: 'listening' });
    publishVoiceStep('chat', null);
    expect(voiceStatus()).toBeNull();
  });
});

describe('warm-ups — a model start, watched until it settles', () => {
  it('pending, then gone once it answers', async () => {
    let done!: (v: unknown) => void;
    trackWarmup('tts', 'xtts', 'XTTS-v2', new Promise(r => { done = r; }), 100);
    expect(isWarming('tts', 'xtts')).toBe(true);
    done({ success: true });
    await flush();
    expect(isWarming('tts', 'xtts')).toBe(false);
  });

  it('🚨 a refusal or a throw stays, as FAILED, with its reason', async () => {
    trackWarmup('tts', 'xtts', 'XTTS-v2', Promise.resolve({ success: false, error: 'LICENSE_REQUIRED' }));
    trackWarmup('stt', 'w', 'Whisper', Promise.reject(new Error('spawn UNKNOWN')));
    publishVoiceStep('orb', { kind: 'listening' });
    await flush();
    expect(voiceStatus()?.warmups.map(w => [w.id, w.state, w.error])).toEqual([
      ['xtts', 'failed', 'LICENSE_REQUIRED'], ['w', 'failed', 'spawn UNKNOWN'],
    ]);
  });

  it('a newer start of the same engine is not closed by the older one settling', async () => {
    let old!: (v: unknown) => void;
    trackWarmup('tts', 'xtts', 'XTTS-v2', new Promise(r => { old = r; }), 0);
    trackWarmup('tts', 'xtts', 'XTTS-v2', new Promise(() => {}), 50);
    old({ success: false, error: 'stale' });
    await flush();
    expect(voiceStatus()).toBeNull(); // no session: nothing shown, but the entry…
    publishVoiceStep('orb', { kind: 'thinking' });
    expect(voiceStatus()?.warmups).toEqual([expect.objectContaining({ state: 'pending', since: 50 })]);
  });

  it('a door the bridge does not have claims nothing', () => {
    trackWarmup('stt', 'w', 'Whisper', undefined);
    expect(isWarming('stt', 'w')).toBe(false);
  });
});

describe('waitForWarmup — the mic waits for the voice, bounded', () => {
  it('resolves when the start settles, done or failed', async () => {
    let done!: (v: unknown) => void;
    trackWarmup('tts', 'xtts', 'XTTS-v2', new Promise(r => { done = r; }));
    let settled = false;
    void waitForWarmup('tts', 'xtts', 60_000).then(() => { settled = true; });
    await flush();
    expect(settled).toBe(false);
    done({ success: true });
    await flush(); await flush();
    expect(settled).toBe(true);
  });

  it('resolves at once for an engine nobody warmed, and after the timeout for one that never settles', async () => {
    await waitForWarmup('tts', 'system', 60_000);
    trackWarmup('tts', 'xtts', 'XTTS-v2', new Promise(() => {}));
    let settled = false;
    void waitForWarmup('tts', 'xtts', 5).then(() => { settled = true; });
    await new Promise(r => setTimeout(r, 20));
    expect(settled).toBe(true);
  });
});

describe('voiceIslandLine — what the pill says', () => {
  const pendingXtts = { engine: 'tts' as const, id: 'xtts', name: 'XTTS-v2', since: 2_000, state: 'pending' as const };

  it('🚨 no step but listening ever says « listening », whatever mic is open', () => {
    const others: VoiceStep[] = [
      { kind: 'waking', engine: 'stt', id: 'w', name: 'Whisper' },
      { kind: 'transcribing' },
      { kind: 'thinking' },
      { kind: 'thinking', stage: 'memory_search' },
      { kind: 'voicing', id: 'xtts', name: 'XTTS-v2' },
      { kind: 'speaking' },
      { kind: 'error', message: 'boom' },
    ];
    for (const s of others) {
      for (const mic of [false, true]) {
        expect(voiceIslandLine(status(s, 0, [pendingXtts]), 10_000, t, mic).text, `${s.kind} mic=${mic}`).not.toContain(LISTENING);
      }
    }
    expect(voiceIslandLine(status({ kind: 'listening' }), 0, t, true).text).toBe(LISTENING);
  });

  it('a voice whose engine is still loading says WHICH loads, since the load began', () => {
    const line = voiceIslandLine(status({ kind: 'voicing', id: 'xtts', name: 'XTTS-v2' }, 40_000, [pendingXtts]), 47_000, t, false);
    // The clock is the load's (45 s), not the step's (7 s).
    expect(line.text).toBe('voiceAgent.island.loading(XTTS-v2) · 00:45');
    expect(line).toMatchObject({ tone: 'busy', ticking: true });
  });

  it('a warm engine makes the voice: « voicing », on the step clock', () => {
    const line = voiceIslandLine(status({ kind: 'voicing', id: 'xtts', name: 'XTTS-v2' }, 40_000), 43_000, t, false);
    expect(line.text).toBe('voiceAgent.island.voicing(XTTS-v2) · 00:03');
  });

  it('Whisper loading vs starting: only an asked, unsettled start is « loading »', () => {
    const waking: VoiceStep = { kind: 'waking', engine: 'stt', id: 'w', name: 'Whisper' };
    const warm = { engine: 'stt' as const, id: 'w', name: 'Whisper', since: 0, state: 'pending' as const };
    expect(voiceIslandLine(status(waking, 3_000, [warm]), 5_000, t, false).text).toBe('voiceAgent.island.loading(Whisper) · 00:05');
    expect(voiceIslandLine(status(waking, 3_000), 5_000, t, false).text).toBe('voiceAgent.island.starting(Whisper) · 00:02');
  });

  it('a stage of the answer says main\'s word for it, with its own clock', () => {
    expect(voiceIslandLine(status({ kind: 'thinking', stage: 'embedding' }, 1_000), 3_000, t, false).text)
      .toBe('VoiceAgent.stage.embedding · 00:02');
    expect(voiceIslandLine(status({ kind: 'thinking', stage: 'model_load', detail: 'qwen2' }, 0), 0, t, false).text)
      .toBe('VoiceAgent.stage.model_load · qwen2 · 00:00');
    // Theia's image search is a stage like the others (doc 31 §13.3).
    expect(voiceIslandLine(status({ kind: 'thinking', stage: 'image_search' }, 0), 8_000, t, false).text)
      .toBe('VoiceAgent.stage.image_search · 00:08');
    // 🪤 A stage this build does not know shows its raw id rather than vanishing.
    expect(voiceIslandLine(status({ kind: 'thinking', stage: 'a_stage_added_later' }, 0), 0, t, false).text)
      .toBe('A_stage_added_later · 00:00');
  });

  it('a load running BEHIND the step is said too, with its clock', () => {
    const line = voiceIslandLine(status({ kind: 'listening' }, 0, [pendingXtts]), 25_000, t, true);
    expect(line.text).toBe(`${LISTENING} · voiceAgent.island.loading(XTTS-v2) 00:23`);
    // Green, the person's turn, with the record dot for the open mic.
    expect(line).toMatchObject({ tone: 'listening', recording: true, ticking: true });
  });

  it('🚨 a failed start is said, with its reason in the tooltip, until audio proves the turn went on', () => {
    const failed = { engine: 'tts' as const, id: 'xtts', name: 'XTTS-v2', since: 0, state: 'failed' as const, error: 'LICENSE_REQUIRED' };
    const line = voiceIslandLine(status({ kind: 'voicing', id: 'xtts', name: 'XTTS-v2' }, 0, [failed]), 1_000, t, false);
    expect(line.text).toContain('voiceAgent.island.failed(XTTS-v2)');
    expect(line).toMatchObject({ tone: 'error', title: 'XTTS-v2: LICENSE_REQUIRED' });
    expect(voiceIslandLine(status({ kind: 'speaking' }, 0, [failed]), 0, t, false).text).toBe('voiceAgent.island.speaking');
  });

  it('speaking says the mic is open when the barge-in monitor holds it: the dot, not a red pill', () => {
    expect(voiceIslandLine(status({ kind: 'speaking' }), 0, t, true)).toMatchObject({ text: 'voiceAgent.island.speakingMic', tone: 'busy', recording: true, ticking: false });
    expect(voiceIslandLine(status({ kind: 'speaking' }), 0, t, false).recording).toBe(false);
  });

  it('🚨 red is for errors only: an open mic or a wait is never the error tone (field 2026-10-15)', () => {
    const steps: VoiceStep[] = [
      { kind: 'waking', engine: 'stt', id: 'w', name: 'Whisper' }, { kind: 'transcribing' },
      { kind: 'thinking', stage: 'embedding' }, { kind: 'voicing', id: 'xtts', name: 'XTTS-v2' }, { kind: 'speaking' },
    ];
    for (const st of steps) expect(voiceIslandLine(status(st, 0, [pendingXtts]), 0, t, true).tone, st.kind).toBe('busy');
    expect(voiceIslandLine(status({ kind: 'listening' }), 0, t, true).tone).toBe('listening');
  });

  it('green wins over a failed start: « speak now » must not be missed (the failure stays in the words)', () => {
    const failed = { engine: 'tts' as const, id: 'xtts', name: 'XTTS-v2', since: 0, state: 'failed' as const };
    const line = voiceIslandLine(status({ kind: 'listening' }, 0, [failed]), 0, t, true);
    expect(line.tone).toBe('listening');
    expect(line.text).toContain('voiceAgent.island.failed(XTTS-v2)');
  });

  it('an error is the line, in the error tone', () => {
    expect(voiceIslandLine(status({ kind: 'error', message: 'No engine' }), 0, t, false)).toMatchObject({ text: '⚠ No engine', tone: 'error' });
  });
});

describe('islandRoom — the pill stops short of the centred activity indicator', () => {
  it('room = the left edge of the indicator minus that of the pill, minus a gap', () => {
    expect(islandRoom(150, 700, 220)).toBe(538);
  });

  it('🎭 an indicator not laid out (zero width) is no limit, never a zero-wide pill', () => {
    expect(islandRoom(150, 0, 0)).toBeNull();
    expect(islandRoom(150, Number.NaN, 200)).toBeNull();
  });

  it('a bar too tight still keeps room for the record dot', () => {
    expect(islandRoom(150, 140, 220)).toBe(ISLAND_MIN_PX);
  });
});

describe('names and doors', () => {
  it('the orb owns two doors, nobody else\'s', () => {
    expect([ORB_LISTEN_MIC, ORB_BARGE_IN_MIC].every(isOrbMic)).toBe(true);
    expect(['dictation', 'recorder', 'chat recording'].some(isOrbMic)).toBe(false);
  });

  it('a catalogue label loses its star and its comment', () => {
    expect(shortModelName('Whisper Large v3 Turbo ★')).toBe('Whisper Large v3 Turbo');
    expect(shortModelName('XTTS-v2 (voice cloning)')).toBe('XTTS-v2');
    expect(shortModelName('Piper')).toBe('Piper');
  });
});
