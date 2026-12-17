// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierWidget.lanes.test.tsx — every zone, unfolded (doc 158 §17): the
 * folded count is the button that unfolds, the choice is remembered per
 * viewer, and the unfolded board is dense where a lane carries no robot.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRef } from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import ChantierWidget from './ChantierWidget';
import { publishCards, resetCockpitForTests } from '../canvas/cockpit/cockpitStore';
import { agentSourceId } from '../canvas/cockpit/agentDoor';
import { UNFOLD_KEY } from './chantier/useChantier';
import { mockMnemo } from '../../../../test/setup';

const S1 = 'aaaaaaaa-0000-0000-0000-000000000001';
const TREE = 'C:/repo';
const read = () => mockMnemo.chantier.read as unknown as ReturnType<typeof vi.fn>;
/** Twelve docs, one commit each: twelve lanes of beads, three past the default nine. */
const DOCS = Array.from({ length: 12 }, (_, i) => 201 + i);

function answer() {
  read().mockResolvedValue({
    success: true,
    data: {
      commits: DOCS.map((doc, i) => ({
        sha: String(i).padStart(40, '0'), at: Date.now() - (i + 1) * 10 * 60_000, type: 'feat', scope: 'x',
        subject: `feat: x (doc ${doc})`, files: [], onHead: true,
      })),
      docTitles: {}, sessions: {}, gitErrors: {}, trees: [TREE], windowHours: 24, commitsCapped: false,
    },
  });
}

/** A working session main has not placed: its robot stands on the « no zone » lane. */
function seedRobot() {
  publishCards(agentSourceId(S1), [{
    id: S1, title: 'Orbe épinglée', tone: 'live', state: 'working', tree: TREE,
    seenAt: new Date(Date.now() - 60_000).toISOString(),
    stats: { files: 3, subagents: 0, transcript: `C:/t/${S1}.jsonl` },
  }], Date.now());
}

function mount() {
  return render(
    <ChantierWidget id="chantier" initialX={0} initialY={0} zIndex={1} canvasRef={createRef<HTMLDivElement>()} others={[]}
      onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()} />,
  );
}

const lanes = (root: HTMLElement) => root.querySelectorAll('[data-testid^="chantier-lane-"]');
const boardHeight = () => Number(screen.getByTestId('chantier-board').getAttribute('height'));

beforeEach(() => {
  resetCockpitForTests();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  answer();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('ChantierWidget — every zone', () => {
  it('the folded count unfolds every zone, and the choice is remembered on the next open', async () => {
    const first = mount();
    await waitFor(() => expect(lanes(first.container)).toHaveLength(9));
    const unfold = screen.getByTestId('chantier-unfold');
    expect(unfold.textContent).toContain('3 zones with no agent at work, folded');
    // Folded: nine lanes of beads at the full height.
    expect(boardHeight()).toBe(22 + 9 * 56 + 4);

    fireEvent.click(unfold);
    expect(lanes(first.container)).toHaveLength(12);
    expect(screen.queryByTestId('chantier-unfold')).toBeNull();
    expect(localStorage.getItem(UNFOLD_KEY)).toBe('1');
    // Unfolded: a lane of beads alone is drawn lower, so twelve lanes take less room than nine did.
    expect(boardHeight()).toBe(22 + 12 * 38 + 4);

    first.unmount();
    const again = mount();
    await waitFor(() => expect(lanes(again.container)).toHaveLength(12));
    expect(screen.getByTestId('chantier-lanes-toggle').getAttribute('aria-pressed')).toBe('true');
  });

  it('folds back from the place the count stood, and from the header toggle', async () => {
    localStorage.setItem(UNFOLD_KEY, '1');
    const { container } = mount();
    await waitFor(() => expect(lanes(container)).toHaveLength(12));
    fireEvent.click(screen.getByTestId('chantier-fold'));
    expect(lanes(container)).toHaveLength(9);
    expect(localStorage.getItem(UNFOLD_KEY)).toBe('0');
    expect(screen.queryByTestId('chantier-fold')).toBeNull();

    const toggle = screen.getByTestId('chantier-lanes-toggle');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Show every zone');
    fireEvent.click(toggle);
    expect(lanes(container)).toHaveLength(12);
  });

  it('a lane with a robot keeps its full height on the dense board', async () => {
    localStorage.setItem(UNFOLD_KEY, '1');
    seedRobot();
    const { container } = mount();
    await waitFor(() => expect(lanes(container)).toHaveLength(13));
    expect(container.querySelector('[data-testid="chantier-lane-none"]')?.getAttribute('data-height')).toBe('56');
    expect(container.querySelector('[data-testid="chantier-lane-doc:201"]')?.getAttribute('data-height')).toBe('38');
    expect(boardHeight()).toBe(22 + 56 + 12 * 38 + 4);
  });

  it('offers no toggle when nothing is folded and nothing would fold', async () => {
    read().mockResolvedValue({
      success: true,
      data: {
        commits: [{ sha: 'a'.repeat(40), at: Date.now() - 30 * 60_000, type: 'feat', scope: 'x', subject: 'feat: x (doc 156)', files: [], onHead: true }],
        docTitles: {}, sessions: {}, gitErrors: {}, trees: [TREE], windowHours: 24, commitsCapped: false,
      },
    });
    const { container } = mount();
    await waitFor(() => expect(lanes(container)).toHaveLength(1));
    expect(screen.queryByTestId('chantier-lanes-toggle')).toBeNull();
    expect(screen.queryByTestId('chantier-unfold')).toBeNull();
    expect(screen.queryByTestId('chantier-fold')).toBeNull();
  });
});
