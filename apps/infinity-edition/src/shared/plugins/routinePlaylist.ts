// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * routinePlaylist — the ONE cartridge action a routine runs (doc 154 lot 5),
 * as constants both sides read: main's door (`daily:playPlaylist`) and the
 * renderer's runner and editor. No import, so the renderer bundles it like
 * `boardAgentActions`.
 *
 * @module shared/plugins/routinePlaylist
 */

/** MnemoPlayer's id, bare (the door resolves the scoped install). */
export const ROUTINE_PLAYLIST_CARTRIDGE = 'mnemo-youtube';
export const ROUTINE_PLAYLIST_ACTION = 'playPlaylist';
/** MnemoPlayer declares `maxLength: 120` for the name (pinned by a test against its manifest). */
export const PLAYLIST_NAME_MAX = 120;
/**
 * The budget main gives the agents' door for one playlist step: opening a
 * closed MnemoPlayer, waiting for it to serve, then the call itself.
 */
export const ROUTINE_PLAYLIST_BUDGET_MS = 40_000;
/**
 * How long the renderer waits for main's answer. The door may overrun its
 * budget by one call's floor (`MIN_CALL_MS`, 15 s: the last call always gets
 * at least that), so the renderer waits past it: it must never say « stopped »
 * while main's call is still in flight and may yet start the music.
 */
export const ROUTINE_PLAYLIST_WAIT_MS = ROUTINE_PLAYLIST_BUDGET_MS + 25_000;

/**
 * An app action step of a routine file (doc 154 §5.2, `daily:runAction`): the
 * same budget and the same wait as the playlist, for the same reason (a closed
 * app is opened and waited for).
 */
export const ROUTINE_ACTION_BUDGET_MS = ROUTINE_PLAYLIST_BUDGET_MS;
export const ROUTINE_ACTION_WAIT_MS = ROUTINE_PLAYLIST_WAIT_MS;
/** The longest arguments of one action step, as JSON. */
export const ROUTINE_ACTION_ARGS_MAX = 4000;
/** The longest app id and action name a step may carry (the catalog's own bounds). */
export const ROUTINE_ACTION_APP_MAX = 200;
export const ROUTINE_ACTION_NAME_MAX = 40;
