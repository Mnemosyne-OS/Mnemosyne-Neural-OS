// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesBindDepth.test — what a linked folder promises, memory keeps.
 *
 * The explorer lists every note under a linked folder at any depth. The binding
 * wrote `depth: 5`, so a note deeper than that was visible in the app and never
 * read by memory — a file you can open, search and edit, that Mnemosyne would
 * answer about as if it did not exist. That gap is the coverage drift measured
 * on the real install (2026-08-13), except built into the binding itself.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { NotesVaultBindingProvider, useNotesVaultBindings, NOTES_LINK_MARKER } from './NotesVaultBindingContext';

const wrapper = ({ children }: { children: ReactNode }) => (
  <NotesVaultBindingProvider>{children}</NotesVaultBindingProvider>
);

const VAULT = { id: 'v1', name: 'Notes', absolutePath: 'C:/vaults/notes' };

beforeEach(() => {
  vi.clearAllMocks();
  window.mnemo.vault.scanTree = vi.fn().mockResolvedValue({ success: true, nodes: [] });
  window.mnemo.vault.setDocWatch = vi.fn().mockResolvedValue({ success: true, watched: true });
});

describe('binding a folder from Notes', () => {
  it('watches the WHOLE tree, not the first five levels', async () => {
    const { result } = renderHook(() => useNotesVaultBindings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { await result.current.bindFolder('D:/docs', VAULT); });

    const target = vi.mocked(window.mnemo.vault.setDocWatch).mock.calls[0]?.[1];
    // -1 is DocWatch's "infinite" (effectiveDepth → Infinity); 5 is its default,
    // and the value this used to send.
    expect(target?.depth).toBe(-1);
  });

  it('still declares the notes contract it always did', async () => {
    const { result } = renderHook(() => useNotesVaultBindings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { await result.current.bindFolder('D:/docs', VAULT); });

    const target = vi.mocked(window.mnemo.vault.setDocWatch).mock.calls[0]?.[1];
    // Widening the depth is only safe because the contract stays narrow: two
    // text extensions, and the marker that keeps this target out of the repo
    // browser the notes app must not become.
    expect(target?.extensions).toEqual(['.md', '.txt']);
    expect(target?.description).toBe(NOTES_LINK_MARKER);
    // A linked folder declares no spine: its notes follow the classifier (2026-10-21).
    expect(target?.customSpine).toBeUndefined();
    expect(target?.enabled).toBe(true);
  });
});
