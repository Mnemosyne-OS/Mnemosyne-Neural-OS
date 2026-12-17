// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * settingsLeaveGuard — a Settings page with unsaved changes says so, and the
 * Settings container asks before leaving it (doc 154 §8.1).
 *
 * The page declares two things: whether it is modified right now, and how to
 * save. The container reads them AT THE MOMENT someone tries to leave (another
 * page in the rail, the ← button, the window's ✕, a deep link) and opens the
 * three-way question only then. Nothing the page holds is copied out: the
 * container never sees a field value, only `dirty` and a `save` to call — so a
 * typed password stays in the page's own state.
 *
 * Generic on purpose; only Mail uses it today.
 *
 * @module settings/settingsLeaveGuard
 */
import { createContext, useContext, useEffect, useRef } from 'react';

/** What a page registers while it is on screen. */
export interface SettingsLeaveGuard {
  /** The page holds changes that are not saved. */
  dirty: boolean;
  /** Save them. `true` = saved, leave; `false` = failed, the page shows why and the person stays. */
  save: () => Promise<boolean>;
}

/** The container's side: a page registers its guard and gets an unregister back. */
export interface SettingsLeaveGuardRegistry {
  register: (guard: SettingsLeaveGuard) => () => void;
}

/** Provided by SettingsContent; `null` outside it (a page mounted alone asks nothing). */
export const SettingsLeaveGuardContext = createContext<SettingsLeaveGuardRegistry | null>(null);

/**
 * Build a registry that holds at most one guard. The unregister only clears
 * the guard it registered: when pages swap, the leaving page's cleanup can run
 * after the arriving page registered, and must not wipe it.
 */
export function createLeaveGuardRegistry(): { registry: SettingsLeaveGuardRegistry; current: () => SettingsLeaveGuard | null } {
  let held: SettingsLeaveGuard | null = null;
  return {
    registry: {
      register: (guard) => {
        held = guard;
        return () => { if (held === guard) held = null; };
      },
    },
    current: () => held,
  };
}

/**
 * Declare this page's unsaved state to the Settings container.
 *
 * `save` is read through a ref at the moment it is called, so the latest
 * closure (the latest form) is the one that saves.
 */
export function useSettingsLeaveGuard(dirty: boolean, save: () => Promise<boolean>): void {
  const registry = useContext(SettingsLeaveGuardContext);
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; });
  useEffect(() => {
    if (!registry) return undefined;
    return registry.register({ dirty, save: () => saveRef.current() });
  }, [registry, dirty]);
}
