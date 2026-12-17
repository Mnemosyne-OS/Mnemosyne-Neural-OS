// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierWidget.test.tsx — the window on the real cockpit store and a mocked
 * main (doc 158): what it asks main, where it puts a session, and the two
 * things a hidden card used to do and a robot must do now — stop the taskbar
 * flash on a press, and take a reply.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRef } from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import ChantierWidget from './ChantierWidget';
import { publishCards, resetCockpitForTests } from '../canvas/cockpit/cockpitStore';
import { answerExternalUpdate, agentSourceId } from '../canvas/cockpit/agentDoor';
import { attentionHolders, resetWindowAttention } from '../../lib/windowAttention';
import { mockMnemo } from '../../../../test/setup';

const S1 = 'aaaaaaaa-0000-0000-0000-000000000001';
const TREE = 'C:/repo';
const read = () => mockMnemo.chantier.read as unknown as ReturnType<typeof vi.fn>;

function seedSession(session = S1, extra: Record<string, unknown> = {}) {
  publishCards(agentSourceId(session), [{
    id: session, title: 'Orbe épinglée', tone: 'live', state: 'working', tree: TREE,
    seenAt: new Date(Date.now() - 60_000).toISOString(),
    stats: { files: 3, subagents: 2, transcript: `C:/t/${session}.jsonl` },
    ...extra,
  }], Date.now());
}

