// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devPreviewAnswer — what the board does when an agent asks to open or reload
 * a cartridge preview (doc 131 lot 0b), and the answer main passes back.
 *
 * - `open`: the cartridge's window opens on the ACTIVE board (with its dev
 *   server, HMR in the frame). The answer names that board, so the agent can
 *   tell the human where to look instead of assuming « the Dev desktop ».
 * - `reload`: only a window that is OPEN on this board can be reloaded; asking
 *   for one that is not there is `NOT_OPEN` — never a silent success.
 *
 * Every request is answered, or main waits and tells the agent the app did not
 * answer. Pure apart from its deps, so it is tested alone.
 *
 * @module canvas/devPreviewAnswer
 */

export interface DevPreviewRequest { requestId: string; pluginId: string; action: 'open' | 'reload' }

export interface DevPreviewDeps {
  /** Opens the cartridge's window(s) on the active board. */
  launch: (pluginId: string) => Promise<{ success: boolean; error?: string }>;
  /** Remounts the frame of an open cartridge window. */
  reload: (pluginId: string) => void;
  /** Whether a window of this cartridge is visible on the active board. */
  isOpen: (pluginId: string) => boolean;
  /** The active board's name, or null when it has none. */
  desktopName: () => string | null;
}

export interface DevPreviewReply {
  requestId: string;
  ok: boolean;
  error?: string;
  desktop?: string | null;
  wasOpen?: boolean;
}

export function parseDevPreviewRequest(raw: unknown): DevPreviewRequest | null {
  const r = raw as Partial<DevPreviewRequest> | null;
  if (!r || typeof r.requestId !== 'string' || typeof r.pluginId !== 'string' || !r.pluginId) return null;
  if (r.action !== 'open' && r.action !== 'reload') return null;
  return { requestId: r.requestId, pluginId: r.pluginId, action: r.action };
}

export async function answerDevPreview(req: DevPreviewRequest, deps: DevPreviewDeps): Promise<DevPreviewReply> {
  const wasOpen = deps.isOpen(req.pluginId);
  const desktop = deps.desktopName();
  if (req.action === 'reload') {
    if (!wasOpen) return { requestId: req.requestId, ok: false, error: 'NOT_OPEN: the preview is not open on the board — open it first', desktop };
    deps.reload(req.pluginId);
    return { requestId: req.requestId, ok: true, desktop, wasOpen };
  }
  try {
    const r = await deps.launch(req.pluginId);
    return r.success
      ? { requestId: req.requestId, ok: true, desktop, wasOpen }
      : { requestId: req.requestId, ok: false, error: r.error ?? 'LAUNCH_FAILED', desktop };
  } catch (err) {
    return { requestId: req.requestId, ok: false, error: `LAUNCH_FAILED: ${err instanceof Error ? err.message : String(err)}`, desktop };
  }
}
