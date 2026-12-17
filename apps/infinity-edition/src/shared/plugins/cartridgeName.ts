// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeName.ts — what an installed cartridge is called, declared ONCE.
 *
 * ⚠️ NO IMPORTS. The renderer bundles this file (`cartridgeLabel` in
 * `lib/intentCatalogue`), so it must stay a leaf, like `cartridgeCategories.ts`.
 *
 * Two readers need the same answer (doc 159 §6): the orb's router matches this
 * name, and main hands it to Whisper as a hotword. A second copy of the rule
 * would bias Whisper towards a word the router no longer waits for.
 *
 * A manifest's `name` is the PACKAGE name (`@mnemosyne-plugins/mnemo-resto`);
 * `displayName` is the one a human wrote (« MnemoResto »). Without a display
 * name a cartridge answers to the last segment of its package name, which is
 * what a person calls it anyway; a scope left in would turn the publisher's
 * name into a match on every cartridge it ships.
 *
 * @module plugins/cartridgeName
 */

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** The cartridge's `displayName`, else the last segment of its package name, else its id. */
export function cartridgeName(manifest: Record<string, unknown> | undefined, id: string): string {
  const declared = text(manifest?.displayName).trim();
  if (declared) return declared;
  const pkg = text(manifest?.name).trim() || id;
  const tail = pkg.slice(pkg.lastIndexOf('/') + 1);
  return tail || pkg;
}
