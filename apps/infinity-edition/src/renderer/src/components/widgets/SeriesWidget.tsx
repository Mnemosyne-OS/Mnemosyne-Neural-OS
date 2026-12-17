// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SeriesWidget — the Planches window (doc 211): series of pictures an agent
 * pushed, each slide with its versions.
 *
 *  - Left: the series. Centre: one slide, its versions as pills (the kept one
 *    green), or two versions side by side. Bottom: the strip of slides.
 *  - Keeping a version and printing the PDF are the person's gestures; the
 *    save dialog opens in main (the path never comes from here).
 *  - An agent push arrives as `series:changed`: the window re-reads, no poll.
 *  - Every call is under a 15 s deadline except the PDF (a dialog stays open
 *    as long as the person is choosing); each read has its three states.
 *  - Keys: ← → slide, ↑ ↓ version (a field in focus keeps its keys).
 *
 * @module widgets/SeriesWidget
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { mediaKey, withDeadline } from './review/reviewPanelModel';
import { mediaUrl } from './explorer/explorerView';
import { keptOf, neighbourOf, step, versionFile } from './series/seriesModel';
import './series/series.css';
import type { SeriesForPanel, SeriesSummary, Slide } from '../../../../shared/types/series/seriesStore';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;
type Load<T> = { state: 'reading' } | { state: 'error'; error: string } | { state: 'ready'; data: T };
type Note = { kind: 'ok' | 'error'; text: string } | null;

const errorOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function CompareIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="2.5" width="5.5" height="11" fill="none" stroke="currentColor" />
      <rect x="9" y="2.5" width="5.5" height="11" fill="none" stroke="currentColor" />
    </svg>
  );
}

