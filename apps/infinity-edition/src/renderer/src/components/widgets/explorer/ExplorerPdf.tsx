// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerPdf — a PDF of a place, read INSIDE Mnemosyne (doc 174 §17).
 *
 * Main draws each page (pdf-parse, the capture review's engine); this panel
 * asks for a page only when it comes near the screen, at the panel's width
 * times the zoom, so a 300-page book costs the pages read and no more.
 *
 * Before a page is drawn it holds the shape of the first page drawn (A4 until
 * then), so the scroll bar does not jump as pages arrive. A page that cannot
 * be drawn says so in its own frame; the others still read.
 *
 * Annotations (doc 248): a pen, a highlighter, typed notes and an eraser, drawn over each page in
 * fractions of the page (pdfAnnotations.ts), so the zoom moves nothing. The PDF on disk is never
 * touched here.
 *
 * @module components/widgets/explorer/ExplorerPdf
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Copy, Eraser, ExternalLink, FileText, FolderOpen, GripVertical, Highlighter, Loader2, PenLine, Save, Type, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { sayError } from './explorerView';
import { glass, glassButton, iconButton, iconButtonOn } from './explorerStyles';
import ExplorerAppButtons from './ExplorerAppButtons';
import PdfAnnotationLayer from './PdfAnnotationLayer';
import type { PdfLeaveGuard } from './pdfLeaveGuard';
import { forgetDraft, keepDraft, readDraft, sameAnnotations } from './pdfDrafts';
import {
  eraseAt, HIGHLIGHT_COLORS, inkCss, PEN_COLORS, withNoteText,
  type InkColor, type PdfAnnotation, type PdfTool,
} from './pdfAnnotations';

interface Props {
  path: string;
  name: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  onClose: () => void;
  onOpenWith: () => void;
  /**
   * Filled by the reader, read by its host before the reader goes away another way than its own
   * ✕ (the window's ✕, another file opened in its place): `proceed` runs now, after the question
   * about unsaved annotations, or never (doc 248 §3 rule 6).
   */
  leaveGuard?: PdfLeaveGuard;
}

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const A4 = 1.414;
/** Drawn widths are rounded so a few pixels of resize do not redraw every page. */
const WIDTH_STEP = 200;
const PDF_TIMEOUT_MS = 35_000;
/** Main gives pdf.js 60 s to rewrite the file. */
const SAVE_TIMEOUT_MS = 70_000;

type Info = { state: 'loading' } | { state: 'error'; error: string } | { state: 'ready'; pages: number };

function PdfPage({ path, page, width, ratio, root, t, onRatio, layer }: {
  path: string; page: number; width: number; ratio: number; root: HTMLElement | null;
  t: Props['t']; onRatio: (r: number) => void;
  /** What is drawn over the page once its picture is there, given the page's own shape. */
  layer?: (ratio: number) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(false);
  const [img, setImg] = useState<{ key: string; src: string } | null>(null);
  const [own, setOwn] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = `${page}@${width}`;

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) setNear(true); }, { root, rootMargin: '900px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    if (!near || img?.key === key) return;
    let current = true;
    setError(null);
    withIpcTimeout(window.mnemo.explorer.pdfPage({ path, page, width }), 'explorer.pdfPage', PDF_TIMEOUT_MS)
      .then(res => {
        if (!current) return;
        if (!res?.success || !res.data) { setError(sayError(t, res?.error)); return; }
        setImg({ key, src: res.data.dataUrl });
        if (res.data.width && res.data.height) {
          setOwn(res.data.height / res.data.width);
          onRatio(res.data.height / res.data.width);
        }
      })
      .catch((err: unknown) => {
        console.error('[Explorer] pdf page failed:', err);
        if (current) setError(sayError(t, err instanceof Error ? err.message : String(err)));
      });
    return () => { current = false; };
  }, [near, key, path, page, width, t, onRatio, img?.key]);

  return (
    <div
      ref={ref}
      data-page={page}
      style={{
        position: 'relative', width: '100%', aspectRatio: img ? undefined : `1 / ${ratio}`, background: 'var(--bg-void)', borderRadius: 4,
        display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
        boxShadow: '0 2px 10px color-mix(in srgb, var(--bg-void) 60%, transparent)',
      }}
    >
      {img ? (
        <>
          <img src={img.src} alt={t('explorer.pdf.page', { page })} draggable={false} style={{ width: '100%', display: 'block' }} />
          {layer?.(own ?? ratio)}
        </>
      ) : error ? (
        <span role="alert" style={{ padding: 16, fontSize: 11.5, color: 'var(--accent-danger-text)', textAlign: 'center' }}>{error}</span>
      ) : (
        <Loader2 size={16} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />
      )}
    </div>
  );
}

