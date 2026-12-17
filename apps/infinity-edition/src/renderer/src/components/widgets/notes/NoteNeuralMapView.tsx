// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteNeuralMapView — the neural map of the notes corpus ONLY.
 *
 * A deep-space sky: every note is a glowing star colored by its spine, spine
 * families own their sector, hubs burn brighter toward the center and the
 * resonance links draw colored arcs between them. Wheel zooms toward the
 * cursor, drag pans, buttons zoom/reset. The twinkle is pure CSS (no
 * requestAnimationFrame loop to leak); the LAYOUT stays deterministic and
 * never force-directed — same corpus, same sky (notesNeuralMap.ts).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize, X, ExternalLink, RefreshCw } from 'lucide-react';
import { KanbanProps } from './NotesAppTypes';
import { getSpineColor, parseFrontmatter } from './NotesAppUtils';
import { useI18n } from '../../../i18n/useI18n';
import {
  buildConstellation, buildSpineLegend,
  type ConstellationNode, type SpineLegendChip,
} from './notesNeuralMap';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { kanbanSummary } from './notesKanban';

export interface NoteNeuralMapProps {
  semanticTopology: NonNullable<KanbanProps['semanticTopology']>;
  mapLoading?: boolean;
  /** Rebuild the map from disk, cache bypassed. Absent = no button. */
  onResync?: () => void;
  /** The resync is in flight: button disabled and spinning. */
  resyncing?: boolean;
  openNote?: (path: string) => void;
}

/** How many hub labels are always visible (everything has a hover title). */
const HUB_LABELS = 10;

const BASE_VIEW = { x: -430, y: -410, w: 860, h: 820 };
const MIN_W = BASE_VIEW.w / 10;
const MAX_W = BASE_VIEW.w * 2.5;

