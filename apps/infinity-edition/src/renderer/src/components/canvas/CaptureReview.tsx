// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CaptureReview — the human works on a capture BEFORE it becomes memory
 * (doc 87 §7, field 2026-09-02: « on voit le contenu, on ajoute des
 * remarques, on récupère les surligneurs, on retire les images pas
 * intéressantes, on valide »).
 *
 * Three screens, one contract: `items` in, the items the human validated
 * out (`onValidate`), then the caller runs the vault picker exactly as
 * before. Nothing here writes a byte anywhere.
 *  - images  → a grid of thumbnails, × drops one, « Continuer » keeps the rest;
 *  - markdown → the text in an editor, edits replace the bytes;
 *  - pdf     → the first pages rendered, the highlighter marks the file
 *              already carries (recovered main-side), a remarks box; the
 *              PDF leaves untouched and a `.notes.md` companion is added
 *              when there is something to say.
 *
 * Every remote fact has three states on screen (loading / error / data —
 * rule 11): a page render that failed says so next to the text it could
 * still read; a broken image link is a broken cell the human can drop.
 *
 * Portaled to the body (the plane is transformed). Escape or Cancel close
 * it; a click outside does NOT — a review with edits is not a menu.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Highlighter, Loader2, X } from 'lucide-react';
import CapturedMarkdown from './CapturedMarkdown';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { fmtBytes as fmtBytesUnits } from '../../lib/theiaFormat';
import {
  reviewModeFor, reviewCellSize, decodeUtf8Base64, encodeUtf8Base64,
  buildPdfNotesMarkdown, notesFileName, type ReviewItem, type RecoveredPdfNote,
} from './captureReviewModel';

interface Props {
  items: ReviewItem[];
  onValidate: (items: ReviewItem[]) => void;
  onCancel: () => void;
  /**
   * The batch came through a door CODE opened (a Hermes production): one
   * image is reviewed big before anything is asked. Field 2026-09-23 22:31,
   * « ça me demande où avant que je regarde » — the review recomputed its mode
   * without this and validated a lone image on the spot, straight to the
   * picker. The decision stays the model's; this only names the door.
   */
  singleImage?: boolean;
}

/** One cell's facts: a source Chromium can show, or the reason there is none. */
interface Preview {
  /** data: URL for the <img>, null when nothing decodable came back. */
  src: string | null;
  mime: string;
  bytes: number;
  width?: number | null;
  height?: number | null;
  isImage?: boolean;
  error?: string;
}
/** Below this, a decoded image is an icon, a tracker or a spacer (the same floor as the collector). */
const MIN_IMAGE_EDGE = 64;

const Z = 12500;
/** Thumbnails are fetched in tranches: the grid fills as they land instead
 *  of spinning for the whole batch (field 2026-09-02). */
const PREVIEW_CHUNK = 8;

/**
 * A cell's size, or '—' when nothing was measured.
 *
 * The units come from the shared formatter: this function used to render the
 * French literals 'o'/'Ko'/'Mo' whatever the active language — the exact
 * defect already fixed in theiaFormat.fmtBytes, re-grown here as a private
 * copy. The zero/negative guard stays local on purpose: an unmeasured cell
 * must read '—', never a confident '0 B'.
 */
const fmtBytes = (n: number | null): string =>
  (n === null || !Number.isFinite(n) || n <= 0) ? '—' : fmtBytesUnits(n);

const itemLabel = (it: ReviewItem): string =>
  it.suggestedName || (it.url ? it.url.split('/').filter(Boolean).pop() ?? it.url : '') || '—';

