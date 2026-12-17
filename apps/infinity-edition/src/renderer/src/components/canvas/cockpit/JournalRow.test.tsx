// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The journal card's hand (doc 154 lot 6): one button that opens the editor,
 * its own chunk; the card view draws it for a card that carries the block.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import JournalRow from './JournalRow';
import { mockMnemo } from '../../../../../test/setup';

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mockMnemo.recorder.list.mockResolvedValue({ success: true, data: { sessions: [], active: null, transcribing: null, readiness: {}, live: null } });
});
afterEach(() => { cleanup(); });

describe('JournalRow', () => {
  it('opens the editor on the click, never before', async () => {
    render(<JournalRow journal={{ day: '2026-10-14' }} />);
    // The editor is a lazy chunk: give it the time to load before saying it is not there.
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(screen.queryByTestId('journal-dialog')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByTestId('journal-open')); });
    await waitFor(() => expect(screen.getByTestId('journal-dialog')).toBeTruthy());
    // Closing it takes it away and writes nothing.
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('journal-dialog')).toBeNull());
    expect(mockMnemo.capture.toVault).not.toHaveBeenCalled();
  });
});
