// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatVaultEntry.ts — one vault as the chat's scope picker lists it.
 *
 * Import-free on purpose: `chatTypes.ts` imports panel components, which the
 * main process cannot type-check, and main builds the same list for the
 * capture browser's Ask panel (doc 172 §9).
 */

/** Vault entry as displayed in the chat RAG scope strip. */
export interface ChatVaultEntry {
  id: string;
  name: string;
  type: string;
  state: string;
  /** null when nobody counted — the scope list does not read the core (D10). */
  chronicleCount: number | null;
  /**
   * MAXIMUM protection. Shown in the scope picker so the refusal on a cloud model
   * is foreseeable: users do not set this themselves — PERSONAL and DREAM vaults
   * are born protected — so without a marker the guard fires over a choice they
   * never made and cannot see.
   */
  protected?: boolean;
  /**
   * The manifest displayName — the lowercase folder slug for an app sandbox
   * ("app-mnemosyne-plugins-mnemo-google"). Kept alongside the pretty `name`
   * because the main process reports withheld/provisional vaults BY slug, so
   * this is the only key those lines can be resolved on. Never render it: it is
   * a join key, and the SDK's custom-vault map is keyed on it too.
   */
  slug?: string;
  /**
   * This vault is an app/cartridge sandbox (doc 58). Carried as a flag rather
   * than the whole manifest block because the picker only needs to file it
   * under the "Apps & cartridges" family — the same heading the Vaults pad and
   * the Settings list use, via `vaultGroupKey`.
   */
  appSandbox?: boolean;
  /**
   * This vault is a Memory Pack (doc 135 §6.4): public knowledge, filed in its
   * own family. It answers only when ticked here, never through « all » or AUTO.
   */
  knowledgePack?: boolean;
  /**
   * [ORG-SERVER] A space of the organisation's server (doc 271), id `ORG:RH`.
   * Filed in its own family, read only when ticked: never through « all » nor
   * AUTO, because the question then leaves for the employer's machine.
   */
  orgServer?: boolean;
  /**
   * The colour the human picked for this vault, when they picked one. The
   * picker paints each vault in the colour its tile and its panel already
   * carry (doc 59 §6.8): read from a distance, the colour arrives before the
   * name does, and a fourth palette would make that false.
   */
  color?: string;
  /**
   * The vault that CONTAINS this one in the tree, or null for a root. Read
   * from the POSITION in the scan, never from the manifest's own `parentId`
   * (a folder moved by hand leaves the two disagreeing). It is what lets the
   * picker tick a parent's sub-vaults at once: « all COURS » (doc 164 §5.0).
   */
  parentId?: string | null;
}
