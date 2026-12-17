// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ServerGrantRow — the « Local server » line of an installed app's page.
 *
 * An app that declares its own server (doc 201, `server:run`) is asked about
 * at its first opening. This line shows the answer and changes it: « Allow »
 * asks the same native question again, « Withdraw » takes the permission
 * back, stops the server and reloads the app's windows onto its static files.
 * Apps that declare no server show nothing.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

type State =
  | { kind: 'loading' }
  | { kind: 'error'; reason: string }
  | { kind: 'ready'; declared: boolean; granted: boolean; busy: boolean };

/** « Allow » waits for the person's answer in a native dialog. */
const ANSWER_CEILING_MS = 120_000;

/** The « Local server » line; renders nothing for an app without a server. */
export function ServerGrantRow({ pluginId }: { pluginId: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ kind: 'loading' });
  // « Allow » can wait two minutes for the person: the page may be gone by then.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const run = useCallback(async (op: 'get' | 'allow' | 'withdraw') => {
    try {
      const res = await withIpcTimeout(
        window.mnemo.plugins.serverGrant(pluginId, op),
        'plugins.serverGrant',
        op === 'allow' ? ANSWER_CEILING_MS : undefined,
      );
      if (!alive.current) return;
      if (!res.success || !res.data) {
        setState({ kind: 'error', reason: res.error || 'NO_ANSWER' });
        return;
      }
      setState({ kind: 'ready', declared: res.data.declared, granted: res.data.granted, busy: false });
    } catch (err) {
      console.error('[ServerGrantRow] serverGrant failed:', err);
      if (!alive.current) return;
      setState({ kind: 'error', reason: err instanceof Error ? err.message : String(err) });
    }
  }, [pluginId]);

  useEffect(() => {
    void run('get');
  }, [run]);

  if (state.kind === 'ready' && !state.declared) return null;

  const change = (op: 'allow' | 'withdraw') => {
    if (state.kind !== 'ready' || state.busy) return;
    setState({ ...state, busy: true });
    void run(op);
  };

  let value;
  if (state.kind === 'loading') value = <span style={{ color: 'var(--text-muted)' }}>{t('hub.detail.serverLoading')}</span>;
  else if (state.kind === 'error') value = <span style={{ color: 'var(--text-muted)' }}>{t('hub.detail.serverError', { reason: state.reason })}</span>;
  else value = (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
      <span>{state.granted ? t('hub.detail.serverAllowed') : t('hub.detail.serverNotAllowed')}</span>
      <button
        className="hub-action-btn"
        disabled={state.busy}
        onClick={() => change(state.granted ? 'withdraw' : 'allow')}
        style={buttonStyle}
      >
        {state.granted ? t('hub.detail.serverWithdraw') : t('hub.detail.serverAllow')}
      </button>
    </span>
  );

  return (
    <div style={rowStyle} title={t('hub.detail.serverHint')}>
      <span style={{ color: 'var(--text-muted)' }}>{t('hub.detail.serverLabel')}</span>
      <span style={{ color: 'var(--text-primary)', textAlign: 'right', minWidth: 0 }}>{value}</span>
    </div>
  );
}

const rowStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: '16px',
  padding: '11px 0',
  borderBottom: '1px solid var(--border-subtle)',
  fontSize: '0.85rem',
};

const buttonStyle: CSSProperties = {
  background: 'transparent',
  border: '1px solid var(--border-subtle)',
  borderRadius: '999px',
  padding: '2px 10px',
  color: 'var(--hub-accent)',
  cursor: 'pointer',
  fontSize: 'inherit',
};
