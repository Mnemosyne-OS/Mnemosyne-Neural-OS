// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LearnedCorrections (doc 158 §23.4): every learned pair is shown with its
 * state, a waiting one included, and the person can forget any of them.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { LearnedCorrections } from './LearnedCorrections';
import { readLearned, writeLearned, LEARN_AFTER } from '../../../shell/voice/transcriptLearn';

const t = (k: string, vars?: Record<string, string | number>) => (vars ? `${k}:${JSON.stringify(vars)}` : k);

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); });

describe('LearnedCorrections', () => {
  it('nothing learned: says so', () => {
    render(<LearnedCorrections t={t} />);
    expect(screen.getByText('voice.learnedEmpty')).toBeTruthy();
    expect(screen.queryAllByTestId('learned-row')).toHaveLength(0);
  });

  it('shows the applied pairs first, the waiting one after, each with its state', () => {
    writeLearned([
      { from: 'Sangha', to: 'sanguin', seen: 1, used: 0, lastAt: 3 },
      { from: 'à classe', to: 'Atlas', seen: LEARN_AFTER, used: 4, lastAt: 1 },
      { from: 'Noralmap', to: 'Neural Map', seen: LEARN_AFTER, used: 0, lastAt: 2 },
    ]);
    render(<LearnedCorrections t={t} />);
    const rows = screen.getAllByTestId('learned-row');
    expect(rows.map(r => r.getAttribute('data-waiting'))).toEqual(['false', 'false', 'true']);
    expect(rows[0]?.textContent).toContain('« à classe »');
    expect(rows[0]?.textContent).toContain('voice.learnedUsed:{"count":4}');
    expect(rows[1]?.textContent).toContain('voice.learnedReady');
    expect(rows[2]?.textContent).toContain(`voice.learnedPending:{"seen":1,"need":${LEARN_AFTER}}`);
  });

  it('forgets a pair, on screen and in the store', () => {
    writeLearned([{ from: 'à classe', to: 'Atlas', seen: LEARN_AFTER, used: 1, lastAt: 1 }]);
    render(<LearnedCorrections t={t} />);
    expect(screen.getByText('voice.learnedUsedOne')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('voice.learnedForget'));
    expect(readLearned()).toEqual([]);
    expect(screen.queryAllByTestId('learned-row')).toHaveLength(0);
  });

  it('a pair the orb learns while the page is open appears', () => {
    render(<LearnedCorrections t={t} />);
    act(() => { writeLearned([{ from: 'à classe', to: 'Atlas', seen: 1, used: 0, lastAt: 1 }]); });
    expect(screen.getAllByTestId('learned-row')).toHaveLength(1);
  });
});
