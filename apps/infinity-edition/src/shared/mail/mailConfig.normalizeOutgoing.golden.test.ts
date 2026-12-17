// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * normalizeOutgoing, pinned before it is split (CONVENTIONS §4.3).
 *
 * A pure reader: each case is one outgoing message as the renderer sends it
 * and what main accepts (the cleaned message or the refusal). Recipients,
 * subject, body and the reply headers are played good, bad and at their
 * limits, plus messages where two refusals compete. Run twice per case.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeOutgoing } from './mailConfig';

const M = (more: Record<string, unknown> = {}) => ({ to: ['A@x.io'], subject: 'Hello', text: 'Body', ...more });
const addrs = (k: number) => Array.from({ length: k }, (_, i) => `u${i}@x.io`);

const CASES: Record<string, unknown> = {
  'null': null,
  'to missing': { subject: 's', text: 't' },
  'to empty': M({ to: [] }),
  'to not a list': M({ to: 'a@x.io' }),
  'cc not a list': M({ cc: 'b@x.io' }),
  'bcc not a list': M({ bcc: 'b@x.io' }),
  'good, lower-cased, deduplicated across lists': M({ to: [' A@x.io ', 'a@x.io', 'b@x.io'], cc: ['B@x.io', 'c@x.io'], bcc: ['c@x.io', 'd@x.io'] }),
  'cc and bcc empty lists dropped': M({ cc: [], bcc: [] }),
  '50 recipients': M({ to: addrs(30), cc: addrs(50).slice(30) }),
  '51 recipients': M({ to: addrs(30), cc: addrs(21) }),
  'too many before a bad address': M({ to: ['bad', ...addrs(50)] }),
  'bad address in to': M({ to: ['a@x.io', 'not-an-address'] }),
  'bad address in cc': M({ cc: ['b@x'] }),
  'bad address in bcc': M({ bcc: [3] }),
  'address with a comma': M({ to: ['a@x.io,b@x.io'] }),
  'subject missing': M({ subject: undefined }),
  'subject blank': M({ subject: '  ' }),
  'subject too long': M({ subject: 'x'.repeat(301) }),
  'subject with line breaks': M({ subject: ' Re:\r\nBcc: evil@x.io ' }),
  'body missing': M({ text: undefined }),
  'body blank': M({ text: '\n' }),
  'body too long': M({ text: 'x'.repeat(100_001) }),
  'body kept as written': M({ text: '  line\r\n\r\nline  ' }),
  'bad subject before bad body': M({ subject: '', text: '' }),
  'bad recipient before bad subject': M({ to: ['x'], subject: '' }),
  'inReplyTo good': M({ inReplyTo: ' <id@x.io> ' }),
  'inReplyTo bad': M({ inReplyTo: 'id@x.io' }),
  'inReplyTo null': M({ inReplyTo: null }),
  'references good': M({ references: ['<a@x>', ' <b@x> '] }),
  'references empty': M({ references: [] }),
  'references not a list': M({ references: '<a@x>' }),
  'references too many': M({ references: Array.from({ length: 21 }, (_, i) => `<r${i}@x>`) }),
  'references one bad': M({ references: ['<a@x>', '<b x>'] }),
  'bad inReplyTo before bad references': M({ inReplyTo: 'x', references: 'y' }),
  'bad body before bad reply header': M({ text: '', inReplyTo: 'x' }),
};

const play = (raw: unknown): unknown => JSON.parse(JSON.stringify(normalizeOutgoing(raw))) as unknown;
const GOLDEN = join(__dirname, 'mailConfig.normalizeOutgoing.golden.json');

describe('normalizeOutgoing, pinned (golden)', () => {
  it('every message gives what it gave before the split', () => {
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
