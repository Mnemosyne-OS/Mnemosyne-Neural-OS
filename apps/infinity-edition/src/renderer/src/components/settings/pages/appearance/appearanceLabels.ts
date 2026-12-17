// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * appearanceLabels — the names Settings › Appearance shows for the themes, the
 * icon packs and the background layers.
 *
 * The data modules (useTheme, iconPacks, useBackground) carry English labels
 * written in the code (« Dark Void », « Grid », « Lucide Color »), and the
 * page printed them as they were in every language. They stay as data; the
 * page reads its names here.
 *
 * Each name is a literal `t('…')` call, so the i18n completeness test checks
 * it, and each table is a `Record` over the real ids, so a theme, pack or
 * layer added later without a name is a compile error.
 *
 * Values only, no component ([[fast-refresh-mixed-exports]]).
 *
 * @module settings/pages/appearance/appearanceLabels
 */
import type { ThemeId } from '../../../../theme/useTheme';
import type { IconPackId } from '../../../../theme/iconPacks';
import type { BackgroundId } from '../../../../theme/useBackground';

type Translate = (key: string) => string;

/** Lower case (« sombre »), the word the colour card's scope line uses too:
 *  the page capitalises it where it stands alone, in CSS. */
export function themeNames(t: Translate): Record<ThemeId, string> {
  return {
    dark: t('appearance.theme_dark'),
    light: t('appearance.theme_light'),
    'tokyo-night': t('appearance.theme_tokyoNight'),
    glass: t('appearance.theme_glass'),
    hud: t('appearance.theme_hud'),
  };
}

/** The icon packs' names, in the reader's language. */
export function packNames(t: Translate): Record<IconPackId, string> {
  return {
    geometric: t('appearance.packName.geometric'),
    lucide: t('appearance.packName.lucide'),
    'lucide-color': t('appearance.packName.lucideColor'),
    emoji: t('appearance.packName.emoji'),
    neon: t('appearance.packName.neon'),
    aurora: t('appearance.packName.aurora'),
    tiles: t('appearance.packName.tiles'),
  };
}

/** Each background's name and one-line description, in the reader's language. */
export function backgroundNames(t: Translate): Record<BackgroundId, { name: string; sub: string }> {
  return {
    grid: { name: t('appearance.bgName.grid'), sub: t('appearance.bgSub.grid') },
    infinity: { name: t('appearance.bgName.infinity'), sub: t('appearance.bgSub.infinity') },
    neural: { name: t('appearance.bgName.neural'), sub: t('appearance.bgSub.neural') },
    neuralmap: { name: t('appearance.bgName.neuralmap'), sub: t('appearance.bgSub.neuralmap') },
    custom: { name: t('appearance.bgName.custom'), sub: t('appearance.bgSub.custom') },
    module: { name: t('appearance.bgName.module'), sub: t('appearance.bgSub.module') },
    physics: { name: t('physics.layer'), sub: t('physics.layerDesc') },
    brain: { name: t('appearance.bgName.brain'), sub: t('appearance.bgSub.brain') },
  };
}
