// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultDestinationFlow — "which vault?" answered as "which FOLDER?".
 *
 * A note enters a vault through its folder (noteVaultModel). So choosing a
 * vault for a note means finding — or making — a folder linked to it:
 *
 *   1. the vault picker;
 *   2. the chosen vault has ONE notes folder → that folder;
 *      several → the human picks one;
 *      none → create `<notes>/<vault>` and link it, or pick an existing
 *      folder and link it (a folder already feeding ANOTHER vault is refused);
 *   3. `onResolved(folder, vault)` — the caller moves a note there, or
 *      creates one there.
 *
 * Shared by the inspector ("change vault") and the new-note button, so the two
 * cannot drift into two different answers to the same question.
 *
 * Messages go through `onStatus`: the caller owns the line, because the flow
 * closes on some of them (already in that vault) and a message drawn inside a
 * closed flow would never be read.
 *
 * @module components/widgets/notes/VaultDestinationFlow
 */
import React, { useMemo, useState } from 'react';
import { FolderPlus, FolderOpen } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useNotesVaultBindings, type VaultRef } from './NotesVaultBindingContext';
import { useNotify } from './useNotesNotices';
import NotesVaultPicker from './NotesVaultPicker';
import { vaultsReceivingNotes, type PickerVault } from './vaultPickerModel';
import { folderNameForVault, leafOf, notesFoldersOf } from './noteVaultModel';

export type VaultFlowStatus = { type: 'error' | 'info'; message: string } | null;

export interface VaultDestinationFlowProps {
  /** Vaults the note is already in — picking one of them resolves nothing. */
  currentVaultIds?: ReadonlyArray<string>;
  /** The notes root — where a vault's new notes folder is created. */
  notesDir: string | null;
  /** The line above the picker. */
  heading: string;
  /** The folder is ready (exists and is linked to the vault). */
  onResolved: (folder: string, vault: VaultRef) => Promise<void>;
  /** The flow ended without a folder (cancel, or nothing to do). */
  onClose: () => void;
  onStatus: (status: VaultFlowStatus) => void;
  /** The control that opened the picker — "inside" for its dismiss rule. */
  triggerRef?: React.RefObject<HTMLElement | null>;
  /** Placement of the picker panel. */
  pickerStyle?: React.CSSProperties;
}

type Step =
  | { kind: 'picking' }
  | { kind: 'chooseFolder'; vault: VaultRef; folders: string[] }
  | { kind: 'noFolder'; vault: VaultRef };

const vaultFlowButton: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
  fontSize: '11.5px', padding: '6px 10px', borderRadius: '6px',
  border: '1px solid var(--border-subtle)', background: 'var(--bg-void)',
  color: 'var(--text-primary)', cursor: 'pointer', width: '100%', textAlign: 'left',
};

const quietButton: React.CSSProperties = {
  ...vaultFlowButton, border: 'none', background: 'transparent', color: 'var(--text-muted)',
};

