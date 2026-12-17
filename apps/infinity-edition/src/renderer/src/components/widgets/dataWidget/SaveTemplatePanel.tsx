// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SaveTemplatePanel — the Atelier's « Save as template » (doc 131 lot 2).
 *
 * Every column the window's spec names becomes a ROLE the human names (the
 * column's own name is only the starting text). The window can start a new
 * template or join one already saved: a column then picks one of that
 * template's roles — pre-selected when the role was made from a column of the
 * same name — or makes a new one.
 *
 * The kind of each role is what the folder's values ARE (inspection), shown so
 * the human sees why a role is a number; only a column the inspection did not
 * see falls back to how the spec uses it. Nothing of the folder is kept: no
 * path, no row — the template is placed later on any folder, through the
 * library and main's checks.
 *
 * @module widgets/dataWidget/SaveTemplatePanel
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { dataWidgetSource, dataWidgetTitle } from '../../../lib/dataWidgetDeepLink';
import {
  addWindow, columnsOf, foldName, kindFromUse, kindFromValues, saveUserTemplate, useUserTemplates,
  MAX_ROLE_LABEL, MAX_TEMPLATE_NAME, type ColumnChoice,
} from '../../../lib/userTemplates';
import type { RoleKind } from '../../../../../shared/widgets/dataWidget/dataWidgetTemplates';

/** Rule 9: main has its own 15 s; this covers a bridge that never answers. */
const BRIDGE_DEADLINE_MS = 20_000;

type Kinds = Record<string, { date: number; number: number; text: number }>;
type Measured = { kind: 'loading' } | { kind: 'unread' } | { kind: 'data'; kinds: Kinds };
type Result = { kind: 'idle' } | { kind: 'saved'; name: string; count: number } | { kind: 'error'; error: string };

const input: React.CSSProperties = {
  padding: 5, fontSize: 12, background: 'var(--bg-surface)', color: 'var(--text-primary)',
  border: '1px solid var(--border-subtle)', borderRadius: 6, minWidth: 0,
};

