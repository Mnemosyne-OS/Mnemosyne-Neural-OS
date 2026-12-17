// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The wake listener's rules (doc 165 §4-7), with every fact faked: it holds the
 * microphone only when nothing stands in the way, yields to any other owner,
 * refuses a cloud transcription, confirms the name with the orb's own LOCAL
 * transcription, and hands the WHOLE sentence to the orb.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WakeListener, WAKE_CHUNK, type WakeListenerDeps, type WakeListenerState } from './wakeListener';

const flush = async (): Promise<void> => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

interface Harness {
  listener: WakeListener;
  deps: WakeListenerDeps;
  mics: string[];
  captures: Array<{ onSamples(s: Float32Array): void; onEnded(): void; stopped: boolean }>;
  states: WakeListenerState[];
  stt: { value: 'stream' | 'local' | 'cloud' | null };
  orbBusy: { value: boolean };
}

const clock = { now: 50_000 };

function harness(over: Partial<WakeListenerDeps> = {}): Harness {
  const mics: string[] = [];
  const captures: Harness['captures'] = [];
  const states: WakeListenerState[] = [];
  const stt = { value: 'local' as 'stream' | 'local' | 'cloud' | null };
  const orbBusy = { value: false };
  const deps: WakeListenerDeps = {
    api: {
      start: vi.fn(async () => ({ success: true, data: { names: ['irina'], missing: [] } })),
      stop: vi.fn(async () => ({ success: true })),
      set: vi.fn(async () => ({ success: true })),
      report: vi.fn(async () => ({ success: true })),
      pushAudio: vi.fn(),
    },
    openCapture: vi.fn(async (h) => {
      const c = { ...h, stopped: false };
      captures.push(c);
      mics.push('wake');
      return { stop: () => { c.stopped = true; mics.splice(mics.indexOf('wake'), 1); } };
    }),
    openMics: () => mics,
    orbBusy: () => orbBusy.value,
    resolveStt: vi.fn(async () => stt.value),
    transcribe: vi.fn(async () => 'Irina, ouvre l’agenda.'),
    opening: (t) => { const m = /^\s*(?:hé\s+)?irina\b[\s,.]*(.*)$/i.exec(t); return m ? { rest: m[1]! } : null; },
    handOff: vi.fn(),
    spokenAs: () => '',
    onState: (s) => states.push(s),
    now: () => clock.now,
    ...over,
  };
  return { listener: new WakeListener(deps), deps, mics, captures, states, stt, orbBusy };
}

async function listening(h: Harness): Promise<void> {
  h.listener.update({ enabled: true, installed: true, locked: false, stt: undefined });
  await flush();
}

beforeEach(() => { clock.now = 50_000; vi.spyOn(console, 'warn').mockImplementation(() => {}); });

describe('holding the microphone', () => {
  it('off: no engine, no microphone', async () => {
    const h = harness();
    h.listener.update({ enabled: false, installed: true });
    await flush();
    expect(h.deps.api.start).not.toHaveBeenCalled();
    expect(h.captures).toHaveLength(0);
  });

  it('on: starts the engine, THEN opens the microphone, and says it listens', async () => {
    const h = harness();
    await listening(h);
    expect(h.deps.api.start).toHaveBeenCalledTimes(1);
    expect(h.captures).toHaveLength(1);
    expect(h.listener.current.phase).toBe('listening');
    expect(h.listener.current.names).toEqual(['irina']);
  });

  it('🚨 rule 2: an orb that transcribes in the cloud keeps the microphone shut', async () => {
    const h = harness();
    h.stt.value = 'cloud';
    await listening(h);
    expect(h.captures).toHaveLength(0);
    expect(h.listener.current.block).toBe('cloudStt');
  });

  it('a refused engine start is named, and the microphone stays shut', async () => {
    const h = harness({ api: { ...harness().deps.api, start: vi.fn(async () => ({ success: false, error: 'MODEL_LOAD' })) } });
    await listening(h);
    expect(h.captures).toHaveLength(0);
    expect(h.listener.current).toMatchObject({ phase: 'failed', error: 'MODEL_LOAD' });
  });

  it('a name the engine does not know: no microphone, and the reason', async () => {
    const h = harness({ api: { ...harness().deps.api, start: vi.fn(async () => ({ success: true, data: { names: [], missing: ['mnemosyne'] } })) } });
    await listening(h);
    expect(h.captures).toHaveLength(0);
    expect(h.listener.current.block).toBe('noName');
    expect(h.listener.current.missing).toEqual(['mnemosyne']);
  });

  it('a microphone the system refuses is named (MIC_REFUSED), never « no microphone »', async () => {
    const h = harness({ openCapture: vi.fn(async () => { throw Object.assign(new Error('x'), { code: 'MIC_REFUSED' }); }) });
    await listening(h);
    expect(h.listener.current).toMatchObject({ phase: 'failed', error: 'MIC_REFUSED' });
  });
});

