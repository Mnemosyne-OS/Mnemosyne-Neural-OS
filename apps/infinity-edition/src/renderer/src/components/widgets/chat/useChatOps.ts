// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatOps — "she should DO it, not describe it": one model call, one draft.
 *
 * Same shape as `useTaskPlan` next to it, and for the same reason: the model
 * reads the request against the live state and answers a plan, the human reads
 * the plan in a dialog, and only the button writes. The difference is what the
 * plan may contain — changes to what already exists, not only new tasks.
 *
 * RAG is OFF. The subject is the person's own two files, which are in the
 * prompt in full; memories pulled in by similarity would add changes nobody
 * asked for, which is the one thing the instruction forbids.
 *
 * 🚨 A timeout here does NOT call `model.abort()`, and its sibling does. The
 * difference is when they run: the task plan is a button press with nothing
 * else in flight, this runs right after a turn, and aborting would kill the
 * answer the person is reading. A plan nobody is waiting for is cheaper than
 * a reply cut off mid-sentence.
 *
 * @module widgets/chat/useChatOps
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { buildOpsState, type OpsStateStores } from './chatOpsState';
import { buildOpsPrompt, parseOpsPlan, type OpsPlanDraft } from './chatOpsPlan';
import { opsLog } from './chatOpsLog';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';

/** Safety net over the model call (project rule 9). A draft is short, but a
 *  local model on a cold load is not fast. */
const OPS_TIMEOUT_MS = 90_000;

export type ChatOpsError = 'NO_STATE' | 'MODEL_FAILED' | 'UNREADABLE' | 'TIMEOUT';

export interface UseChatOps {
  planning: boolean;
  draft: OpsPlanDraft | null;
  /** What the request was, so the dialog can show what it is answering. */
  request: string | null;
  error: ChatOpsError | null;
  errorDetail: string | null;
  /**
   * Set beside MODEL_FAILED when buying Mnemosyne credit is what fixes it,
   * read from the raw `errorCode`: the chat draws the packs under the line.
   */
  creditRefusal: CreditRefusal | null;
  run(request: string, stores: OpsStateStores, t: (key: string) => string, uiLanguage: string): Promise<void>;
  clear(): void;
}

/**
 * The cable: a request noticed during a turn, held until that turn's answer is
 * finished, then handed over once.
 *
 * It is a hook of its own for one reason, and it is the 2026-08-31 lesson from
 * the To-do canvas: every piece of a feature can be right while the WIRING
 * between them is what fails, and inline in an 880-line widget that wiring is
 * exercised by nobody.
 *
 * 🚨 The draft must not run BESIDE the answer. `model.infer` shares one lock
 * with the streaming turn, so a second call in flight either queues behind it
 * or fights it for the worker.
 */
export function useOpsRequest(
  isStreaming: boolean,
  onReady: (request: string) => void,
): (request: string) => void {
  const pending = useRef<string | null>(null);
  // 🪤 The bump is what makes a request asked while nothing is streaming fire
  // at all: without it the effect's inputs never change, and the request sits
  // in the ref until something unrelated re-renders the widget.
  const [bump, setBump] = useState(0);
  const ask = useCallback((request: string) => {
    pending.current = request;
    setBump(n => n + 1);
  }, []);
  useEffect(() => {
    if (isStreaming) return;
    const request = pending.current;
    if (!request) return;
    // Cleared BEFORE the call: this effect re-runs on every render of the
    // widget, and a request still in the ref would be asked for twice.
    pending.current = null;
    onReady(request);
  }, [isStreaming, bump, onReady]);
  // The FUNCTION, not an object around it: `send` depends on this, and a fresh
  // object every render would rebuild the whole turn-builder for nothing (the
  // trap its own dependency list already carries a note about).
  return ask;
}

export function useChatOps(): UseChatOps {
  const [planning, setPlanning] = useState(false);
  const [draft, setDraft] = useState<OpsPlanDraft | null>(null);
  const [request, setRequest] = useState<string | null>(null);
  const [error, setError] = useState<ChatOpsError | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [creditRefusal, setCreditRefusal] = useState<CreditRefusal | null>(null);
  const planningRef = useRef(false);
  const alive = useRef(true);
  // 🪤 Re-ARMED on mount, not only cleared on unmount: React runs an effect's
  // cleanup whenever it hides and reveals a subtree, and a ref left `false`
  // makes every later answer vanish without a word (doc 119 §14).
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const clear = useCallback(() => {
    setDraft(null);
    setRequest(null);
    setError(null);
    setErrorDetail(null);
    setCreditRefusal(null);
  }, []);

  const run = useCallback(async (
    text: string,
    stores: OpsStateStores,
    t: (key: string) => string,
    uiLanguage: string,
  ) => {
    // The ref, not the state: two turns can ask within the same render.
    if (planningRef.current) return;
    const req = (text ?? '').trim();
    if (!req) return;
    clear();
    const state = buildOpsState(stores, t);
    if (!state.readable) {
      // 🎭 Neither file has been read. Proposing against an empty backlog would
      // invent "you have nothing", which is not what an unread file says.
      opsLog('neither the To-do nor the Agenda had been read — nothing proposed');
      setError('NO_STATE');
      return;
    }
    planningRef.current = true;
    setPlanning(true);
    setRequest(req);
    opsLog(`drafting for "${req}" against ${state.tasks.size} open task(s) and ${state.events.size} appointment(s)`);
    const { systemPrompt, prompt } = buildOpsPrompt(state.block, req, uiLanguage);
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const result = await Promise.race([
        window.mnemo.model.infer({
          prompt, systemPrompt, stream: false, disableRAG: true,
          temperature: 0.1, maxTokens: 2048,
        }) as Promise<{ success?: boolean; text?: string; error?: string; errorCode?: string } | undefined>,
        new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), OPS_TIMEOUT_MS); }),
      ]);
      if (!alive.current) return;
      if (result === 'timeout') {
        opsLog('the model did not answer in time — nothing proposed, the reply in flight was left alone');
        setError('TIMEOUT');
        return;
      }
      if (!result || result.success === false || typeof result.text !== 'string') {
        opsLog(`the model refused or failed: ${result?.error ?? 'no reason given'}`);
        // Set with the error, in the same render: the chat's effect fires on
        // `error`, writes the line and calls clear() at once.
        setCreditRefusal(creditRefusalOf(result?.errorCode));
        setError('MODEL_FAILED');
        setErrorDetail(result?.error ?? null);
        return;
      }
      const parsed = parseOpsPlan(result.text, state);
      if (!parsed) {
        opsLog('the answer carried no plan at all — nothing proposed');
        setError('UNREADABLE');
        return;
      }
      opsLog(`${parsed.changes.length} change(s) proposed`
        + (parsed.dropped > 0 ? `, ${parsed.dropped} dropped before the dialog` : ''));
      setDraft(parsed);
    } catch (err) {
      opsLog(`the model call threw: ${err instanceof Error ? err.message : String(err)}`);
      if (!alive.current) return;
      setError('MODEL_FAILED');
      setErrorDetail(err instanceof Error ? err.message : String(err));
    } finally {
      if (timer) clearTimeout(timer);
      planningRef.current = false;
      if (alive.current) setPlanning(false);
    }
  }, [clear]);

  return { planning, draft, request, error, errorDetail, creditRefusal, run, clear };
}
