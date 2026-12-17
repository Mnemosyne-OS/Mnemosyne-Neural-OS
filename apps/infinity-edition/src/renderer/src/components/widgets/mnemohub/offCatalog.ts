// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * offCatalog — the cartridges that exist but the signed catalog does not carry.
 *
 * The store list is SERVER-driven (a signed catalog from the gate), so a
 * cartridge that has not been through review is invisible here: someone has to
 * be told its repository URL by a human, in a chat or a README, before they can
 * paste it into the external-cartridge door. These entries are that telling,
 * inside the app — and they are told as STORE CARDS, in the same grid, under
 * the same category pills as everything else, because a cartridge you can
 * install is a cartridge whatever vouches for it.
 *
 * Four rules hold this file honest:
 *
 * 1. Every `repoUrl` is a PUBLIC repository that exists. A link a stranger
 *    cannot open is worse than no link at all — the door it leads to answers
 *    "we could not read that repo", which reads as the app being broken.
 * 2. A card says what it is. `offCatalog` rides on the `AppItem` so the card
 *    wears its own badge: nothing here is presented as reviewed.
 * 3. Nothing here installs anything on its own. The press opens the same door a
 *    pasted URL goes through, which reads the manifest and asks for a
 *    confirmation on a NAME and a VERSION.
 * 4. A side-load spends the one free external-cartridge slot, and that is said
 *    before the press. The quota lives in main (pluginHandlers); this file only
 *    words main's measured answer — see `slotVerdict`.
 *
 * 🎭 There is no `version` here on purpose. We do not know it: the repository
 * moves on its own, and a number copied into this file would go stale in
 * silence and be believed. The manifest is read at the door, and THAT is where
 * a version is shown.
 *
 * @module mnemohub/offCatalog
 */
import type { AppItem } from './appCatalog';
import { toStoreCategories } from '../../../../../shared/plugins/cartridgeCategories';

/** Who the cartridge is for — the card wears the badge only for 'dev'. */
export type OffCatalogAudience = 'dev' | 'everyone';

/**
 * A tile's colour, named by the token family that carries it.
 *
 * 🚨 A family, not a hex. Each of these is defined TWICE in globals.css — once
 * per theme — because the colours that shine on the dark panel are the ones
 * that disappear on the light one. Measured against each theme's own panel:
 * cyan #00f0ff is 12.82:1 on dark and **1.41:1** on light, mint 14.12 and 1.28.
 * A hex picked by looking at one theme ships a badge that is invisible in the
 * other, and nothing in the build would say so.
 *
 * Contrast of the families themselves, text token over its own panel, both
 * themes (the worst of the two is what a tile is worth):
 *
 *   obsidian  8.11 dark · 8.98 light  → 8.11   the most visible, in either theme
 *   teal      8.17 · 8.06            → 8.06   Cosmos, kept just under obsidian
 *   warning   7.66 · 8.48            → 7.66
 *   fuchsia   7.47 · 8.24            → 7.47   Loom
 *   success   7.40 · 8.34            → 7.40
 *   info      7.08 · 9.87            → 7.08
 *
 * `danger` is deliberately absent: it is the colour of something being wrong,
 * and an announced cartridge is not.
 */
export type AccentFamily = 'obsidian' | 'warning' | 'success' | 'info' | 'teal' | 'fuchsia';

export interface OffCatalogApp {
  /**
   * Cartridge id exactly as its own manifest declares it. This is what the
   * store matches when deciding whether it is already here, so it must be the
   * manifest `name`, not a slug.
   */
  id: string;
  /** Proper noun. Never translated, never localized. */
  name: string;
  icon: string;
  /** The public repository, exactly as it must reach the external door. */
  repoUrl: string;
  /** The GitHub owner, which is what the URL says and all we can vouch for. */
  developer: string;
  category: AppItem['category'];
  /** Finer categories, shown as the first (see `toStoreCategories`). */
  categories?: AppItem['category'][];
  type: AppItem['type'];
  audience: OffCatalogAudience;
  /** The tile's colour, as a token family — see `AccentFamily`. */
  accent: AccentFamily;
  /** i18n key of the one-line pitch (`hub.offCatalog.pitch.*`). */
  pitchKey: string;
  /**
   * The host refuses to install or launch it without a license. 🚨 Must say
   * the same as main's PREMIUM_CARTRIDGE_IDS, which is what actually enforces
   * it (a test reads both): a tile that says "free" of a locked app sends the
   * person into a refusal they were not warned about.
   */
  premium?: boolean;
}

