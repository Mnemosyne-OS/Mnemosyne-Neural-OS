// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureLearnCard — the gestures wanted at onboarding, to be learnt (Tony,
 * 30/10: « une modale qui dit tu as sélectionné les gestes, tu dois apprendre,
 * clic ici › Gestes, 20 min plus tard ou si aucune activité »).
 *
 * The onboarding never switches the camera on: it leaves an offer
 * (gestureLearnOffer). This modal brings it up 20 minutes after the first
 * board, or sooner at the first pause: a minute without mouse or keyboard
 * (main's powerMonitor, `system:idleSeconds`, read every 15 s). « Apprendre
 * les gestes » opens Settings › Gestures, where the person turns the camera on
 * and finds the guided tutorial; « Plus tard » closes it. Either answer
 * retires the offer for good.
 *
 * @module components/shell/GestureLearnCard
 */
import { useEffect, useState } from 'react';
import { Hand } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useAfterFirstBoard } from '../../lib/firstBoardClock';
import { readGestureLearnOffer, writeGestureLearnOffer } from '../../lib/gestureLearnOffer';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import { withIpcTimeout } from '../../lib/ipcTimeout';

/** The latest it comes, after the first board. */
const DELAY_MS = 20 * 60_000;
/** A pause this long brings it sooner. */
const IDLE_S = 60;
const IDLE_POLL_MS = 15_000;

/** True once the person has left mouse and keyboard alone for IDLE_S (polled while `watch`). */
function usePause(watch: boolean): boolean {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!watch || paused) return;
    let alive = true;
    const poll = () => {
      withIpcTimeout(window.mnemo.system.idleSeconds(), 'system.idleSeconds')
        .then(res => {
          if (!alive) return;
          if (!res.success) { console.warn('[gesture-learn] idle time unreadable:', res.error); return; }
          if ((res.seconds ?? 0) >= IDLE_S) setPaused(true);
        })
        .catch((err: unknown) => console.warn('[gesture-learn] idle time unreadable:', err));
    };
    const timer = setInterval(poll, IDLE_POLL_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [watch, paused]);
  return paused;
}

export default function GestureLearnCard(): JSX.Element | null {
  const { t } = useI18n();
  const [pending, setPending] = useState(() => readGestureLearnOffer() === 'pending');
  const late = useAfterFirstBoard(DELAY_MS);
  const paused = usePause(pending && !late);
  if (!pending || !(late || paused)) return null;

  const retire = (): void => { writeGestureLearnOffer('done'); setPending(false); };
  const learn = (): void => { retire(); openSettingsAt({ page: 'gestures' }); };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="gesture-learn-title" data-testid="gesture-learn-card"
      style={{ position: 'fixed', inset: 0, zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'color-mix(in srgb, var(--bg-void) 60%, transparent)', pointerEvents: 'auto' }}>
      <div style={{ width: 420, maxWidth: '90vw', padding: '20px 22px', borderRadius: 14, background: 'var(--bg-menu)', border: '1px solid color-mix(in srgb, var(--accent) 55%, transparent)', boxShadow: '0 18px 48px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Hand size={20} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <h2 id="gesture-learn-title" style={{ margin: 0, fontSize: 17, fontWeight: 650, color: 'var(--text-primary)' }}>{t('gestureLearn.title')}</h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>{t('gestureLearn.body')}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" data-testid="gesture-learn-dismiss" onClick={retire}
            style={{ padding: '10px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 13, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}>
            {t('gestureLearn.dismiss')}
          </button>
          <button type="button" data-testid="gesture-learn-open" onClick={learn}
            style={{ padding: '10px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600, background: 'var(--accent)', border: 'none', color: 'var(--bg-void)' }}>
            {t('gestureLearn.open')}
          </button>
        </div>
      </div>
    </div>
  );
}
