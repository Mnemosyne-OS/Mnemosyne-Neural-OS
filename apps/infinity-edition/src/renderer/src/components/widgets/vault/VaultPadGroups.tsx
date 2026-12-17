// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultPadGroups — the pad itself: app/cartridge sandboxes first, then one
 * foldable family per vault TYPE, each holding its tiles.
 *
 * The sandboxes lead on purpose — they are the volatile half (they appear when
 * an app is launched, fill while you watch, and carry the permanence decision
 * only the human can make). The human vaults are the half already known by
 * heart, so they read fine further down.
 *
 * A tile's children are NOT nested inside it: an unfolded parent is followed by
 * a full-width band tinted with its accent, holding the children grid. That is
 * what keeps a deep tree readable at 340px wide.
 */
import type { ReactNode } from 'react';
import { TYPE_TINT, KNOWLEDGE_TINT, KNOWLEDGE_DIVIDER } from '../vaultTileUtils';
import VaultTile from '../VaultTile';
import { AddKnowledgeButton, type KnowledgeFolderState } from './AddKnowledgeButton';
import {
  indexedPct, resolveTileMetrics, VAULT_TYPE_ORDER, vaultGroupKey, splitVaultKinds,
  type VaultNode, type VaultManifest, type SpineStatRow,
} from '../vaultTypes';

