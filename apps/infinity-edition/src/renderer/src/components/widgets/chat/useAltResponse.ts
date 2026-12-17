// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAltResponse — the second opinion a reply can be asked for.
 *
 * Regenerating an answer against the OTHER read-scope: if the first one was
 * grounded in the notes vault it re-asks with the vault filter off, and the
 * other way round. That is the whole point of the alt tab — not a re-roll of
 * the same question, but the same question asked of a different memory.
 *
 * The stream writes into the message's `altContent`, so the reader can flip
 * between the two answers with the tabs while the second one is still being
 * written. Lifted out of ChatWidget unchanged; every value it reads is handed
 * in, which is what makes the dependency list of a 100-line callback visible
 * at last.
 */
import { useCallback } from 'react';
import { findNotesVault, type Message, type ChatVaultEntry } from './chatTypes';
import type { RagSource } from '../RagSourcesPanel';
import { localizeModelError } from '../../../lib/modelErrors';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';
import { composeTurnSystemPrompt, type TurnPromptOptions } from './turnPrompt';

type ThinkingMode = TurnPromptOptions['thinkingMode'];
import { buildLensBlock, type MbtiLens } from './mbtiLens';
import { buildContextPrompt } from './promptBuilders';

/**
 * Must equal `PROTECTED_VAULT_CLOUD_BLOCKED_CODE` in main/vault/vaultGovernance.
 * Duplicated for the same reason as in useInferenceRunner — the renderer cannot
 * import main-process code — and kept honest by the drift test in
 * vaultGovernance.test.ts, which reads this file.
 */
const PROTECTED_VAULT_CLOUD_BLOCKED_CODE = 'PROTECTED_VAULT_CLOUD_BLOCKED';

