// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The style of one VaultTile: its shape (square, mini or pick row), the
 * border and wash that tell walled from admitted, the dimming when muted and
 * the lift on hover.
 */
import type { CSSProperties } from 'react';

export function vaultTileStyle({ accent, checked, effectiveMuted, flash, hovered, isApp, isSelected, isUnlocked, mini, parentMuted, pick }: {
  accent: string;
  checked: boolean | undefined;
  effectiveMuted: boolean;
  flash: boolean;
  hovered: boolean;
  isApp: boolean;
  isSelected: boolean;
  isUnlocked: boolean;
  mini: boolean;
  parentMuted: boolean;
  pick: boolean;
}): CSSProperties {
  return {
    position: 'relative',
    // The flash ring reads in the tile's OWN accent, not one house colour —
    // the keyframes pick it up from here (globals.css .vault-tile-flash).
    ...(flash ? { ['--flash-accent' as string]: accent.replace('1)', '0.55)') } : {}),
    // Mini pad: the tile collapses to icon + name (+ count) — no square.
    aspectRatio: mini || pick ? undefined : '1',
    minHeight: pick ? '58px' : mini ? undefined : '96px',
    borderRadius: '12px',
    // A WALLED app vault reads as "guest housing": dashed accent border.
    // Unlocking permanence graduates it to a solid border — it is real
    // memory now, so it stops looking provisional.
    border: pick
      ? `1px solid ${checked ? 'color-mix(in srgb, var(--accent) 55%, transparent)' : 'var(--border-subtle)'}`
      : !isUnlocked
      ? `1px dashed ${accent.replace('1)', isSelected ? '0.8)' : '0.45)')}`
      : `1px solid ${
          isApp
            ? accent.replace('1)', isSelected ? '0.8)' : '0.45)')
            : isSelected ? accent.replace('1)', '0.55)') : 'var(--border-subtle)'
        }`,
    // A WALLED app vault carries a faint accent wash; once the human unlocks
    // permanence it drops back to the ordinary surface. Tinted = quarantined,
    // plain = part of your memory — the same story the dashed border tells.
    background: pick
      ? (checked ? 'var(--accent-soft)' : 'var(--bg-surface)')
      : isSelected
      ? accent.replace('1)', '0.10)')
      : !isUnlocked
        ? accent.replace('1)', '0.07)')
        : 'var(--bg-surface)',
    cursor: 'pointer',
    display: 'flex',
    flexDirection: 'column',
    padding: mini ? '7px 8px 6px' : '10px 10px 8px',
    overflow: 'hidden',
    opacity: effectiveMuted ? (parentMuted ? 0.32 : 0.45) : 1,
    transform: hovered ? 'translateY(-1px)' : 'none',
    boxShadow: hovered ? '0 3px 10px rgba(0,0,0,0.18)' : 'none',
    transition: 'transform 140ms ease, box-shadow 140ms ease, background 140ms ease, border-color 140ms ease, opacity 250ms ease',
  };
}
