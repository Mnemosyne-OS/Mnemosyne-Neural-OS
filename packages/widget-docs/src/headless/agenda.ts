// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * headless/agenda — filing, changing and reading the calendar with NO WINDOW
 * OPEN, against a root the caller has already resolved. The mirror of
 * `headless/todo`, same rules, same guards.
 *
 * 🚨 CALLERS MUST CHECK FOR A WINDOW FIRST — with one, the renderer's store is
 * the file's only writer. See `widgetFile` for why this branch is safe.
 *
 * The calendar needs no language table: an event is named by its own title,
 * never by a localised list name, so nothing here has to know what the human's
 * screen says.
 *
 * @module headless/agenda
 */
import { applyAgendaPlan, type PlannedEvent } from '../agenda/agendaPlanCore';
import { applyAgendaOps, appliedCount, type AgendaOp, type AgendaOpResult } from '../agenda/agendaOps';
import { agendaSnapshot, type AgendaSnapshotOptions, type AgendaSnapshotView } from '../agenda/agendaSnapshot';
import { emptyAgendaData, normalizeAgendaData, type AgendaData } from '../agenda/agendaShared';
import { headlessErrorCode, readWidgetFile, writeWidgetFile, AGENDA_FILE } from './widgetFile';

function read(root: string | null): { ok: true; path: string; data: AgendaData } | { ok: false; error: string } {
  const res = readWidgetFile<AgendaData>(root, AGENDA_FILE, normalizeAgendaData, emptyAgendaData);
  if (!res.ok) return { ok: false, error: headlessErrorCode(res.error) };
  return { ok: true, path: res.path, data: res.data };
}

function write(path: string, data: AgendaData, afterWrite?: () => void): boolean {
  const wrote = writeWidgetFile(path, data);
  if (wrote && afterWrite) afterWrite();
  return wrote;
}

export interface HeadlessAgendaAddResult {
  ok: boolean;
  error?: string;
  added?: number;
  skipped?: number;
  truncated?: number;
}

export function headlessAgendaAdd(
  root: string | null,
  events: PlannedEvent[],
  afterWrite?: () => void,
): HeadlessAgendaAddResult {
  const current = read(root);
  if (!current.ok) return { ok: false, error: current.error };

  const outcome = applyAgendaPlan(current.data, { events: events ?? [] });
  if (!outcome.ok) {
    return { ok: false, error: outcome.error, skipped: outcome.skipped, truncated: outcome.truncated };
  }
  if (!write(current.path, outcome.data, afterWrite)) return { ok: false, error: 'WRITE_FAILED' };
  return { ok: true, added: outcome.added, skipped: outcome.skipped, truncated: outcome.truncated };
}

export interface HeadlessAgendaOpsResult {
  ok: boolean;
  error?: string;
  results?: AgendaOpResult[];
  applied?: number;
  truncated?: number;
}

export function headlessAgendaOps(
  root: string | null,
  ops: readonly AgendaOp[],
  afterWrite?: () => void,
): HeadlessAgendaOpsResult {
  const current = read(root);
  if (!current.ok) return { ok: false, error: current.error };

  const outcome = applyAgendaOps(current.data, ops);
  const applied = appliedCount(outcome.results);
  if (applied > 0 && !write(current.path, outcome.data, afterWrite)) {
    return { ok: false, error: 'WRITE_FAILED' };
  }
  return { ok: true, results: outcome.results, applied, truncated: outcome.truncated };
}

export interface HeadlessAgendaReadResult {
  ok: boolean;
  error?: string;
  view?: AgendaSnapshotView;
}

export function headlessAgendaRead(root: string | null, opts: AgendaSnapshotOptions): HeadlessAgendaReadResult {
  const current = read(root);
  if (!current.ok) return { ok: false, error: current.error };
  return { ok: true, view: agendaSnapshot(current.data, Date.now(), opts) };
}
