// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * towerTypes — what the Log viewer's panels hand each other.
 *
 * @module components/widgets/dev/logTower/towerTypes
 */
import { corePercent } from '../../../../lib/logTower/liveMap';
import type { SourceFace } from '../../../../lib/logTower/sourceFace';

/** A source ready to draw: its face, and its name already through `t()`. */
export interface NamedFace {
  face: SourceFace;
  name: string;
}

/** Stable per source id: a row keyed on it does not re-render when lines arrive. */
export type FaceLookup = (sourceId: string) => NamedFace;

export type Translate = (key: string, params?: Record<string, string | number>) => string;

export type LevelFilter = 'all' | 'warn' | 'error';

/**
 * What someone set on this screen and expects to find again: the app they
 * chose, what they typed in the filter, the level, whether the stream follows.
 *
 * Held ABOVE the panels. A panel is unmounted when its tab leaves the screen,
 * and the whole tower when the board is zoomed out: kept in the stream panel,
 * what was typed went with it (the viewer before this one kept all three).
 */
export interface TowerSession {
  selected: string | null;
  filter: string;
  level: LevelFilter;
  follow: boolean;
}

export const NEW_SESSION: TowerSession = { selected: null, filter: '', level: 'all', follow: true };

/**
 * A process's CPU, as this screen writes it: « 27 % of one core ».
 *
 * Never the bare percentage. The Diagnostics window prints the same reading as
 * a share of the whole machine (1.2 % on 22 processors): two windows writing
 * « % » for two different wholes would read as two measurements that disagree.
 * An unread share is a dash, and a sum that misses a process is written « ≥ ».
 */
export function coreText(share: number | null, floor: boolean, t: Translate): string {
  if (share === null) return '—';
  return `${floor ? '≥ ' : ''}${t('devLogs.proc.ofOneCore', { n: corePercent(share) })}`;
}

/** The hour a journal line is stamped with, as the stream prints it. */
export function clockOf(ts: number): string {
  return new Date(ts).toLocaleTimeString();
}

/**
 * When something happened, for a fact read long after it: a problem's first
 * and last occurrence, a freeze, the start of the count. The hour, followed by
 * the day once that day is not today.
 *
 * The hour alone reads a problem first seen yesterday as one of this morning
 * (the trap theiaFormat's fmtPassAt closed, sweep G12). A window left open
 * overnight keeps its problems, so the day does change under this screen.
 */
export function whenOf(ts: number, now: number): string {
  const at = new Date(ts);
  const today = new Date(now);
  const sameDay = at.getFullYear() === today.getFullYear()
    && at.getMonth() === today.getMonth()
    && at.getDate() === today.getDate();
  if (sameDay) return clockOf(ts);
  return `${clockOf(ts)} (${at.toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' })})`;
}
