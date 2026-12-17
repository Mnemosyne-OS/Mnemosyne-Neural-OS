// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SaveToVaultDialog.test.tsx — the chat's « save to a vault » dialog: every
 * vault offered, Cancel and Escape close it, the press does not reach the board,
 * and the write goes to the vault chosen.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, renderHook, act } from '@testing-library/react';
import SaveToVaultDialog from './SaveToVaultDialog';
import { useChatActions, saveTargets } from './useChatActions';
import type { ChatVaultEntry } from './chatVaultEntry';

const v = (id: string, extra: Partial<ChatVaultEntry> = {}): ChatVaultEntry => ({
  id, name: id.toUpperCase(), type: 'DEV', state: 'ACTIVE', chronicleCount: 0, ...extra,
});
const t = (k: string) => k;

function mount(over: Partial<React.ComponentProps<typeof SaveToVaultDialog>> = {}) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(
    <SaveToVaultDialog
      vaults={[v('notes'), v('founders')]}
      defaultVaultId="founders"
      defaultFilename="note-2026-10-31"
      onConfirm={onConfirm}
      onClose={onClose}
      t={t}
      {...over}
    />,
  );
  return { onConfirm, onClose };
}

describe('SaveToVaultDialog', () => {
  beforeEach(() => vi.clearAllMocks());

  it('offers every vault, the conversation one preselected', () => {
    mount();
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect([...select.options].map(o => o.textContent)).toEqual(['NOTES', 'FOUNDERS']);
    expect(select.value).toBe('founders');
  });

  it('is portalled to the body and keeps its press from the board', () => {
    // A portal's events still bubble through the REACT tree: without the stop,
    // the board window that hosts the chat reads the press as a pan.
    const board = vi.fn();
    render(
      <div onPointerDown={board}>
        <SaveToVaultDialog vaults={[v('notes')]} defaultVaultId="notes" defaultFilename="n" onConfirm={vi.fn()} onClose={vi.fn()} t={t} />
      </div>,
    );
    const backdrop = screen.getByTestId('save-vault-backdrop');
    expect(backdrop.parentElement).toBe(document.body);
    fireEvent.pointerDown(screen.getByRole('combobox'));
    expect(board).not.toHaveBeenCalled();
  });

  it('Cancel, the close cross and Escape all close it without writing', () => {
    const { onClose, onConfirm } = mount();
    const cancels = screen.getAllByRole('button', { name: 'notes.cancel' });
    expect(cancels).toHaveLength(2);
    cancels.forEach(b => fireEvent.click(b));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(3);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('writes to the vault picked, with the sub-folder typed', () => {
    const { onConfirm } = mount();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'notes' } });
    fireEvent.change(document.querySelector('input[name="subdir"]')!, { target: { value: ' ideas ' } });
    fireEvent.click(screen.getByText('notes.confirm'));
    expect(onConfirm).toHaveBeenCalledWith({ vaultId: 'notes', subdir: 'ideas', filename: 'note-2026-10-31' });
  });
});

describe('useChatActions save', () => {
  beforeEach(() => vi.clearAllMocks());

  const hook = (vaultList: ChatVaultEntry[], targetVaultId = 'disabled') => {
    const setMessages = vi.fn();
    const { result } = renderHook(() => useChatActions({
      vaultList, targetVaultId, convId: 'c', messages: [], setMessages,
      isVectorizing: false, setIsVectorizing: vi.fn(), isExtractingFacts: false, setIsExtractingFacts: vi.fn(), t,
    }));
    return { result, setMessages };
  };

  it('saveTargets keeps active vaults and drops Memory Packs', () => {
    expect(saveTargets([v('a'), v('b', { state: 'SUSPENDED' }), v('p', { knowledgePack: true })]).map(x => x.id)).toEqual(['a']);
  });

  it('opens on the conversation vault and writes to the one confirmed', async () => {
    vi.mocked(window.mnemo.capability.run).mockResolvedValueOnce({ success: true, data: { path: 'C:\\v\\n.md' } });
    const { result } = hook([v('a'), v('b')], 'b');
    act(() => result.current.saveToVault('the answer'));
    expect(result.current.saveDraft?.defaultVaultId).toBe('b');
    expect(result.current.saveDraft?.targets.map(x => x.id)).toEqual(['a', 'b']);
    await act(() => result.current.confirmSave({ vaultId: 'a', subdir: '', filename: 'n' }));
    expect(window.mnemo.capability.run).toHaveBeenCalledWith('write_note_to_vault', { vaultId: 'a', subdir: '', filename: 'n', content: 'the answer' });
    expect(result.current.saveDraft).toBeNull();
  });

  it('cancel writes nothing', () => {
    const { result } = hook([v('a')]);
    act(() => result.current.saveToVault('x'));
    act(() => result.current.cancelSave());
    expect(result.current.saveDraft).toBeNull();
    expect(window.mnemo.capability.run).not.toHaveBeenCalled();
  });
});