type PdfSave = { kind: 'busy' } | { kind: 'done'; path: string } | { kind: 'error'; message: string } | null;
type PdfShared = { kind: 'copied' | 'copiedPath' } | { kind: 'error'; message: string } | null;

/** The title row: the file, its page count, the zoom and the ways out. */
function PdfHeader({ path, name, info, zoom, zi, setZoom, t, onAppError, onOpenWith, onClose }: {
  path: string; name: string; info: Info; zoom: number; zi: number; setZoom: (z: number) => void;
  t: Props['t']; onAppError: (line: string) => void; onOpenWith: () => void; onClose: () => void;
}) {
  return (
    <header style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderBottom: '1px solid var(--border-subtle)' }}>
      <FileText size={15} style={{ color: 'var(--text-secondary)', flex: '0 0 auto' }} />
      <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
        <span title={path} style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
        {info.state === 'ready' && <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{t('explorer.pdf.pages', { count: info.pages })}</span>}
      </div>
      <button type="button" style={iconButton} disabled={zi <= 0} title={t('explorer.pdf.zoomOut')} aria-label={t('explorer.pdf.zoomOut')} onClick={() => setZoom(ZOOMS[Math.max(0, zi - 1)] ?? 1)}>
        <ZoomOut size={14} />
      </button>
      <span style={{ fontSize: 11, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', minWidth: 34, textAlign: 'center' }}>{Math.round(zoom * 100)} %</span>
      <button type="button" style={iconButton} disabled={zi >= ZOOMS.length - 1} title={t('explorer.pdf.zoomIn')} aria-label={t('explorer.pdf.zoomIn')} onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, zi + 1)] ?? 1)}>
        <ZoomIn size={14} />
      </button>
      <ExplorerAppButtons path={path} t={t} onError={onAppError} />
      <button type="button" style={iconButton} title={t('explorer.openWith')} aria-label={t('explorer.openWith')} onClick={onOpenWith}>
        <ExternalLink size={14} />
      </button>
      <button type="button" style={iconButton} title={t('explorer.note.close')} aria-label={t('explorer.note.close')} onClick={onClose}>
        <X size={14} />
      </button>
    </header>
  );
}

/** The swatches of the pen or the highlighter, whichever is in hand. */
function PdfColours({ tool, colors, color, setMarkColor, setPenColor, t }: {
  tool: PdfTool; colors: readonly InkColor[]; color: InkColor;
  setMarkColor: (c: InkColor) => void; setPenColor: (c: InkColor) => void; t: Props['t'];
}) {
  return (
    <span role="group" aria-label={t('explorer.pdf.annotate.colour')} style={{ display: 'inline-flex', gap: 4, marginLeft: 6 }}>
      {colors.map((c) => (
        <button key={c} type="button" aria-pressed={color === c} title={t(`explorer.pdf.annotate.colours.${c}`)} aria-label={t(`explorer.pdf.annotate.colours.${c}`)}
          onClick={() => (tool === 'highlight' ? setMarkColor(c) : setPenColor(c))}
          style={{ width: 18, height: 18, borderRadius: '50%', cursor: 'pointer', background: inkCss(c), padding: 0,
            border: color === c ? '2px solid var(--accent)' : '1px solid var(--border-subtle)',
            boxShadow: color === c ? '0 0 0 2px var(--accent-soft)' : 'none' }} />
      ))}
    </span>
  );
}

