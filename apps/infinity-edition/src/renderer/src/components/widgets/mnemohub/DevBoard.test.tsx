// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevBoard.test.tsx — the creator kanban (notes/tasks per dev app).
 * Locks add/move/delete and the localStorage persistence contract.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import { DevBoard } from './DevBoard';
import { mockMnemo } from '../../../../../test/setup';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mockMnemo.plugins.getLinkedDev.mockResolvedValue({
    success: true,
    data: [{ path: 'C:\\dev\\my-app', id: '@dev/my-app', displayName: 'My App', version: '1.0.0', valid: true }],
  });
});
afterEach(() => { cleanup(); });

async function addCard(text: string) {
  fireEvent.change(screen.getByPlaceholderText(/add a note or task/i), { target: { value: text } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^\+ add$/i })); });
}

describe('DevBoard', () => {
  it('adds a card to Ideas, tagged with a linked app', async () => {
    await act(async () => { render(<DevBoard />); });
    await waitFor(() => expect(screen.getByRole('option', { name: 'My App' })).toBeInTheDocument());

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'My App' } });
    await addCard('Fix the export bug');

    expect(screen.getByText('Fix the export bug')).toBeInTheDocument();
    // "My App" appears as both the select option and the card's tag chip
    expect(screen.getAllByText('My App').length).toBeGreaterThanOrEqual(2);
    // persisted
    const saved = JSON.parse(localStorage.getItem('mnemo_dev_board_v1') ?? '[]');
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ text: 'Fix the export bug', app: 'My App', col: 'backlog' });
  });

  it('moves a card right through the columns and deletes it', async () => {
    await act(async () => { render(<DevBoard />); });
    await addCard('Ship v2');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /move right/i })); });
    let saved = JSON.parse(localStorage.getItem('mnemo_dev_board_v1') ?? '[]');
    expect(saved[0].col).toBe('doing');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /delete/i })); });
    saved = JSON.parse(localStorage.getItem('mnemo_dev_board_v1') ?? '[]');
    expect(saved).toHaveLength(0);
    expect(screen.queryByText('Ship v2')).not.toBeInTheDocument();
  });

  it('restores a saved board and survives corrupt storage', async () => {
    localStorage.setItem('mnemo_dev_board_v1', JSON.stringify([
      { id: 'a', text: 'Restored card', col: 'testing' },
    ]));
    await act(async () => { render(<DevBoard />); });
    expect(screen.getByText('Restored card')).toBeInTheDocument();
    cleanup();

    localStorage.setItem('mnemo_dev_board_v1', '{not json');
    await act(async () => { render(<DevBoard />); });
    // corrupt store → empty board, no crash
    expect(screen.queryByText('Restored card')).not.toBeInTheDocument();
  });
});
