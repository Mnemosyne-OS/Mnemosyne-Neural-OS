// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PFar — the P2P window as read from across the board (doc 107, doc 59 §6).
 *
 * The full window is a card with four steps, a mail screen and a replica
 * screen. None of that survives distance. From here the questions are: is my
 * node up and who is in link with me right now, is anything waiting for me
 * (a message, an invitation, a letter that has not left), and are the shared
 * copies in step. Then two doors that bring the camera (§6.7: choosing from
 * afar flies the window in, or the press looks like it did nothing).
 *
 * Same construction as WalletFar: the frame moves inward (`bareFarView`), each
 * figure carries its own surface, one unit drives the type from whichever
 * dimension runs out first, spacing steps on the 8pt grid, tokens only. One
 * focal point — the link — and everything else a level down.
 *
 * Every figure comes from p2pFarModel, which keeps it honest: nothing read =
 * a dash, OFFLINE = the word, never « 0 / 5 ».
 *
 * @module widgets/p2p/P2PFar
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { farCount, type P2PFarFigures } from './p2pFarModel';
import type { P2PTab } from '../P2PWidget';

export interface P2PFarProps {
  figures: P2PFarFigures;
  /** A press flies the camera in and lands on that tab. */
  onOpen: (tab: P2PTab) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const rootStyle: CSSProperties = {
  width: '100%', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
  justifyContent: 'center', background: 'transparent', color: 'var(--text-primary)', overflow: 'hidden',
};
const cardStyle: CSSProperties = {
  display: 'flex', flexDirection: 'column', boxSizing: 'border-box', borderRadius: 12,
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', boxShadow: 'var(--shadow-widget)',
};
const mono = 'var(--font-mono, ui-monospace, monospace)';

export default function P2PFar({ figures, onOpen, t }: P2PFarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const unit = Math.max(22, Math.min(76, Math.min(box.h * 0.17, box.w * 0.22) || 52));
  const pad = unit >= 44 ? 16 : 8;
  const groupGap = pad * 2;
  const label: CSSProperties = { fontSize: Math.max(9, Math.round(unit * 0.24)), color: 'var(--text-muted)', letterSpacing: '0.06em', textTransform: 'uppercase', lineHeight: 1.2 };
  const value: CSSProperties = { fontFamily: mono, fontVariantNumeric: 'tabular-nums', fontSize: Math.round(unit * 0.62), color: 'var(--text-primary)', lineHeight: 1 };
  const btn: CSSProperties = {
    flex: 1, padding: `${Math.round(unit * 0.16)}px ${Math.round(unit * 0.2)}px`, borderRadius: 8, cursor: 'pointer',
    border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', color: 'var(--text-primary)',
    fontSize: Math.max(10, Math.round(unit * 0.3)), lineHeight: 1.2, textAlign: 'center',
  };

  const { link } = figures;
  const focal = link.kind === 'online' ? `${link.proven} / ${link.trusted}` : link.kind === 'offline' ? t('p2p.far.offline') : '—';
  const focalLabel = link.kind === 'offline' ? t('p2p.far.offlineLabel', { n: link.trusted }) : t('p2p.far.inLink');
  const waiting = figures.unread ?? 0;

  return (
    <div ref={rootRef} style={{ ...rootStyle, gap: groupGap, padding: pad }} data-testid="p2p-far">
      {/* ── The one thing worth reading from across the board: the link ────── */}
      <section style={{ ...cardStyle, padding: pad, gap: Math.round(pad / 2), alignItems: 'baseline', flexDirection: 'row', flexWrap: 'wrap' }}>
        <span data-testid="p2p-far-link" style={{ ...value, fontSize: unit, color: link.kind === 'online' ? 'var(--synapse-cyan, #22d3ee)' : 'var(--text-secondary)' }}>{focal}</span>
        <span style={label}>{focalLabel}</span>
      </section>

      {/* ── What waits for me: three counts, one level down ────────────────── */}
      <section style={{ ...cardStyle, padding: pad, flexDirection: 'row', gap: groupGap, justifyContent: 'space-between' }}>
        {([
          ['unread', figures.unread, 'p2p.far.unread'],
          ['invites', figures.invites, 'p2p.far.invites'],
          ['pending', figures.pending, 'p2p.far.pending'],
        ] as const).map(([id, n, key]) => (
          <div key={id} style={{ display: 'flex', flexDirection: 'column', gap: Math.round(pad / 2), minWidth: 0 }}>
            <span data-testid={`p2p-far-${id}`} style={{ ...value, color: n !== null && n > 0 && id !== 'pending' ? 'var(--accent, #a78bfa)' : 'var(--text-primary)' }}>{farCount(n)}</span>
            <span style={label}>{t(key)}</span>
          </div>
        ))}
      </section>

      {/* ── Shared copies: only when the list was READ (absent ≠ none) ──────── */}
      {figures.shared !== null && figures.shared.replicas > 0 && (
        <section style={{ ...cardStyle, padding: pad, flexDirection: 'row', alignItems: 'baseline', gap: Math.round(pad / 2), flexWrap: 'wrap' }}>
          <span data-testid="p2p-far-shared" style={value}>{figures.shared.replicas}</span>
          <span style={label}>{t('p2p.far.shared', { n: figures.shared.replicas })}</span>
          {figures.shared.notInStep > 0 && (
            <span style={{ ...label, color: 'var(--accent-warning-text, #f59e0b)', textTransform: 'none', letterSpacing: 0 }}>{t('p2p.far.notInStep', { n: figures.shared.notInStep })}</span>
          )}
        </section>
      )}

      {/* ── Two doors. A press brings the camera (§6.7). ──────────────────────── */}
      <div style={{ display: 'flex', gap: pad }}>
        <button type="button" style={btn} onClick={() => onOpen('mail')}>
          {waiting > 0 ? t('p2p.far.openMessagesN', { n: waiting }) : t('p2p.far.openMessages')}
        </button>
        <button type="button" style={btn} onClick={() => onOpen('shared')}>{t('p2p.far.openShared')}</button>
      </div>
    </div>
  );
}
