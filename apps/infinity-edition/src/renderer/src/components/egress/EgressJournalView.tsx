// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EgressJournalView — the network journal on the person's own screen (doc 284
 * §3.2, §12.4): what the app sent, sorted into what no declared reason
 * explains, the addresses chosen here, what the strict mode refused, and the
 * lines themselves.
 *
 * One view for two places: Settings › Governance › Diagnostic port, and the
 * « Network » panel of the Journaux. It owns no scroll: the place that mounts
 * it has one already (style-cartouche §10).
 *
 * It reads through `egress:read`, which does not depend on the port's switch:
 * the switch governs what agents read, this is the person reading.
 *
 * @module components/egress/EgressJournalView
 */
import { useMemo, useState } from 'react';
import { ArrowLeft, FileText, RefreshCw } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { totalBytes } from '../../lib/diagnosticsFormat';
import {
  EGRESS_FILTERS, EGRESS_WINDOWS, bodyKept, filterCounts, hostsOf, lineOutcome, newestFirst,
  type EgressFilter, type EgressHost, type EgressLine,
} from '../../lib/egressView';
import type { EgressJournal } from '../../hooks/useEgressJournal';
import './egress.css';

type Translate = ReturnType<typeof useI18n>['t'];
type KeptBody = NonNullable<Awaited<ReturnType<typeof window.mnemo.egress.body>>['data']>;

type BodyView =
  | { kind: 'loading'; sha256: string }
  | { kind: 'error'; sha256: string; error: string }
  | { kind: 'read'; body: KeptBody };

const WINDOW_KEY: Record<(typeof EGRESS_WINDOWS)[number], string> = { 60: 'h1', 1440: 'h24', 10080: 'd7' };

function when(iso: string, wide: boolean): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return wide
    ? d.toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleTimeString();
}

function Outcome({ line, t }: { line: EgressLine; t: Translate }): JSX.Element {
  const o = lineOutcome(line);
  if (o.kind === 'blocked') return <span className="ej-out" data-tone="danger">{t('egressPort.journal.blocked')}</span>;
  if (o.kind === 'status') return <span className="ej-out" data-tone={o.status >= 400 ? 'warn' : undefined}>{o.status}</span>;
  if (o.kind === 'error') return <span className="ej-out" data-tone="warn">{o.error}</span>;
  return <span className="ej-out" data-tone="muted">—</span>;
}

function LineRow({ line, wide, kept, onBody, t }: {
  line: EgressLine; wide: boolean; kept: boolean; onBody: (sha256: string) => void; t: Translate;
}): JSX.Element {
  return (
    <li className="ej-row" data-finding={(line.reason === null && !line.blocked) || undefined} data-testid="egress-line">
      <span className="ej-time">{when(line.at, wide)}</span>
      <span className="ej-method">{line.method}</span>
      <span className="ej-where">
        <span className="ej-host">{line.host}</span>
        <span className="ej-path">{line.path}{line.count && line.count > 1 ? ` ×${line.count}` : ''}</span>
      </span>
      <Outcome line={line} t={t} />
      <span className="ej-why">
        {line.reason ?? t('egressPort.journal.noReason')}
        {line.origin ? <span className="ej-origin">{line.origin}</span> : null}
      </span>
      <span className="ej-via">{line.via}</span>
      <span className="ej-bytes">
        {line.sentBytes != null ? `↑ ${totalBytes(line.sentBytes)}` : ''}
        {line.receivedBytes != null ? ` ↓ ${totalBytes(line.receivedBytes)}` : ''}
      </span>
      {kept && line.bodySha256 ? (
        <button
          type="button" className="ej-icon-btn" data-testid="egress-line-body"
          title={t('egressPort.journal.body')} aria-label={t('egressPort.journal.body')}
          onClick={() => onBody(line.bodySha256 as string)}
        >
          <FileText size={16} aria-hidden="true" />
        </button>
      ) : <span aria-hidden="true" />}
    </li>
  );
}

function HostRow({ host, wide, t }: { host: EgressHost; wide: boolean; t: Translate }): JSX.Element {
  return (
    <li className="ej-hostrow" data-testid="egress-host">
      <span className="ej-host">{host.host}</span>
      <span className="ej-count">{t('egressPort.journal.requests', { n: host.count })}</span>
      <span className="ej-via">{host.via.join(' · ')}</span>
      <span className="ej-origin">{host.origins.join(' · ')}</span>
      <span className="ej-bytes">↑ {totalBytes(host.sentBytes)} ↓ {totalBytes(host.receivedBytes)}</span>
      <span className="ej-time">{when(host.lastAt, wide)}</span>
      <span className="ej-paths">{host.paths.join(' · ')}</span>
    </li>
  );
}

/** One kept body, in place of the list, with a way back. */
function BodyPanel({ view, onBack, t }: { view: BodyView; onBack: () => void; t: Translate }): JSX.Element {
  return (
    <div className="ej-bodyview" data-testid="egress-body">
      <div className="ej-bar">
        <button type="button" className="ej-icon-btn" onClick={onBack} title={t('egressPort.journal.back')} aria-label={t('egressPort.journal.back')}>
          <ArrowLeft size={16} aria-hidden="true" />
        </button>
        <span className="ej-fact ej-mono">{view.kind === 'read' ? view.body.sha256.slice(0, 16) : view.sha256.slice(0, 16)}</span>
        {view.kind === 'read' && <span className="ej-fact">{totalBytes(view.body.bytes)}</span>}
      </div>
      {view.kind === 'loading' && <p className="ej-note">{t('egressPort.journal.loading')}</p>}
      {view.kind === 'error' && (
        <p className="ej-note" data-tone="danger" role="alert">
          {view.error === 'NOT_KEPT' ? t('egressPort.err.NOT_KEPT') : <>{t('egressPort.journal.error')} <code>{view.error}</code></>}
        </p>
      )}
      {view.kind === 'read' && view.body.text === null && (
        <p className="ej-note">{t('egressPort.journal.bodyBinary', { size: totalBytes(view.body.bytes) })}</p>
      )}
      {view.kind === 'read' && view.body.text !== null && (
        <>
          <pre className="ej-pre">{view.body.text}</pre>
          {view.body.truncated && <p className="ej-note">{t('egressPort.journal.bodyTruncated')}</p>}
        </>
      )}
    </div>
  );
}

