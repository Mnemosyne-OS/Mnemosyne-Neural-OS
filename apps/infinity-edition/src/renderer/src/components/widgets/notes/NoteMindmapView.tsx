// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteMindmapView — the whole-corpus semantic mind map.
 *
 * Center = the active note (or the corpus hub when none is open). Ring 1 =
 * its direct connections — vector resonance and [[wiki-links]] merged. Ring 2
 * = their connections. Click re-centers (that IS the navigation); double-click
 * opens the note. Layout is radial and deterministic (notesMindmap.ts) — the
 * same corpus always draws the same map.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MindmapProps } from './NotesAppTypes';
import { useI18n } from '../../../i18n/useI18n';
import { normalizeNotePath, type ResonanceTopology } from './notesResonance';
import {
  buildMindmapAdjacency, layoutMindmap, mindmapHub, mindmapTitleOf,
  type MindmapPlacedEdge, type MindmapPlacedNode,
} from './notesMindmap';

const MAX_LABEL_CHARS = 22;

function truncate(title: string): string {
  return title.length > MAX_LABEL_CHARS ? `${title.slice(0, MAX_LABEL_CHARS - 1)}…` : title;
}

function edgeColor(kind: MindmapPlacedEdge['kind']): string {
  return kind === 'semantic'
    ? 'var(--synapse-pink, #ff007f)'
    : 'var(--accent-info-text, #007a8c)';
}

function edgeOpacity(edge: MindmapPlacedEdge): number {
  if (edge.kind !== 'semantic') return 0.55;
  return 0.2 + edge.weight * 0.4;
}

