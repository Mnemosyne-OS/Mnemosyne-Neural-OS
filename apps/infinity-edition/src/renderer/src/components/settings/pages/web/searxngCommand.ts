// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * searxngCommand — the exact command the Launch button runs, for anyone who
 * prefers their own terminal.
 *
 * Same container name and mount as `main/web/searxngContainer.ts`, so the app
 * still recognizes and manages an instance started this way. A value module
 * of its own (not exported from SearxngPanel.tsx) so the panel stays a pure
 * component file for Fast Refresh ([[fast-refresh-mixed-exports]], sweep G16).
 *
 * @module settings/pages/web/searxngCommand
 */
export const SEARXNG_CMD =
  'docker run -d --name mnemosyne-searxng --restart unless-stopped -p 8888:8080 ' +
  '-v ~/.mnemosyne/searxng:/etc/searxng searxng/searxng:latest';
