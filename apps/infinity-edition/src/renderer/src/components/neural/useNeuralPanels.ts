// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNeuralPanels — the two things a click on a node opens: floating content
 * panels (double-click) and the right-click context menu.
 *
 * Both arrive as DOM events rather than callbacks, because the click is
 * detected on the CANVAS by the interaction hook — there is no React tree to
 * hand a handler to. This hook owns the resulting UI state and nothing else.
 *
 * Panels stack: each new one spawns slightly offset from the last (six
 * positions, then it wraps) and takes the top z-index, so opening several
 * memories in a row never buries one exactly under another.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { chronicleRef } from './chronicleRef';
import type { GraphNode } from './neuralTypes';
import type { NodePanelData } from './NeuralNodePanels';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { isImageMemory, loadNodeImage } from './nodeImage';

export interface NeuralContextMenu { x: number; y: number; node: GraphNode | null }

export function useNeuralPanels() {
  // ── Node content panels (double-click) + right-click context menu ───────────
  const [panels, setPanels] = useState<NodePanelData[]>([]);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; node: GraphNode | null } | null>(null);
  const panelZRef = useRef(50);
  const panelSpawnRef = useRef(0);

  const closePanel = useCallback((key: string) => {
    setPanels(ps => ps.filter(p => p.key !== key));
  }, []);

  const focusPanel = useCallback((key: string) => {
    setPanels(ps => {
      const top = ps.reduce((m, p) => Math.max(m, p.z), panelZRef.current);
      if (ps.find(p => p.key === key)?.z === top) return ps;
      panelZRef.current = top + 1;
      return ps.map(p => (p.key === key ? { ...p, z: top + 1 } : p));
    });
  }, []);

  // Double-click → open a floating panel and fetch the node's full content.
  useEffect(() => {
    const handler = (e: Event) => {
      const node = (e as CustomEvent).detail?.node as GraphNode | undefined;
      if (!node) return;
      const key = `${node.id}-${Date.now()}`;
      const offset = (panelSpawnRef.current++ % 6) * 26;
      panelZRef.current += 1;
      setPanels(ps => [...ps, {
        key, nodeId: node.id, vaultId: node.vaultId,
        title: node.label, spineType: node.spineType, vaultName: node.vaultName,
        x: 80 + offset, y: 70 + offset, z: panelZRef.current, loading: true,
      }]);
      // Rule 9. Without the ceiling a main process that never answers leaves the
      // panel on its spinner for the life of the window — and "still reading" and
      // "this will never arrive" are the same picture, so nobody presses reload.
      const ref = chronicleRef(node);
      withIpcTimeout(
        window.mnemo.neural.getNodeContent(ref),
        'neural.getNodeContent',
      )
        .then(res => {
          // An image memory's text is only its name: the picture is fetched next (nodeImage).
          const image = !!(res.success && res.data && isImageMemory(res.data.filePath, res.data.content));
          setPanels(ps => ps.map(p => p.key === key
            ? (res.success && res.data
                ? { ...p, loading: false, content: res.data.content, filePath: res.data.filePath, ...(image ? { image: 'loading' as const } : {}) }
                : { ...p, loading: false, error: res.error || 'error' })
            : p));
          if (!image || !res.data) return;
          void loadNodeImage(ref, res.data.filePath).then(src => {
            setPanels(ps => ps.map(p => (p.key === key ? { ...p, image: src ?? 'none' } : p)));
          });
        })
        .catch(err => {
          setPanels(ps => ps.map(p => (p.key === key ? { ...p, loading: false, error: String(err) } : p)));
        });
    };
    window.addEventListener('mnemo:neural-open-node', handler as EventListener);
    return () => window.removeEventListener('mnemo:neural-open-node', handler as EventListener);
  }, []);

  // Right-click → context menu (the graph freezes while it is open).
  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent).detail as { x: number; y: number; node: GraphNode | null };
      setContextMenu({ x: d.x, y: d.y, node: d.node });
    };
    window.addEventListener('mnemo:neural-context', handler as EventListener);
    return () => window.removeEventListener('mnemo:neural-context', handler as EventListener);
  }, []);

  // Dismissal belongs to ContextMenuShell, which the menu is now built on: it
  // closes on Escape, on a resize, and on a pointerdown outside itself — the
  // last one in the CAPTURE phase, so a press a widget swallows still closes
  // us, which the listener that lived here could not do. Keeping a second,
  // weaker copy here would only be a second thing to get wrong.

  return { panels, closePanel, focusPanel, contextMenu, setContextMenu };
}
