// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cloudModelList.ts — what the creation screen's cloud model list shows, in which order,
 * and the person's starred models (kept per provider, a model id means nothing elsewhere).
 * Pure but for the storage of the stars, which is a comfort: unreadable means no star.
 */

/** One model as `model.listCloudModels` reports it. */
export interface CloudModelRow {
  id: string;
  label?: string;
  priceInPerM?: number;
  priceOutPerM?: number;
  contextTokens?: number;
  textOut?: boolean;
}

/**
 * The models the list offers for `query`: only those the provider says answer in text
 * (a creation writes code; an image or audio model cannot), the starred ones first,
 * each group in the provider's order. A provider that does not say keeps every model.
 * The query matches the id or the label; one that IS a listed id shows the whole list,
 * so a model already chosen does not hide all the others when the list opens.
 */
export function visibleModels(models: readonly CloudModelRow[], favorites: readonly string[], query: string): CloudModelRow[] {
  const text = models.filter((m) => m.textOut !== false);
  const q = query.trim().toLowerCase();
  const exact = !!q && text.some((m) => m.id.toLowerCase() === q);
  const hits = !q || exact ? text : text.filter((m) => m.id.toLowerCase().includes(q) || (m.label ?? '').toLowerCase().includes(q));
  const starred = new Set(favorites);
  return [...hits.filter((m) => starred.has(m.id)), ...hits.filter((m) => !starred.has(m.id))];
}

/** A price per million tokens as the list writes it: 3, 0.15, 0.075, never 2.9999999. */
export function formatUsd(perM: number): string {
  if (perM === 0) return '0';
  if (perM >= 10) return String(Math.round(perM * 10) / 10);
  return String(Number(perM.toPrecision(2)));
}

/** A context window in tokens, short: 128k, 1M. */
export function formatContext(tokens: number): string {
  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toPrecision(2))}M`;
  return `${Math.round(tokens / 1000)}k`;
}

const KEY = 'mnemo.creation.cloudFavorites';
const MAX_PER_PROVIDER = 50;

/** Every provider's starred model ids; none when the storage is empty or unreadable. */
function readAll(): Record<string, string[]> {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, string[]> = {};
    for (const [provider, ids] of Object.entries(v as Record<string, unknown>)) {
      if (Array.isArray(ids)) out[provider] = ids.filter((id): id is string => typeof id === 'string' && !!id).slice(0, MAX_PER_PROVIDER);
    }
    return out;
  } catch (err) {
    console.warn('[CREATION] starred cloud models unreadable, none shown:', err);
    return {};
  }
}

/** The models starred on `provider`. */
export function readFavorites(provider: string): string[] {
  return readAll()[provider] ?? [];
}

/** Stars or unstars `id` on `provider`; returns that provider's new stars. */
export function toggleFavorite(provider: string, id: string): string[] {
  const all = readAll();
  const now = all[provider] ?? [];
  const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id].slice(-MAX_PER_PROVIDER);
  if (next.length) all[provider] = next;
  else delete all[provider];
  try {
    window.localStorage.setItem(KEY, JSON.stringify(all));
  } catch (err) {
    console.warn('[CREATION] starred cloud models not kept:', err);
  }
  return next;
}
