// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteVaultSection — the inspector's "Vault" line: which vault(s) this note
 * enters, and the gesture that changes it.
 *
 * A note has no vault field. Its FOLDER decides, through the DocWatch targets
 * each vault declares (noteVaultModel mirrors the core's contract). So
 * "change vault" is a MOVE: the file goes into a folder linked to the chosen
 * vault (VaultDestinationFlow finds or makes that folder). One rule, one
 * stored fact — a `vault:` key in the frontmatter would have been a second
 * rule able to contradict the folder.
 *
 * 🚨 "In no vault" is said out loud. A note created in an unlinked folder never
 * entered memory, and nothing on screen used to say so.
 *
 * 🎭 Four answers, never folded together: vaults still being read, the scan
 * failed, this window has no binding context (a note detached onto the board —
 * "unknown", never "none"), and the actual list.
 *
 * @module components/widgets/notes/NoteVaultSection
 */
import React, { useMemo, useRef, useState } from 'react';
import { Database } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useNotesVaultBindings, type VaultRef } from './NotesVaultBindingContext';
import { useNotify } from './useNotesNotices';
import VaultDestinationFlow, { type VaultFlowStatus } from './VaultDestinationFlow';
import { leafOf, vaultsForNote } from './noteVaultModel';
import { vaultRootErrorKey } from '../../settings/pages/notionToMemory';

export interface NoteVaultSectionProps {
  /** Absolute path of the note. */
  path: string;
  /** The notes root — where a vault's new notes folder is created. */
  notesDir: string | null;
  /** Moves the note into a folder. Absent = the line is read-only. */
  onMoveToFolder?: (destFolder: string) => Promise<string | null>;
}

const heading: React.CSSProperties = {
  fontSize: '12px', color: 'var(--text-primary)', fontWeight: 600, textTransform: 'uppercase',
  letterSpacing: '0.05em', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '4px',
};

const actionBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
  fontSize: '11.5px', padding: '6px 10px', borderRadius: '6px',
  border: '1px solid var(--border-subtle)', background: 'var(--bg-void)',
  color: 'var(--text-primary)', cursor: 'pointer', width: '100%',
};

export default function NoteVaultSection({ path, notesDir, onMoveToFolder }: NoteVaultSectionProps) {
  const { t } = useI18n();
  const { available, targets, loading, error } = useNotesVaultBindings();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<VaultFlowStatus>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const notify = useNotify();

  const entries = useMemo(() => vaultsForNote(path, targets), [path, targets]);
  const currentVaultIds = useMemo(() => entries.map(e => e.vaultId), [entries]);

  const moveTo = async (folder: string, vault: VaultRef): Promise<void> => {
    if (!onMoveToFolder) return;
    const moved = await onMoveToFolder(folder);
    // A failed move has already been announced by the move itself. A
    // successful one goes to the app's notice corner: the note's path changes,
    // its tab is re-keyed, and this panel remounts — a line here would vanish
    // before anyone read it.
    if (moved) notify('info', t('notes.vault.moved', { folder: leafOf(folder), vault: vault.name }));
  };

  let line: React.ReactNode;
  if (!available) {
    line = <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('notes.vault.unknownHere')}</span>;
  } else if (loading) {
    line = <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>{t('notes.vault.reading')}</span>;
  } else if (error && targets.length === 0) {
    // A vault-root code (doc 169 §11.7) is said in words, never shown raw.
    const rootKey = vaultRootErrorKey(error);
    line = <span style={{ fontSize: '11px', color: 'var(--accent-danger, #ff1744)' }}>{rootKey ? t(rootKey) : t('notes.vault.readFailed', { error })}</span>;
  } else if (entries.length === 0) {
    line = (
      <span style={{ fontSize: '11.5px', color: 'var(--accent-warning, #ffab00)', lineHeight: 1.45 }}>
        {t('notes.vault.none')}
      </span>
    );
  } else {
    line = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {entries.map(e => (
          <span
            key={e.vaultId}
            title={t('notes.vault.via', { folder: e.watchPath })}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-primary)' }}
          >
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: e.color || 'var(--text-muted)', flexShrink: 0 }} />
            <strong style={{ fontWeight: 600 }}>{e.vaultName}</strong>
          </span>
        ))}
      </div>
    );
  }

  const canChange = available && !loading && !!onMoveToFolder && !(error && targets.length === 0);

  return (
    <>
      <div style={heading}>{t('notes.vault.title')}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {line}

        {canChange && !open && (
          <button
            ref={triggerRef}
            onClick={() => { setStatus(null); setOpen(true); }}
            style={actionBtn}
          >
            <Database size={13} />
            {entries.length === 0 ? t('notes.vault.assign') : t('notes.vault.change')}
          </button>
        )}

        {open && (
          <VaultDestinationFlow
            currentVaultIds={currentVaultIds}
            notesDir={notesDir}
            heading={t('notes.vault.pickHeading')}
            onResolved={moveTo}
            onClose={() => setOpen(false)}
            onStatus={setStatus}
            triggerRef={triggerRef}
          />
        )}

        {status && (
          <span
            role="status"
            style={{
              fontSize: '10.5px', lineHeight: 1.4,
              color: status.type === 'error' ? 'var(--accent-danger, #ff1744)' : 'var(--text-secondary)',
            }}
          >
            {status.message}
          </span>
        )}
      </div>
    </>
  );
}
