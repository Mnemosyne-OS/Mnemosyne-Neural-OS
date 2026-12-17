// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RetrievalSettings.test.tsx — 2026-11-14 audit, RET-1.
 *
 * The journal showed its sources and led nowhere: no time on the folded row
 * (a question was found only by its words among 200), the spine as a raw id in
 * 9 px, a file name nobody could open, and meta labels written outside t().
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RetrievalSettings from './RetrievalSettings';

const getLog = vi.mocked(window.mnemo.retrieval.getLog);
const openInOS = vi.mocked(window.mnemo.dialog.openInOS);

const NOW = Date.now();
const ENTRY = {
  ts: NOW,
  query: 'jardin potager',
  scope: { federated: true },
  params: { topK: 5, queryMode: 'HYBRID', recencyBias: false },
  embedMs: 12,
  queryMs: 40,
  count: 1,
  topScore: 0.72,
  sources: [{ vault: 'Notes', score: 0.72, spineType: 'THOUGHT', filePath: 'C:/notes/jardin.md', preview: 'Les tomates du potager.' }],
};

afterEach(() => { cleanup(); vi.clearAllMocks(); window.localStorage.removeItem('mnemo:retrieval_settings_tab'); });

async function openedEntry(): Promise<HTMLElement> {
  getLog.mockResolvedValue({ success: true, data: { entries: [ENTRY] } } as never);
  render(<RetrievalSettings />);
  const row = await screen.findByRole('button', { name: /jardin potager/ });
  await userEvent.click(row);
  return row;
}

describe('RetrievalSettings — a search says when it ran and leads to its notes (RET-1)', () => {
  it('the folded row carries the time of the search', async () => {
    const row = await openedEntry();
    // Computed as the page computes it: the format belongs to the machine's locale.
    const time = new Date(NOW).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(/\s+/g, ' ');
    expect(within(row).getByTestId('retrieval-row-time')).toHaveTextContent(time);
  });

  it('names the spine of a source, and its file opens the note', async () => {
    await openedEntry();
    expect(screen.getByText('Thought')).toBeInTheDocument();
    expect(screen.queryByText('THOUGHT')).not.toBeInTheDocument();
    expect(screen.getByText('top-k=5')).toBeInTheDocument();

    openInOS.mockResolvedValueOnce({ success: true } as never);
    await userEvent.click(screen.getByRole('button', { name: /jardin\.md/ }));
    expect(openInOS).toHaveBeenCalledWith('C:/notes/jardin.md');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a file the system refuses to open is said', async () => {
    await openedEntry();
    openInOS.mockResolvedValueOnce({ success: false, error: 'ENOENT' } as never);
    await userEvent.click(screen.getByRole('button', { name: /jardin\.md/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The file could not be opened: ENOENT');
  });
});

/**
 * Review of RET-1, F7: a colour is a theme variable and nothing else. A fallback
 * (`var(--accent-danger-text, #ff5555)`) is a hex the themes never chose; every
 * variable these pages read is defined on `:root` (globals.css).
 */
describe('the memory pages write their colours as theme variables, with no fallback (review F7)', () => {
  const FILES = [
    'DreamSettings.tsx', 'RetrievalComparator.tsx', 'RetrievalSettings.tsx', 'SoulSettings.tsx',
    'SpineNocturnalPanel.tsx', 'SpineSensePanel.tsx', 'SpineStudio.tsx',
    'spine/TopicDashboard.tsx', 'spine/TopicStudioPanel.tsx', 'spine/topicStudioCss.ts',
    'spine/RenameField.tsx', 'spine/SpineSortModelLine.tsx',
  ];
  it.each(FILES)('%s', file => {
    const source = readFileSync(resolve(__dirname, file), 'utf8');
    expect(source.match(/var\(--[\w-]+\s*,[^)]*\)?/g) ?? []).toEqual([]);
  });
});