/** The annotation tools, « Undo », « Save », and the ways the file leaves (doc 248). */
function PdfToolbar({ t, tool, pickTool, colors, color, setMarkColor, setPenColor, canUndo, undo, dirty, save, saveCopy, shareTarget, dragOut, copyFile, reveal }: {
  t: Props['t']; tool: PdfTool | null; pickTool: (next: PdfTool) => void;
  colors: readonly InkColor[]; color: InkColor; setMarkColor: (c: InkColor) => void; setPenColor: (c: InkColor) => void;
  canUndo: boolean; undo: () => void; dirty: boolean; save: PdfSave; saveCopy: () => Promise<boolean>;
  shareTarget: string; dragOut: () => void; copyFile: () => void; reveal: () => void;
}) {
  const toolButton = (id: PdfTool, icon: ReactNode) => (
    <button key={id} type="button" style={tool === id ? iconButtonOn : iconButton} aria-pressed={tool === id}
      title={t(`explorer.pdf.annotate.${id}`)} aria-label={t(`explorer.pdf.annotate.${id}`)} onClick={() => pickTool(id)}>
      {icon}
    </button>
  );
  return (
    <div role="toolbar" aria-label={t('explorer.pdf.annotate.tools')} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderBottom: '1px solid var(--border-subtle)', flexWrap: 'wrap' }}>
      {toolButton('pen', <PenLine size={14} />)}
      {toolButton('highlight', <Highlighter size={14} />)}
      {toolButton('text', <Type size={14} />)}
      {toolButton('eraser', <Eraser size={14} />)}
      {tool && tool !== 'eraser' && <PdfColours tool={tool} colors={colors} color={color} setMarkColor={setMarkColor} setPenColor={setPenColor} t={t} />}
      <span style={{ flex: 1 }} />
      <button type="button" style={iconButton} disabled={!canUndo} title={t('explorer.pdf.annotate.undo')} aria-label={t('explorer.pdf.annotate.undo')} onClick={undo}>
        <Undo2 size={14} />
      </button>
      <button type="button" style={iconButton} disabled={!dirty || save?.kind === 'busy'} title={t('explorer.pdf.annotate.save')} aria-label={t('explorer.pdf.annotate.save')} onClick={() => void saveCopy()}>
        {save?.kind === 'busy' ? <Loader2 size={14} className="mnemo-spin" /> : <Save size={14} />}
      </button>
      <span aria-hidden="true" style={{ width: 1, height: 18, margin: '0 4px', background: 'var(--border-subtle)' }} />
      <span
        role="img" draggable
        data-testid="pdf-drag-out"
        title={dirty ? t('explorer.pdf.annotate.unsaved') : `${t('explorer.pdf.share.drag')} · ${shareTarget.split(/[\\/]/).pop() ?? shareTarget}`}
        aria-label={t('explorer.pdf.share.drag')}
        aria-disabled={dirty}
        onDragStart={(e) => { e.preventDefault(); dragOut(); }}
        style={{ ...iconButton, cursor: dirty ? 'not-allowed' : 'grab', opacity: dirty ? 0.45 : 1 }}
      >
        <GripVertical size={14} />
      </span>
      <button type="button" style={iconButton} disabled={dirty} title={dirty ? t('explorer.pdf.annotate.unsaved') : t('explorer.pdf.share.copy')} aria-label={t('explorer.pdf.share.copy')} onClick={copyFile}>
        <Copy size={14} />
      </button>
      <button type="button" style={iconButton} title={t('explorer.pdf.share.reveal')} aria-label={t('explorer.pdf.share.reveal')} onClick={reveal}>
        <FolderOpen size={14} />
      </button>
    </div>
  );
}

