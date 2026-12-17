// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dataWidgetDeepLink — "put this data widget on the board" (doc 130).
 *
 * The event the canvas listens to, and the id prefix of the windows it opens.
 * Constants rather than strings typed twice: a mistyped event name is a button
 * that silently does nothing (the reason `hubDeepLink` and `plannerDeepLink`
 * give).
 *
 * ⛔ Lot 2 fires this ONLY after the human validated the spec an agent
 * proposed; nothing in the app places a data widget on its own.
 *
 * The spec travels as data. It is checked in main before a single file is
 * read, so a malformed spec opens a window that SAYS so — never a crash and
 * never a silent no-op.
 *
 * @module lib/dataWidgetDeepLink
 */

export const OPEN_DATA_WIDGET_EVENT = 'mnemo:open-data-widget';
export const DATA_WIDGET_PREFIX = 'dataw-';
/**
 * The session prefix of a data-widget PROPOSAL card, as main writes it
 * (widgets/dataWidget/dataWidgetProposal). Mirrored, not imported: that module
 * reaches node:crypto. A drift test holds the two equal.
 */
export const DATA_WIDGET_CARD_PREFIX = 'data-widget:';

/** One spec, or a batch placed together (an agent's proposal of several widgets). */
export interface OpenDataWidgetDetail {
  spec?: unknown;
  specs?: unknown[];
}

/** At most this many windows from one gesture: a batch is a small board, not a flood. */
export const MAX_BATCH = 12;

const isSpecLike = (v: unknown): boolean => !!v && typeof v === 'object' && !Array.isArray(v);

/** The specs an open event carries (objects only, at most MAX_BATCH), or [] when it carries nothing usable. */
export function dataWidgetSpecsFromEvent(e: Event): unknown[] {
  const detail = (e as CustomEvent<OpenDataWidgetDetail>).detail;
  if (!detail || typeof detail !== 'object') return [];
  const list = Array.isArray(detail.specs) ? detail.specs : 'spec' in detail ? [detail.spec] : [];
  return list.filter(isSpecLike).slice(0, MAX_BATCH);
}

/**
 * Where each window of a batch goes, as a grid inside `area` (world units):
 * columns first, as square as the count allows. Pure, so it is tested alone.
 */
export function batchGrid(n: number, area: { x: number; y: number; w: number; h: number }, gap: number): Array<{ x: number; y: number; w: number; h: number }> {
  if (n <= 0) return [];
  const cols = Math.min(n, Math.ceil(Math.sqrt(n)));
  const rows = Math.ceil(n / cols);
  const w = Math.max(1, Math.floor((area.w - gap * (cols - 1)) / cols));
  const h = Math.max(1, Math.floor((area.h - gap * (rows - 1)) / rows));
  return Array.from({ length: n }, (_, i) => ({
    x: area.x + (i % cols) * (w + gap),
    y: area.y + Math.floor(i / cols) * (h + gap),
    w,
    h,
  }));
}

/** The title a spec asks for, when it has a readable one — only for the window chrome. */
export function dataWidgetTitle(spec: unknown): string | null {
  if (!spec || typeof spec !== 'object') return null;
  const title = (spec as { title?: unknown }).title;
  return typeof title === 'string' && title.trim() ? title.trim().slice(0, 80) : null;
}

/**
 * The error codes the window has a sentence for. Anything else shows its raw
 * code ALONE: a code with no known sentence is still the truth, and hiding it
 * behind a generic "something went wrong" is how a bug report says nothing.
 */
export const DATA_WIDGET_KNOWN_CODES = [
  'WATCH_NOT_READY', 'SOURCE_NOT_DECLARED', 'SUB_ESCAPES', 'SUB_NOT_RELATIVE',
  'FOLDER_MISSING', 'FOLDER_UNREADABLE', 'READ_TIMEOUT', 'BRIDGE_TIMEOUT',
] as const;

/** The leading CODE of an error string ("SOURCE_NOT_DECLARED: …" → "SOURCE_NOT_DECLARED"), or "". */
export function dataWidgetErrorCode(error: string): string {
  const m = /^([A-Z_]+)(:|$)/.exec(error);
  return m ? (m[1] as string) : '';
}

/**
 * The size a data widget opens at, by what it draws: a KPI is a tile, a series
 * is wide, a table is tall. Screen pixels at zoom 1. An unreadable spec gets
 * the old default rather than nothing.
 */
export function dataWidgetDefaultSize(spec: unknown): { w: number; h: number } {
  const view = spec && typeof spec === 'object' ? (spec as { view?: unknown }).view : undefined;
  switch (view) {
    case 'kpi':
    case 'counter': return { w: 320, h: 250 };
    case 'timeseries': return { w: 600, h: 330 };
    case 'bars': return { w: 460, h: 330 };
    case 'table':
    case 'list': return { w: 540, h: 360 };
    default: return { w: 520, h: 420 };
  }
}

export function openDataWidget(spec: unknown): void {
  window.dispatchEvent(new CustomEvent<OpenDataWidgetDetail>(OPEN_DATA_WIDGET_EVENT, { detail: { spec } }));
}

export function openDataWidgets(specs: unknown[]): void {
  window.dispatchEvent(new CustomEvent<OpenDataWidgetDetail>(OPEN_DATA_WIDGET_EVENT, { detail: { specs } }));
}

/**
 * « This window now draws THIS spec » — the Atelier's apply (doc 131 lot 1).
 * The spec is rewritten on the window's ROW (the layout file), never kept in
 * the component: a spec edited then lost on the next restart is a tool that
 * lies about having saved. Only fired after main ACCEPTED the new spec.
 */
export const DATA_WIDGET_SPEC_EVENT = 'mnemo:data-widget-spec';

export interface DataWidgetSpecDetail {
  id: string;
  spec: unknown;
}

export function setDataWidgetSpec(id: string, spec: unknown): void {
  window.dispatchEvent(new CustomEvent<DataWidgetSpecDetail>(DATA_WIDGET_SPEC_EVENT, { detail: { id, spec } }));
}

/** The source a spec names, when it names one readably. */
export function dataWidgetSource(spec: unknown): { root: string; sub?: string } | null {
  const src = spec && typeof spec === 'object' ? (spec as { source?: unknown }).source : undefined;
  if (!src || typeof src !== 'object') return null;
  const { root, sub } = src as { root?: unknown; sub?: unknown };
  if (typeof root !== 'string' || !root.trim()) return null;
  return typeof sub === 'string' && sub.trim() ? { root, sub } : { root };
}
