// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CaptureShortcutsCard — the small floating card of capture shortcuts
 * (doc 220 §4): every key of the veil, and the hotkey that opens a capture.
 *
 * Not a modal: nothing behind it is blocked, it closes on Escape or a press
 * outside, and `?` toggles it. Shown on the veil and from the Captures window.
 *
 * @module components/captures/CaptureShortcutsCard
 */
import { useRef, type CSSProperties, type RefObject } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { useDismissOnOutside } from '../../hooks/useDismissOnOutside';
import { SHORTCUTS, acceleratorTokens } from './captureVeilModel';

/** Props of the card; `triggerRef` is the button that toggles it (a press on it is not « outside »). */
export interface CaptureShortcutsCardProps {
  open: boolean;
  onClose: () => void;
  triggerRef?: RefObject<HTMLElement | null>;
  /** The hotkey that opens a capture, as main registered it (`CommandOrControl+Shift+Alt+S`). */
  accelerator?: string | null;
  style?: CSSProperties;
}

const kbd: CSSProperties = {
  display: 'inline-block',
  minWidth: 22,
  padding: '1px 6px',
  borderRadius: 5,
  border: '1px solid var(--border-active)',
  background: 'var(--bg-input)',
  color: 'var(--text-primary)',
  fontFamily: 'var(--font-mono)',
  fontSize: 12,
  textAlign: 'center',
};

/** The floating card of shortcuts (veil and Captures window). */
export default function CaptureShortcutsCard({ open, onClose, triggerRef, accelerator, style }: CaptureShortcutsCardProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  // The trigger counts as inside: otherwise its press closes the card and its
  // click opens it again, and the button could never close what it opened.
  useDismissOnOutside(open, onClose, triggerRef ? [ref, triggerRef] : [ref]);
  if (!open) return null;
  const word = (k: string): string => (k.startsWith('@') ? t(`captures.keyNames.${k.slice(1)}`) : k);
  const row = (keys: readonly string[], label: string) => (
    <div key={label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '3px 0' }}>
      <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>{t(label)}</span>
      <span style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
        {keys.map((k, i) => <kbd key={`${k}-${i}`} style={kbd}>{word(k)}</kbd>)}
      </span>
    </div>
  );
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={t('captures.keys.title')}
      data-testid="capture-shortcuts"
      style={{
        position: 'absolute',
        zIndex: 50,
        width: 300,
        maxHeight: '70vh',
        overflowY: 'auto',
        padding: '12px 14px',
        borderRadius: 10,
        border: '1px solid var(--border-active)',
        background: 'var(--widget-raised-bg)',
        boxShadow: 'var(--widget-active-shadow)',
        ...style,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <strong style={{ color: 'var(--text-primary)', fontSize: 13 }}>{t('captures.keys.title')}</strong>
        <button type="button" onClick={onClose} aria-label={t('captures.close')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 16 }}>×</button>
      </div>
      {accelerator ? row(acceleratorTokens(accelerator), 'captures.keys.open') : null}
      {SHORTCUTS.map((s) => row(s.keys, s.label))}
    </div>
  );
}