describe('yielding (doc 165 §7)', () => {
  it('another owner opens the microphone: the listener lets go of its own, and comes back after', async () => {
    const h = harness();
    await listening(h);
    h.mics.push('recorder');
    h.listener.tick();
    await flush();
    expect(h.captures[0]!.stopped).toBe(true);
    expect(h.listener.current.block).toBe('yielded');
    // A yield keeps the engine: only the switch going off releases it.
    expect(h.deps.api.stop).not.toHaveBeenCalled();
    h.mics.splice(h.mics.indexOf('recorder'), 1);
    h.listener.tick();
    await flush();
    expect(h.captures).toHaveLength(2);
    expect(h.listener.current.phase).toBe('listening');
  });

  it('the orb in a conversation (even speaking with no microphone) counts as an owner', async () => {
    const h = harness();
    await listening(h);
    h.orbBusy.value = true;
    h.listener.tick();
    await flush();
    expect(h.captures[0]!.stopped).toBe(true);
  });

  it('locked: lets go', async () => {
    const h = harness();
    await listening(h);
    h.listener.update({ locked: true });
    await flush();
    expect(h.captures[0]!.stopped).toBe(true);
    expect(h.listener.current.block).toBe('locked');
  });

  it('main refusing the start because a live dub holds the wake word is not an engine failure', async () => {
    const h = harness({
      api: {
        start: vi.fn(async () => ({ success: false, error: 'HELD' })),
        stop: vi.fn(async () => ({ success: true })),
        set: vi.fn(async () => ({ success: true })),
        report: vi.fn(async () => ({ success: true })),
        pushAudio: vi.fn(),
      },
    });
    await listening(h);
    expect(h.listener.current.phase).not.toBe('failed');
    expect(h.listener.current.error).toBeNull();
  });

  it('held by a live dub: lets go and says so, then listens again once let go', async () => {
    const h = harness();
    await listening(h);
    h.listener.update({ held: true });
    await flush();
    expect(h.captures[0]!.stopped).toBe(true);
    expect(h.listener.current.block).toBe('held');
    h.listener.update({ held: false });
    await flush();
    expect(h.listener.current.block).toBeNull();
  });

  it('the switch going off releases the engine too', async () => {
    const h = harness();
    await listening(h);
    h.listener.update({ enabled: false });
    await flush();
    expect(h.captures[0]!.stopped).toBe(true);
    expect(h.deps.api.stop).toHaveBeenCalled();
  });
});

