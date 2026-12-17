// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamLedgerRow — one consolidation ledger in the Dream Lab list: its status
 * dot, which spine it belongs to, the approve/revoke/reset controls, and the
 * expanded detail showing what the night actually wrote.
 *
 * Revoking is deliberately two steps — the row opens an explanation strip
 * first, because a ledger is memory the engine sealed and a blind one-click
 * destruction is not a governance act. The parent owns which row is open, which
 * one is awaiting confirmation, and every IPC call behind these buttons.
 */
import { statPill, smallBtn, STATUS_COLOR, humanizeSpine } from './dreamStyles';

/** One consolidation as the list reads it (a subset of the dashboard row). */
export interface DreamLedgerItem {
  id: number;
  spine: string;
  status: string;
  route?: string | null;
  gate?: string | null;
  sourceCount: number;
}

/** The detail payload once loaded — 'loading' / 'error' while it is not. */
export type DreamLedgerDetail =
  | { sources: Array<{ vault: string; count: number }>; model?: string | null; updatedAt?: string | null; gate?: string | null; ledger?: string | null }
  | 'loading'
  | 'error'
  | undefined;

export interface DreamLedgerRowProps {
  c: DreamLedgerItem;
  isOpen: boolean;
  detail: DreamLedgerDetail;
  /** True while an action on THIS row is in flight. */
  busy: boolean;
  /** True while this row is asking for revoke confirmation. */
  confirmingRevoke: boolean;
  onToggleDetail: (id: number) => void;
  onAskRevoke: (id: number) => void;
  onCancelRevoke: () => void;
  onReview: (id: number, action: 'approve' | 'revoke' | 'reset') => void;
  t: (key: string) => string;
}

export default function DreamLedgerRow({
  c, isOpen, detail, busy, confirmingRevoke,
  onToggleDetail, onAskRevoke, onCancelRevoke, onReview, t,
}: DreamLedgerRowProps) {
  return (

  <div style={{
    display: 'flex', flexDirection: 'column',
    borderRadius: 8, border: '1px solid var(--border-subtle)',
    background: isOpen ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.02)',
  }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 8px' }}>
      <span style={{
        width: 8, height: 8, borderRadius: '50%', flexShrink: 0,
        background: STATUS_COLOR[c.status] ?? 'var(--text-muted)',
      }} />
      <div
        onClick={() => onToggleDetail(c.id)}
        title={t('dreamlab.detail_open_hint')}
        style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', cursor: 'pointer' }}
      >
        <span style={{ color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          <span style={{ color: 'var(--text-muted)', marginRight: 6, fontSize: '9px' }}>{isOpen ? '▾' : '▸'}</span>
          {humanizeSpine(c.spine)}
        </span>
        <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
          {c.sourceCount} {t('dreamlab.sources')} · {c.route || '—'}
          {c.gate && c.gate !== 'pass' ? ` · ${t('dreamlab.gate_failed')}` : ''}
          {c.route === 'local' && (
            <span
              title={t('dreamlab.local_quality_hint')}
              style={{ color: 'var(--warning, #fbbf24)' }}
            >
              {' '}· ⚠ {t('dreamlab.local_quality')}
            </span>
          )}
        </span>
      </div>
      {busy ? (
        <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>…</span>
      ) : (
        <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
          {c.status === 'draft' && (
            <button style={{ ...smallBtn, borderColor: 'var(--success, #4ade80)', color: 'var(--success, #4ade80)' }}
              onClick={() => onReview(c.id, 'approve')}>
              {t('dreamlab.approve')}
            </button>
          )}
          {(c.status === 'draft' || c.status === 'sealed') && (
            <button style={{ ...smallBtn, borderColor: 'var(--danger, #f87171)', color: 'var(--danger, #f87171)' }}
              onClick={() => onAskRevoke(c.id)}>
              {t('dreamlab.revoke')}
            </button>
          )}
          {c.status === 'revoked' && (
            <button style={smallBtn} onClick={() => onReview(c.id, 'reset')}>
              {t('dreamlab.reset')}
            </button>
          )}
        </div>
      )}
    </div>

    {/* Explained revoke — never a blind one-click destruction */}
    {confirmingRevoke && (
      <div style={{
        display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap',
        padding: '8px', borderTop: '1px solid var(--border-subtle)',
        background: 'rgba(248,113,113,0.06)',
      }}>
        <span style={{ flex: 1, minWidth: 200, fontSize: '10.5px', lineHeight: 1.45, color: 'var(--text-secondary)' }}>
          {t('dreamlab.revoke_explain')}
        </span>
        <button style={smallBtn} onClick={onCancelRevoke}>
          {t('dreamlab.cancel')}
        </button>
        <button style={{ ...smallBtn, borderColor: 'var(--danger, #f87171)', color: 'var(--danger, #f87171)' }}
          onClick={() => onReview(c.id, 'revoke')}>
          {t('dreamlab.revoke_confirm')}
        </button>
      </div>
    )}

    {/* Expanded detail — what the night actually wrote */}
    {isOpen && (
      <div style={{
        display: 'flex', flexDirection: 'column', gap: '6px',
        padding: '8px', borderTop: '1px solid var(--border-subtle)',
      }}>
        {detail === 'loading' && (
          <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>{t('dreamlab.loading')}</span>
        )}
        {detail === 'error' && (
          <span style={{ fontSize: '10.5px', color: 'var(--danger, #f87171)' }}>{t('dreamlab.detail_error')}</span>
        )}
        {detail && detail !== 'loading' && detail !== 'error' && (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
              {detail.sources.map(s => (
                <span key={s.vault} style={statPill}>{s.vault} · {s.count}</span>
              ))}
              {detail.model && <span style={statPill}>{detail.model}</span>}
              {detail.updatedAt && (
                <span style={statPill}>{new Date(detail.updatedAt).toLocaleString()}</span>
              )}
            </div>
            {detail.gate && detail.gate !== 'pass' && (
              <span style={{ fontSize: '10.5px', color: 'var(--warning, #fbbf24)', lineHeight: 1.4 }}>
                ⚠ {t('dreamlab.gate_failed_hint')}
              </span>
            )}
            {detail.ledger ? (
              <div style={{
                maxHeight: 190, overflowY: 'auto', padding: '8px 10px', borderRadius: 6,
                background: 'var(--bg-panel, rgba(10,12,20,0.5))',
                border: '1px solid var(--border-subtle)',
                fontSize: '11px', lineHeight: 1.55, whiteSpace: 'pre-wrap',
                color: 'var(--text-secondary)',
              }}>
                {detail.ledger}
              </div>
            ) : (
              <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                {t('dreamlab.detail_none')}
              </span>
            )}
          </>
        )}
      </div>
    )}
  </div>
  );
}
