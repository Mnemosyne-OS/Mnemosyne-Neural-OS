// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultTile — one square tile of the Vault Pad grid.
 *
 * Shows at a glance: type accent, protection, name, chronicle count, RAM
 * footprint, indexing progress while it is short of 100%, RAG attention weight
 * (bottom gauge), and a sub-vault chip when children exist.
 * Click opens the settings panel; the chip toggles the children band;
 * the hover ◎ button mutes/unmutes without opening the panel.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { useHoverTip } from './chat/useHoverTip';

import { vaultLabel, type ResolvedTileMetric, type VaultNode } from './vaultTypes';
import { isProvisional as isProvisionalManifest } from '../vault/vaultPanelTypes';
import { vaultAccent } from './vaultTileUtils';
import { vaultTileStyle } from './vaultTileStyle';
import { SubVaultChip, VaultTileBottomRow, VaultTileGauge, VaultTileLock, VaultTileName, VaultTileTopRow } from './VaultTileParts';

/**
 * How long an app tile waits for a second click before opening its panel.
 * Long enough for an unhurried double-click, short enough that opening the panel
 * still feels like a click and not a load.
 */
const DOUBLE_CLICK_MS = 300;

interface VaultTileProps {
  node: VaultNode;
  weight: number;            // 0–100
  memBytes?: number;
  parentMuted: boolean;
  isSelected: boolean;
  isExpanded: boolean;
  /** Host-resolved tile metrics (app-declared, or the vault's chronicle count). */
  tileMetrics?: ResolvedTileMetric[];
  /** Share of the vault's chronicles that carry a vector, 0–100. null = unknown/empty. */
  indexedPct?: number | null;
  /** appId → app-declared name, so the tile matches MnemoHub (app tiles only). */
  appNames?: Record<string, string>;
  /** Dense Pad mode: icon + name + count only, no metrics/chips (header toggle). */
  mini?: boolean;
  /**
   * Blink this tile for a moment — the Pad's "here it is" after creating a
   * vault, and ONLY when scrolling to it moved nothing (see revealVault).
   */
  flash?: boolean;
  onOpen: () => void;
  /** Double-click shortcut: launch the app owning this sandbox (app tiles only). */
  onLaunch?: () => void;
  onToggleExpand: () => void;
  /** Mutes the vault for RAG. Absent = no ◎ button (pick mode, where muting means nothing). */
  onToggleMute?: () => void;
  /**
   * Pick mode: the tile is a checkbox (the orb's vault choice, Settings › Voice).
   * Defined = the ◎ mute, RAM, weight and gauge go; a ✓ badge in the app accent
   * says whether it is ticked (style-cartouche §2). Undefined = the Pad tile.
   */
  checked?: boolean;
}

