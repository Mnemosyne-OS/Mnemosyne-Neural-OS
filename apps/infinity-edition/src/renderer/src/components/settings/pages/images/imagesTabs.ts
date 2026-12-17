// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * imagesTabs — the tabs of Settings › Images (2026-10-22, Tony: « trop de
 * bruit … complètement revu pour être plus simple à comprendre »), the same
 * shape as Settings › Voice. Memory (what the image memory reads), Tools (the
 * one-click picture tools), Generation (drawing on this machine). The image
 * engine is above the tabs: every tab needs it.
 *
 * Values only, no component: a component file that also exports values is a
 * Fast Refresh boundary ([[fast-refresh-mixed-exports]]).
 *
 * @module settings/pages/images/imagesTabs
 */

export const IMAGES_TABS = ['memory', 'tools', 'create'] as const;
export type ImagesTab = (typeof IMAGES_TABS)[number];

/** The tab last opened, a per-viewer convenience: lost storage opens the first. */
export const IMAGES_TAB_KEY = 'mnemo:images_settings_tab';

export function readImagesTab(): ImagesTab {
  try {
    const v = localStorage.getItem(IMAGES_TAB_KEY);
    return (IMAGES_TABS as readonly string[]).includes(v ?? '') ? (v as ImagesTab) : 'memory';
  } catch (err) {
    console.warn('[images settings] could not read the last tab:', err);
    return 'memory';
  }
}

export function writeImagesTab(tab: ImagesTab): void {
  try { localStorage.setItem(IMAGES_TAB_KEY, tab); }
  catch (err) { console.warn('[images settings] could not remember the tab:', err); }
}

/**
 * Where each running job's bar is drawn: under the card whose button started
 * it. A kind this table does not know goes under the engine, the card every
 * job depends on, so a new job is never drawn nowhere.
 */
export function jobCard(kind: string): 'engine' | 'memory' | 'rmbg' | 'upscaler' | 'depth' {
  switch (kind) {
    case 'download':
    case 'index':
      return 'memory';
    case 'rmbg':
      return 'rmbg';
    case 'upscaler':
      return 'upscaler';
    case 'depth':
      return 'depth';
    default:
      return 'engine';
  }
}