/** What the last save and the last share answered. */
function PdfNotices({ save, dirty, shared, t }: { save: PdfSave; dirty: boolean; shared: PdfShared; t: Props['t'] }) {
  return (
    <>
      {save?.kind === 'done' && !dirty && (
        <div role="status" style={{ padding: '4px 10px', fontSize: 11.5, color: 'var(--text-secondary)' }} title={save.path}>
          {t('explorer.pdf.annotate.saved', { name: save.path.split(/[\\/]/).pop() ?? save.path })}
        </div>
      )}
      {shared && shared.kind !== 'error' && <div role="status" style={{ padding: '4px 10px', fontSize: 11.5, color: 'var(--text-secondary)' }}>{t(`explorer.pdf.share.${shared.kind}`)}</div>}
      {shared?.kind === 'error' && <div role="alert" style={{ padding: '4px 10px', fontSize: 11.5, color: 'var(--accent-danger-text)' }}>{t('explorer.pdf.share.failed', { reason: sayError(t, shared.message) })}</div>}
      {save?.kind === 'error' && <div role="alert" style={{ padding: '4px 10px', fontSize: 11.5, color: 'var(--accent-danger-text)' }}>{t('explorer.pdf.annotate.saveFailed', { reason: sayError(t, save.message) })}</div>}
    </>
  );
}

/** Leaving with annotations not saved asks once (doc 248 §3 rule 6). */
function PdfLeaveQuestion({ t, busy, saveCopy, setAskClose, leaveNow }: {
  t: Props['t']; busy: boolean; saveCopy: () => Promise<boolean>; setAskClose: (open: boolean) => void; leaveNow: () => void;
}) {
  return (
    <div role="alertdialog" aria-label={t('explorer.pdf.annotate.unsaved')} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '6px 10px', fontSize: 12, borderBottom: '1px solid var(--border-subtle)' }}>
      <span style={{ flex: 1 }}>{t('explorer.pdf.annotate.unsaved')}</span>
      <button type="button" style={glassButton} disabled={busy} onClick={() => { void saveCopy().then((ok) => { if (ok) { setAskClose(false); leaveNow(); } }); }}>{t('explorer.pdf.annotate.unsavedSave')}</button>
      <button type="button" style={glassButton} disabled={busy} onClick={() => { setAskClose(false); leaveNow(); }}>{t('explorer.pdf.annotate.unsavedDiscard')}</button>
      <button type="button" style={glassButton} onClick={() => setAskClose(false)}>{t('explorer.pdf.annotate.unsavedCancel')}</button>
    </div>
  );
}

/** The scroller's content: a wait, a refusal with the OS program, or every page. */
function PdfPages({ info, t, onOpenWith, pageCss, path, drawWidth, ratio, scroller, onRatio, layer }: {
  info: Info; t: Props['t']; onOpenWith: () => void; pageCss: number; path: string; drawWidth: number; ratio: number;
  scroller: HTMLDivElement | null; onRatio: (r: number) => void; layer: (page: number) => (ratio: number) => ReactNode;
}) {
  return (
    <>
      {info.state === 'loading' && <div style={{ padding: 16, color: 'var(--text-muted)' }}><Loader2 size={16} className="mnemo-spin" /></div>}
      {info.state === 'error' && (
        <div role="alert" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5, color: 'var(--accent-danger-text)' }}>
          {sayError(t, info.error)}
          <button type="button" style={{ ...glassButton, alignSelf: 'flex-start' }} onClick={onOpenWith}>
            <ExternalLink size={13} />{t('explorer.openWith')}
          </button>
        </div>
      )}
      {info.state === 'ready' && (
        <div style={{ width: pageCss, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {Array.from({ length: info.pages }, (_, i) => (
            <PdfPage key={i + 1} path={path} page={i + 1} width={drawWidth} ratio={ratio} root={scroller} t={t} onRatio={onRatio} layer={layer(i + 1)} />
          ))}
        </div>
      )}
    </>
  );
}

