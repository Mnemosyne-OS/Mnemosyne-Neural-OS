// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SaveToVaultDialog — a chat answer written as a Markdown note into a vault the
 * person picks, with an optional sub-folder and a file name.
 *
 * It replaced the Notes app's PromptModal here, which was not portalled: inside
 * a board window its `position: fixed` was pinned to the window's transform
 * and the canvas pan took every press, so neither a field nor Cancel answered
 * and the chat sat behind a veil (field 2026-10-31). Same recipe as
 * TaskPlanDialog: portal to the body, the backdrop stops pointerdown, and
 * `useDismissOnOutside` closes on a press outside or Escape.
 *
 * The vaults come from `saveTargets` (useChatActions); the conversation's vault
 * is preselected. Nothing is written here: `onConfirm` is the widget's.
 *
 * @module widgets/chat/SaveToVaultDialog
 */
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Save, X } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import type { ChatVaultEntry } from './chatVaultEntry';
import {
  planBackdrop, planField, planIconBtn, planLabel, planPanel, glassBtn, glassPrimary,
} from '../../ui/planDialogStyles';

interface SaveToVaultValues {
  vaultId: string;
  subdir: string;
  filename: string;
}

interface SaveToVaultDialogProps {
  vaults: ChatVaultEntry[];
  defaultVaultId: string;
  defaultFilename: string;
  onConfirm: (values: SaveToVaultValues) => void;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export default function SaveToVaultDialog({ vaults, defaultVaultId, defaultFilename, onConfirm, onClose, t }: SaveToVaultDialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [vaultId, setVaultId] = useState(defaultVaultId);
  const [subdir, setSubdir] = useState('');
  const [filename, setFilename] = useState(defaultFilename);

  useDismissOnOutside(true, onClose, [panelRef]);

  const ready = !!vaultId && filename.trim().length > 0;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    onConfirm({ vaultId, subdir: subdir.trim(), filename: filename.trim() });
  };

  return createPortal(
    <div data-testid="save-vault-backdrop" onPointerDown={e => e.stopPropagation()} style={planBackdrop}>
      <div
        ref={panelRef}
        role="dialog"
        aria-label={t('chat.saveToVaultTitle')}
        style={{ ...planPanel, width: 'min(420px, calc(100vw - 32px))' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 20px 6px' }}>
          <span style={{ display: 'flex', color: 'var(--accent)' }}><Save size={17} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{t('chat.saveToVaultTitle')}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{t('chat.saveToVaultPickDesc')}</div>
          </div>
          <button type="button" onClick={onClose} title={t('notes.cancel')} aria-label={t('notes.cancel')} style={planIconBtn}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '10px 20px 18px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={planLabel}>{t('chat.saveVaultLabel')}</span>
            <select
              name="vault"
              value={vaultId}
              onChange={e => setVaultId(e.target.value)}
              style={planField}
            >
              {vaults.map(v => (
                <option key={v.id} value={v.id}>{v.protected ? `🔒 ${v.name}` : v.name}</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={planLabel}>{t('chat.saveSubdirLabel')}</span>
            <input name="subdir" value={subdir} onChange={e => setSubdir(e.target.value)} style={planField} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={planLabel}>{t('chat.saveFilenameLabel')}</span>
            <input name="filename" value={filename} onChange={e => setFilename(e.target.value)} autoFocus style={planField} />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button type="button" onClick={onClose} style={glassBtn}>{t('notes.cancel')}</button>
            <button type="submit" disabled={!ready} style={{ ...glassPrimary, opacity: ready ? 1 : 0.5 }}>{t('notes.confirm')}</button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
