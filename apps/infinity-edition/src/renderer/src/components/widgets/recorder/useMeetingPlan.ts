// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMeetingPlan — « Tâches et rendez-vous »: one model call over a recorded
 * conversation, one draft, and the dialogs decide the rest (doc 153 §5).
 *
 * Same shape as the chat's useTaskPlan: RAG OFF (the plan is about THIS
 * conversation; memories pulled in by similarity would add things nobody
 * decided), a bounded call, and a draft held until the human has looked.
 *
 * @module widgets/recorder/useMeetingPlan
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';
import { buildMeetingPlanPrompt, isTranscriptCut, parseMeetingPlan, transcriptForMeetingPlan, type MeetingPlanDraft, type OwnerMarks } from './meetingPlan';

/** Rule 9: a plan over a long meeting is still one short answer. */
const PLAN_TIMEOUT_MS = 120_000;

export type MeetingPlanError = 'EMPTY_TRANSCRIPT' | 'MODEL_FAILED' | 'UNREADABLE' | 'TIMEOUT';

/** What the panel reads of the after-meeting call: running, the draft, a named error. */
export interface UseMeetingPlan {
  planning: boolean;
  /** The last run read only the END of the conversation (said on screen). */
  cut: boolean;
  draft: MeetingPlanDraft | null;
  error: MeetingPlanError | null;
  errorDetail: string | null;
  /**
   * The last call was refused for want of Mnemosyne credit (read off the
   * route's raw `errorCode`): the panel shows the credit packs. Null otherwise.
   */
  creditRefused: CreditRefusal | null;
  run(args: {
    modelText: string; uiLanguage: string; heldAt: number; meetingTitle?: string;
    /** How the owner's lines are labelled, so a promise can be given a direction (doc 154 lot 2). */
    owner?: OwnerMarks;
    /** Every speaker label of the transcript: never accepted as a person's name. */
    trackLabels?: readonly string[];
  }): Promise<MeetingPlanDraft | null>;
  /** Show a draft kept from an earlier call again: no model call (doc 112 §17.3). */
  restore(draft: MeetingPlanDraft, cut: boolean): void;
  clear(): void;
}

/** One model call over a recorded conversation; the draft is held until the dialogs are done with it. */
export function useMeetingPlan(): UseMeetingPlan {
  const [planning, setPlanning] = useState(false);
  const [cut, setCut] = useState(false);
  const [draft, setDraft] = useState<MeetingPlanDraft | null>(null);
  const [error, setError] = useState<MeetingPlanError | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [creditRefused, setCreditRefused] = useState<CreditRefusal | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const clear = useCallback(() => {
    setDraft(null);
    setError(null);
    setErrorDetail(null);
    setCreditRefused(null);
  }, []);

  const restore = useCallback<UseMeetingPlan['restore']>((kept, wasCut) => {
    clear();
    setCut(wasCut);
    // A new object: the panel opens its first dialog on a CHANGE of draft.
    setDraft({ ...kept });
  }, [clear]);

  /** Resolves to the parsed draft on success, null on every failure (each one named in `error`). */
  const run = useCallback<UseMeetingPlan['run']>(async ({ modelText, uiLanguage, heldAt, meetingTitle, owner, trackLabels }) => {
    if (planning) return null;
    clear();
    const transcript = transcriptForMeetingPlan(modelText);
    const wasCut = isTranscriptCut(modelText);
    setCut(wasCut);
    if (!transcript.trim()) {
      setError('EMPTY_TRANSCRIPT');
      return null;
    }
    setPlanning(true);
    const { systemPrompt, prompt } = buildMeetingPlanPrompt({ transcript, uiLanguage, heldAt, meetingTitle, cut: wasCut, ...(owner ? { owner } : {}) });
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const result = await Promise.race([
        window.mnemo.model.infer({
          prompt, systemPrompt, stream: false, disableRAG: true, temperature: 0.2, maxTokens: 4096,
        }) as Promise<{ success?: boolean; text?: string; error?: string; errorCode?: string } | undefined>,
        new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), PLAN_TIMEOUT_MS); }),
      ]);
      // 🚨 An answer that lands after the panel went away is still RETURNED
      // (doc 112 §17.3): it was paid for, and the caller keeps it for the next
      // press. Only the state of a component that is gone is left alone.
      const live = alive.current;
      if (result === 'timeout') {
        // Stop the turn in main so the next one is not queued behind it.
        void window.mnemo.model.abort().catch((err: unknown) => console.warn('[MEETING-PLAN] abort failed:', err));
        if (live) setError('TIMEOUT');
        return null;
      }
      if (!result || result.success === false || typeof result.text !== 'string') {
        if (live) {
          setError('MODEL_FAILED');
          setErrorDetail(result?.error ?? null);
          setCreditRefused(creditRefusalOf(result?.errorCode));
        }
        return null;
      }
      const parsed = parseMeetingPlan(result.text, trackLabels ?? []);
      if (!parsed) {
        if (live) setError('UNREADABLE');
        return null;
      }
      if (live) setDraft(parsed);
      return parsed;
    } catch (err) {
      console.error('[MEETING-PLAN] model call failed:', err);
      if (!alive.current) return null;
      setError('MODEL_FAILED');
      setErrorDetail(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      if (timer) clearTimeout(timer);
      if (alive.current) setPlanning(false);
    }
  }, [planning, clear]);

  return { planning, cut, draft, error, errorDetail, creditRefused, run, restore, clear };
}
