// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatWebPrereqNotice — says web search cannot run BEFORE a question is spent on it.
 *
 * The failure it removes: switch web search on, forget that its SearXNG instance
 * lives in Docker, ask a real question, wait — and get an error instead of an
 * answer. The prerequisite was knowable the moment the switch was flipped.
 *
 * So the probe runs on activation, and the notice names the ONE thing that is
 * missing, with the action that fixes it where the action exists. Nothing is
 * blocked: web mode stays on, because a machine whose daemon is starting will
 * work in ten seconds and a notice is not a veto.
 *
 * It stays silent when the probe could not answer — see webPrereq.
 *
 * @module chat/ChatWebPrereqNotice
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import {
  interpretWebPrereq,
  invalidateWebPrereqCache,
  isStartable,
  probeSearxngStatus,
  shouldWarn,
  type WebPrereqVerdict,
} from './webPrereq';

interface Props {
  t: (key: string) => string;
  /** Web search is switched on ('auto' or 'on') — the only time this matters. */
  active: boolean;
  /** Configured provider; Docker concerns 'searxng', the install concerns 'hermes'. */
  provider: string | null;
}

export function ChatWebPrereqNotice({ t, active, provider }: Props): JSX.Element | null {
  const [verdict, setVerdict] = useState<WebPrereqVerdict>('unknown');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  const aliveRef = useRef(true);
  // 🪤 Raised in the body, not only lowered in the cleanup: written the short
  // way this is a ONE-WAY switch, and any re-run of the effect (a hot reload,
  // a future StrictMode) leaves it false forever, after which every async
  // result is dropped in silence. Cost a night in the image studio, 2026-08-27.
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  // Per-invocation generation: `aliveRef` only guards UNMOUNT, not a NEWER
  // check() started before an OLDER one's `await probeSearxngStatus()`
  // returns. Toggling active off (which resolves instantly via the early
  // return) then quickly back on again — or a provider change — used to let
  // the slower, now-stale probe land last and overwrite the fresher verdict,
  // e.g. re-showing the Docker warning right after the newer check cleared it.
  const checkGenRef = useRef(0);

  const check = useCallback(async function checkImpl() {
    const gen = ++checkGenRef.current;
    if (active && provider === 'hermes') {
      // A file probe in main — cheap, no cache needed.
      let hermesInstalled: boolean | null = null;
      try {
        const r = await window.mnemo.hermes.status();
        hermesInstalled = r?.success && r.data ? !!r.data.installed : null;
      } catch (err) {
        console.warn('[ChatWebPrereqNotice] Hermes status probe failed:', err);
      }
      if (!aliveRef.current || checkGenRef.current !== gen) return;
      setVerdict(interpretWebPrereq({ provider, status: null, hermesInstalled }));
      return;
    }
    if (!active || provider !== 'searxng') {
      if (checkGenRef.current === gen) setVerdict('ok');
      return;
    }
    const status = await probeSearxngStatus();
    if (!aliveRef.current || checkGenRef.current !== gen) return;
    setVerdict(interpretWebPrereq({ provider, status }));
  }, [active, provider]);

  // Runs when web search is switched on, and when the provider changes under it.
  // Not on a timer: the state moves only when a human starts or stops something,
  // and each probe costs two `docker` invocations.
  useEffect(() => {
    check().catch(err => console.error('[ChatWebPrereqNotice] check failed:', err));
  }, [check]);

  /** Pull + run the container, reporting the phase (an image pull takes minutes). */
  const start = useCallback(async function startImpl() {
    setBusy(true);
    setPhase(null);
    const off = window.mnemo.web.onSearxngProgress?.((p: { phase: string }) => {
      if (aliveRef.current) setPhase(p.phase);
    });
    try {
      const res = await window.mnemo.web.searxngStart();
      if (!res?.success || !res.data?.ok) {
        console.error('[ChatWebPrereqNotice] searxng start failed:', res?.error ?? res?.data?.error);
      }
    } catch (err) {
      console.error('[ChatWebPrereqNotice] searxng start threw:', err);
    } finally {
      off?.();
      // Re-probe rather than assume: a start that reported success but left the
      // container down must not be rendered as a working search.
      invalidateWebPrereqCache();
      await check().catch(() => { /* the notice simply stays as it was */ });
      if (aliveRef.current) { setBusy(false); setPhase(null); }
    }
  }, [check]);

  const recheck = useCallback(() => {
    invalidateWebPrereqCache();
    check().catch(err => console.error('[ChatWebPrereqNotice] recheck failed:', err));
  }, [check]);

  if (!shouldWarn(verdict)) return null;

  const message = verdict === 'hermes-missing' ? t('chat.webPrereq.hermesMissing')
    : verdict === 'docker-missing' ? t('chat.webPrereq.dockerMissing')
    : verdict === 'docker-stopped' ? t('chat.webPrereq.dockerStopped')
    : t('chat.webPrereq.containerStopped');

  const actionLabel = busy
    ? (phase ? t(`chat.webPrereq.phase.${phase}`) : t('chat.webPrereq.starting'))
    : isStartable(verdict) ? t('chat.webPrereq.start')
    : verdict === 'docker-missing' || verdict === 'hermes-missing' ? t('chat.webPrereq.openSettings')
    : t('chat.webPrereq.recheck');

  const onAction = busy ? undefined
    : isStartable(verdict) ? start
    : verdict === 'docker-missing' || verdict === 'hermes-missing' ? () => openSettingsAt({ page: 'web' })
    : recheck;

  return (
    <div
      onPointerDown={e => e.stopPropagation()}
      style={{
        display: 'flex', alignItems: 'center', gap: '8px',
        padding: '7px 12px', flexShrink: 0,
        borderTop: '1px solid var(--accent-warning-border)',
        background: 'var(--accent-warning-bg)',
      }}
    >
      {/* --accent-warning-text is a real token in both themes; --text-muted at
          2.16:1 would make the one line that matters the hardest to read. */}
      <span style={{
        flex: 1, minWidth: 0, fontSize: '10.5px', lineHeight: 1.4,
        color: 'var(--accent-warning-text, #f59e0b)',
      }}>{message}</span>
      <button
        type="button"
        onClick={onAction}
        disabled={busy}
        style={{
          flexShrink: 0, padding: '4px 10px', borderRadius: '6px',
          fontSize: '9.5px', fontWeight: 600, letterSpacing: '0.04em',
          textTransform: 'uppercase', cursor: busy ? 'wait' : 'pointer',
          background: 'transparent',
          border: '1px solid var(--accent-warning-border)',
          color: 'var(--accent-warning-text, #f59e0b)',
          transition: 'background 150ms',
          opacity: busy ? 0.7 : 1,
        }}
      >{actionLabel}</button>
    </div>
  );
}
