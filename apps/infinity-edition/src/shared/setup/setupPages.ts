// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * setup/setupPages.ts — the Settings pages an agent may open (doc 155 lot 1).
 *
 * One list for both sides: main refuses a page outside it before asking any
 * window, and the canvas refuses it again when the request arrives. Two copies
 * of a closed list drift into two different doors.
 *
 * ⚠️ NO IMPORT in this file: the renderer bundles it (same rule as
 * `selfHostedUrl.ts`). An import of electron or node here breaks the renderer
 * build, not this module's tests.
 *
 * Each page is a place where the person finishes what the agent cannot do for
 * them: paste a key (`api`), pick the folders to remember (`vaults`), install
 * an engine (`theia`, `ocr`, `video`), set the voice (`voice`), connect a
 * coding agent (`agents`). `developer` and `reset` are absent on purpose: an
 * agent has no business sending the person to the page that wipes the install.
 * @module setup/setupPages
 */

export const AGENT_SETTINGS_PAGES = ['api', 'vaults', 'voice', 'agents', 'theia', 'ocr', 'video'] as const;
export type AgentSettingsPage = (typeof AGENT_SETTINGS_PAGES)[number];

/** Whether `v` is one of the pages an agent may open. */
export function isAgentSettingsPage(v: unknown): v is AgentSettingsPage {
  return typeof v === 'string' && (AGENT_SETTINGS_PAGES as readonly string[]).includes(v);
}
