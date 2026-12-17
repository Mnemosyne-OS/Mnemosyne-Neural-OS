// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The measured views of a data widget (doc 130 lot 3): the KPI tile, the
 * series in bars with the current period hatched, the bars that add up a
 * field, and the table under each chart.
 *
 * 🎭 Every number drawn here was computed in main from rows it could count;
 * this file only formats. A missing value is « — », a comparison with nothing
 * on the other side draws no percentage (« +∞ % » is a number nobody
 * measured), and the current period says it is not over.
 *
 * @module widgets/dataWidget/DashboardViews
 */
import { useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import type { DataWidgetModel } from '../../../../../shared/types/widgets/dataWidget/dataWidgetView';
import type { Scalar } from '../../../../../shared/types/widgets/dataWidget/dataWidgetRecords';

type Kpi = Extract<DataWidgetModel, { view: 'kpi' }>;
type Series = Extract<DataWidgetModel, { view: 'timeseries' }>;
type Bars = Extract<DataWidgetModel, { view: 'bars' }>;

function useFormat() {
  const { t, lang } = useI18n();
  const num = (v: number | null, unit: string | null): string => {
    if (v === null) return '—';
    const s = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(v);
    return unit ? `${s} ${unit}` : s;
  };
  const day = (iso: string, opts: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat(lang, { ...opts, timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
  const measureLabel = (m: Kpi['measure']): string =>
    m.op === 'count' ? t('dataWidget.measure.count') : t(`dataWidget.measure.${m.op}`, { field: m.field ?? '' });
  return { t, num, day, measureLabel };
}

function keyLabel(k: Scalar | null, noValue: string): string {
  if (k === null) return noValue;
  if (typeof k === 'boolean') return k ? '✓' : '✗';
  return String(k);
}

/** The values under a chart, for whoever cannot or does not want to read bars. */
function ValuesTable({ rows }: { rows: Array<{ label: string; value: string; note?: string }> }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginTop: 8 }}>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <td style={{ padding: '3px 6px', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>{r.label}{r.note ? ` · ${r.note}` : ''}</td>
            <td style={{ padding: '3px 6px', borderBottom: '1px solid var(--border-subtle)', textAlign: 'right', fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>{r.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TableToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} style={{ alignSelf: 'flex-end', background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 11, textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>
      {open ? t('dataWidget.hideTable') : t('dataWidget.showTable')}
    </button>
  );
}

export function KpiTile({ m }: { m: Kpi }) {
  const { t, num, day, measureLabel } = useFormat();
  const c = m.compare;
  const prev = c?.previous.value ?? null;
  const delta = c && m.value !== null && prev !== null && prev !== 0 ? ((m.value - prev) / Math.abs(prev)) * 100 : null;
  const up = delta !== null && delta >= 0;
  return (
    <div style={{ padding: '12px 4px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>{measureLabel(m.measure)}</div>
      <div data-testid="data-widget-kpi" style={{ fontSize: 40, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.1 }}>{num(m.value, m.unit)}</div>
      {c ? (
        <>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            {t(`dataWidget.kpi.period.${c.period}`)} · {day(c.current.from, { day: 'numeric', month: 'short' })} → {day(c.current.to, { day: 'numeric', month: 'short' })}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {delta !== null && (
              <span data-testid="data-widget-delta" style={{ color: up ? 'var(--accent-success-text)' : 'var(--accent-danger)', fontWeight: 600, marginRight: 6 }}>
                {up ? '▲' : '▼'} {new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Math.abs(delta))} %
              </span>
            )}
            {prev === null
              ? t('dataWidget.kpi.noPrevious', { from: day(c.previous.from, { day: 'numeric', month: 'short' }), to: day(c.previous.to, { day: 'numeric', month: 'short' }) })
              : t('dataWidget.kpi.vs', { value: num(prev, m.unit), from: day(c.previous.from, { day: 'numeric', month: 'short' }), to: day(c.previous.to, { day: 'numeric', month: 'short' }) })}
          </div>
        </>
      ) : (
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('dataWidget.kpi.all', { rows: m.rows })}</div>
      )}
    </div>
  );
}

export function SeriesChart({ m }: { m: Series }) {
  const { t, num, day, measureLabel } = useFormat();
  const [table, setTable] = useState(false);
  const max = Math.max(0, ...m.buckets.map((b) => b.value ?? 0));
  const label = (iso: string) => m.bucket === 'month'
    ? day(iso, { month: 'short', year: '2-digit' })
    : day(iso, { day: 'numeric', month: 'short' });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{measureLabel(m.measure)}</div>
      <div role="list" style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 140, borderBottom: '1px solid var(--border-subtle)' }}>
        {m.buckets.map((b) => {
          const h = b.value === null || max <= 0 ? 0 : Math.max(2, (Math.max(0, b.value) / max) * 120);
          return (
            <div role="listitem" key={b.start} title={`${label(b.start)} · ${num(b.value, m.unit)}${b.partial ? ` · ${t('dataWidget.series.partial')}` : ''}`}
              style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', minWidth: 0 }}>
              {b.value !== null && <span style={{ fontSize: 9, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{num(b.value, null)}</span>}
              <span
                data-partial={b.partial ? 'true' : undefined}
                style={{
                  width: '80%', height: h, borderRadius: '3px 3px 0 0',
                  background: b.partial
                    ? 'repeating-linear-gradient(135deg, var(--accent) 0 4px, transparent 4px 7px)'
                    : 'var(--accent)',
                  border: b.partial ? '1px solid var(--accent)' : undefined,
                }}
              />
            </div>
          );
        })}
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {m.buckets.map((b) => (
          <span key={b.start} style={{ flex: 1, minWidth: 0, fontSize: 9, textAlign: 'center', color: b.partial ? 'var(--text-primary)' : 'var(--text-muted)', overflow: 'hidden', whiteSpace: 'nowrap' }}>{label(b.start)}</span>
        ))}
      </div>
      <TableToggle open={table} onToggle={() => setTable((v) => !v)} />
      {table && <ValuesTable rows={m.buckets.map((b) => ({ label: label(b.start), value: num(b.value, m.unit), ...(b.partial ? { note: t('dataWidget.series.partial') } : {}) }))} />}
    </div>
  );
}

export function MeasuredBars({ m }: { m: Bars }) {
  const { t, num, measureLabel } = useFormat();
  const [table, setTable] = useState(false);
  const max = Math.max(0, ...m.groups.map((g) => g.value ?? 0));
  const noValue = t('dataWidget.noValue');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{measureLabel(m.measure)}</div>
      <div role="list" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {m.groups.map((g) => (
          <div role="listitem" key={g.key === null ? '\u0000' : `${typeof g.key}:${String(g.key)}`} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 72px', gap: 8, alignItems: 'center' }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: g.key === null ? 'var(--text-muted)' : 'var(--text-primary)' }}>{keyLabel(g.key, noValue)}</span>
            <span style={{ height: 10, borderRadius: 3, background: 'var(--accent)', width: g.value === null || max <= 0 ? 0 : `${(Math.max(0, g.value) / max) * 100}%`, minWidth: g.value === null ? 0 : 2 }} />
            <span style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>{num(g.value, m.unit)}</span>
          </div>
        ))}
      </div>
      <TableToggle open={table} onToggle={() => setTable((v) => !v)} />
      {table && <ValuesTable rows={m.groups.map((g) => ({ label: keyLabel(g.key, noValue), value: num(g.value, m.unit), note: t('dataWidget.rows', { total: g.count }) }))} />}
    </div>
  );
}
