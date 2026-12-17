// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ScenarioCard.test.tsx — the shooting script on a film's board (doc 200 §14).
 */
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ScenarioCard } from './ScenarioCard';
import { parseScenario, type ScenarioRead } from '../../../../../shared/filmProject/scenario';
import { length, lengthSpan, scenarioOnly } from './filmBoardModel';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key);

const read = (): ScenarioRead => parseScenario({
  title: 'Épisode 1',
  parts: [{
    id: 'p1', title: 'Qui est Bilawal', sequences: [{
      title: "L'ouverture", music: 'nappe grave', shots: [
        { n: '1', kinds: ['cam'], seconds: 2, image: 'Les mains sur le clavier' },
        { n: '2', kinds: ['screen'], seconds: 3, image: "L'orbe s'ouvre", lines: [{ who: 'Irina', text: 'Bonsoir Tony.' }] },
        { n: '3', kinds: ['extract'], seconds: [45, 60], image: 'Sa reconstruction' },
        { n: '4', kinds: ['cam'], image: 'Gros plan micro', lines: [{ who: 'Tony', text: 'Montre-moi tout.' }] },
        { n: '5', kinds: ['screen', 'mg'], seconds: 4, image: 'Compteur de vues' },
      ],
    }],
  }, { id: 'p2', title: 'Pas encore écrite', sequences: [] }],
  todo: [{ text: 'Épingler une vue', state: 'risk' }],
});

describe('ScenarioCard', () => {
  it('shows every shot with its kind, its words and the to-do list', () => {
    render(<ScenarioCard read={read()} t={t} />);
    expect(screen.getByText('Qui est Bilawal')).toBeTruthy();
    expect(screen.getByText(/Bonsoir Tony./)).toBeTruthy();
    expect(screen.getByText('Sa reconstruction')).toBeTruthy();
    expect(screen.getByText('Épingler une vue')).toBeTruthy();
    // One shot has no length: said apart, never counted as 0.
    expect(screen.getByText(/films\.scenario\.unknown .*"count":1/)).toBeTruthy();
  });

  it('the Camera filter is the shooting list: camera shots only', () => {
    render(<ScenarioCard read={read()} t={t} />);
    fireEvent.click(screen.getByRole('button', { name: /films\.scenario\.kind\.cam · 2/ }));
    expect(screen.getByText('Les mains sur le clavier')).toBeTruthy();
    expect(screen.getByText('Gros plan micro')).toBeTruthy();
    expect(screen.queryByText('Sa reconstruction')).toBeNull();
    expect(screen.queryByText(/Bonsoir Tony./)).toBeNull();
  });

  it('under a filter, the totals are those of the shots shown', () => {
    render(<ScenarioCard read={read()} t={t} />);
    expect(screen.getByText(/films\.scenario\.title .*"count":5/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /films\.scenario\.kind\.cam · 2/ }));
    // Two camera shots: 2 s known, one without a length.
    expect(screen.getByText(/films\.scenario\.title .*"count":2,"span":"2 s"/)).toBeTruthy();
    expect(screen.getByText(/films\.scenario\.shots .*"count":2/)).toBeTruthy();
    expect(screen.getByText(/films\.scenario\.unknown .*"count":1/)).toBeTruthy();
  });

  it('a shot of two kinds is counted and shown under each', () => {
    render(<ScenarioCard read={read()} t={t} />);
    expect(screen.getByRole('button', { name: /films\.scenario\.kind\.screen · 2/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /films\.scenario\.kind\.mg · 1/ }));
    expect(screen.getByText('Compteur de vues')).toBeTruthy();
    expect(screen.queryByText("L'orbe s'ouvre")).toBeNull();
    expect(screen.getByText(/films\.scenario\.title .*"count":1,"span":"4 s"/)).toBeTruthy();
  });

  it('a part with no shot shows unfiltered; a filter with nothing says so', () => {
    const empty = parseScenario({ parts: [{ id: 'p1', title: 'Seule', sequences: [{ title: 'A', shots: [{ n: '1', kinds: ['cam'], seconds: 1 }] }] }] });
    render(<ScenarioCard read={empty} t={t} />);
    fireEvent.click(screen.getByRole('button', { name: /films\.scenario\.kind\.extract · 0/ }));
    expect(screen.getByText('films.scenario.none')).toBeTruthy();
    expect(screen.queryByText('Seule')).toBeNull();
  });

  it('shows a part not written yet', () => {
    render(<ScenarioCard read={read()} t={t} />);
    expect(screen.getByText('Pas encore écrite')).toBeTruthy();
    expect(screen.getByText('films.scenario.noShots')).toBeTruthy();
  });

  it('a refused file says why and where, and only why when there is no where', () => {
    const { unmount } = render(<ScenarioCard read={{ ok: false, error: 'BAD_KIND', where: 'p1/1#4' }} t={t} />);
    expect(screen.getByRole('alert').textContent).toContain('BAD_KIND');
    expect(screen.getByRole('alert').textContent).toContain('p1/1#4');
    unmount();
    render(<ScenarioCard read={{ ok: false, error: 'NO_PARTS' }} t={t} />);
    expect(screen.getByRole('alert').textContent).toMatch(/^films\.scenario\.refusedAnywhere .*NO_PARTS/);
  });
});

describe('length', () => {
  it('seconds under a minute, minutes above, a dash when unknown', () => {
    expect(length(8)).toBe('8 s');
    expect(length(59.6)).toBe('1:00');
    expect(length(340)).toBe('5:40');
    expect(length(119.6)).toBe('2:00');
    expect(length(null)).toBe('—');
    expect(lengthSpan(45, 60)).toBe('45 s – 1:00');
    expect(lengthSpan(6, 6)).toBe('6 s');
    expect(lengthSpan(null, null)).toBe('—');
  });
});

describe('scenarioOnly', () => {
  const pieces = (state: 'missing' | 'verified') => [{ kind: 'script' as const, state, checks: [] }, { kind: 'reviews' as const, state: 'verified' as const, checks: [] }];
  it('a scenario with every piece missing (reviews aside) is a camera film; one piece made brings the pieces back', () => {
    expect(scenarioOnly({ scenario: read(), pieces: pieces('missing') })).toBe(true);
    expect(scenarioOnly({ scenario: read(), pieces: pieces('verified') })).toBe(false);
    expect(scenarioOnly({ pieces: pieces('missing') })).toBe(false);
  });
});