/** The Planches window of the board. */
export default function SeriesWidget(props: Props) {
  const { t } = useI18n();
  const [list, setList] = useState<Load<SeriesSummary[]>>({ state: 'reading' });
  const [selected, setSelected] = useState<string | null>(null);
  const [series, setSeries] = useState<Load<SeriesForPanel>>({ state: 'reading' });
  const [slideId, setSlideId] = useState<string | null>(null);
  /** The version shown on the left (or alone), per slide; absent = the kept one. */
  const [shown, setShown] = useState<Record<string, number>>({});
  const [compare, setCompare] = useState(false);
  const [right, setRight] = useState<Record<string, number>>({});
  const [mkey, setMkey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Retired slides (absent from the last folder push) are out of the strip until asked for. */
  const [showRetired, setShowRetired] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selected;

  useEffect(() => {
    let live = true;
    void mediaKey().then((k) => { if (live) setMkey(k); });
    return () => { live = false; };
  }, []);

  const readList = useCallback(async function readListImpl() {
    try {
      const res = await withDeadline(window.mnemo.series.list());
      if (!res.success || !res.data) setList({ state: 'error', error: res.error ?? 'UNKNOWN' });
      else setList({ state: 'ready', data: res.data });
    } catch (err) {
      setList({ state: 'error', error: errorOf(err) });
    }
  }, []);

  const readSeries = useCallback(async function readSeriesImpl(id: string) {
    try {
      const res = await withDeadline(window.mnemo.series.get({ id }));
      if (selectedRef.current !== id) return;
      if (!res.success || !res.data) setSeries({ state: 'error', error: res.error ?? 'UNKNOWN' });
      else setSeries({ state: 'ready', data: res.data });
    } catch (err) {
      if (selectedRef.current === id) setSeries({ state: 'error', error: errorOf(err) });
    }
  }, []);

  useEffect(() => { void readList(); }, [readList]);

  const rows = useMemo(() => (list.state === 'ready' ? list.data : []), [list]);
  useEffect(() => {
    if (selected === null && rows[0]) setSelected(rows[0].id);
  }, [selected, rows]);

  useEffect(() => {
    if (!selected) return;
    setSeries({ state: 'reading' });
    setShown({}); setRight({}); setSlideId(null); setNote(null);
    void readSeries(selected);
  }, [selected, readSeries]);

  // An agent pushed, or another window kept a version: re-read what is on screen.
  useEffect(() => {
    const off = window.mnemo.series.onChanged((e) => {
      void readList();
      if (e.id === selectedRef.current) void readSeries(e.id);
    });
    return off;
  }, [readList, readSeries]);

  const data = series.state === 'ready' ? series.data : null;
  const { retired, order, current, slide, kept, leftN, rightN } = slideView(data, slideId, showRetired, shown, right);

  const showVersion = (side: 'left' | 'right', n: number) => {
    if (!current) return;
    (side === 'left' ? setShown : setRight)((m) => ({ ...m, [current]: n }));
  };

  const keep = async (n: number) => {
    if (!data || !slide) return;
    const latest = slide.versions[slide.versions.length - 1]?.n;
    try {
      const res = await withDeadline(window.mnemo.series.setCurrent({ id: data.id, slideId: slide.id, version: n === latest ? null : n }));
      if (res.success && res.data) { setSeries({ state: 'ready', data: res.data }); setNote(null); }
      else setNote({ kind: 'error', text: t('series.keepFailed', { error: res.error ?? 'UNKNOWN' }) });
    } catch (err) {
      setNote({ kind: 'error', text: t('series.keepFailed', { error: errorOf(err) }) });
    }
  };

  const exportPdf = async () => {
    if (!data) return;
    setBusy(true); setNote(null);
    try {
      const res = await window.mnemo.series.exportPdf({ id: data.id });
      if (!res.success || !res.data) {
        const err = res.error ?? 'UNKNOWN';
        setNote({ kind: 'error', text: err.startsWith('MISSING_VERSION')
          ? t('series.missingVersion', { detail: err.slice('MISSING_VERSION: '.length) })
          : t('series.exportFailed', { error: err }) });
      } else if (!res.data.canceled) {
        setNote({ kind: 'ok', text: t('series.exported', { pages: res.data.pages, path: res.data.path }) });
      }
    } catch (err) {
      setNote({ kind: 'error', text: t('series.exportFailed', { error: errorOf(err) }) });
    } finally {
      setBusy(false);
    }
  };

  // ← → slide, ↑ ↓ version of the left pane. A field in focus keeps its keys.
  const onKey = (e: React.KeyboardEvent) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !current || !slide || leftN === null) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      setSlideId(step(order, current, e.key === 'ArrowRight' ? 1 : -1));
      e.preventDefault();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const ns = slide.versions.map((v) => v.n);
      showVersion('left', step(ns, leftN, e.key === 'ArrowUp' ? 1 : -1));
      e.preventDefault();
    }
  };

  const img = (n: number | null, cls: string) => {
    if (!data || !slide || !current || n === null || !mkey) return <div className={`sw-img ${cls} sw-noimg lab`}>{mkey ? t('series.noImage') : ''}</div>;
    const v = slide.versions.find((x) => x.n === n);
    if (!v) return <div className={`sw-img ${cls} sw-noimg lab`}>{t('series.noImage')}</div>;
    return <img className={`sw-img ${cls}`} src={mediaUrl(versionFile(data, current, v), mkey)} alt={`${current} v${n}`} draggable={false} />;
  };

  const pills = (side: 'left' | 'right', active: number | null) => slide && (
    <div className="sw-pills" role="group">
      {slide.versions.map((v) => (
        <button
          key={v.n}
          className={`sw-pill${v.n === active ? ' on' : ''}${v.n === kept?.n ? ' kept' : ''}`}
          aria-pressed={v.n === active}
          title={v.note ? `v${v.n} · ${v.note}` : `v${v.n}`}
          onClick={() => showVersion(side, v.n)}
        >
          {t('series.version', { n: v.n })}
        </button>
      ))}
    </div>
  );

  const versionOf = (n: number | null) => (slide && n !== null ? slide.versions.find((v) => v.n === n) ?? null : null);
  const leftV = versionOf(leftN);

  return (
    <WidgetShell {...props} icon="🖼" title={t('series.title').toUpperCase()} initW={1280} initH={820} minW={480} minH={420} canMaximize>
      <div className="sw-frame">
      <div className="sw-root" tabIndex={0} onKeyDown={onKey}>
        <SeriesList list={list} rows={rows} selected={selected} setSelected={setSelected} t={t} />

        <main className="sw-main">
          {series.state === 'reading' && selected && <p className="lab sw-pad">{t('series.loading')}</p>}
          {series.state === 'error' && <p className="sw-error sw-pad" role="alert">{t('series.error', { error: series.error })}</p>}
          {data && slide && current && (
            <>
              <SeriesTop busy={busy} compare={compare} current={current} exportPdf={exportPdf} order={order} retired={retired} setCompare={setCompare} slide={slide} t={t} />
              {note && <p className={note.kind === 'error' ? 'sw-error sw-note' : 'sw-ok sw-note'} role={note.kind === 'error' ? 'alert' : 'status'}>{note.text}</p>}

              <div className={`sw-stage${compare ? ' two' : ''}`}>
                <figure className="sw-pane hud">
                  {img(leftN, 'left')}
                  <figcaption>
                    {pills('left', leftN)}
                    <SeriesLeftMeta keep={keep} kept={kept} leftN={leftN} leftV={leftV} t={t} />
                  </figcaption>
                </figure>
                {compare && (
                  <figure className="sw-pane hud">
                    {img(rightN, 'right')}
                    <figcaption>
                      {pills('right', rightN)}
                      <SeriesRightMeta keep={keep} kept={kept} rightN={rightN} t={t} versionOf={versionOf} />
                    </figcaption>
                  </figure>
                )}
              </div>

              <SeriesStrip current={current} data={data} mkey={mkey} order={order} retired={retired} setShowRetired={setShowRetired} setSlideId={setSlideId} showRetired={showRetired} t={t} />
            </>
          )}
        </main>
      </div>
      </div>
    </WidgetShell>
  );
}

