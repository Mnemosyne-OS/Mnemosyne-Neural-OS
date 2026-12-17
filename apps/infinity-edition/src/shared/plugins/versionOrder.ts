// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * versionOrder.ts — is one cartridge version newer than another.
 *
 * ⚠️ NO IMPORTS. The renderer bundles this file (MnemoHub re-exports it from
 * `mnemohub/appCatalog`), so it must stay a leaf. It lives in main because main
 * now answers the question too — for cartridges installed from a repository,
 * which the signed catalog never describes — and two copies of "which version
 * is newer" drift into a store that says "update" while main says "current".
 *
 * @module shared/plugins/versionOrder
 */

/**
 * True when `latest` is a strictly newer version than `installed` (numeric,
 * dot-separated, `v` prefix tolerated). Field-by-field integer compare so e.g.
 * 1.0.0 > 0.900.0 (not string-compared). Missing fields count as 0.
 */
export function isNewerVersion(latest: string, installed: string): boolean {
  const parse = (v: string) => v.replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const a = parse(latest || '0');
  const b = parse(installed || '0');
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}
