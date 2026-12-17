// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureTutorialContent — the guided walkthrough, as one mode of the gesture
 * studio (GestureStudio, on ImmersiveHandsStage).
 *
 * Moved out of GestureImmersiveTutorial on 2026-10-01 when the stage became a
 * shell; the rules are the ones that file carried:
 *
 * 🚨 NOT A SANDBOX. Every step that succeeds is the REAL gesture: pan really
 * pans the canvas underneath. `select` runs the full hold on a practice
 * target that launches nothing (GesturePracticeTarget.tsx).
 *
 * 🚨 A step is ticked by the ENGINE (a status or an action), never by a
 * button.
 *
 * 🎭 Four different things to say under the instruction, and « waiting » is
 * only one: done, the engine is down, no camera yet, no hand in frame.
 *
 * @module components/canvas/gesture/GestureTutorialContent
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Hand, Move, Maximize2, ZoomIn, Crosshair, LayoutGrid, MousePointerClick, ArrowUpDown, Grid3x3, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import {
  GESTURE_ENGINE_STATUS_EVENT, GESTURE_ACTION_EVENT,
  type GestureEngineStatus, type GestureAction,
} from './gestureEngineStatus';
import { buildSteps, succeedsOnStatus, succeedsOnAction, succeedsOnPlane, type StepId } from './gestureTutorialSteps';
import { STUDIO_PLANE_EVENT, type StudioPlaneOp } from './gestureStudioStatus';
import GesturePracticeTarget from './GesturePracticeTarget';
import TutorialPlane from './TutorialPlane';
import SpreadMeter from './SpreadMeter';
import SpreadIllustration from './SpreadIllustration';
import { useImmersiveStage } from './immersiveStageContext';
import type { GestureAssignments } from '../../../../../shared/gesture/gestureSettingsModel';

const STEP_ICONS: Record<StepId, typeof Hand> = {
  moveWindow: Move,
  fullscreen: Maximize2,
  pan: Hand,
  zoom: ZoomIn,
  scroll: ArrowUpDown,
  recenter: Crosshair,
  desktopSwitch: LayoutGrid,
  pad: Grid3x3,
  close: X,
  select: MousePointerClick,
};

export interface GestureTutorialContentProps {
  assignments: GestureAssignments;
  /** « Finish » on the last step. */
  onFinish: () => void;
}