/**
 * What the stage shows: the slides in the strip (retired ones only when asked),
 * the slide on screen, its kept version, and the version on each side.
 */
function slideView(data: SeriesForPanel | null, slideId: string | null, showRetired: boolean, shown: Record<string, number>, right: Record<string, number>) {
  const all = data?.order ?? [];
  const retired = data ? all.filter((id) => data.slides[id]?.retired) : [];
  const order = showRetired ? all : all.filter((id) => !retired.includes(id));
  const current = slideId && order.includes(slideId) ? slideId : order[0] ?? null;
  const slide: Slide | null = data && current ? data.slides[current] ?? null : null;
  const kept = slide ? keptOf(slide) : null;
  const leftN = slide && current ? shown[current] ?? kept?.n ?? null : null;
  const rightN = slide && current && leftN !== null ? right[current] ?? neighbourOf(slide, leftN) : null;
  return { retired, order, current, slide, kept, leftN, rightN };
}

/** The series, newest push first, and what the list is when it is not ready. */
function SeriesList({ list, rows, selected, setSelected, t }: {
  list: Load<SeriesSummary[]>;
  rows: SeriesSummary[];
  selected: string | null;
  setSelected: Dispatch<SetStateAction<string | null>>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <aside className="sw-list">
      {list.state === 'reading' && <p className="lab sw-pad">{t('series.loading')}</p>}
      {list.state === 'error' && <p className="sw-error sw-pad" role="alert">{t('series.error', { error: list.error })}</p>}
      {list.state === 'ready' && rows.length === 0 && <p className="lab sw-pad">{t('series.empty')}</p>}
      {rows.map((r) => (
        <button key={r.id} className={`sw-row hud${r.id === selected ? ' chosen' : ''}`} onClick={() => setSelected(r.id)}>
          <span className="sw-row-title">{r.title}</span>
          <span className="lab">{t('series.slides', { n: r.slides })} · {t('series.versionsCount', { n: r.versions })}</span>
          <span className="lab">{t('series.from', { who: r.askedBy })} · {new Date(r.updatedAt).toLocaleString()}</span>
        </button>
      ))}
    </aside>
  );
}

