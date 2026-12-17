// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageViewerWidget — the in-app image viewer (doc 86 lot 2.7).
 *
 * Clicking a recalled thumbnail must keep the user HOME: this widget opens on
 * the plane with the image full-frame and a filmstrip below — the recall's
 * results, or the whole folder's images on demand. Multi-instance by id prefix
 * (`images-<ts>`), the chat-widget convention.
 *
 * Pixels travel as data URLs through dialog:readFile (CSP forbids file://) —
 * the ImageOrnament rules apply verbatim: PATH is the state, pixels are
 * transient; three honest states per image (loading / error / ok), a 15 s
 * race on every IPC read, and an explicit error tile, never a blank hole.
 * Filmstrip tiles lazy-load on visibility so a 5000-photo folder costs only
 * what is actually looked at.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Folder, ImageOff, Images, Loader2, SquareArrowOutUpRight } from 'lucide-react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { withDeadline } from '../../../../shared/lib/withDeadline';
import { useI18n } from '../../i18n/useI18n';
import { THEIA_IMAGE_EXT } from '../../lib/imageExtensions';
import {
  applyWheelZoom, classifyRefusal, usesCanvasReader, viewFromRead,
  type ReadResult, type ViewerView as View, type ZoomState,
} from './imageViewerModel';

const READ_IPC_TIMEOUT_MS = 15_000;
/** Filmstrip hard cap — beyond this the strip says how many it dropped. */
const STRIP_MAX = 500;
// The shared Theia list plus gif (displayable, just never ingested): the
// folder strip must show every file the memory can recall — a .bmp ceramic
// vanishing from its own folder view was the 2026-08-24 field find.
const IMAGE_EXTS = new Set([...THEIA_IMAGE_EXT, 'gif']);

/**
 * Read one image as a data URL — bounded, never hangs the widget.
 *
 * Field 2026-09-02: memory recalled fifteen images whose folder had been
 * emptied since; the viewer said "could not read this image" for every one,
 * which reads as a broken viewer. A file that is no longer on disk is its own
 * answer, and the refusal's reason goes to the console instead of vanishing.
 */
async function readImage(path: string): Promise<ReadResult> {
  try {
    // Field 2026-10-21: a vault watched on D:\ showed "could not read" for every
    // image, because dialog:readFile is fenced to the home folder. Displayable
    // formats go through the canvas reader (any drive, images only); the rest
    // (tif) keeps the fenced reader it always had.
    const viaCanvasReader = usesCanvasReader(path);
    // withDeadline clears its timer on the answer: a raced setTimeout left one 15 s timer per tile.
    const res = await withDeadline('read image', READ_IPC_TIMEOUT_MS, viaCanvasReader
      ? window.mnemo.stickers.imageData(path).then(r => ({ success: r?.success, content: r?.data, error: r?.error }))
      : window.mnemo.dialog.readFile(path));
    if (res?.success && typeof res.content === 'string' && res.content.startsWith('data:')) return { url: res.content, missing: false };
    const reason = res?.success ? 'not a data URL' : (res?.error ?? 'unknown');
    console.warn('[ImageViewer] read refused:', path, reason);
    return classifyRefusal(res?.success ? undefined : reason);
  } catch (err) {
    console.warn('[ImageViewer] read failed:', path, err);
    return { url: null, missing: false };
  }
}

