// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * vaultLabelModel.ts — the name a vault is shown under, as pure string rules.
 *
 * An app's sandbox and a Memory Pack carry a folder slug as their manifest
 * `displayName` (`app-mnemosyne-plugins-mnemo-archipel`,
 * `kp-mnemosyne-plugins-mnemo-clio-france`). Screens show the app's name
 * instead: « L'Archipel CRM », « MnemoClio · france ».
 *
 * Main and the renderer both name vaults (main builds the lists half the
 * widgets read, the pad builds its own). One copy of the rule keeps them
 * agreeing; the renderer's `vaultTypes.ts` re-exports these functions.
 *
 * NO IMPORT in this file: the renderer bundles it (lesson `selfHostedUrl.ts`).
 *
 * Display only. The manifest `displayName` stays the slug: the SDK's
 * custom-vault map is keyed on it (appSandboxVault.ts), and the remote agents
 * door derives its tokens from the folder.
 *
 * @module vault/vaultLabelModel
 */

/** What naming a vault reads: a whole manifest, or a row that carries the same markers. */
export interface VaultLabelSource {
  displayName: string;
  appSandbox?: { appId?: string } | null;
  knowledgePack?: { appId?: string; pack?: string } | null;
}

/**
 * appId → the name each installed app declares in its mnemo-plugin.json, the
 * name MnemoHub shows. An app that declares none is left out, and the labels
 * fall back to its id. Main (`index.ts`) and the renderer (`appNames.ts`)
 * build the map with this one function.
 */
export function appNamesFrom(
  plugins: ReadonlyArray<{ id: string; manifest?: { displayName?: unknown } }> | null | undefined,
): Record<string, string> {
  const names: Record<string, string> = {};
  for (const p of plugins ?? []) {
    const declared = p.manifest?.displayName;
    if (typeof declared === 'string' && declared.trim()) names[p.id] = declared.trim();
  }
  return names;
}

/**
 * The product name of an app from its id.
 *
 * Prefers the name the app declares in its mnemo-plugin.json (`appNames`, keyed
 * by appId), the name MnemoHub shows. Falls back to the appId's last segment,
 * title-cased, when the app is gone or declares no name: the vault outlives an
 * uninstall (doc 58 §4). Only the first letter of each word is forced, so an
 * intentional camelCase id survives (« MnemoReader » stays « MnemoReader »).
 */
export function appNameLabel(appId: string, fallback: string, appNames?: Record<string, string>): string {
  const declared = appNames?.[appId]?.trim();
  if (declared) return declared;

  const slug = appId.split('/').pop() || fallback;
  const pretty = slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  return pretty || slug;
}

/** Whether this vault is a Memory Pack (doc 135 §6.4): its own family everywhere. */
export function isKnowledgePack(m: { knowledgePack?: unknown } | null | undefined): boolean {
  const k = m?.knowledgePack as { appId?: unknown; pack?: unknown } | undefined;
  return !!k && typeof k.appId === 'string' && typeof k.pack === 'string';
}

/**
 * Human label for a Memory Pack: « MnemoLaw · CO ».
 *
 * A short pack name (a country code) is upper-cased; a longer one
 * (`us-tx-austin`) is kept as the cartridge wrote it.
 */
export function knowledgePackLabel(m: VaultLabelSource, appNames?: Record<string, string>): string {
  const pack = m.knowledgePack?.pack ?? m.displayName;
  const app = appNameLabel(m.knowledgePack?.appId ?? '', m.displayName, appNames);
  return `${app} · ${pack.length <= 3 ? pack.toUpperCase() : pack}`;
}

/** Human label for an app-sandbox vault: the app's name. */
export function appSandboxLabel(m: VaultLabelSource, appNames?: Record<string, string>): string {
  return appNameLabel(m.appSandbox?.appId ?? '', m.displayName, appNames);
}

/**
 * The name a vault is shown under, whatever its kind: an app's sandbox, a
 * Memory Pack, or a vault the person named (its own name, unchanged).
 */
export function vaultLabel(m: VaultLabelSource, appNames?: Record<string, string>): string {
  if (m.appSandbox) return appSandboxLabel(m, appNames);
  if (isKnowledgePack(m)) return knowledgePackLabel(m, appNames);
  return m.displayName;
}
