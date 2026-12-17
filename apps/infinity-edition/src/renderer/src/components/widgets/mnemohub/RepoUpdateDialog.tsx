// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RepoUpdateDialog — update a cartridge installed from a repository, after
 * seeing what changes.
 *
 * Two phases, because the human decides between them:
 *   1. `plugins.stageUpdate` downloads and checks the new version NEXT TO the
 *      installed one (main, cartridgeUpdateSwap.ts). Nothing is replaced.
 *   2. The dialog shows the versions, the changelog since the installed
 *      version, any permission the new version asks for that the old one did
 *      not, and the static flags. « Install » swaps; anything else discards.
 *
 * 🚨 A NEW permission is the reason this is not a one-press update: a
 * cartridge installed from a URL is vouched for by nobody but its author, and
 * an update is exactly where a quiet `vault:write` would slip in.
 *
 * The staged copy is discarded on every exit that is not an install —
 * cancel, Escape, unmount — so a closed dialog never leaves a copy waiting to
 * be swapped in by a later press.
 *
 * @module mnemohub/RepoUpdateDialog
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { AppItem } from './appCatalog';
import { HubDialog } from './HubDialog';
import { explainPluginError } from './pluginErrors';

type Translate = (key: string, params?: Record<string, string | number>) => string;

interface Props {
  t: Translate;
  app: AppItem;
  onClose: () => void;
  /** Called once the swap succeeded (the store refreshes its cards). */
  onUpdated: (toVersion: string) => void;
}

/**
 * How long the dialog waits for main to download and check the new version.
 * A release asset's download is given up to 15 min for its size
 * (`downloadTimeoutFor`, doc 201 §3b): the dialog waits that long plus the
 * releases API and the check. A late answer is still discarded, never left
 * staged.
 */
const STAGE_TIMEOUT_MS = 17 * 60_000;
const COMMIT_TIMEOUT_MS = 30_000;

type Phase =
  | { kind: 'staging' }
  | { kind: 'ready'; staged: StagedCartridgeUpdate }
  | { kind: 'committing'; staged: StagedCartridgeUpdate }
  | { kind: 'done'; toVersion: string }
  | { kind: 'error'; message: string; kept: boolean };

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT')), ms);
    p.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

const btn = (primary: boolean): CSSProperties => ({
  borderRadius: '999px', padding: '8px 16px', fontSize: '0.8rem',
  fontWeight: primary ? 600 : 500, cursor: 'pointer', outline: 'none',
  background: primary ? 'var(--accent)' : 'transparent',
  border: primary ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
  color: primary ? 'var(--bg-panel)' : 'var(--text-secondary)',
});

