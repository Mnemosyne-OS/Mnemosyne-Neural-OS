// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * parseKits, pinned before it is split (CONVENTIONS §4.3).
 *
 * A pure reader of a stored blob: each scenario is one string, rotted, empty,
 * of the wrong shape, or with every field right, wrong-typed, blank or over
 * its cap. The record is the state it returns, whether that is the shared
 * empty state itself, and the key order of the state and of each kit.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { parseKits, EMPTY_KIT_STATE } from './brandKit';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const pick = (filePath: unknown, extra: Record<string, unknown> = {}) => ({ filePath, ...extra });

const FULL = {
  kits: [
    {
      id: 'kit-a', name: 'Brand A', by: 'agent-x', charterVaultId: 'v1',
      picks: [
        pick('C:\\pics\\logo.png', { name: 'Logo', workspaceId: 'ws1' }),
        pick('/home/u/pics/face.jpg', { name: '   ' }),
        pick('   '), pick(42), null, 'text',
        pick('a/b/c.png', { workspaceId: '' }),
        pick('noslash.png', { name: 7, workspaceId: 3 }),
        pick('fifth.png'), pick('sixth.png'),
      ],
      browse: { workspaceId: 'ws1', spine: 'design', pinnedOnly: true },
    },
    { id: 'kit-b', name: '  ', picks: 'not a list', browse: { workspaceId: 5, spine: null, pinnedOnly: 'yes' }, by: '', charterVaultId: 9 },
    { id: '', name: 'no id' },
    { name: 'id missing' },
    { id: 7, name: 'numeric id' },
    null,
    'a string',
    { id: 'kit-c' },
  ],
  activeId: 'kit-b',
  enabled: false,
  composerSystemPrompt: 'Write like a poet.',
  pushedSeen: { 'kit-a': 100, 'kit-z': 'soon', 'kit-b': 200 },
};

interface Scenario { name: string; raw: string | null }

const json = (v: unknown) => JSON.stringify(v);

const SCENARIOS: Scenario[] = [
  { name: 'null', raw: null },
  { name: 'an empty string', raw: '' },
  { name: 'rotted JSON', raw: '{"kits": [' },
  { name: 'JSON null', raw: 'null' },
  { name: 'a JSON number', raw: '5' },
  { name: 'a JSON string', raw: '"kits"' },
  { name: 'an empty object', raw: '{}' },
  { name: 'kits not a list', raw: json({ kits: { id: 'x' } }) },
  { name: 'every field, right and wrong', raw: json(FULL) },
  { name: 'an active id that names no kit', raw: json({ ...FULL, activeId: 'kit-gone' }) },
  { name: 'an active id that is not a string', raw: json({ ...FULL, activeId: 3 }) },
  { name: 'no kits and an active id', raw: json({ kits: [], activeId: 'kit-a' }) },
  { name: 'enabled absent, true, and a string', raw: json({ kits: [{ id: 'k' }], enabled: 'false' }) },
  { name: 'enabled true', raw: json({ kits: [{ id: 'k' }], enabled: true }) },
  { name: 'a blank system prompt', raw: json({ kits: [], composerSystemPrompt: '   ' }) },
  { name: 'a system prompt of the wrong type', raw: json({ kits: [], composerSystemPrompt: 5 }) },
  { name: 'pushedSeen a list', raw: json({ kits: [], pushedSeen: [1, 2] }) },
  { name: 'pushedSeen a number', raw: json({ kits: [], pushedSeen: 4 }) },
  { name: 'pushedSeen with nothing numeric', raw: json({ kits: [], pushedSeen: { a: 'x' } }) },
  { name: 'a kit whose browse is a string', raw: json({ kits: [{ id: 'k', browse: 'all' }] }) },
];

function play(s: Scenario): unknown {
  const state = parseKits(s.raw);
  return {
    state,
    isEmptyState: state === EMPTY_KIT_STATE,
    keys: Object.keys(state),
    kitKeys: state.kits.map(k => Object.keys(k)),
    pickKeys: state.kits.map(k => k.picks.map(p => Object.keys(p))),
  };
}

const GOLDEN = join(__dirname, 'brandKit.parseKits.golden.json');

describe('parseKits, pinned (golden)', () => {
  it('every stored blob reads exactly as it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
