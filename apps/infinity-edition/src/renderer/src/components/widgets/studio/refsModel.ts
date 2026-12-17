// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * refsModel — which model can carry the brand kit, when the chosen one cannot
 * (doc 92 §24).
 *
 * Field 2026-09-30: « le kit de marque n'est pas possible d'inclure ». The
 * default OpenRouter model (Ming Design) declares `input_references` 0..0 in
 * OpenRouter's own catalogue: it takes no picture at all, so a kit cannot ride
 * on it. Refusing was right; leaving the person to find a model that CAN in a
 * list of fifty was not.
 *
 * @module studio/refsModel
 */

export interface RefsRoute {
  route: string;
  available: boolean;
  models: Array<{ id: string; refsMax?: number }>;
}

/**
 * Models known to do well with a charter, in order. Only a PREFERENCE among
 * those that declare enough references: a model is never picked for being on
 * this list alone.
 */
export const REFS_PREFERRED: ReadonlyArray<string> = [
  'google/gemini-3.1-flash-image',
  'gemini-3.1-flash-image',
  'google/gemini-3-pro-image',
  'gemini-3-pro-image',
  'bytedance-seed/seedream-5-0-pro',
  'openai/gpt-image-2',
];

/**
 * The model to switch to so `needed` references can travel: on the CURRENT
 * route first (a person who chose a door keeps it), then on any other route
 * that is available. Among the candidates, the preferred list first, then the
 * one that carries the most. Null when no model anywhere can.
 */
export function pickModelForRefs(
  routes: readonly RefsRoute[], currentRoute: string, needed: number,
): { route: string; modelId: string } | null {
  if (needed <= 0) return null;
  const rank = (id: string): number => {
    const i = REFS_PREFERRED.indexOf(id);
    return i === -1 ? REFS_PREFERRED.length : i;
  };
  const best = (r: RefsRoute): string | null => {
    const fit = r.models.filter(m => (m.refsMax ?? 0) >= needed);
    if (fit.length === 0) return null;
    fit.sort((a, b) => rank(a.id) - rank(b.id) || (b.refsMax ?? 0) - (a.refsMax ?? 0) || a.id.localeCompare(b.id));
    return fit[0]?.id ?? null;
  };
  const here = routes.find(r => r.route === currentRoute && r.available);
  const onHere = here ? best(here) : null;
  if (onHere) return { route: currentRoute, modelId: onHere };
  for (const r of routes) {
    if (r.route === currentRoute || !r.available) continue;
    const m = best(r);
    if (m) return { route: r.route, modelId: m };
  }
  return null;
}
