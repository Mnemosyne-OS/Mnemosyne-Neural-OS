// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GateDoor — one way out of a chat that cannot answer: a label, what the person
 * needs to know before pressing, and an arrow. Drawn by the first-run card
 * (ChatIntelligenceGate) and under a turn refused for want of credit
 * (ChatCreditDoors), so the two speak with the same door.
 *
 * @module chat/GateDoor
 */

/** One door: a label, what it costs the user to know, and an arrow. */
export function GateDoor({ label, hint, onClick }: {
  label: string; hint: string; onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', gap: '8px', width: '100%',
        padding: '8px 10px', borderRadius: '8px', boxSizing: 'border-box',
        border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
        textAlign: 'left', cursor: 'pointer',
        transition: 'background 200ms, border-color 200ms',
      }}
      onMouseEnter={e => {
        e.currentTarget.style.background = 'var(--nav-btn-hover)';
        e.currentTarget.style.borderColor = 'var(--border-active)';
      }}
      onMouseLeave={e => {
        e.currentTarget.style.background = 'var(--bg-surface)';
        e.currentTarget.style.borderColor = 'var(--border-subtle)';
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{
          display: 'block', fontSize: '10.5px', fontWeight: 600, color: 'var(--text-primary)',
        }}>{label}</span>
        {hint && (
          // Supporting detail, so --text-secondary rather than primary — but
          // sized up, because at 4:1 it cannot also be tiny.
          <span style={{
            display: 'block', marginTop: '3px', fontSize: '10px', lineHeight: 1.4,
            color: 'var(--text-secondary)',
          }}>{hint}</span>
        )}
      </span>
      <span style={{ fontSize: '10px', flexShrink: 0, color: 'var(--text-muted)' }}>→</span>
    </button>
  );
}
