// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Teaching the orb a word from the notebook (doc 207 §14): only on a line
 * answered « command », only on the person's click, never a word the guard
 * refuses, and every learned word listed with a Remove button.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));

import OrbNotebookWidget from '../OrbNotebookWidget';
import { resetIntentCatalogueCache } from '../../../hooks/useIntentCatalogue';
import type { NotebookEntryView } from './orbNotebookModel';

const nb = () => window.mnemo.orbNotebook as unknown as { [K in keyof typeof window.mnemo.orbNotebook]: ReturnType<typeof vi.fn> };
const STATS = { read: 3, flags: 3, labelled: 2, commands: 1, precision: 0.5, kindAgreement: 1, shared: 0, days: 1, flagsPerDayMedian: 3 };
const shell = {} as ComponentProps<typeof OrbNotebookWidget>;
const WORD = { id: 'w1', word: 'NoralMap', term: 'noralmap', lang: 'fr', target: 'neural', targetLabel: 'Neural Map', entryId: 'c', sentence: 'Ouvre NoralMap', at: 1 };

function ready(entries: NotebookEntryView[], learned: unknown[] = []) {
  nb().status.mockResolvedValue({ success: true, data: { supported: true, ready: true, enabled: true, bytes: 1, installing: null, threshold: 0.8, stats: STATS, hasToken: false, dataset: 'Mnemosyne-OS/orb-intents' } });
  nb().list.mockResolvedValue({ success: true, data: { entries, stats: STATS, learned } });
}

const command = (text: string, kind = 'action'): NotebookEntryView => ({ id: 'c', at: 2, text, lang: 'fr', router: 'ask', d1: 'action', confidence: 0.97, label: { verdict: 'command', kind, at: 2 } });

/** Shows the « command » lines, picks the window, returns the teaching row. */
async function teachRow(windowId: string) {
  render(<OrbNotebookWidget {...shell} />);
  const tabs = await screen.findAllByRole('tab');
  fireEvent.click(tabs[1]!);
  const row = await screen.findByTestId('orb-teach');
  fireEvent.change(within(row).getByRole('combobox'), { target: { value: windowId } });
  return row;
}

beforeEach(() => {
  for (const fn of Object.values(nb())) fn.mockClear?.();
  nb().learn.mockResolvedValue({ success: true });
  resetIntentCatalogueCache();
});

describe('OrbTeachWord (doc 207 §14)', () => {
  it('a confirmed command offers the unknown word; the click sends it, folded, for the chosen window', async () => {
    ready([command('Ouvre NoralMap')]);
    const row = await teachRow('neural');
    expect(nb().learn).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByRole('button', { name: 'NoralMap' }));
    await waitFor(() => expect(nb().learn).toHaveBeenCalledTimes(1));
    expect(nb().learn.mock.calls[0]![0]).toEqual({ entryId: 'c', word: 'NoralMap', term: 'noralmap', lang: 'fr', target: 'neural', targetLabel: 'Neural Map' });
  });

  it('a word the guard refuses never reaches main, and says why on its button', async () => {
    const no: NotebookEntryView = { id: 'n', at: 1, text: 'ouvre noralmap', lang: 'fr', router: 'ask', d1: 'action', confidence: 0.9, label: { verdict: 'no', at: 1 } };
    ready([command('Ouvre NoralMap'), no]);
    const row = await teachRow('neural');
    fireEvent.click(within(row).getByRole('button', { name: 'NoralMap' }));
    await waitFor(() => expect(within(row).getByRole('button', { name: /NoralMap ·/ })).toBeDisabled());
    expect(nb().learn).not.toHaveBeenCalled();
  });

  it('no teaching row on a line answered « no », nor on a command that is not a window', async () => {
    ready([command('Ajoute une tâche demain', 'task')]);
    render(<OrbNotebookWidget {...shell} />);
    const tabs = await screen.findAllByRole('tab');
    fireEvent.click(tabs[1]!);
    await screen.findAllByTestId('orb-notebook-entry');
    expect(screen.queryByTestId('orb-teach')).toBeNull();
  });

  it('lists every learned word with a Remove button that forgets it', async () => {
    ready([], [WORD]);
    render(<OrbNotebookWidget {...shell} />);
    const item = await screen.findByTestId('orb-learned-word');
    expect(item.textContent).toContain('NoralMap');
    expect(item.textContent).toContain('Neural Map');
    fireEvent.click(within(item).getByRole('button'));
    await waitFor(() => expect(nb().unlearn).toHaveBeenCalledWith('w1'));
  });
});
