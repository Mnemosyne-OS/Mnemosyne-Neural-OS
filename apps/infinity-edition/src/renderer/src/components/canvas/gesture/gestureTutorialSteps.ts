// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureTutorialSteps — what the walkthrough asks for, and what counts as
 * having done it.
 *
 * Pure and separate from the screen that draws it, for the usual two reasons:
 * a `.tsx` exporting both a component and these functions is the pair React
 * Fast Refresh refuses (doc 59's vault-tile lesson), and "did the engine
 * actually recognise this gesture" is a decision, so it is exercised without
 * a camera like every other decision in this channel.
 *
 * 🚨 A step is marked done by the ENGINE, never by a Next button. A
 * "click next when you think you did it" checklist can be honestly wrong, and
 * a learner who ticks five boxes without the tracker ever seeing a hand
 * finishes convinced the feature works.
 *
 * @module components/canvas/gesture/gestureTutorialSteps
 */
import type { GestureEngineStatus, GestureAction } from './gestureEngineStatus';
import type { StudioPlaneOp } from './gestureStudioStatus';
import type { GestureAssignments } from '../../../../../shared/gesture/gestureSettingsModel';

export type StepId =
  | 'moveWindow' | 'fullscreen' | 'pan' | 'zoom' | 'scroll' | 'recenter' | 'desktopSwitch' | 'pad' | 'close' | 'select';

export interface TutorialStep {
  id: StepId;
  labelKey: string;
  instructionKey: string;
}

/**
 * The steps, with the instruction text picked for whichever pose is
 * CURRENTLY assigned — a walkthrough teaching the two-hand recentre to
 * someone who remapped it to one hand is teaching a gesture that no longer
 * does anything.
 */
export function buildSteps(assignments: GestureAssignments): TutorialStep[] {
  return [
    // Order asked on 2026-10-01: select first (aiming and pinching is what
    // every later step uses), then the board, then ONE window by its corner,
    // then that window full screen.
    {
      id: 'select', labelKey: 'gestures.tutorial.stepSelect',
      instructionKey: assignments.select === 'openHand'
        ? 'gestures.tutorial.selectOpen' : 'gestures.tutorial.selectPinch',
    },
    { id: 'pan', labelKey: 'gestures.tutorial.stepPan', instructionKey: 'gestures.tutorial.pan' },
    { id: 'moveWindow', labelKey: 'gestures.tutorial.stepWindow', instructionKey: 'gestures.tutorial.window' },
    { id: 'fullscreen', labelKey: 'gestures.tutorial.stepFull', instructionKey: 'gestures.tutorial.full' },
    { id: 'zoom', labelKey: 'gestures.tutorial.stepZoom', instructionKey: 'gestures.tutorial.zoom' },
    { id: 'scroll', labelKey: 'gestures.tutorial.stepScroll', instructionKey: 'gestures.tutorial.scroll' },
    {
      id: 'recenter', labelKey: 'gestures.tutorial.stepRecenter',
      instructionKey: assignments.recenter === 'oneHand'
        ? 'gestures.tutorial.recenterOne' : 'gestures.tutorial.recenterTwo',
    },
    {
      id: 'desktopSwitch', labelKey: 'gestures.tutorial.stepDesktop',
      instructionKey: assignments.desktopSwitch === 'oneHand'
        ? 'gestures.tutorial.desktopOne' : 'gestures.tutorial.desktopTwo',
    },
    { id: 'pad', labelKey: 'gestures.tutorial.stepPad', instructionKey: 'gestures.tutorial.pad' },
    { id: 'close', labelKey: 'gestures.tutorial.stepClose', instructionKey: 'gestures.tutorial.fist' },
  ];
}

/** Pan and zoom are modes: the step ticks the moment the engine enters them. */
export function succeedsOnStatus(id: StepId, status: GestureEngineStatus): boolean {
  if (id === 'pan') return status.kind === 'grabbing';
  if (id === 'zoom') return status.kind === 'zooming';
  return false;
}

/**
 * The pad and the snap have no board in the studio: they tick when the
 * engine hands their operation to the practice board. The scroll ticks only
 * when the board's note actually scrolled, the finger on it
 * (TutorialPlane's `onScrolled`).
 */
export function succeedsOnPlane(id: StepId, op: StudioPlaneOp): boolean {
  if (id === 'pad') return op.kind === 'pad';
  if (id === 'close') return op.kind === 'close';
  if (id === 'fullscreen') return op.kind === 'fullscreen';
  return false;
}

/**
 * Recentre and desktop-switch are one-shot: they have no "in progress"
 * status to watch, only the announcement that they happened.
 *
 * 🚨 `select` ticks on the PRACTICE confirm, the full hold on the
 * walkthrough's own target (GesturePracticeTarget). It used to stop at "a hold
 * started" on a dock icon, to avoid opening an app mid-walkthrough — but the
 * walkthrough covers the dock, so that hold could never start. The practice
 * target runs the whole gesture and launches nothing.
 */
export function succeedsOnAction(id: StepId, action: GestureAction): boolean {
  if (id === 'recenter') return action.kind === 'recenter';
  if (id === 'desktopSwitch') return action.kind === 'desktop-step';
  if (id === 'select') return action.kind === 'practice';
  return false;
}
