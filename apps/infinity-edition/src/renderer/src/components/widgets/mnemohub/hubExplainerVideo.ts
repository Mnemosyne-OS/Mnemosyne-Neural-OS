// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * hubExplainerVideo — the Hub's own « how it works » video: how to turn a
 * GitHub project into a Mnemosyne OS cartridge, one per language (Tony,
 * 2026-12-08, published on YakaDevLab and Mnemosyne OS).
 *
 * Same shape as a cartridge's `tutorialVideo`, read by the same helper, so the
 * id guard and the language choice (the person's, else English, else the
 * first) are the cartridges' ones.
 *
 * @module mnemohub/hubExplainerVideo
 */
import { tutorialVideoFromManifest, type TutorialVideo } from '../../../../../shared/plugins/cartridgeTutorialVideo';

export const HUB_EXPLAINER_VIDEO: Readonly<Record<string, string>> = {
  fr: 'https://www.youtube.com/watch?v=c69xuETxOWM',
  en: 'https://youtu.be/2Rm6lkap1w8',
  es: 'https://youtu.be/bWZOEzxnxiE',
};

/** The explainer in `lang`, else in English. */
export function hubExplainerVideo(lang: string): TutorialVideo | null {
  return tutorialVideoFromManifest({ tutorialVideo: HUB_EXPLAINER_VIDEO }, lang);
}
