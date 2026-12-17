// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DataWidget — a window drawn from a SPEC (doc 130 lot 1).
 *
 * The window never sees a path and never reads a file: it hands its spec to
 * main (`dataWidget:read`), which checks it, reads the declared folder and
 * returns a view model. This component only draws that model.
 *
 * 🎭 What it refuses to blur, each one a way a table lies otherwise:
 *  - an empty folder, a folder where nothing matches, and a folder where
 *    nothing could be read are three different sentences;
 *  - a cut list says "N shown of M";
 *  - files set aside are COUNTED under the view, with their reasons on hover;
 *  - an absent value is "—", never 0 and never an empty cell;
 *  - an error shows its raw code next to the sentence (a code with no known
 *    sentence still shows, alone).
 *
 * States: loading, error, data (CLAUDE rule 11). One read per open and per
 * press of "refresh"; a read that lands after the window closed is dropped.
 *
 * @module widgets/DataWidget
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import WidgetShell from './WidgetShell';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useI18n } from '../../i18n/useI18n';
import { DATA_WIDGET_KNOWN_CODES, dataWidgetDefaultSize, dataWidgetErrorCode, dataWidgetTitle } from '../../lib/dataWidgetDeepLink';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import type { DataWidgetReadData } from '../../../../shared/types/widgets/dataWidget/dataWidgetRead';
import type { Scalar } from '../../../../shared/types/widgets/dataWidget/dataWidgetRecords';
import { KpiTile, MeasuredBars, SeriesChart } from './dataWidget/DashboardViews';
import { DataPanel, SpecEditor } from './dataWidget/DataWidgetAtelier';
import { SaveTemplatePanel } from './dataWidget/SaveTemplatePanel';

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
  spec: unknown;
  /** The size the layout row holds (the grid cell of a batch); absent = the view's default. */
  initW?: number;
  initH?: number;
}

type State =
  | { kind: 'loading' }
  | { kind: 'error'; error: string }
  | { kind: 'data'; data: DataWidgetReadData };

/** Rule 9: the host has its own 15 s deadline; this one covers a bridge that never answers at all. */
const BRIDGE_DEADLINE_MS = 20_000;
/**
 * The folder is read again on its own this often, while the window is open:
 * a till export dropped in the folder shows up without a click. Quietly — the
 * numbers on screen stay until the new ones arrive, and a failed re-read is
 * SAID under them instead of replacing them with an error.
 */
const REFRESH_MS = 60_000;


function cell(v: Scalar | undefined): string {
  if (v === undefined) return '—';
  if (typeof v === 'boolean') return v ? '✓' : '✗';
  return String(v);
}

