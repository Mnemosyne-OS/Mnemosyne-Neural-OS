// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agentCardFrom, pinned before it is split (CONVENTIONS §4.3).
 *
 * A pure builder: each scenario is one request, one clock and one previous
 * card. They cover the kept ask (a hook « done » over an ask another source
 * declared) and every way it is NOT kept, the title rungs (named, kept,
 * fallback), and each optional field given or absent. The record is the card
 * and its key order.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { agentCardFrom, type ExternalUpdateRequest } from './agentDoor';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const NOW = Date.UTC(2026, 11, 11, 9, 30, 0);
const HOOK = 'agent-cockpit';
const MCP = 'mnemosyne-mcp';

const req = (extra: Partial<ExternalUpdateRequest> = {}): ExternalUpdateRequest =>
  ({ requestId: 'r1', session: 'abcdef1234567890', state: 'working', source: MCP, ...extra });

type Previous = Parameters<typeof agentCardFrom>[2];

const ASKED: NonNullable<Previous> = {
  title: 'Refactor the door', stats: { files: 3 }, lines: ['project x', 'model y'],
  state: 'waiting', status: 'Which branch?', attention: true, declaredBy: MCP,
};

interface Scenario { name: string; req: ExternalUpdateRequest; now?: number; previous?: Previous }

const SCENARIOS: Scenario[] = [
  { name: 'the bare minimum, default previous', req: req() },
  {
    name: 'every field given',
    req: req({
      title: '  Named session  ', status: 'Compiling', detail: ['a', 'b'], tree: 'C:/repo', attention: false,
      pendingMail: 2, stats: { files: 9 }, actions: [{ id: 'once', tone: 'primary' }], deadlineAt: '2026-12-11T10:00:00Z',
      replyable: true, source: 'herdr',
    }),
  },
  { name: 'waiting asks for attention by itself', req: req({ state: 'waiting' }) },
  { name: 'blocked asks for attention by itself', req: req({ state: 'blocked', attention: false }) },
  { name: 'done, attention asked explicitly', req: req({ state: 'done', attention: true }) },
  { name: 'closed', req: req({ state: 'closed' }) },
  { name: 'a hook done over an ask the tool declared: the ask is kept', req: req({ state: 'done', source: HOOK, title: 'Hook title', stats: { files: 4 }, status: 'Turn ended', detail: ['new'] }), previous: ASKED },
  { name: 'a kept ask with nothing optional on it', req: req({ state: 'done', source: HOOK }), previous: { state: 'blocked', declaredBy: MCP } },
  { name: 'a hook done over an ask the hook declared: cleared', req: req({ state: 'done', source: HOOK }), previous: { ...ASKED, declaredBy: HOOK } },
  { name: 'a hook done over an ask with no declarer: cleared', req: req({ state: 'done', source: HOOK }), previous: { ...ASKED, declaredBy: null } },
  { name: 'a hook done over a working card: cleared', req: req({ state: 'done', source: HOOK }), previous: { ...ASKED, state: 'working' } },
  { name: 'a hook done over a card with no state', req: req({ state: 'done', source: HOOK }), previous: { ...ASKED, state: null } },
  { name: 'a hook working over an ask: not kept', req: req({ state: 'working', source: HOOK }), previous: ASKED },
  { name: 'the tool done over an ask: not kept', req: req({ state: 'done', source: MCP }), previous: ASKED },
  { name: 'a previous title is kept when none is named', req: req({ title: '   ' }), previous: { title: 'Kept title' } },
  { name: 'a previous fallback title is not kept', req: req(), previous: { title: 'Session abcdef12' } },
  { name: 'previous lines and stats carry over', req: req(), previous: { lines: ['old line'], stats: { files: 1 } } },
  { name: 'an empty detail is a detail', req: req({ detail: [] }), previous: { lines: ['old line'] } },
  { name: 'a pendingMail that is not a number', req: req({ pendingMail: '3' as unknown as number }) },
  { name: 'replyable not exactly true', req: req({ replyable: 'yes' as unknown as boolean }) },
  { name: 'a previous of null, another clock', req: req({ state: 'waiting', attention: false }), now: 0, previous: null },
  { name: 'a short session id', req: req({ session: 'abc' }) },
];

function play(s: Scenario): unknown {
  const card = s.previous === undefined ? agentCardFrom(s.req, s.now ?? NOW) : agentCardFrom(s.req, s.now ?? NOW, s.previous);
  return { card, keys: Object.keys(card) };
}

const GOLDEN = join(__dirname, 'agentDoor.agentCardFrom.golden.json');

describe('agentCardFrom, pinned (golden)', () => {
  it('every request builds exactly the card it built before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
