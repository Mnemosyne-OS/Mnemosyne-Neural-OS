// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaLayers — every calendar the Agenda shows is a LAYER (doc 168 lot 4):
 * the appointments made here, each synced Google calendar, each ICS or CalDAV
 * source. A layer has a colour and an eye.
 *
 * - The colour is the calendar's own; an appointment's colour, when the person
 *   chose one, wins over it.
 * - A hidden layer is a VIEW choice: its appointments stay in the file, ring
 *   their reminders, and come back with the eye. Nothing is deleted.
 *
 * @module widgets/agenda/agendaLayers
 */
import type { AgendaEvent } from './agendaShared';

export const LOCAL_LAYER = 'local';

/** The layer an appointment belongs to: `local`, `google:<calendar>`, `ics:<source>`, `caldav:<source>`. */
export function layerKeyOf(sourceId: string | undefined): string {
  if (!sourceId) return LOCAL_LAYER;
  if (sourceId.startsWith('google:')) {
    const rest = sourceId.slice('google:'.length);
    const cut = rest.lastIndexOf(':');
    return cut > 0 ? `google:${rest.slice(0, cut)}` : 'google:primary';
  }
  for (const prefix of ['ics:', 'caldav:']) {
    if (sourceId.startsWith(prefix)) {
      const rest = sourceId.slice(prefix.length);
      const cut = rest.indexOf(':');
      return `${prefix}${cut > 0 ? rest.slice(0, cut) : rest}`;
    }
  }
  return LOCAL_LAYER;
}

export interface Layer {
  key: string;
  /** Null = said by the caller's own words (« Cet agenda », « Mon agenda »). */
  name: string | null;
  color?: string;
}

/**
 * The appointments to draw: hidden layers out, each kept appointment with its
 * layer's colour when it has none of its own. The SAME array back when nothing
 * is hidden and no colour is filled, so memoised views do not redraw.
 */
export function applyLayers(
  events: readonly AgendaEvent[],
  hidden: ReadonlySet<string>,
  colors: ReadonlyMap<string, string>,
): readonly AgendaEvent[] {
  let changed = false;
  const out: AgendaEvent[] = [];
  for (const e of events) {
    const key = layerKeyOf(e.sourceId);
    if (hidden.has(key)) { changed = true; continue; }
    const color = e.color ? undefined : colors.get(key);
    if (color) { out.push({ ...e, color }); changed = true; } else out.push(e);
  }
  return changed ? out : events;
}
