// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierWidget.lot2.test.tsx — what the window took over when the agent
 * cards left the board for good (doc 158 §11): the far view, the week, the
 * history said cut, and « free the memory » that lived at the dock's foot.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRef } from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import ChantierWidget from './ChantierWidget';
import { publishCards, pinCard, resetCockpitForTests } from '../canvas/cockpit/cockpitStore';
import { agentSourceId } from '../canvas/cockpit/agentDoor';
import { WINDOW_KEY } from './chantier/useChantier';
import { mockMnemo } from '../../../../test/setup';

const farState = vi.hoisted(() => ({ value: false }));
vi.mock('../../hooks/useFarView', () => ({ useFarView: () => farState.value }));

const S1 = 'aaaaaaaa-0000-0000-0000-000000000001';
const TREE = 'C:/repo';
const read = () => mockMnemo.chantier.read as unknown as ReturnType<typeof vi.fn>;

function seed(state = 'working', pin = false) {
  publishCards(agentSourceId(S1), [{
    id: S1, title: 'Orbe épinglée', tone: 'live', state, tree: TREE,
    seenAt: new Date(Date.now() - 60_000).toISOString(),
    stats: { files: 3, subagents: 0, transcript: `C:/t/${S1}.jsonl` },
  }], Date.now());
  if (pin) pinCard(agentSourceId(S1), S1, { level: 'plane' });
}

function answer(extra: Record<string, unknown> = {}) {
  read().mockResolvedValue({
    success: true,
    data: {
      commits: [{ sha: 'a'.repeat(40), at: Date.now() - 30 * 60_000, type: 'feat', scope: 'x', subject: 'feat: x (doc 156)', files: [], onHead: true }],
      docTitles: {}, sessions: {}, gitErrors: {}, trees: [TREE], windowHours: 24, commitsCapped: false, ...extra,
    },
  });
}

function mount() {
  return render(
    <ChantierWidget id="chantier" initialX={0} initialY={0} zIndex={1} canvasRef={createRef<HTMLDivElement>()} others={[]}
      onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()} />,
  );
}

