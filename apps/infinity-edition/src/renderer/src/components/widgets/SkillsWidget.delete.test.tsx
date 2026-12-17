// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SkillsWidget.delete.test — a refused delete has to say so.
 *
 * 🚨 `deleteSkill` read `res.success` and had NO else. IPC handlers answer
 * with a verdict rather than throwing (rule 8), so a refusal — a file locked,
 * a store that could not be rewritten — arrived as a perfectly normal reply
 * and the widget did nothing with it: the row stayed, nothing was logged, and
 * pressing the bin again did nothing again. The panel has drawn `error` since
 * it was written; there was a place to say it all along.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import SkillsWidget from './SkillsWidget';

const list = vi.mocked(window.mnemo.capability.list);
const listDeclarative = vi.mocked(window.mnemo.capability.listDeclarative);
const deleteDeclarative = vi.mocked(window.mnemo.capability.deleteDeclarative);
const saveDeclarative = vi.mocked(window.mnemo.capability.saveDeclarative);
const scanTree = vi.mocked(window.mnemo.vault.scanTree);

// A step is required: SkillBuilder disables Save without a title AND a step,
// so an empty skill could never exercise the save path at all.
const SKILL = {
  id: 'skill-1', title: 'Digest a page', description: '', inputs: [],
  steps: [{ type: 'fetch_url' as const, as: 'page', url: 'https://example.test' }],
};

const shell = {
  id: 'skills', initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
} as unknown as Parameters<typeof SkillsWidget>[0];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  list.mockResolvedValue({ success: true, data: [] } as never);
  listDeclarative.mockResolvedValue({ success: true, data: [SKILL] } as never);
  scanTree.mockResolvedValue({ success: true, nodes: [] } as never);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

/** The row's own bin, by its tooltip — the three controls are otherwise
 *  identical ghost buttons carrying only an icon. */
const bin = (): HTMLElement => screen.getByTitle('Delete');

describe('deleting a declarative skill', () => {
  it('says why when the store refuses, instead of doing nothing at all', async () => {
    deleteDeclarative.mockResolvedValue({ success: false, error: 'EBUSY: skills.json is locked' } as never);
    render(<SkillsWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Digest a page')).toBeTruthy());

    await act(async () => { fireEvent.click(bin()); });

    await waitFor(() => expect(screen.getByText('EBUSY: skills.json is locked')).toBeTruthy());
    // ⛔ and the row is still there — nothing was pretended away.
    expect(screen.getByText('Digest a page')).toBeTruthy();
  });

  it('keeps the rest of the panel: a refused delete is a LINE, not the whole screen', async () => {
    // The list is drawn behind `!loading && !error`, and both a load failure
    // and an action failure used to write `error` — so one refused delete
    // blanked the panel and every skill you own looked deleted.
    deleteDeclarative.mockResolvedValue({ success: false, error: 'EBUSY' } as never);
    render(<SkillsWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Digest a page')).toBeTruthy());
    await act(async () => { fireEvent.click(bin()); });
    await waitFor(() => expect(screen.getByText('EBUSY')).toBeTruthy());
    expect(screen.getByText('My skills')).toBeTruthy();
  });

  it('a refused SAVE shows up in the builder, where the typing still is', async () => {
    // It happens with the builder open — the OTHER render branch — so writing
    // it to `error` meant nothing appeared at all, and the message only
    // surfaced later, as an empty list, once the builder was closed.
    saveDeclarative.mockResolvedValue({ success: false, error: 'ENOSPC' } as never);
    render(<SkillsWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Digest a page')).toBeTruthy());
    await act(async () => { fireEvent.click(screen.getByTitle('Edit')); });
    await act(async () => { fireEvent.click(screen.getByText('Save')); });
    await waitFor(() => expect(screen.getByText('ENOSPC')).toBeTruthy());
    // ⛔ and the builder is still open, with the draft in it.
    expect(screen.getByText('Save')).toBeTruthy();
  });

  it('removes the row and says nothing when the store agrees', async () => {
    deleteDeclarative.mockResolvedValue({ success: true, data: [] } as never);
    render(<SkillsWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Digest a page')).toBeTruthy());

    await act(async () => { fireEvent.click(bin()); });

    await waitFor(() => expect(screen.queryByText('Digest a page')).toBeNull());
    expect(screen.queryByText(/delete failed/i)).toBeNull();
  });
});
