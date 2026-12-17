// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTaskPlan — "make tasks out of what we said": one model call, one draft,
 * and the dialog decides the rest.
 *
 * The model reads the conversation and answers a JSON plan (taskPlan.ts). The
 * draft is held here until the human has looked at it in TaskPlanDialog and
 * pressed Create — or closed it, in which case nothing happened anywhere. That
 * is the same shape as the fact extraction next to it: a write to something the
 * person owns is explicit and human-triggered, never a side effect of a phrase.
 *
 * The call goes through `model:infer` with RAG OFF: the plan is about THIS
 * conversation, and memories pulled in by similarity would add tasks nobody
 * discussed — the exact thing the prompt forbids the model to do.
 *
 * @module widgets/chat/useTaskPlan
 */
import { useCallback, useState } from 'react';
import type { Message } from './chatTypes';
import { buildTaskPlanPrompt, parseTaskPlan, transcriptForPlan, type TaskPlanDraft } from './taskPlan';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';

/** Safety net over the model call (project rule 9): a plan is short. */
const PLAN_TIMEOUT_MS = 90_000;

export type TaskPlanError = 'EMPTY_CONVERSATION' | 'MODEL_FAILED' | 'UNREADABLE' | 'TIMEOUT';

export interface UseTaskPlan {
  planning: boolean;
  draft: TaskPlanDraft | null;
  error: TaskPlanError | null;
  /** The raw model error, when there is one, so the dialog can show it. */
  errorDetail: string | null;
  /**
   * Set beside MODEL_FAILED when buying Mnemosyne credit is what fixes it,
   * read from the raw `errorCode`: the chat draws the packs under the line.
   */
  creditRefusal: CreditRefusal | null;
  run(messages: readonly Message[], uiLanguage: string): Promise<void>;
  clear(): void;
}

export function useTaskPlan(): UseTaskPlan {
  const [planning, setPlanning] = useState(false);
  const [draft, setDraft] = useState<TaskPlanDraft | null>(null);
  const [error, setError] = useState<TaskPlanError | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [creditRefusal, setCreditRefusal] = useState<CreditRefusal | null>(null);

  const clear = useCallback(() => {
    setDraft(null);
    setError(null);
    setErrorDetail(null);
    setCreditRefusal(null);
  }, []);

  const run = useCallback(async (messages: readonly Message[], uiLanguage: string) => {
    if (planning) return;
    clear();
    const transcript = transcriptForPlan(messages);
    if (!transcript.trim()) {
      setError('EMPTY_CONVERSATION');
      return;
    }
    setPlanning(true);
    const { systemPrompt, prompt } = buildTaskPlanPrompt(transcript, uiLanguage);
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const result = await Promise.race([
        window.mnemo.model.infer({
          prompt, systemPrompt, stream: false, disableRAG: true,
          temperature: 0.2, maxTokens: 4096,
        }) as Promise<{ success?: boolean; text?: string; error?: string; errorCode?: string } | undefined>,
        new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), PLAN_TIMEOUT_MS); }),
      ]);
      if (result === 'timeout') {
        // The turn may still be running in main; stop it so the next one is not
        // queued behind a plan nobody is waiting for.
        void window.mnemo.model.abort().catch(() => undefined);
        setError('TIMEOUT');
        return;
      }
      if (!result || result.success === false || typeof result.text !== 'string') {
        // Set with the error, in the same render: the chat's effect fires on
        // `error`, writes the line and calls clear() at once.
        setCreditRefusal(creditRefusalOf(result?.errorCode));
        setError('MODEL_FAILED');
        setErrorDetail(result?.error ?? null);
        return;
      }
      const parsed = parseTaskPlan(result.text);
      if (!parsed) {
        setError('UNREADABLE');
        return;
      }
      setDraft(parsed);
    } catch (err) {
      console.error('[TASK-PLAN] model call failed:', err);
      setError('MODEL_FAILED');
      setErrorDetail(err instanceof Error ? err.message : String(err));
    } finally {
      if (timer) clearTimeout(timer);
      setPlanning(false);
    }
  }, [planning, clear]);

  return { planning, draft, error, errorDetail, creditRefusal, run, clear };
}
