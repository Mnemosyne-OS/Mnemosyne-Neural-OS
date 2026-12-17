// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * favorites — ★ on the My Day screen (doc 282 §8.2): the element becomes a
 * note filed in the vault the person chose, and the vault's watcher makes it a
 * chronicle. The note reads on its own, without the app.
 *
 * Filed through `capture.toVault`, the door the conversation summary and the
 * evening journal use. Nothing is filed without the gesture.
 *
 * Taking the star off removes the element from « Mes favoris »; the note
 * stays in the vault. There is no door to forget one chronicle from the
 * renderer (doc 282 §8.2): the screen says so, and the person deletes the note
 * from the vault if they want it gone.
 *
 * @module widgets/agenda/myDay/favorites
 */
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { toBase64Utf8 } from '../../../../lib/utf8Base64';
import type { KeptItem } from '../../../../../../shared/myDay/myDayTypes';
import { dayKey } from '../../todo/todoShared';

type T = (key: string, params?: Record<string, string | number>) => string;

/** A vault ★ can file into: a real vault, not a sandbox, not unreadable. MAXIMUM is offered and labelled. */
export interface FavVault {
  workspaceId: string;
  name: string;
  protection: string | null;
}

/** The vaults a favourite can go to; provisional and sandbox vaults are left out. */
export async function favoriteVaults(): Promise<FavVault[] | string> {
  try {
    const res = await withIpcTimeout(window.mnemo.capture.destinations(), 'capture.destinations');
    if (!res?.success || !res.data) return res?.error ?? 'NO_ANSWER';
    return res.data.vaults
      .filter((v) => !v.sandbox && v.extensions.some((e) => e.replace(/^\./, '').toLowerCase() === 'md'))
      .map((v) => ({ workspaceId: v.workspaceId, name: v.name, protection: v.protection ?? null }));
  } catch (err) {
    console.warn('[MY-DAY] vaults not read:', err instanceof Error ? err.message : err);
    return err instanceof Error ? err.message : String(err);
  }
}

function slug(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'favori';
}

/** The note a favourite becomes. Pure. */
export function favoriteNote(item: Omit<KeptItem, 'at'>, at: number, lang: string, t: T): { fileName: string; markdown: string } {
  // The person's day, not UTC's: a star at 00:30 belongs to the day it was given.
  const day = dayKey(at);
  const fmt = (iso: string) => new Date(iso).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
  const lines = [
    `# ${item.title}`,
    '',
    `- ${t('myDay.fav.note.source')} : ${item.source}`,
    ...(item.link ? [`- ${t('myDay.fav.note.link')} : ${item.link}`] : []),
    ...(item.published ? [`- ${t('myDay.fav.note.published')} : ${fmt(item.published)}`] : []),
    `- ${t('myDay.fav.note.kept', { date: fmt(new Date(at).toISOString()) })}`,
    ...(item.topic ? [`- ${t('myDay.fav.note.topic')} : ${item.topic}${item.quote ? ` (« ${item.quote} »)` : ''}`] : []),
    ...(item.excerpt ? ['', item.excerpt] : []),
    '',
  ];
  return { fileName: `ma-journee-${day}-${slug(item.title)}.md`, markdown: lines.join('\n') };
}

/**
 * Files the note, then records the ★ in main. Returns null when both were done,
 * else the reason; a note filed but not recorded is said, never hidden.
 */
export async function addFavorite(item: Omit<KeptItem, 'at'>, vault: FavVault, lang: string, t: T, now = Date.now()): Promise<string | null> {
  const { fileName, markdown } = favoriteNote(item, now, lang, t);
  try {
    const filed = await withIpcTimeout(window.mnemo.capture.toVault({
      workspaceId: vault.workspaceId,
      items: [{ bytesBase64: toBase64Utf8(markdown), suggestedName: fileName, mime: 'text/markdown' }],
    }), 'capture.toVault');
    if (!filed?.success || (filed.data?.saved ?? 0) < 1) return filed?.data?.failed?.[0]?.error ?? filed?.error ?? 'NOT_FILED';
    const rec = await withIpcTimeout(window.mnemo.myDay.favorite({ on: true, item, vaultId: vault.workspaceId, fileName }), 'myDay.favorite');
    return rec?.success ? null : `FILED_NOT_RECORDED:${rec?.error ?? 'NO_ANSWER'}`;
  } catch (err) {
    console.warn('[MY-DAY] favourite not filed:', err instanceof Error ? err.message : err);
    return err instanceof Error ? err.message : String(err);
  }
}

/** Takes the ★ off « Mes favoris »; the note stays in its vault. */
export async function removeFavorite(key: string): Promise<string | null> {
  try {
    const res = await withIpcTimeout(window.mnemo.myDay.favorite({ on: false, key }), 'myDay.favorite');
    return res?.success ? null : (res?.error ?? 'NO_ANSWER');
  } catch (err) {
    console.warn('[MY-DAY] favourite not removed:', err instanceof Error ? err.message : err);
    return err instanceof Error ? err.message : String(err);
  }
}
