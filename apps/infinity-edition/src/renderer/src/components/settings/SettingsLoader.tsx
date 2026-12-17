// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsLoader — shared loading state for settings pages, using the ∞ loader.
 *
 * `compact` is for a SECTION inside a page rather than the page itself: the
 * same mark, a third of the room. Without it, a panel waiting for a small list
 * would either take 220px of vertical space or invent its own loader, and
 * inventing one is how a settings page ended up saying "Drawing…"
 * (field 2026-08-27).
 */
import InfinityLoader from '../shell/InfinityLoader';

export function SettingsLoader({ label, compact = false }: { label?: string; compact?: boolean }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      gap: compact ? '8px' : '14px',
      padding: compact ? '18px 0' : '56px 0',
      minHeight: compact ? '90px' : '220px',
    }}>
      <InfinityLoader size={compact ? 40 : 92} />
      {label && <span style={{ fontSize: compact ? '11.5px' : '12px', color: 'var(--text-muted)' }}>{label}</span>}
    </div>
  );
}
