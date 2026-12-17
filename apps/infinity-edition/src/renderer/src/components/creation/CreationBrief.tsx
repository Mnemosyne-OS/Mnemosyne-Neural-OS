// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreationBrief — the chat that makes a creation request precise, inside the
 * Création screen's own prompt (doc 283): one question at a time, its likely
 * answers as buttons and a field of its own, then the final text the person
 * reads, edits and validates. Nothing reaches the engine before that click.
 *
 * The questions come from the person's cloud model (`creation:brief`), each
 * answer's cost shown. When the cloud cannot answer, the code asks its own
 * five questions, without a model (Tony, 01/12), and assembles the text.
 * « Créer tel quel » skips the chat at every step.
 *
 * @module components/creation/CreationBrief
 */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { BriefReply, BriefTurn } from '../../../../shared/types/creation/creationBrief';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import {
  FALLBACK_CHOICES, FALLBACK_QUESTIONS, NONE_CHOICE, assembleFallback, briefCost, usdText, type FallbackAnswer, type FallbackQuestion,
} from './creationBriefModel';

/** Two cloud calls of 60 s at most (main's deadline), and the way back. */
const BRIEF_IPC_MS = 130_000;
/** The engine's limit on a request (creationService.REQUEST_MAX_CHARS). */
const TEXT_MAX = 2_000;

export interface CreationBriefProps {
  kind: 'new' | 'change';
  /** The creation a change starts from. */
  id?: string;
  /** What the person wrote in the prompt. */
  wish: string;
  /** The validated text; resolves once the creation started (or said why not). */
  onValidate(text: string): void | Promise<void>;
  onCancel(): void;
  /** A creation is being started: the buttons wait. */
  busy: boolean;
}

type Step =
  | { kind: 'asking' }
  | { kind: 'question'; question: string; choices: string[] }
  | { kind: 'fallback'; index: number }
  /** A change the cloud did not answer: the creation's own model is offered, saying it loads (doc 283 §10). */
  | { kind: 'offer'; error: string }
  | { kind: 'final' };

type BriefAnswer = { success: boolean; error?: string; data?: { reply?: BriefReply; costUsd: number | null; route?: 'cloud' | 'local' } };

