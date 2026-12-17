// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DataWidgetAtelier — the back of a data window (doc 131 lot 1): its SPEC to
 * read and edit, and the DATA it reads (folder, columns, lines set aside).
 *
 * 🚨 An edited spec is checked by MAIN before it replaces anything: « Apply »
 * sends the candidate through `dataWidget:read`, the same door the window
 * draws from, and only a spec main ACCEPTED is written on the window's row
 * (`setDataWidgetSpec`). A refused one leaves the old spec drawing, and the
 * refusal is shown with its raw code — never a window that silently keeps an
 * old picture under a new text.
 *
 * 🎭 The Data side never invents a column: it shows what main measured
 * (`dataWidget:inspect`), rows it could not read are COUNTED, and a spec with
 * no readable source says so instead of an empty list.
 *
 * @module widgets/dataWidget/DataWidgetAtelier
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { DATA_WIDGET_KNOWN_CODES, dataWidgetErrorCode, dataWidgetSource, setDataWidgetSpec } from '../../../lib/dataWidgetDeepLink';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

/** Rule 9: the host has its own 15 s deadline; this covers a bridge that never answers. */
const BRIDGE_DEADLINE_MS = 20_000;

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const pretty = (spec: unknown): string => JSON.stringify(spec, null, 2) ?? '';

function ErrorLine({ error }: { error: string }) {
  const { t } = useI18n();
  const code = dataWidgetErrorCode(error);
  const known = (DATA_WIDGET_KNOWN_CODES as readonly string[]).includes(code);
  return (
    <div role="alert" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
      {known && <span style={{ color: 'var(--accent-danger)' }}>{t(`dataWidget.error.${code}`)}</span>}
      <code style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: known ? 'var(--text-muted)' : 'var(--accent-danger)', whiteSpace: 'pre-wrap' }}>{error}</code>
    </div>
  );
}

type Check = { kind: 'idle' } | { kind: 'checking' } | { kind: 'refused'; error: string } | { kind: 'applied' };

/** The spec, editable; applied only once main accepted it. */
export function SpecEditor({ id, spec, onApplied }: { id: string; spec: unknown; onApplied: () => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(() => pretty(spec));
  const [check, setCheck] = useState<Check>({ kind: 'idle' });
  const alive = useRef(true);
  const base = pretty(spec);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // The spec changed from elsewhere (an apply, an agent): an untouched draft follows it.
  const lastBase = useRef(base);
  useEffect(() => {
    if (base === lastBase.current) return;
    setDraft((d) => (d === lastBase.current ? base : d));
    lastBase.current = base;
  }, [base]);

  const edited = draft !== base;

  const apply = () => {
    let candidate: unknown;
    try {
      candidate = JSON.parse(draft);
    } catch (err) {
      setCheck({ kind: 'refused', error: `BAD_JSON: ${errText(err)}` });
      return;
    }
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      setCheck({ kind: 'refused', error: 'BAD_JSON: a spec is one object { … }' });
      return;
    }
    setCheck({ kind: 'checking' });
    withDeadlineCode(window.mnemo.dataWidget.read(candidate), 'BRIDGE_TIMEOUT', BRIDGE_DEADLINE_MS).then((r) => {
      if (!alive.current) return;
      if (!r.success) { setCheck({ kind: 'refused', error: r.error }); return; }
      setDataWidgetSpec(id, candidate);
      setCheck({ kind: 'applied' });
      onApplied();
    }, (err: unknown) => {
      if (alive.current) setCheck({ kind: 'refused', error: errText(err) });
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, height: '100%', padding: 8, boxSizing: 'border-box' }}>
      <textarea
        value={draft}
        onChange={(e) => { setDraft(e.target.value); if (check.kind !== 'checking') setCheck({ kind: 'idle' }); }}
        spellCheck={false}
        aria-label={t('dataWidget.atelier.specLabel')}
        style={{
          flex: 1, minHeight: 120, resize: 'none', fontFamily: 'var(--font-mono)', fontSize: 11, lineHeight: 1.45,
          background: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: 8,
        }}
      />
      {check.kind === 'refused' && (
        <div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 2 }}>{t('dataWidget.atelier.refused')}</div>
          <ErrorLine error={check.error} />
        </div>
      )}
      {check.kind === 'applied' && !edited && <div role="status" style={{ fontSize: 12, color: 'var(--accent-success-text)' }}>{t('dataWidget.atelier.applied')}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" disabled={!edited || check.kind === 'checking'} onClick={() => { setDraft(base); setCheck({ kind: 'idle' }); }}>
          {t('dataWidget.atelier.reset')}
        </button>
        <button type="button" disabled={!edited || check.kind === 'checking'} onClick={apply}>
          {check.kind === 'checking' ? t('dataWidget.atelier.checking') : t('dataWidget.atelier.apply')}
        </button>
      </div>
    </div>
  );
}

