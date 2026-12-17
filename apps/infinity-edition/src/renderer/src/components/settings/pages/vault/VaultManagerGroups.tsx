// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultManagerGroups — the vault list in Settings › Vaults: one foldable family
 * per vault TYPE (apps first), each holding its tiles.
 *
 * Same shape as the Pad's own list, and deliberately so — a vault must look
 * like the same object in both places. What differs is the host: here the tile
 * opens the detail column on the right, there it opens a slide-over.
 */
import React from 'react';
import VaultTile from '../../../widgets/VaultTile';
import { AddKnowledgeButton, type KnowledgeFolderState } from '../../../widgets/vault/AddKnowledgeButton';
import { TYPE_TINT, KNOWLEDGE_TINT, KNOWLEDGE_DIVIDER } from '../../../widgets/vaultTileUtils';
import {
  resolveTileMetrics, VAULT_TYPE_ORDER, vaultGroupKey, splitVaultKinds,
  type VaultNode as PadVaultNode,
} from '../../../widgets/vaultTypes';
import type { VaultManifest, VaultTreeNode as VaultTreeNodeData } from './vaultTypes';

export interface VaultManagerGroupsProps {
  nodes: VaultTreeNodeData[];
  /** What main said about the knowledge folder (`vault:scanTree`), for the empty line. */
  knowledgeState?: KnowledgeFolderState;
  weights: Record<string, number>;
  expandedIds: Set<string>;
  foldedGroups: Set<string>;
  selected: VaultManifest | null;
  memBytesById: Record<string, number | undefined>;
  metricsFor: (m: VaultManifest) => ReturnType<typeof resolveTileMetrics>;
  appNames: Record<string, string>;
  onToggleGroup: (key: string) => void;
  onToggleExpand: (id: string) => void;
  onToggleMute: (id: string) => void;
  onSelect: (m: VaultManifest | null) => void;
  /** Tile to blink for a moment (a vault just created, that the list could not scroll to). */
  flashId?: string | null;
  /** While searching: a family with no match is left out, the empty Knowledge one included. */
  hideEmptyGroups?: boolean;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export default function VaultManagerGroups({
  nodes, weights, expandedIds, foldedGroups, selected, memBytesById, metricsFor,
  appNames, onToggleGroup, onToggleExpand, onToggleMute, onSelect, flashId = null, knowledgeState,
  hideEmptyGroups = false, t,
}: VaultManagerGroupsProps) {
  const renderTiles = (list: VaultTreeNodeData[], parentMuted: boolean): React.ReactNode[] =>
    list.flatMap(n => {
      const id = n.manifest.id;
      const weight = weights[id] ?? 100;
      const isExpanded = expandedIds.has(id) && (n.children?.length ?? 0) > 0;
      // The mini tile (one line per vault), drawn WIDER than in the Pad: the
      // list has the page's whole width since 2026-11-14, and at 88 px every
      // name was cut (« MnemoLaw … », « MNEMOSY… »). At 150 px the names fit
      // and 26 vaults still hold on one screen; the Pad's full square tile
      // made the list 2 000 px tall (measured in Chromium).
      const tile = (
        <VaultTile
          key={id}
          node={n as unknown as PadVaultNode}
          weight={weight}
          memBytes={memBytesById[id]}
          parentMuted={parentMuted}
          isSelected={selected?.id === id}
          isExpanded={isExpanded}
          tileMetrics={metricsFor(n.manifest)}
          appNames={appNames}
          mini
          flash={flashId === id}
          onOpen={() => onSelect(n.manifest)}
          onToggleExpand={() => onToggleExpand(id)}
          onToggleMute={() => onToggleMute(id)}
        />
      );
      if (!isExpanded) return [tile];
      return [
        tile,
        <div
          key={`${id}-band`}
          style={{
            gridColumn: '1 / -1',
            borderLeft: '2px solid var(--border-active)',
            background: 'var(--bg-surface)',
            borderRadius: '0 10px 10px 0',
            padding: '8px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
            gap: '6px',
          }}
        >
          {renderTiles(n.children ?? [], weight === 0 || parentMuted)}
        </div>,
      ];
    });

  const { apps: appNodes, knowledge: packNodes, human: humanNodes } = splitVaultKinds(nodes, n => n.manifest);

  // One foldable group per family: apps, then each vault TYPE present.
  const byType = new Map<string, VaultTreeNodeData[]>();
  for (const n of humanNodes) {
    const type = vaultGroupKey(n.manifest);
    const bucket = byType.get(type);
    if (bucket) bucket.push(n); else byType.set(type, [n]);
  }
  const groups: { key: string; label: string; tint: string; list: VaultTreeNodeData[] }[] = [];
  // Knowledge first, set apart by a rule — same order as the pad.
  // Shown even empty, with the way to fill it (AddKnowledgeButton), except
  // while searching: an empty family under a search reads as a match.
  if (!hideEmptyGroups || packNodes.length > 0) {
    groups.push({ key: 'knowledge', label: t('vaultWidget.sectionKnowledge'), tint: KNOWLEDGE_TINT, list: packNodes });
  }
  if (appNodes.length > 0) {
    groups.push({ key: 'apps', label: t('vaultWidget.sectionApps'), tint: 'rgba(167,139,250,1)', list: appNodes });
  }
  for (const type of VAULT_TYPE_ORDER) {
    const list = byType.get(type);
    if (list && list.length > 0) {
      groups.push({
        key: type,
        label: t(`vaultWidget.typeLabels.${type}`),
        tint: TYPE_TINT[type] ?? TYPE_TINT['CUSTOM'] ?? 'rgba(142,142,147,1)',
        list,
      });
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {groups.map(g => {
        const folded = foldedGroups.has(g.key);
        return (
          <div key={g.key} style={g.key === 'knowledge' && groups.length > 1 ? KNOWLEDGE_DIVIDER : undefined}>
            {/* Fold header — hairline row, accent dot, count, chevron. Settings
                text size and sentence case (2026-11-14): the Pad's 9 px capitals
                were the hardest line of the page to read. */}
            <button
              onClick={() => onToggleGroup(g.key)}
              aria-expanded={!folded}
              style={{
                display: 'flex', alignItems: 'center', gap: '8px', width: '100%',
                background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-subtle)',
                padding: '6px 2px 7px', cursor: 'pointer', textAlign: 'left',
                color: 'var(--text-secondary)', transition: 'color 140ms',
              }}
              onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-primary)')}
              onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
            >
              <span style={{
                display: 'inline-block', fontSize: '10px', lineHeight: 1,
                transform: folded ? 'none' : 'rotate(90deg)',
                transition: 'transform 150ms',
              }}>▸</span>
              <span style={{
                width: '7px', height: '7px', borderRadius: '50%', flexShrink: 0,
                background: g.tint, opacity: folded ? 0.45 : 1,
              }} />
              <span style={{ fontSize: '12px', fontWeight: 600 }}>{g.label}</span>
              <span style={{ fontSize: '12px', fontVariantNumeric: 'tabular-nums', color: 'var(--text-muted)' }}>
                {g.list.length}
              </span>
            </button>
            {!folded && g.list.length > 0 && (
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
                gap: '6px', paddingTop: '8px',
              }}>
                {renderTiles(g.list, false)}
              </div>
            )}
            {!folded && g.key === 'knowledge' && <AddKnowledgeButton t={t} empty={g.list.length === 0} state={knowledgeState} />}
          </div>
        );
      })}
    </div>
  );
}
