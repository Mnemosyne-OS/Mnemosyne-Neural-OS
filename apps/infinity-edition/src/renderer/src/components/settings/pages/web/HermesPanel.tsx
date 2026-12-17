// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HermesPanel — what the Hermes provider needs, under its tile: Hermes itself.
 *
 * Three states, each with its own sentence: probing (says nothing it has not
 * measured), installed (ready, and the date the person agreed), absent (one
 * button that runs the app's own managed install, doc 123 lot 0). The install
 * takes minutes, so it shows a step count and a clock — a spinner alone reads
 * as frozen after thirty seconds — and a bar only when bytes are counted.
 *
 * Under every state, the consent row: the date the person agreed and a way to
 * take it back, or — once withdrawn — the sentence that says search is off and
 * the way to agree again. Withdrawing is the safe direction, so it asks nothing.
 *
 * @module settings/pages/web/HermesPanel
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { button, hint, panel } from './webStyles';
import { installStep } from './webProviderModel';

interface Props {
  /** null = the probe has not answered (or could not — see `probeFailed`). */
  installed: boolean | null;
  /** The probe failed: say so and offer to look again, never "checking…" for ever. */
  probeFailed?: boolean;
  /** When the person agreed to third-party search; null/undefined = not yet. */
  consentAt?: string | null;
  /** Re-read the install state (after an install finishes). */
  onRecheck: () => void;
  /** Take the consent back (main also switches web search off). */
  onWithdraw: () => void;
  /** Open the consent dialog again after a withdrawal. */
  onAgree: () => void;
  /** A save is in flight — the consent buttons wait for it. */
  busy?: boolean;
}

/** The installer's state as the bridge types it. Derived, not named: the
 *  interface in global.d.ts sits outside `declare global` and is invisible here. */
type InstallState = NonNullable<Awaited<ReturnType<Window['mnemo']['hermes']['managedInstallStatus']>>['data']>;

/** How often the running install is polled — main pushes nothing for it. */
const POLL_MS = 1_500;

export function HermesPanel({ installed, probeFailed, consentAt, onRecheck, onWithdraw, onAgree, busy }: Props): JSX.Element {
  const { t, lang } = useI18n();
  const [running, setRunning] = useState(false);
  const [install, setInstall] = useState<InstallState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  // An install keeps running in main when this panel unmounts (another tile was
  // picked). Coming back must show it running, not an Install button that would
  // answer ALREADY_RUNNING.
  useEffect(() => {
    window.mnemo.hermes.managedInstallStatus()
      .then(r => {
        if (!aliveRef.current || !r?.success || !r.data?.running) return;
        setInstall(r.data);
        setNow(Date.now());
        setRunning(true);
      })
      .catch(err => console.warn('[HermesPanel] install status read failed:', err));
  }, []);

  // Poll while running; the same tick moves the clock. Cleared on stop and unmount (rule 10).
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setNow(Date.now());
      window.mnemo.hermes.managedInstallStatus()
        .then(r => {
          if (!aliveRef.current || !r?.success || !r.data) return;
          setInstall(r.data);
          if (!r.data.running) {
            setRunning(false);
            if (r.data.error) setError(r.data.error);
            onRecheck();
          }
        })
        .catch(err => console.warn('[HermesPanel] install status poll failed:', err));
    }, POLL_MS);
    return () => clearInterval(id);
  }, [running, onRecheck]);

  const start = useCallback(async () => {
    setError(null);
    try {
      const r = await window.mnemo.hermes.managedInstall({ locale: lang });
      if (!aliveRef.current) return;
      if (!r?.success) { setError(r?.error ?? 'install failed'); return; }
      setInstall(r.data ?? null);
      setNow(Date.now());
      setRunning(true);
    } catch (e) {
      if (aliveRef.current) setError(String(e));
    }
  }, [lang]);

  // 🎭 An unreadable stamp is not a date: "agreed on Invalid Date" is worse than no date.
  const consentMs = consentAt ? Date.parse(consentAt) : NaN;
  const consentRow = (
    <div
      data-testid="hermes-consent-row"
      style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}
    >
      {consentAt ? (
        <>
          <span style={{ ...hint, flex: 1, minWidth: 0 }}>
            {Number.isFinite(consentMs)
              ? t('web.hermesConsentOn', { date: new Date(consentMs).toLocaleDateString(lang) })
              : t('web.hermesConsentGiven')}
          </span>
          <button type="button" data-testid="hermes-withdraw" disabled={busy} onClick={onWithdraw}
            style={{ ...button, padding: '5px 10px', fontSize: 11 }}>
            {t('web.hermesWithdraw')}
          </button>
        </>
      ) : (
        <>
          <span data-testid="hermes-withdrawn" style={{ flex: 1, minWidth: 0, fontSize: 11, lineHeight: 1.5, color: 'var(--accent-warning-text)' }}>
            {t('web.hermesWithdrawn')}
          </span>
          <button type="button" data-testid="hermes-agree" disabled={busy} onClick={onAgree}
            style={{ ...button, padding: '5px 10px', fontSize: 11 }}>
            {t('web.hermesAgree')}
          </button>
        </>
      )}
    </div>
  );

  if (installed === null && !running) {
    return (
      <div style={{ ...panel, marginBottom: 18 }} data-testid={probeFailed ? 'hermes-probe-failed' : 'hermes-checking'}>
        <div style={hint}>{probeFailed ? t('web.hermesUnknown') : t('web.hermesChecking')}</div>
        {probeFailed && (
          <button type="button" onClick={onRecheck} style={{ ...button, padding: '5px 10px', fontSize: 11, marginTop: 8 }}>
            {t('web.hermesRecheck')}
          </button>
        )}
        {consentRow}
      </div>
    );
  }

  if (installed && !running) {
    return (
      <div style={{ ...panel, marginBottom: 18 }} data-testid="hermes-panel-ready">
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-success-text)' }}>{t('web.hermesReady')}</div>
        <div style={{ ...hint, marginTop: 4 }}>{t('web.hermesReadyHint')}</div>
        {consentRow}
      </div>
    );
  }

  const step = installStep(install?.stage ?? null);
  const startedMs = install?.startedAt ? Date.parse(install.startedAt) : NaN;
  const elapsed = Number.isFinite(startedMs) ? Math.max(0, Math.round((now - startedMs) / 1000)) : null;
  const mb = install?.pin?.bytes ? Math.round(install.pin.bytes / 1_000_000) : null;

  return (
    <div style={{ ...panel, marginBottom: 18 }} data-testid="hermes-panel-install">
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{t('web.hermesMissing')}</div>
      <div style={{ ...hint, marginTop: 4 }}>
        {mb !== null ? t('web.hermesInstallSize', { mb }) : t('web.hermesInstallOnce')}
      </div>
      {running ? (
        <div style={{ marginTop: 10, fontSize: 11.5, color: 'var(--text-secondary)' }} data-testid="hermes-install-progress">
          {step ? t('web.hermesInstallStep', { n: step.n, of: step.of }) : t('web.hermesInstalling')}
          {install?.pct != null && ` · ${Math.round(install.pct * 100)} %`}
          {elapsed !== null && ` · ${elapsed} s`}
        </div>
      ) : (
        <button type="button" data-testid="hermes-install" onClick={() => { void start(); }} style={{ ...button, marginTop: 10 }}>
          {t('web.hermesInstall')}
        </button>
      )}
      {error && (
        <div style={{ marginTop: 8, fontSize: 11, color: 'var(--accent-warning-text)' }}>
          {t('web.hermesInstallFailed')} <code>{error}</code>
        </div>
      )}
      {consentRow}
    </div>
  );
}
