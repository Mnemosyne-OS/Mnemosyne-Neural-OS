// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb notebook in the router (doc 207 §11.3), on the real dock and the real
 * built-in catalogue of each language: one sentence per language opens it, and
 * it takes no sentence meant for another window. Written after the cold review
 * of 2026-11-07, which found « Open the notebook » opening it instead of Notes
 * (the dock label weighed three keywords) and « Ouvre l'orbe », « Open the
 * flags », 打开标签页 opening it for nothing.
 */
import { describe, it, expect } from 'vitest';
import { interpretVoice, interpretTypedCommand, type VoiceActionItem } from './voiceCommands';
import { builtinEntries } from '../../../lib/intentCatalogue';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import type { LangCode } from '../../../i18n/useI18n';

const DOCK: VoiceActionItem[] = ALL_BUILTIN_ITEMS.map((a) => ({ id: a.id, label: a.label }));

/** The window the sentence opens, spoken and typed (`-` = none). */
function opens(said: string, lang: LangCode): { voice: string; typed: string } {
  const v = interpretVoice(said, DOCK, undefined, builtinEntries(lang), undefined, 'Irina') as { kind: string; id?: string };
  const typed = interpretTypedCommand(said, DOCK, builtinEntries(lang));
  return { voice: v.kind === 'action' && v.id ? v.id : '-', typed: typed?.id ?? '-' };
}

describe('the orb notebook in the router (doc 207)', () => {
  it('one natural sentence per language opens it, spoken and typed', () => {
    const forIt: Array<[LangCode, string]> = [
      ['fr', 'Ouvre les étiquettes'], ['en', 'Open the labels'], ['es', 'Abre las etiquetas'], ['de', 'Öffne die Etiketten'],
      ['pt', 'Abre as etiquetas'], ['ru', 'Открой разметку сферы'], ['zh', '打开光球标注'],
    ];
    const bad = forIt.map(([l, s]) => [l, s, opens(s, l)] as const)
      .filter(([, , o]) => o.voice !== 'orb-notebook' || o.typed !== 'orb-notebook')
      .map(([l, s, o]) => `${l} «${s}» → ${JSON.stringify(o)}`);
    expect(bad).toEqual([]);
  });

  it('the neighbours keep their sentences', () => {
    const forOthers: Array<[LangCode, string, string]> = [
      ['en', 'Open the notebook', 'notes'], ['en', 'Open my notebook', 'notes'], ['en', 'open notebook', 'notes'],
      ['fr', 'Ouvre mes notes', 'notes'], ['ru', 'Открой мои заметки', 'notes'], ['pt', 'Abre o caderno', 'notes'],
      ['zh', '打开笔记', 'notes'], ['en', 'Open the review', 'review'],
    ];
    const bad = forOthers.map(([l, s, want]) => [l, s, want, opens(s, l)] as const)
      .filter(([, , want, o]) => o.voice !== want)
      .map(([l, s, want, o]) => `${l} «${s}» → ${o.voice} (want ${want})`);
    expect(bad).toEqual([]);
  });

  it('sentences that do not ask for it never open it', () => {
    const notForIt: Array<[LangCode, string]> = [
      ['fr', "Ouvre l'orbe"], ['en', 'Open the orb'], ['es', 'Abre el orbe'], ['fr', 'Ouvre le routeur'],
      ['fr', 'Lance une vérification'], ['fr', 'Ouvre la vérification'], ['en', 'Open the flags'], ['zh', '打开标签页'],
      ['en', 'Open the notebook'],
    ];
    const bad = notForIt.filter(([l, s]) => {
      const o = opens(s, l);
      return o.voice === 'orb-notebook' || o.typed === 'orb-notebook';
    }).map(([l, s]) => `${l} «${s}»`);
    expect(bad).toEqual([]);
  });
});
