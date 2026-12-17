// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlaneTextScan — the text found in a picture, line by line (doc 92 §20).
 *
 * Every line can be copied. The picked one (clicked here or on the picture)
 * opens for editing, with the two ways to change it side by side and their
 * price in their names: the model (paid, best on stylised lettering) or the
 * local eraser plus a text layer (free, the text stays editable).
 */
import { useEffect, useState } from 'react';
import { Copy, Sparkles, Type, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { ScanLine } from './textScanModel';

export interface PlaneTextScanProps {
  lines: ScanLine[];
  pick: number | null;
  onPick: (index: number | null) => void;
  onCopy: (text: string) => void;
  onEditAI: (index: number, next: string) => void;
  onEditLocal: (index: number, next: string) => void;
  onClose: () => void;
  /** A job is running: the two edit buttons wait. */
  busy: boolean;
  /** The OCR is reading: said, with the lines not there yet. */
  scanning?: boolean;
  /** Why the read failed, as a sentence; with `onOpenSettings` when the fix is installing the engine. */
  error?: string | null;
  onOpenSettings?: () => void;
}

export default function PlaneTextScan({
  lines, pick, onPick, onCopy, onEditAI, onEditLocal, onClose, busy, scanning = false, error = null, onOpenSettings,
}: PlaneTextScanProps) {
  const { t } = useI18n();
  const picked = pick !== null ? lines[pick] : undefined;
  const [draft, setDraft] = useState('');
  // The draft follows the line being edited: a new pick starts from its words.
  useEffect(() => { setDraft(picked?.text ?? ''); }, [picked]);

  return (
    <div data-testid="text-scan" style={panelStyle}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={titleStyle}>{t('imageStudio.textPanelTitle', { count: lines.length })}</span>
        {lines.length > 0 && (
          <button type="button" data-testid="text-copy-all" style={smallBtn}
            onClick={() => onCopy(lines.map(l => l.text).join('\n'))}>
            <Copy size={11} /> {t('imageStudio.textCopyAll')}
          </button>
        )}
        <button type="button" aria-label={t('imageStudio.close')} onClick={onClose} style={iconBtn}><X size={13} /></button>
      </div>
      {scanning && <div data-testid="text-scanning" style={mutedStyle}>{t('imageStudio.textScanning')}</div>}
      {!scanning && error && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={mutedStyle}>{error}</div>
          {onOpenSettings && (
            <button type="button" data-testid="text-open-settings" onClick={onOpenSettings} style={smallBtn}>
              {t('imageStudio.textOpenSettings')}
            </button>
          )}
        </div>
      )}
      {!scanning && !error && lines.length === 0 && <div style={mutedStyle}>{t('imageStudio.textNone')}</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, overflowY: 'auto', maxHeight: 260 }}>
        {lines.map((line, i) => (
          <div key={`${i}-${line.text}`} data-testid={`text-line-${i}`}
            style={{ ...rowStyle, borderColor: pick === i ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)' }}>
            <button type="button" onClick={() => onPick(pick === i ? null : i)} style={lineBtn} title={t('imageStudio.textEdit')}>
              {line.text}
            </button>
            <button type="button" aria-label={t('imageStudio.textCopy')} title={t('imageStudio.textCopy')}
              onClick={() => onCopy(line.text)} style={iconBtn}>
              <Copy size={12} />
            </button>
          </div>
        ))}
      </div>
      {picked && pick !== null && (
        <div data-testid="text-edit" style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <input
            value={draft}
            onChange={e => setDraft(e.target.value)}
            aria-label={t('imageStudio.textNewValue')}
            style={inputStyle}
          />
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            <button type="button" data-testid="text-edit-ai" disabled={busy || draft === picked.text}
              onClick={() => onEditAI(pick, draft)} style={{ ...editBtn, opacity: busy || draft === picked.text ? 0.45 : 1 }}>
              <Sparkles size={12} /> {t('imageStudio.textWithAI')}
            </button>
            <button type="button" data-testid="text-edit-local" disabled={busy}
              onClick={() => onEditLocal(pick, draft)} style={{ ...editBtn, opacity: busy ? 0.45 : 1 }}>
              <Type size={12} /> {draft.trim() ? t('imageStudio.textLocal') : t('imageStudio.textEraseOnly')}
            </button>
          </div>
          <div style={mutedStyle}>{t('imageStudio.textLocalHint')}</div>
        </div>
      )}
    </div>
  );
}

const panelStyle: React.CSSProperties = {
  position: 'absolute', top: 8, right: 8, zIndex: 31, width: 260,
  display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderRadius: 10,
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', boxShadow: '0 6px 18px rgba(0,0,0,0.3)',
};
const titleStyle: React.CSSProperties = {
  flex: 1, fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-secondary)',
};
const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4, padding: 3, borderRadius: 7, border: '1px solid var(--border-subtle)',
  background: 'var(--bg-surface)',
};
const lineBtn: React.CSSProperties = {
  flex: 1, minWidth: 0, textAlign: 'left', fontSize: 11, padding: '2px 4px', cursor: 'pointer',
  background: 'transparent', border: 'none', color: 'var(--text-primary)',
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};
const iconBtn: React.CSSProperties = {
  display: 'flex', padding: 3, borderRadius: 5, cursor: 'pointer',
  background: 'transparent', border: 'none', color: 'var(--text-muted)',
};
const smallBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4, padding: '2px 6px', borderRadius: 6, fontSize: 10, cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};
const editBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '4px 8px', borderRadius: 7, fontSize: 10.5, cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--accent-violet, #7c4dff)', color: 'var(--text-primary)',
};
const inputStyle: React.CSSProperties = {
  fontSize: 11, padding: '5px 7px', borderRadius: 6,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};
const mutedStyle: React.CSSProperties = { fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.35 };