export interface UseAltResponseParams {
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  isStreaming: boolean;
  setIsStreaming: (v: boolean) => void;
  vaultList: ChatVaultEntry[];
  cleanupRef: React.MutableRefObject<(() => void) | null>;
  personaBlock: string;
  mbtiLens: MbtiLens;
  profile: Record<string, unknown> | null;
  lang: string | undefined;
  topK: number;
  queryMode: string;
  thinkingMode: ThinkingMode;
  lambda: number;
  openMind: boolean;
  voiceMode: boolean;
  companionVoice: boolean;
  /** The conversation-wide lock a protected-vault answer sets. */
  protectedLock: { vaults: string[]; since: string } | undefined;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

/**
 * The second opinion for one reply: the other read-scope, streamed into the
 * message's `altContent`, ended once by `teardown` whatever ends it.
 */
async function runAlternative(a: UseAltResponseParams, msgIdx: number): Promise<void> {
  const {
    messages, setMessages, isStreaming, setIsStreaming, vaultList, cleanupRef,
    personaBlock, mbtiLens, profile, lang, topK, queryMode, thinkingMode,
    lambda, openMind, voiceMode, companionVoice, protectedLock, t,
  } = a;
  const msg = messages[msgIdx];
  if (!msg || msg.role !== 'mnemosyne' || isStreaming) return;
  const notesVaultId = findNotesVault(vaultList)?.id;
  if (!notesVaultId) return;

  const currentVaultId = msg.ragScope?.vaultId;
  const altVaultId = currentVaultId === notesVaultId ? undefined : notesVaultId;

  setMessages(prev => prev.map((m, i) =>
    i === msgIdx ? { ...m, isGeneratingAlt: true, activeTab: 'alt' } : m
  ));
  setIsStreaming(true);

  const prevHistory = messages.slice(0, msgIdx);
  const lastUserMsg = prevHistory.filter(m => m.role === 'user').pop();
  const promptText = lastUserMsg ? lastUserMsg.content : '';
  const lastFocusedNode = lastUserMsg?.focusedNode;
  // Same assembler as the main send path. This used to re-stack the policies inline
  // and had already drifted — no cognitive lens, no document instruction — which is
  // precisely the failure mode turnPrompt.ts exists to prevent. `hasExternalContext`
  // is false because regenerating an alternative never re-runs the web, so this turn
  // genuinely has no live source and the model must be told.
  const systemPrompt = composeTurnSystemPrompt({
    profile, lang, thinkingMode, openMind, voiceMode, companionVoice, personaBlock,
    lensBlock: buildLensBlock(mbtiLens),
    hasExternalContext: false,
    question: promptText,
  });
  const prompt = buildContextPrompt(prevHistory.slice(0, -1), promptText, lastFocusedNode);

  let chunksReceived = 0;
  let accumulatedText = '';
  const finishAlt = (errorMsg?: string, finalSources?: RagSource[], credit?: CreditRefusal | null) => {
    // 🚨 BOTH subscriptions, on EVERY ending — same defect as the main runner
    // had, in the file that copied its shape. `unsubStage()` ran only on the
    // Stop/unmount path, so every alternative answer that simply finished left
    // its `model:inferStage` listener behind, still writing `pipelineStage`
    // onto the message index it captured.
    teardown();
    setMessages(prev => prev.map((m, i) => {
      if (i !== msgIdx) return m;
      return {
        ...m,
        altContent: errorMsg && chunksReceived === 0 ? `⚠ ${errorMsg}` : accumulatedText,
        altRagSources: finalSources,
        isGeneratingAlt: false,
        activeTab: 'alt',
        // Refused for want of credit: the same doors as a refused main turn,
        // drawn under this bubble while the alternative tab is shown
        // (ChatMessages reads `altCreditBlock`). A later success clears it.
        altCreditBlock: credit ? { reason: credit } : undefined,
      };
    }));
    setIsStreaming(false);
  };

  // Safety timeout — same shape as useInferenceRunner.startInfer (300s initial,
  // reset to 60s after each token). Without this, a hung alt-response stream
  // leaves isGeneratingAlt/isStreaming stuck true forever, which also blocks
  // send()/new/load conversation for the rest of the session.
  let safetyTimer = setTimeout(() => {
    if (cleanupRef.current) {
      unsub();
      finishAlt(t('chat.errorLocalTimeout'));
    }
  }, 300_000);

  const resetTimer = () => {
    clearTimeout(safetyTimer);
    safetyTimer = setTimeout(() => {
      if (cleanupRef.current) {
        unsub();
        finishAlt(t('chat.errorTokenStall'));
      }
    }, 60_000); // 60s without a new token = real stall
  };

  const unsub = window.mnemo.model.onChunk((chunk: { text: string; done: boolean }) => {
    if (chunk.done) { clearTimeout(safetyTimer); finishAlt(); unsub(); return; }
    if (chunk.text) {
      chunksReceived++;
      resetTimer(); // reset on every received token
      accumulatedText += chunk.text;
      setMessages(prev => prev.map((m, i) =>
        i === msgIdx ? { ...m, altContent: accumulatedText } : m
      ));
    }
  });

  const unsubStage = window.mnemo.model.onStage((stage: { stage: string }) => {
    setMessages(prev => prev.map((m, i) =>
      i === msgIdx ? { ...m, pipelineStage: stage.stage } : m
    ));
  });
  const ownCleanup = () => { unsub(); unsubStage(); };
  cleanupRef.current = ownCleanup;

  /**
   * The one ending. Drops both subscriptions and the safety timer, once, and
   * only releases `cleanupRef` while the slot is still ours — Stop clears it
   * itself, and the infer promise of the turn it killed lands afterwards,
   * sometimes after a newer turn has taken the slot.
   */
  let torn = false;
  const teardown = (): void => {
    if (torn) return;
    torn = true;
    clearTimeout(safetyTimer);
    unsub();
    unsubStage();
    if (cleanupRef.current === ownCleanup) cleanupRef.current = null;
  };

  try {
    const result = await window.mnemo.model.infer({
      prompt, ragQuery: promptText, systemPrompt, stream: true, temperature: 0.72, maxTokens: 8192,
      topK, queryMode, vaultId: altVaultId, disableRAG: false, rerank: { lambda },
      // The alternative answer is another turn of the same conversation, so it is
      // bound by the same lock. Omitting it here would have made the alt tab the
      // way around the guard.
      conversationLockVaults: protectedLock?.vaults
    }) as {
      success: boolean; error?: string; errorCode?: string; text?: string;
      ragSources?: RagSource[]; protectedVaults?: string[];
    } | undefined;

    clearTimeout(safetyTimer);

    if (result && result.success === false) {
      unsub();
      if (chunksReceived === 0) {
        // [VAULT-GOV] This path had no errorCode branch at all, so a governance
        // refusal reached the user as the raw English `[ERR_…]` string — the one
        // message in the app that is a deliberate decision, shown as a crash.
        // The alternative tab has no consent button (it is not the turn the runner
        // is holding), so the message has to carry the way out on its own.
        const friendly = result.errorCode === PROTECTED_VAULT_CLOUD_BLOCKED_CODE
          ? t('chat.errorProtectedVaultCloudAlt', {
              vaults: result.protectedVaults?.length
                ? result.protectedVaults.join(' · ')
                : t('chat.protectedVaultUnnamed'),
            })
          : undefined;
        finishAlt(friendly ?? localizeModelError(result.error ?? 'Unknown error', t), undefined, creditRefusalOf(result.errorCode));
      }
      else finishAlt();
      return;
    }
    finishAlt(undefined, result?.ragSources);
  } catch (err) {
    clearTimeout(safetyTimer);
    unsub();
    finishAlt(String(err));
  }
}

export function useAltResponse(p: UseAltResponseParams) {
  const {
    messages, setMessages, isStreaming, setIsStreaming, vaultList, cleanupRef,
    personaBlock, mbtiLens, profile, lang, topK, queryMode, thinkingMode,
    lambda, openMind, voiceMode, companionVoice, protectedLock, t,
  } = p;

  const generateAltResponse = useCallback((msgIdx: number): Promise<void> => runAlternative({
    messages, setMessages, isStreaming, setIsStreaming, vaultList, cleanupRef,
    personaBlock, mbtiLens, profile, lang, topK, queryMode, thinkingMode,
    lambda, openMind, voiceMode, companionVoice, protectedLock, t,
  }, msgIdx),
  // setMessages/setIsStreaming are raw useState setters and cleanupRef is a ref:
  // React guarantees all three stable, so listing them adds no re-run.
  [personaBlock, mbtiLens, messages, isStreaming, profile, lang, topK, queryMode, vaultList, thinkingMode, lambda, openMind, voiceMode, companionVoice, protectedLock, t, setMessages, setIsStreaming, cleanupRef]);

  const switchTab = useCallback((msgIdx: number, tab: 'current' | 'alt') => {
    const msg = messages[msgIdx];
    if (!msg || msg.role !== 'mnemosyne') return;

    if (tab === 'alt' && !msg.altContent && !msg.isGeneratingAlt) {
      generateAltResponse(msgIdx);
    } else {
      setMessages(prev => prev.map((m, i) =>
        i === msgIdx ? { ...m, activeTab: tab } : m
      ));
    }
  }, [messages, generateAltResponse, setMessages]);

  return { generateAltResponse, switchTab };
}
