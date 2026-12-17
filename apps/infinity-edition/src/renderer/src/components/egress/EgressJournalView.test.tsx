// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The network journal on the person's screen (doc 284 §12.4): what was read is
 * shown as read, a failed read is said, an empty window is a fact.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import EgressJournalView from './EgressJournalView';
import { setLang } from '../../i18n/useI18n';
import type { EgressJournal, EgressJournalState } from '../../hooks/useEgressJournal';
import { egressHost, egressLine, egressScreen } from '../../lib/egressFixtures';
import { mockMnemo } from '../../../../test/setup';

function journal(state: EgressJournalState, over: Partial<EgressJournal> = {}): EgressJournal {
  return { state, minutes: 60, setMinutes: vi.fn(), refresh: vi.fn(), reading: false, ...over };
}
const ready = (data: ReturnType<typeof egressScreen>, staleError: string | null = null): EgressJournalState =>
  ({ kind: 'ready', data, staleError });

beforeEach(() => { setLang('en'); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('EgressJournalView', () => {
  it('lists the lines newest first, an undeclared one marked as a finding', () => {
    const data = egressScreen({
      entries: [
        egressLine({ at: '2026-12-07T09:00:00.000Z', host: 'api.openai.com' }),
        egressLine({ at: '2026-12-07T10:00:00.000Z', host: 'unknown.example.net', reason: null, status: 404 }),
      ],
      overview: { undeclared: [egressHost()] },
    });
    render(<EgressJournalView journal={journal(ready(data))} />);
    const rows = screen.getAllByTestId('egress-line');
    expect(rows.map((r) => r.querySelector('.ej-host')?.textContent)).toEqual(['unknown.example.net', 'api.openai.com']);
    expect(rows[0]?.getAttribute('data-finding')).toBe('true');
    expect(rows[0]).toHaveTextContent('undeclared');
    expect(rows[1]?.getAttribute('data-finding')).toBeNull();
    expect(rows[1]).toHaveTextContent('llm.cloud');
    expect(screen.getByTestId('egress-total')).toHaveTextContent('2 lines');
    expect(screen.getByTestId('egress-filter-unexpected')).toHaveTextContent('1');
  });

  it('says a refused line as refused, and how many requests a folded line stands for', () => {
    const data = egressScreen({
      entries: [
        egressLine({ blocked: true, status: null, reason: null, host: 'tracker.example' }),
        egressLine({ via: 'chromium', path: ':folded', count: 12, host: 'i.ytimg.com', reason: 'media.embed' }),
      ],
    });
    render(<EgressJournalView journal={journal(ready(data))} />);
    const [folded, refused] = screen.getAllByTestId('egress-line');
    expect(refused).toHaveTextContent('refused');
    // Nothing left the machine: the line says refused, it is not marked as a finding.
    expect(refused?.getAttribute('data-finding')).toBeNull();
    expect(folded?.querySelector('.ej-path')?.textContent).toBe(':folded ×12');
  });

  it('shows one row per host under a filter, and an empty filter as a fact', () => {
    const data = egressScreen({
      entries: [egressLine()],
      overview: { personChosen: [egressHost({ host: 'imap.example', count: 4, origins: ['mail'], via: ['socket'] })] },
    });
    render(<EgressJournalView journal={journal(ready(data))} />);
    fireEvent.click(screen.getByTestId('egress-filter-chosen'));
    const host = screen.getByTestId('egress-host');
    expect(host).toHaveTextContent('imap.example');
    expect(host).toHaveTextContent('4 requests');
    expect(host).toHaveTextContent('mail');
    expect(screen.queryByTestId('egress-line')).toBeNull();

    fireEvent.click(screen.getByTestId('egress-filter-blocked'));
    expect(screen.getByTestId('egress-empty')).toHaveTextContent('Nothing refused over this period.');
  });

  it('offers the founder filter only when a founder-only line was read', () => {
    const { unmount } = render(<EgressJournalView journal={journal(ready(egressScreen()))} />);
    expect(screen.queryByTestId('egress-filter-founder')).toBeNull();
    unmount();
    render(<EgressJournalView journal={journal(ready(egressScreen({ overview: { founderOnly: [egressHost({ host: 'api.github.com' })] } })))} />);
    expect(screen.getByTestId('egress-filter-founder')).toHaveTextContent('1');
  });

  it('says a journal that could not be read, and shows no « empty »', () => {
    render(<EgressJournalView journal={journal({ kind: 'error', error: 'EACCES' })} />);
    expect(screen.getByTestId('egress-journal-error')).toHaveTextContent('EACCES');
    expect(screen.queryByTestId('egress-empty')).toBeNull();
    expect(screen.queryByTestId('egress-total')).toBeNull();
  });

  it('keeps the last read on screen when the next one fails, and says so', () => {
    const data = egressScreen({ entries: [egressLine()] });
    render(<EgressJournalView journal={journal(ready(data, 'egress.read timed out'))} />);
    expect(screen.getByTestId('egress-journal-stale')).toHaveTextContent('egress.read timed out');
    expect(screen.getAllByTestId('egress-line')).toHaveLength(1);
  });

  it('says when the window holds more than was read, and when lines did not parse', () => {
    const data = egressScreen({ entries: [egressLine()], overview: { total: 5000, truncated: true, skipped: 2 } });
    render(<EgressJournalView journal={journal(ready(data))} />);
    const total = screen.getByTestId('egress-total');
    expect(total).toHaveTextContent('5000 lines');
    expect(total).toHaveTextContent('the 5,000 most recent');
    expect(total).toHaveTextContent('2 unreadable lines');
    // 5000 counted, one row listed: the count must not be read as the list.
    expect(total).toHaveTextContent('the 1 most recent shown');
  });

  it('says nothing of a cut when every counted line is listed', () => {
    render(<EgressJournalView journal={journal(ready(egressScreen({ entries: [egressLine(), egressLine()] })))} />);
    expect(screen.getByTestId('egress-total').textContent).toBe('2 lines');
  });

  it('asks for another window, and reads again on the button', () => {
    const j = journal(ready(egressScreen()));
    render(<EgressJournalView journal={j} />);
    expect(screen.getByTestId('egress-window-60').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('egress-window-1440'));
    expect(j.setMinutes).toHaveBeenCalledWith(1440);
    fireEvent.click(screen.getByTestId('egress-refresh'));
    expect(j.refresh).toHaveBeenCalledTimes(1);
  });

  it('opens a kept body from its line, and comes back to the list', async () => {
    const sha = 'a'.repeat(64);
    mockMnemo.egress.body.mockResolvedValueOnce({ success: true, data: { sha256: sha, kind: 'text', bytes: 17, text: '{"prompt":"hello"}', truncated: false } });
    const data = egressScreen({
      entries: [egressLine({ bodySha256: sha }), egressLine({ bodySha256: 'b'.repeat(64), host: 'other.example' })],
      keptBodies: [sha],
    });
    render(<EgressJournalView journal={journal(ready(data))} />);
    // Only the line whose body is held has the button.
    const buttons = screen.getAllByTestId('egress-line-body');
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0] as HTMLElement);
    await waitFor(() => expect(screen.getByTestId('egress-body')).toHaveTextContent('{"prompt":"hello"}'));
    expect(mockMnemo.egress.body).toHaveBeenCalledWith({ sha256: sha });
    expect(screen.queryByTestId('egress-line')).toBeNull();

    fireEvent.click(within(screen.getByTestId('egress-body')).getByRole('button', { name: 'Back to the journal' }));
    expect(screen.getAllByTestId('egress-line')).toHaveLength(2);
  });

  it('says a body that was cut, and nothing of a cut when it was read whole', async () => {
    const sha = 'd'.repeat(64);
    const data = egressScreen({ entries: [egressLine({ bodySha256: sha })], keptBodies: [sha] });
    render(<EgressJournalView journal={journal(ready(data))} />);
    mockMnemo.egress.body.mockResolvedValueOnce({ success: true, data: { sha256: sha, kind: 'text', bytes: 300_000, text: 'first part', truncated: true } });
    fireEvent.click(screen.getByTestId('egress-line-body'));
    await waitFor(() => expect(screen.getByTestId('egress-body')).toHaveTextContent('first part'));
    expect(screen.getByTestId('egress-body')).toHaveTextContent('Cut at 200,000 characters.');

    fireEvent.click(within(screen.getByTestId('egress-body')).getByRole('button', { name: 'Back to the journal' }));
    mockMnemo.egress.body.mockResolvedValueOnce({ success: true, data: { sha256: sha, kind: 'text', bytes: 5, text: 'whole', truncated: false } });
    fireEvent.click(screen.getByTestId('egress-line-body'));
    await waitFor(() => expect(screen.getByTestId('egress-body')).toHaveTextContent('whole'));
    expect(screen.getByTestId('egress-body')).not.toHaveTextContent('Cut at');
  });

  it('says a body that is no longer kept, and a binary one as binary', async () => {
    const sha = 'c'.repeat(64);
    const data = egressScreen({ entries: [egressLine({ bodySha256: sha })], keptBodies: [sha] });
    render(<EgressJournalView journal={journal(ready(data))} />);
    // The default mock answers NOT_KEPT: the inspection ended between the read and the click.
    fireEvent.click(screen.getByTestId('egress-line-body'));
    await waitFor(() => expect(screen.getByTestId('egress-body')).toHaveTextContent('This content is not kept any more.'));

    fireEvent.click(within(screen.getByTestId('egress-body')).getByRole('button', { name: 'Back to the journal' }));
    mockMnemo.egress.body.mockResolvedValueOnce({ success: true, data: { sha256: sha, kind: 'bytes', bytes: 2048, text: null, truncated: false } });
    fireEvent.click(screen.getByTestId('egress-line-body'));
    await waitFor(() => expect(screen.getByTestId('egress-body')).toHaveTextContent('Binary content'));
    expect(screen.getByTestId('egress-body').querySelector('pre')).toBeNull();
  });
});
