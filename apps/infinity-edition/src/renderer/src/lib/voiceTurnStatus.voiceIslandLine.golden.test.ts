// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceIslandLine, pinned before it is split (CONVENTIONS §4.3).
 *
 * Every step kind, each with warm-ups pending and failed around it (the one
 * the step names, another engine's, one with no reason), with the orb's mic
 * open or closed. Recorded: the line, and the ordered list of translator
 * calls (key and parameters), which says in what order the words were made.
 * The translator answers '' for one stage key, so the raw-stage fallback shows.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { voiceIslandLine, type VoiceStatus, type VoiceStep, type Warmup } from './voiceTurnStatus';
import { checkGolden, playTwice } from '../testing/goldenKit';

const NOW = 1_000_000;
const w = (engine: 'stt' | 'tts', id: string, name: string, ago: number, state: 'pending' | 'failed', error?: string): Warmup =>
  ({ engine, id, name, since: NOW - ago, state, ...(error ? { error } : {}) });

const NONE: Warmup[] = [];
const MIXED: Warmup[] = [
  w('stt', 'whisper', 'Whisper', 45_000, 'pending'),
  w('tts', 'xtts', 'XTTS-v2', 12_000, 'pending'),
  w('tts', 'kokoro', 'Kokoro', 3_000, 'failed', 'ENOENT model.onnx'),
  w('stt', 'parakeet', 'Parakeet', 9_000, 'failed'),
];
const FAILED_ONLY: Warmup[] = [w('tts', 'kokoro', 'Kokoro', 3_000, 'failed', 'OOM')];

const STEPS: Array<[string, VoiceStep]> = [
  ['waking stt (its own warm-up pending)', { kind: 'waking', engine: 'stt', id: 'whisper', name: 'Whisper' }],
  ['waking tts (no warm-up of its own)', { kind: 'waking', engine: 'tts', id: 'piper', name: 'Piper' }],
  ['listening', { kind: 'listening' }],
  ['transcribing', { kind: 'transcribing' }],
  ['thinking, no stage', { kind: 'thinking' }],
  ['thinking, a known stage', { kind: 'thinking', stage: 'memory_search' }],
  ['thinking, a stage the translator has no words for', { kind: 'thinking', stage: 'focus' }],
  ['thinking, an unknown stage', { kind: 'thinking', stage: 'mystery_step' }],
  ['thinking, model_load with a detail', { kind: 'thinking', stage: 'model_load', detail: 'Qwen 7B' }],
  ['thinking, another stage with a detail', { kind: 'thinking', stage: 'embedding', detail: 'ignored' }],
  ['voicing, its own warm-up pending', { kind: 'voicing', id: 'xtts', name: 'XTTS-v2' }],
  ['voicing, no warm-up', { kind: 'voicing', id: 'piper', name: 'Piper' }],
  ['speaking', { kind: 'speaking' }],
  ['error', { kind: 'error', message: 'Micro introuvable' }],
];

interface Scenario { name: string; step: VoiceStep; warmups: Warmup[]; mic: boolean }

const SCENARIOS: Scenario[] = STEPS.flatMap(([label, step]) => [
  { name: `${label} · alone · mic closed`, step, warmups: NONE, mic: false },
  { name: `${label} · pending and failed starts · mic open`, step, warmups: MIXED, mic: true },
  { name: `${label} · a failed start only · mic closed`, step, warmups: FAILED_ONLY, mic: false },
]);

function play(s: Scenario): unknown {
  const calls: unknown[] = [];
  const t = (key: string, params?: Record<string, string | number>) => {
    calls.push(params ? [key, params] : [key]);
    if (key === 'voiceAgent.stage.focus') return '';
    return params ? `${key}(${Object.values(params).join(',')})` : key;
  };
  const status: VoiceStatus = { step: s.step, since: NOW - 7_000, warmups: s.warmups };
  return { line: voiceIslandLine(status, NOW, t, s.mic), calls };
}

const GOLDEN = join(__dirname, 'voiceTurnStatus.voiceIslandLine.golden.json');

describe('voiceIslandLine, pinned (golden)', () => {
  it('every scripted status reads exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
