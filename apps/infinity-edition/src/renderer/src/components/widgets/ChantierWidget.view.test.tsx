// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierWidget.view.test.tsx — the agents' settings in the IDE Timeline
 * window (doc 158 §21): the panel that says what was read, the human's switch
 * back to the raw view, the instructions to copy, the milestones ahead and the
 * hidden beads still counted.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRef } from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import ChantierWidget from './ChantierWidget';
import { resetCockpitForTests } from '../canvas/cockpit/cockpitStore';
import { mockMnemo } from '../../../../test/setup';

vi.mock('../../hooks/useFarView', () => ({ useFarView: () => false }));

const TREE = 'C:/repo';
const FILE = 'C:/repo/.claude/ide-timeline.json';
const read = () => mockMnemo.chantier.read as unknown as ReturnType<typeof vi.fn>;
const NOW = Date.now();
const commit = (doc: number, type: string, minutesAgo: number) => ({
  // Hex only: a safe point is matched by a real sha prefix.
  sha: `${doc}${minutesAgo}${type === 'feat' ? 'f' : type === 'fix' ? 'e' : 'c'}`.padEnd(40, 'a'), at: NOW - minutesAgo * 60_000, type, scope: '', subject: `${type}: x (doc ${doc})`, files: [], onHead: true,
});

function answer(views: unknown[]) {
  read().mockResolvedValue({
    success: true,
    data: {
      commits: [commit(31, 'feat', 10), commit(84, 'chore', 20), commit(30, 'fix', 30)],
      docTitles: { 31: 'Voice', 84: 'Hybrid retrieval', 30: 'Retrieval scaling' }, sessions: {}, gitErrors: {}, trees: [TREE],
      windowHours: 24, commitsCapped: false, discovered: [], mail: [], mailUnlistable: [], views,
    },
  });
}
const settings = (raw: unknown) => [{ tree: TREE, file: FILE, mtimeMs: NOW - 120_000, raw }];

function mount() {
  return render(
    <ChantierWidget id="chantier" initialX={0} initialY={0} zIndex={1} canvasRef={createRef<HTMLDivElement>()} others={[]}
      onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()} />,
  );
}
const laneKeys = (c: HTMLElement) => [...c.querySelectorAll('[data-testid^="chantier-lane-"][data-crowd]')].map(n => n.getAttribute('data-testid'));

