// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Characterization of parseView: timeline files as agents may write them,
 * well formed, half wrong and hostile, must read exactly as they did on
 * 2026-12-10 (devTimelineCustom.golden.json), the order of `ignored` included:
 * it is what the agent is told to fix, field by field.
 * Written before parseView was split; a deliberate change regenerates the file
 * with MNEMO_WRITE_GOLDEN=1 and says why in its commit.
 */
import { describe, expect, it } from 'vitest';
import * as nodeFs from 'node:fs';
import * as path from 'node:path';
import { parseView } from './devTimelineCustom';

const zone = (over: Record<string, unknown> = {}) => ({ id: 'voice', label: 'Voice', match: ['area:voice'], ...over });
const many = (n: number, make: (i: number) => unknown) => Array.from({ length: n }, (_, i) => make(i));

const CASES: Array<[string, unknown]> = [
  // Whole file.
  ['not an object', [1, 2]],
  ['null', null],
  ['a string', 'zones'],
  ['empty object', {}],
  ['version 1', { version: 1 }],
  ['version 2', { version: 2 }],
  ['version as text', { version: '1' }],
  ['version null', { version: null }],
  ['unknown top fields', { colour: 'red', zone: [], version: 1 }],
  ['a full file', {
    version: 1, by: '  Claude  ', window: '7d', simple: true,
    zones: [zone({ color: 'Green', pin: true, note: ' where it stands ', plan: [{ label: 'record', state: 'done' }, { label: 'play', state: 'doing' }] })],
    milestones: [{ at: '2026-12-01', label: 'beta' }],
    beads: { names: { feat: 'New', fix: 'Repair' }, hide: ['perf'] },
    safePoints: [{ commit: 'ABCDEF1', label: 'works' }],
  }],
  // Window, simple, by.
  ['window 24h', { window: '24h' }],
  ['window wrong', { window: '30d' }],
  ['window number', { window: 24 }],
  ['simple not a boolean', { simple: 'yes' }],
  ['simple false', { simple: false }],
  ['by too long', { by: 'x'.repeat(90) }],
  ['by not text', { by: 42 }],
  // Zones.
  ['zones not a list', { zones: { voice: {} } }],
  ['zone not an object', { zones: [null, 'voice', zone()] }],
  ['zone unknown fields', { zones: [zone({ colour: 'red', size: 3 })] }],
  ['zone without label', { zones: [zone({ label: '  ' })] }],
  ['zone bad id', { zones: [zone({ id: '-voice' }), zone({ id: 'a b' }), zone({ id: 'x'.repeat(41) })] }],
  ['zone duplicate id', { zones: [zone(), zone({ label: 'Again' })] }],
  ['zone unknown field and bad id', { zones: [zone({ id: 7, extra: true })] }],
  ['zone match wrong', { zones: [zone({ match: ['doc:31', ' area:x ', 'doc:12345', 'area:a b', 7, 'none', 'scope:fix', 'other'] })] }],
  ['zone match not a list', { zones: [zone({ match: 'area:voice' })] }],
  ['zone match too long', { zones: [zone({ match: many(25, (i) => `doc:${i}`) })] }],
  ['zone colours', { zones: [zone({ id: 'a', color: '#AbCdEf' }), zone({ id: 'b', color: 'url(x)' }), zone({ id: 'c', color: '#abc' }), zone({ id: 'd', color: 7 }), zone({ id: 'e', color: ' teal ' })] }],
  ['zone plan wrong', { zones: [zone({ plan: [{ label: 'a', state: 'done' }, { label: 'b', state: 'finished' }, 'c', { state: 'todo' }, { label: 'y'.repeat(100), state: 'todo' }] })] }],
  ['zone plan not a list', { zones: [zone({ plan: { a: 'done' } })] }],
  ['zone plan too long', { zones: [zone({ plan: many(25, (i) => ({ label: `f${i}`, state: 'todo' })) })] }],
  ['zone note wrong', { zones: [zone({ id: 'a', note: '' }), zone({ id: 'b', note: 3 }), zone({ id: 'c', note: 'n'.repeat(400) })] }],
  ['zone pin and hide not true', { zones: [zone({ pin: 'true', hide: 1 })] }],
  ['too many zones', { zones: many(45, (i) => zone({ id: `z${i}`, label: `Z${i}` })) }],
  ['too many zones, a bad one inside', { zones: many(42, (i) => (i === 3 ? 'bad' : zone({ id: `z${i}`, label: `Z${i}` }))) }],
  ['zone every field wrong', { zones: [zone({ odd: 1, match: ['nope'], color: 'pink', plan: [1], note: '' })] }],
  // Milestones.
  ['milestones not a list', { milestones: 'soon' }],
  ['milestones mixed', { milestones: [{ at: '2026-12-01T10:00:00Z', label: 'a' }, { at: '2026-12-01T10:00+02:00', label: 'b' }, { at: '01/12/2026', label: 'c' }, { at: '2026-13-45', label: 'd' }, { at: '2026-12-01' }, 'e', { at: 3, label: 'f' }] }],
  ['too many milestones', { milestones: many(25, (i) => ({ at: '2026-12-01', label: `m${i}` })) }],
  // Beads.
  ['beads not an object', { beads: ['feat'] }],
  ['beads unknown key', { beads: { colour: 'red', names: { feat: 'New' } } }],
  ['beads names wrong', { beads: { names: { feat: ' ', fix: 'Repair', bug: 'Bug', perf: 'p'.repeat(40), other: 3 } } }],
  ['beads names not an object', { beads: { names: ['feat'] } }],
  ['beads hide wrong', { beads: { hide: ['feat', 'bug', 3, null, 'other'] } }],
  ['beads hide not a list', { beads: { hide: 'feat' } }],
  // Safe points.
  ['safePoints not a list', { safePoints: { a: 1 } }],
  ['safePoints mixed', { safePoints: [{ commit: ' 1234567 ', label: 'ok' }, { commit: '123456', label: 'short' }, { commit: 'g234567', label: 'not hex' }, { commit: '1234567' }, 'x', { commit: 'a'.repeat(41), label: 'long' }] }],
  ['too many safe points', { safePoints: many(25, (i) => ({ commit: `abcdef${i % 10}`, label: `p${i}` })) }],
  // Every section drops something: the order of `ignored` across sections.
  ['every section wrong', {
    window: 'week', simple: 'no', extra: 1,
    safePoints: [{ commit: 'zz', label: 'x' }],
    beads: { odd: 1, names: { bug: 'B' }, hide: ['bug'] },
    milestones: [{ at: 'never', label: 'x' }],
    zones: [zone({ odd: 1 }), 'bad'],
    by: 'agent',
  }],
  ['every section not its type', { zones: 1, milestones: 1, beads: 1, safePoints: 1, simple: 1, window: 1, by: 1 }],
];

const GOLDEN = path.join(__dirname, 'devTimelineCustom.golden.json');

describe('parseView characterization', () => {
  it('reads every file exactly as it did when the golden file was written', () => {
    const actual: Record<string, unknown> = {};
    for (const [name, raw] of CASES) actual[name] = parseView(raw, 'C:/repo', 'C:/repo/.claude/ide-timeline.json', 123);
    if (process.env.MNEMO_WRITE_GOLDEN === '1') nodeFs.writeFileSync(GOLDEN, `${JSON.stringify(actual, null, 1)}\n`);
    const expected = JSON.parse(nodeFs.readFileSync(GOLDEN, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(actual).length).toBe(Object.keys(expected).length);
    expect(JSON.parse(JSON.stringify(actual))).toEqual(expected);
  });
});
