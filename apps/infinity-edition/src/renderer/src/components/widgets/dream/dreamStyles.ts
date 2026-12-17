// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dreamStyles — the Dream Lab's shared look: the card frame every section wears,
 * its title style, the stat pills, the two button sizes, the ledger status
 * colours, and the deterministic star field of the wake screen.
 *
 * Deliberately data, not components: the sections extracted from DreamWidget
 * need the same surfaces, and duplicating an inline style is how two panels
 * drift apart.
 */
import { IMG_SPINE_PREFIX, spineHuman } from '../../../lib/theiaFormat';

/** "FITNESS_TRAINING" → "Fitness training" (display only). An image
 *  category (DYNAMIC_IMG_*) is named in the reader's language. */
export function humanizeSpine(id: string): string {
  const s = id.startsWith(IMG_SPINE_PREFIX) ? spineHuman(id) : id.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const card: React.CSSProperties = {
  border: '1px solid var(--border-subtle)', borderRadius: 10,
  background: 'var(--bg-panel, rgba(10,12,20,0.4))', padding: '12px',
  display: 'flex', flexDirection: 'column', gap: '8px',
};

export const cardTitle: React.CSSProperties = {
  fontSize: '11px', fontWeight: 700, letterSpacing: '0.08em',
  textTransform: 'uppercase', color: 'var(--text-muted)',
};

export const statPill: React.CSSProperties = {
  fontSize: '11px', padding: '3px 8px', borderRadius: 999,
  border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
  background: 'rgba(255,255,255,0.03)', whiteSpace: 'nowrap',
};

export const btn: React.CSSProperties = {
  fontSize: '11px', padding: '5px 10px', borderRadius: 8, cursor: 'pointer',
  border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
  background: 'rgba(255,255,255,0.05)',
};

export const smallBtn: React.CSSProperties = {
  ...btn, fontSize: '10px', padding: '3px 8px',
};

export const STATUS_COLOR: Record<string, string> = {
  sealed:  'var(--success, #4ade80)',
  draft:   'var(--warning, #facc15)',
  revoked: 'var(--text-muted)',
};

/** localStorage key remembering which completed run the human already greeted. */
export const WAKE_ACK_KEY = 'mnemo:dream-wake-ack';

/** Deterministic star field for the wake animation (no Math.random — stable render). */
export const WAKE_STARS = Array.from({ length: 14 }, (_, i) => ({
  left: `${(i * 37 + 11) % 95}%`,
  top: `${(i * 53 + 7) % 60}%`,
  delay: `${(i % 5) * 0.6}s`,
  size: 1 + (i % 3),
}));
