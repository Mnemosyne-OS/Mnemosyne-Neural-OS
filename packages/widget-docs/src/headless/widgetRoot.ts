// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetRoot — WHERE the widget files live, resolved the one way the app's
 * renderer stores resolve it.
 *
 * `profile.json` (in the app's config dir, `~/.mnemosyne`) names the vault
 * root; the vault root's own config names `rootPath`; the stores read exactly
 * `vault.getConfig().rootPath` and call a missing one `noVault`.
 *
 * 🚨 ONE implementation, called by the app's main process AND by the headless
 * MCP daemon. It used to be two copies that mirrored each other; two copies of
 * "where does the backlog live" are how an agent files tasks into a file the
 * human never opens, with every layer reporting success.
 *
 * 🚨 NO FALLBACK to the profile's own path. Falling back would write a real
 * file into a folder the app is telling the human has no workspace. The first
 * version of the app's resolver had exactly that bug, under a comment saying
 * it must not.
 *
 * The vault root config reader is injected (`readVaultRootConfig` from the
 * core-engine) so this package depends on nothing but node and the daemon's
 * test never pays for the core.
 *
 * @module headless/widgetRoot
 */
import { existsSync, readFileSync } from 'node:fs';

/** `readVaultRootConfig(rootPath)` from the core-engine, or a test double. */
export type RootConfigReader = (rootPath: string) => { rootPath?: string } | null;

/**
 * The folder the widget files live in, forward-slashed, or `null` when there
 * is no workspace to have — which every caller answers as `NO_VAULT`.
 *
 * @param profilePath the app's `profile.json` (`<~/.mnemosyne>/profile.json`).
 */
export function resolveWidgetFileRoot(profilePath: string, readRootConfig: RootConfigReader): string | null {
  if (!existsSync(profilePath)) return null;
  let root: string | null = null;
  try {
    const profile = JSON.parse(readFileSync(profilePath, 'utf-8')) as Record<string, unknown>;
    root = typeof profile['vaultRootPath'] === 'string' ? profile['vaultRootPath'] : null;
  } catch (err) {
    // Said out loud: every caller turns this null into "no workspace yet",
    // which reads as "not set up" when the truth is "profile.json is broken".
    console.error('[HEADLESS-WIDGET] profile.json unreadable:', err);
    return null;
  }
  if (!root) return null;
  const config = readRootConfig(root);
  const configured = typeof config?.rootPath === 'string' && config.rootPath ? config.rootPath : null;
  if (!configured) return null;
  return configured.replace(/\\/g, '/');
}
