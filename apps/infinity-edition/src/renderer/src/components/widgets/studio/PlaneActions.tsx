// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlaneActions — what can be done with the plane you picked.
 *
 * Saving is a CHOICE of vault, every time, never a default that quietly decides
 * where a memory belongs (doc 58). Until it is made, the picture is a file in
 * the staging vault and nothing else: on the canvas as a sticker it is still a
 * staged file, and thrown away it leaves its words behind.
 */
import { ImagePlus, Save, Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { Artboard } from './studioBoardStore';

export interface PlaneActionsProps {
  board: Artboard;
  vaults: Array<{ workspaceId: string; name: string }>;
  onSave: (workspaceId: string) => void;
  onToCanvas: () => void;
  onDiscard: () => void;
}

export default function PlaneActions({ board, vaults, onSave, onToCanvas, onDiscard }: PlaneActionsProps) {
  const { t } = useI18n();
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      <select
        value=""
        onChange={e => onSave(e.target.value)}
        disabled={vaults.length === 0}
        aria-label={t('imageStudio.saveTo')}
        style={{ ...selectStyle, flex: '0 1 160px' }}
      >
        <option value="">{t('imageStudio.saveTo')}</option>
        {vaults.map(v => <option key={v.workspaceId} value={v.workspaceId}>{v.name}</option>)}
      </select>
      <button onClick={onToCanvas} style={btnStyle} title={t('imageStudio.toCanvas')}>
        <ImagePlus size={12} /> {t('imageStudio.toCanvas')}
      </button>
      <button onClick={onDiscard} style={btnStyle} title={t('imageStudio.discard')}>
        <Trash2 size={12} />
      </button>
      {board.savedTo && (
        <span style={{ fontSize: 10.5, color: 'var(--accent-success-text)', display: 'flex', alignItems: 'center', gap: 4 }}>
          <Save size={11} /> {t('imageStudio.kept')}
        </span>
      )}
      {/* The model that actually answered, and where it drew. Shown, so both
          have to be true: a local run that fell to the CPU took minutes. */}
      {board.model && (
        <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 'auto' }}>
          {board.model}{board.device ? ` · ${board.device}` : ''}
        </span>
      )}
    </div>
  );
}

const selectStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, padding: '5px 8px', borderRadius: 7, fontSize: 11,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)', cursor: 'pointer',
};

const btnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '5px 9px', borderRadius: 7,
  cursor: 'pointer', fontSize: 11,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};
