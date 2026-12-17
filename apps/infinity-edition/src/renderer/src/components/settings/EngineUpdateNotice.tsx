// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EngineUpdateNotice — the line under an installed local engine when the
 * running app asks for another recipe (main/models/engineRecipe.ts).
 *
 * Two levels, two colours: `proposed` (the engine still works, the update is
 * the version this app was tested with) and `required` (the engine no longer
 * works with this app). The button re-runs the engine's normal install, which
 * replaces the packages in place.
 *
 * Renders nothing when there is nothing to offer: the status IPCs send null
 * for a current install AND for an install with no recipe on disk (unknown is
 * not stale), unless the update is required.
 */
import { RefreshCw, Loader2, AlertTriangle } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';

export interface EngineUpdate {
  level: 'proposed' | 'required';
  state: 'stale' | 'unknown';
  installed: string | null;
  declared: string;
}

interface Props {
  update: EngineUpdate | null | undefined;
  /** Re-runs the engine's install. */
  onUpdate: () => void;
  /** An install of this engine is already running. */
  busy?: boolean;
}

export function EngineUpdateNotice({ update, onUpdate, busy = false }: Props) {
  const { t } = useI18n();
  if (!update) return null;
  const required = update.level === 'required';
  const tone = required ? 'var(--accent-danger-text, #f08080)' : 'var(--accent-warning-text, #e0a030)';
  return (
    <div
      role="status"
      data-level={update.level}
      style={{
        display: 'flex', alignItems: 'center', gap: 10, marginTop: 6, padding: '8px 12px', borderRadius: 10,
        background: 'var(--bg-surface)', border: `1px solid ${tone}`,
      }}
    >
      {required ? <AlertTriangle size={14} color={tone} /> : <RefreshCw size={14} color={tone} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: tone }}>
          {t(required ? 'engineUpdate.required' : 'engineUpdate.proposed')}
        </div>
        <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2, lineHeight: 1.4 }}>
          {t(required ? 'engineUpdate.requiredHint' : 'engineUpdate.proposedHint')}
        </div>
      </div>
      <button
        onClick={(ev) => { ev.stopPropagation(); if (!busy) onUpdate(); }}
        disabled={busy}
        style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, flexShrink: 0,
          cursor: busy ? 'default' : 'pointer', fontSize: 11.5,
          background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
        }}
      >
        {busy ? <Loader2 size={13} className="mnemo-spin" /> : <RefreshCw size={13} />}
        {t(busy ? 'engineUpdate.updating' : 'engineUpdate.action')}
      </button>
    </div>
  );
}
