// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceRetrieval.ts — the memory half of a spoken turn's request, built in ONE
 * place for the turn and for the prefetch that runs during the silence before
 * it (doc 31 §12.5).
 *
 * Main serves a prefetch to a turn only when both ask the same search (same
 * words, same settings). Two copies of this request would drift apart the first
 * time a setting is added to one of them, and every turn would then miss without
 * a word: the request is built here, and both sides read it from here.
 */
import {
  readTopK, readQueryMode, readRagStrategy, readRagFocusK, readLambda, readThinkingMode,
  resolveFocusStrategy,
} from '../../widgets/chat/retrievalPrefs';
import { voiceRagQuery } from './voiceComplexity';
import { extractHermesRequest } from './voiceCommands';
import { orbManualLocale, readOrbVaults } from './orbPrefs';

/** A line of the orb's own history, as far as this module needs it. */
interface HistoryLine { role: string; content: string }

/**
 * The person's previous sentence, which a short follow-up is searched with.
 *
 * @param history - The orb's history
 * @param currentRecorded - True when the current sentence is already its last
 *   user line (the turn), false when it is not recorded yet (the prefetch)
 * @param assistantName - Stripped from the front: « Irina, » is not a topic
 * @returns The previous sentence, or undefined
 */
export function previousUserLine(history: readonly HistoryLine[], currentRecorded: boolean, assistantName: string): string | undefined {
  const users = history.filter(h => h.role === 'user');
  const said = (currentRecorded ? users.slice(-2, -1) : users.slice(-1))[0]?.content;
  return said ? (extractHermesRequest(said, assistantName) ?? said) : undefined;
}

/**
 * The fields of `model:infer` that decide what memory a spoken turn reads.
 *
 * The retrieval settings are the SAME ones the chat uses: they are global
 * preferences, not the chat's property.
 *
 * @param text - The question the turn answers
 * @param previousUser - See previousUserLine
 * @param lang - The language the orb answers in, which is the manual it reads
 */
export function voiceRetrievalFields(text: string, previousUser: string | undefined, lang: string) {
  const focusK = readRagFocusK();
  // [DOC-182 §11.8] Settings › Voice › Orb: the manual only when asked, and the
  // vaults the person picked. Read here, so the prefetch and the early answer
  // ask the very same search as the turn.
  const manualLocale = orbManualLocale(text, lang);
  const vaultIds = readOrbVaults();
  return {
    // A short follow-up is searched with the person's previous sentence
    // (never the assistant's): « c'est en cours » alone has no topic.
    ragQuery: voiceRagQuery(text, previousUser),
    // [DOC-159 B1] The shipped manual, as the chat reads it. Until this the orb
    // had no page about the product and answered « comment je fais X » from
    // general knowledge: invented buttons, said with confidence. A language
    // with no pages leaves it silent on main's side. It is part of the prefetch
    // key, which is why it lives here and nowhere else.
    ...(manualLocale ? { manualLocale } : {}),
    // Absent = every vault that answers, as before the setting existed.
    ...(vaultIds.length ? { vaultIds } : {}),
    maxTokens: 900,
    // Every spoken turn searches memory. The « short replies in local » switch
    // turned it off for any sentence under 15 words, which is most questions
    // put to a memory assistant; it was removed on 2026-10-22.
    disableRAG: false,
    topK: readTopK(),
    queryMode: readQueryMode(),
    rerank: { lambda: readLambda() },
    ragSelect: {
      // 'auto' leaves the choice to the thinking mode, exactly as in the chat.
      strategy: resolveFocusStrategy(readRagStrategy(), readThinkingMode()),
      k: typeof focusK === 'number' ? focusK : undefined,
    },
    // 🚨 TRUE for every spoken turn, whatever route answers it. It used to be
    // `!useLocal`, so the field called `spoken` actually meant "spoken AND
    // cloud-routed" — a trap the moment anything else asked "is this spoken?".
    // The cross-encoder guard asks exactly that (spokenFlagDrift.test.ts).
    spoken: true as const,
  };
}