export interface VaultPadGroupsProps {
  nodes: VaultNode[];
  weights: Record<string, number>;
  expandedIds: Set<string>;
  foldedGroups: Set<string>;
  onToggleGroup: (key: string) => void;
  onToggleExpand: (id: string) => void;
  /** Absent = the tiles carry no ◎ mute (pick mode). */
  onToggleMute?: (id: string) => void;
  onSelect: (m: VaultManifest) => void;
  /** Absent = no double-click launch. */
  onLaunchApp?: (m: VaultManifest) => void;
  metricsFor: (m: VaultManifest) => ReturnType<typeof resolveTileMetrics>;
  memBytesFor: (m: VaultManifest) => number | undefined;
  spineStatsByVault: Record<string, SpineStatRow[]>;
  appNames: Record<string, string>;
  /** The vault whose panel is open, so its tile reads as selected. */
  selected: VaultManifest | null;
  /** Compact tiles (the pad's mini mode). */
  miniPad: boolean;
  /** Tile to blink for a moment (a vault just created, that the Pad could not scroll to). */
  flashId?: string | null;
  /** Tint used for the app-sandbox family header. */
  appSandboxTint: string;
  /** What main said about the knowledge folder (`vault:scanTree`), for the empty line. */
  knowledgeState?: KnowledgeFolderState;
  /** A search is on: a family with no match is left out instead of shown at 0. */
  hideEmptyGroups?: boolean;
  /**
   * Pick mode: every tile is a checkbox, ticked when its id is here, and a
   * click (onSelect) toggles it. The orb's vault choice (Settings › Voice).
   */
  checkedIds?: Set<string>;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export default function VaultPadGroups({
  nodes, weights, expandedIds, foldedGroups, onToggleGroup, onToggleExpand,
  onToggleMute, onSelect, onLaunchApp, metricsFor, memBytesFor,
  spineStatsByVault, appNames, selected, miniPad, appSandboxTint, flashId = null, knowledgeState, hideEmptyGroups = false, checkedIds, t,
}: VaultPadGroupsProps) {
  // Pick mode is read in the Settings, by people at arm's length: wider tiles so a
  // name keeps whole words, and family headers a size up.
  const pick = checkedIds !== undefined;
  const tileMin = pick ? 150 : miniPad ? 88 : 110;
  const bandMin = pick ? 140 : miniPad ? 84 : 100;
  function renderPad(list: VaultNode[], parentMuted: boolean): ReactNode[] {
    return list.flatMap(n => {
      const id     = n.manifest.id;
      const weight = weights[id] ?? 100;
      const muted  = weight === 0 || parentMuted;
      const accent = TYPE_TINT[n.manifest.type] ?? 'rgba(142,142,147,1)';
      const isExpanded = expandedIds.has(id) && n.children.length > 0;

      const tile = (
        <VaultTile
          key={id}
          node={n}
          weight={weight}
          memBytes={memBytesFor(n.manifest)}
          parentMuted={parentMuted}
          isSelected={selected?.id === id}
          isExpanded={isExpanded}
          tileMetrics={metricsFor(n.manifest)}
          indexedPct={indexedPct(spineStatsByVault[id])}
          appNames={appNames}
          mini={miniPad}
          flash={flashId === id}
          onOpen={() => onSelect(n.manifest)}
          onLaunch={n.manifest.appSandbox && onLaunchApp ? () => onLaunchApp(n.manifest) : undefined}
          onToggleExpand={() => onToggleExpand(id)}
          onToggleMute={onToggleMute ? () => onToggleMute(id) : undefined}
          checked={checkedIds ? checkedIds.has(id) : undefined}
        />
      );

      if (!isExpanded) return [tile];

      return [
        tile,
        <div
          key={`${id}-band`}
          style={{
            gridColumn: '1 / -1',
            borderLeft: `2px solid ${accent.replace('1)', '0.5)')}`,
            background: accent.replace('1)', '0.05)'),
            borderRadius: '0 10px 10px 0',
            padding: '8px',
          }}
        >
          <div style={{
            display: 'grid',
            gridTemplateColumns: `repeat(auto-fill, minmax(${bandMin}px, 1fr))`,
            gap: miniPad ? '6px' : '8px',
          }}>
            {renderPad(n.children, muted)}
          </div>
        </div>,
      ];
    });
  }

            const { apps: appNodes, knowledge: packNodes, human: humanNodes } = splitVaultKinds(nodes, n => n.manifest);

            // Foldable families (same UX as Settings → Vaults): apps first,
            // then one group per vault TYPE present. Folded groups persist.
            const byType = new Map<string, VaultNode[]>();
            for (const n of humanNodes) {
              const type = vaultGroupKey(n.manifest);
              const bucket = byType.get(type);
              if (bucket) bucket.push(n); else byType.set(type, [n]);
            }
            const groups: { key: string; label: string; tint: string; list: VaultNode[] }[] = [];
            // Knowledge first, set apart by a rule (Tony, 06/10): it is not the
            // person's memory, and reads as a separate shelf above it.
            // Shown even empty, with the way to fill it (AddKnowledgeButton).
            if (!hideEmptyGroups || packNodes.length > 0) {
              groups.push({ key: 'knowledge', label: t('vaultWidget.sectionKnowledge'), tint: KNOWLEDGE_TINT, list: packNodes });
            }
            if (appNodes.length > 0) {
              groups.push({ key: 'apps', label: t('vaultWidget.sectionApps'), tint: appSandboxTint, list: appNodes });
            }
            for (const type of VAULT_TYPE_ORDER) {
              const list = byType.get(type);
              if (list && list.length > 0) {
                // The key stays the raw type (fold state, TYPE_TINT lookup); the
                // label goes through the SAME `vaultWidget.typeLabels.*` namespace
                // CreateVaultMini already uses — this group header was rendering
                // the raw English enum ("RESEARCH", "CUSTOM") in every locale.
                groups.push({ key: type, label: t(`vaultWidget.typeLabels.${type}`), tint: TYPE_TINT[type] ?? TYPE_TINT['CUSTOM'] ?? 'rgba(142,142,147,1)', list });
              }
            }

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {groups.map(g => {
                  const folded = foldedGroups.has(g.key);
                  return (
                    <div key={g.key} style={g.key === 'knowledge' && groups.length > 1 ? KNOWLEDGE_DIVIDER : undefined}>
                      <button
                        onClick={() => onToggleGroup(g.key)}
                        style={{
                          display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
                          background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-subtle)',
                          padding: '4px 2px 5px', cursor: 'pointer', textAlign: 'left',
                          color: 'var(--text-muted)', transition: 'color 140ms',
                        }}
                        onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
                        onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
                      >
                        <span style={{
                          display: 'inline-block', fontSize: '8px', lineHeight: 1,
                          transform: folded ? 'none' : 'rotate(90deg)',
                          transition: 'transform 150ms',
                        }}>▸</span>
                        <span style={{
                          width: '6px', height: '6px', borderRadius: '50%', flexShrink: 0,
                          background: g.tint, opacity: folded ? 0.45 : 1,
                        }} />
                        <span style={{ fontSize: pick ? '11px' : '9px', fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                          {g.label}
                        </span>
                        <span style={{ fontSize: pick ? '11px' : '9px', fontVariantNumeric: 'tabular-nums', opacity: 0.7 }}>
                          {g.list.length}
                        </span>
                      </button>
                      {!folded && g.list.length > 0 && (
                        <div style={{
                          display: 'grid',
                          gridTemplateColumns: `repeat(auto-fill, minmax(${tileMin}px, 1fr))`,
                          gap: miniPad ? '6px' : '8px', paddingTop: miniPad ? '6px' : '8px',
                        }}>
                          {renderPad(g.list, false)}
                        </div>
                      )}
                      {!folded && g.key === 'knowledge' && <AddKnowledgeButton t={t} empty={g.list.length === 0} state={knowledgeState} />}
                    </div>
                  );
                })}
              </div>
            );
}
