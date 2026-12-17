// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devDiagnosticsStyles / types — the surfaces the diagnostics widget draws with,
 * and the two shapes it reads from the host.
 *
 * Split out so the panels extracted from the widget share ONE definition of a
 * card, a row and a meter: a second copy is how two halves of the same readout
 * start looking different.
 */
export const titleStyle: React.CSSProperties = {
  margin: 0, fontSize: '18px', fontWeight: 600, color: 'var(--text-primary)',
  letterSpacing: '0.02em', display: 'flex', alignItems: 'center', gap: '8px',
};

export const syncBtnStyle: React.CSSProperties = {
  background: 'var(--accent-success-bg)', border: '1px solid var(--accent-success-border)',
  borderRadius: '6px', padding: '6px 12px', color: 'var(--accent-success-text)',
  fontSize: '11px', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '6px',
  cursor: 'pointer', transition: 'all 150ms ease',
};

export const errorStyle: React.CSSProperties = {
  fontSize: '11px', color: 'var(--accent-error-text, #ef4444)',
  background: 'var(--accent-error-bg, rgba(239,68,68,0.08))',
  border: '1px solid var(--accent-error-border, rgba(239,68,68,0.3))',
  borderRadius: '6px', padding: '8px 10px',
};

export const cardStyle: React.CSSProperties = {
  background: 'var(--bg-surface)', backdropFilter: 'blur(16px)',
  border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '14px',
  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
};

export const cardHeaderStyle: React.CSSProperties = {
  fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)',
  display: 'flex', alignItems: 'center', gap: '6px',
};

export const subLineStyle: React.CSSProperties = {
  marginTop: '6px', fontSize: '10px', color: 'var(--text-muted)',
};

export const coreBgStyle: React.CSSProperties = {
  flex: 1, height: '18px', background: 'rgba(255, 255, 255, 0.05)',
  borderRadius: '2px', display: 'flex', alignItems: 'flex-end', overflow: 'hidden',
};

export const processRowStyle: React.CSSProperties = {
  display: 'grid', gridTemplateColumns: '1fr auto', gap: '10px',
  padding: '3px 0', alignItems: 'center',
};

export const statusPanelStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: '10px',
  background: 'var(--bg-surface-hover)', border: '1px solid var(--border-subtle)',
  borderRadius: '8px', padding: '12px',
};

export const runtimeRowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: '12px',
  padding: '8px 0', borderTop: '1px solid var(--border-subtle)',
};

export const meterBgStyle: React.CSSProperties = {
  width: '100%', height: '6px', background: 'rgba(255, 255, 255, 0.05)',
  borderRadius: '3px', overflow: 'hidden', marginTop: '8px',
};

export const meterFillStyle: React.CSSProperties = {
  height: '100%', borderRadius: '3px', transition: 'width 300ms ease-out',
};

