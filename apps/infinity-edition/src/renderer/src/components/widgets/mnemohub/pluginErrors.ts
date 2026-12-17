// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pluginErrors — one wording table for the codes `window.mnemo.plugins.*` answers with.
 *
 * Main refuses in CODES (MANIFEST_IN_PARENT, WALLET_LOCKED, SHA256_MISMATCH, …)
 * because a reason has to survive the IPC boundary; turning them into sentences
 * is the renderer's job. Three doors reach that same handler family and each had
 * grown its own half-table, so every one of them printed raw codes the other two
 * already worded: the store door knew the gates but not the folder diagnostics,
 * the external-cartridge modal knew only its quota, and the creator door knew the
 * folder diagnostics but none of the gates. The table lives here so a fourth door
 * cannot repeat that.
 *
 * What is deliberately NOT here: main also refuses with plain prose (an untrusted
 * URL, a download that died, a `GATE_*` code minted at runtime by the premium
 * path). There is nothing to look up for those, and the text is still information
 * — every caller passes a `fallback` that decides how to frame what we cannot
 * word, rather than flattening it into "unknown error".
 *
 * The lookup itself lives in lib/ipcErrors; this module is the plugins TABLE.
 *
 * @module mnemohub/pluginErrors
 */
import { explainIpcError, type ErrorTable, type Translate } from '../../../lib/ipcErrors';

/**
 * Code → locale key, for codes whose sentence never depends on what was
 * attempted. Every key exists in all seven locales (i18n-completeness.test.ts).
 *
 * LICENSE_REQUIRED is absent on purpose: the same code means "you need a license
 * to install this" or "…to launch this" depending on the act, so a single global
 * entry would put the wrong verb on screen. Callers pass INSTALL_ACTION_KEYS or
 * LAUNCH_ACTION_KEYS instead, which names the act at the call site.
 */
export const PLUGIN_ERROR_KEYS: ErrorTable = {
  // plugins:linkDev / unlinkDev — what is wrong with the folder that was picked
  DEV_LINK_LICENSE_REQUIRED: 'hub.devlink.errLicense',
  ALREADY_LINKED: 'hub.devlink.errAlreadyLinked',
  NO_MANIFEST: 'hub.devlink.errNoManifest',
  LAYER2_NOT_CARTRIDGE: 'hub.devlink.errLayer2',
  MANIFEST_IN_PARENT: 'hub.devlink.errManifestInParent',
  ID_CONFLICT: 'hub.devlink.errIdConflict',
  NOT_LINKED: 'hub.devlink.errNotLinked',

  // Gates and transport, shared by install / update / launch
  FOUNDERS_REQUIRED: 'hub.err.foundersOnly',
  WALLET_LOCKED: 'hub.err.walletLocked',
  NETWORK_OFFLINE: 'hub.err.offline',

  // What came down the wire was not what was promised
  NO_ROOT_MANIFEST: 'hub.err.noRootManifest',
  // The manifest points its frame at a remote page instead of its own files
  // (pentest 2026-12, C-08): refused at install and at update.
  REMOTE_RENDERER: 'hub.err.remoteRenderer',
  SHA256_MISMATCH: 'hub.err.sha256Mismatch',

  // The cartridge's folder is already taken. THREE codes, because the three
  // send the person to three different places — and because the first one is
  // not a failure at all. Collapsing the third into the first is what left a
  // button that did nothing and said nothing: the store card for a cartridge
  // whose folder holds ANOTHER one can never turn into "installed", so
  // "already installed" would be answered by a card still offering to install.
  ALREADY_INSTALLED: 'hub.err.alreadyInstalled',
  // plugins:hubServer — the cartridge was uninstalled while its store page was open.
  UNKNOWN_PLUGIN: 'hub.err.unknownPlugin',
  ORPHAN_DIR_IN_THE_WAY: 'hub.err.orphanDirInTheWay',
  FOLDER_TAKEN_BY_OTHER: 'hub.err.folderTakenByOther',

  // plugins:startDevServer — refused because the cartridge is not one the
  // machine's owner is developing (a store/free-install cartridge declaring a
  // localhost renderer entrypoint must never get its own npm script spawned).
  NOT_A_DEV_CARTRIDGE: 'hub.err.notDevCartridge',
  // Every window let go of the server (or the cartridge was unlinked) while
  // it was still spawning: it was stopped as soon as it came up.
  DEV_SERVER_STOPPED: 'hub.err.devServerStopped',

  // plugins:stageUpdate / commitUpdate — a repository update (two phases,
  // cartridgeUpdateSwap.ts). Every one of them leaves the installed copy intact.
  NOT_UPDATABLE: 'hub.err.notUpdatable',
  NO_SOURCE: 'hub.err.noSource',
  UNTRUSTED_SOURCE: 'hub.err.untrustedSource',
  DOWNLOAD_FAILED: 'hub.err.downloadFailed',
  EXTRACTION_FAILED: 'hub.err.extractionFailed',
  ID_MISMATCH: 'hub.err.idMismatch',
  STAGE_EXPIRED: 'hub.err.stageExpired',
  NOT_INSTALLED: 'hub.err.notInstalled',
  SWAP_FAILED: 'hub.err.swapFailed',
};

/** LICENSE_REQUIRED, said about an install. */
export const INSTALL_ACTION_KEYS: ErrorTable = {
  LICENSE_REQUIRED: 'hub.err.licenseInstall',
};

/** LICENSE_REQUIRED, said about a launch. */
export const LAUNCH_ACTION_KEYS: ErrorTable = {
  LICENSE_REQUIRED: 'hub.err.licenseLaunch',
};

/**
 * Turn a plugins code into a sentence, or hand it to `fallback`. `fallback`
 * stays per-door: one names the app it was installing, one prefixes "Link
 * failed:", one shows main's prose as-is.
 */
export function explainPluginError(
  code: string | undefined,
  t: Translate,
  fallback: (code: string | undefined) => string,
  overrides?: ErrorTable,
): string {
  return explainIpcError(code, t, fallback, PLUGIN_ERROR_KEYS, overrides);
}