export default function CreationBrief({ kind, id, wish, onValidate, onCancel, busy }: CreationBriefProps) {
  const { t, lang } = useI18n();
  const [turns, setTurns] = useState<BriefTurn[]>([]);
  const [step, setStep] = useState<Step>({ kind: 'asking' });
  const [costs, setCosts] = useState<(number | null)[]>([]);
  const [cloudError, setCloudError] = useState<string | null>(null);
  /** A change the app refuses before any question (a memory deck, a creation gone). */
  const [refusal, setRefusal] = useState<string | null>(null);
  const [fallback, setFallback] = useState<FallbackAnswer[]>([]);
  const [own, setOwn] = useState('');
  const [final, setFinal] = useState('');
  /** Where the turns go: the cloud, or (a change, after the person chose it) the creation's own model. */
  const [route, setRoute] = useState<'cloud' | 'local'>('cloud');
  /**
   * The call of the current turn, kept by its key: under StrictMode the effect runs twice,
   * and the second run follows the first call instead of paying for another.
   */
  const pending = useRef<{ key: string; call: Promise<BriefAnswer> } | null>(null);

  useEffect(() => {
    if (step.kind !== 'asking') return;
    let alive = true;
    const key = `${kind}|${id ?? ''}|${route}|${wish}|${turns.length}`;
    if (pending.current?.key !== key) {
      pending.current = { key, call: withIpcTimeout(window.mnemo.creation.brief({ kind, ...(id ? { id } : {}), ...(route === 'local' ? { route } : {}), wish, turns, lang }), 'creation.brief', BRIEF_IPC_MS) };
    }
    const toCode = (error: string) => {
      // The app itself cannot change: no question helps, the refusal is said.
      if (error.startsWith('CREATION_WRITTEN_BY_CODE') || error.startsWith('CREATION_UNKNOWN')) {
        setRefusal(error);
        return;
      }
      // A change whose cloud did not answer: the person may let the app's own model read the code.
      if (kind === 'change' && route === 'cloud') {
        console.warn('[CREATION] the brief chat offers the local adviser:', error);
        setCloudError(error);
        setStep({ kind: 'offer', error });
        return;
      }
      console.warn('[CREATION] the brief chat falls back to the code questions:', error);
      setCloudError(error);
      setStep({ kind: 'fallback', index: 0 });
    };
    pending.current.call
      .then((res) => {
        if (!alive) return;
        readAnswer(res, toCode, { setCosts, setFinal, setStep });
      })
      .catch((err: unknown) => { if (alive) toCode(err instanceof Error ? err.message : String(err)); });
    return () => { alive = false; };
  }, [step.kind, kind, id, route, wish, turns, lang]);

  const answer = (text: string) => {
    const a = text.trim();
    if (!a) return;
    setOwn('');
    if (step.kind === 'question') {
      setTurns((ts) => [...ts, { role: 'assistant', text: step.question }, { role: 'person', text: a }]);
      setStep({ kind: 'asking' });
    } else if (step.kind === 'fallback') {
      const q = FALLBACK_QUESTIONS[step.index];
      if (!q) return;
      next([...fallback, { q, answer: a }], step.index);
    }
  };

  /** The next code question, or the assembled text after the last. */
  const next = (answers: FallbackAnswer[], index: number) => {
    setFallback(answers);
    if (index + 1 < FALLBACK_QUESTIONS.length) { setStep({ kind: 'fallback', index: index + 1 }); return; }
    setFinal(assembleFallback(wish, answers, (q, a) => t('creation.brief.fb.line', { label: t(`creation.brief.fb.${q}.label`), answer: a })));
    setStep({ kind: 'final' });
  };

  const onOwnKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); answer(own); }
  };

  const { costText, fq, question, choices } = derive(t, lang, costs, step);
  // A text set by code (the model's, the assembled one) is not bound by the field's maxLength.
  const tooLong = final.length > TEXT_MAX;
  const validateLabel = t(kind === 'change' ? 'creation.brief.validateChange' : 'creation.brief.validateNew');

  const view: BriefView = {
    t, wish, route, cloudError, costText, turns, step, refusal, busy, setRoute, setStep, question, choices, fq, fallback, next, answer,
    own, setOwn, onOwnKey, final, setFinal, tooLong, kind, onCancel, onValidate, validateLabel,
  };

  return (
    <section className="cs-brief" aria-label={t('creation.brief.title')} data-testid="creation-brief">
      {briefHead(view)}

      {turns.length > 0 && (
        <ol className="cs-brief-log">
          {turns.map((turn, i) => (
            <li key={i} className={turn.role === 'assistant' ? 'is-q' : 'is-a'}>{turn.text}</li>
          ))}
        </ol>
      )}

      {cloudError && step.kind === 'fallback' && step.index === 0 && (
        <p className="cs-small cs-muted" role="status">{t('creation.brief.cloudFailed', { error: cloudError })}</p>
      )}

      {refusal && (
        <p className="cs-error" role="alert">
          {refusal.startsWith('CREATION_WRITTEN_BY_CODE') ? t('creation.brief.writtenByCode') : t('creation.error.other', { error: refusal })}
        </p>
      )}

      {step.kind === 'asking' && !refusal && (
        <p className="cs-muted cs-brief-wait" role="status">{t(route === 'local' ? 'creation.brief.thinkingLocal' : 'creation.brief.thinking')}</p>
      )}

      {step.kind === 'offer' && offerBlock(view, step.error)}

      {question !== null && questionBlock(view, question)}

      {step.kind === 'final' && finalBlock(view)}

      {footer(view)}
    </section>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** The setters one answer of the brief writes. */
interface AnswerSetters {
  setCosts: (f: (c: (number | null)[]) => (number | null)[]) => void;
  setFinal: (v: string) => void;
  setStep: (v: Step) => void;
}

/** Everything the blocks read. */
interface BriefView {
  t: Translate;
  wish: string;
  route: 'cloud' | 'local';
  cloudError: string | null;
  costText: string | null;
  turns: BriefTurn[];
  step: Step;
  refusal: string | null;
  busy: boolean;
  setRoute: (v: 'cloud' | 'local') => void;
  setStep: (v: Step) => void;
  question: string | null;
  choices: string[];
  fq: FallbackQuestion | null;
  fallback: FallbackAnswer[];
  next: (answers: FallbackAnswer[], index: number) => void;
  answer: (text: string) => void;
  own: string;
  setOwn: (v: string) => void;
  onOwnKey: (e: ReactKeyboardEvent<HTMLInputElement>) => void;
  final: string;
  setFinal: (v: string) => void;
  tooLong: boolean;
  kind: 'new' | 'change';
  onCancel: () => void;
  onValidate: (text: string) => void | Promise<void>;
  validateLabel: string;
}

/** One answer of the brief: its cost counted, then a question, the final text, or the code's way. */
function readAnswer(res: BriefAnswer, toCode: (error: string) => void, s: AnswerSetters): void {
  const { setCosts, setFinal, setStep } = s;
  // A turn that reached the cloud costs something, answered or not; a local one is free.
  const data = res.data;
  if (data && 'costUsd' in data && data.route !== 'local') {
    const usd = data.costUsd;
    setCosts((c) => [...c, usd]);
  }
  const reply = res.data?.reply;
  if (!res.success || !reply) { toCode(res.error ?? 'unknown'); return; }
  if (reply.type === 'final') {
    setFinal(reply.text);
    setStep({ kind: 'final' });
  } else {
    setStep({ kind: 'question', question: reply.question, choices: reply.choices });
  }
}

/** The cost line, and the question and choices of the cloud or of the code. */
function derive(t: Translate, lang: string, costs: (number | null)[], step: Step) {
  const cost = briefCost(costs);
  const costText = cost === null ? null
    : cost.unknown ? t('creation.brief.costUnknown')
    : t('creation.brief.cost', { usd: usdText(cost.usd, lang) });
  const fq: FallbackQuestion | null = step.kind === 'fallback' ? (FALLBACK_QUESTIONS[step.index] ?? null) : null;
  const question = step.kind === 'question' ? step.question : fq ? t(`creation.brief.fb.${fq}.q`) : null;
  const choices = step.kind === 'question' ? step.choices
    : fq ? Array.from({ length: FALLBACK_CHOICES }, (_, i) => t(`creation.brief.fb.${fq}.c${i + 1}`)) : [];
  return { costText, fq, question, choices };
}

/** The wish, where the turns go, the cost. */
function briefHead(view: BriefView): JSX.Element {
  const { t, wish, route, cloudError, costText } = view;
  return (
    <header className="cs-brief-head">
      <span className="cs-brief-wish">{t('creation.quoted', { text: wish })}</span>
      <span className="cs-top-gap" />
      <span className="cs-muted cs-small">{route === 'local' ? t('creation.brief.localNote') : cloudError ? t('creation.brief.codeNote') : t('creation.brief.cloudNote')}</span>
      {costText && <span className="cs-chip cs-mono" data-testid="creation-brief-cost">{costText}</span>}
      {route === 'local' && <span className="cs-chip" data-testid="creation-brief-local">{t('creation.brief.local')}</span>}
    </header>
  );
}

/** A change the cloud did not answer: the creation's own model, or the code questions. */
function offerBlock(view: BriefView, error: string): JSX.Element {
  const { t, busy, setRoute, setStep } = view;
  return (
    <div className="cs-brief-q">
      <p className="cs-small cs-muted" role="status">{t('creation.brief.localOffer', { error })}</p>
      <div className="cs-brief-choices">
        <button type="button" className="cs-btn is-primary" disabled={busy} onClick={() => { setRoute('local'); setStep({ kind: 'asking' }); }}>{t('creation.brief.localUse')}</button>
        <button type="button" className="cs-btn" disabled={busy} onClick={() => setStep({ kind: 'fallback', index: 0 })}>{t('creation.brief.codeQuestions')}</button>
      </div>
    </div>
  );
}

/** A question: its likely answers, a skip for the code's, and a field of its own. */
function questionBlock(view: BriefView, question: string): JSX.Element {
  const { t, step, busy, choices, fq, fallback, next, answer, own, setOwn, onOwnKey } = view;
  return (
    <div className="cs-brief-q">
      <p className="cs-brief-question">{question}</p>
      <div className="cs-brief-choices">
        {choices.map((c, i) => (
          <button
            key={c} type="button" className="cs-btn cs-brief-choice" disabled={busy}
            onClick={() => (step.kind === 'fallback' && fq && NONE_CHOICE[fq] === i + 1 ? next(fallback, step.index) : answer(c))}
          >
            {c}
          </button>
        ))}
        {fq && step.kind === 'fallback' && (
          <button type="button" className="cs-btn cs-brief-choice" disabled={busy} onClick={() => next(fallback, step.index)}>{t('creation.brief.skip')}</button>
        )}
      </div>
      <div className="cs-brief-own">
        <input
          className="cs-brief-input" value={own} onChange={(e) => setOwn(e.target.value)} onKeyDown={onOwnKey}
          placeholder={t('creation.brief.ownAnswer')} aria-label={t('creation.brief.ownAnswer')} maxLength={TEXT_MAX} autoFocus
        />
        <button type="button" className="cs-btn" disabled={!own.trim() || busy} onClick={() => answer(own)}>{t('creation.brief.send')}</button>
      </div>
    </div>
  );
}

/** The final text the person reads, edits and validates. */
function finalBlock(view: BriefView): JSX.Element {
  const { t, final, setFinal, tooLong, kind } = view;
  return (
    <div className="cs-brief-final">
      <h3 className="cs-block-head">{t(kind === 'change' ? 'creation.brief.finalChange' : 'creation.brief.finalNew')}</h3>
      <textarea
        className="cs-prompt" value={final} onChange={(e) => setFinal(e.target.value)} rows={6} maxLength={TEXT_MAX}
        aria-label={t(kind === 'change' ? 'creation.brief.finalChange' : 'creation.brief.finalNew')} autoFocus
      />
      {tooLong && <p className="cs-error" role="alert">{t('creation.brief.tooLong', { n: final.length, max: TEXT_MAX })}</p>}
    </div>
  );
}

/** Cancel, then « as is » before the final text, or validate it. */
function footer(view: BriefView): JSX.Element {
  const { t, wish, step, refusal, busy, final, tooLong, onCancel, onValidate, validateLabel } = view;
  return (
    <div className="cs-composer-row">
      <button type="button" className="cs-btn" onClick={onCancel}>{t('creation.brief.cancel')}</button>
      <span className="cs-top-gap" />
      {step.kind !== 'final' && !refusal && (
        <button type="button" className="cs-btn" disabled={busy} onClick={() => { void onValidate(wish); }}>{t('creation.brief.asIs')}</button>
      )}
      {step.kind === 'final' && (
        <button type="button" className="cs-btn is-primary" disabled={busy || !final.trim() || tooLong} onClick={() => { void onValidate(final.trim()); }}>{validateLabel}</button>
      )}
    </div>
  );
}
