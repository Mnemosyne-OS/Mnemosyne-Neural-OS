// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteTopicWriter.test.tsx — a filed note's topic written into its own header
 * (doc 174 §19): only inside an Obsidian vault, the line shown before anything
 * is written, the preview's mtime named at the write.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NoteTopicWriter } from './NoteTopicWriter';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k} ${JSON.stringify(p)}` : k);
const vaults = [{ path: 'C:\\Obs\\Perso', name: 'Perso' }];
const note = 'c:/obs/perso/Jardin/Plan.md';

describe('NoteTopicWriter', () => {
  beforeEach(() => vi.clearAllMocks());

  it('nothing outside an Obsidian vault, nothing for a non-note, nothing without a vault', () => {
    const { container, rerender } = render(<NoteTopicWriter t={t} filePath="C:/Other/Plan.md" topic="JARDIN" vaults={vaults} />);
    expect(container.innerHTML).toBe('');
    rerender(<NoteTopicWriter t={t} filePath="C:/Obs/Perso/scan.pdf" topic="JARDIN" vaults={vaults} />);
    expect(container.innerHTML).toBe('');
    rerender(<NoteTopicWriter t={t} filePath={note} topic="JARDIN" vaults={[]} />);
    expect(container.innerHTML).toBe('');
    rerender(<NoteTopicWriter t={t} filePath="C:/Obs/Perso2/Plan.md" topic="JARDIN" vaults={vaults} />);
    expect(container.innerHTML).toBe('');
  });

  it('first click shows the line and writes nothing; the second writes, naming the preview mtime', async () => {
    vi.mocked(window.mnemo.obsidian.noteTopic)
      .mockResolvedValueOnce({ success: true, data: { line: 'mnemo-spine: JARDIN', previous: 'POTAGER', changed: true, mtimeMs: 42 } })
      .mockResolvedValueOnce({ success: true, data: { line: 'mnemo-spine: JARDIN', previous: 'POTAGER', changed: true, mtimeMs: 43 } });
    render(<NoteTopicWriter t={t} filePath={note} topic="JARDIN" vaults={vaults} />);
    fireEvent.click(screen.getByText('spineTopics.noteTopic.write'));
    await waitFor(() => expect(screen.getByText(/confirmReplace/).textContent).toContain('"previous":"POTAGER"'));
    expect(window.mnemo.obsidian.noteTopic).toHaveBeenCalledTimes(1);
    expect(window.mnemo.obsidian.noteTopic).toHaveBeenCalledWith({ op: 'preview', path: note, topic: 'JARDIN' });
    fireEvent.click(screen.getByText('spineTopics.noteTopic.confirm'));
    await waitFor(() => expect(screen.getByText('spineTopics.noteTopic.written')).toBeTruthy());
    expect(window.mnemo.obsidian.noteTopic).toHaveBeenLastCalledWith({ op: 'write', path: note, topic: 'JARDIN', mtimeMs: 42 });
  });

  it('a line already there is said, and no write is offered', async () => {
    vi.mocked(window.mnemo.obsidian.noteTopic).mockResolvedValueOnce({ success: true, data: { line: 'mnemo-spine: JARDIN', previous: 'JARDIN', changed: false, mtimeMs: 1 } });
    render(<NoteTopicWriter t={t} filePath={note} topic="JARDIN" vaults={vaults} />);
    fireEvent.click(screen.getByText('spineTopics.noteTopic.write'));
    await waitFor(() => expect(screen.getByText('spineTopics.noteTopic.already')).toBeTruthy());
    expect(screen.queryByText('spineTopics.noteTopic.confirm')).toBeNull();
  });

  it('a refusal is said in words', async () => {
    vi.mocked(window.mnemo.obsidian.noteTopic)
      .mockResolvedValueOnce({ success: true, data: { line: 'mnemo-spine: JARDIN', previous: null, changed: true, mtimeMs: 1 } })
      .mockResolvedValueOnce({ success: false, error: 'CHANGED_ON_DISK' });
    render(<NoteTopicWriter t={t} filePath={note} topic="JARDIN" vaults={vaults} />);
    fireEvent.click(screen.getByText('spineTopics.noteTopic.write'));
    fireEvent.click(await screen.findByText('spineTopics.noteTopic.confirm'));
    await waitFor(() => expect(screen.getByTestId('note-topic-failed').textContent).toBe('spineTopics.noteTopic.errChanged'));
  });
});
