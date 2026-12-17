// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Streaming inference runner for the Chat widget.
 *
 * Owns the model:infer call lifecycle: chunk/stage subscriptions, safety
 * timeouts (300s initial, 60s per-token stall), error recovery when chunks
 * already arrived, the verbal markdown auto-archiver, and the stop action.
 */
import { chatManualLocale } from '../../../lib/harnessPrefs';
import { useCallback, useRef, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from 'react';
import type { RagSource } from '../RagSourcesPanel';
import type { Message, ChatImageResult } from './chatTypes';
import { detectCreateDocRequest, runArchiver } from './chatArchiver';
import { splitThinking } from './thinkingBlocks';
import { useI18n } from '../../../i18n/useI18n';

/**
 * Aborts the model call behind an active stream subscription, if any, and
 * drops the subscription. Chat is the app's most expensive surface — every
 * turn is a metered inference, sometimes a billed cloud call — so a stream
 * nobody is listening to must not keep running just because the widget
 * closed instead of the user clicking Stop.
 *
 * Exported (rather than folded into the widget's own unmount effect) so it
 * is unit-testable without mounting the whole ChatWidget tree, and so the
 * widget's cleanup and the Stop button can never drift into two different
 * ideas of "the stream is gone".
 */
export function abortActiveStream(cleanupRef: MutableRefObject<(() => void) | null>): void {
  if (!cleanupRef.current) return;
  window.mnemo.model.abort().catch(err => console.warn('[chat] model abort failed:', err));
  cleanupRef.current();
  cleanupRef.current = null;
}

/**
 * Must equal `PROTECTED_VAULT_CLOUD_BLOCKED_CODE` in main/vault/vaultGovernance.
 *
 * Duplicated rather than imported: the renderer tsconfig covers `src/renderer/**`
 * only, and importing main-process code here would drag core-engine and node:fs
 * into the renderer bundle. A drift test in vaultGovernance.test.ts fails if the
 * two literals ever diverge — renaming one side alone would otherwise degrade the
 * refusal into a generic "something went wrong", silently.
 */
const PROTECTED_VAULT_CLOUD_BLOCKED_CODE = 'PROTECTED_VAULT_CLOUD_BLOCKED';
import { localizeModelError } from '../../../lib/modelErrors';
import { rememberOutcome, persistOutcome } from './verificationOutcomes';
import { announceMemoryServed } from '../../canvas/canvasPan';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';

interface InferenceRunnerOptions {
  setMessages: Dispatch<SetStateAction<Message[]>>;
  setIsStreaming: (streaming: boolean) => void;
  /** Holds the unsubscribe functions of the active stream (null when idle) */
  cleanupRef: MutableRefObject<(() => void) | null>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /**
   * [VAULT-GOV] Called with the protected vaults an answer was grounded in, so the
   * CONVERSATION can lock itself. Fires on every route — the local one especially,
   * since that is where protected memory legitimately enters a history that a later
   * cloud turn will re-read.
   */
  onGrounding?: (vaults: string[]) => void;
  /**
   * [DOC-129] The conversation on screen NOW (a ref, read when a verdict comes back):
   * a verdict for a conversation that is not displayed is written into its file.
   */
  currentConversationId?: MutableRefObject<string>;
  /**
   * [DOC-173 §8] The chat window's id: an answer given memory tells the brain
   * backdrop where to send its comets. Absent = nobody is told.
   */
  widgetId?: string;
}

/** Parameters of a single inference request. */
export interface InferRequest {
  prompt: string;
  /** Un-polluted question/context used for RAG retrieval (without any prepended
   *  web-results block) so the memory search isn't drowned by web text. */
  ragQuery?: string;
  systemPrompt: string;
  streamIdx: number;
  reqTopK: number;
  reqQueryMode: 'HYBRID' | 'UNIFIED';
  vaultId?: string;
  /**
   * [MULTI-VAULT] Read scope of MORE than one vault. Main runs one single-vault
   * query per id and concatenates, and gives this precedence over `vaultId` —
   * so it is sent only for a real subset, never as a one-element restatement of
   * `vaultId` that could later disagree with it.
   */
  vaultIds?: string[];
  /** [ORG-SERVER] Spaces of the organisation server ADDED to the local scope (doc 271 §6). */
  orgSpaces?: string[];
  disableRAG?: boolean;
  /** [THEIA] Skip the image channel entirely for this turn (rail toggle OFF). */
  disableImageRecall?: boolean;
  userText?: string;
  reqRerank?: { lambda: number };
  /** [RAG-FOCUS] Memory down-selection strategy; k optional (main-side gearbox sizes it). */
  ragSelect?: { strategy: string; k?: number };
  /** Vision attachments (base64) for cloud multimodal models. */
  images?: Array<{ mimeType: string; data: string }>;
  /**
   * [VAULT-GOV] Set only by the "send anyway" button on a refusal, for one retry.
   * Never carried into the next turn — see the guard in main/vault/vaultGovernance.
   */
  allowProtectedCloud?: boolean;
  /**
   * [VAULT-GOV] The conversation's lock, sent so main can refuse a cloud route for
   * memory a PREVIOUS turn brought in. Carried on the request rather than kept main-
   * side because the renderer owns conversation identity.
   */
  conversationLockVaults?: string[];
  /** [DOC-129] The verified-answer mode: a second pass checks the answer against its sources. */
  verify?: boolean;
  /** [DOC-129] The conversation this turn belongs to, where its verdict must end up. */
  conversationId?: string;
}

/**
 * Writes a verification onto message `idx` — the outcome ONLY where this check's own
 * pending mark (`startedAt === mine`) still stands. The conversation may have been
 * switched while the check ran (only streaming locks it): index `idx` is then another
 * answer, and a verdict written there becomes a proof of the wrong text (verifier
 * pass, 2026-09-27, reproduced by a probe).
 */
export function placeVerification(
  messages: Message[],
  idx: number,
  verification: Message['verification'],
  mine: number | null,
): Message[] {
  return messages.map((m, i) => {
    if (i !== idx) return m;
    if (verification?.status !== 'pending') {
      const cur = m.verification;
      if (cur?.status !== 'pending' || cur.startedAt !== mine) return m;
    }
    return { ...m, verification };
  });
}

/** Longer than main's own deadline (90 s): main answers first, this is the net under it. */
export const VERIFY_RENDERER_TIMEOUT_MS = 100_000;

/**
 * Runs the second pass for one answer and writes its outcome onto the message.
 *
 * @param token - The `verifyToken` that came back with the answer
 * @param answer - The answer's full text
 * @param update - Writes the verification onto THIS turn's message
 */
export async function runAnswerVerification(
  token: string,
  answer: string,
  update: (v: Message['verification']) => void,
): Promise<void> {
  const startedAt = Date.now();
  update({ status: 'pending', startedAt });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const net = new Promise<{ success: false; error: 'VERIFY_TIMEOUT' }>((resolve) => {
      timer = setTimeout(() => resolve({ success: false, error: 'VERIFY_TIMEOUT' }), VERIFY_RENDERER_TIMEOUT_MS);
    });
    const r = await Promise.race([window.mnemo.model.verifyAnswer(token, answer), net]);
    if (r.success) update({ status: 'done', result: r.data, ms: Date.now() - startedAt, sourceLabels: r.sourceLabels, sourceKinds: r.sourceKinds, at: Date.now() });
    // The detail is the cause main measured (a refused route, a 429, no local
    // model): without it every failure read "could not reach the model".
    else update({ status: 'failed', code: r.error, ...('detail' in r && r.detail ? { detail: r.detail } : {}) });
  } catch (err) {
    console.error('[VERIFY] the verification call failed:', err);
    update({ status: 'failed', code: 'VERIFY_FAILED' });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Which credit refusal an inference error code is, if any: the two that leave
 * the person with no route until they act (no grant, a spent balance).
 *
 * @param code - the `errorCode` model:infer returned
 * @returns the reason the bubble's doors are drawn for, or null
 */
export function creditBlockReason(code: string | undefined): CreditRefusal | null {
  return creditRefusalOf(code);
}

/** What main answers a chat turn. */
type InferResult = {
  success: boolean; error?: string; errorCode?: string; text?: string;
  verifyToken?: string;
  ragSources?: RagSource[]; imageResults?: ChatImageResult[];
  imageAllPaths?: string[];
  protectedVaults?: string[]; withheldVaults?: string[];
  provisionalVaults?: string[];
  inactiveVaults?: string[]; imagesOutOfScope?: number;
  imagesWaking?: Message['imagesWaking'];
  orgNotRead?: Array<{ space: string; reason: string }>;
  orgTrimmed?: number;
  memoryTrimmed?: { kept: number; found: number; windowTokens: number; declared: boolean };
  readProtectedVaults?: string[];
};

/** What a turn writes to and reads from: the widget's wiring, the shell language, the refused turns. */
interface RunnerKit {
  setMessages: InferenceRunnerOptions['setMessages'];
  setIsStreaming: InferenceRunnerOptions['setIsStreaming'];
  cleanupRef: InferenceRunnerOptions['cleanupRef'];
  inputRef: InferenceRunnerOptions['inputRef'];
  onGrounding: InferenceRunnerOptions['onGrounding'];
  currentConversationId: InferenceRunnerOptions['currentConversationId'];
  widgetId: InferenceRunnerOptions['widgetId'];
  t: ReturnType<typeof useI18n>['t'];
  lang: ReturnType<typeof useI18n>['lang'];
  blockedRef: { current: Map<number, InferRequest> };
}

/** Classified provider errors → localized, actionable message */
function refusalText(result: InferResult, t: RunnerKit['t']): string | undefined {
  return (
    // A governance refusal, not a failure: name the vault that was protected,
    // or the user reads a deliberate guard as a broken app.
    // `vaults` is never allowed to be empty: "…from a protected vault ()." is a
    // blank that reads as a message which meant to say nothing there. When the
    // list somehow did not survive the IPC hop, say so rather than showing a hole.
    result.errorCode === PROTECTED_VAULT_CLOUD_BLOCKED_CODE
      ? t('chat.errorProtectedVaultCloud', {
          vaults: result.protectedVaults?.length
            ? result.protectedVaults.join(' · ')
            : t('chat.protectedVaultUnnamed'),
        }) :
    result.errorCode === 'CLOUD_QUOTA_EXHAUSTED' ? t('chat.errorCloudQuota')   :
    // The Mnemosyne balance is at zero: NOT the provider-quota sentence,
    // whose « wait a minute » is advice for a budget that refills.
    result.errorCode === 'CLOUD_CREDITS_EXHAUSTED' ? t('chat.errorCreditsExhausted') :
    // The wallet has no credit grant at all (gate word `no_account`).
    // Without its own sentence it surfaced as the API-key one, and sent
    // the person to check a key they never needed (field 2026-12-10).
    result.errorCode === 'no_account'             ? t('chat.errorCreditsNoAccount') :
    result.errorCode === 'CLOUD_AUTH_FAILED'     ? t('chat.errorCloudAuth')    :
    result.errorCode === 'CLOUD_TIMEOUT'         ? t('chat.errorCloudTimeout') :
    // The provider's shared pool was saturated (gate: providerStatus 429) or
    // the gate's own limiter spoke (no providerStatus): the same next step
    // for the human — nothing was charged, send it again in a moment.
    result.errorCode === 'CLOUD_RATE_LIMITED'       ? t('chat.errorCloudRateLimited') :
    result.errorCode === 'CLOUD_LOCAL_RATE_LIMITED' ? t('chat.errorCloudRateLimited') :
    undefined
  );
}

/** A refused turn: kept for a consented replay, and the doors a credit refusal draws. */
function markRefusal(k: RunnerKit, req: InferRequest, result: InferResult): void {
  const { blockedRef, setMessages } = k;
  const { streamIdx } = req;
  // [VAULT-GOV] A refusal is a decision waiting for the human, not a dead end.
  // Keep the exact request so the message can offer "send anyway" and replay
  // this same turn — reconstructing it from the UI state would silently drift
  // (scope, focus node, attachments) and answer a different question.
  if (result.errorCode === PROTECTED_VAULT_CLOUD_BLOCKED_CODE) {
    blockedRef.current.set(streamIdx, req);
    setMessages(prev => prev.map((m, i) =>
      i === streamIdx
        ? { ...m, protectedBlock: { vaults: result.protectedVaults ?? [] } }
        : m
    ));
  }
  // A credit refusal is a dead end without a way on: the bubble draws
  // the three (buy, own key, a local model this machine can hold).
  // Not the provider-quota code: that budget refills on its own.
  const creditReason = creditBlockReason(result.errorCode);
  if (creditReason) {
    setMessages(prev => prev.map((m, i) =>
      i === streamIdx ? { ...m, creditBlock: { reason: creditReason } } : m
    ));
  }
}

/** What the answer was grounded in: the lock, the sources, the comets. */
function showGrounding(k: RunnerKit, result: InferResult | undefined, streamIdx: number): void {
  const { onGrounding, setMessages, widgetId } = k;
  // [VAULT-GOV] What this answer was grounded in locks the conversation. Applied
  // BEFORE the message updates below so a refusal on the very next turn cannot
  // race an unrecorded lock.
  if (result?.readProtectedVaults?.length) onGrounding?.(result.readProtectedVaults);

  // Attach RAG sources — and the protected vaults that were left OUT. The second
  // one matters more: sources explain what the answer used, the withheld list
  // explains what it could not, which is otherwise an invisible gap.
  if (result && carriesAnswerExtras(result)) {
    setMessages(prev => prev.map((m, i) =>
      i === streamIdx
        ? {
            ...m,
            ragSources: result.ragSources,
            imageResults: result.imageResults,
            imageAllPaths: result.imageAllPaths,
            withheldVaults: result.withheldVaults,
            provisionalVaults: result.provisionalVaults,
            inactiveVaults: result.inactiveVaults,
            orgNotRead: result.orgNotRead,
            orgTrimmed: result.orgTrimmed,
            imagesOutOfScope: result.imagesOutOfScope,
            imagesWaking: result.imagesWaking,
            memoryTrimmed: result.memoryTrimmed,
          }
        : m
    ));
  }
  // [DOC-173 §8] What was served, counted, for the brain backdrop's comets.
  // `ragSources` holds vault memory only: the manual is a separate block
  // (inferRagContext), never « your memory ».
  if (widgetId) {
    announceMemoryServed({ widgetId, memory: result?.ragSources?.length ?? 0, images: result?.imageResults?.length ?? 0 });
  }
}

/** [DOC-129] The second pass, started without waiting for it. */
function verifyTurn(
  k: RunnerKit, result: InferResult | undefined, streamIdx: number, verify: boolean | undefined, conversationId: string | undefined,
): void {
  const { currentConversationId, setMessages } = k;
  // [DOC-129] The second pass. `result.text` is the whole answer whether it
  // streamed or not (main returns once the model is done). Not awaited: the
  // answer is shown now, the verdict lands on the same message when it comes.
  if (verify && result?.success && result.verifyToken && result.text) {
    // The reasoning block is folded away on screen: checking it would count
    // claims nobody reads (verifier pass, 2026-09-27).
    const checked = splitThinking(result.text).answer;
    // 🚨 The verdict lands up to 100 s later, by INDEX. The conversation may have
    // been switched meanwhile (only streaming locks it), and index N is then
    // another answer: a proof file with answer B under the verdicts of A. The
    // outcome is written only where THIS check's pending mark still stands.
    let mine: number | null = null;
    void runAnswerVerification(result.verifyToken, checked, (verification) => {
      if (verification?.status === 'pending') mine = verification.startedAt;
      // Kept even when the conversation is not on screen any more, so it can
      // come back with it (verificationOutcomes.ts).
      else if (verification && mine !== null) {
        rememberOutcome(mine, verification);
        // Not on screen any more: its autosave will not run, so its FILE gets the
        // verdict (and never the displayed one's, which its autosave owns).
        if (conversationId && currentConversationId && currentConversationId.current !== conversationId) {
          void persistOutcome(conversationId, mine, verification);
        }
      }
      setMessages(prev => placeVerification(prev, streamIdx, verification, mine));
    });
  }
}

/** One chat turn: subscribes, calls main, settles the bubble whatever ends it. */
async function startTurn(k: RunnerKit, req: InferRequest): Promise<void> {
  const { setMessages, setIsStreaming, cleanupRef, inputRef, t, lang } = k;
  const { prompt, ragQuery, systemPrompt, streamIdx, reqTopK, reqQueryMode, vaultId, vaultIds, orgSpaces, disableRAG, disableImageRecall, userText, reqRerank, ragSelect, images, allowProtectedCloud, conversationLockVaults, verify, conversationId } = req;
  // Track whether real chunks have been received — avoids marking
  // a bubble as error when content already arrived
  let chunksReceived = 0;
  let accumulatedContent = '';

  const finish = async (errorMsg?: string, finalContent?: string) => {
    // 🚨 BOTH subscriptions, on EVERY ending. `unsub()` was called all over the
    // place and `unsubStage()` nowhere but the Stop/unmount path, so a turn that
    // simply FINISHED left its `model:inferStage` listener registered for the
    // life of the window — one more per turn. They are not inert: every one of
    // them still writes `pipelineStage` onto the message index IT captured, so
    // the tenth turn's "searching memory" also lit up the bubble of the first.
    teardown();
    let contentToArchive = finalContent || '';
    let archiveReport = '';

    if (userText && contentToArchive && !errorMsg) {
      const creationRequest = detectCreateDocRequest(userText);
      if (creationRequest.matches) {
        // Detect and close any unclosed code blocks so they don't break markdown rendering
        const lines = contentToArchive.split('\n');
        let openBlock = false;
        for (const line of lines) {
          if (line.trimStart().startsWith('```')) {
            openBlock = !openBlock;
          }
        }
        if (openBlock) {
          contentToArchive += '\n```\n';
        }
        // [THINK] The archived DOCUMENT gets the answer only. The bubble keeps the
        // full text — ReplyBody folds the scratchpad away there and the reasoning
        // stays one click from the reader — but a document is a file the user will
        // reopen, share, and (once it lands in a watched folder) have indexed. The
        // model's deliberation has no business in any of those.
        archiveReport = await runArchiver(userText, splitThinking(contentToArchive).answer, t);
      }
    }

    setMessages(prev => prev.map((m, i) => {
      if (i !== streamIdx) return m;
      // If real chunks already arrived, never mark as error
      if (errorMsg && chunksReceived === 0) {
        return { ...m, content: `⚠ ${errorMsg}`, streaming: false, error: true, pipelineStage: undefined };
      }
      const updatedContent = archiveReport ? (contentToArchive + archiveReport) : (contentToArchive || m.content);
      return { ...m, content: updatedContent, streaming: false, pipelineStage: undefined };
    }));
    setIsStreaming(false);
    // Auto-focus input after response completes
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  // Safety timeout — 300s initial, reset to 60s after each token
  let safetyTimer = setTimeout(() => {
    if (cleanupRef.current) {
      unsub();
      finish(t('chat.errorLocalTimeout'), chunksReceived > 0 ? accumulatedContent : undefined);
    }
  }, 300_000);

  const resetTimer = () => {
    clearTimeout(safetyTimer);
    safetyTimer = setTimeout(() => {
      if (cleanupRef.current) {
        unsub();
        finish(t('chat.errorTokenStall'), chunksReceived > 0 ? accumulatedContent : undefined);
      }
    }, 60_000); // 60s without a new token = real stall
  };

  // Subscribe to streaming chunks
  const onChunk = (chunk: { text: string; done: boolean; cut?: 'length' | 'safety' | 'other'; finishReason?: string }): void => {
    if (chunk.done) {
      clearTimeout(safetyTimer);
      // G21: a cut is written on the message BEFORE finish() flips `streaming`
      // off, so the notice and the final text land in the same paint. The words
      // that arrived are kept whole — a cut answer is still an answer, it just
      // says it is not the end.
      if (chunk.cut) {
        const cut = { kind: chunk.cut, reason: chunk.finishReason ?? chunk.cut };
        setMessages(prev => prev.map((m, i) => (i === streamIdx ? { ...m, cut } : m)));
      }
      finish(undefined, accumulatedContent);
      unsub();
      return;
    }
    if (chunk.text) {
      chunksReceived++;
      resetTimer(); // reset on every received token
      accumulatedContent += chunk.text;
      setMessages(prev => prev.map((m, i) =>
        i === streamIdx ? { ...m, content: m.content + chunk.text, pipelineStage: undefined } : m
      ));
    }
  };
  const unsub = window.mnemo.model.onChunk(onChunk);

  // Subscribe to pipeline stage updates
  const unsubStage = window.mnemo.model.onStage((stage) => {
    setMessages(prev => prev.map((m, i) =>
      i === streamIdx
        ? { ...m, pipelineStage: stage.stage, ...(stage.freed?.length ? { gpuFreed: stage.freed } : {}) }
        : m
    ));
  });

  const ownCleanup = () => { unsub(); unsubStage(); };
  cleanupRef.current = ownCleanup;

  /**
   * The one ending. Drops both subscriptions and the safety timer, once.
   *
   * 🚨 It only clears `cleanupRef` when the slot is still OURS. The Stop
   * button and the unmount path clear it themselves, and the infer promise of
   * the turn they killed resolves afterwards — often after the human has
   * already sent the next one. Nulling it unconditionally (which is what the
   * old tail of `finish` did) would then drop the NEW turn's subscriptions
   * out of reach of Stop.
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
      prompt,
      ragQuery,
      systemPrompt,
      stream: true,
      // [DOC-207] Settings › Harness files this turn under the chat.
      receiptSurface: 'chat',
      temperature: 0.72,
      maxTokens: 16384, // long-form headroom (~12k words); was 8192, which cut very long replies
      topK: reqTopK,
      queryMode: reqQueryMode,
      vaultId,
      vaultIds,
      orgSpaces,
      disableRAG,
      disableImageRecall,
      // [MANUAL] The shell language IS the manual to read: the answer is
      // written in it, and a page naming buttons in another language would
      // send the reader looking for controls their app does not show. A
      // locale with no pages makes the channel silent on main's side.
      // [DOC-207] Settings › Harness may leave it out: always, asked, never.
      ...(() => { const manualLocale = chatManualLocale(ragQuery ?? '', lang); return manualLocale ? { manualLocale } : {}; })(),
      rerank: reqRerank,
      ragSelect,
      images,
      // The local route keeps what its image reader saw per conversation, so
      // « and the second image? » two turns later still has the reading.
      conversationId,
      allowProtectedCloud,
      conversationLockVaults,
      ...(verify ? { verify: true } : {}),
    }) as InferResult | undefined;

    clearTimeout(safetyTimer);

    // model.infer returns { success: false, error } on IPC error
    // BUT if chunks have already been received (race condition spawn timeout vs chunks),
    // do NOT mark as error — content is already validated by streaming
    if (result && result.success === false) {
      unsub();
      if (chunksReceived === 0) {
        // Classified provider errors → localized, actionable message
        const friendly = refusalText(result, t);
        markRefusal(k, req, result);
        finish(friendly ?? localizeModelError(result.error ?? 'Unknown model error', t));
      } else {
        // Chunks already arrived — finish cleanly without error
        finish(undefined, accumulatedContent);
      }
      return;
    }

    showGrounding(k, result, streamIdx);

    verifyTurn(k, result, streamIdx, verify, conversationId);

    // If no streaming (onChunk never called), use the returned text
    if (result?.text && result.success && chunksReceived === 0) {
      setIsStreaming(false);
      // The ref is released by `teardown()` inside finish() — and only while
      // the slot is still ours. Clearing it here, unconditionally, is what
      // put a NEWER turn's subscriptions out of Stop's reach.
      unsub();
      finish(undefined, result.text);
    }
    // otherwise → done:true will arrive via onChunk

  } catch (err) {
    clearTimeout(safetyTimer);
    const msg = localizeModelError(err instanceof Error ? err.message : String(err), t);
    unsub();
    finish(chunksReceived > 0 ? undefined : msg, chunksReceived > 0 ? accumulatedContent : undefined);
  }
}

/**
 * Provides startInfer/stop actions bound to the widget's message state.
 *
 * @param options - Wiring to the widget's state setters and refs
 * @returns The startInfer and stop callbacks
 */
/** The reply's fields that become lines or panels under the answer. */
const ANSWER_EXTRAS = [
  'ragSources', 'imageResults', 'withheldVaults', 'provisionalVaults', 'inactiveVaults',
  'imagesOutOfScope', 'imagesWaking', 'memoryTrimmed', 'orgNotRead', 'orgTrimmed',
] as const;

/** True when the reply carries anything to attach under the answer. */
function carriesAnswerExtras(result: Partial<Record<(typeof ANSWER_EXTRAS)[number], unknown>>): boolean {
  return ANSWER_EXTRAS.some(k => Boolean(result[k]));
}

export function useInferenceRunner(options: InferenceRunnerOptions) {
  const { setMessages, setIsStreaming, cleanupRef, inputRef, onGrounding, currentConversationId, widgetId } = options;
  const { t, lang } = useI18n();

  // [VAULT-GOV] Turns refused for carrying protected memory, kept verbatim so the
  // user can replay THIS turn after consenting. A ref rather than message state:
  // conversations are persisted, and a stored request would put the prompt (and the
  // attachments) into the saved history a second time.
  const blockedRef = useRef<Map<number, InferRequest>>(new Map());

  const startInfer = useCallback((req: InferRequest): Promise<void> => startTurn({
    setMessages, setIsStreaming, cleanupRef, inputRef, onGrounding, currentConversationId, widgetId, t, lang, blockedRef,
  }, req),
  // Setters and refs are stable; deps mirror the original widget.
  // `lang` is a dependency, not incidental: switching the shell language
  // mid-session must change which manual is read on the very next turn, and a
  // stale capture would keep reading the previous one with nothing on screen
  // to say so.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [t, lang, onGrounding, currentConversationId, widgetId]);

  // Stop current streaming
  const stop = useCallback(() => {
    // The SAME call the unmount path uses, so the two can never answer
    // differently about what "the stream is gone" means. It is guarded on the
    // subscription, which is what keeps a global `model.abort()` from reaching
    // into another Chat window's turn when this one has nothing running.
    abortActiveStream(cleanupRef);
    setIsStreaming(false);
    setMessages(prev => prev.map(m => m.streaming ? { ...m, streaming: false, pipelineStage: undefined } : m));
    requestAnimationFrame(() => inputRef.current?.focus());
    // Setters and refs are stable; deps mirror the original widget.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Replays a turn that was refused for carrying protected memory, with the user's
   * consent attached.
   *
   * Consent is per call and lives nowhere else: it is passed on this one request and
   * never written to config, so the next question asks again. That is the point —
   * "send this answer" is not "open the route".
   *
   * @param streamIdx - Index of the refused message
   * @returns true when a replay was started
   */
  const retryWithProtectedConsent = useCallback(async (streamIdx: number): Promise<boolean> => {
    const original = blockedRef.current.get(streamIdx);
    if (!original) return false;
    blockedRef.current.delete(streamIdx);
    // Clear the refusal before replaying, so the bubble does not show the old error
    // next to the new answer.
    setMessages(prev => prev.map((m, i) =>
      i === streamIdx
        ? { ...m, content: '', error: false, protectedBlock: undefined, creditBlock: undefined, streaming: true }
        : m
    ));
    setIsStreaming(true);
    await startInfer({ ...original, allowProtectedCloud: true });
    return true;
  }, [startInfer, setMessages, setIsStreaming]);

  return { startInfer, stop, retryWithProtectedConsent };
}
