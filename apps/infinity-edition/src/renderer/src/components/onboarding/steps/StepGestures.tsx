// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepGestures — « Les gestes », after « La vision » (Tony, 30/10: the hands
 * get a category of their own). Optional: « Plus tard » skips it.
 *
 * One choice, off unless picked: drive the board with the hands. The tracking
 * models ship inside the app (assets/gesture: the hand tracker, 7.8 MB, and
 * the face detector that keeps a face from being read as a hand), so nothing
 * is downloaded. Picking them does NOT switch the camera on (Tony, 30/10): it
 * leaves an offer for the board (gestureLearnOffer), which proposes to learn
 * them in Settings › Gestures, where the person turns the camera on and the
 * guided tutorial lives. The stage on the right (GesturesStage) shows the
 * gestures with skeleton hands.
 *
 * @module components/onboarding/steps/StepGestures
 */
import { useEffect, useState } from 'react';
import { Camera, Hand, Package } from 'lucide-react';
import type { OnboardingProfile } from '../Onboarding';
import { useI18n } from '../../../i18n/useI18n';
import { writeGestureLearnOffer } from '../../../lib/gestureLearnOffer';

interface Props {
  onNext: (data: Partial<OnboardingProfile>) => void;
  /** Told as the switch moves: the stage's hands follow. */
  onGesturesChange?: (on: boolean) => void;
}

export default function StepGestures({ onNext, onGesturesChange }: Props) {
  const { t } = useI18n();
  const [on, setOn] = useState(false);

  useEffect(() => { onGesturesChange?.(on); }, [on, onGesturesChange]);

  const finish = () => {
    // Coming back to the step and unticking takes the offer back.
    writeGestureLearnOffer(on ? 'pending' : null);
    onNext({});
  };

  const note = (icon: JSX.Element, key: string) => (
    <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
      <span style={{ color: 'var(--accent)', marginTop: 1, display: 'flex' }}>{icon}</span>
      <p style={{ margin: 0, fontSize: '11px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>{t(key as Parameters<typeof t>[0])}</p>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div>
        <p style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '4px' }}>
          {t('onboarding.vision.eyebrow')}
        </p>
        <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.02em', lineHeight: 1.25, marginBottom: '4px' }}>
          {t('onboarding.gesturesStep.title')}
        </h2>
        <p style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('onboarding.gesturesStep.subtitle')}</p>
      </div>

      <button
        type="button"
        data-testid="gestures-pick"
        aria-pressed={on}
        onClick={() => setOn(v => !v)}
        style={{
          textAlign: 'left', padding: '14px 16px', borderRadius: '10px', cursor: 'pointer',
          background: on ? 'var(--accent-soft)' : 'var(--bg-surface)',
          border: `1.5px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`,
          display: 'flex', alignItems: 'center', gap: 12,
        }}
      >
        <Hand size={20} style={{ color: on ? 'var(--accent)' : 'var(--text-muted)', flexShrink: 0 }} />
        <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: '13px', fontWeight: 650, color: 'var(--text-primary)' }}>{t('onboarding.vision.gesturesName')}</span>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t(on ? 'onboarding.gesturesStep.onSub' : 'onboarding.gesturesStep.offSub')}</span>
        </span>
      </button>

      {note(<Package size={14} />, 'onboarding.gesturesStep.modelsNote')}
      {note(<Camera size={14} />, 'onboarding.gesturesStep.cameraNote')}

      <button
        type="button"
        data-testid="gestures-continue"
        onClick={finish}
        style={{ width: '100%', padding: '13px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', color: 'var(--text-primary)', fontSize: '14px', fontWeight: 500, cursor: 'pointer' }}
      >
        {t('onboarding.continue')}
      </button>
    </div>
  );
}
