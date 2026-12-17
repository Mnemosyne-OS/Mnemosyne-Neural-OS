// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OcrCompareCard — doc 240: one document, read by every installed OCR engine
 * on the same pages, shown side by side with the original page. The person
 * keeps one engine (it becomes the active one), then may remove the others.
 *
 * Engines run ONE AFTER ANOTHER, never at once: two vision models on the CPU
 * steal the machine from each other and the times shown would be false. Each
 * engine's trial has its own id, so « Stop » ends that trial and no other
 * reading (a document scan holding the engine is never cut).
 *
 * No score is computed: there is no reference text for the person's document.
 * The card shows, the person judges. The bench badges say where they come from.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Code2, FileText, Loader2, Play, ScanText, Square, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { explainIpcError, orNoReason, type ErrorTable } from '../../../lib/ipcErrors';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { SettingsCard } from '../SettingsCard';
import { RichMarkdownRenderer } from '../../widgets/notes/NoteMarkdownRenderer';
import {
  OCR_BENCH_TAGS, newTrialId, parsePageList, previewEngine, splitOcrTables,
} from './ocrCompareModel';

interface TrialPage { index: number; text: string; seconds: number }

/** One engine's column. `progress` = pages read / pages to read, while reading. */
interface Run {
  state: 'waiting' | 'queued' | 'reading' | 'done' | 'error' | 'cancelled';
  pages: TrialPage[];
  progress?: { done: number; of: number };
  error?: string;
}

interface Props {
  engines: { id: string; label: string; available?: boolean }[];
  ready: Record<string, boolean>;
  active: string;
  /** Makes the engine the active one and refreshes the page. */
  onKeep: (engine: string) => Promise<void>;
  /** The page's own two-click remove button, so removal works the same here. */
  removeButton: (engine: string) => ReactNode;
  errorKeys: ErrorTable;
}

const OCR_EXTS = ['pdf', 'png', 'jpg', 'jpeg', 'tif', 'tiff', 'webp', 'bmp'];
/** Drawing one page is a pdf-parse render or a resize: 60 s is far past normal. */
const PREVIEW_TIMEOUT_MS = 60_000;

const chip = {
  fontSize: 10, padding: '2px 7px', borderRadius: 999,
  background: 'var(--bg-surface-hover)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
} as const;

const button = {
  display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
  background: 'var(--bg-void, transparent)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
} as const;

function basename(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}

type Translate = ReturnType<typeof useI18n>['t'];
type SetRuns = React.Dispatch<React.SetStateAction<Record<string, Run>>>;
type OcrProgress = Parameters<Parameters<typeof window.mnemo.ocr.onProgress>[0]>[0];
type PreviewState = { state: 'loading' | 'error' | 'ready'; image?: string };

/** One progress event of the engine reading now, folded into its column (by file path). */
function applyProgress(p: OcrProgress, current: { current: { engine: string; trialId: string } | null }, file: string | null, setRuns: SetRuns): void {
  const c = current.current;
  if (!c || p.filePath !== file) return;
  setRuns((prev) => {
    const run = prev[c.engine];
    if (!run) return prev;
    const next: Run = p.phase === 'queued'
      ? { ...run, state: 'queued' }
      : { ...run, state: 'reading', progress: { done: p.page, of: p.of } };
    return { ...prev, [c.engine]: next };
  });
}

/** Draws the original page beside the columns; returns what stops a late answer. */
function loadPreview(file: string, shown: number, installed: { id: string }[], setPreview: (v: PreviewState) => void): () => void {
  let alive = true;
  setPreview({ state: 'loading' });
  withIpcTimeout(
    window.mnemo.ocr.previewPage({ filePath: file, page: shown, engine: previewEngine(installed.map((e) => e.id)) }),
    'ocr:previewPage', PREVIEW_TIMEOUT_MS,
  ).then((res) => {
    if (!alive) return;
    if (res?.success && res.data?.image) { setPreview({ state: 'ready', image: res.data.image }); return; }
    // The columns are the point of the card; a page that cannot be drawn
    // says so in one line, and its cause goes to the log.
    console.warn('[OCR-COMPARE] original page not drawn:', res?.error);
    setPreview({ state: 'error' });
  }).catch((e: unknown) => {
    console.warn('[OCR-COMPARE] original page not drawn:', e);
    if (alive) setPreview({ state: 'error' });
  });
  return () => { alive = false; };
}