beforeEach(() => {
  resetCockpitForTests();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  farState.value = false;
  answer();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('ChantierWidget — far view', () => {
  it('says who waits for you from far away, and a dash for commits main has not counted yet', async () => {
    farState.value = true;
    read().mockReturnValue(new Promise(() => {}));
    seed('waiting');
    mount();
    expect((await screen.findByTestId('chantier-far-waiting')).textContent).toContain('1');
    expect(screen.getByTestId('chantier-far-commits').textContent).toContain('—');
  });
});

describe('ChantierWidget — the week', () => {
  it('asks main for the week when chosen, and remembers the choice', async () => {
    seed();
    mount();
    await waitFor(() => expect(read()).toHaveBeenCalled());
    answer({ windowHours: 168 });
    fireEvent.click(screen.getByTestId('chantier-window-168'));
    await waitFor(() => expect(read().mock.calls.some(c => (c[0] as { windowHours?: number }).windowHours === 168)).toBe(true));
    expect(localStorage.getItem(WINDOW_KEY)).toBe('168');
    await waitFor(() => expect(screen.getByTestId('chantier-board').getAttribute('aria-label')).toContain('168'));
  });

  it('a choice made while a read is running is read right after it, never dropped', async () => {
    seed();
    let release: (v: unknown) => void = () => {};
    read().mockReturnValueOnce(new Promise(r => { release = r; }));
    mount();
    await waitFor(() => expect(read()).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId('chantier-window-168'));
    answer({ windowHours: 168 });
    // Past the settle delay: the new read is asked WHILE the first one still runs.
    await new Promise(r => setTimeout(r, 2_300));
    expect(read()).toHaveBeenCalledTimes(1);
    release({ success: true, data: { commits: [], docTitles: {}, sessions: {}, gitErrors: {}, trees: [TREE], windowHours: 24, commitsCapped: false } });
    await waitFor(() => expect(read().mock.calls.some(c => (c[0] as { windowHours?: number }).windowHours === 168)).toBe(true));
  }, 10_000);

  it('🎭 draws the axis main READ, not the one asked: a clamped week stays a day', async () => {
    localStorage.setItem(WINDOW_KEY, '168');
    seed();
    answer({ windowHours: 24 });
    mount();
    await waitFor(() => expect(read()).toHaveBeenCalled());
    expect(read().mock.calls[0]?.[0]).toMatchObject({ windowHours: 168 });
    await waitFor(() => expect(screen.getByTestId('chantier-board').getAttribute('aria-label')).toContain('last 24 hours'));
  });

  it('says « at least » when main cut the history at its cap', async () => {
    seed();
    answer({ commitsCapped: true });
    mount();
    await waitFor(() => expect(screen.getByTestId('chantier-stat-commits').textContent).toContain('at least 1'));
  });
});

describe('ChantierWidget — free the memory', () => {
  it('offers it when no agent says it is working, as the dock did', async () => {
    seed('done', true);
    mount();
    expect(await screen.findByText('Free the agents’ memory')).toBeTruthy();
  });

  it('does not offer it while an agent works', async () => {
    seed('working', true);
    mount();
    await waitFor(() => expect(read()).toHaveBeenCalled());
    expect(screen.queryByText('Free the agents’ memory')).toBeNull();
  });
});

describe('ChantierWidget — sessions with no card (doc 158 §12)', () => {
  function discovered(session: string, title: string | null) {
    return {
      session, transcript: `C:/t/${session}.jsonl`, tree: TREE, title, seenAt: Date.now() - 60_000,
      result: { ok: true, paths: [`${TREE}/docs/architecture/156_pinned-orb.md`], capped: false, subagents: [], receipt: false, shas: [] },
    };
  }

  it('draws a robot for a session found in the transcripts, says it has no card, and offers no reply', async () => {
    answer({ discovered: [discovered('wt1', 'Worktree work')] });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-lane-doc:156"] [data-testid="chantier-robot-wt1"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[data-testid="chantier-robot-wt1"]') as Element);
    expect(screen.getByTestId('chantier-session').textContent).toContain('Worktree work');
    expect(screen.getByTestId('chantier-cardless')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();
  });

  it('never draws twice a session that has a card', async () => {
    seed();
    answer({ discovered: [discovered(S1, 'Same session')] });
    const { container } = mount();
    await waitFor(() => expect(read()).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelectorAll(`[data-testid="chantier-robot-${S1}"]`)).toHaveLength(1));
    fireEvent.click(container.querySelector(`[data-testid="chantier-robot-${S1}"]`) as Element);
    expect(screen.queryByTestId('chantier-cardless')).toBeNull();
  });

  it('says when older cardless sessions were not read', async () => {
    answer({ discovered: [discovered('wt1', null)], discoveredCapped: true });
    mount();
    expect(await screen.findByTestId('chantier-discovered-capped')).toBeTruthy();
  });
});

describe('ChantierWidget — what the verification pass 080a9895 found (doc 158 §14)', () => {
  it('asks main at once on open, without the settle delay', async () => {
    seed();
    mount();
    await waitFor(() => expect(read()).toHaveBeenCalled(), { timeout: 800 });
  });

  it('« Read again » shows that it reads, and when it last read', async () => {
    seed();
    mount();
    await screen.findByTestId('chantier-read-at');
    read().mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByTestId('chantier-refresh'));
    await waitFor(() => expect(screen.getByTestId('chantier-refresh').querySelector('.mnemo-spin')).not.toBeNull());
  });

  it('from far away, crowds are a dash until main answered, and a failed read is said', async () => {
    farState.value = true;
    read().mockReturnValue(new Promise(() => {}));
    seed('waiting');
    const first = mount();
    expect((await screen.findByTestId('chantier-far-crowd')).textContent).toContain('—');
    first.unmount();
    read().mockResolvedValue({ success: false, error: 'READ_FAILED' });
    mount();
    expect((await screen.findByTestId('chantier-far-error')).textContent).toContain('READ_FAILED');
  });

  it('the empty board names the window it read', async () => {
    localStorage.setItem(WINDOW_KEY, '168');
    read().mockResolvedValue({ success: true, data: { commits: [], docTitles: {}, sessions: {}, gitErrors: {}, trees: [], windowHours: 168, commitsCapped: false } });
    mount();
    expect((await screen.findByTestId('chantier-empty')).textContent).toContain('168 h');
  });

  it('on the week, a tick says its day, not only its hour', async () => {
    localStorage.setItem(WINDOW_KEY, '168');
    seed();
    answer({ windowHours: 168 });
    const { container } = mount();
    await waitFor(() => expect(screen.getByTestId('chantier-board').getAttribute('aria-label')).toContain('168'));
    const ticks = [...container.querySelectorAll('[data-testid="chantier-board"] text')].map(n => n.textContent ?? '');
    expect(ticks.some(x => /\d{1,2}:\d{2}/.test(x) && !/^\d{1,2}:\d{2}$/.test(x.trim()))).toBe(true);
  });

  it('does not offer to free the memory under a robot seen in the last minutes', async () => {
    seed('done', true);
    answer({ discovered: [{ session: 'live1', transcript: 'C:/t/live1.jsonl', tree: TREE, title: 'Live', seenAt: Date.now() - 30_000, result: { ok: true, paths: [], capped: false, subagents: [], receipt: false, shas: [] } }] });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-live1"]')).toBeTruthy());
    expect(screen.queryByText('Free the agents’ memory')).toBeNull();
  });

  it('says when the files of a session were read from the end of its transcript only', async () => {
    answer({ discovered: [{ session: 'cap', transcript: 'C:/t/cap.jsonl', tree: TREE, title: 'Capped', seenAt: Date.now() - 60_000, result: { ok: true, paths: [], capped: true, subagents: [], receipt: false, shas: [] } }] });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-cap"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[data-testid="chantier-robot-cap"]') as Element);
    expect(screen.getByTestId('chantier-files-capped')).toBeTruthy();
  });

  it('places a session by the paths main made relative to THEIR tree', async () => {
    answer({ discovered: [{
      session: 'wt', transcript: 'C:/t/wt.jsonl', tree: TREE, title: 'Out of folder', seenAt: Date.now() - 60_000,
      result: { ok: true, paths: ['C:/elsewhere/_wt/docs/architecture/152_guard-mode.md'], relPaths: ['docs/architecture/152_guard-mode.md'], capped: false, subagents: [], receipt: false, shas: [] },
    }] });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-lane-doc:152"] [data-testid="chantier-robot-wt"]')).toBeTruthy());
  });
});

describe('ChantierWidget — what the first look in the running app found (doc 158 §15)', () => {
  const found = (session: string, paths: string[], extra: Record<string, unknown> = {}) => ({
    session, transcript: `C:/t/${session}.jsonl`, tree: TREE, title: `Session ${session}`, seenAt: Date.now() - 60_000,
    result: { ok: true, paths, capped: false, subagents: [], receipt: false, shas: [], ...extra },
  });

  it('a count of one reads in the singular: « 1 zone », « 1 commit », « 1 seen »', async () => {
    // One session on the commit's own doc: one lane, one commit, one robot seen.
    answer({ discovered: [found('one', [`${TREE}/docs/architecture/156_pinned-orb.md`])] });
    mount();
    const stats = await screen.findByTestId('chantier-stats');
    await waitFor(() => expect(stats.textContent).toContain('1 commit'));
    const parts = [...stats.querySelectorAll(':scope > span')].map(s => s.textContent);
    expect(parts).toEqual(expect.arrayContaining(['1 zone', '1 commit', '1 seen less than 5 min ago']));
    expect(parts).not.toContain('1 zones');
    expect(parts).not.toContain('1 commits');
  });

  it('a cardless session says how many repository files it wrote, never « not counted » above its file list', async () => {
    answer({ discovered: [found('c1', [`${TREE}/docs/architecture/156_pinned-orb.md`], { subagents: ['Explore'] })] });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-c1"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[data-testid="chantier-robot-c1"]') as Element);
    const panel = screen.getByTestId('chantier-session').textContent ?? '';
    expect(panel).toContain('1 repository file written');
    expect(panel).toContain('1 subagent');
    expect(panel).not.toContain('1 subagents');
    expect(panel).not.toContain('files not counted');
  });

  it('a file written from a worktree and from the main tree counts once', async () => {
    answer({ discovered: [found('c2', ['C:/a/docs/architecture/156_pinned-orb.md', 'C:/b/docs/architecture/156_pinned-orb.md', 'C:/a/x.ts'], {
      relPaths: ['docs/architecture/156_pinned-orb.md', 'docs/architecture/156_pinned-orb.md', 'x.ts'],
    })] });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-c2"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[data-testid="chantier-robot-c2"]') as Element);
    expect(screen.getByTestId('chantier-session').textContent).toContain('2 repository files written');
  });

  it('the robots past the lane\'s five are listed under their lane\'s name, not loose under the folded zones', async () => {
    answer({ discovered: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'].map(s => found(s, [`${TREE}/docs/architecture/156_pinned-orb.md`])) });
    mount();
    const rest = await screen.findByTestId('chantier-overflow');
    expect(rest.textContent).toContain('2 more on “doc 156”');
    expect(rest.querySelectorAll('button')).toHaveLength(2);
  });
});

describe('ChantierWidget — the sessions that started one another (doc 158 §16)', () => {
  const at = (session: string, title: string) => ({
    session, transcript: `C:/t/${session}.jsonl`, tree: TREE, title, seenAt: Date.now() - 60_000,
    result: { ok: true, paths: [`${TREE}/docs/architecture/156_pinned-orb.md`], capped: false, subagents: [], receipt: false, shas: [] },
  });
  const lineage = [
    { session: 'kid', parent: 'mom', parentUnread: false, title: 'Kid' },
    { session: 'mom', parent: 'gran', parentUnread: false, title: 'Mom' },
    { session: 'gran', parent: null, parentUnread: false, title: 'Grandmother, finished last week' },
  ];

  it('a child stands after its parent, smaller and tied to it, and the lane is not a crowd', async () => {
    answer({ discovered: [at('kid', 'Kid'), at('mom', 'Mom')], lineage });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-family-tie"]')).toBeTruthy());
    const robots = [...container.querySelectorAll('[data-testid^="chantier-robot-"][role="button"]')];
    expect(robots.map(r => r.getAttribute('data-testid'))).toEqual(['chantier-robot-mom', 'chantier-robot-kid']);
    expect(robots.map(r => r.getAttribute('data-nested'))).toEqual(['false', 'true']);
    expect(container.querySelector('[data-testid="chantier-lane-doc:156"]')?.getAttribute('data-crowd')).toBe('false');
  });

  it('the panel says who started it, by a button when on the board, by name when not', async () => {
    answer({ discovered: [at('kid', 'Kid'), at('mom', 'Mom')], lineage });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-mom"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[data-testid="chantier-robot-mom"]') as Element);
    const by = screen.getByTestId('chantier-spawned-by');
    expect(by.textContent).toContain('Started by');
    expect(by.textContent).toContain('Grandmother, finished last week');
    expect(by.querySelector('button')).toBeNull();
    expect(screen.getByTestId('chantier-spawned').textContent).toContain('Sessions it started, in the window:');
    fireEvent.click(screen.getByTestId('chantier-spawned').querySelector('button') as Element);
    expect(container.querySelector('[data-testid="chantier-robot-kid"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('🎭 without a record, nothing is said about who started it', async () => {
    answer({ discovered: [at('lone', 'Lone')], lineage: [] });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-lone"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[data-testid="chantier-robot-lone"]') as Element);
    expect(screen.queryByTestId('chantier-spawned-by')).toBeNull();
    expect(screen.queryByTestId('chantier-spawned')).toBeNull();
  });

  it('a parent whose record could not be read is « another session », not nobody', async () => {
    answer({ discovered: [at('orphan', 'Orphan')], lineage: [{ session: 'orphan', parent: null, parentUnread: true, title: 'Orphan' }] });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-orphan"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[data-testid="chantier-robot-orphan"]') as Element);
    expect(screen.getByTestId('chantier-spawned-by').textContent).toContain('could not be read');
  });
});

describe('ChantierWidget — the panel opens on the right of the frise (doc 158 §18)', () => {
  it('a pressed robot opens its panel beside the frise, not under it, and ✕ gives the width back', async () => {
    seed();
    const { container } = mount();
    await waitFor(() => expect(container.querySelector(`[data-testid="chantier-robot-${S1}"]`)).toBeTruthy());
    // Nothing pressed: the panel is the summary, with no ✕ (§23).
    expect(screen.getByTestId('chantier-side').contains(screen.getByTestId('chantier-summary'))).toBe(true);
    expect(screen.queryByTestId('chantier-side-close')).toBeNull();
    fireEvent.click(container.querySelector(`[data-testid="chantier-robot-${S1}"]`) as Element);
    const side = screen.getByTestId('chantier-side');
    expect(side.contains(screen.getByTestId('chantier-session'))).toBe(true);
    expect(screen.queryByTestId('chantier-summary')).toBeNull();
    expect(screen.getByTestId('chantier-main').contains(screen.getByTestId('chantier-session'))).toBe(false);
    expect(side.parentElement).toBe(screen.getByTestId('chantier-main').parentElement);
    fireEvent.click(screen.getByRole('button', { name: 'Close the panel' }));
    expect(screen.queryByTestId('chantier-session')).toBeNull();
    expect(screen.getByTestId('chantier-summary')).toBeTruthy();
    expect(container.querySelector(`[data-testid="chantier-robot-${S1}"]`)?.getAttribute('aria-pressed')).toBe('false');
  });

  it('a pressed bead says its commit in the same panel', async () => {
    seed();
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-bead"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[data-testid="chantier-bead"]') as Element);
    expect(screen.getByTestId('chantier-side').contains(screen.getByTestId('chantier-info'))).toBe(true);
  });
});

describe('ChantierWidget — free the memory waits for a declared worker too', () => {
  it('is not offered while an agent says it is working, even unseen for twenty minutes', async () => {
    publishCards(agentSourceId(S1), [{
      id: S1, title: 'Long build', tone: 'live', state: 'working', tree: TREE,
      seenAt: new Date(Date.now() - 20 * 60_000).toISOString(),
      stats: { files: 3, subagents: 0, transcript: `C:/t/${S1}.jsonl` },
    }], Date.now());
    pinCard(agentSourceId(S1), S1, { level: 'plane' });
    mount();
    await waitFor(() => expect(read()).toHaveBeenCalled());
    expect(screen.queryByText('Free the agents’ memory')).toBeNull();
  });
});
