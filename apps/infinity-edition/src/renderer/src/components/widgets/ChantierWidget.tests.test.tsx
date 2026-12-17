// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierWidget.tests.test.tsx — the sessions that saw a red test (doc 158
 * §22): the mark on the robot, which is its LAST run, the chip and its panel,
 * and the files the failure names with who wrote them, never a verdict.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRef } from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import ChantierWidget from './ChantierWidget';
import { resetCockpitForTests } from '../canvas/cockpit/cockpitStore';
import { mockMnemo } from '../../../../test/setup';

vi.mock('../../hooks/useFarView', () => ({ useFarView: () => false }));

const TREE = 'C:/repo';
const read = () => mockMnemo.chantier.read as unknown as ReturnType<typeof vi.fn>;
const NOW = Date.now();
const run = (outcome: 'red' | 'green' | 'unknown', minutesAgo: number, extra: Record<string, unknown> = {}) => ({
  at: NOW - minutesAgo * 60_000, command: 'npx vitest run src', outcome,
  failed: outcome === 'red' ? 1 : outcome === 'green' ? 0 : null, passed: outcome === 'unknown' ? null : 239,
  failing: outcome === 'red' ? ['src/renderer/src/styles/cssTokenDrift.test.ts'] : [], cited: [], ...extra,
});
const robot = (session: string, tests: unknown[], paths = [`${TREE}/docs/architecture/156_pinned-orb.md`]) => ({
  session, transcript: `C:/t/${session}.jsonl`, tree: TREE, title: session.toUpperCase(), seenAt: NOW - 60_000,
  result: { ok: true, paths, capped: false, subagents: [], receipt: false, shas: [], tests },
});

function answer(discovered: unknown[]) {
  read().mockResolvedValue({
    success: true,
    data: { commits: [], docTitles: {}, sessions: {}, gitErrors: {}, trees: [TREE], windowHours: 24, commitsCapped: false, mail: [], views: [], discovered },
  });
}
function mount() {
  return render(
    <ChantierWidget id="chantier" initialX={0} initialY={0} zIndex={1} canvasRef={createRef<HTMLDivElement>()} others={[]}
      onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()} />,
  );
}
const markOf = (c: HTMLElement, s: string) => c.querySelector(`[data-testid="chantier-robot-${s}"] [data-testid="chantier-test-red"]`);

beforeEach(() => {
  resetCockpitForTests();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the robot wears its last run', () => {
  it('red marks it; red then green does not; an unknown result marks nothing', async () => {
    answer([
      robot('red', [run('red', 5), run('green', 30)]),
      robot('fixed', [run('green', 5), run('red', 30)]),
      robot('unread', [run('unknown', 5)]),
    ]);
    const { container } = mount();
    await waitFor(() => expect(markOf(container, 'red')).toBeTruthy());
    expect(markOf(container, 'fixed')).toBeNull();
    expect(markOf(container, 'unread')).toBeNull();
  });
});

describe('the red tests panel', () => {
  it('counts the sessions, names the files the failure cites and who wrote them, and says it is not a cause', async () => {
    answer([
      robot('seer', [run('red', 5, { cited: ['components/widgets/FounderMessagesWidget.tsx'] })]),
      robot('author', [], [`${TREE}/apps/infinity-edition/src/renderer/src/components/widgets/FounderMessagesWidget.tsx`]),
    ]);
    mount();
    const chip = await screen.findByTestId('chantier-tests-chip');
    expect(chip.textContent).toContain('1 session saw a red test');
    fireEvent.click(chip);
    const panel = screen.getByTestId('chantier-tests-panel');
    expect(panel.textContent).toContain('Seeing a test red is not breaking it');
    const files = [...panel.querySelectorAll('[data-testid="chantier-test-file"]')].map(n => n.textContent ?? '');
    expect(files).toEqual([
      expect.stringContaining('written by no session read'),
      expect.stringContaining('written here by AUTHOR'),
    ]);
  });

  it('no red session, no chip', async () => {
    answer([robot('ok', [run('green', 5)])]);
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-ok"]')).toBeTruthy());
    expect(screen.queryByTestId('chantier-tests-chip')).toBeNull();
  });
});

describe('a robot\'s panel', () => {
  it('lists its runs, newest first, with the subagent that ran one', async () => {
    answer([robot('s', [run('red', 5, { subagent: 'verificateur-logique' }), run('green', 30)])]);
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-s"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[data-testid="chantier-robot-s"]') as Element);
    const runs = [...screen.getByTestId('chantier-session-tests').querySelectorAll('[data-testid="chantier-test-run"]')];
    expect(runs.map(r => r.getAttribute('data-outcome'))).toEqual(['red', 'green']);
    expect(runs[0]?.textContent).toContain('by its subagent verificateur-logique');
  });
});
