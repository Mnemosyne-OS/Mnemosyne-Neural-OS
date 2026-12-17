// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useVoiceForge, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted main (every `window.mnemo.tts`
 * answer the studio reads: status, jobs, takes, keeps, install, cancel,
 * release, progress pushes), plays its steps (gestures, pushed progress, held
 * answers released late, an unmount mid-flight) and records, after every
 * step: the state the hook exposes, what the gesture returned, which returned
 * functions changed identity, and the journal of every side effect in order
 * (each bridge call with its arguments and deadline, the player's calls, the
 * owner told of a kept voice, console warnings).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

type Answer = unknown | { throws: unknown } | 'hold';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
  held: {} as Record<string, Array<() => void>>,
  progress: null as null | ((e: unknown) => void),
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

/** Answers one call from the script: a value, a throw, or held until released. */
function answer(channel: string): Promise<unknown> {
  const list = h.answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a === 'hold') {
    return new Promise((resolve, reject) => {
      (h.held[channel] ??= []).push(() => {
        const next = (h.answers[`${channel}:released`] ?? [{ success: true }]).shift() as Answer;
        if (next && typeof next === 'object' && 'throws' in next) reject((next as { throws: unknown }).throws);
        else resolve(next);
      });
    });
  }
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

vi.mock('../../../lib/ipcTimeout', () => ({
  withIpcTimeout: (p: Promise<unknown>, label: string, ms: number) => { rec('withIpcTimeout', label, ms); return p; },
}));
vi.mock('./forgeAudio', () => ({
  wavPeaks: (b64: string, bars: number) => { rec('wavPeaks', b64, bars); return new Float32Array([b64.length, 0.5]); },
  ForgePlayer: class {
    #onPlaying: (id: string | null) => void;
    constructor(onPlaying: (id: string | null) => void) { rec('ForgePlayer.new'); this.#onPlaying = onPlaying; }
    play(id: string, b64: string): Promise<void> {
      rec('player.play', id, b64);
      this.#onPlaying(id);
      return answer('play') as Promise<void>;
    }
    stop(): void { rec('player.stop'); this.#onPlaying(null); }
    revive(): void { rec('player.revive'); }
    dispose(): void { rec('player.dispose'); }
    progress(): number | null { return null; }
  },
}));

import { useVoiceForge, type VoiceForge } from './useVoiceForge';

function bridge(): Record<string, unknown> {
  const call = (channel: string) => (...args: unknown[]) => {
    rec(`tts.${channel}`, ...args);
    return answer(channel);
  };
  return {
    designStatus: call('designStatus'),
    localJobs: call('localJobs'),
    designTake: call('designTake'),
    designKeep: call('designKeep'),
    designRelease: call('designRelease'),
    localDownload: call('localDownload'),
    localCancel: call('localCancel'),
    onLocalProgress: (fn: (e: unknown) => void) => {
      rec('onLocalProgress.subscribe');
      h.progress = fn;
      return () => { rec('onLocalProgress.unsubscribe'); h.progress = null; };
    },
  };
}

// ── The script ────────────────────────────────────────────────────────────────
const READY = { success: true, data: { engine: true, model: true, resident: null } };
const NO_JOBS = { success: true, data: { jobs: [] } };
const takeOf = (id: string, instruct = 'female warm') => ({ success: true, data: { id, wavBase64: `wav-${id}`, seconds: 7.5, ms: 900, seed: id.length, cold: false, instruct } });
const voice = (label: string) => ({ success: true, data: { name: label.toLowerCase(), label, lang: 'fr', instruct: 'x', traits: [], free: '', seed: 1, seconds: 7.5, at: '2026-12-11T09:00:00.000Z', favorite: false } });
const REQ = { traits: ['gender.female'], free: '', lang: 'fr' };
const REQ_EN = { traits: ['gender.male'], free: 'deep', lang: 'en' };

type Step =
  | { label: string; run: (r: VoiceForge) => unknown }
  | { label: string; unmount: true };
interface Scenario {
  name: string;
  set?: () => void;
  /** Mount without an `onKept`. */
  noOwner?: boolean;
  steps: Step[];
}
const S = (label: string, run: (r: VoiceForge) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const pushProgress = (label: string, e: unknown): Step => S(label, () => { h.progress?.(e); });
const forge = (label: string, req = REQ, hint?: string): Step => S(label, r => (hint === undefined ? r.forge(req) : r.forge(req, hint)));

const SCENARIOS: Scenario[] = [
  { name: 'mount: ready', steps: [S('look', () => {})] },
  { name: 'mount: an install of the talker in flight', set: () => { h.answers['localJobs'] = [{ success: true, data: { jobs: [{ key: 'other', pct: 9 }, { key: 'qwen3-design', pct: 40 }] } }]; }, steps: [S('look', () => {})] },
  { name: 'mount: jobs answered with no data', set: () => { h.answers['localJobs'] = [{ success: false }]; }, steps: [S('look', () => {})] },
  { name: 'mount: status refused with a reason', set: () => { h.answers['designStatus'] = [{ success: false, error: 'NO_PY' }]; }, steps: [S('look', () => {})] },
  { name: 'mount: status refused with no reason', set: () => { h.answers['designStatus'] = [{ success: true }]; }, steps: [S('look', () => {})] },
  { name: 'mount: no engine', set: () => { h.answers['designStatus'] = [{ success: true, data: { engine: false, model: true } }]; }, steps: [S('look', () => {})] },
  { name: 'mount: no model', set: () => { h.answers['designStatus'] = [{ success: true, data: { engine: true, model: false } }]; }, steps: [S('look', () => {})] },
  { name: 'mount: status times out', set: () => { h.answers['designStatus'] = [{ throws: new Error('tts:designStatus timed out after 15000ms') }]; }, steps: [S('look', () => {})] },
  { name: 'mount: jobs throw a string', set: () => { h.answers['localJobs'] = [{ throws: 'raw failure' }]; }, steps: [S('look', () => {})] },
  { name: 'mount: jobs throw nothing', set: () => { h.answers['localJobs'] = [{ throws: null }]; }, steps: [S('look', () => {})] },
  {
    name: 'unmounted before the status answers, then it answers',
    set: () => { h.answers['designStatus'] = ['hold']; h.answers['designStatus:released'] = [READY]; },
    steps: [UNMOUNT, release('designStatus')],
  },
  {
    name: 'unmounted before the status throws',
    set: () => { h.answers['designStatus'] = ['hold']; h.answers['designStatus:released'] = [{ throws: new Error('late') }]; },
    steps: [UNMOUNT, release('designStatus')],
  },
  {
    name: 'the release refused on the way out',
    set: () => { h.answers['designRelease'] = [{ throws: new Error('gone') }]; },
    steps: [UNMOUNT],
  },
  {
    name: 'install progress pushed: another engine, no data, no number, a number, after unmount',
    steps: [
      pushProgress('other engine', { engine: 'kokoro', data: { progress: 10 } }),
      pushProgress('no data', { engine: 'qwen3-design', data: null }),
      pushProgress('not a number', { engine: 'qwen3-design', data: { progress: '50' } }),
      pushProgress('a number', { engine: 'qwen3-design', data: { progress: 55 } }),
      pushProgress('zero', { engine: 'qwen3-design', data: { progress: 0 } }),
    ],
  },
  {
    name: 'install progress pushed after unmount',
    steps: [UNMOUNT, pushProgress('late', { engine: 'qwen3-design', data: { progress: 70 } })],
  },
  {
    name: 'install: done, then refused with and without a reason, then thrown',
    set: () => {
      h.answers['localDownload'] = [{ success: true }, { success: false, error: 'DISK_FULL' }, { success: false }, { throws: new Error('timed out') }];
      h.answers['designStatus'] = [{ success: true, data: { engine: true, model: false } }, READY];
    },
    steps: [S('install', r => r.install()), S('install refused', r => r.install()), S('install refused, silent', r => r.install()), S('install throws', r => r.install())],
  },
  {
    name: 'install: answered after unmount',
    set: () => { h.answers['localDownload'] = ['hold']; h.answers['localDownload:released'] = [{ success: true }]; },
    steps: [S('install', r => r.install()), UNMOUNT, release('localDownload')],
  },
  {
    name: 'install: thrown after unmount',
    set: () => { h.answers['localDownload'] = ['hold']; h.answers['localDownload:released'] = [{ throws: new Error('late') }]; },
    steps: [S('install', r => r.install()), UNMOUNT, release('localDownload')],
  },
  {
    name: 'cancel install: answered, then refused',
    set: () => { h.answers['localCancel'] = [{ success: true }, { throws: new Error('no job') }]; },
    steps: [S('cancel', r => r.cancelInstall()), S('cancel throws', r => r.cancelInstall())],
  },
  {
    name: 'forge: a full run, a hint, then a second run with no hint',
    set: () => { h.answers['designTake'] = [takeOf('a'), takeOf('b'), takeOf('c', 'second'), takeOf('d'), takeOf('e'), takeOf('f')]; },
    steps: [forge('forge', REQ, 'Femme Chaleureux'), forge('forge again', REQ_EN)],
  },
  {
    name: 'forge: a take refused with a reason midway, then without',
    set: () => { h.answers['designTake'] = [takeOf('a'), { success: false, error: 'QWEN3_DESIGN_ABSENT' }, { success: true }]; },
    steps: [forge('forge'), forge('forge again')],
  },
  {
    name: 'forge: a take that throws, then one that times out',
    set: () => { h.answers['designTake'] = [{ throws: 'raw' }, takeOf('a'), { throws: new Error('tts:designTake timeout') }]; },
    steps: [forge('forge'), forge('forge again')],
  },
  {
    name: 'forge: a second press while a run is in flight is ignored, and gestures meanwhile',
    set: () => { h.answers['designTake'] = ['hold', takeOf('b'), takeOf('c')]; h.answers['designTake:released'] = [takeOf('a')]; },
    steps: [forge('forge'), forge('forge again while running'), S('play a not landed yet', r => r.play('a')), release('designTake'), forge('forge once done')],
  },
  {
    name: 'forge: unmounted mid-run, the take lands after',
    set: () => { h.answers['designTake'] = [takeOf('a'), 'hold']; h.answers['designTake:released'] = [takeOf('b')]; },
    steps: [forge('forge'), UNMOUNT, release('designTake')],
  },
  {
    name: 'forge: unmounted mid-run, the take throws after',
    set: () => { h.answers['designTake'] = ['hold']; h.answers['designTake:released'] = [{ throws: new Error('late') }]; },
    steps: [forge('forge'), UNMOUNT, release('designTake')],
  },
  {
    name: 'forge: the chosen take is pinned, the oldest leave past twelve, a kept take is not pinned',
    set: () => {
      h.answers['designTake'] = 'abcdefghijklmnopqrstu'.split('').map((id) => takeOf(id));
      h.answers['designKeep'] = [voice('Kept')];
    },
    steps: [
      forge('run 1'), S('choose b', r => r.choose('b')),
      forge('run 2'), forge('run 3'), forge('run 4'), forge('run 5'),
      S('keep b', r => r.keep('Kept')),
      forge('run 6'),
      S('choose a gone take', r => r.choose('zz')),
      forge('run 7'),
    ],
  },
  {
    name: 'play: an unknown take, a known one, one that fails, after unmount',
    set: () => { h.answers['designTake'] = [takeOf('a'), takeOf('b'), takeOf('c')]; h.answers['play'] = [undefined, { throws: new Error('decode') }, 'hold']; h.answers['play:released'] = [{ throws: new Error('late') }]; },
    steps: [
      forge('forge'), S('play unknown', r => r.play('zz')), S('play a', r => r.play('a')), S('play b fails', r => r.play('b')),
      S('stop', r => r.stop()), S('play c, held', r => r.play('c')), UNMOUNT, release('play'),
    ],
  },
  {
    name: 'choose and keep: nothing chosen, a kept take refused, an unknown take',
    set: () => { h.answers['designTake'] = [takeOf('a'), takeOf('b'), takeOf('c')]; h.answers['designKeep'] = [voice('Iris')]; },
    steps: [
      forge('forge', REQ, 'Femme'),
      S('keep with nothing chosen', r => r.keep('x')),
      S('choose a', r => r.choose('a')),
      S('keep a typed', r => r.keep('  Iris  ')),
      S('choose a again (kept)', r => r.choose('a')),
      S('use a again (kept)', r => r.use('a')),
      S('use unknown', r => r.use('zz')),
    ],
  },
  {
    name: 'use: an automatic name taken twice, then free',
    set: () => {
      h.answers['designTake'] = [takeOf('a'), takeOf('b'), takeOf('c')];
      h.answers['designKeep'] = [{ success: false, error: 'NAME_TAKEN: femme 2' }, { success: false, error: 'NAME_TAKEN' }, voice('Femme 2 3')];
    },
    steps: [forge('forge', REQ, 'Femme'), S('use b', r => r.use('b'))],
  },
  {
    name: 'use: an automatic name taken five times',
    set: () => { h.answers['designTake'] = [takeOf('a'), takeOf('b'), takeOf('c')]; h.answers['designKeep'] = [{ success: false, error: 'NAME_TAKEN' }]; },
    steps: [forge('forge'), S('use c', r => r.use('c'))],
  },
  {
    name: 'use: a typed name taken is said at once',
    set: () => { h.answers['designTake'] = [takeOf('a'), takeOf('b'), takeOf('c')]; h.answers['designKeep'] = [{ success: false, error: 'NAME_TAKEN' }]; },
    steps: [forge('forge'), S('use a typed', r => r.use('a', 'Mine'))],
  },
  {
    name: 'use: refused for another reason, refused with none, answered with no data, thrown, timed out',
    set: () => {
      h.answers['designTake'] = [takeOf('a'), takeOf('b'), takeOf('c')];
      h.answers['designKeep'] = [{ success: false, error: 'DISK' }, { success: false }, { success: true }, { throws: 'raw' }, { throws: new Error('timed out') }];
    },
    steps: [forge('forge'), S('use a', r => r.use('a')), S('use a', r => r.use('a')), S('use b', r => r.use('b')), S('use b', r => r.use('b')), S('use c', r => r.use('c'))],
  },
  {
    name: 'use: kept with no owner listening',
    noOwner: true,
    set: () => { h.answers['designTake'] = [takeOf('a'), takeOf('b'), takeOf('c')]; h.answers['designKeep'] = [voice('Iris')]; },
    steps: [forge('forge'), S('use a', r => r.use('a', 'Iris'))],
  },
  {
    name: 'use: answered after unmount',
    set: () => { h.answers['designTake'] = [takeOf('a'), takeOf('b'), takeOf('c')]; h.answers['designKeep'] = ['hold']; h.answers['designKeep:released'] = [voice('Late')]; },
    steps: [forge('forge'), S('use a, not awaited', (r) => { void r.use('a'); }), UNMOUNT, release('designKeep')],
  },
  {
    name: 'use: thrown after unmount',
    set: () => { h.answers['designTake'] = [takeOf('a'), takeOf('b'), takeOf('c')]; h.answers['designKeep'] = ['hold']; h.answers['designKeep:released'] = [{ throws: new Error('late') }]; },
    steps: [forge('forge'), S('use a, not awaited', (r) => { void r.use('a'); }), UNMOUNT, release('designKeep')],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

function snapshot(r: VoiceForge, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  const { player: _player, ...rest } = r;
  return { state: plain(rest), changed, fns };
}

let savedTts: unknown;

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = {
    designStatus: [READY], localJobs: [NO_JOBS], designTake: [takeOf('t')], designKeep: [voice('Iris')],
    designRelease: [{ success: true }], localDownload: [{ success: true }], localCancel: [{ success: true }], play: [undefined],
  };
  h.held = {};
  h.progress = null;
  (window.mnemo as unknown as Record<string, unknown>)['tts'] = bridge();
  s.set?.();

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const onKept = (v: unknown) => { rec('onKept', v); };
  const hook = renderHook(() => useVoiceForge(s.noOwner ? {} : { onKept }));
  await act(async () => { await flush(); });
  let mounted = true;
  const take = (label: string, returned?: unknown) => {
    const snap = snapshot(hook.result.current, prev);
    prev = snap.fns;
    out.push({ step: label, state: snap.state, returned: plain(returned), changed: snap.changed, journal: h.j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    let returned: unknown;
    if ('unmount' in step) {
      hook.unmount();
      mounted = false;
      await act(async () => { await flush(); });
    } else {
      const current = hook.result.current;
      await act(async () => {
        returned = await step.run(current);
        await flush();
      });
    }
    if (mounted) take(step.label, returned);
    else out.push({ step: step.label, journal: h.j.splice(0) });
  }
  if (mounted) hook.unmount();
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useVoiceForge.useVoiceForge.golden.json');

describe('useVoiceForge, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T09:00:00Z') });
    savedTts = (window.mnemo as unknown as Record<string, unknown>)['tts'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['tts'] = savedTts;
  });

  it('every scripted session exposes and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => {
        rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x)));
      });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
