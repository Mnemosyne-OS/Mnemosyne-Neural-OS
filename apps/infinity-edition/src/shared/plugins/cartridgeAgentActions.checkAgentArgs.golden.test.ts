// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * checkAgentArgs, pinned before it is split (CONVENTIONS §4.3).
 *
 * One action declaring every argument type, and one with nothing declared;
 * each case is the arguments an agent sent. What is recorded is the whole
 * verdict (the kept values, or the refusal's words). Each case is played twice.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkAgentArgs, type AgentAction, type AgentParam } from './cartridgeAgentActions';

const ALL: AgentAction = {
  id: 'make', summary: 'Makes it.', effect: 'write',
  params: {
    title: { type: 'string', description: 'A title.', maxLength: 10 },
    note: { type: 'string', description: 'A note.' },
    color: { type: 'string', description: 'A color.', enum: ['red', 'blue'] },
    size: { type: 'number', description: 'A size.', minimum: 1, maximum: 9 },
    any: { type: 'number', description: 'Any number.' },
    on: { type: 'boolean', description: 'On or off.' },
    meta: { type: 'object', description: 'Anything.' },
    tags: { type: 'list', description: 'Tags.', maxItems: 3 },
    odd: { type: 'shape', description: 'A type no reader knows.' } as unknown as AgentParam,
  },
  required: ['title', 'size'],
};
const NONE: AgentAction = { id: 'ping', summary: 'Pings.', effect: 'read', params: {}, required: [] };
const NEEDS_FLAG: AgentAction = { id: 'flag', summary: 'Flags.', effect: 'write', params: { on: { type: 'boolean', description: 'On.' } }, required: ['on'] };

const ok = { title: 'Hello', size: 3 };
const CASES: Record<string, [AgentAction, unknown]> = {
  'the required ones': [ALL, ok],
  'every type at once': [ALL, { ...ok, note: 'n', color: 'red', any: -1.5, on: false, meta: { a: 1 }, tags: ['x', 'y'] }],
  'not an object': [ALL, 'title=Hello'],
  'null': [ALL, null],
  'an array': [ALL, [ok]],
  'nothing for an action with no argument': [NONE, undefined],
  'an unknown argument': [ALL, { ...ok, zzz: 1 }],
  'an unknown argument, none declared': [NONE, { zzz: 1 }],
  'an inherited name is unknown': [ALL, JSON.parse('{"title":"Hello","size":3,"constructor":"x"}')],
  'empty optional ones are left out': [ALL, { ...ok, note: '', color: null, any: undefined }],
  'an empty required one': [ALL, { title: '', size: 3 }],
  'a null required one': [ALL, { title: 'Hello', size: null }],
  'a string that is blank': [ALL, { ...ok, note: '   ' }],
  'a string that is a number': [ALL, { ...ok, note: 5 }],
  'a string over its own cap': [ALL, { title: 'x'.repeat(11), size: 3 }],
  'a string at its own cap': [ALL, { title: 'x'.repeat(10), size: 3 }],
  'a string over the global cap': [ALL, { ...ok, note: 'x'.repeat(5_000) }],
  'a value outside the enum': [ALL, { ...ok, color: 'green' }],
  'a number as text': [ALL, { title: 'Hello', size: '3' }],
  'a number not finite': [ALL, { ...ok, any: Infinity }],
  'NaN': [ALL, { ...ok, any: Number.NaN }],
  'under the minimum': [ALL, { title: 'Hello', size: 0 }],
  'over the maximum': [ALL, { title: 'Hello', size: 10 }],
  'at both bounds': [ALL, { title: 'Hello', size: 9 }],
  'a boolean as text': [ALL, { ...ok, on: 'true' }],
  'a required false is kept': [NEEDS_FLAG, { on: false }],
  'a required boolean missing': [NEEDS_FLAG, {}],
  'an object that is a list': [ALL, { ...ok, meta: [1] }],
  'an object that is text': [ALL, { ...ok, meta: 'x' }],
  'an empty list': [ALL, { ...ok, tags: [] }],
  'a list that is text': [ALL, { ...ok, tags: 'x' }],
  'a list too long': [ALL, { ...ok, tags: [1, 2, 3, 4] }],
  'an unknown type is left out': [ALL, { ...ok, odd: 'x' }],
  'two missing': [ALL, { note: 'n' }],
  'the first fault wins': [ALL, { size: 'big', title: 7 }],
};

const GOLDEN = join(__dirname, 'cartridgeAgentActions.checkAgentArgs.golden.json');

describe('checkAgentArgs, pinned (golden)', () => {
  it('every set of arguments gets the same verdict', () => {
    const record: Record<string, unknown> = {};
    for (const [n, [action, raw]] of Object.entries(CASES)) {
      const first = JSON.parse(JSON.stringify(checkAgentArgs(action, raw))) as unknown;
      expect(JSON.parse(JSON.stringify(checkAgentArgs(action, raw))), `${n} is not deterministic`).toEqual(first);
      record[n] = first;
    }
    expect(Object.keys(record)).toHaveLength(Object.keys(CASES).length);
    if (process.env['MNEMO_WRITE_GOLDEN'] === '1') {
      writeFileSync(GOLDEN, `${JSON.stringify(record, null, 1)}\n`);
      return;
    }
    expect(existsSync(GOLDEN), 'no reference: generate it with MNEMO_WRITE_GOLDEN=1 on the unsplit code').toBe(true);
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(Object.keys(golden).sort());
    for (const n of Object.keys(golden)) expect(record[n], n).toEqual(golden[n]);
  });
});
