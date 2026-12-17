// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * settingsDeepLink — open the Settings widget on a specific section.
 *
 * The Vaults widget offers a "manage this vault" signpost instead of its own
 * destructive controls (destruction lives in ONE hardened place: Settings →
 * Vaults → detail); the beta quest HUD and the wallet's BYOK line point at
 * Settings → Intelligence the same way. The link is stashed module-side because
 * the Settings tree may not be mounted when the event fires: SpatialCanvas opens
 * the widget on `mnemo:open-settings`, SettingsContent peeks the page, and the
 * target page consumes the payload (whoever reads last clears it).
 */

import { isAgentSettingsPage } from '../../../shared/setup/setupPages';

export interface SettingsDeepLink {
  // 2026-11-14 (TODO-1, cartridge-prose-pointers-no-links): `notifications` is where the
  // todo cap is set, `backup` (with its `security` tab) where vault encryption is armed.
  // `dream`: the Spine Studio's model line opens Dream › Models, where the sort's model is chosen (SPINE-9).
  page: 'vaults' | 'orgServer' | 'benchmarks' | 'connectors' | 'developer' | 'api' | 'ocr' | 'web' | 'agents' | 'theia' | 'video' | 'voice' | 'mail' | 'gestures' | 'spineStudio' | 'notifications' | 'backup' | 'dream';
  /** Absolute path of the vault to open in detail (VaultManager consumes it). */
  vaultPath?: string;
  /**
   * Open the Vaults page on its "rebuild every vault" CONFIRMATION, as the
   * embedding-change warning does after a save. Never starts the rebuild.
   */
  rebuildAll?: boolean;
  /**
   * The tab to open on a tabbed page (Settings › Intelligence: `keys`,
   * `memory`…). Served for that visit only: the page's remembered tab is
   * the person's own last pick, never a link's.
   */
  tab?: string;
  /**
   * Spine Studio: the vault whose « sort for me » door opens, as the property
   * offer card asks (doc 213 §5). Consumed by SpineStudio.
   */
  vaultId?: string;
  /**
   * Settings › Intelligence: the Hugging Face model a « Use this model » link
   * handed over (main/openWith/modelLinks). Prefills the add-a-model form;
   * the person still presses Add. Consumed by ApiSettings.
   */
  modelLink?: OpenWithModelLink;
  /**
   * Settings › Intelligence: a catalogue local model to select, so its row
   * shows with its Download button (the chat's « local model » door after a
   * credit refusal, chat/ChatCreditDoors). Selected, never downloaded: the
   * person presses Download, then Save. Consumed by ApiSettings.
   */
  localModel?: string;
}

export const OPEN_SETTINGS_EVENT = 'mnemo:open-settings';

/**
 * The pages a CARTRIDGE may open: where a feature it uses is installed.
 * A short list on purpose: a cartridge points at an install, it never
 * opens the keys, the vaults or the developer page.
 */
export const CARTRIDGE_SETTINGS_PAGES = ['theia', 'ocr', 'video'] as const;
export type CartridgeSettingsPage = (typeof CARTRIDGE_SETTINGS_PAGES)[number];

let pending: SettingsDeepLink | null = null;

/** Stash the destination and ask the shell to open/front the Settings widget. */
export function openSettingsAt(link: SettingsDeepLink): void {
  pending = link;
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT));
}

/** Read the destination without clearing it (SettingsContent → page switch). */
export function peekSettingsDeepLink(): SettingsDeepLink | null {
  return pending;
}

/** Read AND clear the destination (the target page, once it acted on it). */
export function consumeSettingsDeepLink(): SettingsDeepLink | null {
  const link = pending;
  pending = null;
  return link;
}

/**
 * The pages that read `tab` from a link (they consume it at mount and on
 * OPEN_SETTINGS_EVENT). 🚨 A `tab` aimed at any other page is not a payload:
 * kept pending, nobody would ever consume it and it would steer the next
 * opening of Settings onto that page.
 */
// `vaults`: Settings › Connectors sends its folder tiles to Vaults › Import (2026-11-03).
// `backup`: the portable cartridge's plaintext warning opens Backup › Security, where
// encryption is armed (2026-11-14, cartridge-prose-pointers-no-links); BackupSettings reads it.
const TAB_LINK_PAGES: ReadonlySet<SettingsDeepLink['page']> = new Set(['api', 'gestures', 'voice', 'video', 'vaults', 'backup']);

/**
 * The tab an install door (a cartridge's `settings.open`, the agent's setup
 * door) lands on. 🚨 Without it the page opens on its remembered tab: Video
 * remembers NVIDIA since that page became its tab (2026-10-23), and a
 * cartridge asking for ffmpeg would land on the graphics card.
 */
const INSTALL_DOOR_TAB: Partial<Record<SettingsDeepLink['page'], string>> = { video: 'editing' };

/** The link an install door opens: the page, and on Video the Editing tab. */
export function installDoorLink(page: SettingsDeepLink['page']): SettingsDeepLink {
  const tab = INSTALL_DOOR_TAB[page];
  return tab ? { page, tab } : { page };
}

/**
 * Whether the link carries something the TARGET page consumes, beyond the
 * page itself. SettingsContent clears a page-only link once it switched, and
 * leaves these pending for the page.
 *
 * 🚨 One list, here: the container used to test `vaultPath` alone, so the
 * first other payload (`rebuildAll`) was cleared before the Vaults page could
 * read it, and "Save and re-index" saved and then showed nothing.
 */
export function linkHasPayload(link: SettingsDeepLink): boolean {
  return Boolean(link.vaultPath || link.rebuildAll || (link.tab && TAB_LINK_PAGES.has(link.page)) || (link.page === 'spineStudio' && link.vaultId) || (link.page === 'api' && (link.modelLink || link.localModel)));
}

/**
 * Where a Hugging Face « Use this model » link lands: Settings › Intelligence,
 * Model tab, the add-a-model form filled with the repo (and the file).
 */
export function modelLinkSettings(link: OpenWithModelLink): SettingsDeepLink {
  return { page: 'api', tab: 'model', modelLink: link };
}

/** The preload half of the agent's setup door (doc 155), as this module needs it. */
export interface AgentSettingsBridge {
  onOpenSettings(cb: (req: { requestId: string; page: string }) => void): () => void;
  openSettingsDone(result: { requestId: string; ok: boolean; error?: string }): void;
}

/**
 * Answers main when an agent asks for a Settings page (doc 155 lot 1): the
 * same deep link as a click, so the widget opens or comes to the front
 * exactly as it does for the person. Returns the unsubscribe.
 *
 * 🚨 The page is checked again against the shared closed list
 * (`shared/setup/setupPages`): main refused anything else already, and the two
 * sides read one list so they cannot drift apart.
 */
export function startAgentSettingsBridge(bridge: AgentSettingsBridge | undefined): () => void {
  if (!bridge?.onOpenSettings) return () => {};
  return bridge.onOpenSettings((req) => {
    if (!isAgentSettingsPage(req.page)) {
      bridge.openSettingsDone({ requestId: req.requestId, ok: false, error: 'UNKNOWN_PAGE' });
      return;
    }
    openSettingsAt(installDoorLink(req.page));
    bridge.openSettingsDone({ requestId: req.requestId, ok: true });
  });
}
