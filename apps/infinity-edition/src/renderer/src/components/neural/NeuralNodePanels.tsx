// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralNodePanels — floating, draggable, stackable panels that show a graph
 * node's full content. Opened on double-click of a node in the Neural Map.
 *
 * Internal to the Neural Map (rendered in its overlay layer): self-contained,
 * no dependency on the global SpatialCanvas widget system. Each panel drags by
 * its header and comes to the front on interaction. Several can be stacked.
 */
import { useEffect, useRef, useState } from 'react';
import { getSpineColor } from '../../lib/spineColors';

export interface NodePanelData {
  /** Unique panel instance key (a node can be opened more than once). */
  key: string;
  nodeId: number;
  vaultId: string;
  title: string;
  spineType: string;
  vaultName: string;
  x: number;
  y: number;
  z: number;
  loading: boolean;
  error?: string;
  content?: string;
  filePath?: string;
  /** An image memory's picture: being fetched, a data URL, or none to be had (nodeImage). Absent = not an image. */
  image?: 'loading' | 'none' | string;
}

interface NeuralNodePanelsProps {
  panels: NodePanelData[];
  onClose: (key: string) => void;
  onFocus: (key: string) => void;
  /** Localised strings: loading / error / empty captions + close tooltip, and the picture's. */
  labels: {
    loading: string; error: string; empty: string; close: string;
    imageLoading?: string; imageNone?: string; imageOpen?: string;
  };
}

function NodePanel({
  data, onClose, onFocus, labels,
}: {
  data: NodePanelData;
  onClose: (key: string) => void;
  onFocus: (key: string) => void;
  labels: NeuralNodePanelsProps['labels'];
}) {
  const [pos, setPos] = useState({ x: data.x, y: data.y });
  const dragRef = useRef<{ ox: number; oy: number; px: number; py: number } | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => { cleanupRef.current?.(); }, []);

  const onHeaderDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    onFocus(data.key);
    dragRef.current = { ox: pos.x, oy: pos.y, px: e.clientX, py: e.clientY };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      setPos({ x: d.ox + ev.clientX - d.px, y: d.oy + ev.clientY - d.py });
    };
    const up = () => { cleanupRef.current?.(); cleanupRef.current = null; dragRef.current = null; };
    /**
     * The browser took the pointer back; no `pointerup` follows.
     *
     * ⚖️ Here `up` IS the right handler and aliasing is deliberate: it commits
     * nothing — the panel's position lives in component state and is never
     * persisted, so there is no write to withhold and nothing to restore. What
     * matters is only that the listeners go, or the panel follows the pointer
     * for the rest of the session.
     */
    const cancel = up;
    // 🚨 Release the previous gesture before taking the slot. A second press
    // before the first release left the first `pointermove` on `window` with
    // nothing able to remove it — the panel then follows the pointer for the
    // rest of the session, and outlives its own unmount, because the cleanup
    // effect above can only call whatever the one slot holds by then.
    cleanupRef.current?.();
    cleanupRef.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  const accent = getSpineColor(data.spineType);

  return (
    <div
      onPointerDownCapture={() => onFocus(data.key)}
      style={{
        position: 'absolute', left: pos.x, top: pos.y, zIndex: data.z,
        width: 380, maxHeight: '70%',
        display: 'flex', flexDirection: 'column',
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 10,
        boxShadow: 'var(--shadow-widget, 0 12px 40px rgba(0,0,0,0.5))',
        backdropFilter: 'blur(16px)',
        overflow: 'hidden',
      }}
    >
      {/* Header (drag handle) */}
      <div
        onPointerDown={onHeaderDown}
        style={{
          flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8,
          padding: '0 6px 0 12px', height: 34, cursor: 'grab',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
          borderLeft: `2px solid ${accent}`,
        }}
      >
        <span style={{ width: 7, height: 7, borderRadius: '50%', background: accent, flexShrink: 0 }} />
        <span style={{
          flex: 1, fontSize: 11, fontFamily: 'monospace', fontWeight: 600,
          color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        }}>
          {data.title || data.spineType}
        </span>
        <button
          onClick={() => onClose(data.key)}
          title={labels.close}
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: 'var(--text-muted)', fontSize: 14, lineHeight: 1, padding: '3px 6px', borderRadius: 4,
          }}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--winbtn-close, #ff5f57)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
        >×</button>
      </div>

      {/* Meta line */}
      <div style={{
        flexShrink: 0, padding: '5px 12px', fontSize: 9, fontFamily: 'monospace',
        color: 'var(--text-muted)', borderBottom: '1px solid var(--border-subtle)',
        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
      }}>
        {data.spineType} · {data.vaultName}{data.filePath ? ` · ${data.filePath}` : ''}
      </div>

      {/* Body */}
      <div style={{
        flex: 1, overflow: 'auto', padding: 12,
        fontSize: 12, lineHeight: 1.5, fontFamily: 'var(--font-family, sans-serif)',
        color: 'var(--text-primary, #e6e6e6)', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        userSelect: 'text', WebkitUserSelect: 'text',
      }}>
        {data.image !== undefined && !data.loading && !data.error && (
          <div style={{ marginBottom: 10, whiteSpace: 'normal' }}>
            {data.image === 'loading' || data.image === 'none' ? (
              <span data-testid="node-image-note" style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                {data.image === 'loading' ? labels.imageLoading : labels.imageNone}
              </span>
            ) : (
              <img
                data-testid="node-image"
                src={data.image}
                alt={data.title}
                title={labels.imageOpen}
                style={{ display: 'block', maxWidth: '100%', maxHeight: 280, objectFit: 'contain', borderRadius: 6, cursor: data.filePath ? 'zoom-in' : 'default' }}
                onClick={() => {
                  // The full picture, in the app's image viewer (the same event the chat's thumbnails send).
                  if (data.filePath) window.dispatchEvent(new CustomEvent('mnemo:open-images', { detail: { paths: [data.filePath], startIndex: 0 } }));
                }}
              />
            )}
          </div>
        )}
        {data.loading
          ? <span style={{ color: 'var(--text-muted)' }}>{labels.loading}</span>
          : data.error
            ? <span style={{ color: 'var(--winbtn-close, #ff5f57)' }}>{labels.error}</span>
            : (data.content && data.content.trim().length > 0
                ? data.content
                : <span style={{ color: 'var(--text-muted)' }}>{labels.empty}</span>)}
      </div>
    </div>
  );
}

export default function NeuralNodePanels({ panels, onClose, onFocus, labels }: NeuralNodePanelsProps) {
  return (
    <>
      {panels.map(p => (
        <NodePanel key={p.key} data={p} onClose={onClose} onFocus={onFocus} labels={labels} />
      ))}
    </>
  );
}

export type { NeuralNodePanelsProps };
