// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * spineLegendWiring.test — the family strip as it reaches the screen.
 *
 * The model has its own tests. This is the first file to MOUNT the neural map
 * view, because the strip being bounded in a pure function and the strip being
 * bounded above the map are two different claims, and only the second one is
 * what was reported.
 *
 * 🪤 The hidden-families choice is read from localStorage on mount, so every
 * case here clears it first: a leftover key from another test would decide
 * which chips are on the strip.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NoteNeuralMapView from './NoteNeuralMapView';
import { SPINE_CHIPS_MAX } from './notesNeuralMap';

const HIDDEN_KEY = 'mnemo:notes_neuralmap_hidden';

/** A corpus of `counts` notes per family, shaped like the real topology. */
function topology(counts: Record<string, number>) {
  const nodes: Array<{ id: number; filePath: string; spineType: string }> = [];
  let id = 0;
  for (const [spine, n] of Object.entries(counts)) {
    for (let i = 0; i < n; i++) {
      nodes.push({ id: id++, filePath: `/notes/${spine}-${i}.md`, spineType: spine });
    }
  }
  return { nodes, links: [] as Array<{ source: number; target: number; weight: number }> };
}

/** The workspace that prompted this: 242 notes, 10 families. */
const REAL = {
  ARCHITECTURE: 113, IDEATIONAL: 68, DOCUMENT: 30, FEATURE: 16, REFLECTION: 5,
  EPIPHANY: 3, RESEARCH_PAPER: 3, DECISION: 2, NOTE: 1, REFACTOR: 1,
};

/*
 * Family chips carry aria-pressed; the zoom and resync buttons do not.
 *
 * 🪤 Read in DOM order, never as "pressed ones then unpressed ones": querying
 * by state and concatenating made a chip move inside the RESULT the moment it
 * was toggled, so the test that checks the strip does not reshuffle was
 * comparing its own artefact.
 */
const chips = (scope: HTMLElement | null = null): HTMLElement[] => {
  const q = scope ? within(scope) : screen;
  return q.getAllByRole('button').filter(b => b.hasAttribute('aria-pressed'));
};
const chipNames = (scope: HTMLElement | null = null) =>
  chips(scope).map(b => b.getAttribute('title'));

beforeEach(() => {
  localStorage.removeItem(HIDDEN_KEY);
  vi.clearAllMocks();
});

describe('the strip above the map', () => {
  it('draws the cap, not the corpus — 10 families become 6 chips and a control', async () => {
    render(<NoteNeuralMapView semanticTopology={topology(REAL)} />);

    expect(chips()).toHaveLength(SPINE_CHIPS_MAX);
    expect(chipNames()).toEqual([
      'ARCHITECTURE', 'IDEATIONAL', 'DOCUMENT', 'FEATURE', 'REFLECTION', 'EPIPHANY',
    ]);
    // The four it is holding back are announced as a number, not dropped.
    expect(screen.getByText('+4')).toBeTruthy();
  });

  it('stays at the cap when the corpus has forty families', () => {
    const many: Record<string, number> = {};
    for (let i = 0; i < 40; i++) many[`FAM_${String(i).padStart(2, '0')}`] = 40 - i;
    render(<NoteNeuralMapView semanticTopology={topology(many)} />);

    expect(chips()).toHaveLength(SPINE_CHIPS_MAX);
    expect(screen.getByText(`+${40 - SPINE_CHIPS_MAX}`)).toBeTruthy();
  });

  it('draws no overflow control when everything fits', () => {
    render(<NoteNeuralMapView semanticTopology={topology({ A: 3, B: 2 })} />);
    expect(chips()).toHaveLength(2);
    expect(screen.queryByText(/^\+\d+$/)).toBeNull();
  });

  it('lists the rest on request, each one still a toggle', async () => {
    const user = userEvent.setup();
    render(<NoteNeuralMapView semanticTopology={topology(REAL)} />);

    await user.click(screen.getByText('+4'));
    // The panel is the only thing that appeared, and it holds the tail.
    expect(chips()).toHaveLength(SPINE_CHIPS_MAX + 4);
    expect(chipNames()).toContain('REFACTOR');
  });

  it('closes the list on Escape', async () => {
    const user = userEvent.setup();
    render(<NoteNeuralMapView semanticTopology={topology(REAL)} />);

    await user.click(screen.getByText('+4'));
    expect(chipNames()).toContain('REFACTOR');
    await user.keyboard('{Escape}');
    expect(chipNames()).not.toContain('REFACTOR');
  });
});

describe('capping the strip must not hide a filter', () => {
  // 🚨 REFACTOR is the smallest family, so it belongs in the overflow — until
  // it is the one filtering the map, at which point it must be on screen.
  it('pulls a hidden tail family onto the strip', () => {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(['REFACTOR']));
    render(<NoteNeuralMapView semanticTopology={topology(REAL)} />);

    expect(chipNames()).toContain('REFACTOR');
    expect(chips()).toHaveLength(SPINE_CHIPS_MAX);
    // And it reads as OFF, so the strip says what it is doing.
    const chip = screen.getByTitle('REFACTOR');
    expect(chip.getAttribute('aria-pressed')).toBe('false');
  });

  it('says how many hidden families it could not seat', () => {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(Object.keys(REAL).slice(0, 8)));
    render(<NoteNeuralMapView semanticTopology={topology(REAL)} />);

    expect(chips()).toHaveLength(SPINE_CHIPS_MAX);
    // 8 hidden, 6 seats: the control carries the two it could not show.
    expect(screen.getByText(/2 hidden/)).toBeTruthy();
  });

  it('says nothing about hidden families when none are', () => {
    render(<NoteNeuralMapView semanticTopology={topology(REAL)} />);
    expect(screen.queryByText(/hidden/i)).toBeNull();
  });
});

describe('toggling from the strip', () => {
  it('hides a family and keeps its chip in place, not struck out', async () => {
    const user = userEvent.setup();
    render(<NoteNeuralMapView semanticTopology={topology(REAL)} />);

    const before = chipNames();
    await user.click(screen.getByTitle('DOCUMENT'));

    expect(screen.getByTitle('DOCUMENT').getAttribute('aria-pressed')).toBe('false');
    // Same chips, same order: a toggle must not reshuffle the strip.
    expect(chipNames()).toEqual(before);
    expect(screen.getByTitle('DOCUMENT').textContent).toContain('DOCUMENT');
  });

  it('remembers the choice across a remount', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<NoteNeuralMapView semanticTopology={topology(REAL)} />);
    await user.click(screen.getByTitle('DOCUMENT'));
    unmount();

    render(<NoteNeuralMapView semanticTopology={topology(REAL)} />);
    expect(screen.getByTitle('DOCUMENT').getAttribute('aria-pressed')).toBe('false');
  });
});