/** What a trial reads and writes. */
interface TrialDeps {
  file: string | null;
  running: boolean;
  chosen: { id: string }[];
  pagesTyped: string;
  t: Translate;
  errorKeys: ErrorTable;
  stopAll: { current: boolean };
  current: { current: { engine: string; trialId: string } | null };
  setRunning: (v: boolean) => void;
  setKept: (v: string | null) => void;
  setKeepErr: (v: string | null) => void;
  setShown: (v: number) => void;
  setRuns: SetRuns;
}

/** Runs the chosen engines one after another on the same pages; « Stop » skips the rest. */
async function runTrial(d: TrialDeps): Promise<void> {
  const { file, running, chosen, pagesTyped, t, errorKeys, stopAll, current, setRunning, setKept, setKeepErr, setShown, setRuns } = d;
  if (!file || running) return;
  const order = chosen.map((e) => e.id);
  if (!order.length) return;
  const pages = parsePageList(pagesTyped);
  stopAll.current = false;
  setRunning(true); setKept(null); setKeepErr(null); setShown(0);
  setRuns(Object.fromEntries(order.map((id) => [id, { state: 'waiting', pages: [] } satisfies Run])));
  for (const engine of order) {
    if (stopAll.current) {
      setRuns((prev) => ({ ...prev, [engine]: { state: 'cancelled', pages: [] } }));
      continue;
    }
    const trialId = newTrialId(engine);
    current.current = { engine, trialId };
    setRuns((prev) => ({ ...prev, [engine]: { state: 'reading', pages: [] } }));
    // No renderer ceiling on a trial: a page legitimately takes minutes on a
    // CPU, main times out each window itself, and « Stop » ends it.
    try {
      const res = await window.mnemo.ocr.trial({ filePath: file, engine, pages, trialId });
      const next: Run = res?.success && res.data
        ? { state: res.data.cancelled ? 'cancelled' : 'done', pages: res.data.pages }
        : { state: 'error', pages: [], error: explainIpcError(res?.error, t, orNoReason(t), errorKeys) };
      setRuns((prev) => ({ ...prev, [engine]: next }));
    } catch (e) {
      setRuns((prev) => ({ ...prev, [engine]: { state: 'error', pages: [], error: e instanceof Error ? e.message : String(e) } }));
    }
  }
  current.current = null;
  setRunning(false);
}

/** Everything the blocks of the card read. */
interface CompareView {
  t: Translate;
  file: string | null;
  running: boolean;
  pick: () => Promise<void>;
  onDrop: (ev: React.DragEvent) => void;
  installed: Props['engines'];
  isPicked: (id: string) => boolean;
  setPicked: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  pagesTyped: string;
  setPagesTyped: (v: string) => void;
  stop: () => void;
  run: () => Promise<void>;
  chosen: Props['engines'];
  readPages: number[];
  shown: number;
  setShown: (v: number) => void;
  raw: boolean;
  setRaw: React.Dispatch<React.SetStateAction<boolean>>;
  preview: PreviewState;
  runs: Record<string, Run>;
  column: (engine: string) => ReactNode;
  others: Props['engines'];
  setKept: (v: string | null) => void;
  removeButton: Props['removeButton'];
}

