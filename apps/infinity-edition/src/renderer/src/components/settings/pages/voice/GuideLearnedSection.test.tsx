// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * « Ce que j'ai retenu » (doc 183 §5): every line a path acts on is shown and
 * forgotten with one click; a preference shows only once it changes the order.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { GuideLearnedSection } from './GuideLearnedSection';
import { learn, readLearned, PREFERRED_AFTER } from '../../../shell/voice/guideLearned';

const t = (key: string, vars?: Record<string, string | number>) => `${key}${vars ? ` ${JSON.stringify(vars)}` : ''}`;
const LEARNS = ['door.refused', 'option.preferred', 'question.skipped'] as const;
const MUSE = '@mnemosyne-plugins/muse';

beforeEach(() => { localStorage.clear(); });

describe('GuideLearnedSection', () => {
  it('says nothing was learned yet', () => {
    render(<GuideLearnedSection t={t} lang="fr" />);
    expect(screen.getByText('guide.learned.empty')).toBeTruthy();
  });

  it('lists what the path acts on, by name, and forgets a line on a click', () => {
    learn('create-apps', LEARNS, 'door.refused', MUSE, 2);
    learn('create-apps', LEARNS, 'door.refused', '@offer', 1);
    learn('create-apps', LEARNS, 'option.preferred', 'choose:3d', 3);
    render(<GuideLearnedSection t={t} lang="fr" />);
    expect(screen.getByText('Créer tes propres apps')).toBeTruthy();
    expect(screen.getByText('guide.learned.refused {"app":"Muse"}')).toBeTruthy();
    expect(screen.getByText('guide.learned.offer')).toBeTruthy();
    // Chosen once: not yet a preference the person needs to see.
    expect(screen.queryByText(/guide\.learned\.preferred/)).toBeNull();
    const rows = screen.getAllByTestId('guide-learned-row');
    expect(rows).toHaveLength(2);
    act(() => { fireEvent.click(rows[0]!.querySelector('button')!); });
    expect(readLearned('create-apps').map(e => e.key)).toEqual(['@offer', 'choose:3d']);
    expect(screen.queryByText('guide.learned.refused {"app":"Muse"}')).toBeNull();
  });

  it('shows a preference once it changes the order, with the option as the page says it', () => {
    for (let i = 0; i < PREFERRED_AFTER; i++) learn('create-apps', LEARNS, 'option.preferred', 'choose:3d', i);
    learn('create-apps', LEARNS, 'question.skipped', 'choose', 9);
    render(<GuideLearnedSection t={t} lang="fr" />);
    expect(screen.getByText(`guide.learned.preferred {"option":"un objet en 3D","count":${PREFERRED_AFTER}}`)).toBeTruthy();
    expect(screen.getByText('guide.learned.skipped {"question":"Tu penses à quoi, … ?"}')).toBeTruthy();
  });

  it('follows what the orb learns while the page is open', () => {
    render(<GuideLearnedSection t={t} lang="fr" />);
    act(() => { learn('create-apps', LEARNS, 'door.refused', MUSE, 1); });
    expect(screen.getByText('guide.learned.refused {"app":"Muse"}')).toBeTruthy();
  });
});
