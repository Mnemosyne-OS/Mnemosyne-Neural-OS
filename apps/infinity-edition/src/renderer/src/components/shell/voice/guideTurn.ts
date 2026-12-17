// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * guideTurn — what the orb does with a guided path's gesture (doc 182 §7):
 * open an app, or open it on one of its screens through main's `doors:run`.
 *
 * An app that is not installed opens its page in the Hub instead (doc 164
 * §10.5): the person sees the install button, the orb installs nothing. A
 * refusal is SAID, never a name spoken over a window that did not open.
 *
 * @module components/shell/voice/guideTurn
 */
import { launchAppById } from '../../widgets/launchApp';
import { openHubAt } from '../../../lib/hubDeepLink';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { guideAppName, type GuideAct } from './guidedDoors';
import { openSettingsAt, type SettingsDeepLink } from '../../../lib/settingsDeepLink';
import { isFloatingOrbWindow } from '../../../lib/shellWindow';
import type { DoorSettings } from '../../../../../shared/types/manual/manualDoors';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** Main's budget for opening the app and running its action (DOORS_RUN_BUDGET_MS), plus its overrun. */
export const GUIDE_ACT_CEILING_MS = 50_000;
/** A plain open reads the installed list then asks for a window: two IPC calls (rule 9). */
export const GUIDE_OPEN_CEILING_MS = 15_000;

/**
 * Carries out the gesture.
 *
 * @returns null when it was done (the path's own words are said), or the line
 *   that replaces them
 */
export async function actGuide(act: GuideAct, lang: string | undefined, t: T): Promise<string | null> {
  const name = guideAppName(act.app, lang) ?? act.app;
  const toHub = (): string => {
    const heard = openHubAt(act.app);
    window.mnemo.logs?.note?.(`[guide] ${act.app} is not installed: Hub ${heard}`);
    return t(heard === 'opened' ? 'guide.notInstalledHub' : 'guide.notInstalled', { name });
  };
  if (act.at) {
    const r = await withDeadlineCode(window.mnemo.doors.run(act.at), 'DOORS_TIMEOUT', GUIDE_ACT_CEILING_MS)
      .catch((err: unknown) => ({ success: false as const, error: err instanceof Error ? err.message : String(err), detail: undefined }));
    window.mnemo.logs?.note?.(`[guide] ${act.app} at ${act.at.node}.${act.at.branch}: ${r.success ? 'ok' : `refused (${r.error ?? 'unknown'}${r.detail ? ` — ${r.detail}` : ''})`}`);
    if (r.success) return null;
    if (r.error === 'NO_CARTRIDGE') return toHub();
    // [DOC-207 §11.3] One of the person's paths, not approved (or changed since): said, not a code.
    if (r.error === 'NOT_APPROVED') return t('guide.notApproved', { name });
    return t('guide.actFailed', { name, error: r.error ?? 'unknown' });
  }
  const launched = await withDeadlineCode(launchAppById(act.app, { besideOrb: true }), 'LAUNCH_TIMEOUT', GUIDE_OPEN_CEILING_MS)
    .catch((err: unknown) => ({ success: false as const, error: err instanceof Error ? err.message : String(err) }));
  window.mnemo.logs?.note?.(`[guide] open ${act.app}: ${launched.success ? 'ok' : `refused (${launched.error ?? 'unknown'})`}`);
  if (launched.success) return null;
  if (launched.error === 'NOT_INSTALLED') return toHub();
  return t('guide.actFailed', { name, error: launched.error ?? 'unknown' });
}

/**
 * Opens the settings page a path names (« la page qui connecte ton agent »,
 * doc 182 §11.7). Only the shell holds Settings: the pinned orb is its own
 * window, so there it SAYS where the page is instead of opening nothing.
 *
 * @returns null when the page was asked for (the path's own words are said),
 *   or the line that replaces them
 */
export function openGuideSettings(settings: DoorSettings, t: T): string | null {
  if (isFloatingOrbWindow()) {
    window.mnemo.logs?.note?.(`[guide] settings ${settings.page}${settings.tab ? `/${settings.tab}` : ''}: pinned orb, said where it is`);
    return t('guide.settingsInMain');
  }
  // The page ids come from GUIDE_SETTINGS_PAGES, checked when the tree is compiled.
  openSettingsAt({ page: settings.page as SettingsDeepLink['page'], ...(settings.tab ? { tab: settings.tab } : {}) });
  window.mnemo.logs?.note?.(`[guide] settings ${settings.page}${settings.tab ? `/${settings.tab}` : ''}: asked`);
  return null;
}
