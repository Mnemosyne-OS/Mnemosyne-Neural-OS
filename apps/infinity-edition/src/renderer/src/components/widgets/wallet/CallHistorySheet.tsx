// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CallHistorySheet — what every call cost, opened by pressing the costs card
 * of the distant wallet.
 *
 * The far view says two numbers (last call, today). Pressing them asks the
 * obvious next question — "made of what?" — so the sheet answers with one bar
 * per call and one row per call, from the same journal and the same per-call
 * rule (`callHistoryModel` → `lastCallFigure`).
 *
 * Over the whole app, never inside the window: the distant wallet is painted at
 * the board's zoom, and a list of rows rendered in there is unreadable at the
 * very distance that made someone press it (doc 59 §6.7).
 *
 * 🎭 A cost that cannot be said is a dashed marker in the chart and "—" in the
 * list, never a zero bar: a zero claims the call was free.
 *
 * @module widgets/wallet/CallHistorySheet
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import { figureText } from './walletFarFigures';
import {
  chartBars, groupByDay, routeTotals, toCallPoints, totalFigure, totalOf,
  type CallPoint, type CallTotal, type JournalEntry,
} from './callHistoryModel';

/** How many journal rows the sheet asks for. */
const HISTORY_LIMIT = 500;
/** Rule 9: an IPC that never answers must not hold the sheet on "loading". */
const READ_TIMEOUT_MS = 15_000;

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; points: CallPoint[] };

interface Props {
  onClose: () => void;
}

