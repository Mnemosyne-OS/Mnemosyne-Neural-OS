// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceTaskTarget — where a SPOKEN task lands, and what the orb says back.
 *
 * "Ajoute une tâche …" used to write into `catKeys(data)[0]`: the first tab in
 * the human's own ORDER. Anyone who had dragged "Perso" or a custom list to
 * the front got their spoken tasks filed there, and the confirmation never
 * said which list — the task was simply somewhere. The target is now the
 * backlog's default list (what `addTask(defaultList, …)` in voiceCommands was
 * documented to mean all along), and the confirmation names it, in the
 * caller's language rather than in one of three hard-coded ones.
 *
 * Pure: the store is read by the caller, the translator is injected.
 */
import { BUILTIN_KEYS, catLabel, findCategory, type TabKey, type TodoCategory, type TodoData } from '../../widgets/todo/todoShared';

/** The locale key of the spoken confirmation. `{{list}}` and `{{task}}`. */
export const TASK_ADDED_KEY = 'voiceAgent.cmd.taskAdded';

/**
 * The default list, by key, with the name the tab strip shows for it — a
 * renamed "WIP" is confirmed under its new name, and the three originals keep
 * following the app's language through `t`.
 */
export function spokenTaskTarget(
  data: TodoData,
  t: (key: string) => string,
): { key: TabKey; label: string } {
  const key: TabKey = BUILTIN_KEYS[0];
  const fallback: TodoCategory = { key, color: '' };
  const cat = findCategory(data, key) ?? fallback;
  return { key, label: catLabel(cat, t) };
}

/**
 * The confirmation line. `t` echoes the key path back when a locale has no
 * entry, and a translator-less caller gets '' — both fall back to the
 * trigger's own language-detected line so the orb never speaks a key path.
 */
export function spokenTaskAdded(
  t: (key: string, params?: Record<string, string | number>) => string,
  task: string,
  list: string,
  fallback: string,
): string {
  const line = t(TASK_ADDED_KEY, { task, list });
  return line && line !== TASK_ADDED_KEY ? line : fallback;
}
