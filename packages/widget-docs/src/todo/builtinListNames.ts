// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * builtinListNames — the displayed names of the three ORIGINAL To-do lists, in
 * every language the app ships, for the main process.
 *
 * The renderer resolves them with `t()`. Main has no `t()` and no i18n bundle,
 * but it needs the same answer for one narrow job: when the app is CLOSED and an
 * agent says "file this under En cours", the headless path has to find the list
 * the tab strip would have shown. Without this table a French install answered
 * LIST_NOT_FOUND for the only name that person has ever seen.
 *
 * The values are written escaped so this file stays ASCII: it is generated from
 * the locale files and read by nobody who needs to admire it.
 *
 * WARNING - IT IS A COPY, AND A COPY DRIFTS. `builtinListNames.test.ts` compares
 * it to the locale files key by key and fails when they disagree. The two must
 * never be able to say different things about the same list on the same machine.
 *
 * It reproduces what the UI SAYS, not what the language ought to be. Some of
 * these are poor translations; the fix belongs in the locale files, and this
 * table follows them there rather than correcting them on its own.
 *
 * @module widgets/builtinListNames
 */

/** Locale code -> the three original list keys -> the name on the tab. */
export const BUILTIN_LIST_NAMES: Record<string, Record<string, string>> = {
  en: { wip: 'WIP', perso: 'Perso', other: 'Other' },
  fr: { wip: 'En cours', perso: 'Perso', other: 'Autre' },
  es: { wip: 'En curso', perso: 'Personal', other: 'Otros' },
  de: { wip: 'WIP', perso: 'Privat', other: 'Andere' },
  pt: { wip: 'Em andamento', perso: 'Pessoal', other: 'Outros' },
  ru: { wip: 'В работе', perso: 'Личное', other: 'Другое' },
  zh: { wip: '进行中', perso: '个人', other: '其他' },
};

/** The language this table falls back to when it has never met the code. */
export const FALLBACK_LANG = 'en';

/**
 * A `t()` for the three keys the pure To-do modules ask about, and nothing else.
 *
 * An unknown key comes back AS ITSELF, exactly as a missing translation does in
 * the renderer. It must never come back as a plausible word: a list silently
 * named after a key that does not exist is a list an agent can address and a
 * human cannot see.
 */
export function builtinListT(lang: string): (key: string) => string {
  const code = (lang || '').slice(0, 2).toLowerCase();
  const table = BUILTIN_LIST_NAMES[code] ?? BUILTIN_LIST_NAMES[FALLBACK_LANG] ?? {};
  return (key: string): string => {
    const match = /^todo\.tabs\.(.+)$/.exec(key);
    if (!match) return key;
    const name = table[match[1] as string];
    return name ?? key;
  };
}
