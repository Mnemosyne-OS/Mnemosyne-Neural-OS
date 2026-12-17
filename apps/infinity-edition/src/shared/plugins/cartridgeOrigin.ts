// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeOrigin.ts — one origin per installed cartridge (pentest 2026-12, C-01).
 *
 * Every installed cartridge used to be served as `mnemo-plugin://app/<id>/…`,
 * so all of them shared the origin `mnemo-plugin://app`: with the frame's
 * `allow-same-origin`, a cartridge read every other cartridge's localStorage,
 * IndexedDB and DOM, and ran code in their frames (measured, harness of
 * tools/security/cartridge-frame-harness). Now each one is served from a host
 * of its own, `mnemo-plugin://<host>/…`, and the host IS the origin.
 *
 * Pure and dependency-free: the protocol handler (main) and the URL builder
 * (renderer) must compute the same host from the same id, so both import this.
 *
 * @module shared/plugins/cartridgeOrigin
 */

/** The scheme every installed cartridge is served under. */
export const CARTRIDGE_SCHEME = 'mnemo-plugin';

/**
 * The host every cartridge shared before. It now serves ONE page, the export
 * side of the storage copy, and only to the shell (a one-time token): no
 * document that a cartridge can load runs under this origin any more.
 */
export const LEGACY_HOST = 'app';

/** The path, on any `mnemo-plugin` host, of the two pages of the storage copy. */
export const ORIGIN_COPY_DIR = '__origin-copy__';

/** Messages between the storage copy's two pages and the shell (doc 287). */
export const COPY_MESSAGES = {
  exported: 'MNEMO_ORIGIN_COPY_EXPORT',
  ready: 'MNEMO_ORIGIN_COPY_READY',
  importIt: 'MNEMO_ORIGIN_COPY_IMPORT',
  done: 'MNEMO_ORIGIN_COPY_DONE',
} as const;

/** 32-bit FNV-1a, hex. Same result in main and renderer, no crypto module needed. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * The host a cartridge is served from: a readable slug of its id plus a hash
 * of the EXACT id, so two ids that slug alike (`@a/b-c` and `@a-b/c`) never
 * share an origin, and a store cartridge cannot pick an id that lands on
 * another's storage.
 *
 * 🪤 A host made only of digits is read by Chromium as an IP address on a
 * standard scheme (creationProtocol learned it): the slug always starts with
 * a letter. Lower-case only, a DNS label (63 characters at most).
 *
 * @param pluginId - The installed cartridge's id, e.g. `@mnemosyne-plugins/mnemo-crm`
 */
export function cartridgeHost(pluginId: string): string {
  let slug = pluginId.toLowerCase().replace(/^@/, '').replace(/\//g, '--').replace(/[^a-z0-9-]/g, '-');
  slug = slug.replace(/^-+|-+$/g, '');
  if (!/^[a-z]/.test(slug)) slug = `c${slug}`;
  slug = slug.slice(0, 54).replace(/-+$/, '');
  return `${slug}-${fnv1a(pluginId)}`;
}

/** `mnemo-plugin://<host>` for a cartridge. */
export function cartridgeOrigin(pluginId: string): string {
  return `${CARTRIDGE_SCHEME}://${cartridgeHost(pluginId)}`;
}

/**
 * A URL saved before this change (`mnemo-plugin://app/<id>/<rest>`, kept in a
 * stored window layout) rewritten to the cartridge's own origin. Any other URL
 * (a dev server, an already-converted one) is returned unchanged.
 */
export function toCartridgeOriginUrl(url: string, pluginId: string): string {
  const legacy = `${CARTRIDGE_SCHEME}://${LEGACY_HOST}/${pluginId}/`;
  if (!url.startsWith(legacy)) return url;
  return `${cartridgeOrigin(pluginId)}/${url.slice(legacy.length)}`;
}

/** True for a URL a cartridge is served from by the protocol (not a dev or hub server). */
export function isProtocolCartridgeUrl(url: string): boolean {
  return url.startsWith(`${CARTRIDGE_SCHEME}://`);
}
