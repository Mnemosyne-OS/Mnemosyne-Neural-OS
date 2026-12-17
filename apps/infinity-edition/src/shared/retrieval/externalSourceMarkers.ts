// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * externalSourceMarkers — how a chat prompt marks the web text it carries (doc 129).
 *
 * The chat writes a [CONSULTED PAGE] block and a [WEB SEARCH RESULTS] block at
 * the head of the prompt; main reads them back as the sources the verified-answer
 * mode checks against (`main/retrieval/externalSourceBlocks`). One spelling, two
 * sides: a marker written differently on one side would make every web source
 * disappear from the check without an error.
 *
 * No import on purpose: the renderer bundles this file.
 *
 * @module retrieval/externalSourceMarkers
 */

export const WEB_BLOCK_OPEN = '[WEB SEARCH RESULTS]';
export const WEB_BLOCK_CLOSE = '[END WEB SEARCH RESULTS]';
export const PAGE_BLOCK_OPEN = '[CONSULTED PAGE]';
export const PAGE_BLOCK_CLOSE = '[END CONSULTED PAGE]';
