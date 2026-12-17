// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * myDayModel — the pure half of the My Day screen (doc 282 lot 1): when it
 * opens on its own, and where a click on a section leads.
 *
 * No React, no IPC, no model. The briefing's own text comes from
 * `buildBriefing` (doc 154 lot 3): this screen is its fourth rendering, after
 * the voice, Telegram and the cockpit card it replaced.
 *
 * @module widgets/agenda/myDay/myDayModel
 */
import type { SectionKey } from '../briefingModel';

/**
 * Whether the screen opens on its own now: the setting is on and it has not
 * opened on its own today. A screen the person opened by hand does not count:
 * the first opening of the day is the one the app chooses.
 *
 * @param today     `YYYY-MM-DD`, local.
 * @param shownDay  The day it last opened on its own, or null.
 */
export function autoOpenDue(autoOpen: boolean, today: string, shownDay: string | null): boolean {
  return autoOpen && shownDay !== today;
}

/** The window a section leads to, or null when it leads nowhere on its own. */
export type SectionTarget = 'agenda' | 'todo' | null;

/**
 * Where a click on a section's title goes. Agents waiting are cards already on
 * the board, MnemoClima is a cartridge the person opens from the dock, and the
 * Mail window has no open-from-anywhere event yet (plannerDeepLink covers the
 * To-do and the Agenda only): none of them is a link.
 */
export function sectionTarget(key: SectionKey): SectionTarget {
  switch (key) {
    case 'agenda': return 'agenda';
    case 'todo':
    case 'promises': return 'todo';
    case 'mail':
    case 'agents':
    case 'clima': return null;
  }
}

/**
 * The module list after `fromId` is dropped on `toId` (doc 282 §18): it takes
 * the place of the one it was dropped on, and the others shift. Works on the
 * whole list by id, hidden modules included, because the grid shows only the
 * visible ones and its indexes are not the list's. Null when nothing moves.
 */
export function moveModule<T extends { id: string }>(list: readonly T[], fromId: string, toId: string): T[] | null {
  if (fromId === toId) return null;
  const from = list.findIndex((m) => m.id === fromId);
  const to = list.findIndex((m) => m.id === toId);
  if (from < 0 || to < 0) return null;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  if (!moved) return null;
  next.splice(to, 0, moved);
  return next;
}