export default function ExplorerPdf({ path, name, t, onClose, onOpenWith, leaveGuard }: Props) {
  const [info, setInfo] = useState<Info>({ state: 'loading' });
  const [zoom, setZoom] = useState<number>(1);
  const [boxWidth, setBoxWidth] = useState(0);
  const [ratio, setRatio] = useState(A4);
  const [appError, setAppError] = useState<string | null>(null);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const ratioSet = useRef(false);

  useEffect(function loadInfo() {
    let current = true;
    setInfo({ state: 'loading' });
    withIpcTimeout(window.mnemo.explorer.pdfInfo({ path }), 'explorer.pdfInfo', PDF_TIMEOUT_MS)
      .then(res => {
        if (!current) return;
        if (res?.success && res.data) setInfo({ state: 'ready', pages: res.data.pages });
        else setInfo({ state: 'error', error: res?.error ?? 'LIST_FAILED' });
      })
      .catch((err: unknown) => {
        console.error('[Explorer] pdf info failed:', err);
        if (current) setInfo({ state: 'error', error: err instanceof Error ? err.message : String(err) });
      });
    return () => { current = false; };
  }, [path]);

  useEffect(function watchWidth() {
    if (!scroller || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => setBoxWidth(Math.round(entries[0]?.contentRect.width ?? 0)));
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [scroller]);

  // The first page drawn gives the shape every page waits in.
  const onRatio = useRef(function firstRatio(r: number) {
    if (ratioSet.current || !Number.isFinite(r) || r <= 0) return;
    ratioSet.current = true;
    setRatio(r);
  }).current;

  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const pageCss = Math.max(160, (boxWidth || 600) - 28) * zoom;
  const drawWidth = Math.ceil((pageCss * dpr) / WIDTH_STEP) * WIDTH_STEP;
  const zi = ZOOMS.indexOf(zoom as (typeof ZOOMS)[number]);

  // ── Annotations (doc 248) ────────────────────────────────────────────
  // The strokes of a file outlive the reader going away without a close (pdfDrafts.ts).
  const [annotations, setAnnotations] = useState<readonly PdfAnnotation[]>(() => readDraft(path).annotations);
  const [past, setPast] = useState<ReadonlyArray<readonly PdfAnnotation[]>>([]);
  const [tool, setTool] = useState<PdfTool | null>(null);
  const [penColor, setPenColor] = useState<InkColor>(PEN_COLORS[0] ?? 'red');
  const [markColor, setMarkColor] = useState<InkColor>(HIGHLIGHT_COLORS[0] ?? 'yellow');
  const [editingId, setEditingId] = useState<string | null>(null);
  /** Each page's own height / width, as drawn: the eraser measures in it. */
  const ratiosRef = useRef(new Map<number, number>());
  /**
   * The list as last changed, ahead of React's render: one eraser gesture calls several times
   * inside one event, and each call must start from the previous one's result.
   */
  const annRef = useRef(annotations);
  annRef.current = annotations;

  /** The annotations as last written into a copy: anything else is not saved yet. */
  const [savedAs, setSavedAs] = useState<readonly PdfAnnotation[]>(() => readDraft(path).savedAs);
  const [save, setSave] = useState<{ kind: 'busy' } | { kind: 'done'; path: string } | { kind: 'error'; message: string } | null>(null);
  const saving = useRef(false);
  const [askClose, setAskClose] = useState(false);
  /** The last annotated copy written: what is shared once it exists (doc 248 §3 rule 7). */
  const [copyPath, setCopyPath] = useState<string | null>(() => readDraft(path).copyPath);
  const [shared, setShared] = useState<{ kind: 'copied' | 'copiedPath' } | { kind: 'error'; message: string } | null>(null);
  const shareTarget = copyPath ?? path;
  const dirty = annotations.length > 0 && !sameAnnotations(annotations, savedAs);

  // Another file in the same window: its own draft, or a clean page.
  const shownPath = useRef(path);
  useEffect(function switchFile() {
    if (shownPath.current === path) return;
    shownPath.current = path;
    const d = readDraft(path);
    annRef.current = d.annotations;
    setAnnotations(d.annotations); setSavedAs(d.savedAs); setCopyPath(d.copyPath);
    setPast([]); setEditingId(null); setTool(null); setSave(null); setAskClose(false); setShared(null);
  }, [path]);
  useEffect(() => { keepDraft(path, { annotations, savedAs, copyPath }); }, [path, annotations, savedAs, copyPath]);

  /** Writes « <name> annotated.pdf » next to the PDF (doc 248 §3 rule 1); the PDF read is never touched. */
  const saveCopy = async (): Promise<boolean> => {
    const list = annRef.current;
    // One copy per click: a second click while it writes asks for nothing.
    if (!list.length || saving.current) return false;
    saving.current = true;
    setSave({ kind: 'busy' });
    try {
      const res = await withIpcTimeout(
        window.mnemo.explorer.pdfSaveAnnotated({ path, annotations: [...list], suffix: t('explorer.pdf.annotate.suffix') }),
        'explorer.pdfSaveAnnotated', SAVE_TIMEOUT_MS,
      );
      if (!res?.success || !res.data) throw new Error(res?.error || 'SAVE_FAILED');
      setSavedAs(list);
      setSave({ kind: 'done', path: res.data.path });
      setCopyPath(res.data.path);
      return true;
    } catch (err) {
      console.error('[Explorer] annotated copy not saved:', err);
      setSave({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
      return false;
    } finally {
      saving.current = false;
    }
  };
  /** Share answers: a refusal is said by name, never silent. */
  const shareFailed = (err: unknown) => {
    console.error('[Explorer] PDF not shared:', err);
    setShared({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
  };
  const dragOut = () => {
    // Strokes not saved would not be in the file that leaves: the handle waits for « Save ».
    if (dirty) return;
    setShared(null);
    withIpcTimeout(window.mnemo.explorer.dragOut({ path: shareTarget }), 'explorer.dragOut')
      .then((res) => { if (!res?.success) throw new Error(res?.error || 'DRAG_FAILED'); })
      .catch(shareFailed);
  };
  const copyFile = () => {
    if (dirty) return;
    setShared(null);
    withIpcTimeout(window.mnemo.explorer.copyFile({ path: shareTarget }), 'explorer.copyFile')
      .then((res) => {
        if (!res?.success || !res.data) throw new Error(res?.error || 'COPY_FAILED');
        setShared({ kind: res.data.copied === 'file' ? 'copied' : 'copiedPath' });
      })
      .catch(shareFailed);
  };
  const reveal = () => {
    setShared(null);
    withIpcTimeout(window.mnemo.explorer.reveal({ path: shareTarget }), 'explorer.reveal')
      .then((res) => { if (!res?.success) throw new Error(res?.error || 'REVEAL_FAILED'); })
      .catch(shareFailed);
  };

  /** Where the question leads once answered: the reader's own close, or the host's way out. */
  const leaveTo = useRef<() => void>(onClose);
  /** Leaving through a door that asks: nothing is kept to find again (pdfDrafts.ts). */
  const goAway = (proceed: () => void) => { forgetDraft(path); proceed(); };
  /** Closing with annotations not saved asks once (doc 248 §3 rule 6). */
  const leave = (proceed: () => void) => {
    if (!dirty) { goAway(proceed); return; }
    leaveTo.current = proceed;
    setAskClose(true);
  };
  const close = () => leave(onClose);
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(function fillLeaveGuard() {
    if (!leaveGuard) return;
    leaveGuard.current = (proceed) => leaveRef.current(proceed);
    return () => { leaveGuard.current = null; };
  }, [leaveGuard]);

  /**
   * Every change keeps the state before it, for « Undo »; the calls of one gesture (an eraser
   * sweep) make one step.
   */
  const lastGesture = useRef<string | null>(null);
  const change = useCallback(function changeImpl(next: readonly PdfAnnotation[], gesture?: string) {
    const before = annRef.current;
    if (next === before) return;
    if (!gesture || gesture !== lastGesture.current) setPast((p) => [...p.slice(-99), before]);
    lastGesture.current = gesture ?? null;
    annRef.current = next;
    setAnnotations(next);
  }, []);
  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev) return;
    setPast(past.slice(0, -1));
    annRef.current = prev;
    setAnnotations(prev);
    setEditingId(null);
    lastGesture.current = null;
  };
  /** A note placed and not yet typed: left empty, it goes with its history step. */
  const freshNote = useRef<string | null>(null);
  const onAdd = useCallback(function onAddImpl(a: PdfAnnotation) {
    change([...annRef.current, a]);
    if (a.kind === 'text') { setEditingId(a.id); freshNote.current = a.id; }
  }, [change]);
  const onErase = useCallback(function onEraseImpl(page: number, x: number, y: number, gesture?: string) {
    const r = ratiosRef.current.get(page) ?? A4;
    change(eraseAt(annRef.current, page, x, y, r), gesture);
  }, [change]);
  // A note's typing is one change: the text is kept live, the history entry is the note's creation.
  const onNoteText = useCallback(function onNoteTextImpl(id: string, text: string) {
    const next = annRef.current.map((a) => (a.id === id && a.kind === 'text' ? { ...a, text } : a));
    annRef.current = next;
    setAnnotations(next);
  }, []);
  const onNoteDone = useCallback(function onNoteDoneImpl(id: string) {
    setEditingId((cur) => (cur === id ? null : cur));
    const list = annRef.current;
    const next = withNoteText(list, id, (list.find((a) => a.id === id) as { text?: string } | undefined)?.text ?? '');
    const fresh = freshNote.current === id;
    freshNote.current = null;
    // Placed then left empty: as if never placed, its « Undo » step included.
    if (fresh && next.length < list.length) setPast((p) => p.slice(0, -1));
    if (next !== list) { annRef.current = next; setAnnotations(next); }
  }, []);
  const color = tool === 'highlight' ? markColor : penColor;
  const pickTool = (next: PdfTool) => setTool((cur) => (cur === next ? null : next));
  const colors = tool === 'highlight' ? HIGHLIGHT_COLORS : PEN_COLORS;
  const layer = (page: number) => function annotationLayer(r: number) {
    ratiosRef.current.set(page, r);
    return (
      <PdfAnnotationLayer
        page={page} ratio={r} widthPx={pageCss} annotations={annotations.filter((a) => a.page === page)}
        tool={tool} color={color} editingId={editingId}
        placeholder={t('explorer.pdf.annotate.notePlaceholder')} noteLabel={t('explorer.pdf.annotate.text')}
        onAdd={onAdd} onErase={onErase} onNoteText={onNoteText} onNoteDone={onNoteDone} onNoteOpen={setEditingId}
      />
    );
  };

  return (
    <section aria-label={name} style={{ ...glass, borderRadius: 14, display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%', overflow: 'hidden', background: 'var(--bg-menu)' }}>
      <PdfHeader path={path} name={name} info={info} zoom={zoom} zi={zi} setZoom={setZoom} t={t} onAppError={setAppError} onOpenWith={onOpenWith} onClose={close} />
      {info.state === 'ready' && <PdfToolbar t={t} tool={tool} pickTool={pickTool} colors={colors} color={color} setMarkColor={setMarkColor} setPenColor={setPenColor} canUndo={past.length > 0} undo={undo} dirty={dirty} save={save} saveCopy={saveCopy} shareTarget={shareTarget} dragOut={dragOut} copyFile={copyFile} reveal={reveal} />}
      <PdfNotices save={save} dirty={dirty} shared={shared} t={t} />
      {askClose && <PdfLeaveQuestion t={t} busy={save?.kind === 'busy'} saveCopy={saveCopy} setAskClose={setAskClose} leaveNow={() => goAway(leaveTo.current)} />}
      {appError && <div role="alert" style={{ padding: '6px 10px', fontSize: 11.5, color: 'var(--accent-danger-text)' }}>{appError}</div>}

      <div ref={setScroller} style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14 }}>
        <PdfPages info={info} t={t} onOpenWith={onOpenWith} pageCss={pageCss} path={path} drawWidth={drawWidth} ratio={ratio} scroller={scroller} onRatio={onRatio} layer={layer} />
      </div>
    </section>
  );
}
