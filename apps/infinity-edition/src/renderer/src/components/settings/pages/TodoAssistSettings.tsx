// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoAssistSettings — the switches of the to-do assistance rules (doc 221).
 *
 * 🚨 The rules live in the to-do FILE, not in localStorage: the headless door
 * writes that file with the app shut, and a cap it could not read would be a
 * cap agents walk through. So this panel reads the store, and shows the three
 * states every data panel owes: loading, error, data.
 *
 * The count of open tasks sits next to the cap, measured off the same file:
 * a person setting « alert at 10 » over 40 open tasks sees it before saving.
 *
 * @module settings/pages/TodoAssistSettings
 */
import { useEffect, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { panelCard } from '../panelStyles';
import { useTodoStore, loadTodos } from '../../widgets/todo/todoStore';
import { setCapRules, setPickRules } from '../../widgets/todo/todoActions';
import { capOf, pickOf, countOpen } from '../../widgets/todo/todoAssist';
import { ASSIST_MAX_MAX, ASSIST_GRACE_MAX, ASSIST_HORIZON_MAX, ASSIST_PICK_COUNT_MAX } from '../../widgets/todo/todoShared';

const ROW: React.CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 10, padding: '7px 0' };
const LABEL: React.CSSProperties = { display: 'block', fontSize: 12.5, color: 'var(--text-primary)' };
const HINT: React.CSSProperties = { display: 'block', fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5, marginTop: 2 };
const BOX: React.CSSProperties = { marginTop: 2, flexShrink: 0, accentColor: 'var(--accent)' };
const FIELD: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0 4px 24px', fontSize: 11.5, color: 'var(--text-secondary)' };
const NUM: React.CSSProperties = {
  width: 56, padding: '2px 4px', fontSize: 11.5, background: 'var(--bg-input, transparent)',
  border: '1px solid var(--border-subtle)', borderRadius: 4, color: 'var(--text-primary)',
};

/**
 * A number field that writes a whole, clamped value on blur or Enter, never
 * per keystroke: typing « 12 » passes through « 1 », and a cap of 1 written on
 * the way would re-judge the lock against it (doc 221 §3). An empty or
 * unchanged field writes nothing.
 */
function NumberField(props: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; testId: string; after?: string }) {
  const [draft, setDraft] = useState(String(props.value));
  useEffect(() => { setDraft(String(props.value)); }, [props.value]);
  const commit = () => {
    const n = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(n)) { setDraft(String(props.value)); return; }
    const v = Math.min(props.max, Math.max(props.min, Math.round(n)));
    setDraft(String(v));
    if (v !== props.value) props.onChange(v);
  };
  return (
    <label style={FIELD}>
      <span style={{ minWidth: 0, flex: 1 }}>{props.label}</span>
      <input
        type="number" min={props.min} max={props.max} value={draft} data-testid={props.testId}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') commit(); }}
        style={NUM}
      />
      {props.after && <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{props.after}</span>}
    </label>
  );
}

export default function TodoAssistSettings(): JSX.Element {
  const { t } = useI18n();
  const { data, status, error } = useTodoStore();

  useEffect(() => {
    if (status === 'idle') {
      loadTodos().catch(err => console.error('[TodoAssistSettings] load failed:', err));
    }
  }, [status]);

  const head = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
      <span style={{ display: 'flex', color: 'var(--text-secondary)' }}><ListChecks size={14} /></span>
      <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{t('settings.todoAssist.title')}</span>
    </div>
  );

  // No vault = no to-do file to hold the rules: said, never an endless « reading ».
  if (status === 'error' || status === 'noVault') {
    return (
      <div style={panelCard} data-testid="todo-assist-settings">
        {head}
        <span style={{ ...HINT, color: 'var(--accent-danger)' }}>{t('settings.todoAssist.error')}{error ? ` (${error})` : ''}</span>
      </div>
    );
  }
  if (status !== 'ready') {
    return (
      <div style={panelCard} data-testid="todo-assist-settings">
        {head}
        <span style={HINT}>{t('settings.todoAssist.loading')}</span>
      </div>
    );
  }

  const cap = capOf(data);
  const pick = pickOf(data);
  const open = countOpen(data);
  const write = (p: Promise<boolean>) => { p.catch(err => console.error('[TodoAssistSettings] write failed:', err)); };

  return (
    <div style={panelCard} data-testid="todo-assist-settings">
      {head}
      <span style={HINT}>{t('settings.todoAssist.intro')}</span>

      <label style={{ ...ROW, cursor: 'pointer' }}>
        <input type="checkbox" data-testid="todo-assist-cap-on" checked={cap.on} style={BOX}
          onChange={e => write(setCapRules({ on: e.target.checked }))} />
        <span style={{ minWidth: 0 }}>
          <span style={LABEL}>{t('settings.todoAssist.capLabel')}</span>
          <span style={HINT}>{t('settings.todoAssist.capHint')}</span>
        </span>
      </label>
      {cap.on && (
        <>
          <NumberField testId="todo-assist-max" label={t('settings.todoAssist.max')} value={cap.max} min={1} max={ASSIST_MAX_MAX}
            after={t('settings.todoAssist.openNow', { count: open })}
            onChange={n => write(setCapRules({ max: n }))} />
          <NumberField testId="todo-assist-grace" label={t('settings.todoAssist.grace')} value={cap.grace} min={0} max={ASSIST_GRACE_MAX}
            onChange={n => write(setCapRules({ grace: n }))} />
          <NumberField testId="todo-assist-unlock" label={t('settings.todoAssist.unlockAt')} value={cap.unlockAt} min={0} max={Math.max(0, cap.max - 1)}
            onChange={n => write(setCapRules({ unlockAt: n }))} />
        </>
      )}

      <label style={{ ...ROW, cursor: 'pointer' }}>
        <input type="checkbox" data-testid="todo-assist-pick-on" checked={pick.on} style={BOX}
          onChange={e => write(setPickRules({ on: e.target.checked }))} />
        <span style={{ minWidth: 0 }}>
          <span style={LABEL}>{t('settings.todoAssist.pickLabel')}</span>
          <span style={HINT}>{t('settings.todoAssist.pickHint')}</span>
        </span>
      </label>
      {pick.on && (
        <>
          <label style={FIELD}>
            <span style={{ minWidth: 0, flex: 1 }}>{t('settings.todoAssist.mode')}</span>
            <select value={pick.mode} data-testid="todo-assist-mode" style={{ ...NUM, width: 'auto' }}
              onChange={e => write(setPickRules({ mode: e.target.value === 'random' ? 'random' : 'smart' }))}>
              <option value="smart">{t('settings.todoAssist.modeSmart')}</option>
              <option value="random">{t('settings.todoAssist.modeRandom')}</option>
            </select>
          </label>
          <NumberField testId="todo-assist-count" label={t('settings.todoAssist.count')} value={pick.count} min={1} max={ASSIST_PICK_COUNT_MAX}
            onChange={n => write(setPickRules({ count: n }))} />
          {pick.mode === 'smart' && (
            <NumberField testId="todo-assist-horizon" label={t('settings.todoAssist.horizon')} value={pick.horizonDays} min={1} max={ASSIST_HORIZON_MAX}
              onChange={n => write(setPickRules({ horizonDays: n }))} />
          )}
        </>
      )}
    </div>
  );
}