const shell = {
  backdrop: {
    position: 'fixed' as const, inset: 0, zIndex: Z,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'color-mix(in srgb, var(--bg-void, #000) 55%, transparent)',
  },
  panel: {
    width: 'min(94vw, 1100px)', maxWidth: '94vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column' as const,
    borderRadius: 12, background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
    boxShadow: '0 8px 32px rgba(0,0,0,0.5)', overflow: 'hidden',
  },
  head: { padding: '14px 18px 8px', display: 'flex', alignItems: 'baseline', gap: 10 },
  title: { fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' },
  sub: { fontSize: 11, color: 'var(--text-muted)' },
  body: { flex: 1, minHeight: 0, overflow: 'auto', padding: '6px 18px' },
  foot: { padding: '10px 18px 14px', display: 'flex', alignItems: 'center', gap: 8, borderTop: '1px solid var(--border-subtle)' },
  btn: {
    padding: '6px 12px', borderRadius: 7, cursor: 'pointer', fontSize: 11.5,
    background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
  },
  primary: {
    padding: '6px 14px', borderRadius: 7, cursor: 'pointer', fontSize: 11.5, fontWeight: 600,
    background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 22%, transparent)',
    border: '1px solid var(--accent-violet, #7c4dff)', color: 'var(--text-primary)',
  },
  textarea: {
    width: '100%', minHeight: 220, resize: 'vertical' as const, boxSizing: 'border-box' as const,
    padding: '10px 12px', borderRadius: 8, fontSize: 12, lineHeight: 1.5,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    background: 'var(--bg-void, rgba(0,0,0,0.2))', border: '1px solid var(--border-subtle)',
    color: 'var(--text-primary)', outline: 'none',
  },
};