export function CallHistorySheet({ onClose }: Props) {
  const { t } = useI18n();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  /** The bar under the pointer, echoed above the chart. */
  const [hovered, setHovered] = useState<CallPoint | null>(null);

  useEffect(function loadCallHistory() {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('TIMEOUT')), READ_TIMEOUT_MS);
    });
    Promise.race([window.mnemo.model.getCallLog(HISTORY_LIMIT), timeout])
      .then(res => {
        if (cancelled) return;
        if (!res?.success || !res.data) {
          setLoad({ state: 'error', message: res?.error ?? t('wallet.history.error') });
          return;
        }
        setLoad({ state: 'ready', points: toCallPoints(res.data.entries as JournalEntry[]) });
      })
      .catch(err => {
        if (cancelled) return;
        console.error('[CallHistorySheet] call journal read failed:', err);
        setLoad({ state: 'error', message: err instanceof Error ? err.message : String(err) });
      })
      .finally(() => { if (timer) clearTimeout(timer); });
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [t]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const allPoints = useMemo(() => (load.state === 'ready' ? load.points : []), [load]);
  /** Routes present in the journal: the filter only offers what exists. */
  const presentRoutes = useMemo(() => routeTotals(allPoints).map(r => r.route), [allPoints]);
  /** 'all', or one route: the chart, the total and the days all follow it. */
  const [routeFilter, setRouteFilter] = useState<'all' | CallPoint['route']>('all');
  const points = useMemo(
    () => (routeFilter === 'all' ? allPoints : allPoints.filter(p => p.route === routeFilter)),
    [allPoints, routeFilter],
  );
  const bars = useMemo(() => chartBars(points), [points]);
  const total = useMemo(() => totalOf(points), [points]);
  const days = useMemo(() => groupByDay(points), [points]);
  /**
   * Days the person unfolded. `null` = nobody touched a fold yet, so the
   * newest day opens on its own and the older ones stay one line each.
   */
  const [openDays, setOpenDays] = useState<Set<string> | null>(null);
  const isOpen = (key: string) => (openDays ? openDays.has(key) : key === days[0]?.key);
  const toggleDay = (key: string) => {
    const next = new Set(openDays ?? (days[0] ? [days[0].key] : []));
    if (next.has(key)) next.delete(key); else next.add(key);
    setOpenDays(next);
  };

  /**
   * A total said in words. A floor reads "at least $X", never "≥ $X" glued
   * after a call count, which nobody could parse (field report 2026-10-04).
   */
  const totalText = (tot: CallTotal, floorKey: string, exactKey: string, n: number) => {
    const fig = totalFigure(tot);
    if (fig.kind === 'value' && fig.partial) {
      return t(floorKey, { n, total: figureText({ ...fig, partial: false }) });
    }
    return t(exactKey, { n, total: figureText(fig) });
  };

  const routeLabel = (route: CallPoint['route']) => t(`wallet.history.routes.${route}`);

  return createPortal(
    <div
      onClick={onClose}
      data-testid="call-history-sheet"
      style={{
        position: 'fixed', inset: 0, zIndex: 13700,
        background: 'color-mix(in srgb, var(--bg-void, #000) 45%, transparent)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        role="dialog"
        aria-label={t('wallet.history.title')}
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(640px, 94vw)', maxHeight: '86vh',
          display: 'flex', flexDirection: 'column', gap: 16,
          padding: 24, borderRadius: 12, boxSizing: 'border-box',
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-panel)',
          boxShadow: 'var(--shadow-widget)',
          fontFamily: 'var(--font-family)',
          color: 'var(--text-primary)',
        }}
      >
        {/* ── Header: the title, the total, and a way out ─────────────────── */}
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
          <span style={labelStyle}>{t('wallet.history.title')}</span>
          {load.state === 'ready' && points.length > 0 && (
            <span style={{ ...monoStyle, fontSize: 13, color: 'var(--text-secondary)' }}>
              {totalText(total, 'wallet.history.summaryFloor', 'wallet.history.summary', points.length)}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('wallet.history.close')}
            title={t('wallet.history.close')}
            style={{
              marginLeft: 'auto', background: 'none', border: 'none',
              color: 'var(--text-muted)', cursor: 'pointer', fontSize: 14, padding: 4,
            }}
          >
            ✕
          </button>
        </div>

        {load.state === 'loading' && (
          <p style={noteStyle}>{t('wallet.history.loading')}</p>
        )}
        {load.state === 'error' && (
          <p style={{ ...noteStyle, color: 'var(--accent-error-text)' }}>
            {t('wallet.history.error')} ({load.message})
          </p>
        )}
        {load.state === 'ready' && points.length === 0 && (
          <p style={noteStyle}>{t('wallet.history.empty')}</p>
        )}

        {load.state === 'ready' && points.length > 0 && (
          <>
            {/* ── Route filter: shown only when there is more than one ─────── */}
            {presentRoutes.length > 1 && (
              <div role="group" aria-label={t('wallet.history.route')} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['all', ...presentRoutes] as const).map(r => {
                  const active = routeFilter === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={active}
                      data-testid={`route-filter-${r}`}
                      onClick={() => { setRouteFilter(r); setHovered(null); }}
                      style={{
                        padding: '3px 10px', borderRadius: 999, fontSize: 11, cursor: 'pointer',
                        fontFamily: 'inherit',
                        border: `1px solid ${active ? 'var(--border-active)' : 'var(--border-subtle)'}`,
                        background: active ? 'var(--bg-surface)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                      }}
                    >
                      {r === 'all' ? t('wallet.history.allRoutes') : routeLabel(r)}
                    </button>
                  );
                })}
              </div>
            )}

            {/* ── The chart: one bar per call, oldest on the left ──────────── */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ ...monoStyle, fontSize: 11, color: 'var(--text-muted)', minHeight: 14 }}>
                {hovered
                  ? `${new Date(hovered.ts).toLocaleString()} · ${hovered.model} · ${figureText(hovered.cost)}`
                  : t('wallet.history.chartHint', { n: bars.length })}
              </div>
              <div
                data-testid="call-history-chart"
                style={{
                  display: 'flex', alignItems: 'flex-end', gap: 2,
                  height: 120, padding: '0 0 1px',
                  borderBottom: '1px solid var(--border-subtle)',
                }}
                onMouseLeave={() => setHovered(null)}
              >
                {bars.map((b, i) => (
                  <div
                    key={`${b.point.ts}-${i}`}
                    data-testid={b.height === null ? 'bar-unknown' : 'bar'}
                    onMouseEnter={() => setHovered(b.point)}
                    title={`${b.point.model} · ${figureText(b.point.cost)}`}
                    style={{
                      flex: '1 1 0', minWidth: 2, maxWidth: 18,
                      height: '100%', display: 'flex', alignItems: 'flex-end',
                      cursor: 'default',
                    }}
                  >
                    {b.height === null ? (
                      // Unknown: a dashed outline standing where a bar would be,
                      // so it reads as "not measured", never as "cheap".
                      <div style={{
                        width: '100%', height: '30%', boxSizing: 'border-box',
                        border: '1px dashed var(--text-muted)', borderRadius: 2,
                      }} />
                    ) : (
                      <div style={{
                        width: '100%',
                        // A priced call keeps a 1px sliver so it stays hoverable;
                        // a measured zero (local) is exactly that sliver.
                        height: `max(1px, ${Math.round(b.height * 100)}%)`,
                        borderRadius: 2,
                        background: hovered === b.point
                          ? 'var(--text-primary)'
                          : b.point.ok ? 'var(--accent-success-text)' : 'var(--accent-error-text)',
                      }} />
                    )}
                  </div>
                ))}
              </div>
              {total.unknownCalls > 0 && (
                <p style={noteStyle}>{t('wallet.history.unknownNote', { n: total.unknownCalls })}</p>
              )}
            </div>

            {/* ── The list: every call the journal returned, folded by day ──── */}
            <div style={{ overflowY: 'auto', minHeight: 0, flex: '1 1 auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <thead>
                  <tr style={{ textAlign: 'left' }}>
                    <th style={{ ...headStyle, width: '24%' }}>{t('wallet.history.when')}</th>
                    <th style={{ ...headStyle, width: '32%' }}>{t('wallet.history.model')}</th>
                    <th style={{ ...headStyle, width: '16%' }}>{t('wallet.history.route')}</th>
                    <th style={{ ...headStyle, width: '14%', textAlign: 'right' }}>{t('wallet.history.tokens')}</th>
                    <th style={{ ...headStyle, width: '14%', textAlign: 'right' }}>{t('wallet.history.cost')}</th>
                  </tr>
                </thead>
                {days.map(day => {
                  const open = isOpen(day.key);
                  return (
                    <tbody key={day.key} data-testid="call-history-day">
                      <tr style={{ borderTop: '1px solid var(--border-subtle)' }}>
                        <td colSpan={5} style={{ padding: 0 }}>
                          <button
                            type="button"
                            aria-expanded={open}
                            onClick={() => toggleDay(day.key)}
                            style={{
                              width: '100%', display: 'flex', alignItems: 'baseline', gap: 12,
                              padding: '8px', background: 'none', border: 'none', cursor: 'pointer',
                              color: 'var(--text-primary)', fontFamily: 'inherit', fontSize: 12, textAlign: 'left',
                            }}
                          >
                            <span style={{ width: 10, color: 'var(--text-muted)' }}>{open ? '▾' : '▸'}</span>
                            <span style={{ fontWeight: 600 }}>
                              {new Date(day.ts).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
                            </span>
                            <span style={{ color: 'var(--text-muted)' }}>
                              {t('wallet.history.dayCalls', { n: day.points.length })}
                            </span>
                            <span style={{ ...monoStyle, marginLeft: 'auto', color: 'var(--text-secondary)', display: 'flex', gap: 10 }}>
                              {/* Several routes in one day: one total each, so the
                                  day says what came from the credits and what
                                  from the person's own key. */}
                              {(() => {
                                const byRoute = routeTotals(day.points);
                                if (byRoute.length <= 1) {
                                  return totalText(day.total, 'wallet.history.dayTotalFloor', 'wallet.history.dayTotal', day.points.length);
                                }
                                return byRoute.map(r => (
                                  <span key={r.route} data-testid={`day-route-${r.route}`}>
                                    <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-family)' }}>{routeLabel(r.route)} </span>
                                    {totalText(r.total, 'wallet.history.dayTotalFloor', 'wallet.history.dayTotal', 0)}
                                  </span>
                                ));
                              })()}
                            </span>
                          </button>
                        </td>
                      </tr>
                      {open && day.points.map((p, i) => (
                        <tr
                          key={`${p.ts}-${i}`}
                          onMouseEnter={() => setHovered(p)}
                          onMouseLeave={() => setHovered(null)}
                          style={{
                            borderTop: '1px solid var(--border-subtle)',
                            background: hovered === p ? 'var(--bg-surface)' : 'transparent',
                          }}
                        >
                          <td style={{ ...cellStyle, paddingLeft: 30, color: 'var(--text-muted)' }}>
                            {new Date(p.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td
                            style={{ ...cellStyle, color: p.ok ? 'var(--text-secondary)' : 'var(--accent-error-text)' }}
                            title={p.error ? `${p.model} — ${p.error}` : p.model}
                          >
                            {p.purpose === 'verify' && <span style={{ color: 'var(--text-muted)', marginRight: 6 }}>{t('api.costs.purposeVerify')}</span>}
                            {p.model || '—'}
                          </td>
                          <td style={{ ...cellStyle, color: 'var(--text-muted)' }}>{routeLabel(p.route)}</td>
                          <td style={{ ...cellStyle, ...monoStyle, textAlign: 'right', color: 'var(--text-secondary)' }}>
                            {p.tokensIn == null && p.tokensOut == null
                              ? '—'
                              : ((p.tokensIn ?? 0) + (p.tokensOut ?? 0)).toLocaleString()}
                          </td>
                          <td style={{
                            ...cellStyle, ...monoStyle, textAlign: 'right',
                            color: p.cost.kind === 'value' ? 'var(--text-primary)' : 'var(--text-muted)',
                          }}>
                            {figureText(p.cost)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  );
                })}
              </table>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

const monoStyle: React.CSSProperties = {
  fontFamily: 'var(--font-mono, ui-monospace, monospace)',
  fontVariantNumeric: 'tabular-nums',
};

const labelStyle: React.CSSProperties = {
  ...monoStyle,
  fontSize: 12, fontWeight: 700, letterSpacing: '0.12em',
  textTransform: 'uppercase', color: 'var(--text-muted)',
};

const noteStyle: React.CSSProperties = {
  margin: 0, fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4,
};

const headStyle: React.CSSProperties = {
  padding: '4px 8px', fontSize: 11, fontWeight: 600,
  color: 'var(--text-muted)', whiteSpace: 'nowrap',
};

const cellStyle: React.CSSProperties = {
  padding: '6px 8px', fontSize: 12, whiteSpace: 'nowrap',
  overflow: 'hidden', textOverflow: 'ellipsis',
};
