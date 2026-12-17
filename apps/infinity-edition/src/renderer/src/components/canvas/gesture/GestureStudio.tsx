// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureStudio — the gesture workshop: one full-screen stage with your hands
 * drawn large, and the tools that read them as tabs (doc 106 §31.7).
 *
 * Tony, 2026-10-01: « je veux comme le screen 1 [the immersive tutorial], et
 * ce mode où l'on voit la cam fusionne tout ça ». Before, the tutorial was
 * full screen while the shape meter and the pinch calibration sat in a
 * Settings card under a camera image. Now all three are modes of this one
 * screen; the learned-gesture lots (§31.9) add theirs here.
 *
 *  - Tutorial: the guided walkthrough on a practice board
 *    (GestureTutorialContent). The pinch capture it opened on was removed
 *    the same evening: it broke the gestures after use.
 *  - My gestures: teach your own pose per action (lot 1, GestureLearnPanel),
 *    with the hand-shape meter folded under it.
 *
 * Tony, the same evening: « fusionne tous les onglets qui restent, ça sert à
 * rien ». Four tabs became these two.
 *
 * The camera image stays hidden (the stage's eye button shows a corner
 * preview): the engine reads 21 points, and 21 points is the honest picture.
 *
 * @module components/canvas/gesture/GestureStudio
 */
import { useState } from 'react';
import { GraduationCap, Sparkles } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import ImmersiveHandsStage from './ImmersiveHandsStage';
import { useImmersiveStage, STAGE_VARS } from './immersiveStageContext';
import GestureTutorialContent from './GestureTutorialContent';
import GestureLearnPanel from './GestureLearnPanel';
import type { GestureAssignments, LearnedGestures } from '../../../../../shared/gesture/gestureSettingsModel';

/** The studio's tabs, in order. */
export type StudioMode = 'tutorial' | 'learn';

export interface GestureStudioProps {
  assignments: GestureAssignments;
  /** Poses taught so far, and the writer of a new set (true when stored). */
  learned: LearnedGestures;
  onSaveLearned: (learned: LearnedGestures) => Promise<boolean>;
  /** The pinch threshold in force, which a taught pose must stay clear of. */
  pinchOpen: number;
  /** The tab it opens on. */
  initialMode?: StudioMode;
  onClose: () => void;
}

/** The full-screen workshop. */
export default function GestureStudio({
  assignments, learned, onSaveLearned, pinchOpen,
  initialMode = 'tutorial', onClose,
}: GestureStudioProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<StudioMode>(initialMode);

  const tabs: Array<{ id: StudioMode; icon: React.ReactNode; label: string }> = [
    { id: 'tutorial', icon: <GraduationCap size={13} />, label: t('gestures.studio.tutorial') },
    { id: 'learn', icon: <Sparkles size={13} />, label: t('gestures.studio.learn') },
  ];

  return (
    <ImmersiveHandsStage
      label={t('gestures.studio.title')}
      kicker={t('gestures.studio.title')}
      title={tabs.find(x => x.id === mode)?.label}
      onClose={onClose}
      headerCenter={
        <div role="tablist" style={{ display: 'flex', gap: 6 }}>
          {tabs.map(tab => {
            const active = tab.id === mode;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`gesture-studio-tab-${tab.id}`}
                data-gesture-button={`tab-${tab.id}`}
                onClick={() => setMode(tab.id)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '7px 13px', borderRadius: 999, cursor: 'pointer',
                  fontFamily: 'inherit', fontSize: 12,
                  background: active ? 'rgba(255,255,255,0.12)' : 'transparent',
                  border: `1px solid ${active ? 'rgba(255,255,255,0.36)' : 'rgba(255,255,255,0.12)'}`,
                  color: active ? '#fff' : 'rgba(255,255,255,0.55)',
                }}
              >
                {tab.icon}{tab.label}
              </button>
            );
          })}
        </div>
      }
    >
      {mode === 'tutorial' && (
        <GestureTutorialContent
          assignments={assignments}
          onFinish={onClose}
        />
      )}
      {mode === 'learn' && (
        <ToolDock>
          <GestureLearnPanel assignments={assignments} learned={learned} pinchOpen={pinchOpen} onSave={onSaveLearned} />
        </ToolDock>
      )}
    </ImmersiveHandsStage>
  );
}

/**
 * A tool laid over the bottom of the stage: the hands stay visible above it,
 * and a line says when none is in view (the first question in front of a
 * webcam).
 */
function ToolDock({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const { handsSeen, hasStream, aspect } = useImmersiveStage();
  return (
    <>
      <div style={{ position: 'relative', zIndex: 2, flex: 1, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}>
        <p data-testid="gesture-studio-hands" style={{ margin: '4px 0 0', fontSize: 12.5, color: 'rgba(255,255,255,0.5)' }}>
          {!hasStream || aspect === null ? t('gestures.tutorial.waitingCamera')
            : !handsSeen ? t('gestures.tutorial.noHands')
            : ''}
        </p>
      </div>
      <div style={{ position: 'relative', zIndex: 2, display: 'flex', justifyContent: 'center', padding: '0 26px 24px' }}>
        <div style={{
          ...STAGE_VARS,
          width: 'min(760px, 100%)', maxHeight: '46vh', overflowY: 'auto',
          padding: '14px 18px', borderRadius: 14,
          background: 'rgba(14,14,22,0.82)', border: '1px solid rgba(255,255,255,0.12)',
          backdropFilter: 'blur(6px)',
        }}>
          {children}
        </div>
      </div>
    </>
  );
}