export default function VaultTile({
  node,
  weight,
  memBytes,
  parentMuted,
  isSelected,
  isExpanded,
  tileMetrics,
  indexedPct,
  appNames,
  mini = false,
  flash = false,
  onOpen,
  onLaunch,
  onToggleExpand,
  onToggleMute,
  checked,
}: VaultTileProps) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(false);
  const tip = useHoverTip();

  // Single vs double click, disambiguated by hand rather than with onDoubleClick.
  // The panel that a single click opens is a full-cover overlay (inset:0) sitting
  // ON TOP of the pad, so the second click of a double-click landed on the panel,
  // not on this tile — and dblclick only fires when both clicks hit the same
  // element. The event could never fire at all. So: hold the open for one
  // double-click window, and if a second click arrives, launch instead.
  //
  // Only app tiles pay the delay — they are the only ones with a second gesture
  // to wait for. A plain vault tile opens on the click, as it always has.
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (clickTimer.current) clearTimeout(clickTimer.current); }, []);

  const handleClick = () => {
    if (!onLaunch) { onOpen(); return; }
    if (clickTimer.current) {
      clearTimeout(clickTimer.current);
      clickTimer.current = null;
      onLaunch();
      return;
    }
    clickTimer.current = setTimeout(() => {
      clickTimer.current = null;
      onOpen();
    }, DOUBLE_CLICK_MS);
  };

  const m = node.manifest;
  const isApp = Boolean(m.appSandbox);
  const accent = vaultAccent(m as { color?: string; type?: string; appSandbox?: unknown });
  const muted = weight === 0;
  const effectiveMuted = muted || parentMuted;
  const isProtected = m.permissions?.protection === 'MAXIMUM';
  // "Not admitted into your memory yet" — an app sandbox before the human unlock
  // OR a scratch vault before promotion. The dashed border and the padlock
  // watermark below say the same thing for both, because it IS the same state
  // (main/vault/vaultGovernance → isStillProvisional).
  const isUnlocked = !isProvisionalManifest(m);
  const childCount = node.children.length;
  const displayName = vaultLabel(m, appNames);
  const pick = checked !== undefined;

  // Real product names are long ("Restaurant & Client Manager"), and the tile is
  // a fixed square: two lines at full size plus two metric rows overflowed, and
  // the clip ate the metrics rather than the name. Step the size down instead of
  // truncating — the name is what you scan the Pad for, so it keeps its two
  // lines and gives up points instead of letters.
  // Pick mode carries no metrics, so the name gets the room: one point larger.
  const nameFontSize = (displayName.length > 22 ? 10.5 : displayName.length > 15 ? 11.5 : 12.5) + (pick ? 1.5 : 0);

  /**
   * The sub-vaults chip, « ▸ n », which opens the band of children. Drawn in
   * the bottom row of a full tile and in the TOP row of a mini one: the mini
   * tile dropped it with the bottom row, and its sub-vaults then had no way in
   * at all, the panel does not list children (audit VLT-04, 2026-11-14).
   */
  const subVaultChip = childCount > 0 ? (
    <SubVaultChip accent={accent} childCount={childCount} isExpanded={isExpanded} onToggleExpand={onToggleExpand} t={t} tip={tip} />
  ) : null;

  return (
    <div
      data-tile={m.id}
      className={flash ? 'vault-tile-flash' : undefined}
      onPointerDown={e => e.stopPropagation()}
      // Themed tooltip (doc 59) carries the FULL name first: the tile clamps at
      // two lines, so a name long enough to still be cut has nowhere else to be
      // read. For apps it also names the sandbox + the double-click launch hint.
      onMouseEnter={e => {
        setHovered(true);
        tip.show(e, isApp
          ? `${displayName} — ${t('vaultWidget.appSandboxLabel')} (${m.appSandbox?.appId ?? ''})`
            + (onLaunch ? `\n${t('vaultWidget.launchHint')}` : '')
          : displayName);
      }}
      onMouseLeave={() => { setHovered(false); tip.hide(); }}
      // Click opens the panel, double-click launches the app — see handleClick.
      // The launch stays on the double-click, and out of the tile's face, because
      // the tile is a memory readout first: launching is a bonus, not what you
      // came to the Pad for. The tooltip is what makes it findable.
      onClick={handleClick}
      {...(pick ? {
        role: 'checkbox',
        'aria-checked': checked,
        'aria-label': displayName,
        tabIndex: 0,
        onKeyDown: (e: KeyboardEvent) => {
          // A key on the sub-vaults chip inside is the chip's, not a tick.
          if (e.target !== e.currentTarget) return;
          if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onOpen(); }
        },
      } : {})}
      style={vaultTileStyle({ accent, checked, effectiveMuted, flash, hovered, isApp, isSelected, isUnlocked, mini, parentMuted, pick })}
    >
      <VaultTileLock accent={accent} effectiveMuted={effectiveMuted} isApp={isApp} isUnlocked={isUnlocked} mini={mini} pick={pick} />

      <VaultTileTopRow accent={accent} checked={checked} effectiveMuted={effectiveMuted} hovered={hovered} isApp={isApp} isProtected={isProtected} isUnlocked={isUnlocked} m={m} mini={mini} muted={muted} onToggleMute={onToggleMute} pick={pick} subVaultChip={subVaultChip} t={t} tip={tip} />

      <VaultTileName checked={checked} displayName={displayName} effectiveMuted={effectiveMuted} isSelected={isSelected} mini={mini} nameFontSize={nameFontSize} tileMetrics={tileMetrics} />

      {!mini && !pick && <div style={{ flex: 1 }} />}

      <VaultTileBottomRow indexedPct={indexedPct} isApp={isApp} m={m} memBytes={memBytes} mini={mini} muted={muted} pick={pick} subVaultChip={subVaultChip} t={t} tip={tip} weight={weight} />

      <VaultTileGauge accent={accent} effectiveMuted={effectiveMuted} pick={pick} weight={weight} />
      {tip.node}
    </div>
  );
}