/** The file: dropped here or picked. */
function fileRow(view: CompareView): React.JSX.Element {
  const { t, file, running, pick, onDrop } = view;
  return (
    <div
      onDragOver={(ev) => ev.preventDefault()} onDrop={onDrop}
      data-testid="ocr-compare-drop"
      style={{
        display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '14px 16px', borderRadius: 12,
        border: '1.5px dashed var(--border-subtle)', background: 'var(--bg-surface)',
      }}
    >
      <ScanText size={16} color="var(--text-muted)" />
      <span style={{ flex: 1, minWidth: 160, fontSize: 12, color: file ? 'var(--text-primary)' : 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {file ? basename(file) : t('ocr.compare.drop')}
      </span>
      <button type="button" onClick={() => void pick()} disabled={running} style={button}>{t('ocr.compare.pick')}</button>
    </div>
  );
}

/** One box per installed engine, ticked by default. */
function engineTicks(view: CompareView): React.JSX.Element {
  const { running, installed, isPicked, setPicked } = view;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
      {installed.map((e) => (
        <label key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', cursor: running ? 'default' : 'pointer' }}>
          <input type="checkbox" checked={isPicked(e.id)} disabled={running}
            onChange={(ev) => setPicked((prev) => ({ ...prev, [e.id]: ev.target.checked }))} />
          {e.label}
        </label>
      ))}
    </div>
  );
}

/** The pages to read, and Run or Stop. */
function runRow(view: CompareView): React.JSX.Element {
  const { t, file, running, pagesTyped, setPagesTyped, stop, run, chosen } = view;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
        {t('ocr.compare.pages')}
        <input value={pagesTyped} onChange={(ev) => setPagesTyped(ev.target.value)} disabled={running}
          aria-label={t('ocr.compare.pages')}
          style={{ width: 110, padding: '5px 8px', borderRadius: 7, fontSize: 12, background: 'var(--bg-input, var(--bg-surface))', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }} />
      </label>
      <span style={{ flex: 1 }} />
      {running ? (
        <button type="button" onClick={stop} style={{ ...button, color: 'var(--accent-danger-text)' }}>
          <Square size={12} /> {t('ocr.compare.stop')}
        </button>
      ) : (
        <button type="button" onClick={() => void run()} disabled={!file || chosen.length === 0}
          style={{ ...button, cursor: !file || chosen.length === 0 ? 'default' : 'pointer', opacity: !file || chosen.length === 0 ? 0.5 : 1, color: 'var(--text-primary)' }}>
          <Play size={12} /> {t('ocr.compare.run')}
        </button>
      )}
    </div>
  );
}

/** The pages read, the raw toggle, the original page and one column per engine. */
function comparison(view: CompareView): React.JSX.Element {
  const { t, readPages, shown, setShown, raw, setRaw, preview, runs, column } = view;
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {readPages.map((i) => (
          <button key={i} type="button" onClick={() => setShown(i)}
            style={{ ...button, padding: '4px 10px', fontSize: 11.5, borderColor: shown === i ? 'var(--border-focus)' : 'var(--border-subtle)', color: shown === i ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
            {t('ocr.compare.page', { n: String(i + 1) })}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <button type="button" onClick={() => setRaw((v) => !v)} aria-pressed={raw}
          title={raw ? t('ocr.compare.rendered') : t('ocr.compare.raw')} aria-label={raw ? t('ocr.compare.rendered') : t('ocr.compare.raw')}
          style={{ ...button, padding: 6 }}>
          {raw ? <FileText size={14} /> : <Code2 size={14} />}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, alignItems: 'stretch' }}>
        <div style={{ minWidth: 0, padding: 12, borderRadius: 10, background: 'var(--bg-surface)', border: '1.5px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{t('ocr.compare.original')}</span>
          <div style={{ maxHeight: 560, overflow: 'auto' }}>
            {preview.state === 'loading' && <Loader2 size={14} className="mnemo-spin" color="var(--text-muted)" />}
            {preview.state === 'error' && <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('ocr.compare.previewError')}</span>}
            {preview.state === 'ready' && <img src={`data:image/jpeg;base64,${preview.image}`} alt={t('ocr.compare.page', { n: String(shown + 1) })} style={{ width: '100%', display: 'block', borderRadius: 6, border: '1px solid var(--border-subtle)' }} />}
          </div>
        </div>
        {Object.keys(runs).map(column)}
      </div>
    </>
  );
}

/** An engine kept: the others, each with its remove button. */
function cleanUp(view: CompareView): React.JSX.Element {
  const { t, others, setKept, removeButton } = view;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 14px', borderRadius: 10, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{t('ocr.compare.cleanTitle')}</span>
        <button type="button" onClick={() => setKept(null)} aria-label={t('ocr.compare.close')} style={{ display: 'flex', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2 }}><X size={13} /></button>
      </div>
      {others.length === 0
        ? <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('ocr.compare.cleanNone')}</span>
        : others.map((e) => (
            <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ flex: 1, fontSize: 12, color: 'var(--text-secondary)' }}>{e.label}</span>
              {removeButton(e.id)}
            </div>
          ))}
    </div>
  );
}

