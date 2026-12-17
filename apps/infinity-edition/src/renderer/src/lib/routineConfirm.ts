// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * routineConfirm — puts the first-run confirmation of a routine that launches
 * a program on screen (doc 154 lot 5, doc 121 §7: « je lance Discord ? »), or
 * that runs the app actions of a file version not confirmed yet (doc 154 §5.2).
 *
 * Mounted on its own root on `document.body`, out of the plane: the phrase can
 * come from the orb (fullscreen) or the chat, and neither holds a dialog. The
 * caller does NOT wait for the answer: it resolves once the dialog is on
 * screen, and the click there runs the routine (a voice turn never waits on a
 * human, and a deadline on a person reading would cancel them, doc 119 §15).
 *
 * One dialog at a time: a second request replaces the first.
 *
 * @module lib/routineConfirm
 */
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Routine } from './routines';
import type { ConfirmOutcome } from './routineWords';

let current: { root: Root; host: HTMLElement } | null = null;

function close(): void {
  const c = current;
  current = null;
  if (!c) return;
  c.root.unmount();
  c.host.remove();
}

/**
 * Shows the confirmation. Resolves true once it is on screen, false when its
 * chunk could not be loaded (the caller says so; nothing ran).
 */
export async function openRoutineConfirm(r: Routine, programs: string[], run: () => Promise<ConfirmOutcome>, actions: string[] = []): Promise<boolean> {
  let Dialog: typeof import('../components/settings/pages/commands/RoutineConfirmDialog').default;
  try {
    Dialog = (await import('../components/settings/pages/commands/RoutineConfirmDialog')).default;
  } catch (err) {
    console.error('[routines] the confirmation dialog could not be loaded:', err);
    return false;
  }
  close();
  const host = document.createElement('div');
  host.setAttribute('data-routine-confirm', '');
  document.body.appendChild(host);
  const root = createRoot(host);
  current = { root, host };
  root.render(createElement(Dialog, { name: r.name, programs, actions, run, onClose: close }));
  return true;
}

/** Tests only. */
export function __closeRoutineConfirm(): void {
  close();
}
