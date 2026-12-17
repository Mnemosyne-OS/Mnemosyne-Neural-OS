// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NewNoteVaultDialog — the question the new-note button asks when the folder
 * it would write into enters no vault.
 *
 * Without it, a note created there never entered memory and nothing said so.
 * The dialog offers the same flow as the inspector's "change vault"
 * (VaultDestinationFlow), and one honest way out: create the note anyway,
 * outside memory — a scratch note is a legitimate choice, as long as it is a
 * CHOICE.
 *
 * Only asked when the folder is covered by no vault: a folder that already
 * feeds one has answered the question, and asking again on every "+" would be
 * noise.
 *
 * Shape and chrome follow PromptModal (the other modal of the Notes app).
 * Escape or the backdrop cancels; nothing is written until a choice is made.
 *
 * @module components/widgets/notes/NewNoteVaultDialog
 */
import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import VaultDestinationFlow, { type VaultFlowStatus } from './VaultDestinationFlow';

export interface NewNoteVaultDialogProps {
  notesDir: string | null;
  /** Creates the note in this folder — the resolved one, or the original for "no vault". */
  onCreate: (folder: string | undefined) => Promise<void> | void;
  /** The folder "+" was pressed for (undefined = the notes root). */
  originalFolder: string | undefined;
  onCancel: () => void;
}

export default function NewNoteVaultDialog({ notesDir, onCreate, originalFolder, onCancel }: NewNoteVaultDialogProps) {
  const { t } = useI18n();
  const [status, setStatus] = useState<VaultFlowStatus>(null);
  // The whole card counts as "inside" for the picker's dismiss rule, or a
  // press on "create without a vault" would close the dialog before its click.
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div
      onPointerDown={e => { if (e.target === e.currentTarget) onCancel(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 99999,
        background: 'var(--overlay-backdrop, rgba(0, 0, 0, 0.4))', backdropFilter: 'blur(8px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        ref={cardRef}
        role="dialog"
        aria-label={t('notes.vault.newNoteHeading')}
        style={{
          background: 'var(--bg-menu, #1e1e24)', border: '1px solid var(--border-subtle)',
          borderRadius: '12px', padding: '20px', width: '340px', maxHeight: '80%', overflowY: 'auto',
          boxShadow: '0 12px 40px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column', gap: '12px',
        }}
      >
        <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('notes.vault.newNoteHeading')}
        </h3>
        <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
          {t('notes.vault.newNoteHint')}
        </span>

        <VaultDestinationFlow
          notesDir={notesDir}
          heading={t('notes.vault.pickHeading')}
          onResolved={async folder => { await onCreate(folder); }}
          onClose={onCancel}
          onStatus={setStatus}
          triggerRef={cardRef}
        />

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

        <button
          onClick={() => { void onCreate(originalFolder); }}
          style={{
            fontSize: '11px', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer',
            border: '1px dashed var(--border-subtle)', background: 'transparent', color: 'var(--text-muted)',
          }}
        >
          {t('notes.vault.newNoteNoVault')}
        </button>
      </div>
    </div>
  );
}