describe('quiet while off (review, 2026-10-22)', () => {
  it('the one-second tick sends no IPC and tells nobody while the switch is off', async () => {
    const h = harness();
    h.listener.update({ enabled: false, installed: true });
    await flush();
    const told = h.states.length;
    for (let i = 0; i < 5; i++) h.listener.tick();
    await flush();
    expect(h.deps.api.stop).not.toHaveBeenCalled();
    expect(h.states.length).toBe(told);
  });

  it('turning off after a listen releases the engine ONCE', async () => {
    const h = harness();
    await listening(h);
    h.listener.update({ enabled: false });
    for (let i = 0; i < 5; i++) h.listener.tick();
    await flush();
    expect(h.deps.api.stop).toHaveBeenCalledTimes(1);
  });

  it('a start whose IPC throws is a named failure, never « starting » for ever', async () => {
    const h = harness({ api: { ...harness().deps.api, start: vi.fn(async () => { throw new Error('wake.start timed out'); }) } });
    await listening(h);
    expect(h.listener.current).toMatchObject({ phase: 'failed', error: 'START_FAILED' });
  });
});

describe('the sound', () => {
  it('goes to the engine in chunks of 256 ms, as 16-bit PCM', async () => {
    const h = harness();
    await listening(h);
    h.captures[0]!.onSamples(new Float32Array(WAKE_CHUNK + 100));
    expect(h.deps.api.pushAudio).toHaveBeenCalledTimes(1);
    expect((h.deps.api.pushAudio as ReturnType<typeof vi.fn>).mock.calls[0]![0].byteLength).toBe(WAKE_CHUNK * 2);
  });
});