export default function NoteMindmapView({
  semanticTopology, backlinksMap, allFiles, activeNotePath, mapLoading = false, openNote,
}: MindmapProps) {
  const { t } = useI18n();
  const [centerPath, setCenterPath] = useState<string | null>(activeNotePath ?? null);

  // Following the human: opening another note re-roots the map on it.
  useEffect(() => {
    if (activeNotePath) setCenterPath(activeNotePath);
  }, [activeNotePath]);

  const adjacency = useMemo(function adjacencyImpl() {
    const titleToPath: Record<string, string> = {};
    for (const f of allFiles) {
      if (f.isDirectory || !f.name.toLowerCase().endsWith('.md')) continue;
      titleToPath[f.name.replace(/\.md$/i, '').trim().toLowerCase()] = f.path;
    }
    return buildMindmapAdjacency(semanticTopology as ResonanceTopology, backlinksMap, titleToPath);
  }, [semanticTopology, backlinksMap, allFiles]);

  const effectiveCenter = useMemo(function effectiveCenterImpl() {
    if (centerPath && adjacency.neighbors.has(normalizeNotePath(centerPath))) return centerPath;
    if (centerPath) return centerPath; // a note with no connections still centers
    return mindmapHub(adjacency);
  }, [centerPath, adjacency]);

  // [SEARCH-ANYWAY] Weak neighbours found on demand for the current center,
  // merged into the map as ordinary semantic edges — their low weight already
  // draws them faint. A different center is a different question.
  const [weak, setWeak] = useState<{ forPath: string; items: Array<{ path: string; score: number }> } | null>(null);
  const [weakSearching, setWeakSearching] = useState(false);
  const [weakNotIndexed, setWeakNotIndexed] = useState(false);

  useEffect(() => {
    setWeak(null);
    setWeakNotIndexed(false);
  }, [effectiveCenter]);

  const adjacencyWithWeak = useMemo(function adjacencyWithWeakImpl() {
    if (!weak || !effectiveCenter) return adjacency;
    const center = normalizeNotePath(effectiveCenter);
    if (normalizeNotePath(weak.forPath) !== center) return adjacency;
    const neighbors = new Map(adjacency.neighbors);
    const displayPaths = new Map(adjacency.displayPaths);
    const list = [...(neighbors.get(center) ?? [])];
    for (const item of weak.items) {
      const p = normalizeNotePath(item.path);
      if (p === center || list.some(n => n.path === p)) continue;
      list.push({ path: p, kind: 'semantic', weight: item.score });
      if (!displayPaths.has(p)) displayPaths.set(p, item.path);
    }
    if (!displayPaths.has(center)) displayPaths.set(center, effectiveCenter.replace(/\\/g, '/'));
    neighbors.set(center, list);
    return { neighbors, displayPaths };
  }, [adjacency, weak, effectiveCenter]);

  // The center as it is NOW, for an answer that took its time.
  const centerRef = useRef(effectiveCenter);
  centerRef.current = effectiveCenter;

  const searchWeakConnections = async () => {
    if (!effectiveCenter || weakSearching) return;
    const askedFor = effectiveCenter;
    setWeakSearching(true);
    try {
      const res = await window.mnemo.notesSpines.findConnections(askedFor);
      // The center moved while memory was asked (another note was opened):
      // the items were already keyed by path, but the "not indexed" verdict
      // was not, and landed on a note that IS indexed.
      if (normalizeNotePath(askedFor) !== normalizeNotePath(centerRef.current ?? '')) return;
      if (res.success && res.data) {
        setWeakNotIndexed(!res.data.indexed);
        if (res.data.indexed) setWeak({ forPath: askedFor, items: res.data.neighbors ?? [] });
      } else {
        console.warn('[NotesApp] mindmap find connections failed:', res.error);
      }
    } catch (err) {
      console.warn('[NotesApp] mindmap find connections failed:', err);
    } finally {
      setWeakSearching(false);
    }
  };

  const layout = useMemo(
    () => (effectiveCenter ? layoutMindmap(effectiveCenter, adjacencyWithWeak) : null),
    [effectiveCenter, adjacencyWithWeak],
  );

  const nodeByPath = useMemo(function nodeByPathImpl() {
    const m = new Map<string, MindmapPlacedNode>();
    for (const n of layout?.nodes ?? []) m.set(normalizeNotePath(n.path), n);
    return m;
  }, [layout]);

  const renderEdge = (edge: MindmapPlacedEdge, i: number) => {
    const a = nodeByPath.get(normalizeNotePath(edge.from));
    const b = nodeByPath.get(normalizeNotePath(edge.to));
    if (!a || !b) return null;
    // A gentle curve bent toward the center keeps radial structure readable.
    const mx = (a.x + b.x) / 2 * 0.82;
    const my = (a.y + b.y) / 2 * 0.82;
    return (
      <path
        key={`e${i}`}
        d={`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`}
        fill="none"
        stroke={edgeColor(edge.kind)}
        strokeOpacity={edgeOpacity(edge)}
        strokeWidth={edge.kind === 'semantic' ? 1 : 1.4}
        strokeDasharray={edge.kind === 'semantic' ? '3 3' : undefined}
      />
    );
  };

  const renderNode = (node: MindmapPlacedNode) => {
    const label = truncate(node.title);
    const w = label.length * 6.6 + 18;
    const h = node.ring === 0 ? 28 : 22;
    const isCenter = node.ring === 0;
    return (
      <g
        key={node.path}
        transform={`translate(${node.x}, ${node.y})`}
        style={{ cursor: 'pointer' }}
        onClick={() => setCenterPath(node.path)}
        onDoubleClick={() => openNote?.(node.path)}
      >
        <title>{node.title}</title>
        <rect
          x={-w / 2} y={-h / 2} width={w} height={h} rx={6}
          fill={isCenter ? 'var(--synapse-pink-bg, rgba(255,0,127,0.08))' : 'var(--bg-panel)'}
          stroke={isCenter ? 'var(--synapse-pink, #ff007f)' : 'var(--border-subtle)'}
          strokeWidth={isCenter ? 1.4 : 1}
        />
        <text
          textAnchor="middle" dominantBaseline="central"
          fontSize={isCenter ? 12 : 10.5}
          fontWeight={isCenter ? 700 : 400}
          fill={node.ring === 2 ? 'var(--text-secondary)' : 'var(--text-primary)'}
        >
          {label}
        </text>
      </g>
    );
  };

  // Three states, honestly told apart: still loading, no notes at all, a
  // center with no connections yet.
  let emptyMessage: string | null = null;
  if (mapLoading && (!layout || layout.nodes.length <= 1)) emptyMessage = t('notes.mapLoading');
  else if (!layout) emptyMessage = t('notes.mindmapPickNote');
  else if (layout.nodes.length <= 1) emptyMessage = t('notes.mindmapNoConnections');

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: 'rgba(0,0,0,0.1)' }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '10px 16px', fontSize: '11px', color: 'var(--text-muted)',
      }}>
        <span>🕸️ {t('notes.mindmapTitle')}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ width: '14px', borderTop: '2px solid var(--accent-info-text, #007a8c)' }} />
            {t('notes.mindmapLegendWiki')}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ width: '14px', borderTop: '2px dashed var(--synapse-pink, #ff007f)' }} />
            {t('notes.mindmapLegendSemantic')}
          </span>
          <span style={{ fontStyle: 'italic' }}>{t('notes.mindmapHint')}</span>
        </span>
      </div>

      {emptyMessage ? (
        <div style={{
          flex: 1, display: 'flex', flexDirection: 'column', gap: '12px',
          alignItems: 'center', justifyContent: 'center',
          fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic', padding: '24px', textAlign: 'center',
        }}>
          <span>
            {weakNotIndexed
              ? t('notes.notIndexedYet')
              : weak && weak.items.length === 0 ? t('notes.findConnectionsNone') : emptyMessage}
            {layout && layout.nodes.length === 1 && (
              <span style={{ marginLeft: '6px', fontStyle: 'normal', color: 'var(--text-secondary)' }}>
                — {mindmapTitleOf(layout.nodes[0]?.path ?? '')}
              </span>
            )}
          </span>
          {!mapLoading && effectiveCenter && weak === null && !weakNotIndexed && (
            <button
              onClick={searchWeakConnections}
              disabled={weakSearching}
              style={{
                fontSize: '11px', fontStyle: 'normal',
                padding: '4px 12px', borderRadius: '4px',
                border: '1px solid var(--border-subtle)', background: 'transparent',
                color: 'var(--text-secondary)', cursor: weakSearching ? 'wait' : 'pointer',
              }}
            >
              {weakSearching ? t('notes.findConnectionsBusy') : t('notes.findConnections')}
            </button>
          )}
        </div>
      ) : (
        <svg
          viewBox="-420 -400 840 800"
          preserveAspectRatio="xMidYMid meet"
          style={{ flex: 1, width: '100%', minHeight: 0 }}
        >
          {layout?.edges.map(renderEdge)}
          {layout?.nodes.filter(n => n.ring === 2).map(renderNode)}
          {layout?.nodes.filter(n => n.ring === 1).map(renderNode)}
          {layout?.nodes.filter(n => n.ring === 0).map(renderNode)}
        </svg>
      )}
    </div>
  );
}
