// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * routineWords — what a routine run says, on screen and by the orb: its
 * report's shape and the sentences made from it. A leaf: it imports only the
 * routine types, so the confirmation dialog reads it without importing
 * routineRun, which loads that dialog (the cycle Archify found on 2026-12-10).
 * routineRun re-exports everything here: its importers did not move.
 *
 * @module lib/routineWords
 */
import type { AnyRoutineStep } from './routines';

/** A step's outcome. `code` is the refusal's code; `already` = nothing to do (a window already closed, the desktop already on screen). */
export interface StepOutcome {
  index: number;
  step: AnyRoutineStep;
  ok: boolean;
  code?: string;
  /** The words of a refusal that carries a list (MnemoPlayer names the person's playlists). */
  detail?: string;
  already?: boolean;
}

export interface RoutineReport {
  routineId: string;
  name: string;
  total: number;
  outcomes: StepOutcome[];
  /** Index of the step that refused; null when every step ran. */
  stoppedAt: number | null;
}

/** What starting a routine from a phrase did. */
export type RoutineStart =
  | { status: 'ran'; report: RoutineReport }
  /** A program or an app action not confirmed yet: the dialog is on screen, nothing ran. `programs` names both. */
  | { status: 'confirm'; programs: string[] }
  /** The routine is gone (deleted since the phrase list was read). */
  | { status: 'missing' }
  /** The confirmation dialog could not be shown: nothing ran. */
  | { status: 'failed'; code: string };

/** What the click on « Lancer » did. */
export type ConfirmOutcome =
  | { kind: 'ran'; report: RoutineReport }
  /** The routine changed since the box opened: these programs or app actions were never shown, so the box asks again. */
  | { kind: 'reask'; programs: string[]; actions: string[] }
  /** The routine was deleted meanwhile: nothing ran. */
  | { kind: 'missing' };

type T = (key: string, params?: Record<string, string | number>) => string;

/** The refusals that have their own sentence; any other code is shown as it is. */
const KNOWN_REFUSALS = new Set([
  'TIMEOUT', 'NOT_SERVED', 'NO_DESKTOP', 'AMBIGUOUS', 'NOT_INSTALLED', 'NO_BOARD', 'FULL', 'UNHEARD',
  'UNREADABLE', 'NO_LISTENER', 'NOT_ALLOWED', 'NOT_FOUND', 'NO_CARTRIDGE', 'OPEN_REFUSED', 'NO_WINDOW', 'NOT_OPEN',
  // MnemoPlayer's own refusals of playPlaylist (apps/mnemo-youtube agentFind / agent.ts).
  'NO_PLAYLIST', 'EMPTY_PLAYLIST', 'PLAYLIST_LATE', 'SPEND_REFUSED',
  // An app action of an adopted routine file (doc 154 §5.2): the door's own codes.
  'ACTION_LATE', 'NO_ACTION', 'BAD_ARGS', 'NO_SOURCE', 'BAD_DECLARATION', 'BAD_REQUEST',
]);

/** What a step does, in a few words. */
export function stepLabel(step: AnyRoutineStep, t: T): string {
  switch (step.kind) {
    case 'action': return t('routines.step.action', { name: step.label });
    case 'desktop': return t('routines.step.desktop', { name: step.name || step.id });
    case 'open': return t('routines.step.open', { name: step.label });
    case 'board': return t('routines.step.board', { name: step.label });
    case 'program': return t('routines.step.program', { name: step.label });
    case 'playlist': return t('routines.step.playlist', { name: step.name });
    case 'close': return step.target === 'all' ? t('routines.step.closeAll') : t('routines.step.close', { name: step.label });
  }
}

/**
 * A refusal in words, the code always beside it (the next step depends on it),
 * and the refusal's own words when it carries a list: MnemoPlayer names the
 * person's playlists when the one asked for is not among them.
 */
export function refusalText(code: string | undefined, t: T, detail?: string): string {
  const c = code ?? 'FAILED';
  const words = KNOWN_REFUSALS.has(c) ? `${t(`routines.refused.${c}`)} (${c})` : c;
  const extra = detail?.replace(/^[A-Z][A-Z_]+:\s*/, '').trim();
  return extra ? `${words} — ${extra}` : words;
}

/** One sentence for the whole run: every step ran, or which one stopped it and why. */
export function reportSentence(report: RoutineReport, t: T): string {
  if (report.stoppedAt === null) return t('routines.ran', { name: report.name, count: report.total });
  const o = report.outcomes[report.stoppedAt];
  return t('routines.stopped', {
    name: report.name,
    index: report.stoppedAt + 1,
    total: report.total,
    step: o ? stepLabel(o.step, t) : '?',
    reason: refusalText(o?.code, t, o?.detail),
  });
}

/** What the orb or the chat says when a phrase started a routine. */
export function startSentence(start: RoutineStart, name: string, t: T): string {
  switch (start.status) {
    case 'ran': return reportSentence(start.report, t);
    case 'confirm': return t('routines.confirmOnScreen', { name, programs: start.programs.join(', ') });
    case 'missing': return t('routines.missing', { name });
    case 'failed': return t('routines.notStarted', { name, code: start.code });
  }
}
