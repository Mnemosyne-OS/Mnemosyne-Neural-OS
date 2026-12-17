// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Reading and writing the widget files on a real filesystem.
 *
 * Kept in its own entry so a browser build never pulls `node:fs`: the
 * renderer imports `./todo/*` and `./agenda/*`, the app's main process and
 * the headless MCP daemon import this.
 *
 * Every function takes the widget-file ROOT as a string (or `null` for "no
 * workspace configured"). Resolving that root — `profile.json`, the vault root
 * config — is the caller's job, so this package depends on nothing but node.
 */
export { resolveWidgetFileRoot, type RootConfigReader } from './headless/widgetRoot';

export {
  TODO_FILE,
  AGENDA_FILE,
  headlessErrorCode,
  readWidgetFile,
  writeWidgetFile,
  type HeadlessError,
  type HeadlessRead,
} from './headless/widgetFile';

export {
  headlessTodoAdd,
  headlessTodoOps,
  headlessTodoRead,
  type HeadlessAddRequest,
  type HeadlessAddResult,
  type HeadlessOpsResult,
  type HeadlessReadResult,
} from './headless/todo';

export {
  headlessAgendaAdd,
  headlessAgendaOps,
  headlessAgendaRead,
  type HeadlessAgendaAddResult,
  type HeadlessAgendaOpsResult,
  type HeadlessAgendaReadResult,
} from './headless/agenda';