/** The journal view. `journal` is the read its parent holds (`useEgressJournal`), so a parent can show other parts of the same read. */
export default function EgressJournalView({ journal }: { journal: EgressJournal }): JSX.Element {
  const { t } = useI18n();
  const { state, minutes, setMinutes, refresh, reading } = journal;
  const [filter, setFilter] = useState<EgressFilter>('all');
  const [body, setBody] = useState<BodyView | null>(null);
  const wide = minutes > 60;

  const data = state.kind === 'ready' ? state.data : null;
  const counts = useMemo(() => (data ? filterCounts(data) : null), [data]);
  const kept = useMemo(() => new Set(data?.keptBodies ?? []), [data]);
  const lines = useMemo(() => (data ? newestFirst(data.overview.entries) : []), [data]);

  const openBody = (sha256: string): void => {
    setBody({ kind: 'loading', sha256 });
    withIpcTimeout(window.mnemo.egress.body({ sha256 }), 'egress.body')
      .then((r) => {
        if (r?.success && r.data) setBody({ kind: 'read', body: r.data });
        else setBody({ kind: 'error', sha256, error: r?.error ?? 'UNREADABLE' });
      })
      .catch((err: unknown) => setBody({ kind: 'error', sha256, error: err instanceof Error ? err.message : String(err) }));
  };

  return (
    <section className="ej-view" data-testid="egress-journal">
      <div className="ej-bar">
        <span className="ej-seg" role="group" aria-label={t('egressPort.journal.window')}>
          {EGRESS_WINDOWS.map((m) => (
            <button
              key={m} type="button" className="ej-chip" data-chosen={minutes === m || undefined} aria-pressed={minutes === m}
              data-testid={`egress-window-${m}`}
              onClick={() => { setBody(null); setMinutes(m); }}
            >
              {t(`egressPort.journal.window_${WINDOW_KEY[m]}`)}
            </button>
          ))}
        </span>
        {data && (
          <span className="ej-fact" data-testid="egress-total">
            {t('egressPort.journal.lines', { n: data.overview.total })}
            {data.overview.truncated ? ` · ${t('egressPort.journal.truncated')}` : ''}
            {/* The count is of the window; the list holds its most recent lines only. */}
            {data.overview.entries.length < data.overview.total ? ` · ${t('egressPort.journal.shown', { n: data.overview.entries.length })}` : ''}
            {data.overview.skipped > 0 ? ` · ${t('egressPort.journal.skipped', { n: data.overview.skipped })}` : ''}
          </span>
        )}
        <button
          type="button" className="ej-icon-btn ej-refresh" disabled={reading} data-busy={reading || undefined}
          title={t('egressPort.journal.refresh')} aria-label={t('egressPort.journal.refresh')}
          onClick={refresh} data-testid="egress-refresh"
        >
          <RefreshCw size={16} aria-hidden="true" />
        </button>
      </div>

      {state.kind === 'loading' && <p className="ej-note">{t('egressPort.journal.loading')}</p>}
      {state.kind === 'error' && (
        <p className="ej-note" data-tone="danger" role="alert" data-testid="egress-journal-error">
          {t('egressPort.journal.error')} <code>{state.error}</code>
        </p>
      )}
      {state.kind === 'ready' && state.staleError && (
        <p className="ej-note" data-tone="danger" role="alert" data-testid="egress-journal-stale">
          {t('egressPort.journal.stale')} <code>{state.staleError}</code>
        </p>
      )}

      {data && counts && (
        <>
          <div className="ej-filters" role="group">
            {EGRESS_FILTERS.filter((f) => f !== 'founder' || counts.founder > 0).map((f) => (
              <button
                key={f} type="button" className="ej-chip" data-chosen={filter === f || undefined} aria-pressed={filter === f}
                data-alert={(f === 'unexpected' || f === 'blocked') && counts[f] > 0 ? f : undefined}
                data-testid={`egress-filter-${f}`}
                onClick={() => { setBody(null); setFilter(f); }}
              >
                {t(`egressPort.journal.filter_${f}`)}
                <b>{counts[f]}</b>
              </button>
            ))}
          </div>

          {body ? (
            <BodyPanel view={body} onBack={() => setBody(null)} t={t} />
          ) : filter === 'all' ? (
            lines.length === 0
              ? <p className="ej-note" data-testid="egress-empty">{t('egressPort.journal.empty_all')}</p>
              : (
                <ul className="ej-list">
                  {lines.map((line, i) => (
                    <LineRow key={`${line.at}|${line.host}|${i}`} line={line} wide={wide} kept={bodyKept(line, kept)} onBody={openBody} t={t} />
                  ))}
                </ul>
              )
          ) : (
            hostsOf(data, filter).length === 0
              ? <p className="ej-note" data-testid="egress-empty">{t(`egressPort.journal.empty_${filter}`)}</p>
              : (
                <ul className="ej-list">
                  {hostsOf(data, filter).map((h) => <HostRow key={h.host} host={h} wide={wide} t={t} />)}
                </ul>
              )
          )}
        </>
      )}
    </section>
  );
}