interface FieldInfo { name: string; count: number; kinds: { date: number; number: number; text: number } }
interface Inspection { dir: string; subfolders: string[]; fields: FieldInfo[]; rows: number; skipped: number }
type Inspect = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'data'; data: Inspection };

/** What the folder holds, as main measured it: columns with the kinds of their values. */
export function DataPanel({ spec }: { spec: unknown }) {
  const { t } = useI18n();
  const source = dataWidgetSource(spec);
  const key = source ? `${source.root}\u0000${source.sub ?? ''}` : '';
  const [state, setState] = useState<Inspect>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!source) return;
    let active = true;
    setState({ kind: 'loading' });
    withDeadlineCode(window.mnemo.dataWidget.inspect(source), 'BRIDGE_TIMEOUT', BRIDGE_DEADLINE_MS).then((r) => {
      if (!active) return;
      if (!r.success) { setState({ kind: 'error', error: r.error }); return; }
      const d = r.data as Partial<Inspection>;
      if (!Array.isArray(d.fields)) { setState({ kind: 'error', error: 'NO_DATA: the folder answered without columns' }); return; }
      setState({ kind: 'data', data: d as Inspection });
    }, (err: unknown) => { if (active) setState({ kind: 'error', error: errText(err) }); });
    return () => { active = false; };
    // `key` stands for `source` (a new object each render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  if (!source) return <p style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12 }}>{t('dataWidget.atelier.noSource')}</p>;
  if (state.kind === 'loading') return <p style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12 }}>{t('dataWidget.loading')}</p>;
  if (state.kind === 'error') {
    return (
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <ErrorLine error={state.error} />
        <button type="button" style={{ alignSelf: 'flex-start' }} onClick={() => setAttempt((n) => n + 1)}>{t('dataWidget.retry')}</button>
      </div>
    );
  }
  const d = state.data;
  const th: React.CSSProperties = { textAlign: 'left', fontWeight: 500, color: 'var(--text-muted)', padding: '3px 6px', borderBottom: '1px solid var(--border-subtle)' };
  const td: React.CSSProperties = { padding: '3px 6px', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-primary)' };
  return (
    <div style={{ padding: 10, fontSize: 12, overflow: 'auto', height: '100%', boxSizing: 'border-box' }}>
      <div style={{ color: 'var(--text-secondary)', marginBottom: 4, wordBreak: 'break-all' }} title={d.dir}>📁 {d.dir}</div>
      <div style={{ color: 'var(--text-secondary)', marginBottom: 8 }}>
        {t('dataWidget.atelier.rows', { count: d.rows })}
        {d.skipped > 0 && <span style={{ color: 'var(--accent-danger)' }}> · {t('dataWidget.atelier.skipped', { count: d.skipped })}</span>}
      </div>
      {d.fields.length === 0 ? (
        <p style={{ color: 'var(--text-muted)' }}>{t('dataWidget.atelier.noColumns')}</p>
      ) : (
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              <th style={th}>{t('dataWidget.atelier.column')}</th>
              <th style={th}>{t('dataWidget.atelier.filled')}</th>
              <th style={th}>{t('dataWidget.atelier.kinds')}</th>
            </tr>
          </thead>
          <tbody>
            {d.fields.map((f) => (
              <tr key={f.name} data-testid="atelier-field">
                <td style={{ ...td, fontFamily: 'var(--font-mono)' }}>{f.name}</td>
                <td style={td}>{f.count} / {d.rows}</td>
                <td style={{ ...td, color: 'var(--text-secondary)' }}>
                  {[
                    f.kinds.number > 0 ? t('dataWidget.atelier.kindNumber', { count: f.kinds.number }) : null,
                    f.kinds.date > 0 ? t('dataWidget.atelier.kindDate', { count: f.kinds.date }) : null,
                    f.kinds.text > 0 ? t('dataWidget.atelier.kindText', { count: f.kinds.text }) : null,
                  ].filter(Boolean).join(' · ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