export default function VaultDestinationFlow({
  currentVaultIds = [], notesDir, heading, onResolved, onClose, onStatus, triggerRef, pickerStyle,
}: VaultDestinationFlowProps) {
  const { t } = useI18n();
  const notify = useNotify();
  const { vaultList, targets, bindings, loading, error, getBinding, bindFolder } = useNotesVaultBindings();
  const [step, setStep] = useState<Step>({ kind: 'picking' });
  const [busy, setBusy] = useState(false);

  const receivingNotes = useMemo(
    () => vaultsReceivingNotes(loading ? null : bindings),
    [loading, bindings],
  );

  /** Links a folder to the vault, refusing one that already feeds ANOTHER vault. */
  const linkThenResolve = async (folder: string, vault: VaultRef): Promise<void> => {
    const existing = getBinding(folder);
    if (existing && existing.vaultId !== vault.id) {
      onStatus({ type: 'error', message: t('notes.vault.folderTaken', { folder: leafOf(folder), vault: existing.vaultName }) });
      return;
    }
    if (!existing) {
      const res = await bindFolder(folder, vault);
      if (!res.ok) {
        onStatus({ type: 'error', message: t('notes.vault.linkFailed', { error: res.error ?? '' }) });
        return;
      }
      // To the notice corner: what follows may remount whoever drew the flow.
      if (res.warning) notify('info', t('notes.vault.linkPending', { error: res.warning }));
    }
    await onResolved(folder, vault);
  };

  /** Runs one step. `work` may name the step to land on; otherwise the flow closes. */
  const run = async (work: () => Promise<Step | void>): Promise<void> => {
    setBusy(true);
    onStatus(null);
    try {
      const next = await work();
      if (next) setStep(next);
      else onClose();
    } catch (err) {
      console.error('[VaultDestinationFlow] failed:', err);
      onStatus({ type: 'error', message: t('notes.vault.linkFailed', { error: err instanceof Error ? err.message : String(err) }) });
    } finally {
      setBusy(false);
    }
  };

  const handlePick = (picked: PickerVault): void => {
    const vault = vaultList.find(v => v.id === picked.id);
    if (!vault) return;
    if (currentVaultIds.includes(vault.id)) {
      onStatus({ type: 'info', message: t('notes.vault.alreadyIn', { vault: vault.name }) });
      onClose();
      return;
    }
    const folders = notesFoldersOf(vault.id, targets);
    const only = folders.length === 1 ? folders[0] : undefined;
    if (only) void run(() => onResolved(only, vault));
    else if (folders.length > 1) setStep({ kind: 'chooseFolder', vault, folders });
    else setStep({ kind: 'noFolder', vault });
  };

  const createFolder = (vault: VaultRef): void => {
    if (!notesDir) return;
    const folder = `${notesDir.replace(/\\/g, '/').replace(/\/+$/, '')}/${folderNameForVault(vault.name, vault.id)}`;
    void run(async () => {
      const made = await window.mnemo.dialog.mkdir(folder);
      if (!made.success) {
        onStatus({ type: 'error', message: t('notes.vault.linkFailed', { error: made.error ?? '' }) });
        return;
      }
      await linkThenResolve(folder, vault);
    });
  };

  const pickFolder = (vault: VaultRef): void => {
    void run(async () => {
      const picked = await window.mnemo.dialog.selectFolder({ title: t('notes.vault.pickFolderTitle', { vault: vault.name }) });
      // Cancelling the OS dialog is an answer, not an error: back to the choice.
      if (!picked) return { kind: 'noFolder', vault };
      await linkThenResolve(picked.replace(/\\/g, '/').replace(/\/+$/, ''), vault);
    });
  };

  if (step.kind === 'picking') {
    return (
      <NotesVaultPicker
        vaults={vaultList}
        receivingNotes={receivingNotes}
        currentVaultId={currentVaultIds[0] ?? null}
        heading={heading}
        loading={loading}
        error={error}
        busy={busy}
        onPick={handlePick}
        onCancel={onClose}
        triggerRef={triggerRef}
        showAllInitially
        style={pickerStyle ?? { position: 'static', width: '100%' }}
      />
    );
  }

  if (step.kind === 'chooseFolder') {
    const { vault, folders } = step;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
          {t('notes.vault.whichFolder', { vault: vault.name })}
        </span>
        {folders.map(folder => (
          <button
            key={folder}
            disabled={busy}
            title={folder}
            onClick={() => void run(() => onResolved(folder, vault))}
            style={vaultFlowButton}
          >
            <FolderOpen size={13} /> {leafOf(folder)}
          </button>
        ))}
        <button disabled={busy} onClick={onClose} style={quietButton}>{t('notes.vault.cancel')}</button>
      </div>
    );
  }

  const { vault } = step;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <span style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
        {t('notes.vault.noFolder', { vault: vault.name })}
      </span>
      {notesDir && (
        <button disabled={busy} onClick={() => createFolder(vault)} style={vaultFlowButton}>
          <FolderPlus size={13} />
          {t('notes.vault.createFolder', { folder: folderNameForVault(vault.name, vault.id) })}
        </button>
      )}
      <button disabled={busy} onClick={() => pickFolder(vault)} style={vaultFlowButton}>
        <FolderOpen size={13} /> {t('notes.vault.pickFolder')}
      </button>
      <button disabled={busy} onClick={onClose} style={quietButton}>{t('notes.vault.cancel')}</button>
    </div>
  );
}
