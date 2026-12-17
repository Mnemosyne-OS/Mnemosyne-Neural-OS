// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * parseIncident, pinned before it is split (CONVENTIONS §4.3).
 *
 * A pure reader: each case is one incident as the Guard window sends it and
 * what main accepts, the incident or the first refusal. Bytes are recorded
 * by length and first bytes, so the reference stays small. Time, level,
 * clip, photos, triggers, texts and video are played good and bad, plus
 * incidents where two refusals compete. Run twice per case.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_CLIP_BYTES, MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, parseIncident } from './guardModel';

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const MP4 = Uint8Array.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0]);
const pcm = (n: number) => new Uint8Array(n);
const I = (more: Record<string, unknown> = {}) => ({ startedAt: NOW - 1000, peakDb: -12, pcm: pcm(8), ...more });

const CASES: Record<string, unknown> = {
  'null': null,
  'a string': 'x',
  'good, minimal': I(),
  'time in the future, within a minute': I({ startedAt: NOW + 60_000 }),
  'time too far ahead': I({ startedAt: NOW + 60_001 }),
  'time an hour ago': I({ startedAt: NOW - 3_600_000 }),
  'time too old': I({ startedAt: NOW - 3_600_001 }),
  'time NaN': I({ startedAt: NaN }),
  'time a string': I({ startedAt: '1' }),
  'level above 0': I({ peakDb: 1 }),
  'level below -160': I({ peakDb: -161 }),
  'clip missing': I({ pcm: undefined }),
  'clip an ArrayBuffer': I({ pcm: new ArrayBuffer(4) }),
  'clip odd length': I({ pcm: pcm(7) }),
  'clip too long': I({ pcm: pcm(MAX_CLIP_BYTES + 2) }),
  'clip at the limit': I({ pcm: pcm(MAX_CLIP_BYTES) }),
  'photos': I({ photos: [JPEG, JPEG.buffer] }),
  'photos too many': I({ photos: [JPEG, JPEG, JPEG] }),
  'photo not a jpeg': I({ photos: [Uint8Array.from([1, 2, 3, 4])] }),
  'photo too large': I({ photos: [Uint8Array.from([0xff, 0xd8, 0xff, ...new Uint8Array(MAX_PHOTO_BYTES)])] }),
  'photo a string': I({ photos: ['jpeg'] }),
  'photos not a list': I({ photos: JPEG }),
  'triggers mixed': I({ triggers: [
    { atMs: 10.4, peakDb: -3, aboveMs: 250.6 }, { atMs: -1, peakDb: -3, aboveMs: 1 }, { atMs: 1, peakDb: 2, aboveMs: 1 },
    { atMs: 1, peakDb: -3, aboveMs: -1 }, { atMs: 1, peakDb: -3 }, null, 'x', { atMs: Infinity, peakDb: -3, aboveMs: 1 },
  ] }),
  'triggers past 500': I({ triggers: Array.from({ length: 502 }, (_, i) => ({ atMs: i, peakDb: -1, aboveMs: 0 })) }),
  'trigger offset': I({ triggerOffsetMs: 1500.6 }),
  'trigger offset negative': I({ triggerOffsetMs: -5 }),
  'texts': I({ photoNote: ' note\u0001 ', caption: `  ${'c'.repeat(500)}  `, source: 'motion' }),
  'texts blank and wrong types': I({ photoNote: '  ', caption: 3, source: 'laser' }),
  'photo note null': I({ photoNote: null }),
  'video mp4': I({ video: { bytes: MP4 } }),
  'video unknown kind': I({ video: { bytes: Uint8Array.from([1, 2, 3]) } }),
  'video no bytes': I({ video: {} }),
  'video too large': I({ video: { bytes: new Uint8Array(MAX_VIDEO_BYTES + 1) } }),
  'bad time before bad level': I({ startedAt: 'x', peakDb: 5 }),
  'bad level before bad clip': I({ peakDb: 5, pcm: null }),
  'too many photos before bad clip length': I({ pcm: pcm(7), photos: [1, 2, 3] }),
};

/** Bytes as their length and first bytes; everything else as JSON. */
function play(raw: unknown): unknown {
  const out = parseIncident(raw, NOW);
  return JSON.parse(JSON.stringify(out, (_k, v: unknown) => (v instanceof Uint8Array ? { bytes: v.length, head: [...v.subarray(0, 4)] } : v))) as unknown;
}

const GOLDEN = join(__dirname, 'guardModel.parseIncident.golden.json');

describe('parseIncident, pinned (golden)', () => {
  it('every incident gives what it gave before the split', () => {
    const record: Record<string, unknown> = {};
    for (const [name, raw] of Object.entries(CASES)) {
      const first = play(raw);
      expect(play(raw), `${name} is not deterministic`).toEqual(first);
      record[name] = first;
    }
    if (process.env['MNEMO_WRITE_GOLDEN'] === '1') {
      writeFileSync(GOLDEN, `${JSON.stringify(record, null, 1)}\n`);
      return;
    }
    expect(existsSync(GOLDEN), 'no reference: generate it with MNEMO_WRITE_GOLDEN=1 on the unsplit code').toBe(true);
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(Object.keys(golden).sort());
    for (const name of Object.keys(CASES)) expect(record[name], name).toEqual(golden[name]);
  });
});
