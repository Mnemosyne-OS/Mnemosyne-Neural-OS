// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HermesFar — the MnemoHermes window as read from across the board (doc 80,
 * doc 59 §6).
 *
 * Drawn by the HOST over the cartridge's frame, never by the cartridge: the
 * iframe keeps running underneath (its chat, its tabs) and this layer only
 * reads `hermes:status` and calls the same start/stop channels the cockpit
 * calls. One focal word (the gateway's state), the uptime when the app owns the
 * process, one button, and a door that brings the camera (§6.7).
 *
 * The status is re-read every POLL_MS while this layer is mounted, i.e. only
 * while far: a gateway that dies has no push of its own.
 *
 * @module widgets/hermes/HermesFar
 */
import React, { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { formatElapsed } from '../../../lib/formatElapsed';
import { hermesFarFigures, type HermesFarState, type HermesFarStatus } from './hermesFarModel';

const POLL_MS = 5_000;
/** Rule 9: every call gets a deadline. A start spawns a process, so it gets more. */
const STATUS_TIMEOUT_MS = 15_000;
const ACTION_TIMEOUT_MS = 30_000;

/** Codes that have their own sentence; anything else is shown raw. */
const KNOWN_ERRORS = ['NOT_INSTALLED', 'INSTALL_RUNNING', 'INSTALL_INCOMPLETE', 'ALREADY_RUNNING', 'ALREADY_MANAGED', 'CLI_NOT_FOUND', 'TIMEOUT'];

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT')), ms);
    p.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
  });
}