function answer(sessions: Record<string, unknown>) {
  read().mockResolvedValue({
    success: true,
    data: {
      commits: [{
        sha: 'a'.repeat(40), at: Date.now() - 30 * 60_000, type: 'feat', scope: 'orb',
        subject: 'feat(orb): « orb only » is the default (doc 156 §6)',
        files: ['apps/infinity-edition/src/renderer/src/components/shell/floatingOrb/a.tsx'], onHead: true,
      }],
      docTitles: { 156: 'Épingler l’orbe' },
      sessions, gitErrors: {}, trees: [TREE],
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
  resetWindowAttention();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  (mockMnemo.window.attention as unknown) = vi.fn();
  answer({});
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('ChantierWidget', () => {
  it('asks main about every coding session the cockpit knows, with its transcript and tree', async () => {
    seedSession();
    mount();
    await waitFor(() => expect(read()).toHaveBeenCalled());
    expect(read().mock.calls[0]?.[0]).toMatchObject({
      sessions: [{ session: S1, transcript: `C:/t/${S1}.jsonl`, tree: TREE }],
    });
  });

  it('puts the session on the lane of the doc it wrote, with its validator green only on a receipt', async () => {
    seedSession();
    answer({ [S1]: { ok: true, paths: [`${TREE}/docs/architecture/156_pinned-orb.md`], capped: false, subagents: ['verificateur-logique', 'Explore'], receipt: true } });
    const { container } = mount();
    // The robot exists before main answers (on the « no zone » lane): wait for it on ITS lane.
    await waitFor(() => expect(container.querySelector(`[data-testid="chantier-lane-doc:156"] [data-testid="chantier-robot-${S1}"]`)).toBeTruthy());
    const lane = container.querySelector('[data-testid="chantier-lane-doc:156"]');
    expect(lane?.querySelector(`[data-testid="chantier-robot-${S1}"]`)).toBeTruthy();
    expect(lane?.querySelectorAll('[data-testid="chantier-bead"]')).toHaveLength(1);
    const validators = [...container.querySelectorAll('[data-testid="chantier-validator"]')];
    expect(validators.map(v => v.getAttribute('data-ok'))).toEqual(['true']);
  });

  it('a press on the robot opens its session, says where its zone came from, and offers the reply', async () => {
    seedSession();
    answer({ [S1]: { ok: true, paths: [`${TREE}/docs/architecture/156_pinned-orb.md`], capped: false, subagents: [], receipt: false } });
    const { container } = mount();
    // The robot exists before main answers (on the « no zone » lane): wait for it on ITS lane.
    await waitFor(() => expect(container.querySelector(`[data-testid="chantier-lane-doc:156"] [data-testid="chantier-robot-${S1}"]`)).toBeTruthy());
    fireEvent.click(container.querySelector(`[data-testid="chantier-robot-${S1}"]`) as Element);
    const panel = screen.getByTestId('chantier-session');
    expect(panel.textContent).toContain('Zone: Épingler l’orbe, read in the files written');
    expect(screen.getByRole('button', { name: 'Reply' })).toBeTruthy();
  });

  it('🚨 the press on a robot stops the taskbar flash its card used to stop', async () => {
    answerExternalUpdate({
      requestId: 'r', session: S1, state: 'waiting', source: 'x', tree: TREE,
      stats: { files: 1, transcript: `C:/t/${S1}.jsonl` },
    });
    expect(attentionHolders()).toEqual([agentSourceId(S1)]);
    const { container } = mount();
    await waitFor(() => expect(container.querySelector(`[data-testid="chantier-robot-${S1}"]`)).toBeTruthy());
    const robot = container.querySelector(`[data-testid="chantier-robot-${S1}"]`) as Element;
    expect(robot.getAttribute('data-status')).toBe('waiting');
    fireEvent.click(robot);
    expect(attentionHolders()).toEqual([]);
  });

  it('keeps the robot of a session main could not read, and says why', async () => {
    seedSession();
    answer({ [S1]: { ok: false, error: 'TRANSCRIPT_REFUSED' } });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector(`[data-testid="chantier-robot-${S1}"]`)).toBeTruthy());
    fireEvent.click(container.querySelector(`[data-testid="chantier-robot-${S1}"]`) as Element);
    await waitFor(() => expect(screen.getByTestId('chantier-session').textContent).toContain('TRANSCRIPT_REFUSED'));
  });

  it('a bead knows the robot that laid it: same colour, lit and tied when the robot is pressed (doc 158 §10)', async () => {
    seedSession();
    // The answer's only commit is `a` × 40; this session's transcript printed `[main aaaaaaaaa]`.
    answer({ [S1]: { ok: true, paths: [`${TREE}/docs/architecture/156_pinned-orb.md`], capped: false, subagents: [], receipt: false, shas: ['aaaaaaaaa'] } });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-bead"]')?.getAttribute('data-recorded-by')).toBe(S1));
    expect(container.querySelector('[data-testid="chantier-robot-plate"]')).toBeTruthy();
    expect(screen.getByTestId('chantier-stat-linked').textContent).toBe('1 of 1 tied to its robot');
    expect(container.querySelector('[data-testid="chantier-bead"] title')?.textContent).toContain('laid by Orbe épinglée');

    fireEvent.click(container.querySelector(`[data-testid="chantier-robot-${S1}"]`) as Element);
    expect(container.querySelector('[data-testid="chantier-bead"]')?.getAttribute('data-lit')).toBe('true');
    expect(container.querySelectorAll('[data-testid="chantier-tie"]')).toHaveLength(1);
    expect(screen.getByTestId('chantier-laid').textContent).toBe('Commits laid: 1 (its transcript records them)');

    // Pressing the bead opens the robot that laid it (the press on the robot closed it first).
    fireEvent.click(container.querySelector(`[data-testid="chantier-robot-${S1}"]`) as Element);
    expect(screen.queryByTestId('chantier-session')).toBeNull();
    fireEvent.click(container.querySelector('[data-testid="chantier-bead"]') as Element);
    expect(screen.getByTestId('chantier-session')).toBeTruthy();
    expect(screen.getByTestId('chantier-info').textContent).toContain('laid by Orbe épinglée');
  });

  it('a QUIET commit is tied by the command the session ran, its subject and its time (doc 158 §13)', async () => {
    seedSession();
    // No sha line (git commit -q), only the command: same subject, two minutes before the commit.
    answer({ [S1]: {
      ok: true, paths: [`${TREE}/docs/architecture/156_pinned-orb.md`], capped: false, subagents: [], receipt: false, shas: [],
      commands: [{ subject: 'feat(orb): « orb only » is the default (doc 156 §6)', at: Date.now() - 32 * 60_000 }],
    } });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-bead"]')?.getAttribute('data-recorded-by')).toBe(S1));
    expect(screen.getByTestId('chantier-stat-linked').textContent).toBe('1 of 1 tied to its robot');
  });

  it('🎭 a bead with no record wears nothing, and its press opens no robot', async () => {
    seedSession();
    answer({ [S1]: { ok: true, paths: [`${TREE}/docs/architecture/156_pinned-orb.md`], capped: false, subagents: [], receipt: false, shas: [] } });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector(`[data-testid="chantier-lane-doc:156"] [data-testid="chantier-robot-${S1}"]`)).toBeTruthy());
    expect(container.querySelector('[data-testid="chantier-bead"]')?.getAttribute('data-recorded-by')).toBe('');
    expect(container.querySelector('[data-testid="chantier-robot-plate"]')).toBeNull();
    fireEvent.click(container.querySelector('[data-testid="chantier-bead"]') as Element);
    expect(screen.queryByTestId('chantier-session')).toBeNull();
    fireEvent.click(container.querySelector(`[data-testid="chantier-robot-${S1}"]`) as Element);
    expect(screen.getByTestId('chantier-laid').textContent).toBe('0 commits recorded in the part of its transcript read');
  });

  it('🎭 a bead two sessions claim names neither: no colour, no plate, its press opens no robot', async () => {
    const S2 = 'aaaaaaaa-0000-0000-0000-000000000002';
    seedSession(S1);
    seedSession(S2, { title: 'Fourche' });
    const same = { ok: true, paths: [`${TREE}/docs/architecture/156_pinned-orb.md`], capped: false, subagents: [], receipt: false, shas: ['aaaaaaaaa'] };
    answer({ [S1]: same, [S2]: same });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-bead"]')?.getAttribute('data-recorded-by')).toBe(`${S1} ${S2}`));
    const bead = container.querySelector('[data-testid="chantier-bead"]') as Element;
    expect(bead.getAttribute('data-author')).toBe('');
    expect(bead.querySelector('title')?.textContent).toContain('claimed by 2 sessions, not decided');
    expect(container.querySelector('[data-testid="chantier-robot-plate"]')).toBeNull();
    fireEvent.click(bead);
    expect(screen.queryByTestId('chantier-session')).toBeNull();
  });

  it('🎭 says nothing about commits when main did not say (an older main sends no shas)', async () => {
    seedSession();
    answer({ [S1]: { ok: true, paths: [`${TREE}/docs/architecture/156_pinned-orb.md`], capped: false, subagents: [], receipt: false } });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector(`[data-testid="chantier-lane-doc:156"] [data-testid="chantier-robot-${S1}"]`)).toBeTruthy());
    fireEvent.click(container.querySelector(`[data-testid="chantier-robot-${S1}"]`) as Element);
    expect(screen.queryByTestId('chantier-laid')).toBeNull();
  });

  it('says main could not read when it has nothing else to show', async () => {
    read().mockResolvedValue({ success: false, error: 'READ_FAILED' });
    mount();
    expect((await screen.findByTestId('chantier-error')).textContent).toContain('READ_FAILED');
  });

  it('remembers the trees it read, and asks for them again on the next open', async () => {
    seedSession();
    const first = mount();
    await waitFor(() => expect(read()).toHaveBeenCalled());
    await waitFor(() => expect(localStorage.getItem('mnemo:chantier:trees')).toBe(JSON.stringify([TREE])));
    first.unmount();
    resetCockpitForTests();
    read().mockClear();
    mount();
    await waitFor(() => expect(read()).toHaveBeenCalled());
    expect(read().mock.calls[0]?.[0]).toMatchObject({ sessions: [], trees: [TREE] });
  });
});
