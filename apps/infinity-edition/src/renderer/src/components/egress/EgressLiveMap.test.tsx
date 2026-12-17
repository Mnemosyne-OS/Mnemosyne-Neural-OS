// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The live network map (doc 284 §12.4): its three states, a point per host, a
 * light only on a host that just got a request, and what the status line says
 * online and under the internet cut.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { setLang } from '../../i18n/useI18n';
import EgressLiveMap from './EgressLiveMap';
import type { EgressJournal, EgressJournalState } from '../../hooks/useEgressJournal';
import { egressLine, egressScreen } from '../../lib/egressFixtures';

type Egress = Window['mnemo']['egress'];
type Modes = NonNullable<Awaited<ReturnType<Egress['modes']>>['data']>;

const modes = (cutSince: string | null): Modes => ({
  strict: { enabled: false, changedAt: null, unreadable: false },
  cut: { enabled: cutSince !== null, changedAt: cutSince, unreadable: false },
  inspection: { active: false, until: null, kept: 0, keptBytes: 0, withheld: 0, tooLarge: 0 },
});

function mockModes(m: Modes): void {
  const egress = {
    modes: vi.fn(async () => ({ success: true, data: m })),
    onModesChanged: vi.fn(() => () => {}),
  };
  (window.mnemo as unknown as { egress: Egress }).egress = { ...window.mnemo.egress, ...egress } as unknown as Egress;
}

function journal(state: EgressJournalState): EgressJournal {
  return { state, minutes: 60, setMinutes: () => {}, refresh: () => {}, reading: false };
}

const ready = (entries: ReturnType<typeof egressLine>[], over = {}): EgressJournalState => ({
  kind: 'ready', data: egressScreen({ entries, overview: { since: '2026-12-10T09:00:00.000Z', ...over } }), staleError: null,
});

beforeEach(() => { setLang('en'); mockModes(modes(null)); });

describe('EgressLiveMap', () => {
  it('says it is reading, then says why the journal could not be read', () => {
    const { rerender } = render(<EgressLiveMap journal={journal({ kind: 'loading' })} />);
    expect(screen.getByTestId('egress-map-loading')).toHaveTextContent('Reading the journal');
    rerender(<EgressLiveMap journal={journal({ kind: 'error', error: 'EBUSY' })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Journal unreadable: EBUSY');
  });

  it('draws one point per host, and says it when nothing left', async () => {
    const { rerender } = render(<EgressLiveMap journal={journal(ready([]))} />);
    expect(screen.getByText('Nothing left this machine in this window.')).toBeInTheDocument();
    rerender(<EgressLiveMap journal={journal(ready([egressLine(), egressLine({ host: 'huggingface.co', at: '2026-12-10T10:01:00.000Z' })]))} />);
    expect(screen.getAllByTestId('egress-map-host')).toHaveLength(2);
    await waitFor(() => expect(screen.getByTestId('egress-map-status')).toHaveTextContent('Services: 2'));
  });

  it('lights only the host that got a request since the previous read', () => {
    const first = egressLine({ host: 'a.example', at: '2026-12-10T10:00:00.000Z' });
    const other = egressLine({ host: 'b.example', at: '2026-12-10T10:00:10.000Z' });
    const { rerender, container } = render(<EgressLiveMap journal={journal(ready([first, other]))} />);
    expect(container.querySelectorAll('[data-fresh]')).toHaveLength(0);
    const next = egressLine({ host: 'b.example', at: '2026-12-10T10:00:20.000Z' });
    rerender(<EgressLiveMap journal={journal(ready([first, other, next]))} />);
    const lit = container.querySelectorAll('[data-fresh]');
    expect(lit).toHaveLength(1);
    expect(lit[0]?.textContent).toContain('b.example');
  });

  it('under the cut, says since when, what left and what was refused', async () => {
    mockModes(modes('2026-12-10T10:00:00.000Z'));
    const refused = egressLine({ at: '2026-12-10T10:02:00.000Z', blocked: true, status: null });
    render(<EgressLiveMap journal={journal(ready([egressLine({ at: '2026-12-10T09:30:00.000Z' }), refused]))} />);
    const status = await screen.findByText(/^Cut since/);
    expect(status.closest('[data-testid="egress-map-status"]')).toHaveTextContent('Left: 0');
    expect(screen.getByText('Refused: 1')).toBeInTheDocument();
    expect(screen.getByText('Left: 0').hasAttribute('data-zero')).toBe(true);
  });

  it('says the counts are a floor when the lines read may not reach back to the cut', async () => {
    mockModes(modes('2026-12-10T08:00:00.000Z'));
    render(<EgressLiveMap journal={journal(ready([egressLine({ at: '2026-12-10T09:30:00.000Z' })]))} />);
    expect(await screen.findByText('Left: ≥ 1')).toBeInTheDocument();
  });
});