export function SaveTemplatePanel({ spec }: { spec: unknown }) {
  const { t } = useI18n();
  const saved = useUserTemplates();
  const columns = useMemo(() => columnsOf(spec), [spec]);
  const [target, setTarget] = useState<string>('new');
  const [name, setName] = useState(() => dataWidgetTitle(spec) ?? '');
  const [icon, setIcon] = useState('📊');
  const [measured, setMeasured] = useState<Measured>({ kind: 'loading' });
  const [choices, setChoices] = useState<ColumnChoice[]>([]);
  const [result, setResult] = useState<Result>({ kind: 'idle' });
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // The kinds come from the folder's real values.
  const source = dataWidgetSource(spec);
  const sourceKey = source ? `${source.root}\u0000${source.sub ?? ''}` : '';
  useEffect(() => {
    if (!source) { setMeasured({ kind: 'unread' }); return; }
    let active = true;
    setMeasured({ kind: 'loading' });
    const timer = setTimeout(() => { if (active) setMeasured({ kind: 'unread' }); }, BRIDGE_DEADLINE_MS);
    window.mnemo.dataWidget.inspect(source).then((r) => {
      if (!active) return;
      clearTimeout(timer);
      const fields = r.success && 'fields' in r.data ? r.data.fields : null;
      setMeasured(fields ? { kind: 'data', kinds: Object.fromEntries(fields.map((f) => [f.name, f.kinds])) } : { kind: 'unread' });
    }, (err: unknown) => {
      console.error('[SaveTemplatePanel] could not inspect the folder:', err);
      clearTimeout(timer);
      if (active) setMeasured({ kind: 'unread' });
    });
    return () => { active = false; clearTimeout(timer); };
    // `sourceKey` stands for `source` (a new object each render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  const base = target === 'new' ? null : saved.find((s) => s.id === target) ?? null;

  // One choice per column, re-seeded when the target or the measure changes.
  useEffect(() => {
    if (measured.kind === 'loading') return;
    setChoices(columns.map((column) => {
      const kind: RoleKind = (measured.kind === 'data' ? kindFromValues(measured.kinds[column]) : null) ?? kindFromUse(spec, column);
      const match = base?.roles.find((r) => r.synonyms.includes(foldName(column)));
      return { column, roleId: match ? match.id : null, label: column.slice(0, MAX_ROLE_LABEL), kind, required: true };
    }));
    setResult({ kind: 'idle' });
    // Keyed on the target's ID: saving into it changes its content, and that must not wipe the « saved » line.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, measured, base?.id, spec]);

  // Any change after a save re-arms the button: a second press never saves the same window twice by accident.
  const setChoice = (i: number, patch: Partial<ColumnChoice>) => {
    setChoices((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
    setResult({ kind: 'idle' });
  };

  const save = () => {
    const built = addWindow(base, { name, icon, title: dataWidgetTitle(spec) ?? name, spec, columns: choices });
    if (!built.ok) { setResult({ kind: 'error', error: built.error }); return; }
    const w = saveUserTemplate(built.template);
    if (!w.ok) { setResult({ kind: 'error', error: w.error }); return; }
    setResult({ kind: 'saved', name: built.template.name, count: built.template.widgets.length });
  };

  if (measured.kind === 'loading') return <p style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12 }}>{t('dataWidget.loading')}</p>;

  const errorText = (e: string) => {
    const code = e.split(':')[0] ?? e;
    const known = ['NO_NAME', 'NO_ROLE_LABEL', 'DOLLAR_VALUE', 'TOO_MANY_WIDGETS', 'TOO_MANY_TEMPLATES', 'WRITE_FAILED', 'NO_SPEC'];
    return known.includes(code) ? t(`dataWidget.atelier.tpl.err.${code}`) : e;
  };

  return (
    <div style={{ padding: 10, fontSize: 12, overflow: 'auto', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('dataWidget.atelier.tpl.intro')}</p>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ color: 'var(--text-secondary)' }}>{t('dataWidget.atelier.tpl.target')}</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)} style={input}>
          <option value="new">{t('dataWidget.atelier.tpl.new')}</option>
          {saved.map((s) => <option key={s.id} value={s.id}>{s.icon} {s.name} ({t('dataWidget.atelier.tpl.windows', { count: s.widgets.length })})</option>)}
        </select>
      </label>

      {target === 'new' && (
        <div style={{ display: 'flex', gap: 6 }}>
          <input aria-label={t('dataWidget.atelier.tpl.icon')} value={icon} onChange={(e) => { setIcon(e.target.value); setResult({ kind: 'idle' }); }} style={{ ...input, width: 44, textAlign: 'center' }} />
          <input aria-label={t('dataWidget.atelier.tpl.name')} placeholder={t('dataWidget.atelier.tpl.name')} value={name}
            maxLength={MAX_TEMPLATE_NAME} onChange={(e) => { setName(e.target.value); setResult({ kind: 'idle' }); }} style={{ ...input, flex: 1 }} />
        </div>
      )}

      <div style={{ color: 'var(--text-secondary)' }}>{t('dataWidget.atelier.tpl.roles')}</div>
      {measured.kind === 'unread' && <div style={{ color: 'var(--text-muted)' }}>{t('dataWidget.atelier.tpl.kindsUnread')}</div>}
      {choices.length === 0 ? (
        <div style={{ color: 'var(--text-muted)' }}>{t('dataWidget.atelier.tpl.noColumns')}</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: '6px 8px', alignItems: 'center' }}>
          {choices.map((c, i) => (
            <div key={c.column} style={{ display: 'contents' }} data-testid="tpl-column">
              <code style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-secondary)' }} title={t(`dataWidget.atelier.tpl.kind.${c.kind}`)}>
                {c.column} <span style={{ color: 'var(--text-muted)' }}>· {t(`dataWidget.atelier.tpl.kind.${c.kind}`)}</span>
              </code>
              {base && (base.roles.length > 0) ? (
                <div style={{ display: 'flex', gap: 4, minWidth: 0 }}>
                  <select aria-label={t('dataWidget.atelier.tpl.roleFor', { column: c.column })} value={c.roleId ?? ''} onChange={(e) => setChoice(i, { roleId: e.target.value || null })} style={{ ...input, flex: c.roleId ? 1 : undefined }}>
                    <option value="">{t('dataWidget.atelier.tpl.newRole')}</option>
                    {base.roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                  </select>
                  {!c.roleId && <input aria-label={t('dataWidget.atelier.tpl.roleName', { column: c.column })} value={c.label} maxLength={MAX_ROLE_LABEL} onChange={(e) => setChoice(i, { label: e.target.value })} style={{ ...input, flex: 1 }} />}
                </div>
              ) : (
                <input aria-label={t('dataWidget.atelier.tpl.roleName', { column: c.column })} value={c.label} maxLength={MAX_ROLE_LABEL} onChange={(e) => setChoice(i, { label: e.target.value })} style={input} />
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--text-muted)', fontSize: 11, visibility: c.roleId ? 'hidden' : 'visible' }}>
                <input type="checkbox" checked={c.required} onChange={(e) => setChoice(i, { required: e.target.checked })} />
                {t('dataWidget.atelier.tpl.required')}
              </label>
            </div>
          ))}
        </div>
      )}

      {result.kind === 'error' && <div role="alert" style={{ color: 'var(--accent-danger)' }}>{errorText(result.error)}</div>}
      {result.kind === 'saved' && (
        <div role="status" style={{ color: 'var(--accent-success-text)' }}>
          {t('dataWidget.atelier.tpl.saved', { name: result.name, count: result.count })}
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button type="button" onClick={save} disabled={result.kind === 'saved' || choices.length === 0 && columns.length > 0}>{t('dataWidget.atelier.tpl.save')}</button>
      </div>
    </div>
  );
}