beforeEach(() => {
  resetCockpitForTests();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the agents\' settings in the window', () => {
  it('merges the zones it names, and the human can switch back to the raw view', async () => {
    answer(settings({ by: 'Retrieval session', zones: [{ id: 'retrieval', label: 'Retrieval', match: ['doc:84', 'doc:30'], color: 'violet' }] }));
    const { container } = mount();
    await waitFor(() => expect(laneKeys(container)).toContain('chantier-lane-custom:retrieval'));
    expect(container.querySelector('[data-testid="chantier-zone-color"]')).toBeTruthy();
    fireEvent.click(screen.getByTestId('chantier-view-btn'));
    const panel = screen.getByTestId('chantier-view-panel');
    expect(panel.textContent).toContain('Written by Retrieval session (declared)');
    fireEvent.click(screen.getByTestId('chantier-view-raw'));
    await waitFor(() => expect(laneKeys(container)).toContain('chantier-lane-doc:84'));
    expect(laneKeys(container)).not.toContain('chantier-lane-custom:retrieval');
    expect(localStorage.getItem('mnemo:chantier:rawView')).toBe('1');
  });

  it('names the fields it ignored, and says an unreadable file with the parser\'s words', async () => {
    answer(settings({ colour: 'red' }));
    const first = mount();
    fireEvent.click(await screen.findByTestId('chantier-view-btn'));
    await waitFor(() => expect(screen.getByTestId('chantier-view-ignored').textContent).toContain('colour'));
    first.unmount();
    answer([{ tree: TREE, file: FILE, error: 'Unexpected token } in JSON at position 12' }]);
    mount();
    fireEvent.click(await screen.findByTestId('chantier-view-btn'));
    await waitFor(() => expect(screen.getByTestId('chantier-view-error').textContent).toContain('position 12'));
  });

  it('copies instructions that carry the zone keys on the frise right now', async () => {
    answer([]);
    mount();
    fireEvent.click(await screen.findByTestId('chantier-view-btn'));
    await waitFor(() => expect(screen.getByTestId('chantier-view-panel').textContent).toContain('No .claude/ide-timeline.json yet'));
    fireEvent.click(screen.getByTestId('chantier-view-copy'));
    await waitFor(() => expect(mockMnemo.dialog.copyText).toHaveBeenCalled());
    const text = (mockMnemo.dialog.copyText as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as string;
    expect(text).toContain('- doc:31  Voice');
    expect(await screen.findByText('Copied: paste it to your agent.')).toBeTruthy();
  });

  it('says the milestones ahead, renames the beads and still counts the hidden ones', async () => {
    const ahead = new Date(NOW + 15 * 86_400_000).toISOString().slice(0, 10);
    answer(settings({ milestones: [{ at: ahead, label: 'Release 1.9' }], beads: { names: { feat: 'new' }, hide: ['other'] } }));
    const { container } = mount();
    expect((await screen.findByTestId('chantier-milestone-ahead')).textContent).toContain('Release 1.9');
    expect(screen.getByTestId('chantier-stats').textContent).toContain('new');
    expect(screen.getByTestId('chantier-stat-commits').textContent).toContain('3 commits · 1 hidden');
    expect(container.querySelectorAll('[data-testid="chantier-bead"][data-kind="other"]')).toHaveLength(0);
  });

  it('a zone\'s name opens its note, said by whom, and its plan with the progress on the lane', async () => {
    answer(settings({ by: 'Voice session', zones: [{ id: 'voice', label: 'Voice', match: ['doc:31'], note: 'Dictation works.', plan: [
      { label: 'Dictation', state: 'done' }, { label: 'Wake word', state: 'doing' }, { label: 'Settings', state: 'todo' },
    ] }] }));
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-plan-progress"]')?.textContent).toBe('1/3'));
    fireEvent.click(container.querySelector('[data-testid="chantier-lane-custom:voice"] [data-testid="chantier-zone-title"]') as Element);
    const panel = screen.getByTestId('chantier-zone-panel');
    expect(screen.getByTestId('chantier-side').contains(panel)).toBe(true);
    expect(screen.getByTestId('chantier-zone-note').textContent).toContain('said by Voice session');
    expect(screen.getByTestId('chantier-zone-plan').textContent).toContain('1 of 3 done (declared)');
    expect([...panel.querySelectorAll('[data-plan-state]')].map(n => n.getAttribute('data-plan-state'))).toEqual(['done', 'doing', 'todo']);
  });

  it('flags a safe point on its bead, lists one outside the window, and simple mode drops the git counters', async () => {
    answer(settings({ simple: true, safePoints: [
      { commit: commit(31, 'feat', 10).sha.slice(0, 9), label: 'Voice works' }, { commit: 'abcdef1234', label: 'Older' },
    ] }));
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-safe-point"]')).toBeTruthy());
    expect(screen.queryByTestId('chantier-stat-linked')).toBeNull();
    fireEvent.click(screen.getByTestId('chantier-view-btn'));
    const rows = [...screen.getByTestId('chantier-safe-points').querySelectorAll('[data-testid="chantier-safe-point-row"]')];
    expect(rows.map(r => r.textContent)).toEqual([expect.stringContaining('Voice works'), expect.stringContaining('outside the window read')]);
  });

  it('a robot\'s panel shows the key an agent writes to name its zone', async () => {
    read().mockResolvedValue({
      success: true,
      data: {
        commits: [], docTitles: {}, sessions: {}, gitErrors: {}, trees: [TREE], windowHours: 24, commitsCapped: false, mail: [], views: [],
        discovered: [{ session: 's1', transcript: 'C:/t/s1.jsonl', tree: TREE, title: 'S1', seenAt: NOW - 60_000,
          result: { ok: true, paths: [`${TREE}/docs/architecture/156_pinned-orb.md`], capped: false, subagents: [], receipt: false, shas: [] } }],
      },
    });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-s1"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[data-testid="chantier-robot-s1"]') as Element);
    expect(screen.getByTestId('chantier-zone-key').textContent).toContain('doc:156');
  });
});
