// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierWidget.mail.test.tsx — the agent mailbox on the IDE Timeline (doc
 * 158 §20): the envelope that waits on its robot, the motions between two
 * reads, the whole box in the right panel, and a reply that reads at once.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRef } from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import ChantierWidget from './ChantierWidget';
import { resetCockpitForTests, publishCards } from '../canvas/cockpit/cockpitStore';
import { agentSourceId } from '../canvas/cockpit/agentDoor';
import { mockMnemo } from '../../../../test/setup';

vi.mock('../../hooks/useFarView', () => ({ useFarView: () => false }));

const TREE = 'C:/repo';
const read = () => mockMnemo.chantier.read as unknown as ReturnType<typeof vi.fn>;
const NOW = Date.now();

const robot = (session: string, title: string) => ({
  session, transcript: `C:/t/${session}.jsonl`, tree: TREE, title, seenAt: NOW - 60_000,
  result: { ok: true, paths: [`${TREE}/docs/architecture/156_pinned-orb.md`], capped: false, subagents: [], receipt: false, shas: [] },
});
const letter = (id: string, extra: Record<string, unknown> = {}) => ({
  id, tree: TREE, from: 'Writer', to: 'reader', at: NOW - 5 * 60_000, subject: `Subject ${id}`, body: `Body ${id}`, deliveredTo: [], ...extra,
});

function answer(mail: unknown[], extra: Record<string, unknown> = {}) {
  read().mockResolvedValue({
    success: true,
    data: {
      commits: [], docTitles: {}, sessions: {}, gitErrors: {}, trees: [TREE], windowHours: 24, commitsCapped: false,
      discovered: [robot('writer', 'Writer'), robot('reader', 'Reader')], mail, mailUnlistable: [], ...extra,
    },
  });
}

function mount() {
  return render(
    <ChantierWidget id="chantier" initialX={0} initialY={0} zIndex={1} canvasRef={createRef<HTMLDivElement>()} others={[]}
      onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()} />,
  );
}

const mailOf = (c: HTMLElement, session: string) => c.querySelector(`[data-testid="chantier-robot-${session}"] [data-testid="chantier-mail"]`);

beforeEach(() => {
  resetCockpitForTests();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the envelope that waits', () => {
  it('sits on the robot the message names, not on its sender, and breathes without a motion', async () => {
    answer([letter('a')]);
    const { container } = mount();
    await waitFor(() => expect(mailOf(container, 'reader')).toBeTruthy());
    expect(mailOf(container, 'reader')?.getAttribute('data-mail-pending')).toBe('1');
    expect(mailOf(container, 'reader')?.getAttribute('data-mail-fx')).toBe('');
    expect(mailOf(container, 'writer')).toBeNull();
  });

  it('a broadcast and a delivered message put no envelope on any robot', async () => {
    answer([letter('b', { to: '*' }), letter('c', { deliveredTo: ['reader'] })]);
    const { container } = mount();
    await screen.findByTestId('chantier-mail-chip');
    expect(container.querySelector('[data-testid="chantier-mail"]')).toBeNull();
  });
});

describe('what moved between two reads', () => {
  it('🎭 opening the window plays nothing, then a delivery is opened and a new letter leaves and lands', async () => {
    answer([letter('a')]);
    const { container } = mount();
    await waitFor(() => expect(mailOf(container, 'reader')).toBeTruthy());
    expect(container.querySelector('[data-mail-fx="read"], [data-mail-fx="in"], [data-mail-fx="out"]')).toBeNull();

    answer([letter('a', { deliveredTo: ['reader'] }), letter('n', { at: NOW - 1_000 })]);
    fireEvent.click(screen.getByTestId('chantier-refresh'));
    await waitFor(() => expect(mailOf(container, 'writer')?.getAttribute('data-mail-fx')).toBe('out'));
    // The new letter lands on the reader; its delivered one was opened in the same read: the last motion wins.
    expect(['in', 'read']).toContain(mailOf(container, 'reader')?.getAttribute('data-mail-fx'));
  });
});

describe('the mailbox in the right panel', () => {
  it('the chip counts the box and what waits, and opens every row with its state', async () => {
    answer([letter('a'), letter('b', { to: '*', deliveredTo: ['x', 'y'] })]);
    mount();
    const chip = await screen.findByTestId('chantier-mail-chip');
    expect(chip.textContent).toContain('2 messages');
    expect(chip.textContent).toContain('1 waiting');
    fireEvent.click(chip);
    const box = screen.getByTestId('chantier-mailbox');
    expect(screen.getByTestId('chantier-side').contains(box)).toBe(true);
    const rows = [...box.querySelectorAll('[data-testid="chantier-mail-row"]')];
    expect(rows.map(r => r.getAttribute('data-mail-state')).sort()).toEqual(['broadcast', 'pending']);
    expect(box.textContent).toContain('delivered to 2 sessions');
    expect(box.textContent).toContain('Writer → Reader');
  });

  it('🎭 a mailbox that could not be listed is said, not shown empty', async () => {
    answer([], { mailUnlistable: [TREE] });
    mount();
    fireEvent.click(await screen.findByTestId('chantier-mail-chip'));
    expect(screen.getByTestId('chantier-mailbox').textContent).toContain('Mailbox unreadable in C:/repo');
  });

  it('a robot\'s panel lists its own mail and counts what waits from the box', async () => {
    answer([letter('a'), letter('z', { to: 'nobody', from: 'someone' })]);
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-reader"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[data-testid="chantier-robot-reader"]') as Element);
    const own = screen.getByTestId('chantier-session-mail');
    expect(own.querySelectorAll('[data-testid="chantier-mail-row"]')).toHaveLength(1);
    expect(screen.getByTestId('chantier-session').textContent).toContain('Subject a');
  });
});

describe('a reply typed on a robot', () => {
  it('reads the mailbox at once once main wrote it', async () => {
    const S = 'card-session';
    publishCards(agentSourceId(S), [{
      id: S, title: 'Card', tone: 'live', state: 'working', tree: TREE,
      seenAt: new Date(NOW - 60_000).toISOString(),
      stats: { files: 1, subagents: 0, transcript: `C:/t/${S}.jsonl` },
    }], NOW);
    answer([]);
    (mockMnemo.cockpit.reply as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true });
    const { container } = mount();
    await waitFor(() => expect(container.querySelector(`[data-testid="chantier-robot-${S}"]`)).toBeTruthy());
    fireEvent.click(container.querySelector(`[data-testid="chantier-robot-${S}"]`) as Element);
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } });
    const before = read().mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(read().mock.calls.length).toBeGreaterThan(before));
  });
});
