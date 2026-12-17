// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalAgentsSection — Settings › Intelligence › Model, « Local model for agents » (doc 266 §7).
 *
 * An external agent on this computer (Nod, any OpenAI-compatible client) gets
 * the address, the model name and its own key to paste. That key reaches the
 * local model chosen here and nothing else: no credits, no cloud.
 *
 * The key is read only on a click (`localAgents:revealKey`), never with the status.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { copyToClipboard } from '../../../utils/clipboard';
import { SettingsCard } from '../SettingsCard';

/** The status main reports (global.d.ts `LocalAgentsStatusView`, module-scoped there). */
type LocalAgentsStatusView = NonNullable<Awaited<ReturnType<Window['mnemo']['localAgents']['status']>>['data']>;

/** Safety timeout for every call to main (CLAUDE.md rule 9). */
const CALL_TIMEOUT_MS = 15_000;

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('TIMEOUT')), CALL_TIMEOUT_MS)),
  ]);
}

const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 };
const label: React.CSSProperties = { width: 110, color: 'var(--text-muted)', flexShrink: 0 };
const value: React.CSSProperties = {
  fontFamily: 'var(--font-mono, monospace)', color: 'var(--text-primary)', overflow: 'hidden',
  textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0,
};
const button: React.CSSProperties = {
  padding: '3px 9px', borderRadius: 6, fontSize: 11, cursor: 'pointer',
  background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
};

export default function LocalAgentsSection() {
  const { t } = useI18n();
  const [status, setStatus] = useState<LocalAgentsStatusView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const alive = useRef(true);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const apply = useCallback((res: { success: boolean; data?: LocalAgentsStatusView; error?: string }) => {
    if (!alive.current) return;
    if (res.success && res.data) { setStatus(res.data); setError(null); }
    else setError(res.error ?? 'UNKNOWN');
  }, []);

  useEffect(() => {
    alive.current = true;
    // A host without this channel (an older preload, a test that swaps window.mnemo) shows the error state.
    if (!window.mnemo?.localAgents) { setError('UNAVAILABLE'); return () => { alive.current = false; }; }
    withTimeout(window.mnemo.localAgents.status())
      .then(apply)
      .catch((err: unknown) => { if (alive.current) setError(err instanceof Error ? err.message : String(err)); });
    return () => {
      alive.current = false;
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, [apply]);

  const setConfig = async (req: { enabled?: boolean; model?: string | null }): Promise<void> => {
    setBusy(true);
    try {
      apply(await withTimeout(window.mnemo.localAgents.setConfig(req)));
      if (req.enabled === false) setKey(null);
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const toggleKey = async (): Promise<void> => {
    if (key) { setKey(null); return; }
    try {
      const res = await withTimeout(window.mnemo.localAgents.revealKey());
      if (!alive.current) return;
      if (res.success && res.data) setKey(res.data.key);
      else setError(res.error ?? 'UNKNOWN');
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    }
  };

  const copy = async (what: string, text: string): Promise<void> => {
    const ok = await copyToClipboard(text);
    if (!alive.current) return;
    if (!ok) { setError('CLIPBOARD_REFUSED'); return; }
    setCopied(what);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => { if (alive.current) setCopied(null); }, 2_000);
  };

  const copyKey = async (): Promise<void> => {
    let k = key;
    if (!k) {
      try {
        const res = await withTimeout(window.mnemo.localAgents.revealKey());
        if (!alive.current) return;
        if (!res.success || !res.data) { setError(res.error ?? 'UNKNOWN'); return; }
        k = res.data.key;
      } catch (err) {
        if (alive.current) setError(err instanceof Error ? err.message : String(err));
        return;
      }
    }
    await copy('key', k);
  };

  const title = t('localAgents.title');
  if (!status && !error) {
    return <SettingsCard wide title={title}><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('localAgents.loading')}</div></SettingsCard>;
  }
  if (!status) {
    return <SettingsCard wide title={title}><div role="alert" style={{ fontSize: 12, color: 'var(--accent-danger-text)' }}>{t('localAgents.error', { error: error ?? '' })}</div></SettingsCard>;
  }

  const actors = status.models.filter((m) => m.cannotAct === null);
  const chip = (
    <span style={{ fontSize: 11, color: status.enabled && status.running ? 'var(--accent)' : 'var(--text-muted)' }}>
      {status.enabled && status.running ? t('localAgents.running') : t('localAgents.stopped')}
    </span>
  );

  return (
    <SettingsCard wide title={title} aside={chip}>
      <label style={{ ...row, cursor: busy ? 'default' : 'pointer' }}>
        <input type="checkbox" checked={status.enabled} disabled={busy}
          onChange={(e) => { void setConfig({ enabled: e.target.checked }); }} />
        <span style={{ color: 'var(--text-primary)' }}>{t('localAgents.enable')}</span>
      </label>

      <div style={row}>
        <span style={label}>{t('localAgents.model')}</span>
        <select aria-label={t('localAgents.model')} value={status.model ?? ''} disabled={busy}
          onChange={(e) => { void setConfig({ model: e.target.value || null }); }}
          style={{ flex: 1, minWidth: 0, fontSize: 12, background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '3px 6px' }}>
          <option value="">{t('localAgents.chooseModel')}</option>
          {status.models.map((m) => (
            <option key={m.id} value={m.id} disabled={m.cannotAct !== null}>
              {m.cannotAct === null ? m.name : `${m.name} (${t(m.cannotAct === 'context-too-small' ? 'localAgents.cannotAct.contextTooSmall' : 'localAgents.cannotAct.notServerEngine')})`}
            </option>
          ))}
        </select>
      </div>
      {actors.length === 0 && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('localAgents.noModel')}</div>}

      {status.enabled && (
        <>
          <div style={row}>
            <span style={label}>{t('localAgents.address')}</span>
            <span style={value}>{status.baseUrl}</span>
            <button type="button" style={button} onClick={() => { void copy('address', status.baseUrl); }}>
              {copied === 'address' ? t('localAgents.copied') : t('localAgents.copy')}
            </button>
          </div>
          <div style={row}>
            <span style={label}>{t('localAgents.modelId')}</span>
            <span style={value}>{status.modelId}</span>
          </div>
          <div style={row}>
            <span style={label}>{t('localAgents.key')}</span>
            <span style={value} data-testid="local-agents-key">{key ?? '•'.repeat(16)}</span>
            <button type="button" style={button} onClick={() => { void toggleKey(); }}>
              {key ? t('localAgents.hide') : t('localAgents.reveal')}
            </button>
            <button type="button" style={button} onClick={() => { void copyKey(); }}>
              {copied === 'key' ? t('localAgents.copied') : t('localAgents.copy')}
            </button>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {t('localAgents.calls', { n: String(status.localCallsToday), cap: String(status.dailyLocalCallCap) })}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('localAgents.checker')}</div>
        </>
      )}
      {error && <div role="alert" style={{ fontSize: 11, color: 'var(--accent-danger-text)' }}>{t('localAgents.error', { error })}</div>}
    </SettingsCard>
  );
}
