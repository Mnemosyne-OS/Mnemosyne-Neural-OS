// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * modelGroups — a model list of fifty, cut by maker so it can be read.
 *
 * OpenRouter serves every maker's image models behind one key, and a flat list
 * of fifty names is a list nobody scans. Single-vendor routes carry no vendor,
 * and for them this returns null: their list stays as it was.
 *
 * @module studio/modelGroups
 */

export interface VendorGroup<M> {
  vendor: string;
  models: M[];
}

/**
 * The models cut by vendor, groups in order of first appearance, or null when
 * no model names a vendor.
 *
 * A model WITHOUT a vendor on a route where others have one is kept, in its own
 * unnamed group at the end: dropping it would hide a model the host offered.
 */
export function groupByVendor<M extends { vendor?: string }>(models: readonly M[]): VendorGroup<M>[] | null {
  if (!models.some(m => typeof m.vendor === 'string' && m.vendor.length > 0)) return null;
  const groups = new Map<string, M[]>();
  const loose: M[] = [];
  for (const m of models) {
    const v = typeof m.vendor === 'string' ? m.vendor : '';
    if (!v) { loose.push(m); continue; }
    const list = groups.get(v);
    if (list) list.push(m);
    else groups.set(v, [m]);
  }
  const out: VendorGroup<M>[] = [...groups].map(([vendor, list]) => ({ vendor, models: list }));
  if (loose.length > 0) out.push({ vendor: '', models: loose });
  return out;
}