/** The steps, the live instruction, and Previous / Next. */
export default function GestureTutorialContent({ assignments, onFinish }: GestureTutorialContentProps) {
  const { t } = useI18n();
  const { engineStatus, hasStream, aspect, handsSeen } = useImmersiveStage();
  const steps = useMemo(() => buildSteps(assignments), [assignments]);
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<boolean[]>(() => steps.map(() => false));

  const markCurrentDone = useCallback(() => {
    setDone(prev => (prev[index] ? prev : prev.map((v, i) => (i === index ? true : v))));
  }, [index]);

  // The assignment could change while this is open: a stale instruction for
  // a pose that no longer applies would be worse than resetting progress.
  useEffect(() => { setDone(steps.map(() => false)); }, [steps]);

  useEffect(() => {
    const step = steps[index];
    if (!step) return;
    const onStatus = (e: Event) => {
      if (succeedsOnStatus(step.id, (e as CustomEvent<GestureEngineStatus>).detail)) markCurrentDone();
    };
    const onAction = (e: Event) => {
      if (succeedsOnAction(step.id, (e as CustomEvent<GestureAction>).detail)) markCurrentDone();
    };
    const onPlane = (e: Event) => {
      if (succeedsOnPlane(step.id, (e as CustomEvent<StudioPlaneOp>).detail)) markCurrentDone();
    };
    window.addEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
    window.addEventListener(GESTURE_ACTION_EVENT, onAction);
    window.addEventListener(STUDIO_PLANE_EVENT, onPlane);
    return () => {
      window.removeEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
      window.removeEventListener(GESTURE_ACTION_EVENT, onAction);
      window.removeEventListener(STUDIO_PLANE_EVENT, onPlane);
    };
  }, [index, steps, markCurrentDone]);

  const step = steps[index];
  if (!step) return null;
  const isLast = index === steps.length - 1;
  const failed = engineStatus.kind === 'camera-error' || engineStatus.kind === 'load-error';

  return (
    <>
      {/* The board steps move a practice board, since the real one is cut
          while the studio is open (2026-10-01: « un widget qui se déplace »). */}
      {/* The example hand, small, in the top-left corner (2026-10-01). */}
      {step.id === 'fullscreen' && <SpreadIllustration />}
      {step.id !== 'select' && <TutorialPlane bigNote={step.id === 'scroll'} padStep={step.id === 'pad'} onScrolled={markCurrentDone}
        onWindowMoved={step.id === 'moveWindow' ? markCurrentDone : undefined} />}
      <div style={{
        position: 'relative', zIndex: 2, flex: 1,
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'flex-start', padding: '4px 26px 0',
        pointerEvents: 'none',
      }}>
        <div style={{ fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.42)', marginBottom: 10 }}>
          {t('gestures.tutorial.stepOf', { n: index + 1, total: steps.length })}
        </div>
        <p style={{
          margin: 0, maxWidth: 620, textAlign: 'center',
          fontSize: 21, lineHeight: 1.4, fontWeight: 300,
          textShadow: '0 2px 24px rgba(0,0,0,0.9)',
        }}>
          {t(step.instructionKey)}
        </p>

        <div style={{
          marginTop: 16, display: 'flex', alignItems: 'center', gap: 8,
          fontSize: 12.5, letterSpacing: '0.02em',
          color: done[index] ? 'hsl(140,60%,62%)' : 'rgba(255,255,255,0.5)',
        }}>
          {done[index] && <Check size={15} />}
          <span>
            {done[index] ? t('gestures.tutorial.success')
              : failed ? t('gestures.tutorial.engineDown')
              : !hasStream || aspect === null ? t('gestures.tutorial.waitingCamera')
              : !handsSeen ? t('gestures.tutorial.noHands')
              : t('gestures.tutorial.waiting')}
          </span>
        </div>


        {/* Previous / Next, large and in the middle of the screen: the bottom
            edge is where the hand leaves the camera (2026-10-01). */}
        <div style={{ marginTop: 34, display: 'flex', gap: 28, justifyContent: 'center', pointerEvents: 'auto' }}>
          <button
            type="button"
            data-testid="gesture-tutorial-previous"
            data-gesture-button="previous"
            onClick={() => setIndex(i => Math.max(0, i - 1))}
            disabled={index === 0}
            style={{ ...bigBtn, opacity: index === 0 ? 0.3 : 1, cursor: index === 0 ? 'default' : 'pointer' }}
          >
            {t('gestures.tutorial.previous')}
          </button>
          <button
            type="button"
            data-testid="gesture-tutorial-next"
            data-gesture-button="next"
            onClick={() => (isLast ? onFinish() : setIndex(i => Math.min(steps.length - 1, i + 1)))}
            style={{ ...bigBtn, background: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.5)', fontWeight: 600 }}
          >
            {isLast ? t('gestures.tutorial.finish') : t('gestures.tutorial.next')}
          </button>
        </div>

        {/* How far apart the fingers are, live (« le plein écran marche pas »). */}
        {step.id === 'fullscreen' && <SpreadMeter />}
      </div>

      {/* The select step aims at a target of its own: the dock is under the
          black-out, out of sight and out of reach of the engine's aim. */}
      {step.id === 'select' && <GesturePracticeTarget done={done[index] === true} />}

      <div style={{ position: 'relative', zIndex: 2, padding: '0 26px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          {steps.map((s, i) => {
            const Icon = STEP_ICONS[s.id];
            const active = i === index;
            const finished = done[i];
            return (
              <button
                key={s.id}
                type="button"
                data-gesture-button={`step-${s.id}`}
                onClick={() => setIndex(i)}
                aria-current={active ? 'step' : undefined}
                style={{
                  display: 'flex', alignItems: 'center', gap: 7,
                  padding: '8px 13px', borderRadius: 999, cursor: 'pointer',
                  fontFamily: 'inherit', fontSize: 11.5,
                  background: active ? 'rgba(255,255,255,0.10)' : 'transparent',
                  border: `1px solid ${active ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.12)'}`,
                  color: finished ? 'hsl(140,60%,66%)' : active ? '#fff' : 'rgba(255,255,255,0.5)',
                }}
              >
                {finished ? <Check size={13} /> : <Icon size={13} />}
                <span>{t(s.labelKey)}</span>
              </button>
            );
          })}
        </div>

      </div>
    </>
  );
}

/** A target a hand can rest on: wide, tall, in the reachable middle. */
const bigBtn: React.CSSProperties = {
  minWidth: 220, padding: '24px 44px', borderRadius: 18, cursor: 'pointer',
  background: 'rgba(255,255,255,0.04)', border: '1.5px solid rgba(255,255,255,0.25)',
  color: '#fff', fontSize: 22, fontFamily: 'inherit',
};