/**
 * The announced cartridges.
 *
 * Categories are the ones their own manifests declare where they declare one
 * (Atlas, Molecule and Cosmos say Research; their `categories` mirror the manifests'); the other two are placed by what they do.
 * They matter: these cards sit under the same category pills as the catalog,
 * so a wrong one hides a cartridge from the person looking for exactly it.
 */
export const OFF_CATALOG_APPS: readonly OffCatalogApp[] = [
  {
    id: '@mnemosyne-plugins/ariadne',
    name: 'Ariadne',
    icon: '🧵',
    repoUrl: 'https://github.com/Mnemosyne-OS/Ariadne',
    developer: 'Mnemosyne-OS',
    category: 'System',
    categories: ['Development'],
    type: 'widget',
    audience: 'dev',
    // The most visible in either theme (8.11 : 1 dark, 8.98 : 1 light) and the
    // one asked for by name.
    accent: 'obsidian',
    pitchKey: 'hub.offCatalog.pitch.ariadne',
  },
  {
    id: '@mnemosyne-plugins/mnemo-atlas',
    name: 'Atlas',
    icon: '🫀',
    repoUrl: 'https://github.com/Mnemosyne-OS/MnemoAtlas',
    developer: 'Mnemosyne-OS',
    category: 'Research',
    categories: ['Research', 'Health', 'Learning'],
    type: 'widget',
    audience: 'everyone',
    accent: 'warning',
    pitchKey: 'hub.offCatalog.pitch.atlas',
  },
  {
    id: '@mnemosyne-plugins/mnemo-molecule',
    name: 'Molecule',
    icon: '🧬',
    repoUrl: 'https://github.com/Mnemosyne-OS/MnemoMolecule',
    developer: 'Mnemosyne-OS',
    category: 'Research',
    categories: ['Science', 'Learning'],
    type: 'widget',
    audience: 'everyone',
    accent: 'success',
    pitchKey: 'hub.offCatalog.pitch.molecule',
  },
  {
    id: '@mnemosyne-plugins/mnemo-cosmos',
    name: 'Cosmos',
    icon: '🌌',
    repoUrl: 'https://github.com/Mnemosyne-OS/MnemoCosmos',
    developer: 'Mnemosyne-OS',
    category: 'Research',
    categories: ['Science', 'Learning'],
    type: 'widget',
    audience: 'everyone',
    accent: 'teal',
    pitchKey: 'hub.offCatalog.pitch.cosmos',
  },
  {
    id: '@mnemosyne-plugins/loom',
    name: 'Loom',
    icon: '🧶',
    repoUrl: 'https://github.com/Mnemosyne-OS/Loom',
    developer: 'Mnemosyne-OS',
    // Its manifest says "Developer", which is not a store category; it sits
    // with Ariadne, the other cartridge that reads agent transcripts.
    category: 'System',
    categories: ['Development'],
    type: 'widget',
    audience: 'dev',
    accent: 'fuchsia',
    premium: true,
    pitchKey: 'hub.offCatalog.pitch.loom',
  },
  {
    id: '@mnemosyne-plugins/oikos',
    name: 'Oikos',
    icon: '🏠',
    repoUrl: 'https://github.com/Mnemosyne-OS/Oikos',
    developer: 'Mnemosyne-OS',
    category: 'Productivity',
    type: 'widget',
    audience: 'everyone',
    accent: 'info',
    pitchKey: 'hub.offCatalog.pitch.oikos',
  },
];