export interface HermesFarProps {
  /** A press flies the camera to the window. */
  onOpen: () => void;
  /** The app's language, passed to gatewayStart for the voice of spoken replies. */
  lang: string;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const rootStyle: CSSProperties = {
  width: '100%', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
  justifyContent: 'center', background: 'var(--bg-panel)', color: 'var(--text-primary)', overflow: 'hidden',
};
const cardStyle: CSSProperties = {
  display: 'flex', flexDirection: 'column', boxSizing: 'border-box', borderRadius: 12,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
};
const mono = 'var(--font-mono, ui-monospace, monospace)';

const STATE_COLOR: Record<HermesFarState, string> = {
  unread: 'var(--text-muted)',
  notInstalled: 'var(--text-muted)',
  running: 'var(--accent-success-text, #22c55e)',
  starting: 'var(--accent-warning-text, #f59e0b)',
  external: 'var(--accent-success-text, #22c55e)',
  stopped: 'var(--text-secondary)',
  unprobed: 'var(--text-secondary)',
};

export default function HermesFar({ onOpen, lang, t }: HermesFarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  /** null = not read yet, or the last read failed (absent, never « arrêté »). */
  const [status, setStatus] = useState<HermesFarStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const alive = useRef(true);
  /** The « start with Mnemosyne OS » choice. null = not read (the box is not drawn). */
  const [autoStart, setAutoStart] = useState<boolean | null>(null);
  const [autoStartError, setAutoStartError] = useState(false);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const read = useCallback(async function readImpl() {
    try {
      const res = await withTimeout(window.mnemo.hermes.status(), STATUS_TIMEOUT_MS);
      if (!alive.current) return;
      setStatus(res.success && res.data ? res.data : null);
      if (!res.success) console.warn('[HermesFar] status refused:', res.error);
    } catch (err) {
      console.warn('[HermesFar] status not read:', err);
      if (alive.current) setStatus(null);
    } finally {
      if (alive.current) setNow(Date.now());
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void read();
    const timer = setInterval(() => { void read(); }, POLL_MS);
    return () => { alive.current = false; clearInterval(timer); };
  }, [read]);

  useEffect(function readAutoStart() {
    withTimeout(window.mnemo.hermes.autoStartGet(), STATUS_TIMEOUT_MS)
      .then(res => {
        if (!alive.current) return;
        if (res.success && res.data) setAutoStart(res.data.enabled);
        else console.warn('[HermesFar] auto-start not read:', res.error);
      })
      .catch(err => console.warn('[HermesFar] auto-start not read:', err));
  }, []);

  const toggleAutoStart = async (next: boolean) => {
    setAutoStartError(false);
    try {
      const res = await withTimeout(window.mnemo.hermes.autoStartSet({ enabled: next, locale: lang }), STATUS_TIMEOUT_MS);
      if (!alive.current) return;
      // The box shows what main STORED, never what was clicked.
      if (res.success && res.data) setAutoStart(res.data.enabled);
      else { setAutoStartError(true); console.warn('[HermesFar] auto-start not saved:', res.error); }
    } catch (err) {
      console.warn('[HermesFar] auto-start not saved:', err);
      if (alive.current) setAutoStartError(true);
    }
  };

  const figures = hermesFarFigures(status, now);

  const act = async () => {
    if (busy || !figures.action) return;
    setBusy(true);
    setError(null);
    try {
      const res = figures.action === 'start'
        ? await withTimeout(window.mnemo.hermes.gatewayStart({ locale: lang }), ACTION_TIMEOUT_MS)
        : await withTimeout(window.mnemo.hermes.gatewayStop(), ACTION_TIMEOUT_MS);
      if (!alive.current) return;
      if (!res.success) setError(res.error ?? 'UNKNOWN');
    } catch (err) {
      console.warn('[HermesFar] action failed:', err);
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setBusy(false);
      void read();
    }
  };

  const unit = Math.max(22, Math.min(76, Math.min(box.h * 0.17, box.w * 0.2) || 52));
  const pad = unit >= 44 ? 16 : 8;
  const label: CSSProperties = { fontSize: Math.max(9, Math.round(unit * 0.24)), color: 'var(--text-muted)', letterSpacing: '0.06em', textTransform: 'uppercase', lineHeight: 1.2 };
  const btn: CSSProperties = {
    flex: 1, padding: `${Math.round(unit * 0.18)}px ${Math.round(unit * 0.2)}px`, borderRadius: 8,
    border: '1px solid var(--border-subtle)', background: 'var(--bg-panel)', color: 'var(--text-primary)',
    fontSize: Math.max(10, Math.round(unit * 0.32)), lineHeight: 1.2, textAlign: 'center',
    cursor: busy ? 'progress' : 'pointer', opacity: busy ? 0.6 : 1,
    fontWeight: 600, transition: 'filter 120ms ease, transform 120ms ease',
  };
  // Green to start, red to stop, the accent to open: the colour arrives before
  // the word does at this distance.
  const actionTone: CSSProperties = figures.action === 'stop'
    ? { background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-border)', color: 'var(--accent-danger-text)' }
    : { background: 'var(--accent-success-bg)', border: '1px solid var(--accent-success-border)', color: 'var(--accent-success-text)' };
  const openTone: CSSProperties = {
    background: 'color-mix(in srgb, var(--accent) 16%, transparent)',
    border: '1px solid color-mix(in srgb, var(--accent) 45%, transparent)',
    color: 'var(--accent)',
  };
  const hover = {
    onMouseEnter: (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.style.filter = 'brightness(1.15)'; },
    onMouseLeave: (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.style.filter = ''; },
  };

  const upText = figures.upMs !== null
    ? formatElapsed(figures.upMs, { s: t('cockpit.unit.s'), m: t('cockpit.unit.m'), h: t('cockpit.unit.h'), d: t('cockpit.unit.d') })
    : null;
  const errorText = error ? (KNOWN_ERRORS.includes(error) ? t(`hermesFar.error.${error}`) : error) : null;

  return (
    <div ref={rootRef} style={{ ...rootStyle, gap: pad * 2, padding: pad }} data-testid="hermes-far">
      <section style={{ ...cardStyle, padding: pad, gap: Math.round(pad / 2) }}>
        <span style={label}>{t('hermesFar.gateway')}</span>
        <span data-testid="hermes-far-state" style={{ fontSize: Math.round(unit * 0.8), lineHeight: 1.05, color: STATE_COLOR[figures.state] }}>
          {figures.state === 'unread' ? '—' : t(`hermesFar.state.${figures.state}`)}
        </span>
        {upText && (
          <span data-testid="hermes-far-up" style={{ ...label, fontFamily: mono, textTransform: 'none', letterSpacing: 0 }}>
            {t('hermesFar.upFor', { time: upText })}
          </span>
        )}
      </section>

      {errorText && (
        <span role="alert" data-testid="hermes-far-error" style={{ ...label, color: 'var(--accent-danger-text)', textTransform: 'none', letterSpacing: 0 }}>
          {errorText}
        </span>
      )}

      <div style={{ display: 'flex', gap: pad }}>
        {figures.action && (
          <button type="button" data-testid="hermes-far-action" style={{ ...btn, ...actionTone }} {...hover} disabled={busy} onClick={() => { void act(); }}>
            {busy
              ? t(figures.action === 'start' ? 'hermesFar.starting' : 'hermesFar.stopping')
              : t(figures.action === 'start' ? 'hermesFar.start' : 'hermesFar.stop')}
          </button>
        )}
        <button type="button" style={{ ...btn, ...openTone }} {...hover} onClick={onOpen}>{t('hermesFar.open')}</button>
      </div>

      {autoStart !== null && figures.state !== 'notInstalled' && (
        <label style={{ ...label, textTransform: 'none', letterSpacing: 0, display: 'flex', alignItems: 'center', gap: Math.round(pad / 2), cursor: 'pointer', color: 'var(--text-secondary)' }}>
          <input
            type="checkbox"
            data-testid="hermes-far-autostart"
            checked={autoStart}
            onChange={e => { void toggleAutoStart(e.target.checked); }}
            style={{ width: Math.max(12, Math.round(unit * 0.28)), height: Math.max(12, Math.round(unit * 0.28)), accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
          {t('hermesFar.autoStart')}
        </label>
      )}
      {autoStartError && (
        <span role="alert" data-testid="hermes-far-autostart-error" style={{ ...label, color: 'var(--accent-danger-text)', textTransform: 'none', letterSpacing: 0 }}>
          {t('hermesFar.autoStartFailed')}
        </span>
      )}
    </div>
  );
}
