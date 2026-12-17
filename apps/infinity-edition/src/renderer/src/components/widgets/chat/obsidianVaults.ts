// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * obsidianVaults.ts — the vaults Obsidian lists, as the chat offers them for
 * « write this answer into Obsidian » (doc 174 §18). Kept out of the button's
 * .tsx: a module exporting a component AND functions is refused by React Fast
 * Refresh.
 *
 * @module components/widgets/chat/obsidianVaults
 */
import { useEffect, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

export interface ObsidianVault { path: string; name: string }

/** Obsidian's list changes when the person adds a vault; main caches 30 s too. */
const VAULTS_TTL_MS = 30_000;
let vaultsCache: { at: number; list: Promise<ObsidianVault[]> } | null = null;

/** The vaults, shared by every answer of the conversation (rule 15). A failure is logged and not cached. */
export function loadObsidianVaults(now: number = Date.now()): Promise<ObsidianVault[]> {
  if (vaultsCache && now - vaultsCache.at < VAULTS_TTL_MS) return vaultsCache.list;
  const list = (async () => {
    // Offered only to who declared « I use Obsidian » at onboarding (profile
    // `obsidianUser`): a profile not read, or not declared, means no button.
    if (!(await declaredObsidianUser())) return [];
    let res: Awaited<ReturnType<typeof window.mnemo.obsidian.vaults>> | undefined;
    try {
      const call = window.mnemo?.obsidian?.vaults?.();
      res = call ? await withIpcTimeout(call, 'obsidian.vaults') : undefined;
    } catch (err) {
      console.warn('[CHAT-OBSIDIAN] vault list failed:', err);
      res = undefined;
    }
    if (!res?.success) {
      console.warn('[CHAT-OBSIDIAN] vault list unavailable:', res?.error ?? 'no bridge');
      vaultsCache = null;
      return [];
    }
    return res.data?.vaults ?? [];
  })();
  vaultsCache = { at: now, list };
  return list;
}

const PROFILE_TIMEOUT_MS = 15_000;

/** True only when the saved profile says `obsidianUser: true`. */
async function declaredObsidianUser(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('profile.get timed out')), PROFILE_TIMEOUT_MS);
    });
    const profile = await Promise.race([window.mnemo.profile.get(), timeout]);
    return (profile as { obsidianUser?: unknown } | null)?.obsidianUser === true;
  } catch (err) {
    console.warn('[CHAT-OBSIDIAN] profile unreadable, no Obsidian button:', err);
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Test seam: forget the cached list. */
export function resetObsidianVaultsCache(): void { vaultsCache = null; }

/**
 * The vaults, or `[]` until main has answered, when the person did not
 * declare Obsidian at onboarding, and when Obsidian lists none: in each case
 * the chat draws no Obsidian button.
 */
export function useObsidianVaults(): ObsidianVault[] {
  const [vaults, setVaults] = useState<ObsidianVault[]>([]);
  useEffect(() => {
    let alive = true;
    loadObsidianVaults().then((list) => { if (alive) setVaults(list); }, (err: unknown) => {
      console.warn('[CHAT-OBSIDIAN] vault list failed:', err);
    });
    return () => { alive = false; };
  }, []);
  return vaults;
}
