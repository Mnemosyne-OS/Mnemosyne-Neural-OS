// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Badge displayed above the chat messages when a Neural Graph node is
 * focused — shows the node label, spine type, and vault, with a clear button.
 */
import { getSpineColor } from '../../../lib/spineColors';
import { useI18n } from '../../../i18n/useI18n';
import type { FocusedNode } from './chatTypes';

interface FocusedNodeBadgeProps {
  /** The currently focused graph node */
  node: FocusedNode;
  /** Clears the focused node (also broadcasts the deselection event) */
  onClear: () => void;
}

/**
 * Renders the focused-node context strip at the top of the chat column.
 */
export function FocusedNodeBadge({ node, onClear }: FocusedNodeBadgeProps) {
  const { t } = useI18n();
  return (
    <div
      style={{
        padding: '8px 12px',
        background: 'rgba(20, 20, 24, 0.65)',
        backdropFilter: 'blur(12px)',
        borderBottom: '1px solid var(--border-subtle)',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        animation: 'fadeIn 0.2s ease-out',
      }}
    >
      <div style={{
        width: '8px',
        height: '8px',
        borderRadius: '50%',
        backgroundColor: getSpineColor(node.spineType),
        boxShadow: `0 0 6px ${getSpineColor(node.spineType)}`,
      }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
          <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-primary)', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
            {node.label}
          </span>
          <span style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
            ({node.spineType})
          </span>
        </div>
        <div style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
          {t('chat.focusedNodeVault', { name: node.vaultName || t('chat.focusedNodeDefault') })}
        </div>
      </div>
      <button
        onClick={onClear}
        title={t('chat.focusedNodeClear')}
        style={{
          background: 'transparent',
          border: 'none',
          color: 'var(--text-muted)',
          cursor: 'pointer',
          fontSize: '14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '4px',
          borderRadius: '4px',
          transition: 'all 150ms',
        }}
        onMouseEnter={e => {
          e.currentTarget.style.color = 'var(--text-primary)';
          e.currentTarget.style.background = 'rgba(255,255,255,0.06)';
        }}
        onMouseLeave={e => {
          e.currentTarget.style.color = 'var(--text-muted)';
          e.currentTarget.style.background = 'transparent';
        }}
      >
        ✕
      </button>
    </div>
  );
}
