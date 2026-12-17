// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreditProviderChoice — which companies may answer a message paid with
 * Mnemosyne OS credits.
 *
 * A message carries the context drawn from the person's memory to the company
 * that answers, so the choice is theirs. Three states, never two:
 *  - never chose (`accepted: null`): nothing is sent, the gate applies the
 *    recommended providers, and the screen says so;
 *  - an explicit list: sent with every credit call;
 *  - back to the recommended providers: forgets the list.
 * Unticking the last open provider is said BEFORE it is saved: credit chat
 * would stop.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { choosableDoors, countryKey, effectiveDoors, leavesNoOpenDoor, type CreditPriceProvider } from './creditPriceFormat';

type State =
  | { phase: 'loading' }
  | { phase: 'error' }
  | { phase: 'data'; providers: CreditPriceProvider[]; accepted: string[] | null };

export function CreditProviderChoice() {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [pending, setPending] = useState<Set<string> | null>(null);
  const [note, setNote] = useState<'saved' | 'failed' | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const load = useCallback(async () => {
    setState({ phase: 'loading' });
    try {
      const [prices, doors] = await Promise.all([window.mnemo.credits.prices(), window.mnemo.credits.doorsGet()]);
      if (!mounted.current) return;
      if (prices.success && prices.data && doors.success && doors.data) {
        setState({ phase: 'data', providers: prices.data.providers, accepted: doors.data.accepted });
      } else {
        setState({ phase: 'error' });
      }
    } catch (err) {
      console.error('[CreditProviderChoice] load failed:', err);
      if (mounted.current) setState({ phase: 'error' });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = useCallback(async (accepted: string[] | null) => {
    setNote(null);
    try {
      const res = await window.mnemo.credits.doorsSet(accepted);
      if (!mounted.current) return;
      const saved = res.success ? res.data : undefined;
      if (saved) {
        setState((s) => (s.phase === 'data' ? { ...s, accepted: saved.accepted } : s));
        setNote('saved');
      } else {
        setNote('failed');
      }
    } catch (err) {
      console.error('[CreditProviderChoice] save failed:', err);
      if (mounted.current) setNote('failed');
    } finally {
      if (mounted.current) setPending(null);
    }
  }, []);

  if (state.phase === 'loading') {
    return <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>{t('api.creditsTab.loading')}</p>;
  }
  if (state.phase === 'error') {
    return <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>{t('api.creditsTab.providersUnavailable')}</p>;
  }

  const { providers, accepted } = state;
  const chosen = effectiveDoors(providers, accepted);
  const choosable = choosableDoors(providers);

  const toggle = (door: string) => {
    const next = new Set(chosen);
    if (next.has(door)) next.delete(door);
    else next.add(door);
    if (leavesNoOpenDoor(providers, next)) {
      setPending(next);
      return;
    }
    void save([...next]);
  };

  const country = (raw: string) => {
    const key = countryKey(raw);
    const said = key ? t(key) : raw;
    return said === key ? raw : said;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
        {t('api.creditsTab.providersLead')}
      </p>
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
        {accepted === null ? t('api.creditsTab.followingDefault') : t('api.creditsTab.followingChoice')}
      </p>

      {choosable.map((p) => (
        <label
          key={p.door}
          style={{
            display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 10px', borderRadius: '8px',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={chosen.has(p.door)}
            onChange={() => toggle(p.door)}
            aria-label={p.company}
          />
          <span style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1 }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
              {p.company}
              <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}> · {country(p.country)}</span>
            </span>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {p.open ? t('api.creditsTab.statusOpen') : t('api.creditsTab.statusClosed')}
              {p.textOnly ? ` · ${t('api.creditsTab.textOnly')}` : ''}
            </span>
          </span>
        </label>
      ))}

      {pending && (
        <div role="alert" style={{
          padding: '10px 12px', borderRadius: '8px', background: 'var(--bg-surface)',
          border: '1px solid var(--accent-warning-text, var(--border-focus))', display: 'flex', flexDirection: 'column', gap: '8px',
        }}>
          <span style={{ fontSize: '12px', color: 'var(--text-primary)', lineHeight: 1.5 }}>{t('api.creditsTab.lastOneWarning')}</span>
          <span style={{ display: 'flex', gap: '8px' }}>
            <button type="button" onClick={() => { void save([...pending]); }} style={btn}>{t('api.creditsTab.lastOneConfirm')}</button>
            <button type="button" onClick={() => setPending(null)} style={btn}>{t('api.creditsTab.lastOneCancel')}</button>
          </span>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        {accepted !== null && (
          <button type="button" onClick={() => { void save(null); }} style={btn}>{t('api.creditsTab.backToDefault')}</button>
        )}
        {note === 'saved' && <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('api.creditsTab.saved')}</span>}
        {note === 'failed' && <span style={{ fontSize: '12px', color: 'var(--accent-danger-text)' }}>{t('api.creditsTab.saveFailed')}</span>}
      </div>
    </div>
  );
}

const btn: React.CSSProperties = {
  background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '6px',
  color: 'var(--text-secondary)', fontSize: '12px', padding: '4px 10px', cursor: 'pointer',
};