export default function CaptureReview({ items, onValidate, onCancel, singleImage = false }: Props) {
  const mode = useMemo(() => reviewModeFor(items, { singleImage }), [items, singleImage]);

  // A batch that needs no review passes straight through — the caller may
  // mount this blindly; the decision is the model's, in one place.
  useEffect(() => { if (mode === null) onValidate(items); }, [mode, items, onValidate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  if (mode === null) return null;
  return createPortal(
    <div style={shell.backdrop} onPointerDown={(e) => e.stopPropagation()}>
      <div style={mode === 'images' ? { ...shell.panel, width: `min(94vw, ${reviewCellSize(items.length).panelMax})` } : shell.panel} role="dialog" aria-modal="true" data-testid="capture-review">
        {mode === 'images' && <ImagesReview items={items} onValidate={onValidate} onCancel={onCancel} />}
        {mode === 'markdown' && <MarkdownReview items={items} onValidate={onValidate} onCancel={onCancel} />}
        {mode === 'pdf' && <PdfReview items={items} onValidate={onValidate} onCancel={onCancel} />}
      </div>
    </div>,
    document.body,
  );
}

// ── Images: drop the uninteresting ones ─────────────────────────────────────

type Translate = ReturnType<typeof useI18n>['t'];
type SetCells = React.Dispatch<React.SetStateAction<Set<number>>>;

/** What the images effect writes. */
interface PreviewSetters {
  setPreviews: (v: Map<number, Preview>) => void;
  setLoading: (v: { done: number; total: number } | null) => void;
  setPreviewError: (v: string | null) => void;
  setRemoved: SetCells;
  setAutoAside: SetCells;
}

/**
 * Shows the inline bytes, then fetches the URL thumbnails tranche by tranche;
 * returns what stops the next tranche, or nothing when there is no URL.
 */
function loadPreviews(items: ReviewItem[], tRef: { current: Translate }, s: PreviewSetters): (() => void) | undefined {
  const { setPreviews, setLoading, setPreviewError, setRemoved, setAutoAside } = s;
  let alive = true;
  const map = new Map<number, Preview>();
  const urlIndexes: number[] = [];
  items.forEach((it, i) => {
    if (it.bytesBase64) map.set(i, { src: `data:${it.mime ?? 'image/png'};base64,${it.bytesBase64}`, mime: it.mime ?? 'image/png', bytes: Math.floor(it.bytesBase64.length * 3 / 4), isImage: true });
    else if (it.url) urlIndexes.push(i);
  });
  setPreviews(new Map(map));
  if (urlIndexes.length === 0) { setLoading(null); return; }
  setLoading({ done: 0, total: urlIndexes.length });
  void (async () => {
    try {
      for (let c = 0; c < urlIndexes.length && alive; c += PREVIEW_CHUNK) {
        const slice = urlIndexes.slice(c, c + PREVIEW_CHUNK);
        // Above main's worst case for the tranche (one 30 s download per
        // URL): a shorter renderer deadline says « failed » while the
        // previews keep arriving (doc 87 §8 backlog #4).
        const res = await withIpcTimeout(
          window.mnemo.capture.preview({ items: slice.map(i => items[i] ?? {}) }),
          'capture.preview', 30_000 + slice.length * 32_000,
        );
        if (!alive) return;
        if (!res?.success || !res.data) { setPreviewError(res?.error ?? 'preview failed'); break; }
        const aside = new Set<number>();
        for (const p of res.data.previews) {
          const i = slice[p.index];
          if (i === undefined) continue;
          // A main-made thumbnail is always JPEG; raw bytes carry their own MIME.
          const src = p.thumbBase64
            ? `data:image/jpeg;base64,${p.thumbBase64}`
            : p.rawBase64 ? `data:${p.mime || 'image/png'};base64,${p.rawBase64}` : null;
          const cell: Preview = { src, mime: p.mime, bytes: p.bytes, width: p.width, height: p.height, isImage: p.isImage, error: p.error };
          map.set(i, cell);
          if (setAsideReason(cell, tRef.current)) aside.add(i);
        }
        setPreviews(new Map(map));
        // What main could PROVE wrong is set aside now, said in the cell,
        // and one ↺ away — never silently dropped, never silently kept.
        if (aside.size > 0) {
          setRemoved(prev => new Set([...prev, ...aside]));
          setAutoAside(prev => new Set([...prev, ...aside]));
        }
        setLoading({ done: Math.min(urlIndexes.length, c + slice.length), total: urlIndexes.length });
      }
    } catch (err) {
      if (alive) setPreviewError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive) setLoading(null);
    }
  })();
  return () => { alive = false; };
}

/** What the parts of the images screen read. */
interface ImagesView {
  t: Translate;
  items: ReviewItem[];
  cell: ReturnType<typeof reviewCellSize>;
  previews: Map<number, Preview>;
  loading: { done: number; total: number } | null;
  previewError: string | null;
  removed: Set<number>;
  autoAside: Set<number>;
  undecodable: Set<number>;
  markUndecodable: (i: number) => void;
  toggle: (i: number) => void;
  kept: number;
  setRemoved: (v: Set<number>) => void;
  setAutoAside: (v: Set<number>) => void;
  setUndecodable: (v: Set<number>) => void;
  onValidate: Props['onValidate'];
  onCancel: Props['onCancel'];
}

/** The title, how many are kept, set aside, still loading, and the read's failure. */
function imagesHead(view: ImagesView): JSX.Element {
  const { t, items, loading, previewError, autoAside, kept } = view;
  return (
    <div style={shell.head}>
      <div style={shell.title}>{t('capture.review.imagesTitle')}</div>
      <div style={shell.sub}>{t('capture.review.kept').replace('{k}', String(kept)).replace('{n}', String(items.length))}</div>
      {autoAside.size > 0 && (
        <div style={shell.sub}>{t('capture.review.autoAside').replace('{n}', String(autoAside.size))}</div>
      )}
      {loading && (
        <div style={{ ...shell.sub, display: 'flex', alignItems: 'center', gap: 6 }} role="status">
          <Loader2 size={12} className="mnemo-spin" /> {t('capture.review.previewing').replace('{k}', String(loading.done)).replace('{n}', String(loading.total))}
        </div>
      )}
      {previewError && <div style={{ ...shell.sub, color: 'var(--accent-warning-text)' }}>{previewError}</div>}
    </div>
  );
}

/** One picture: its preview or why there is none, its name, its size, × or ↺. */
function imageCell(view: ImagesView, it: ReviewItem, i: number): JSX.Element {
  const { t, cell, previews, loading, removed, undecodable, markUndecodable, toggle } = view;
  const p = previews.get(i) ?? null;
  const out = removed.has(i);
  return (
    <div
      key={i}
      data-testid="review-image"
      data-removed={out ? '1' : '0'}
      style={{
        position: 'relative', borderRadius: 9, overflow: 'hidden',
        border: `1px solid ${out ? 'transparent' : 'var(--border-subtle)'}`,
        background: 'var(--bg-surface)', opacity: out ? 0.35 : 1, transition: 'opacity .15s',
      }}
    >
      <div style={{ height: cell.height, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-void, rgba(0,0,0,0.2))' }}>
        {p?.src && !undecodable.has(i)
          ? <img src={p.src} alt={itemLabel(it)} onError={() => markUndecodable(i)} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
          : (loading && !p)
            ? <Loader2 size={14} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />
            : <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: 8, textAlign: 'center' }}>
                {undecodable.has(i) ? t('capture.review.unreadable') : (p ? (setAsideReason(p, t) ?? keptWithoutPreview(p, t)) : t('capture.review.noPreview'))}
              </div>}
        {p?.src && !undecodable.has(i) && setAsideReason(p, t) && (
          <div style={{ position: 'absolute', left: 6, bottom: 34, fontSize: 9.5, padding: '2px 6px', borderRadius: 5, background: 'var(--bg-menu)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
            {setAsideReason(p, t)}
          </div>
        )}
      </div>
      <div style={{ padding: '6px 8px', fontSize: 10.5, color: 'var(--text-secondary)', display: 'flex', gap: 6, alignItems: 'baseline' }}>
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={itemLabel(it)}>{itemLabel(it)}</span>
        <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>{fmtBytes(p?.bytes ?? null)}</span>
      </div>
      <button
        onClick={() => toggle(i)}
        aria-label={out ? t('capture.review.restore') : t('capture.review.remove')}
        title={out ? t('capture.review.restore') : t('capture.review.remove')}
        aria-pressed={out}
        style={{
          position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11,
          display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
          background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
        }}
      >{out ? '↺' : <X size={12} />}</button>
    </div>
  );
}

/** Keep all, cancel, continue with the kept ones. */
function imagesFoot(view: ImagesView): JSX.Element {
  const { t, items, removed, kept, setRemoved, setAutoAside, setUndecodable, onValidate, onCancel } = view;
  return (
    <div style={shell.foot}>
      {/* All three sets, exactly like `toggle`: clearing only two left a
          restored cell wearing « Illisible — écartée » while it was in fact
          about to be sent. An image that still cannot be decoded marks
          itself again on its next paint. */}
      {removed.size > 0 && (
        <button style={shell.btn} onClick={() => { setRemoved(new Set()); setAutoAside(new Set()); setUndecodable(new Set()); }}>{t('capture.review.keepAll')}</button>
      )}
      <span style={{ flex: 1 }} />
      <button style={shell.btn} onClick={onCancel}>{t('common.cancel')}</button>
      <button
        style={{ ...shell.primary, opacity: kept === 0 ? 0.5 : 1 }}
        disabled={kept === 0}
        onClick={() => onValidate(items.filter((_, i) => !removed.has(i)))}
      >{t('capture.review.continue')}</button>
    </div>
  );
}

function ImagesReview({ items, onValidate, onCancel }: Props) {
  const cell = reviewCellSize(items.length);
  const { t } = useI18n();
  // The preview effect keys on `items` only: a locale change must not re-download
  // every preview, so the translator is read through a ref that stays current.
  const tRef = useRef(t);
  tRef.current = t;
  const [previews, setPreviews] = useState<Map<number, Preview>>(() => new Map());
  /** URL thumbnails still to come: { done, total } while fetching, null after. */
  const [loading, setLoading] = useState<{ done: number; total: number } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Set<number>>(() => new Set());
  /** Cells set aside by the analysis (not by the human) — counted in the header. */
  const [autoAside, setAutoAside] = useState<Set<number>>(() => new Set());
  /** Cells whose data: URL Chromium refused to decode — the last word on « image ». */
  const [undecodable, setUndecodable] = useState<Set<number>>(() => new Set());
  const markUndecodable = (i: number) => {
    setUndecodable(prev => new Set(prev).add(i));
    setRemoved(prev => new Set(prev).add(i));
    setAutoAside(prev => new Set(prev).add(i));
  };

  // Inline bytes show as they are; URL items are fetched ONCE by main (and
  // staged, so the later send does not download them again), by tranches,
  // and the grid fills as each tranche lands. Unmounting stops the next
  // tranche — nothing keeps downloading for a screen nobody looks at.
  useEffect(
    () => loadPreviews(items, tRef, { setPreviews, setLoading, setPreviewError, setRemoved, setAutoAside }),
    [items],
  );

  const kept = items.length - removed.size;
  const toggle = (i: number) => {
    const restoring = removed.has(i);
    setRemoved(prev => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i); else next.add(i);
      return next;
    });
    // A cell the human puts back is no longer "set aside by the analysis":
    // the header count and the cell's label follow the human's decision. An
    // image that still cannot be decoded marks itself again on its next paint.
    if (restoring) {
      setAutoAside(prev => { const next = new Set(prev); next.delete(i); return next; });
      setUndecodable(prev => { const next = new Set(prev); next.delete(i); return next; });
    }
  };

  const view: ImagesView = {
    t, items, cell, previews, loading, previewError, removed, autoAside, undecodable, markUndecodable, toggle, kept,
    setRemoved, setAutoAside, setUndecodable, onValidate, onCancel,
  };

  return (
    <>
      {imagesHead(view)}
      <div style={shell.body}>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(min(${cell.minPx}px, 100%), 1fr))`, gap: 10, paddingBottom: 8 }}>
          {items.map((it, i) => imageCell(view, it, i))}
        </div>
      </div>
      {imagesFoot(view)}
    </>
  );
}

/**
 * The reason a cell is set aside by the analysis, or null when it stays:
 * a failed fetch, bytes that are not an image, an icon-sized picture. A
 * picture main could not decode but the bytes DO declare an image (a TIFF,
 * a 5 MB WebP) is NOT set aside — no preview is not a verdict.
 */
function setAsideReason(p: Preview, t: (k: string) => string): string | null {
  if (p.error) return p.error;
  if (p.isImage === false) return t('capture.review.notImage');
  if (p.width && p.height && (p.width < MIN_IMAGE_EDGE || p.height < MIN_IMAGE_EDGE)) {
    return t('capture.review.tooSmall').replace('{w}', String(p.width)).replace('{h}', String(p.height));
  }
  return null;
}

/** An image kept without a preview says which format stopped the preview. */
const keptWithoutPreview = (p: Preview, t: (k: string) => string): string =>
  t('capture.review.noPreviewKept').replace('{m}', p.mime || '?');

// ── Markdown: edit before it becomes memory ─────────────────────────────────

function MarkdownReview({ items, onValidate, onCancel }: Props) {
  const { t } = useI18n();
  const item: ReviewItem = items[0] ?? {};
  // A payload that does not decode is SAID (doc 87 §8 backlog #7): before,
  // the catch handed back '' and the screen read « 0 caractères » with a
  // greyed Continue and no reason.
  const { initial, decodeError } = useMemo(() => {
    try { return { initial: decodeUtf8Base64(item.bytesBase64 ?? ''), decodeError: null as string | null }; }
    catch (err) { return { initial: '', decodeError: err instanceof Error ? err.message : String(err) }; }
  }, [item.bytesBase64]);
  const [text, setText] = useState(initial);
  // Field 2026-09-02, « faut interpréter propre »: the page is READ by
  // default; the source is one tab away for whoever wants to edit it.
  const [view, setView] = useState<'preview' | 'source'>('preview');

  const tab = (v: 'preview' | 'source', label: string) => (
    <button
      onClick={() => setView(v)}
      aria-pressed={view === v}
      style={{
        ...shell.btn, padding: '4px 10px',
        background: view === v ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 18%, transparent)' : 'var(--bg-surface)',
        borderColor: view === v ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)',
      }}
    >{label}</button>
  );

  return (
    <>
      <div style={shell.head}>
        <FileText size={14} style={{ color: 'var(--text-muted)', alignSelf: 'center' }} />
        <div style={shell.title}>{t('capture.review.mdTitle')}</div>
        <div style={shell.sub}>{itemLabel(item)} · {t('capture.review.chars').replace('{n}', String(text.length))}</div>
        {decodeError && <div style={{ ...shell.sub, color: 'var(--accent-warning-text)' }}>{t('capture.review.mdUnreadable').replace('{e}', decodeError)}</div>}
        <span style={{ flex: 1 }} />
        <div style={{ display: 'flex', gap: 4, alignSelf: 'center' }}>
          {tab('preview', t('capture.review.preview'))}
          {tab('source', t('capture.review.source'))}
        </div>
      </div>
      <div style={shell.body}>
        {view === 'preview'
          ? <CapturedMarkdown text={text} style={{ padding: '4px 2px 12px' }} />
          : (
            <textarea
              aria-label={t('capture.review.mdTitle')}
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              style={{ ...shell.textarea, minHeight: '55vh' }}
            />
          )}
      </div>
      <div style={shell.foot}>
        <span style={{ flex: 1 }} />
        <button style={shell.btn} onClick={onCancel}>{t('common.cancel')}</button>
        <button
          style={{ ...shell.primary, opacity: text.trim() ? 1 : 0.5 }}
          disabled={!text.trim()}
          onClick={() => onValidate([text === initial ? item : { ...item, bytesBase64: encodeUtf8Base64(text), mime: item.mime ?? 'text/markdown' }])}
        >{t('capture.review.continue')}</button>
      </div>
    </>
  );
}

// ── PDF: pages, recovered marks, remarks → PDF + companion notes ────────────

interface PdfData {
  /** null when pdf-parse reported no total — shown as '—', never « 0 page(s) ». */
  pages: number | null; text: string; truncated: boolean;
  pageImages?: Array<{ page: number; dataUrl: string }>; previewError?: string;
  notes: RecoveredPdfNote[]; notesScannedPages: number;
}
/** Asks main to read the PDF; returns what stops a late answer. */
function loadPdf(bytesBase64: string | undefined, setData: (v: PdfData) => void, setError: (v: string) => void): () => void {
  let alive = true;
  void withIpcTimeout(window.mnemo.capture.inspectPdf({ bytesBase64: bytesBase64 ?? '' }), 'capture.inspectPdf', 120_000)
    .then((res) => {
      if (!alive) return;
      if (!res?.success || !res.data) { setError(res?.error ?? 'inspect failed'); return; }
      setData(res.data);
    })
    .catch((err: unknown) => { if (alive) setError(err instanceof Error ? err.message : String(err)); });
  return () => { alive = false; };
}

/** What the parts of the PDF screen read. */
interface PdfView {
  t: Translate;
  data: PdfData | null;
  error: string | null;
  pagesLabel: string;
  keptNotes: RecoveredPdfNote[];
  droppedNotes: Set<number>;
  setDroppedNotes: SetCells;
  remarks: string;
  setRemarks: (v: string) => void;
  inspecting: boolean;
  pdfName: string;
  onCancel: Props['onCancel'];
  validate: () => void;
}

/** Left: what the document looks like — pages, else its text, else why neither. */
function pdfPages(view: PdfView): JSX.Element {
  const { t, data, error, pagesLabel } = view;
  return (
    <div data-testid="pdf-pages" style={{ minWidth: 0, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 4 }}>
      {data === null && error === null && (
        <div style={{ ...shell.sub, display: 'flex', alignItems: 'center', gap: 6, padding: 12 }}>
          <Loader2 size={12} className="mnemo-spin" /> {t('capture.review.inspecting')}
        </div>
      )}
      {error && <div style={{ fontSize: 11.5, color: 'var(--accent-warning-text)', padding: 12 }}>{t('capture.review.inspectFailed').replace('{e}', error)}</div>}
      {data?.pageImages && data.pageImages.map(p => (
        <figure key={p.page} style={{ margin: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <img src={p.dataUrl} alt={`page ${p.page}`} style={{ display: 'block', width: '100%', maxWidth: 640, height: 'auto', borderRadius: 6, border: '1px solid var(--border-subtle)' }} />
          <figcaption style={shell.sub}>{p.page} / {pagesLabel}</figcaption>
        </figure>
      ))}
      {data && !data.pageImages && (
        <>
          <div style={{ fontSize: 10.5, color: 'var(--accent-warning-text)' }}>
            {t('capture.review.pdfPreviewFailed').replace('{e}', data.previewError ?? '')}
          </div>
          <pre style={{ ...shell.textarea, whiteSpace: 'pre-wrap', margin: 0, maxHeight: '50vh', overflow: 'auto' }}>{data.text || '—'}</pre>
          {data.truncated && <div style={shell.sub}>{t('capture.review.pdfTextTruncated')}</div>}
        </>
      )}
      {data && data.pageImages && data.pages != null && data.pages > data.pageImages.length && (
        <div style={shell.sub}>{t('capture.review.pdfMorePages').replace('{n}', String(data.pages - data.pageImages.length))}</div>
      )}
    </div>
  );
}

/** Right: what the human marked, and what they want to add. */
function pdfNotes(view: PdfView): JSX.Element {
  const { t, data, keptNotes, droppedNotes, setDroppedNotes, remarks, setRemarks } = view;
  return (
    <div data-testid="pdf-notes" style={{ minWidth: 0, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
        <Highlighter size={13} style={{ color: 'var(--text-muted)' }} />
        {t('capture.review.pdfHighlights')}
        {data && <span style={{ ...shell.sub, fontWeight: 400 }}>({keptNotes.length})</span>}
      </div>
      {data && data.notes.length === 0 && <div style={shell.sub}>{t('capture.review.pdfNoHighlights')}</div>}
      {data && data.pages != null && data.notesScannedPages < data.pages && (
        <div style={shell.sub}>{t('capture.review.pdfNotesScanned').replace('{s}', String(data.notesScannedPages)).replace('{n}', String(data.pages))}</div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '30vh', overflow: 'auto' }}>
        {(data?.notes ?? []).map((n, i) => droppedNotes.has(i) ? null : (
          <div key={i} data-testid="review-note" style={{ display: 'flex', gap: 8, padding: '6px 8px', borderRadius: 7, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', fontSize: 11 }}>
            <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>p.{n.page}</span>
            <span style={{ flex: 1, minWidth: 0, color: 'var(--text-primary)' }}>
              {n.text && <span style={{ background: 'color-mix(in srgb, var(--accent-warning-text) 25%, transparent)', borderRadius: 3, padding: '0 3px' }}>{n.text}</span>}
              {n.note && <span style={{ display: 'block', color: 'var(--text-secondary)', marginTop: n.text ? 3 : 0 }}>— {n.note}</span>}
            </span>
            <button
              onClick={() => setDroppedNotes(prev => new Set(prev).add(i))}
              aria-label={t('capture.review.remove')}
              title={t('capture.review.remove')}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0, flexShrink: 0 }}
            ><X size={12} /></button>
          </div>
        ))}
      </div>
      <label style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {t('capture.review.pdfNotes')}
        <textarea
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          placeholder={t('capture.review.pdfNotesPlaceholder')}
          style={{ ...shell.textarea, minHeight: 120, fontFamily: 'inherit' }}
        />
      </label>
    </div>
  );
}

/** What continue will write, cancel, continue. */
function pdfFoot(view: PdfView): JSX.Element {
  const { t, keptNotes, remarks, inspecting, pdfName, onCancel, validate } = view;
  return (
    <div style={shell.foot}>
      <span style={shell.sub}>
        {inspecting
          ? t('capture.review.inspecting')
          : keptNotes.length > 0 || remarks.trim()
            ? t('capture.review.pdfWillWrite').replace('{f}', notesFileName(pdfName))
            : t('capture.review.pdfWillWriteNone')}
      </span>
      <span style={{ flex: 1 }} />
      <button style={shell.btn} onClick={onCancel}>{t('common.cancel')}</button>
      <button style={{ ...shell.primary, opacity: inspecting ? 0.5 : 1 }} disabled={inspecting} onClick={validate}>{t('capture.review.continue')}</button>
    </div>
  );
}

function PdfReview({ items, onValidate, onCancel }: Props) {
  const { t } = useI18n();
  const item: ReviewItem = items[0] ?? {};
  const pdfName = item.suggestedName || 'document.pdf';
  const [data, setData] = useState<PdfData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [droppedNotes, setDroppedNotes] = useState<Set<number>>(() => new Set());
  const [remarks, setRemarks] = useState('');

  useEffect(() => loadPdf(item.bytesBase64, setData, setError), [item.bytesBase64]);

  const keptNotes = (data?.notes ?? []).filter((_, i) => !droppedNotes.has(i));
  /**
   * While main is still reading the PDF, « Continuer » waits (verifier pass
   * 2026-09-26): a click before the answer sent the PDF WITHOUT its
   * highlights (`keptNotes` was still empty) under a footer that said
   * « rien à noter » — the person lost what they had come for, unknowingly.
   * An inspection that FAILED unlocks it: the PDF alone is still a capture.
   */
  const inspecting = data === null && error === null;
  const pagesLabel = data?.pages == null ? '—' : String(data.pages);

  const validate = () => {
    const md = buildPdfNotesMarkdown({ pdfName, notes: keptNotes, remarks });
    const out: ReviewItem[] = [item];
    if (md) out.push({ bytesBase64: encodeUtf8Base64(md), suggestedName: notesFileName(pdfName), mime: 'text/markdown' });
    onValidate(out);
  };

  const view: PdfView = {
    t, data, error, pagesLabel, keptNotes, droppedNotes, setDroppedNotes, remarks, setRemarks, inspecting, pdfName, onCancel, validate,
  };

  return (
    <>
      <div style={shell.head}>
        <FileText size={14} style={{ color: 'var(--text-muted)', alignSelf: 'center' }} />
        <div style={shell.title}>{t('capture.review.pdfTitle')}</div>
        <div style={shell.sub}>
          {pdfName}
          {data ? ` · ${t('capture.review.pdfPages').replace('{n}', pagesLabel)}` : ''}
        </div>
      </div>
      {/* Two columns, each bounded to the panel's height and scrolling on its
          own — field 2026-09-02: the pages took the whole width and pushed
          the notes column (and the footer's button) off the screen. */}
      <div style={{ ...shell.body, overflow: 'hidden', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(280px, 360px)', gridTemplateRows: 'minmax(0, 1fr)', gap: 14 }}>
        {/* Left: what the document looks like — pages, else its text, else why neither. */}
        {pdfPages(view)}
        {/* Right: what the human marked, and what they want to add. */}
        {pdfNotes(view)}
      </div>
      {pdfFoot(view)}
    </>
  );
}
