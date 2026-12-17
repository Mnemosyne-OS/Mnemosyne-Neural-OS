// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ideTimelineAgentHandlers.test.ts — the IDE Timeline's summary on the agent
 * door (doc 158 §23): read once with the window closed, said in sentences, and
 * a read that fails is a refusal, never an empty summary.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { IDE_TIMELINE_HANDLERS } from './ideTimelineAgentHandlers';
import { resetCockpitForTests } from '../cockpit/cockpitStore';
import { mockMnemo } from '../../../../../test/setup';

const read = () => mockMnemo.chantier.read as unknown as ReturnType<typeof vi.fn>;
const t = (key: string, vars: Record<string, string | number> = {}) => `${key}${Object.keys(vars).length ? ` ${JSON.stringify(vars)}` : ''}`;
const ctx = { t, lang: 'en', now: () => new Date() };
const NOW = Date.now();

beforeEach(() => {
  resetCockpitForTests();
  vi.clearAllMocks();
});

describe('summary', () => {
  it('reads the frise once and says who waits and where agents work', async () => {
    read().mockResolvedValue({
      success: true,
      data: {
        commits: [], docTitles: {}, sessions: {}, gitErrors: {}, trees: ['C:/repo'], windowHours: 24, commitsCapped: false, mail: [], views: [],
        discovered: [{ session: 's1', transcript: 'C:/t/s1.jsonl', tree: 'C:/repo', title: 'Voice fix', seenAt: NOW - 60_000,
          result: { ok: true, paths: ['C:/repo/docs/architecture/31_voice.md'], capped: false, subagents: [], receipt: false, shas: [],
            tests: [{ at: NOW - 60_000, command: 'npx vitest run', outcome: 'red', failed: 1, passed: 9, failing: ['src/x.test.ts'], cited: [] }] } }],
      },
    });
    const r = await IDE_TIMELINE_HANDLERS.summary!({}, ctx);
    expect(read()).toHaveBeenCalledTimes(1);
    expect(r.ok).toBe(true);
    const res = (r as { result: { say: string; red: Array<{ session: string }>; active: unknown[] } }).result;
    expect(res.red.map(x => x.session)).toEqual(['s1']);
    expect(res.active).toHaveLength(1);
    expect(res.say).toContain('chantier.summary.active');
    expect(res.say).toContain('chantier.summary.redOne');
  });

  it('🎭 a read that fails is a refusal that names why, never « no agent at work »', async () => {
    read().mockResolvedValue({ success: false, error: 'READ_FAILED' });
    const r = await IDE_TIMELINE_HANDLERS.summary!({}, ctx);
    expect(r).toEqual({ ok: false, error: expect.stringContaining('READ_FAILED') });
  });
});
