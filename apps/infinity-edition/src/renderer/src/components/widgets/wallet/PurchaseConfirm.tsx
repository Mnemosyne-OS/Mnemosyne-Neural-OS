// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PurchaseConfirm — the step between "I tapped a price" and "a browser opened".
 *
 * Shared by every paid rail (credit packs, license) so they cannot drift apart:
 * one place decides how a purchase is confirmed, and the caller supplies only
 * the amount and the facts that differ.
 *
 * Its own panel rather than window.confirm: the native dialog knows neither the
 * theme nor the typeface, and lands as an OS artefact on top of the app at the
 * exact moment looking trustworthy matters most. Every colour is a CSS variable,
 * so light theme follows with no branching.
 */

interface PurchaseConfirmProps {
  /** e.g. "$25" — the decision, so it leads. */
  amount: string;
  /** What the amount buys, in small caps under it. */
  lead: string;
  /** Short facts, one per line. Already translated. */
  rows: string[];
  cancelLabel: string;
  goLabel: string;
  onBack: () => void;
  onGo: () => void;
}

export function PurchaseConfirm({ amount, lead, rows, cancelLabel, goLabel, onBack, onGo }: PurchaseConfirmProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingTop: '4px' }}>
      {/* The amount is the decision — everything else is context. */}
      <div style={{ textAlign: 'center' }}>
        <div style={{
          fontSize: '34px', fontWeight: 700, lineHeight: 1.05,
          color: 'var(--text-primary)', letterSpacing: '-0.02em',
          fontFamily: 'var(--font-mono, monospace)',
        }}>
          {amount}
        </div>
        <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '4px', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
          {lead}
        </div>
      </div>

      <div style={{ height: '1px', background: 'var(--border-subtle)' }} />

      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
        {rows.map((row, i) => (
          <div key={i} style={{ display: 'flex', gap: '7px', alignItems: 'flex-start' }}>
            {/* A hairline dash, not an emoji — chrome stays typographic. */}
            <span style={{ flexShrink: 0, color: 'var(--text-muted)', fontSize: '9px', lineHeight: 1.45 }}>—</span>
            <span style={{ fontSize: '9px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>{row}</span>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: '7px', marginTop: '2px' }}>
        <button
          onClick={onBack}
          style={{
            flex: 1, padding: '9px 4px', borderRadius: '8px',
            border: '1px solid var(--border-subtle)', background: 'transparent',
            color: 'var(--text-secondary)', fontSize: '10px', fontWeight: 600, cursor: 'pointer',
          }}
          onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-surface-hover)'; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
        >
          {cancelLabel}
        </button>
        <button
          onClick={onGo}
          style={{
            flex: 1.6, padding: '9px 4px', borderRadius: '8px',
            border: '1px solid var(--accent-obsidian-border)',
            background: 'var(--accent-obsidian-bg)',
            color: 'var(--accent-obsidian-text)',
            fontSize: '10px', fontWeight: 700, cursor: 'pointer',
          }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--accent-obsidian-glow)'; }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--accent-obsidian-border)'; }}
        >
          {goLabel}
        </button>
      </div>
    </div>
  );
}

/** $ amount for a label, without trailing cents on whole dollars. */
export function formatUsd(usdMicro: number): string {
  const usd = usdMicro / 1_000_000;
  return `$${Number.isInteger(usd) ? usd : usd.toFixed(2)}`;
}
