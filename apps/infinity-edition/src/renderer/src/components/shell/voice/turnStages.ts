// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * turnStages — the reducer behind the orb's pipeline readout.
 *
 * Pure: no React, no window.mnemo. It turns the stream of `model:inferStage`
 * ticks into an ordered, de-duplicated list of what this turn has done and what
 * it is doing right now.
 *
 * 🚨 Why a reducer and not a single "current stage" string: the question a
 * waiting user actually asks is not "what is it doing" but "how far along is
 * it, and is it stuck". One label answers neither. A list where the finished
 * steps stay visible answers both — a model load that has been pending for two
 * minutes reads as pending, under four steps that completed in milliseconds.
 */

/** A stage as it reaches the renderer. `detail` is optional and factual. */
export interface StageTick { stage: string; detail?: string }

export interface TurnStep {
  /** The raw id from main. Unknown ids are KEPT, never dropped — see below. */
  stage: string;
  detail?: string;
  /** Wall-clock ms since this step started; only meaningful while pending. */
  startedAt: number;
  done: boolean;
}

/**
 * The stages main currently emits, in the order they happen. Used only to give
 * each a translated label.
 *
 * 🪤 A stage id NOT in this list is still displayed, with its raw id as the
 * label. Main and the renderer are separate builds with no shared type, so a
 * stage added on one side and unknown to the other must degrade to an ugly
 * label rather than to silence — a step that vanishes from the readout is worse
 * than a step that reads badly, because the readout is what says "not stuck".
 */
export const KNOWN_STAGES = [
  'embedding', 'memory_search', 'memory_rerank', 'focus',
  // Theia's image search (doc 31 §13.3): sent only when the image channel is
  // actually consulted, so a machine without it never lists the step.
  'image_search', 'compiling',
  // Sent by modelHandlers itself, just before the model layer takes the turn
  // (`model:inferStage` { stage: 'inference' }): it read as the raw id.
  'inference', 'model_load', 'inferring',
] as const;

/** i18n key for a stage, or undefined when the id is unknown to this build. */
export function stageKey(stage: string): string | undefined {
  return (KNOWN_STAGES as readonly string[]).includes(stage) ? `voiceAgent.stage.${stage}` : undefined;
}

/**
 * Fold one tick into the list.
 *
 * A new tick closes every previous step: main emits a stage when it STARTS, and
 * the stages of a turn are sequential, so the arrival of the next one is the
 * completion of the last. That is inference from the protocol, not a guess —
 * and it is why `done` is never set from a timer.
 *
 * A repeated stage id updates the existing step (its detail arrives with, or
 * just after, the stage itself) instead of appending a duplicate.
 */
export function applyStage(steps: TurnStep[], tick: StageTick, now: number): TurnStep[] {
  const closed = steps.map(s => (s.done ? s : { ...s, done: true }));
  const at = closed.findIndex(s => s.stage === tick.stage);
  if (at >= 0) {
    // Same stage again: keep its position and its start, refresh what it says.
    const prev = closed[at] as TurnStep;
    closed[at] = { ...prev, detail: tick.detail ?? prev.detail, done: false };
    return closed;
  }
  return [...closed, { stage: tick.stage, detail: tick.detail, startedAt: now, done: false }];
}

/**
 * Close the turn: everything is done, nothing is pending.
 *
 * ⚠️ Called when the answer arrives, NOT when the last stage does. The final
 * stage ('inferring') has no successor to close it, so without this the panel
 * would show the model as still working through the whole spoken reply.
 */
export function closeTurn(steps: TurnStep[]): TurnStep[] {
  return steps.map(s => (s.done ? s : { ...s, done: true }));
}

/** The step still running, if any. */
export function pendingStep(steps: TurnStep[]): TurnStep | undefined {
  return steps.find(s => !s.done);
}