export function OcrCompareCard({ engines, ready, active, onKeep, removeButton, errorKeys }: Props) {
  const { t } = useI18n();
  const installed = useMemo(
    () => engines.filter((e) => ready[e.id] && e.available !== false),
    [engines, ready],
  );
  const [file, setFile] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [pagesTyped, setPagesTyped] = useState('1, 2, 3');
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [running, setRunning] = useState(false);
  const [shown, setShown] = useState(0);
  const [raw, setRaw] = useState(false);
  const [kept, setKept] = useState<string | null>(null);
  const [keepErr, setKeepErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ state: 'loading' | 'error' | 'ready'; image?: string }>({ state: 'loading' });

  // The trial in flight and the engine reading it: read by the progress
  // listener and by « Stop », which must reach the CURRENT trial, not the one
  // a stale closure saw.
  const current = useRef<{ engine: string; trialId: string } | null>(null);
  const stopAll = useRef(false);
  // Linked scrolling (doc 240 §3): the columns read the same zone of the page.
  // The echo a programmatic scroll sends back lands on the same ratio, so the
  // 1 px check ends it: no flag that a lost event could leave set.
  const bodies = useRef(new Map<string, HTMLDivElement>());
  const onBodyScroll = (from: string): void => {
    const src = bodies.current.get(from);
    if (!src) return;
    const ratio = src.scrollTop / Math.max(1, src.scrollHeight - src.clientHeight);
    for (const [id, el] of bodies.current) {
      if (id === from) continue;
      const top = ratio * Math.max(0, el.scrollHeight - el.clientHeight);
      if (Math.abs(el.scrollTop - top) >= 1) el.scrollTop = top;
    }
  };

  const isPicked = (id: string): boolean => picked[id] ?? true;
  const chosen = installed.filter((e) => isPicked(e.id));

  // Leaving the page stops the trial: a vision model left reading for a card
  // nobody looks at holds the CPU for minutes (rule 14).
  useEffect(() => () => {
    stopAll.current = true;
    const c = current.current;
    if (c) void window.mnemo.ocr.cancelTrial(c.trialId);
  }, []);

  // Page-by-page progress of the engine reading now, correlated by file path.
  useEffect(() => {
    const off = window.mnemo.ocr.onProgress((p) => applyProgress(p, current, file, setRuns));
    return () => { off(); };
  }, [file]);

  // The original page beside the columns.
  useEffect(() => {
    if (!file) return;
    return loadPreview(file, shown, installed, setPreview);
  }, [file, shown, installed]);

  const choose = (path: string): void => {
    if (running || !path) return;
    setFile(path); setRuns({}); setShown(0); setKept(null); setKeepErr(null);
  };

  const pick = async (): Promise<void> => {
    try {
      const path = await window.mnemo.dialog.selectFile([{ name: 'PDF / Image', extensions: OCR_EXTS }]);
      if (path) choose(path);
    } catch (e) {
      console.error('[OCR-COMPARE] file picker failed:', e);
    }
  };

  const onDrop = (ev: React.DragEvent): void => {
    ev.preventDefault();
    const f = ev.dataTransfer.files?.[0];
    if (!f) return;
    const path = window.mnemo.dialog.pathForFile?.(f) ?? '';
    const ext = path.split('.').pop()?.toLowerCase() ?? '';
    if (OCR_EXTS.includes(ext)) choose(path);
  };

  const run = useCallback(
    (): Promise<void> => runTrial({
      file, running, chosen, pagesTyped, t, errorKeys, stopAll, current, setRunning, setKept, setKeepErr, setShown, setRuns,
    }),
    [file, running, chosen, pagesTyped, t, errorKeys],
  );

  const stop = (): void => {
    stopAll.current = true;
    const c = current.current;
    if (c) void window.mnemo.ocr.cancelTrial(c.trialId);
  };

  const keep = async (engine: string): Promise<void> => {
    setKeepErr(null);
    try {
      await onKeep(engine);
      setKept(engine);
    } catch (e) {
      setKeepErr(e instanceof Error ? e.message : String(e));
    }
  };

  // The pages the columns can be compared on: every page some engine read.
  const readPages = useMemo(() => {
    const set = new Set<number>();
    for (const r of Object.values(runs)) for (const p of r.pages) set.add(p.index);
    return [...set].sort((a, b) => a - b);
  }, [runs]);

  const column = (engine: string): ReactNode => {
    const r = runs[engine];
    if (!r) return null;
    const label = engines.find((e) => e.id === engine)?.label ?? engine;
    const page = r.pages.find((p) => p.index === shown);
    const tags = OCR_BENCH_TAGS[engine] ?? [];
    return (
      <div key={engine} data-testid={`ocr-compare-col-${engine}`} style={{
        display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, padding: 12, borderRadius: 10,
        background: 'var(--bg-surface)',
        border: `1.5px solid ${kept === engine ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{label}</span>
          {page && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('ocr.compare.seconds', { s: page.seconds.toFixed(1) })}</span>}
        </div>
        {tags.length > 0 && (
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }} title={t('ocr.compare.benchNote')}>
            {tags.map((tag) => <span key={tag} style={chip}>{t(`ocr.compare.tag.${tag}`)}</span>)}
          </div>
        )}
        <div
          ref={(el) => { if (el) bodies.current.set(engine, el); else bodies.current.delete(engine); }}
          onScroll={() => onBodyScroll(engine)}
          style={{ flex: 1, minHeight: 120, maxHeight: 520, overflow: 'auto', fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}
        >
          {r.state === 'waiting' && <span style={{ color: 'var(--text-muted)' }}>{t('ocr.compare.waiting')}</span>}
          {r.state === 'queued' && <span style={{ color: 'var(--text-muted)' }}>{t('ocr.compare.queued')}</span>}
          {r.state === 'reading' && (
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)' }}>
              <Loader2 size={12} className="mnemo-spin" />
              {r.progress ? t('ocr.compare.reading', { done: String(r.progress.done), of: String(r.progress.of) }) : t('ocr.compare.starting')}
            </span>
          )}
          {r.state === 'error' && <span role="alert" style={{ color: 'var(--accent-danger-text)' }}>⚠ {r.error}</span>}
          {(r.state === 'done' || r.state === 'cancelled') && !page && (
            <span style={{ color: 'var(--text-muted)' }}>{r.state === 'cancelled' ? t('ocr.compare.cancelled') : t('ocr.compare.notRead')}</span>
          )}
          {page && (!page.text.trim()
            ? <span style={{ color: 'var(--text-muted)' }}>{t('ocr.testEmpty')}</span>
            : raw
              ? <div style={{ whiteSpace: 'pre-wrap', fontFamily: 'monospace', fontSize: 11 }}>{page.text}</div>
              : <OcrOutput text={page.text} />)}
        </div>
        {r.state === 'done' && r.pages.length > 0 && (
          kept === engine
            ? <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: 'var(--accent-success-text)' }}><Check size={13} /> {t('ocr.compare.kept')}</span>
            : <button type="button" onClick={() => void keep(engine)} disabled={running} style={{ ...button, alignSelf: 'flex-start', cursor: running ? 'default' : 'pointer' }}>
                <Check size={13} /> {t('ocr.compare.keep')}
              </button>
        )}
      </div>
    );
  };

  const others = kept ? installed.filter((e) => e.id !== kept && e.id !== active) : [];

  const view: CompareView = {
    t, file, running, pick, onDrop, installed, isPicked, setPicked, pagesTyped, setPagesTyped, stop, run, chosen, readPages,
    shown, setShown, raw, setRaw, preview, runs, column, others, setKept, removeButton,
  };

  return (
    <SettingsCard wide title={t('ocr.compare.title')}>
      {installed.length === 0 ? (
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('ocr.compare.none')}</div>
      ) : (
        <>
          {fileRow(view)}

          {engineTicks(view)}

          {runRow(view)}

          {file && Object.keys(runs).length > 0 && comparison(view)}

          {keepErr && <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-text)' }}>⚠ {keepErr}</div>}

          {kept && cleanUp(view)}
        </>
      )}
    </SettingsCard>
  );
}

/** An engine's output: running text as Markdown, tables as real grids. */
function OcrOutput({ text }: { text: string }) {
  const segments = useMemo(() => splitOcrTables(text), [text]);
  return (
    <div>
      {segments.map((s, i) => s.kind === 'text'
        ? <RichMarkdownRenderer key={i} text={s.text} onLinkClick={() => { /* OCR output has no links to follow */ }} />
        : (
          <table key={i} style={{ borderCollapse: 'collapse', margin: '6px 0', fontSize: 11 }}>
            <tbody>
              {s.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} style={{ border: '1px solid var(--border-subtle)', padding: '3px 6px', verticalAlign: 'top' }}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
    </div>
  );
}
