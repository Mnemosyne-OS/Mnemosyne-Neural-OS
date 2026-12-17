// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RemoveConfirmModal — confirmation dialog for removing a "My apps" card group.
 *
 * Extracted from MnemohubWidget. Removing only drops the LOCAL tracking record: a
 * group the gate knows (has a serverId) reappears on refresh, but a draft-only
 * group is lost for good — so a draft-only removal gets a louder warning.
 *
 * @module mnemohub/RemoveConfirmModal
 */
import type { Submission } from './submissionShared';
import { HubDialog } from './HubDialog';

interface RemoveConfirmModalProps {
  group: Submission[];
  t: (key: string) => string;
  onCancel: () => void;
  onConfirm: (group: Submission[]) => void;
}

export function RemoveConfirmModal({ group, t, onCancel, onConfirm }: RemoveConfirmModalProps) {
  const name = group[0]?.name || group[0]?.appId || '';
  // A group the gate knows (has a serverId) reappears on refresh; a draft-only
  // group is a local-only record that would be lost for good.
  const draftOnly = group.every(s => !s.serverId);
  return (
    <HubDialog
      label={t('hub.myApps.remove.title')}
      onCancel={onCancel}
      dismissOnBackdrop
      layer="fixed"
      zIndex={70}
      panelStyle={{ maxWidth: '400px', borderRadius: '12px', padding: '18px' }}
    >
        <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>{t('hub.myApps.remove.title')} — {name}</div>
        <div style={{ fontSize: '0.78rem', lineHeight: 1.5, color: draftOnly ? 'var(--hub-amber)' : 'var(--text-secondary)' }}>
          {draftOnly ? t('hub.myApps.remove.draftWarn') : t('hub.myApps.remove.trackedNote')}
        </div>
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '2px' }}>
          <button onClick={onCancel} className="hub-action-btn" style={{ background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.78rem', padding: '7px 14px', cursor: 'pointer', outline: 'none' }}>
            {t('hub.myApps.remove.cancel')}
          </button>
          <button onClick={() => onConfirm(group)} className="hub-action-btn" style={{ background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-text)', borderRadius: '8px', color: 'var(--accent-danger-text)', fontSize: '0.78rem', padding: '7px 14px', cursor: 'pointer', outline: 'none' }}>
            {t('hub.myApps.remove.confirm')}
          </button>
        </div>
    </HubDialog>
  );
}
