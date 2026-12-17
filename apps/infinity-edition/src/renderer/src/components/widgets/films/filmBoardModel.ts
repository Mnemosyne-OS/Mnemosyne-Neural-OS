// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * films/filmBoardModel.ts — the pure side of the Films window (doc 200): the
 * steps bar, the key of a check's sentence, and how numbers are written.
 *
 * @module widgets/films/filmBoardModel
 */
import type { Check, FilmStatus, Stage } from '../../../../../shared/filmProject/filmStatus';

/** The steps of a film, in order. `idea` is behind every registered film; `published` comes with lot 5. */
export const STEPS = ['idea', 'script', 'voice', 'montage', 'render', 'review', 'approved', 'published'] as const;
export type Step = (typeof STEPS)[number];

/** Each step's place against the film's stage: done, the one it is at, or still ahead. */
export function stepStates(stage: Stage): { step: Step; at: 'done' | 'now' | 'ahead' }[] {
  const now = STEPS.indexOf(stage);
  return STEPS.map((step, i) => ({ step, at: i < now ? 'done' : i === now ? 'now' : 'ahead' }));
}

/** The i18n key of a check's sentence: one per outcome, `unchecked` when it did not run. */
export function checkKey(c: Check): string {
  return `films.check.${c.code}.${c.ok === null ? 'unchecked' : c.ok ? 'ok' : 'fault'}`;
}

/** `8.65` → `0:08.65` (a film is cut to the hundredth); null → `—` (never a made-up 0). */
export function clock(s: number | null): string {
  if (s === null) return '—';
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest < 10 ? '0' : ''}${rest.toFixed(2)}`;
}

/** Dollars, to the cent when above one, to a tenth of a cent below. */
export function usd(v: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 3 : 2 }).format(v);
}

/** The name of a file in a path, whatever its separators. */
export function baseName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}

/** A shot or part length: `8 s` under a minute, `5:40` above; null → `—` (never a made-up 0). */
export function length(s: number | null): string {
  if (s === null) return '—';
  // Round first: 59.6 is a minute, never « 60 s ».
  const r = Math.round(s);
  if (r < 60) return `${r} s`;
  const rest = r % 60;
  return `${Math.floor(r / 60)}:${rest < 10 ? '0' : ''}${rest}`;
}

/** `6 s`, or `6 s – 8 s` when the cut may run longer; `—` when nothing is known. */
export function lengthSpan(min: number | null, max: number | null): string {
  if (min === null || max === null) return '—';
  return min === max ? length(min) : `${length(min)} – ${length(max)}`;
}

/**
 * A film shot with a camera has only its `scenario.json` (doc 200 §14): no
 * script, voice, montage or render to make here. Its board then shows the
 * scenario, not a column of pieces all « Missing ». The first piece that
 * exists brings the pieces back.
 */
export function scenarioOnly(s: Pick<FilmStatus, 'scenario' | 'pieces'>): boolean {
  return !!s.scenario && s.pieces.every((p) => p.kind === 'reviews' || p.state === 'missing');
}
