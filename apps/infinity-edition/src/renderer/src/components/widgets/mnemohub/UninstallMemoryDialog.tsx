// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * UninstallMemoryDialog — uninstalling an app that still holds memory: the
 * human governs its fate. Keep is the safe default (leftmost, plain); purging
 * is the deliberate act and says how much it destroys. A press outside cancels:
 * a stray click must never be able to erase memory.
 *
 * Extracted from MnemohubWidget.
 *
 * @module mnemohub/UninstallMemoryDialog
 */
import { HubDialog } from './HubDialog';
import { sandboxImagesLine } from '../../../lib/sandboxImagesLine';

interface Props {
  t: (key: string) => string;
  name: string;
  /** Chronicles in the app's vault; -1 = the vault exists, its count is unknown. */
  chronicles: number;
  /** Pictures in the app's images/, sent to the trash by a purge; -1 = unreadable. */
  images?: number;
  onKeep: () => void;
  onPurge: () => void;
  onCancel: () => void;
}

export function UninstallMemoryDialog({ t, name, chronicles, images, onKeep, onPurge, onCancel }: Props) {
  return (
    <HubDialog
      label={name}
      onCancel={onCancel}
      dismissOnBackdrop
      zIndex={50}
      panelStyle={{ maxWidth: '380px', borderRadius: '12px', padding: '16px', gap: '10px' }}
    >
      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
        {name}
      </div>
      <div style={{ fontSize: '11px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
        {/* -1 = the vault exists but its count is unknown (not mounted).
            Say so rather than print "0", which would understate the loss. */}
        {chronicles >= 0
          ? `${chronicles} ${t('hub.uninstallMemory.count')}`
          : t('hub.uninstallMemory.countUnknown')}
      </div>
      {sandboxImagesLine(t, images) && (
        <div style={{ fontSize: '11px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          {sandboxImagesLine(t, images)}
        </div>
      )}
      <div style={{ fontSize: '10px', lineHeight: 1.5, color: 'var(--text-muted)' }}>
        {t('hub.uninstallMemory.hint')}
      </div>
      <div style={{ display: 'flex', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
        <button
          onClick={onKeep}
          style={{
            flex: 1, minWidth: '120px', padding: '7px 10px', borderRadius: '8px',
            background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
            color: 'var(--text-primary)', fontSize: '11px', cursor: 'pointer',
          }}
        >
          {t('hub.uninstallMemory.keep')}
        </button>
        <button
          onClick={onPurge}
          style={{
            flex: 1, minWidth: '120px', padding: '7px 10px', borderRadius: '8px',
            background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-text)',
            color: 'var(--accent-danger-text)', fontSize: '11px', cursor: 'pointer',
          }}
        >
          {t('hub.uninstallMemory.purge')}
        </button>
        <button
          onClick={onCancel}
          style={{
            padding: '7px 10px', borderRadius: '8px', background: 'transparent',
            border: 'none', color: 'var(--text-muted)', fontSize: '11px', cursor: 'pointer',
          }}
        >
          {t('hub.uninstallMemory.cancel')}
        </button>
      </div>
    </HubDialog>
  );
}