/** One filmstrip tile — loads its pixels only once it scrolls into view. */
function StripTile({ path, active, onClick, cache }: {
  path: string; active: boolean; onClick: () => void;
  cache: Map<string, ReadResult>;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<View>(() => viewFromRead(cache.get(path)));

  useEffect(() => {
    if (view.state !== 'loading' || !ref.current) return;
    let mounted = true;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some(e => e.isIntersecting)) return;
      io.disconnect();
      void readImage(path).then(r => {
        cache.set(path, r);
        if (mounted) setView(viewFromRead(r));
      });
    }, { rootMargin: '200px' });
    io.observe(ref.current);
    return () => { mounted = false; io.disconnect(); };
  }, [path, view.state, cache]);

  const name = path.split(/[\\/]/).pop() ?? path;
  return (
    <button
      ref={ref}
      onClick={onClick}
      title={name}
      style={{
        flexShrink: 0, width: 72, height: 56, padding: 0, borderRadius: 7, overflow: 'hidden',
        cursor: 'pointer', background: 'var(--bg-void, rgba(0,0,0,0.3))',
        border: `2px solid ${active ? 'var(--border-focus, #7c4dff)' : 'transparent'}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      {view.state === 'ok' ? (
        <img src={view.url} alt={name} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      ) : view.state === 'error' || view.state === 'missing' ? (
        // A missing file is not a broken one: same glyph, dimmed, and named for tests.
        <ImageOff size={14} data-testid={view.state === 'missing' ? 'tile-missing' : 'tile-error'} style={{ color: 'var(--text-muted)', opacity: view.state === 'missing' ? 0.45 : 1 }} />
      ) : (
        <Loader2 size={14} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />
      )}
    </button>
  );
}

type ImageViewerProps = Omit<WidgetShellProps, 'title' | 'icon' | 'children'> & {
  paths: string[];
  startIndex?: number;
};


export default function ImageViewerWidget({ paths, startIndex = 0, ...shellProps }: ImageViewerProps) {
  const { t } = useI18n();
  // 'results' = the paths this instance was opened with (e.g. the recall's
  // winners); 'folder' = every image sitting next to the current one on disk.
  const [strip, setStrip] = useState<string[]>(paths);
  /**
   * How many images the folder actually holds, when the strip had to drop some.
   *
   * 🚨 The cap said of itself "Never a silent cap: the strip label says what
   * was dropped", and nothing in the render said anything: the only trace was
   * a `console.warn` nobody reads, and the caption showed `1/500` for a folder
   * of three thousand — a truncation announcing itself as a complete answer
   * ([[truncation-must-announce-itself]]). `null` when nothing was dropped.
   */
  const [stripDropped, setStripDropped] = useState<number | null>(null);
  const [mode, setMode] = useState<'results' | 'folder'>('results');
  const [idx, setIdx] = useState(Math.min(Math.max(0, startIndex), Math.max(0, paths.length - 1)));
  const [main, setMain] = useState<View>({ state: 'loading' });
  // One pixel cache per widget instance, shared by the strip tiles.
  const cacheRef = useRef(new Map<string, ReadResult>());
  // [ZOOM] Wheel zoom on the main stage (field ask 2026-08-24). Native
  // listener with passive:false — the widget lives on a pan/zoom CANVAS that
  // also listens to wheel, so the stage must consume the event or the whole
  // plane zooms under the pointer.
  const stageRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<ZoomState>({ s: 1, ox: 0, oy: 0 });
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const current = strip[idx];

  useEffect(() => { setZoom({ s: 1, ox: 0, oy: 0 }); }, [current]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      setZoom(prev => applyWheelZoom(prev, e.deltaY, e.clientX - rect.left, e.clientY - rect.top));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // [STRIP] The wheel SCROLLS the filmstrip (field ask 2026-08-24) — vertical
  // delta becomes horizontal travel, so a plain mouse can ride a long strip.
  // Same discipline as the stage zoom: native listener, passive:false, event
  // consumed — or the canvas underneath zooms the whole plane instead.
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      el.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [strip.length]);

  useEffect(() => {
    if (!current) { setMain({ state: 'error' }); return; }
    let mounted = true;
    const hit = cacheRef.current.get(current);
    if (hit !== undefined) {
      setMain(viewFromRead(hit));
      return;
    }
    setMain({ state: 'loading' });
    void readImage(current).then(r => {
      cacheRef.current.set(current, r);
      if (mounted) setMain(viewFromRead(r));
    });
    return () => { mounted = false; };
  }, [current]);

  const step = useCallback((d: number) => {
    setIdx(prev => {
      const n = strip.length;
      return n === 0 ? 0 : (prev + d + n) % n;
    });
  }, [strip.length]);

  /** Swap the strip to the current image's folder siblings (single readDir). */
  const showFolder = useCallback(async () => {
    if (!current) return;
    const dir = current.replace(/[\\/][^\\/]*$/, '');
    try {
      const res = await withDeadline('read folder', READ_IPC_TIMEOUT_MS, window.mnemo.dialog.readDir(dir));
      if (!res?.success || !res.files) throw new Error(res?.error ?? 'readDir failed');
      const all = res.files
        .filter(f => !f.isDirectory && IMAGE_EXTS.has((f.name.split('.').pop() ?? '').toLowerCase()))
        .map(f => f.path)
        .sort();
      if (all.length > STRIP_MAX) {
        console.warn(`[ImageViewer] folder holds ${all.length} images — strip capped at ${STRIP_MAX}`);
      }
      // The caption carries it too — see `stripDropped`.
      setStripDropped(all.length > STRIP_MAX ? all.length : null);
      const capped = all.slice(0, STRIP_MAX);
      const at = Math.max(0, capped.indexOf(current));
      setStrip(capped);
      setIdx(at);
      setMode('folder');
    } catch (err) {
      console.warn('[ImageViewer] folder strip failed (keeping results):', err);
    }
  }, [current]);

  const showResults = useCallback(() => {
    const at = current ? Math.max(0, paths.indexOf(current)) : 0;
    // Back to the recall's own list: nothing was capped, so nothing is missing.
    setStripDropped(null);
    setStrip(paths);
    setIdx(at);
    setMode('results');
  }, [paths, current]);

  const name = current ? (current.split(/[\\/]/).pop() ?? current) : '';

  return (
    <WidgetShell
      {...shellProps}
      icon="🖼"
      title={t('theia.viewer.title').toUpperCase()}
      initW={720} initH={560} minW={420} minH={340}
    >
      <div
        style={{ display: 'flex', flexDirection: 'column', height: '100%', outline: 'none' }}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
          if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
        }}
      >
        {/* Main stage — wheel zooms (cursor-centric), drag pans when zoomed,
            double-click resets. The transform rides an inner layer so the nav
            buttons and the loading/error states stay unscaled. */}
        <div
          ref={stageRef}
          onDoubleClick={() => setZoom({ s: 1, ox: 0, oy: 0 })}
          onPointerDown={(e) => {
            if (zoom.s <= 1) return;
            (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
            dragRef.current = { x: e.clientX, y: e.clientY, ox: zoom.ox, oy: zoom.oy };
          }}
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (!d) return;
            setZoom(prev => ({ ...prev, ox: d.ox + (e.clientX - d.x), oy: d.oy + (e.clientY - d.y) }));
          }}
          onPointerUp={() => { dragRef.current = null; }}
          onPointerCancel={() => { dragRef.current = null; }}
          style={{
            flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden',
            background: 'var(--bg-void, rgba(0,0,0,0.35))',
            cursor: zoom.s > 1 ? (dragRef.current ? 'grabbing' : 'grab') : 'default',
            touchAction: 'none',
          }}
        >
          {main.state === 'ok' ? (
            <div style={{
              position: 'absolute', inset: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transform: `translate(${zoom.ox}px, ${zoom.oy}px) scale(${zoom.s})`,
              transformOrigin: '0 0',
              willChange: 'transform',
            }}>
              <img src={main.url} alt={name} draggable={false} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', display: 'block' }} />
            </div>
          ) : main.state === 'error' || main.state === 'missing' ? (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 12 }} data-testid={main.state === 'missing' ? 'viewer-missing' : 'viewer-error'}>
              <ImageOff size={22} /> {t(main.state === 'missing' ? 'theia.viewer.missing' : 'theia.viewer.loadError')}
            </div>
          ) : (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Loader2 size={22} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />
            </div>
          )}

          {zoom.s > 1 && (
            <span style={{
              position: 'absolute', top: 8, left: 8, padding: '2px 8px', borderRadius: 7,
              fontSize: 10.5,
              // Token pair, not a fixed scrim: a hardcoded dark background
              // under var(--text-primary) went unreadable in the light theme.
              background: 'color-mix(in srgb, var(--bg-surface) 85%, transparent)',
              border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
            }}>{Math.round(zoom.s * 100)}%</span>
          )}

          {strip.length > 1 && (
            <>
              <button onClick={() => step(-1)} aria-label={t('theia.viewer.previous')} style={navBtn('left')}><ChevronLeft size={18} /></button>
              <button onClick={() => step(1)} aria-label={t('theia.viewer.next')} style={navBtn('right')}><ChevronRight size={18} /></button>
            </>
          )}
        </div>

        {/* Caption row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', fontSize: 11.5, color: 'var(--text-secondary)' }}>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
          <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>{strip.length > 0 ? `${idx + 1}/${strip.length}` : '—'}</span>
          {/* What the strip could not hold. Without it `1/500` reads as a whole
              folder of five hundred, whatever it actually holds. */}
          {stripDropped !== null && (
            <span
              data-testid="strip-capped"
              title={t('theia.viewer.stripCappedHint')}
              style={{ color: 'var(--text-muted)', flexShrink: 0 }}
            >
              {t('theia.viewer.stripCapped')
                .replace('{shown}', String(STRIP_MAX))
                .replace('{total}', String(stripDropped))}
            </span>
          )}
          {mode === 'results' ? (
            <button onClick={() => void showFolder()} title={t('theia.viewer.folder')} style={captionBtn}>
              <Folder size={12} /> {t('theia.viewer.folder')}
            </button>
          ) : (
            <button onClick={showResults} title={t('theia.viewer.results')} style={captionBtn}>
              <Images size={12} /> {t('theia.viewer.results')}
            </button>
          )}
          <button
            onClick={() => { if (current) window.mnemo?.dialog?.openInOS?.(current); }}
            title={t('theia.viewer.openInOS')}
            style={captionBtn}
          >
            <SquareArrowOutUpRight size={12} />
          </button>
        </div>

        {/* Filmstrip */}
        {strip.length > 1 && (
          <div ref={stripRef} style={{ display: 'flex', gap: 6, padding: '0 12px 10px', overflowX: 'auto', flexShrink: 0 }}>
            {strip.map((p, i) => (
              <StripTile key={p} path={p} active={i === idx} onClick={() => setIdx(i)} cache={cacheRef.current} />
            ))}
          </div>
        )}
      </div>
    </WidgetShell>
  );
}

const navBtn = (side: 'left' | 'right'): React.CSSProperties => ({
  position: 'absolute', [side]: 8, top: '50%', transform: 'translateY(-50%)',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  width: 32, height: 32, borderRadius: 16, cursor: 'pointer',
  background: 'color-mix(in srgb, var(--bg-surface) 85%, transparent)',
  border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)',
});

const captionBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '4px 9px', borderRadius: 7,
  cursor: 'pointer', fontSize: 11, flexShrink: 0,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)',
};
