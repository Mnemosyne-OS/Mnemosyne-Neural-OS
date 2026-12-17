// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The pills of the live card (doc 154 lot 9): a click asks the memory, a
 * second button asks the web, and NOTHING is asked before a click.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import MeetingLiveRow from './MeetingLiveRow';

const live = { sessionId: 's1', topics: ['AWS', 'Atelier Looping'] };
const webOn = { success: true, data: { enabled: true, provider: 'searxng' as const, searxngUrl: '', maxResults: 5, reformulate: true, depth: 'fast' as const, strictRelevance: true, triggerWords: [] } };

beforeEach(() => { vi.clearAllMocks(); });

describe('MeetingLiveRow', () => {
  it('asks nothing until a pill is clicked', async () => {
    render(<MeetingLiveRow live={live} />);
    expect(screen.getAllByTestId('meeting-live-pill').map((b) => b.textContent)).toEqual(['AWS', 'Atelier Looping']);
    await new Promise((r) => setTimeout(r, 20));
    expect(window.mnemo.memory.recallLocal).not.toHaveBeenCalled();
    expect(window.mnemo.web.search).not.toHaveBeenCalled();
    expect(window.mnemo.web.getConfig).not.toHaveBeenCalled();
  });

  it('a pill asks the memory for THAT term, by click (never auto), and draws each line with its source', async () => {
    vi.mocked(window.mnemo.memory.recallLocal).mockResolvedValueOnce({
      success: true, data: { lines: [{ vault: 'NOTES', filePath: 'C:/notes/aws.md', excerpt: 'migration AWS en mars' }], withheld: 0 },
    });
    render(<MeetingLiveRow live={live} />);
    fireEvent.click(screen.getAllByTestId('meeting-live-pill')[0]!);
    const line = await screen.findByTestId('meeting-live-memory-line');
    expect(window.mnemo.memory.recallLocal).toHaveBeenCalledWith({ kind: 'term', text: 'AWS', limit: 4 });
    expect(line.textContent).toContain('NOTES · aws.md');
    expect(line.textContent).toContain('migration AWS en mars');
    // The memory answering does not touch the web, not even its settings.
    expect(window.mnemo.web.search).not.toHaveBeenCalled();
    expect(window.mnemo.web.getConfig).not.toHaveBeenCalled();
  });

  it('says when the memory holds nothing, and names a refusal', async () => {
    vi.mocked(window.mnemo.memory.recallLocal).mockResolvedValueOnce({ success: true, data: { lines: [], withheld: 0 } });
    const { unmount } = render(<MeetingLiveRow live={live} />);
    fireEvent.click(screen.getAllByTestId('meeting-live-pill')[0]!);
    expect(await screen.findByTestId('meeting-live-memory-nothing')).toBeTruthy();
    unmount();
    vi.mocked(window.mnemo.memory.recallLocal).mockResolvedValueOnce({ success: false, error: 'EMBED_UNAVAILABLE' });
    render(<MeetingLiveRow live={live} />);
    fireEvent.click(screen.getAllByTestId('meeting-live-pill')[1]!);
    expect((await screen.findByRole('alert')).textContent).toContain('EMBED_UNAVAILABLE');
  });

  it('« Sur le web » searches the pill AS the prepared query, and each result says its page and when it was read', async () => {
    vi.mocked(window.mnemo.web.getConfig).mockResolvedValueOnce(webOn);
    vi.mocked(window.mnemo.web.search).mockResolvedValueOnce({
      success: true,
      data: { query: 'AWS', originalQuery: 'AWS', provider: 'searxng', dropped: 0,
        results: [{ title: 'Amazon Web Services', url: 'https://aws.amazon.com/fr/', snippet: 'Cloud' }] },
    });
    render(<MeetingLiveRow live={live} />);
    fireEvent.click(screen.getAllByTestId('meeting-live-pill')[0]!);
    fireEvent.click(await screen.findByTestId('meeting-live-web'));
    const result = await screen.findByTestId('meeting-live-web-result');
    // Same words twice: the second one tells main to skip the model rewrite.
    expect(window.mnemo.web.search).toHaveBeenCalledWith('AWS', 'AWS');
    expect(result.textContent).toContain('aws.amazon.com');
    expect(result.textContent).toMatch(/\d{1,2}[:h]\d{2}/);
    fireEvent.click(result);
    await waitFor(() => expect(window.mnemo.capture.browserOpen).toHaveBeenCalledWith({ url: 'https://aws.amazon.com/fr/' }));
  });

  it('web search off: nothing is sent, and the browser is offered as another click', async () => {
    // The default mock: web search disabled.
    render(<MeetingLiveRow live={live} />);
    fireEvent.click(screen.getAllByTestId('meeting-live-pill')[1]!);
    fireEvent.click(await screen.findByTestId('meeting-live-web'));
    expect(await screen.findByTestId('meeting-live-web-off')).toBeTruthy();
    expect(window.mnemo.web.search).not.toHaveBeenCalled();
    expect(window.mnemo.capture.browserOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('meeting-live-browser'));
    await waitFor(() => expect(window.mnemo.capture.browserOpen).toHaveBeenCalledWith({ url: 'Atelier Looping' }));
  });

  it('a web refusal is said with its code; an empty answer is said too', async () => {
    vi.mocked(window.mnemo.web.getConfig).mockResolvedValueOnce(webOn);
    vi.mocked(window.mnemo.web.search).mockResolvedValueOnce({ success: false, error: 'Jina Search timed out.' });
    const { unmount } = render(<MeetingLiveRow live={live} />);
    fireEvent.click(screen.getAllByTestId('meeting-live-pill')[0]!);
    fireEvent.click(await screen.findByTestId('meeting-live-web'));
    await waitFor(() => expect(screen.getAllByRole('alert').some((a) => a.textContent?.includes('Jina Search timed out.'))).toBe(true));
    unmount();
    vi.mocked(window.mnemo.web.getConfig).mockResolvedValueOnce(webOn);
    vi.mocked(window.mnemo.web.search).mockResolvedValueOnce({ success: true, data: { query: 'AWS', originalQuery: 'AWS', provider: 'jina', results: [], dropped: 0 } });
    render(<MeetingLiveRow live={live} />);
    fireEvent.click(screen.getAllByTestId('meeting-live-pill')[0]!);
    fireEvent.click(await screen.findByTestId('meeting-live-web'));
    expect(await screen.findByTestId('meeting-live-web-nothing')).toBeTruthy();
  });

  it('never says that a protected vault was held back: a meeting screen is often shared', async () => {
    vi.mocked(window.mnemo.memory.recallLocal).mockResolvedValueOnce({ success: true, data: { lines: [], withheld: 2 } });
    const { container } = render(<MeetingLiveRow live={live} />);
    fireEvent.click(screen.getAllByTestId('meeting-live-pill')[0]!);
    expect(await screen.findByTestId('meeting-live-memory-nothing')).toBeTruthy();
    expect(container.textContent).not.toMatch(/2|prot/i);
  });

  it('draws nothing while no subject has come back', () => {
    const { container } = render(<MeetingLiveRow live={{ sessionId: 's1', topics: [] }} />);
    expect(container.innerHTML).toBe('');
  });
});
