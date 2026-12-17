// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * vaultDeepLink — open the Vaults widget on a specific vault.
 *
 * Same shape as `settingsDeepLink`: a sentence that names a door (« débloque
 * d'abord sa permanence dans Coffres ») must also OPEN it, on the vault the
 * sentence is about (field, 2026-09-15: « faudrait le lien qui ouvre les
 * vaults sur celui affiché »). The link is stashed module-side because the
 * Vaults widget may not be mounted when the event fires: SpatialCanvas opens
 * or fronts the widget on `mnemo:open-vault`, the widget consumes the path
 * once its tree is loaded (and again when the event fires while mounted).
 *
 * The permanence unlock of an app sandbox lives in the widget's vault panel
 * (VaultStatusCard), not in Settings — which is why this is not a
 * `openSettingsAt({ page: 'vaults' })`.
 */

import { OPEN_VAULT_EVENT } from '../components/canvas/canvasPan';

/** The event name lives in canvasPan (boot graph); re-exported here for the senders' convenience. */
export { OPEN_VAULT_EVENT };

export interface VaultDeepLink {
  /** Absolute path of the vault (its workspaceId) — matched case- and slash-insensitively. */
  vaultPath: string;
}

let pending: VaultDeepLink | null = null;

/** Stash the destination and ask the shell to open/front the Vaults widget. */
export function openVaultAt(link: VaultDeepLink): void {
  pending = link;
  window.dispatchEvent(new CustomEvent(OPEN_VAULT_EVENT));
}

/** Read the destination without clearing it. */
export function peekVaultDeepLink(): VaultDeepLink | null {
  return pending;
}

/** Read AND clear the destination (the widget, once it acted on it — found or not). */
export function consumeVaultDeepLink(): VaultDeepLink | null {
  const link = pending;
  pending = null;
  return link;
}

/** The comparison the widget uses: backslashes folded, trailing slash dropped, case folded. */
export function sameVaultPath(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return norm(a) === norm(b);
}
