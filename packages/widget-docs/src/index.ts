// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * @mnemosyne-workspace/widget-docs
 *
 * The To-do and Agenda widget files as pure arithmetic — shapes, ops,
 * snapshots, plans — shared by three consumers that must never disagree about
 * one file:
 *
 *   - the app's RENDERER (the widget stores; re-exports under
 *     `components/widgets/todo|agenda`, so nothing there moved for a reader),
 *   - the app's MAIN process (the headless path taken when no window is open),
 *   - the headless MCP DAEMON (the same path, with no app at all).
 *
 * A task filed with the app shut has to be byte-indistinguishable from one
 * filed with it open. That only holds if there is ONE implementation, which is
 * what this package is.
 *
 * Doors:
 *   `./todo/<module>` and `./agenda/<module>` — the ordinary imports. The two
 *   clusters share a few names (`appliedCount`, `dayKey`, `PlanOutcome`), so
 *   the root exposes them as namespaces rather than picking a winner.
 *   `./node` — reading and writing the files. Kept apart so a browser build
 *   never pulls `node:fs`.
 */
export * as todo from './todo/index';
export * as agenda from './agenda/index';