/**
 * The store cards for everything the store does not already have.
 *
 * `known` is every id the grid already carries — catalog entries AND installed
 * cartridges. An announcement drops out the moment either becomes true, which
 * is what keeps a cartridge from appearing twice and stops a card offering to
 * spend a slot on something already on the machine. That is structural here,
 * not a rule the caller has to remember.
 *
 * `pitch` resolves the description in the reader's language; it is passed in so
 * this module stays free of the i18n hook and can be tested as arithmetic.
 */
export function announcementsFor(
  known: ReadonlySet<string>,
  pitch: (key: string) => string,
  apps: readonly OffCatalogApp[] = OFF_CATALOG_APPS,
): AppItem[] {
  return apps
    .filter(app => !known.has(app.id))
    .map(app => ({
      id: app.id,
      name: app.name,
      displayName: app.name,
      developer: app.developer,
      // 🎭 Not "0.0.0": a version nobody read is absent, and the card prints
      // nothing rather than a number it would be believed on.
      version: '',
      icon: app.icon,
      description: pitch(app.pitchKey),
      category: app.category,
      ...(app.categories ? { categories: toStoreCategories(app.category, app.categories) } : {}),
      type: app.type,
      status: 'available' as const,
      gitUrl: app.repoUrl,
      // A side-load costs a slot, which is said elsewhere. A premium one also
      // needs a license, and the card wears the lock (doc 140 §25).
      requiresLicense: app.premium === true,
      offCatalog: true,
      forDevs: app.audience === 'dev',
      accentFamily: app.accent,
    }));
}

/**
 * Vouched for by the signed catalog. Everything else — an announcement, a
 * folder someone linked, a repo they side-loaded — is not, and that is the
 * whole of what the "official" filter means.
 */
export function isOfficial(app: Pick<AppItem, 'offCatalog' | 'local'>): boolean {
  return !app.offCatalog && !app.local;
}

/** What main answered about the external-cartridge quota (`plugins:externalStatus`). */
export interface ExternalSlotStatus {
  /** Externally-sourced cartridges already present (linked + non-catalog). */
  count: number;
  /** Whether main would accept one more. */
  allowed: boolean;
}

/**
 * The four things that can be true of the free slot, and they are four because
 * merging any two of them puts a sentence on screen that is not true of the
 * machine reading it.
 *
 * - `unknown`  — main was not asked, or could not answer. The warning still
 *                names the cost, because the cost is a product rule and does
 *                not depend on this reading; what it must NOT do is claim the
 *                slot is free, or that it is spent.
 * - `free`     — nothing side-loaded yet: this press spends the free one.
 * - `lifted`   — something is already side-loaded AND main still says yes,
 *                which is only true with an active license. Telling this person
 *                about "your one free slot" would be describing someone else's
 *                machine.
 * - `taken`    — main would refuse. The press is not offered as if it would
 *                work; a license is the way out.
 */
export type SlotVerdict = 'unknown' | 'free' | 'lifted' | 'taken';

/**
 * Word main's measured answer. A MIRROR of the rule, never a second copy of it:
 * `allowed` is computed in main by `mayAddExternalCartridge`, and this function
 * must never decide for itself that a count is or is not over the limit.
 */
export function slotVerdict(status: ExternalSlotStatus | null): SlotVerdict {
  if (!status) return 'unknown';
  if (!status.allowed) return 'taken';
  return status.count > 0 ? 'lifted' : 'free';
}

/**
 * The i18n key of the slot line for a verdict. Kept next to the verdict so the
 * two cannot drift into a screen that says one thing and means another.
 */
export function slotLineKey(verdict: SlotVerdict): string {
  switch (verdict) {
    case 'free': return 'hub.offCatalog.slotFree';
    case 'lifted': return 'hub.offCatalog.slotLifted';
    case 'taken': return 'hub.offCatalog.slotTaken';
    case 'unknown': return 'hub.offCatalog.slotUnknown';
  }
}