/** A spine name can carry spaces/accents — an SVG id cannot. */
const haloId = (spine: string) => `nm-halo-${spine.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

/** Deterministic background dust — golden-angle spiral, no randomness. */
const DUST = Array.from({ length: 110 }, (_, i) => {
  const angle = i * 2.399963229728653;
  const radius = Math.sqrt((i + 0.5) / 110) * 560;
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
    r: 0.5 + (i % 3) * 0.35,
    o: 0.08 + (i % 5) * 0.05,
  };
});

interface StarPreview {
  node: ConstellationNode;
  /** null while loading; '' when the doc has no readable body. */
  excerpt: string | null;
  /** True for documents the editor cannot show (pdf, docx…) — open external. */
  external: boolean;
  error: string | null;
}

/** The hidden-families choice survives restarts — the sky reopens as left. */
const HIDDEN_SPINES_KEY = 'mnemo:notes_neuralmap_hidden';

export default function NoteNeuralMapView({ semanticTopology, mapLoading = false, onResync, resyncing = false, openNote }: NoteNeuralMapProps) {
  const { t } = useI18n();
  const [hiddenSpines, setHiddenSpines] = useState<ReadonlySet<string>>(() => {
    try {
      const raw = localStorage.getItem(HIDDEN_SPINES_KEY);
      if (raw) return new Set(JSON.parse(raw) as string[]);
    } catch (err) {
      console.warn('[NotesApp] Could not load the neural map spine filter:', err);
    }
    return new Set();
  });
  const [view, setView] = useState(BASE_VIEW);
  const [preview, setPreview] = useState<StarPreview | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ id: number; px: number; py: number; moved: boolean; captured: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  /*
   * The family strip is capped, and everything past the cap lives behind one
   * control. `SpineType` is `string`, so the number of families has no ceiling
   * and the strip used to render every one of them in a wrapping row.
   */
  const [moreOpen, setMoreOpen] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const morePanelRef = useRef<HTMLDivElement>(null);
  useDismissOnOutside(moreOpen, () => setMoreOpen(false), [morePanelRef, moreBtnRef]);

  const sky = useMemo(
    () => buildConstellation(
      semanticTopology as Parameters<typeof buildConstellation>[0],
      { hiddenSpines },
    ),
    [semanticTopology, hiddenSpines],
  );

  const hubCut = useMemo(() => {
    const degrees = sky.nodes.map(n => n.degree).sort((a, b) => b - a);
    return degrees[Math.min(HUB_LABELS, degrees.length) - 1] ?? 0;
  }, [sky]);

  const empty = sky.nodes.length === 0;

  // Wheel zoom must preventDefault, and React's synthetic wheel handler can be
  // registered passive — a native listener (with cleanup) is the reliable way.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      setView(v => {
        const factor = e.deltaY > 0 ? 1.18 : 1 / 1.18;
        const nw = Math.min(Math.max(v.w * factor, MIN_W), MAX_W);
        const scale = nw / v.w;
        // Anchor the zoom on the cursor: the point under it stays put.
        const mx = v.x + ((e.clientX - rect.left) / rect.width) * v.w;
        const my = v.y + ((e.clientY - rect.top) / rect.height) * v.h;
        return { x: mx - (mx - v.x) * scale, y: my - (my - v.y) * scale, w: nw, h: v.h * scale };
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
    // The svg mounts LATE when the first render was a loading/empty state —
    // re-attach whenever the branch that renders it changes, or zoom is dead.
  }, [mapLoading, empty]);

  const zoomBy = (factor: number) => {
    setView(v => {
      const nw = Math.min(Math.max(v.w * factor, MIN_W), MAX_W);
      const scale = nw / v.w;
      const cx = v.x + v.w / 2;
      const cy = v.y + v.h / 2;
      return { x: cx - (v.w * scale) / 2, y: cy - (v.h * scale) / 2, w: nw, h: v.h * scale };
    });
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    suppressClickRef.current = false;
    dragRef.current = { id: e.pointerId, px: e.clientX, py: e.clientY, moved: false, captured: false };
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    const svg = svgRef.current;
    if (!drag || !svg) return;
    const rect = svg.getBoundingClientRect();
    const dxPx = e.clientX - drag.px;
    const dyPx = e.clientY - drag.py;
    if (!drag.moved && Math.abs(dxPx) + Math.abs(dyPx) <= 2) return;
    // Capture LAZILY, on the first real movement: capturing on pointerdown
    // retargets every event (the click included) to the svg, which is exactly
    // how the stars went dead. A plain click never captures anything.
    if (!drag.captured) {
      drag.captured = true;
      drag.moved = true;
      svg.setPointerCapture?.(drag.id);
    }
    drag.px = e.clientX;
    drag.py = e.clientY;
    setView(v => ({ ...v, x: v.x - (dxPx * v.w) / rect.width, y: v.y - (dyPx * v.h) / rect.height }));
  };
  const onPointerUp = () => {
    // A drag must not fire the star's click when the button releases on it.
    suppressClickRef.current = dragRef.current?.moved ?? false;
    dragRef.current = null;
  };

  // Click = preview card, not navigation: the human stays on the map and the
  // card carries the "open" action. Reading the excerpt is async.
  const showStar = async (node: ConstellationNode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (!/\.(md|mdx|txt|rst|adoc)$/i.test(node.path)) {
      setPreview({ node, excerpt: null, external: true, error: null });
      return;
    }
    setPreview({ node, excerpt: null, external: false, error: null });
    try {
      const res = await window.mnemo.dialog.readFile(node.path);
      if (res.success && typeof res.content === 'string') {
        const parsed = parseFrontmatter(res.content);
        setPreview(prev => prev?.node.path === node.path
          ? { ...prev, excerpt: kanbanSummary(parsed.markdown, 420) }
          : prev);
      } else {
        setPreview(prev => prev?.node.path === node.path
          ? { ...prev, excerpt: '', error: res.error ?? 'unreadable' }
          : prev);
      }
    } catch (err) {
      setPreview(prev => prev?.node.path === node.path
        ? { ...prev, excerpt: '', error: String(err) }
        : prev);
    }
  };

  // Escape closes the card — with cleanup, like every listener here.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPreview(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const applyHidden = (next: Set<string>) => {
    try {
      localStorage.setItem(HIDDEN_SPINES_KEY, JSON.stringify([...next]));
    } catch (err) {
      console.warn('[NotesApp] Could not persist the neural map spine filter:', err);
    }
    setHiddenSpines(next);
  };

  const toggleSpine = (spine: string) => {
    const next = new Set(hiddenSpines);
    if (next.has(spine)) next.delete(spine);
    else next.add(spine);
    applyHidden(next);
  };

  const legend = useMemo(
    () => buildSpineLegend(sky.spines, hiddenSpines),
    [sky.spines, hiddenSpines],
  );
  /** Hidden families the strip could not seat — the overflow says how many. */
  const hiddenInMore = legend.overflow.filter(c => c.hidden).length;

  const allHidden = sky.spines.length > 0 && sky.spines.every(s => hiddenSpines.has(s.spine));
  const toggleAllSpines = () => {
    applyHidden(allHidden
      ? new Set<string>()
      : new Set([...hiddenSpines, ...sky.spines.map(s => s.spine)]));
  };

  /**
   * One chip, drawn the same on the strip and inside the overflow panel.
   *
   * Off = dashed border + dimmed dot, never line-through: a struck label is
   * unreadable, and the legend must stay a legible list of names whatever is
   * hidden. `block` lays it out as a full-width row for the panel's list.
   */
  const renderSpineChip = (chip: SpineLegendChip, block = false): React.ReactNode => {
    const { spine, count, hidden: off } = chip;
    const color = getSpineColor(spine);
    return (
      <button
        key={spine}
        onClick={() => toggleSpine(spine)}
        aria-pressed={!off}
        title={spine}
        style={{
          display: block ? 'flex' : 'inline-flex', alignItems: 'center', gap: '5px',
          width: block ? '100%' : undefined,
          fontSize: '10.5px', padding: '2px 8px', borderRadius: '10px',
          border: `1px ${off ? 'dashed' : 'solid'} ${off ? 'var(--border-subtle)' : `color-mix(in srgb, ${color} 45%, transparent)`}`,
          background: off ? 'transparent' : `color-mix(in srgb, ${color} 10%, transparent)`,
          color: off ? 'var(--text-muted)' : 'var(--text-secondary)',
          cursor: 'pointer', textAlign: 'left',
        }}
      >
        <span style={{
          width: '7px', height: '7px', borderRadius: '50%', flexShrink: 0,
          background: color, opacity: off ? 0.35 : 1,
          boxShadow: off ? 'none' : `0 0 6px ${color}`,
        }} />
        <span style={{
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          flex: block ? 1 : undefined,
        }}>
          {spine}
        </span>
        <span style={{ flexShrink: 0, color: 'var(--text-muted)' }}>{count}</span>
      </button>
    );
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative', background: 'var(--bg-void)' }}>
      <style>{`
        @keyframes nm-twinkle {
          0%, 100% { opacity: 0.75; }
          50% { opacity: 0.3; }
        }
        .nm-halo { animation: nm-twinkle 5.6s ease-in-out infinite; }
        @keyframes nm-pulse {
          0%, 100% { transform: scale(1); opacity: 0.85; }
          50% { transform: scale(1.35); opacity: 0.45; }
        }
        .nm-hub-ring {
          animation: nm-pulse 4.8s ease-in-out infinite;
          transform-origin: center;
          transform-box: fill-box;
        }
        .nm-star-group { cursor: pointer; }
        .nm-star-group:hover .nm-core { stroke: #ffffff; stroke-width: 1.2px; }
        .nm-zoom-btn {
          width: 30px; height: 30px; border-radius: 8px;
          display: flex; align-items: center; justify-content: center;
          background: color-mix(in srgb, var(--bg-panel) 82%, transparent);
          border: 1px solid var(--border-subtle);
          color: var(--text-secondary); cursor: pointer;
          backdrop-filter: blur(6px);
          transition: all 120ms;
        }
        .nm-zoom-btn:hover { color: var(--text-primary); border-color: var(--synapse-pink, #ff007f); }
      `}</style>

      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap',
        gap: '8px', padding: '10px 16px', fontSize: '11px', color: 'var(--text-muted)', zIndex: 2,
      }}>
        <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>🕸️ {t('notes.neuralMapTitle')}</span>
        <span style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
          {legend.chips.map(chip => renderSpineChip(chip))}

          {/* Everything past the cap, one press away. Never a removal: a
              family you cannot reach is a filter you cannot undo. */}
          {legend.overflow.length > 0 && (
            <span style={{ position: 'relative', display: 'inline-flex' }}>
              <button
                ref={moreBtnRef}
                onClick={() => setMoreOpen(o => !o)}
                aria-expanded={moreOpen}
                title={t('notes.spineLegend.moreTip', { count: legend.overflow.length })}
                style={{
                  fontSize: '10.5px', padding: '2px 9px', borderRadius: '10px',
                  border: `1px ${hiddenInMore > 0 ? 'dashed' : 'solid'} var(--border-subtle)`,
                  background: 'transparent', color: 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                +{legend.overflow.length}
                {/* 🚨 Past the cap a hidden family cannot be shown on the
                    strip, so the control says how many it is holding. A filter
                    with nothing on screen about it is the one thing capping
                    the strip must not buy. */}
                {hiddenInMore > 0 && (
                  <span style={{ color: 'var(--text-muted)' }}>
                    {' · '}{t('notes.spineLegend.hidden', { count: hiddenInMore })}
                  </span>
                )}
              </button>
              {moreOpen && (
                <div
                  ref={morePanelRef}
                  style={{
                    position: 'absolute', top: '22px', right: 0, zIndex: 6,
                    background: 'var(--bg-menu, #1c1c22)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '8px', padding: '6px',
                    minWidth: '180px', maxWidth: '260px',
                    display: 'flex', flexDirection: 'column', gap: '3px',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                  }}
                >
                  <div style={{
                    fontSize: '9px', letterSpacing: '0.08em', textTransform: 'uppercase',
                    color: 'var(--text-muted)', padding: '1px 3px',
                  }}>
                    {t('notes.spineLegend.panelTitle')}
                  </div>
                  <div style={{
                    maxHeight: '220px', overflowY: 'auto',
                    display: 'flex', flexDirection: 'column', gap: '3px',
                  }}>
                    {legend.overflow.map(chip => renderSpineChip(chip, true))}
                  </div>
                </div>
              )}
            </span>
          )}

          <button
            onClick={toggleAllSpines}
            style={{
              fontSize: '10.5px', padding: '2px 10px', borderRadius: '10px',
              border: '1px solid var(--border-subtle)',
              background: 'transparent', color: 'var(--text-secondary)',
              cursor: 'pointer', fontWeight: 600,
            }}
          >
            {allHidden ? t('notes.showAllSpines') : t('notes.hideAllSpines')}
          </button>
          <span style={{ fontStyle: 'italic', marginLeft: '6px' }}>{t('notes.neuralMapHint')}</span>
        </span>
      </div>

      {mapLoading && empty ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
          {t('notes.mapLoading')}
        </div>
      ) : empty ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic', padding: '24px', textAlign: 'center' }}>
          {/* All families hidden is a filter state, not an empty memory. */}
          {sky.spines.length > 0 ? t('notes.allSpinesHidden') : t('notes.noVectorIndex')}
        </div>
      ) : (
        <>
          <svg
            ref={svgRef}
            viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
            preserveAspectRatio="xMidYMid meet"
            style={{ flex: 1, width: '100%', minHeight: 0, cursor: 'grab', touchAction: 'none' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={onPointerUp}
            onClick={() => {
              // A click on the empty sky closes the card; the end of a drag is
              // not a click. Star clicks stop their propagation.
              if (suppressClickRef.current) suppressClickRef.current = false;
              else setPreview(null);
            }}
          >
            <defs>
              <radialGradient id="nm-space" cx="50%" cy="46%" r="75%">
                <stop offset="0%" stopColor="#101b33" />
                <stop offset="55%" stopColor="#0a1122" />
                <stop offset="100%" stopColor="#05070f" />
              </radialGradient>
              {/* One glow gradient per spine family — halos without SVG filters,
                  so three hundred stars stay cheap to draw. */}
              {sky.spines.map(({ spine }) => {
                const color = getSpineColor(spine);
                return (
                  <radialGradient key={spine} id={haloId(spine)} cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor={color} stopOpacity={0.55} />
                    <stop offset="45%" stopColor={color} stopOpacity={0.18} />
                    <stop offset="100%" stopColor={color} stopOpacity={0} />
                  </radialGradient>
                );
              })}
            </defs>

            {/* Deep space + deterministic dust */}
            <rect x={-1200} y={-1200} width={2400} height={2400} fill="url(#nm-space)" />
            {DUST.map((d, i) => (
              <circle key={`d${i}`} cx={d.x} cy={d.y} r={d.r} fill="#9fb4dd" opacity={d.o} />
            ))}

            {/* Resonance arcs, tinted by their source star's family */}
            {sky.links.map((link, i) => {
              const a = sky.nodes[link.a];
              const b = sky.nodes[link.b];
              if (!a || !b) return null;
              const mx = ((a.x + b.x) / 2) * 0.86;
              const my = ((a.y + b.y) / 2) * 0.86;
              const w = Math.max(0, Math.min(1, link.weight));
              return (
                <path
                  key={`l${i}`}
                  d={`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`}
                  fill="none"
                  stroke={getSpineColor(a.spine)}
                  strokeOpacity={0.07 + w * 0.3}
                  strokeWidth={0.6 + w * 1.1}
                />
              );
            })}

            {/* Stars: glow halo (twinkles), pulsing ring on hubs, bright core */}
            {sky.nodes.map((node, i) => {
              const color = getSpineColor(node.spine);
              const core = 2.4 + Math.min(5, node.degree * 0.45);
              const isHub = node.degree >= hubCut && node.degree > 0;
              return (
                <g
                  key={node.path}
                  transform={`translate(${node.x}, ${node.y})`}
                  className="nm-star-group"
                  onClick={(e) => { void showStar(node, e); }}
                >
                  <title>{`${node.title} — ${node.spine} · ${node.degree}`}</title>
                  <circle
                    className="nm-halo"
                    r={core * 3.4}
                    fill={`url(#${haloId(node.spine)})`}
                    style={{ animationDelay: `${(i % 24) * 0.23}s` }}
                  />
                  {isHub && (
                    <circle
                      className="nm-hub-ring"
                      r={core * 1.9}
                      fill="none"
                      stroke={color}
                      strokeOpacity={0.5}
                      strokeWidth={0.8}
                    />
                  )}
                  <circle className="nm-core" r={core} fill={color} stroke="rgba(255,255,255,0.35)" strokeWidth={0.5} />
                  <circle r={core * 0.38} fill="#ffffff" opacity={0.9} />
                  {isHub && (
                    <text
                      x={0} y={-(core * 3.4 + 4)}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={600}
                      fill="#dfe7fb"
                      stroke="#05070f"
                      strokeWidth={2.6}
                      paintOrder="stroke"
                      style={{ pointerEvents: 'none', letterSpacing: '0.02em' }}
                    >
                      {node.title.length > 24 ? `${node.title.slice(0, 23)}…` : node.title}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Star preview — the human stays on the map, the card opens the doc */}
          {preview && (
            <div style={{
              position: 'absolute', left: '14px', bottom: '14px', zIndex: 3,
              width: '300px', maxWidth: 'calc(100% - 90px)',
              background: 'color-mix(in srgb, var(--bg-panel) 88%, transparent)',
              border: '1px solid var(--border-subtle)',
              borderTop: `2px solid ${getSpineColor(preview.node.spine)}`,
              borderRadius: '10px',
              padding: '12px 14px',
              backdropFilter: 'blur(8px)',
              boxShadow: '0 8px 28px rgba(0,0,0,0.45)',
              display: 'flex', flexDirection: 'column', gap: '8px',
            }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3, wordBreak: 'break-word' }}>
                  {preview.node.title}
                </span>
                <button
                  onClick={() => setPreview(null)}
                  aria-label={t('vaultManager.cancel')}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px', flexShrink: 0 }}
                >
                  <X size={13} />
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '10px', color: 'var(--text-secondary)' }}>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '4px',
                  padding: '1px 7px', borderRadius: '8px',
                  border: `1px solid color-mix(in srgb, ${getSpineColor(preview.node.spine)} 45%, transparent)`,
                  background: `color-mix(in srgb, ${getSpineColor(preview.node.spine)} 10%, transparent)`,
                }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: getSpineColor(preview.node.spine) }} />
                  {preview.node.spine}
                </span>
                <span>{t('notes.nodeConnections', { count: preview.node.degree })}</span>
              </div>

              {preview.external ? (
                <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontStyle: 'italic', lineHeight: 1.5 }}>
                  {t('notes.previewExternalDoc')}
                </span>
              ) : preview.error ? (
                <span style={{ fontSize: '11px', color: 'var(--accent-danger, #ff1744)', lineHeight: 1.5 }}>
                  {t('notes.previewUnreadable', { error: preview.error })}
                </span>
              ) : preview.excerpt === null ? (
                <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                  {t('notes.previewLoading')}
                </span>
              ) : (
                <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: 1.55, wordBreak: 'break-word' }}>
                  {preview.excerpt || t('notes.previewEmpty')}
                </span>
              )}

              <button
                onClick={() => openNote?.(preview.node.path)}
                style={{
                  alignSelf: 'flex-start',
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  fontSize: '11.5px', fontWeight: 600,
                  padding: '5px 12px', borderRadius: '6px',
                  border: '1px solid var(--synapse-pink, #ff007f)',
                  background: 'color-mix(in srgb, var(--synapse-pink, #ff007f) 12%, transparent)',
                  color: 'var(--text-primary)', cursor: 'pointer',
                }}
              >
                <ExternalLink size={12} />
                {t('notes.openDoc')}
              </button>
            </div>
          )}

          {/* Zoom controls */}
          <div style={{ position: 'absolute', right: '14px', bottom: '14px', display: 'flex', flexDirection: 'column', gap: '6px', zIndex: 3 }}>
            {/* Resync: rebuild from disk now, cache bypassed. Disabled while a
                build is in flight — pressing twice would only queue a second
                freeze of the main process behind the first. */}
            {onResync && (
              <button
                className="nm-zoom-btn tip-top"
                onClick={onResync}
                disabled={mapLoading || resyncing}
                data-testid="notes-map-resync"
                data-tip={t('notes.mapResync')}
                aria-label={t('notes.mapResync')}
              >
                <RefreshCw size={14} className={mapLoading || resyncing ? 'spin-animation' : undefined} />
              </button>
            )}
            <button className="nm-zoom-btn tip-top" onClick={() => zoomBy(1 / 1.35)} data-tip={t('notes.zoomIn')} aria-label={t('notes.zoomIn')}>
              <ZoomIn size={14} />
            </button>
            <button className="nm-zoom-btn tip-top" onClick={() => zoomBy(1.35)} data-tip={t('notes.zoomOut')} aria-label={t('notes.zoomOut')}>
              <ZoomOut size={14} />
            </button>
            <button className="nm-zoom-btn tip-top" onClick={() => setView(BASE_VIEW)} data-tip={t('notes.zoomReset')} aria-label={t('notes.zoomReset')}>
              <Maximize size={14} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
