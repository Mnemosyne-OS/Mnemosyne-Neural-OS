// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * appNames.ts — the names the installed apps declare, read once for a screen
 * that lists their sandboxes or their Memory Packs.
 *
 * `vaultLabel` (vaultTypes.ts) names an app's vault from this map and falls
 * back to the app id when an app is missing from it, so a failed read costs
 * the pretty name and nothing else: it is logged and answers `{}`.
 *
 * @module lib/appNames
 */
import { withDeadlineCode } from './ipcTimeout';
import { appNamesFrom } from '../components/widgets/vaultTypes';

/** appId → declared name; `{}` when the list could not be read (said in the log). */
export async function readAppNames(who: string): Promise<Record<string, string>> {
  try {
    const res = await withDeadlineCode(window.mnemo.plugins.getInstalled(), 'IPC_TIMEOUT');
    if (res?.success) return appNamesFrom(res.plugins);
    console.warn(`[${who}] could not read the apps' names:`, res?.error ?? 'no answer');
  } catch (err) {
    console.warn(`[${who}] could not read the apps' names:`, err);
  }
  return {};
}