function DataView({ data, refreshError }: { data: DataWidgetReadData; refreshError: string | null }) {
  const { t } = useI18n();
  const m = data.model;
  const skippedTitle = m.skipped.map((s) => `${s.file}: ${t(`dataWidget.reason.${s.reason}`)}${s.detail ? ` (${s.detail})` : ''}`).join('\n');

  let body;
  if (m.readable === 0 && m.skipped.length === 0) {
    // Records one level down are not « nothing »: name where they may be.
    body = <p style={{ color: 'var(--text-muted)' }}>{(data.subfolderCount ?? 0) > 0
      ? t('dataWidget.emptyFolderWithSubs', { names: (data.subfolders ?? []).join(', '), count: data.subfolderCount })
      : t('dataWidget.emptyFolder')}</p>;
  } else if (m.readable === 0) {
    body = <p style={{ color: 'var(--accent-danger)' }}>{t('dataWidget.allUnreadable')}</p>;
  } else if (m.view === 'counter') {
    body = (
      <div style={{ textAlign: 'center', padding: '24px 0' }}>
        <div data-testid="data-widget-count" style={{ fontSize: 56, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1 }}>{m.count}</div>
        <div style={{ color: 'var(--text-muted)', marginTop: 8 }}>{t('dataWidget.counterOf', { readable: m.readable })}</div>
      </div>
    );
  } else if (m.view === 'kpi') {
    body = <KpiTile m={m} />;
  } else if (m.view === 'timeseries') {
    body = <SeriesChart m={m} />;
  } else if (m.total === 0) {
    body = <p style={{ color: 'var(--text-muted)' }}>{t('dataWidget.noMatch')}</p>;
  } else if (m.view === 'bars') {
    body = <MeasuredBars m={m} />;
  } else if (m.view === 'list') {
    const [first, ...rest] = m.fields;
    body = (
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {m.rows.map((r) => (
          <li key={r.file} style={{ padding: '6px 0', borderBottom: '1px solid var(--border-subtle)' }}>
            <div style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{first ? cell(r.values[first]) : r.file}</div>
            {rest.length > 0 && (
              <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{rest.map((f) => `${f}: ${cell(r.values[f])}`).join(' · ')}</div>
            )}
          </li>
        ))}
      </ul>
    );
  } else {
    body = (
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr>{m.fields.map((f) => <th key={f} style={{ textAlign: 'left', padding: '4px 6px', color: 'var(--text-muted)', borderBottom: '1px solid var(--border-subtle)' }}>{f}</th>)}</tr>
        </thead>
        <tbody>
          {m.rows.map((r) => (
            <tr key={r.file}>
              {m.fields.map((f) => (
                <td key={f} style={{ padding: '4px 6px', borderBottom: '1px solid var(--border-subtle)', color: r.values[f] === undefined ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                  {cell(r.values[f])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <>
      <div style={{ flex: 1, overflow: 'auto', padding: 12 }}>{body}</div>
      <footer style={{ padding: '6px 12px', borderTop: '1px solid var(--border-subtle)', fontSize: 11, color: 'var(--text-muted)', display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {(m.view === 'table' || m.view === 'list') && m.total > 0 && (
          <span>{m.shown < m.total ? t('dataWidget.shownOf', { shown: m.shown, total: m.total }) : t('dataWidget.rows', { total: m.total })}</span>
        )}
        {m.skipped.length > 0 && <span title={skippedTitle} style={{ color: 'var(--accent-danger)' }}>{t('dataWidget.skipped', { count: m.skipped.length })}</span>}
        {data.filesNotRead > 0 && <span style={{ color: 'var(--accent-danger)' }}>{t('dataWidget.notRead', { count: data.filesNotRead })}</span>}
        {data.outside > 0 && <span style={{ color: 'var(--accent-danger)' }}>{t('dataWidget.outside', { count: data.outside })}</span>}
        {m.rowsNotRead > 0 && <span style={{ color: 'var(--accent-danger)' }}>{t('dataWidget.rowsNotRead', { count: m.rowsNotRead })}</span>}
        {(m.view === 'kpi' || m.view === 'timeseries' || m.view === 'bars') && m.unmeasured > 0 && (
          <span style={{ color: 'var(--accent-danger)' }}>{t('dataWidget.unmeasured', { count: m.unmeasured })}</span>
        )}
        {(m.view === 'kpi' || m.view === 'timeseries') && m.undated > 0 && (
          <span style={{ color: 'var(--accent-danger)' }}>{t('dataWidget.undated', { count: m.undated })}</span>
        )}
        {m.view === 'timeseries' && m.outOfRange > 0 && <span>{t('dataWidget.outOfRange', { count: m.outOfRange })}</span>}
        {m.warnings.map((w, i) => (
          // A date order borrowed from a sibling file, or a total line left out, is
          // a reading the app made FOR the person: said, in a neutral colour.
          <span key={`w${i}`} style={{ color: w.reason === 'dates-from-folder' || w.reason === 'total-row' ? 'var(--text-muted)' : 'var(--accent-danger)' }}>
            {w.reason === 'dates-from-folder' ? t(w.order === 'dmy' ? 'dataWidget.warning.datesFromFolderDmy' : 'dataWidget.warning.datesFromFolderMdy', { column: w.column, file: w.file, from: w.from })
              : w.reason === 'total-row' ? t('dataWidget.warning.totalRow', { file: w.file, line: w.line })
              : w.reason === 'ambiguous-dates' ? t('dataWidget.warning.ambiguousDates', { column: w.column, file: w.file })
              : w.reason === 'ambiguous-numbers' ? t('dataWidget.warning.ambiguousNumbers', { column: w.column, file: w.file, count: w.count })
                : w.reason === 'mojibake' ? t('dataWidget.warning.mojibake', { file: w.file })
                  : t('dataWidget.warning.noHeader', { file: w.file })}
          </span>
        ))}
        {(data.ignoredKeys ?? []).length > 0 && (
          <span style={{ color: 'var(--text-muted)' }}>{t('dataWidget.ignoredKeys', { keys: data.ignoredKeys.join(', '), view: m.view })}</span>
        )}
        {refreshError && <span style={{ color: 'var(--accent-danger)' }}>{t('dataWidget.refreshFailed', { error: refreshError })}</span>}
        <span title={data.dir}>{t('dataWidget.readAt', { time: new Date(data.readAt).toLocaleTimeString() })}</span>
      </footer>
    </>
  );
}

function PreviewBody({ spec }: { spec: unknown }) {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const aliveRef = useRef(true);
  /** True when the next read is the quiet timer's, not a human's. */
  const silentRef = useRef(false);

  useEffect(() => {
    // Re-armed on every run: a cleanup is not only an unmount (aliveRefDrift).
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  useEffect(() => {
    const id = setInterval(() => { silentRef.current = true; setAttempt((n) => n + 1); }, REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let settled = false;
    const silent = silentRef.current;
    silentRef.current = false;
    // A human's read shows the loading state; the timer's keeps the numbers on screen.
    if (!silent) setState({ kind: 'loading' });
    const fail = (error: string) => {
      if (!aliveRef.current) return;
      if (silent) {
        setRefreshError(error);
        // Already showing an error: the newest one replaces it. The footer that
        // carries refreshError only exists in the data state, so an error screen
        // kept saying the first cause forever (verification pass 05/10).
        setState((prev) => (prev.kind === 'error' ? { kind: 'error', error } : prev));
      } else setState({ kind: 'error', error });
    };
    const timer = setTimeout(() => { if (!settled) fail('BRIDGE_TIMEOUT'); }, BRIDGE_DEADLINE_MS);
    window.mnemo.dataWidget.read(spec).then(
      (r) => {
        settled = true;
        if (!aliveRef.current) return;
        if (r.success) { setState({ kind: 'data', data: r.data }); setRefreshError(null); }
        else fail(r.error);
      },
      (err: unknown) => {
        settled = true;
        console.error('[DataWidget] read failed:', err);
        fail(err instanceof Error ? err.message : String(err));
      },
    );
    return () => { settled = true; clearTimeout(timer); };
  }, [spec, attempt]);

  const refresh = useCallback(() => setAttempt((n) => n + 1), []);

  if (state.kind === 'loading') {
    return <p style={{ padding: 12, color: 'var(--text-muted)' }}>{t('dataWidget.loading')}</p>;
  }
  if (state.kind === 'error') {
    const code = dataWidgetErrorCode(state.error);
    const known = (DATA_WIDGET_KNOWN_CODES as readonly string[]).includes(code);
    return (
      <div role="alert" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <strong style={{ color: 'var(--accent-danger)' }}>{t('dataWidget.errorTitle')}</strong>
        {known && <span style={{ color: 'var(--text-primary)' }}>{t(`dataWidget.error.${code}`)}</span>}
        <code style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'pre-wrap' }}>{state.error}</code>
        <button type="button" onClick={refresh} style={{ alignSelf: 'flex-start' }}>{t('dataWidget.retry')}</button>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '4px 8px' }}>
        <button type="button" onClick={refresh} aria-label={t('dataWidget.refresh')} title={t('dataWidget.refresh')}>↻</button>
      </div>
      <DataView data={state.data} refreshError={refreshError} />
    </div>
  );
}

type Side = 'preview' | 'spec' | 'data' | 'template';
const SIDES: readonly Side[] = ['preview', 'spec', 'data', 'template'];

/**
 * The window's two faces (doc 131 lot 1): the preview it draws, and its back —
 * the spec (editable, applied only once main accepts it) and the data it reads.
 * The tabs are there in the error state too: a broken spec is fixed from here.
 */
function DataWidgetBody({ id, spec }: { id: string; spec: unknown }) {
  const { t } = useI18n();
  const [side, setSide] = useState<Side>('preview');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div role="tablist" style={{ display: 'flex', gap: 2, padding: '4px 8px 0', borderBottom: '1px solid var(--border-subtle)' }}>
        {SIDES.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={side === s}
            onClick={() => setSide(s)}
            style={{
              fontSize: 11, padding: '3px 10px', border: 'none', borderBottom: side === s ? '2px solid var(--accent)' : '2px solid transparent',
              background: 'transparent', color: side === s ? 'var(--text-primary)' : 'var(--text-muted)', cursor: 'pointer',
            }}
          >
            {t(`dataWidget.atelier.tab.${s}`)}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        {side === 'preview' && <PreviewBody spec={spec} />}
        {side === 'spec' && <SpecEditor id={id} spec={spec} onApplied={() => setSide('preview')} />}
        {side === 'data' && <DataPanel spec={spec} />}
        {side === 'template' && <SaveTemplatePanel spec={spec} />}
      </div>
    </div>
  );
}

export default function DataWidget({ spec, initW, initH, ...props }: Props) {
  const { t } = useI18n();
  const title = dataWidgetTitle(spec) ?? t('dataWidget.untitled');
  return (
    <WidgetShell
      {...props}
      icon="📊"
      title={title}
      initW={initW ?? dataWidgetDefaultSize(spec).w}
      initH={initH ?? dataWidgetDefaultSize(spec).h}
      minW={220}
      minH={150}
      canMaximize={true}
      canResize={true}
      opaque
    >
      <ErrorBoundary fallbackLabel={title}>
        <DataWidgetBody id={props.id} spec={spec} />
      </ErrorBoundary>
    </WidgetShell>
  );
}