export function RepoUpdateDialog({ t, app, onClose, onUpdated }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: 'staging' });
  const [elapsed, setElapsed] = useState(0);
  /** The token main holds a staged copy under, until it is committed or discarded. */
  const tokenRef = useRef<string | null>(null);
  const aliveRef = useRef(true);

  const explain = (code: string | undefined) =>
    explainPluginError(code, t, (c) => `${t('hub.err.updateFailed')} ${app.displayName}: ${c ?? '?'}`);

  // Phase 1 — runs once per dialog.
  useEffect(() => {
    aliveRef.current = true;
    const started = Date.now();
    const clock = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    // The dialog can stop waiting before main stops working: a download can
    // take longer than this, and the human can close the dialog. Main keeps
    // going either way, so an answer that arrives after that is DISCARDED —
    // otherwise its staged copy waits on disk for a press that never comes.
    let gaveUp = false;
    const deadline = setTimeout(() => {
      gaveUp = true;
      clearInterval(clock);
      if (aliveRef.current) setPhase({ kind: 'error', message: t('hub.repoUpdate.timeout'), kept: true });
    }, STAGE_TIMEOUT_MS);
    const nobodyWaiting = () => gaveUp || !aliveRef.current;
    window.mnemo.plugins.stageUpdate(app.id)
      .then((res) => {
        if (res.success && res.data) {
          if (nobodyWaiting()) {
            void window.mnemo.plugins.discardUpdate(res.data.token)
              .catch((err) => console.warn('[RepoUpdate] discard of a late staging failed:', err));
            return;
          }
          tokenRef.current = res.data.token;
          setPhase({ kind: 'ready', staged: res.data });
        } else if (!nobodyWaiting()) {
          setPhase({ kind: 'error', message: explain(res.error), kept: true });
        }
      })
      .catch((err: unknown) => {
        console.error('[RepoUpdate] stageUpdate failed:', err);
        if (!nobodyWaiting()) {
          setPhase({ kind: 'error', message: explain(err instanceof Error ? err.message : String(err)), kept: true });
        }
      })
      .finally(() => { clearTimeout(deadline); clearInterval(clock); });
    return () => {
      aliveRef.current = false;
      clearTimeout(deadline);
      clearInterval(clock);
      const token = tokenRef.current;
      tokenRef.current = null;
      if (token) {
        void window.mnemo.plugins.discardUpdate(token)
          .catch((err) => console.warn('[RepoUpdate] discard on close failed:', err));
      }
    };
    // Staged once per opened dialog; `t`/`explain` changing must not re-download.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.id]);

  const busy = phase.kind === 'staging' || phase.kind === 'committing';


  const install = async (staged: StagedCartridgeUpdate) => {
    setPhase({ kind: 'committing', staged });
    try {
      const res = await withTimeout(window.mnemo.plugins.commitUpdate(staged.token), COMMIT_TIMEOUT_MS);
      // The token is spent either way: main consumed it on the attempt.
      tokenRef.current = null;
      if (!aliveRef.current) return;
      if (res.success) {
        setPhase({ kind: 'done', toVersion: staged.toVersion });
        onUpdated(staged.toVersion);
      } else {
        setPhase({ kind: 'error', message: explain(res.error), kept: true });
      }
    } catch (err) {
      console.error('[RepoUpdate] commitUpdate failed:', err);
      tokenRef.current = null;
      // A swap whose answer never came is NOT known to have kept the old copy.
      if (aliveRef.current) setPhase({ kind: 'error', message: t('hub.repoUpdate.commitUnknown'), kept: false });
    }
  };

  const section = (title: string, body: ReactNode, tone?: 'warn') => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <span style={{
        fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em',
        color: tone === 'warn' ? 'var(--accent-warning-text)' : 'var(--text-muted)',
      }}>{title}</span>
      {body}
    </div>
  );

  const staged = phase.kind === 'ready' || phase.kind === 'committing' ? phase.staged : null;

  return (
    <HubDialog
      label={t('hub.repoUpdate.title', { app: app.displayName })}
      onCancel={onClose}
      // Escape = Cancel, never while main is mid-swap.
      canCancel={phase.kind !== 'committing'}
      panelStyle={{ maxWidth: '520px', gap: '14px' }}
    >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {t('hub.repoUpdate.title', { app: app.displayName })}
          </span>
          {staged && (
            <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono, monospace)' }}>
              {staged.fromVersion || '?'} → {staged.toVersion || '?'}
            </span>
          )}
        </div>

        <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px', minHeight: 0 }}>
          {phase.kind === 'staging' && (
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              {t('hub.repoUpdate.staging', { seconds: elapsed })}
            </p>
          )}

          {staged && !staged.newer && (
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-primary)' }}>
              {t('hub.repoUpdate.notNewer', { from: staged.fromVersion || '?', to: staged.toVersion || '?' })}
            </p>
          )}

          {staged && staged.addedPermissions.length > 0 && section(
            t('hub.repoUpdate.newPermissions'),
            <>
              <p style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.5, color: 'var(--text-primary)' }}>
                {t('hub.repoUpdate.newPermissionsHint')}
              </p>
              <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.8rem', fontFamily: 'var(--font-mono, monospace)', color: 'var(--accent-warning-text)' }}>
                {staged.addedPermissions.map((p) => <li key={p}>{p}</li>)}
              </ul>
            </>,
            'warn',
          )}

          {staged && staged.removedPermissions.length > 0 && section(
            t('hub.repoUpdate.removedPermissions'),
            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.8rem', fontFamily: 'var(--font-mono, monospace)', color: 'var(--text-secondary)' }}>
              {staged.removedPermissions.map((p) => <li key={p}>{p}</li>)}
            </ul>,
          )}

          {staged && section(
            t('hub.repoUpdate.changelog'),
            staged.changelog
              ? (
                <pre style={{
                  margin: 0, padding: '10px', borderRadius: '8px', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                  fontSize: '0.76rem', lineHeight: 1.5, background: 'var(--bg-input, transparent)',
                  border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
                  fontFamily: 'var(--font-mono, monospace)',
                }}>{staged.changelog}</pre>
              )
              : <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('hub.repoUpdate.noChangelog')}</span>,
          )}

          {staged && staged.flags.length > 0 && section(
            t('hub.repoUpdate.flags'),
            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.76rem', fontFamily: 'var(--font-mono, monospace)', color: 'var(--text-secondary)' }}>
              {staged.flags.map((f) => <li key={f}>{f}</li>)}
            </ul>,
          )}

          {staged && (
            <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--text-muted)', wordBreak: 'break-all' }}>
              {t('hub.repoUpdate.source', { url: staged.gitUrl })}
              <br />
              {t('hub.repoUpdate.keepNote')}
            </p>
          )}

          {phase.kind === 'done' && (
            <p style={{ margin: 0, fontSize: '0.86rem', fontWeight: 600, color: 'var(--accent)' }}>
              ✓ {t('hub.repoUpdate.done', { app: app.displayName, to: phase.toVersion || '?' })}
            </p>
          )}

          {phase.kind === 'error' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <p style={{ margin: 0, fontSize: '0.84rem', fontWeight: 600, color: 'var(--accent-danger-text)' }}>
                {phase.message}
              </p>
              {phase.kept && (
                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('hub.repoUpdate.keptNote')}</p>
              )}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          {phase.kind === 'done' || phase.kind === 'error' ? (
            <button className="hub-action-btn" onClick={onClose} style={btn(false)}>{t('hub.repoUpdate.close')}</button>
          ) : (
            <>
              <button className="hub-action-btn" onClick={onClose} disabled={phase.kind === 'committing'} style={btn(false)}>
                {t('hub.repoUpdate.cancel')}
              </button>
              {staged && staged.newer && (
                <button
                  className="hub-action-btn"
                  onClick={() => { void install(staged); }}
                  disabled={busy}
                  style={btn(true)}
                >
                  {phase.kind === 'committing'
                    ? t('hub.repoUpdate.installing')
                    : t('hub.repoUpdate.install', { to: staged.toVersion || '?' })}
                </button>
              )}
            </>
          )}
        </div>
    </HubDialog>
  );
}
