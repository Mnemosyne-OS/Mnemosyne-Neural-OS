// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * screenLook — puts « qu'est-ce que je regarde ? » on screen (doc 154 lot 7).
 *
 * Same pattern as lib/routineConfirm: its own root on `document.body`, out of
 * the plane, its dialog in a lazy chunk. The orb, the chat and the plane menu
 * all open it; none of them waits: the person checks the picture there and
 * sends it themselves (a voice turn never waits on a human).
 *
 * One dialog at a time: a second request replaces the first, and the first
 * picture goes with its dialog (nothing is kept).
 *
 * @module lib/screenLook
 */
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

let current: { root: Root; host: HTMLElement } | null = null;

function close(): void {
  const c = current;
  current = null;
  if (!c) return;
  c.root.unmount();
  c.host.remove();
}

/**
 * Opens the dialog. Resolves true once it is on screen, false when its chunk
 * could not be loaded (the caller says so; nothing was captured).
 *
 * @param opts.question What the person asked, when they asked by voice or typed it.
 */
export async function openScreenLook(opts: { question?: string } = {}): Promise<boolean> {
  let Dialog: typeof import('../components/screen/ScreenLookDialog').default;
  try {
    Dialog = (await import('../components/screen/ScreenLookDialog')).default;
  } catch (err) {
    console.error('[screenLook] the dialog could not be loaded:', err);
    return false;
  }
  close();
  const host = document.createElement('div');
  host.setAttribute('data-screen-look', '');
  document.body.appendChild(host);
  const root = createRoot(host);
  current = { root, host };
  root.render(createElement(Dialog, { ...(opts.question ? { question: opts.question } : {}), onClose: close }));
  return true;
}

/** Tests only. */
export function __closeScreenLook(): void {
  close();
}
