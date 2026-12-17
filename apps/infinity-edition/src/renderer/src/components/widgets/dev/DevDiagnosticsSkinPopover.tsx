// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevDiagnosticsSkinPopover — the gear icon's panel.
 *
 * One setting: which face the CPU/memory meters wear (devDiagnosticsSkinPrefs.ts).
 * Same shape as AgendaSettingsPopover on purpose — one house pattern for "a
 * small in-widget settings panel", not a new one per widget.
 */
import { useRef } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import type { MeterSkin } from './devDiagnosticsSkinPrefs';

export interface DevDiagnosticsSkinPopoverProps {
  open: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  skin: MeterSkin;
  onChangeSkin: (skin: MeterSkin) => void;
}

const OPTIONS: MeterSkin[] = ['bars', 'gauge'];

export default function DevDiagnosticsSkinPopover({
  open, onClose, triggerRef, skin, onChangeSkin,
}: DevDiagnosticsSkinPopoverProps) {
  const { t } = useI18n();
  const panelRef = useRef<HTMLDivElement>(null);
  useDismissOnOutside(open, onClose, [panelRef, triggerRef]);

  if (!open) return null;

  return (
    <div
      ref={panelRef}
      data-testid="diagnostics-skin-popover"
      style={{
        position: 'absolute', top: 40, right: 8, zIndex: 20, width: 180,
        background: 'var(--bg-panel, #10121a)', border: '1px solid var(--border-subtle)',
        borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
        padding: 10, display: 'flex', flexDirection: 'column', gap: 8,
      }}
    >
      <div style={{
        fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.1em',
        textTransform: 'uppercase', color: 'var(--text-muted)',
      }}>
        {t('devDiagnostics.skinTitle')}
      </div>

      {OPTIONS.map((option) => (
        <button
          key={option}
          data-testid={`diagnostics-skin-option-${option}`}
          onClick={() => onChangeSkin(option)}
          style={{
            display: 'flex', alignItems: 'center', gap: 8,
            background: option === skin ? 'var(--bg-surface-hover)' : 'transparent',
            border: `1px solid ${option === skin ? 'var(--border-subtle)' : 'transparent'}`,
            borderRadius: 6, padding: '6px 8px', cursor: 'pointer', textAlign: 'left',
            fontSize: 11, color: option === skin ? 'var(--text-primary)' : 'var(--text-secondary)',
            fontWeight: option === skin ? 600 : 400,
          }}
        >
          <span style={{
            width: 8, height: 8, borderRadius: '50%', flexShrink: 0,
            background: option === skin ? 'var(--accent-success-text)' : 'transparent',
            border: `1px solid ${option === skin ? 'var(--accent-success-text)' : 'var(--border-subtle)'}`,
          }} />
          {t(`devDiagnostics.skin.${option}`)}
        </button>
      ))}
    </div>
  );
}