describe('a wake (stage 3)', () => {
  async function woken(h: Harness): Promise<void> {
    await listening(h);
    h.captures[0]!.onSamples(new Float32Array(16000 * 3)); // 3 s in the ring
    h.listener.onEngine({ kind: 'wake', name: 'irina', start: 1000, end: 33000 });
    await flush();
  }

  it('transcribes EXACTLY the woken span, locally, and hands the whole sentence to the orb', async () => {
    const h = harness();
    await woken(h);
    const clip = (h.deps.transcribe as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Float32Array;
    expect(clip.length).toBe(32000);
    expect(h.deps.handOff).toHaveBeenCalledWith('Irina, ouvre l’agenda.');
    expect(h.deps.api.report).toHaveBeenCalledWith('confirmed');
    expect(h.listener.current.lastWake).toEqual({ at: 50_000, outcome: 'confirmed' });
  });

  it('the name alone opens the orb with nothing to say: it listens', async () => {
    const h = harness({ transcribe: vi.fn(async () => 'Irina.') });
    await woken(h);
    expect(h.deps.handOff).toHaveBeenCalledWith(undefined);
  });

  it('🚨 a sentence that does not open with the name: counted, and NOTHING handed on', async () => {
    const h = harness({ transcribe: vi.fn(async () => 'Marina est partie tôt.') });
    await woken(h);
    expect(h.deps.handOff).not.toHaveBeenCalled();
    expect(h.deps.api.report).toHaveBeenCalledWith('notFirst');
  });

  it('🚨 the orb moved to the cloud since: nothing is transcribed, nothing leaves', async () => {
    const h = harness();
    await listening(h);
    h.captures[0]!.onSamples(new Float32Array(16000 * 3));
    h.stt.value = 'cloud';
    h.listener.onEngine({ kind: 'wake', name: 'irina', start: 1000, end: 33000 });
    await flush();
    expect(h.deps.transcribe).not.toHaveBeenCalled();
    expect(h.deps.handOff).not.toHaveBeenCalled();
  });

  it('a span the ring no longer holds is not confirmed (never half a sentence)', async () => {
    const h = harness();
    await listening(h);
    h.captures[0]!.onSamples(new Float32Array(1000));
    h.listener.onEngine({ kind: 'wake', name: 'irina', start: 0, end: 5000 });
    await flush();
    expect(h.deps.transcribe).not.toHaveBeenCalled();
  });

  it('a transcription that fails is not a wake, and not a false wake either: it is said as unchecked', async () => {
    const h = harness({ transcribe: vi.fn(async () => { throw new Error('ENGINE_BUSY'); }) });
    await woken(h);
    expect(h.deps.handOff).not.toHaveBeenCalled();
    expect(h.deps.api.report).not.toHaveBeenCalled();
    expect(h.listener.current.lastWake?.outcome).toBe('unconfirmed');
  });

  it('a second wake while the first is being checked is ignored (one transcription at a time)', async () => {
    let finish: (t: string) => void = () => {};
    const h = harness({ transcribe: vi.fn(() => new Promise<string>(r => { finish = r; })) });
    await listening(h);
    h.captures[0]!.onSamples(new Float32Array(16000 * 3));
    h.listener.onEngine({ kind: 'wake', name: 'irina', start: 1000, end: 33000 });
    await flush();
    h.listener.onEngine({ kind: 'wake', name: 'irina', start: 1000, end: 33000 });
    await flush();
    expect(h.deps.transcribe).toHaveBeenCalledTimes(1);
    finish('Irina.');
    await flush();
  });

  it('🚨 after a yield, sample 0 is the NEW stream: the ring starts over with the engine', async () => {
    const h = harness();
    await listening(h);
    h.captures[0]!.onSamples(new Float32Array(16000 * 3)); // 3 s of silence before the yield
    h.mics.push('recorder');
    h.listener.tick();
    await flush();
    h.mics.splice(h.mics.indexOf('recorder'), 1);
    h.listener.tick();
    await flush();
    h.captures[1]!.onSamples(new Float32Array(16000).fill(0.5));
    h.listener.onEngine({ kind: 'wake', name: 'irina', start: 0, end: 16000 });
    await flush();
    const clip = (h.deps.transcribe as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Float32Array;
    expect(clip.length).toBe(16000);
    expect(clip.every(v => v === 0.5)).toBe(true);
  });
});

describe('starting', () => {
  it('a start that answers after the switch went off opens nothing', async () => {
    let answer: (r: { success: boolean; data?: { names: string[]; missing: string[] } }) => void = () => {};
    const h = harness({ api: { ...harness().deps.api, start: vi.fn(() => new Promise<{ success: boolean; data?: { names: string[]; missing: string[] } }>(r => { answer = r; })) } });
    h.listener.update({ enabled: true, installed: true, locked: false, stt: undefined });
    await flush();
    h.listener.update({ enabled: false });
    await flush();
    answer({ success: true, data: { names: ['irina'], missing: [] } });
    await flush();
    expect(h.captures).toHaveLength(0);
  });

  it('RELEASED (main stopped the engine while it booted) is not a failure: the next decision tries again', async () => {
    const start = vi.fn()
      .mockResolvedValueOnce({ success: false, error: 'RELEASED' })
      .mockResolvedValue({ success: true, data: { names: ['irina'], missing: [] } });
    const h = harness({ api: { ...harness().deps.api, start } });
    await listening(h);
    expect(h.listener.current.phase).not.toBe('failed');
    h.listener.tick();
    await flush();
    expect(h.captures).toHaveLength(1);
  });

  it('🚨 the orb moved to the cloud while listening: the microphone shuts at the next recheck', async () => {
    const h = harness();
    await listening(h);
    h.stt.value = 'cloud';
    clock.now += 31_000;
    h.listener.tick();
    await flush();
    h.listener.tick();
    await flush();
    expect(h.captures[0]!.stopped).toBe(true);
    expect(h.listener.current.block).toBe('cloudStt');
  });
});

describe('the engine and the lever', () => {
  it('an engine that dies is said, and the microphone shut, never restarted in silence', async () => {
    const h = harness();
    await listening(h);
    h.listener.onEngine({ kind: 'exited', detail: 'unloaded' });
    expect(h.captures[0]!.stopped).toBe(true);
    expect(h.listener.current).toMatchObject({ phase: 'failed', error: 'ENGINE_UNLOADED' });
  });

  it('the panic lever turns the wake word OFF and writes it (doc 165 §6)', async () => {
    const h = harness();
    await listening(h);
    h.listener.onMicsCut();
    expect(h.captures[0]!.stopped).toBe(true);
    expect(h.deps.api.set).toHaveBeenCalledWith({ enabled: false, spokenAs: '' });
    h.listener.tick();
    await flush();
    expect(h.captures).toHaveLength(1);
  });
});