/** Where the slide sits in the strip, the compare switch and the PDF export. */
function SeriesTop({ busy, compare, current, exportPdf, order, retired, setCompare, slide, t }: {
  busy: boolean;
  compare: boolean;
  current: string;
  exportPdf: () => Promise<void>;
  order: string[];
  retired: string[];
  setCompare: Dispatch<SetStateAction<boolean>>;
  slide: Slide;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <header className="sw-top">
      <span className="lab sw-head">{slide.retired ? t('series.retiredOne') : `${String(order.indexOf(current) + 1).padStart(2, '0')} / ${String(order.length - retired.filter((id) => order.includes(id)).length).padStart(2, '0')}`} · {slide.title ?? current}</span>
      <button className={`sw-icon${compare ? ' chosen' : ''}`} aria-pressed={compare} title={compare ? t('series.compareOff') : t('series.compare')} aria-label={compare ? t('series.compareOff') : t('series.compare')} onClick={() => setCompare((c) => !c)}>
        <CompareIcon />
      </button>
      <button className="primary" disabled={busy} onClick={() => void exportPdf()}>{busy ? t('series.exporting') : t('series.exportPdf')}</button>
    </header>
  );
}

/** Under the left (or only) version: its size and date, its note, and keep or kept. */
function SeriesLeftMeta({ keep, kept, leftN, leftV, t }: {
  keep: (n: number) => Promise<void>;
  kept: ReturnType<typeof keptOf>;
  leftN: number | null;
  leftV: Slide['versions'][number] | null;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <div className="sw-meta">
      {leftV && <span className="lab">{leftV.width && leftV.height ? `${leftV.width}×${leftV.height} · ` : ''}{new Date(leftV.at).toLocaleString()}</span>}
      {leftV?.note && <span className="sw-vnote">{leftV.note}</span>}
      {leftN !== null && (leftN === kept?.n
        ? <span className="lab sw-kept">✓ {t('series.kept')}</span>
        : <button className="primary" onClick={() => void keep(leftN)}>{t('series.keep')}</button>)}
    </div>
  );
}

/** Under the compared version: its note, and keep or kept. */
function SeriesRightMeta({ keep, kept, rightN, t, versionOf }: {
  keep: (n: number) => Promise<void>;
  kept: ReturnType<typeof keptOf>;
  rightN: number | null;
  t: ReturnType<typeof useI18n>['t'];
  versionOf: (n: number | null) => Slide['versions'][number] | null;
}) {
  return (
    <div className="sw-meta">
      {rightN !== null && versionOf(rightN)?.note && <span className="sw-vnote">{versionOf(rightN)?.note}</span>}
      {rightN !== null && (rightN === kept?.n
        ? <span className="lab sw-kept">✓ {t('series.kept')}</span>
        : <button className="primary" onClick={() => void keep(rightN)}>{t('series.keep')}</button>)}
    </div>
  );
}

/** The strip of slides, each on its kept version, and the switch for the retired ones. */
function SeriesStrip({ current, data, mkey, order, retired, setShowRetired, setSlideId, showRetired, t }: {
  current: string;
  data: SeriesForPanel;
  mkey: string | null;
  order: string[];
  retired: string[];
  setShowRetired: Dispatch<SetStateAction<boolean>>;
  setSlideId: Dispatch<SetStateAction<string | null>>;
  showRetired: boolean;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <nav className="sw-strip" aria-label={t('series.title')}>
      {order.map((id, i) => {
        const s = data.slides[id];
        const k = s ? keptOf(s) : null;
        return (
          <button key={id} className={`sw-thumb${id === current ? ' chosen' : ''}${s?.retired ? ' retired' : ''}`} onClick={() => setSlideId(id)} title={s?.title ?? id}>
            {k && mkey ? <img src={mediaUrl(versionFile(data, id, k), mkey)} alt="" draggable={false} /> : <span className="sw-noimg" />}
            <span className="lab">{s?.retired ? t('series.retiredOne') : String(i + 1).padStart(2, '0')} · v{k?.n ?? '?'}{s && s.versions.length > 1 ? ` / ${s.versions.length}` : ''}</span>
          </button>
        );
      })}
      {retired.length > 0 && (
        <button className={`sw-retired-toggle${showRetired ? ' chosen' : ''}`} aria-pressed={showRetired} onClick={() => setShowRetired((v) => !v)}>
          {t('series.retired', { n: retired.length })}
        </button>
      )}
    </nav>
  );
}
