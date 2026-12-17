// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeUrl.ts — where a cartridge's iframe actually points.
 *
 * This is one function because it was two, copied between SpatialCanvas and
 * PluginStandaloneHost, and because the value it returns decides the
 * ORIGIN the cartridge runs under. Origin decides localStorage, so getting
 * it wrong does not throw or blank the screen: the cartridge boots
 * perfectly, with somebody else's empty storage, and the user is told to
 * start over. That happened — a dock pin dispatched a manifest invented
 * from its own label, with no `entrypoints`, and the fallback quietly sent
 * a dev-server cartridge to `mnemo-plugin://` and its stale built copy.
 *
 * So: one implementation, and a missing entrypoint is LOUD.
 *
 * @module lib/cartridgeUrl
 */

import { cartridgeOrigin } from '../../../shared/plugins/cartridgeOrigin';

export interface CartridgeManifestLike {
  entrypoints?: { renderer?: string };
}

/**
 * The URL to load a cartridge's renderer in an iframe.
 *
 * `manifest` must be the INSTALLED manifest (`plugins.getInstalled()`), not
 * one built from a label: only it carries the entrypoint a dev-served
 * cartridge needs.
 */
export function cartridgeEntrypointUrl(
  pluginId: string,
  manifest: CartridgeManifestLike | undefined,
  query = '',
): string {
  const declared = manifest?.entrypoints?.renderer;
  if (!declared) {
    // Not a crash, but never silent: the caller handed over a manifest that
    // cannot say where the cartridge lives.
    console.warn(
      `[cartridge-url] "${pluginId}" was launched with a manifest carrying no entrypoints.renderer — `
      + 'falling back to the packaged copy. A cartridge served by its dev server will load its BUILT '
      + 'files under a different origin, with a different localStorage.',
    );
  }
  const rendererPath = declared || 'index.html';
  if (/^https?:\/\//i.test(rendererPath)) return `${rendererPath}${query}`;
  // Its OWN origin (doc 287, pentest 2026-12 C-01): never the shared
  // `mnemo-plugin://app` every cartridge used to run under.
  return `${cartridgeOrigin(pluginId)}/${rendererPath.replace(/^\//, '')}${query}`;
}

/**
 * The URL to load once main started the app's own server (a store install
 * granted `server:run`, main/plugins/cartridgeHubServer). The server's
 * address replaces the static one; the query the host built (theme, lang,
 * widget, instance) is kept. Without a served URL, the static one as is.
 */
export function servedEntrypointUrl(entrypointUrl: string, servedUrl: string | null | undefined): string {
  if (!servedUrl) return entrypointUrl;
  try {
    const served = new URL(servedUrl);
    const query = entrypointUrl.indexOf('?');
    if (query >= 0) {
      const params = new URLSearchParams(entrypointUrl.slice(query + 1));
      params.forEach((value, key) => served.searchParams.set(key, value));
    }
    return served.toString();
  } catch (err) {
    console.warn('[cartridge-url] unreadable served URL, staying on the static files:', servedUrl, err);
    return entrypointUrl;
  }
}
