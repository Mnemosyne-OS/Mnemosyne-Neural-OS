// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ContentCard — what the video says, and what it is called in public
 * (doc 244 §16), in the Prepare step.
 *
 *  - The transcript of the last version: the agent's subtitles, a subtitle
 *    file beside the video, or Whisper on this machine on a click. A
 *    transcript read for an older render of the same file is said stale.
 *  - The public title (`postTitle` on the root): typed, or taken from a
 *    proposal. Publish sends it as the YouTube and TikTok title.
 *  - « Propose »: two model calls over the words (doc 244 §18), 3 titles and
 *    1 description, then 3 thumbnail ideas written for the title, kept by
 *    main. The ideas can be asked again alone. Nothing applies itself: a click
 *    puts a title, the description (asking first over a text already written)
 *    or an idea in the thumbnail generator, where nothing is paid before
 *    « Generate ».
 *
 * @module widgets/review/ContentCard
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  buildAssistPrompt, buildThumbPrompt, engineFields, houseThumbRulesFile, ideaOfSentence, parseAssistAnswer, parseThumbAnswer, withoutDashes,
  ASSIST_ENGINES, ASSIST_TIMEOUT_MS, type AssistEngine, type ThumbIdea,
} from './contentAssist';
import type { VideoMarks } from './filmActions';
import { platformName, type FilmVideo } from './reviewFilms';
import { langName, withDeadline, type FilmLang } from './reviewPanelModel';
import { creditRefusalOf } from '../../../lib/creditRefusal';
import { CreditPacksWhen } from '../wallet/CreditPacks';

type T = (key: string, params?: Record<string, string | number>) => string;
/** Why a model call gave no text: the line to show, and the route's raw `errorCode` when it gave one. */
type Refused = { why: string; code?: string };
/** What `review:transcript` answers (main's TranscriptAnswer, through the bridge). */
type Answer = NonNullable<Awaited<ReturnType<typeof window.mnemo.review.transcript>>['data']>;

/** How often a running transcription is asked where it stands. */
const POLL_MS = 1_500;
const TRANSCRIBE_ERRORS = new Set(['NO_MODEL', 'VOICE_ACTIVE', 'BUSY', 'NOT_A_FILE', 'EMPTY', 'FAILED', 'CANCELLED']);
const RULES_ERRORS = new Set(['BAD_TYPE', 'NOT_A_FILE', 'OUTSIDE_HOME', 'TOO_BIG', 'EMPTY', 'WRITE_FAILED']);

export interface ContentCardProps {
  video: FilmVideo;
  t: T;
  lang: string;
  onMarkVideo: (marks: VideoMarks) => Promise<boolean>;
  /** A thumbnail idea for the generator (doc 244 §9.2, §18): its picture to draw, its words, template and accent for after. */
  onThumbIdea: (idea: ThumbIdea) => void;
}

/** The Content card of the Prepare step: transcript, public title, writing rules, proposals (doc 244 §16). */
export function ContentCard({ video, t, lang, onMarkVideo, onThumbIdea }: ContentCardProps) {
  const head = video.head;
  const root = video.first;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * The error line written for a model call refused for want of Mnemosyne
   * credit. The packs show while THAT line is the one on screen: any other
   * error, or none, written into the shared slot hides them.
   */
  const [creditError, setCreditError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [engine, setEngine] = useState<AssistEngine>('auto');
  /** Which ask runs: both calls, or the thumbnail call alone (doc 244 §18). */
  const [asking, setAsking] = useState<false | 'all' | 'ideas'>(false);
  const [wasCut, setWasCut] = useState(false);
  const [confirmCaption, setConfirmCaption] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState(root.postTitle ?? '');
  /** The person's writing rules (doc 244 §16.8): null = none, undefined = still reading. */
  const [rules, setRules] = useState<{ name: string; text: string } | null | undefined>(undefined);
  const [rulesError, setRulesError] = useState<string | null>(null);
  /** The person's own rules of a thumbnail (doc 244 §18.9): null = the house rules, undefined = still reading. */
  const [thumbRules, setThumbRules] = useState<{ name: string; text: string } | null | undefined>(undefined);
  /** Their own error line: a thumbnail rules failure is never said as a writing rules one, nor cleared by it. */
  const [thumbRulesError, setThumbRulesError] = useState<string | null>(null);
  /** The file is longer than what is read (`cut`), or too big to be read at all (`tooBig`). */
  const [thumbRulesLimit, setThumbRulesLimit] = useState<'cut' | 'tooBig' | null>(null);
  /** A rules file sits on the disk at the last read, readable or too big: replacing or removing it loses text. */
  const thumbFileThere = useRef(false);
  /** An import or a removal that would lose the person's rules waits for their answer (doc 244 §18.9). */
  const [thumbRulesAsk, setThumbRulesAsk] = useState<{ kind: 'clear' } | { kind: 'import'; path: string } | null>(null);
  const alive = useRef(true);
  // Set again on every mount: StrictMode mounts twice, and a card left 'not alive' would drop every answer.
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setTitleDraft(root.postTitle ?? ''); }, [root.postTitle]);

  const ask = useCallback(async function askImpl(action: 'get' | 'run' | 'cancel', quiet = false) {
    try {
      const res = await withDeadline(window.mnemo.review.transcript({ id: head.id, action, lang: video.lang }));
      if (!alive.current) return;
      if (res.success && res.data) { setAnswer(res.data); setLoadError(null); return; }
      const code = res.error ?? 'FAILED';
      if (action === 'get') setLoadError(code);
      else setError(t('review.assist.transcribeFailed', { error: TRANSCRIBE_ERRORS.has(code) ? t(`review.assist.err.${code}`) : code }));
    } catch (err) {
      if (!alive.current) return;
      const why = err instanceof Error ? err.message : String(err);
      if (!quiet) console.warn('[review] transcript call failed:', why);
      if (action === 'get') setLoadError(why); else setError(t('review.assist.transcribeFailed', { error: why }));
    }
  }, [head.id, video.lang, t]);

  useEffect(() => { setAnswer(null); setLoadError(null); setError(null); setNotice(null); void ask('get'); }, [ask]);

  /** The rules call: get, import or clear; the card shows what main kept. */
  const rulesCall = useCallback(async function rulesCallImpl(req: Parameters<typeof window.mnemo.review.writingRules>[0]) {
    try {
      const res = await withDeadline(window.mnemo.review.writingRules(req));
      if (!alive.current) return;
      if (!res.success || !res.data) {
        const code = res.error ?? 'FAILED';
        setRulesError(t('review.assist.rulesFailed', { error: RULES_ERRORS.has(code) ? t(`review.assist.rulesErr.${code}`) : code }));
        if (req.action === 'get') setRules(null);
        return;
      }
      setRulesError(null);
      setRules(res.data.rules ? { name: res.data.rules.name, text: res.data.rules.text } : null);
      if (req.action === 'import') setNotice(t(res.data.cut ? 'review.assist.rulesCut' : 'review.assist.rulesImported'));
    } catch (err) {
      console.warn('[review] writing rules call failed:', err);
      if (alive.current) { setRulesError(t('review.assist.rulesFailed', { error: err instanceof Error ? err.message : String(err) })); if (req.action === 'get') setRules(null); }
    }
  }, [t]);
  useEffect(() => { void rulesCall({ action: 'get' }); }, [rulesCall]);

  /**
   * The person's own rules of a thumbnail (doc 244 §18.9): one file, theirs or
   * their IDE's agent's to rewrite. Answers the rules in force (null = the
   * house rules); a failed read is said, and counts as the house rules.
   */
  const thumbRulesCall = useCallback(async function thumbRulesCallImpl(req: Parameters<typeof window.mnemo.review.writingRules>[0]): Promise<{ name: string; text: string } | null> {
    try {
      const res = await withDeadline(window.mnemo.review.writingRules(req));
      if (!res.success || !res.data) {
        if (!alive.current) return null;
        const code = res.error ?? 'FAILED';
        setThumbRulesError(t('review.assist.thumbRulesFailed', { error: RULES_ERRORS.has(code) ? t(`review.assist.rulesErr.${code}`) : code }));
        if (req.action === 'get') setThumbRules(null);
        return null;
      }
      const kept = res.data.rules ? { name: res.data.rules.name, text: res.data.rules.text } : null;
      thumbFileThere.current = kept !== null || res.data.tooBig === true;
      // The rules are answered even to a card that closed meanwhile: the call it started still reads them.
      if (!alive.current) return kept;
      setThumbRulesError(null);
      setThumbRules(kept);
      // A file that grew past what is read, in the editor or by an agent: said at every read, not at the import alone.
      setThumbRulesLimit(res.data.tooBig ? 'tooBig' : res.data.cut ? 'cut' : null);
      if (req.action === 'edit') setNotice(t('review.assist.thumbRulesOpened'));
      if (req.action === 'import') setNotice(t('review.assist.thumbRulesImported'));
      return kept;
    } catch (err) {
      console.warn('[review] thumbnail rules call failed:', err);
      if (alive.current) { setThumbRulesError(t('review.assist.thumbRulesFailed', { error: err instanceof Error ? err.message : String(err) })); if (req.action === 'get') setThumbRules(null); }
      return null;
    }
  }, [t]);
  useEffect(() => { void thumbRulesCall({ kind: 'thumb', action: 'get' }); }, [thumbRulesCall]);
  const pickThumbRules = async () => {
    setNotice(null);
    try {
      const path = await window.mnemo.dialog.selectFile([{ name: t('review.assist.rulesFilter'), extensions: ['md', 'markdown', 'txt'] }]);
      if (!path) return;
      // Read again first: the file may have been written in the editor, or by an agent, since the card opened.
      await thumbRulesCall({ kind: 'thumb', action: 'get' });
      if (!alive.current) return;
      if (thumbFileThere.current) { setThumbRulesAsk({ kind: 'import', path }); return; }
      await thumbRulesCall({ kind: 'thumb', action: 'import', path });
    } catch (err) {
      console.warn('[review] the thumbnail rules file picker failed:', err);
      setThumbRulesError(t('review.assist.thumbRulesFailed', { error: err instanceof Error ? err.message : String(err) }));
    }
  };
  /** The person said yes: the import or the removal they were asked about is made. */
  const confirmThumbRules = async () => {
    const asked = thumbRulesAsk;
    setThumbRulesAsk(null);
    if (!asked) return;
    await thumbRulesCall(asked.kind === 'clear' ? { kind: 'thumb', action: 'clear' } : { kind: 'thumb', action: 'import', path: asked.path });
  };
  const pickRules = async () => {
    setNotice(null);
    try {
      const path = await window.mnemo.dialog.selectFile([{ name: t('review.assist.rulesFilter'), extensions: ['md', 'markdown', 'txt'] }]);
      if (path) await rulesCall({ action: 'import', path });
    } catch (err) {
      console.warn('[review] the rules file picker failed:', err);
      setRulesError(t('review.assist.rulesFailed', { error: err instanceof Error ? err.message : String(err) }));
    }
  };
  // A running job is asked where it stands until it ends.
  const running = answer?.state === 'running';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void ask('get', true), POLL_MS);
    return () => clearInterval(timer);
  }, [running, ask]);

  const transcribe = async () => {
    setError(null);
    setNotice(null);
    await ask('run');
  };

  /** One model call, bounded, without memory: its text, or why there is none (already in the person's language). */
  const infer = async (systemPrompt: string, prompt: string): Promise<{ text: string; model: string } | Refused> => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const res = await Promise.race([
        window.mnemo.model.infer({
          prompt, systemPrompt, stream: false, disableRAG: true, disableImageRecall: true,
          temperature: 0.5, maxTokens: 2_000, ...engineFields(engine),
        }) as Promise<{ success?: boolean; text?: string; error?: string; errorCode?: string; model?: string } | undefined>,
        new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), ASSIST_TIMEOUT_MS); }),
      ]);
      if (res === 'timeout') {
        // Stop the turn in main so the next one is not queued behind it.
        void window.mnemo.model.abort().catch((err: unknown) => console.warn('[review] abort failed:', err));
        return { why: t('review.assist.timeout') };
      }
      if (!res || res.success === false || typeof res.text !== 'string') {
        return { why: res?.error ?? 'FAILED', ...(res?.errorCode ? { code: res.errorCode } : {}) };
      }
      // The model door names no model today: an empty name, never the engine choice passed for one.
      return { text: res.text, model: typeof res.model === 'string' ? res.model : '' };
    } catch (err) {
      console.error('[review] the model call failed:', err);
      return { why: err instanceof Error ? err.message : String(err) };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  /** Says a refused model call; the credit packs follow when it was refused for want of credit. */
  const sayRefused = (line: string, code: string | undefined) => {
    setError(line);
    setCreditError(creditRefusalOf(code) ? line : null);
  };

  /** The thumbnail call (doc 244 §18): the ideas for the title given, or why there are none. */
  const drawIdeas = async (text: string, title: string): Promise<ThumbIdea[] | Refused> => {
    // The person's thumbnail rules are a file they, or their IDE's agent, may have
    // saved a second ago: read again now, never from what the card showed at opening.
    const own = await thumbRulesCall({ kind: 'thumb', action: 'get' });
    const { systemPrompt, prompt, cut } = buildThumbPrompt({
      transcript: text, language: video.lang ? langName(video.lang as FilmLang, 'en') : null,
      title, shape: video.format, rules: rules?.text ?? null, thumbRules: own?.text ?? null,
    });
    // Said for this call too: « New ideas » alone reads the same cut transcript.
    if (alive.current) setWasCut(cut);
    const res = await infer(systemPrompt, prompt);
    if ('why' in res) return res;
    return parseThumbAnswer(res.text) ?? { why: t('review.assist.unreadable') };
  };

  /**
   * Main keeps the proposals; false when it did not, and the card says why.
   * Called even when the card closed during the model calls: what was paid
   * for is kept, and shown when the card opens again.
   */
  const keep = async (assist: NonNullable<Parameters<typeof window.mnemo.review.transcript>[0]['assist']>): Promise<boolean> => {
    try {
      const kept = await withDeadline(window.mnemo.review.transcript({ id: head.id, action: 'assist', lang: video.lang, assist }));
      if (!alive.current) {
        if (!kept.success) console.warn('[review] proposals not kept after the card closed:', kept.error);
        return kept.success;
      }
      if (kept.success && kept.data) { setAnswer(kept.data); return true; }
      setError(t('review.assist.keepFailed', { error: kept.error ?? 'FAILED' }));
    } catch (err) {
      console.error('[review] proposals not kept:', err);
      if (alive.current) setError(t('review.assist.keepFailed', { error: err instanceof Error ? err.message : String(err) }));
    }
    return false;
  };

  /**
   * « Propose »: two calls, one job each (doc 244 §18). The titles and the
   * description first; then the thumbnail, which reads the title it will
   * stand beside. A thumbnail call that fails loses nothing of the first.
   */
  const propose = async () => {
    if (answer?.state !== 'ready') return;
    setAsking('all');
    setError(null);
    setNotice(null);
    try {
      const language = video.lang ? langName(video.lang as FilmLang, 'en') : null;
      const { systemPrompt, prompt, cut } = buildAssistPrompt({
        transcript: answer.transcript.text, language, workingTitle: head.title,
        platforms: video.platforms.map((p) => platformName(p)),
        rules: rules?.text ?? null,
      });
      setWasCut(cut);
      const first = await infer(systemPrompt, prompt);
      if ('why' in first) { if (alive.current) sayRefused(t('review.assist.modelFailed', { error: first.why }), first.code); return; }
      const parsed = parseAssistAnswer(first.text);
      if (!parsed) { if (alive.current) setError(t('review.assist.unreadable')); return; }
      // Ideas already there stay when the thumbnail call is not made or fails: never replaced by none.
      const had = answer.assist?.ideas ?? [];
      // The card closed during the first call: its answer is kept, the second call is not made for nobody.
      if (!alive.current) { await keep({ ...parsed, ideas: had, model: first.model }); return; }
      const ideas = await drawIdeas(answer.transcript.text, root.postTitle ?? parsed.titles[0] ?? head.title);
      const ok = await keep({ ...parsed, ideas: Array.isArray(ideas) ? ideas : had, model: first.model });
      if (ok && !Array.isArray(ideas) && alive.current) sayRefused(t('review.assist.ideasFailed', { error: ideas.why }), ideas.code);
    } finally {
      if (alive.current) setAsking(false);
    }
  };

  /** The thumbnail call alone: new ideas for the title as it stands now, the titles and the description kept. */
  const proposeIdeas = async () => {
    const had = answer?.assist;
    if (answer?.state !== 'ready' || !had) return;
    setAsking('ideas');
    setError(null);
    setNotice(null);
    try {
      const ideas = await drawIdeas(answer.transcript.text, root.postTitle ?? had.titles[0] ?? head.title);
      if (!Array.isArray(ideas)) { if (alive.current) sayRefused(t('review.assist.ideasFailed', { error: ideas.why }), ideas.code); return; }
      await keep({ titles: had.titles, description: had.description, ideas, model: had.model });
    } finally {
      if (alive.current) setAsking(false);
    }
  };

  const saveTitle = async (value: string) => {
    const clean = value.replace(/[\r\n]+/g, ' ').trim().slice(0, 100);
    setTitleDraft(clean);
    if (clean === (root.postTitle ?? '')) return;
    setError(null);
    if (await onMarkVideo({ postTitle: clean || null })) setNotice(t('review.assist.titleSaved'));
  };
  const takeDescription = async (text: string, replace = false) => {
    if (root.caption && root.caption.trim() && root.caption !== text && !replace) { setConfirmCaption(text); return; }
    setConfirmCaption(null);
    setError(null);
    if (await onMarkVideo({ caption: text })) setNotice(t('review.assist.descriptionSaved'));
  };

  const state = answer?.state;
  const transcript = answer && (answer.state === 'ready' || answer.state === 'stale') ? answer.transcript : null;
  // Proposals kept before the dash rule carry dashes still: the rule holds at reading too (doc 244 §16.8).
  const kept = answer?.assist ?? null;
  const assist = kept ? { ...kept, description: withoutDashes(kept.description), titles: kept.titles.map(withoutDashes) } : null;
  // The ideas of the thumbnail call; proposals kept before it (one sentence each) are read as ideas too.
  const ideas: ThumbIdea[] = kept
    ? ((kept.ideas ?? []).length > 0 ? kept.ideas : kept.thumbs.map((s) => ideaOfSentence(withoutDashes(s))))
    : [];

  return (
    <section className="hud rv-card rv-content-card" aria-label={t('review.assist.label')}>
      <h4 className="rv-card-title">{t('review.assist.label')}</h4>
      <div className="rv-content-body">
      <div className="rv-col rv-content-ask">
      <label className="rv-col">
        <span className="lab">{t('review.assist.postTitle')}</span>
        <input value={titleDraft} maxLength={100} placeholder={t('review.assist.postTitlePlaceholder')}
          onChange={(e) => setTitleDraft(e.target.value)} onBlur={(e) => void saveTitle(e.target.value)}
          aria-label={t('review.assist.postTitle')} />
      </label>

      <div className="rv-col" aria-live="polite">
        <ContentTranscript answer={answer} ask={ask} loadError={loadError} state={state} t={t} transcribe={transcribe} transcript={transcript} />
      </div>

      <ContentAskPanel asking={asking} assist={assist} confirmThumbRules={confirmThumbRules} engine={engine} pickRules={pickRules} pickThumbRules={pickThumbRules} propose={propose} rules={rules} rulesCall={rulesCall} rulesError={rulesError} setEngine={setEngine} setNotice={setNotice} setThumbRulesAsk={setThumbRulesAsk} state={state} t={t} thumbRules={thumbRules} thumbRulesAsk={thumbRulesAsk} thumbRulesCall={thumbRulesCall} thumbRulesError={thumbRulesError} thumbRulesLimit={thumbRulesLimit} wasCut={wasCut} />
      {notice && <p className="lab rv-ok" role="status">{notice}</p>}
      {error && <p className="rv-error" role="alert">{error}</p>}
      <CreditPacksWhen when={[error, error === creditError]} testId="review-credit-packs" />
      {/* The language the words are in, when it is not the video's: said, never hidden. */}
      {transcript?.lang && video.lang && transcript.lang !== video.lang && (
        <p className="lab rv-warn">{t('review.assist.otherLang', { lang: langName(transcript.lang as FilmLang, lang) })}</p>
      )}
      </div>

      <ContentProposals asking={asking} assist={assist} confirmCaption={confirmCaption} ideas={ideas} onThumbIdea={onThumbIdea} proposeIdeas={proposeIdeas} root={root} saveTitle={saveTitle} setConfirmCaption={setConfirmCaption} state={state} t={t} takeDescription={takeDescription} />
      </div>
    </section>
  );
}

type Transcript = Extract<Answer, { state: 'ready' | 'stale' }>['transcript'];
type Assist = NonNullable<Answer['assist']>;
type RulesRequest = Parameters<typeof window.mnemo.review.writingRules>[0];
type RulesCall = (req: RulesRequest) => Promise<void>;
type ThumbRulesAsk = { kind: 'clear' } | { kind: 'import'; path: string };

/** The transcript: reading it, running it, what came of it, and the way to make it again. */
function ContentTranscript({ answer, ask, loadError, state, t, transcribe, transcript }: {
  answer: Answer | null;
  ask: (action: 'get' | 'run' | 'cancel', quiet?: boolean) => Promise<void>;
  loadError: string | null;
  state: Answer['state'] | undefined;
  t: T;
  transcribe: () => Promise<void>;
  transcript: Transcript | null;
}) {
  return (
    <>
      <span className="lab">{t('review.assist.transcript')}</span>
      {!answer && !loadError && <p className="lab">{t('review.assist.loading')}</p>}
      {loadError && <p className="rv-error" role="alert">{t('review.assist.loadFailed', { error: loadError })}</p>}
      {state === 'none' && <p className="lab">{t('review.assist.none')}</p>}
      {answer?.state === 'failed' && (
        <p className="rv-error" role="alert">{t('review.assist.transcribeFailed', { error: TRANSCRIBE_ERRORS.has(answer.error) ? t(`review.assist.err.${answer.error}`) : answer.error })}</p>
      )}
      {answer?.state === 'running' && (
        <div className="rv-row">
          <span className="lab rv-grow">{answer.atS !== null && answer.totalS
            ? t('review.assist.running', { pct: Math.min(100, Math.round((answer.atS / answer.totalS) * 100)) })
            : t('review.assist.runningStart')}</span>
          <button onClick={() => void ask('cancel')}>{t('review.assist.cancel')}</button>
        </div>
      )}
      {transcript && (
        <>
          {state === 'stale' && <p className="rv-warn lab" role="status">{t('review.assist.stale')}</p>}
          <details>
            <summary className="lab">{t(`review.assist.source.${transcript.source}`)} · {t('review.assist.chars', { n: transcript.text.length })}</summary>
            <p className="rv-transcript">{transcript.text}</p>
          </details>
        </>
      )}
      {(state === 'none' || state === 'stale' || state === 'failed') && (
        <div className="rv-row">
          <span className="lab rv-grow">{t('review.assist.whisperHint')}</span>
          <button onClick={() => void transcribe()}>{t(state === 'none' ? 'review.assist.transcribe' : 'review.assist.transcribeAgain')}</button>
        </div>
      )}
    </>
  );
}

/** Asking for proposals: the engine, the writing rules and the thumbnail rules. */
function ContentAskPanel({ asking, assist, confirmThumbRules, engine, pickRules, pickThumbRules, propose, rules, rulesCall, rulesError, setEngine, setNotice, setThumbRulesAsk, state, t, thumbRules, thumbRulesAsk, thumbRulesCall, thumbRulesError, thumbRulesLimit, wasCut }: {
  asking: false | 'all' | 'ideas';
  assist: Assist | null;
  confirmThumbRules: () => Promise<void>;
  engine: AssistEngine;
  pickRules: () => Promise<void>;
  pickThumbRules: () => Promise<void>;
  propose: () => Promise<void>;
  rules: { name: string; text: string } | null | undefined;
  rulesCall: RulesCall;
  rulesError: string | null;
  setEngine: Dispatch<SetStateAction<AssistEngine>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setThumbRulesAsk: Dispatch<SetStateAction<ThumbRulesAsk | null>>;
  state: Answer['state'] | undefined;
  t: T;
  thumbRules: { name: string; text: string } | null | undefined;
  thumbRulesAsk: ThumbRulesAsk | null;
  thumbRulesCall: (req: RulesRequest) => Promise<{ name: string; text: string } | null>;
  thumbRulesError: string | null;
  thumbRulesLimit: 'cut' | 'tooBig' | null;
  wasCut: boolean;
}) {
  return (
    <>
      {state === 'ready' && (
        <div className="rv-col">
          <div className="rv-row">
            <select value={engine} onChange={(e) => setEngine(e.target.value as AssistEngine)} aria-label={t('review.assist.engine')} disabled={asking !== false}>
              {ASSIST_ENGINES.map((en) => <option key={en} value={en}>{t(`review.assist.engines.${en}`)}</option>)}
            </select>
            <span className="rv-grow" />
            <button className="primary" disabled={asking !== false} onClick={() => void propose()}>
              {asking === 'all' ? t('review.assist.proposing') : t(assist ? 'review.assist.proposeAgain' : 'review.assist.propose')}
            </button>
          </div>
          <p className="lab">{t(`review.assist.pays.${engine}`)} {t('review.assist.twoCalls')}</p>
          <div className="rv-row rv-rules-row">
            <span className="lab rv-grow" title={rules?.text}>
              {rules === undefined ? t('review.assist.rulesLoading') : rules ? t('review.assist.rulesOn', { name: rules.name }) : t('review.assist.rulesNone')}
            </span>
            <button onClick={() => void pickRules()} disabled={asking !== false}>{t(rules ? 'review.assist.rulesReplace' : 'review.assist.rulesImport')}</button>
            {rules && <button onClick={() => void rulesCall({ action: 'clear' })} disabled={asking !== false}>{t('review.assist.rulesClear')}</button>}
          </div>
          {/* The rules of a thumbnail: the house's, or the person's file (theirs or their IDE's agent's to rewrite). */}
          <div className="rv-row rv-rules-row">
            <span className="lab rv-grow" title={thumbRules?.text}>
              {thumbRules === undefined ? t('review.assist.rulesLoading') : thumbRules ? t('review.assist.thumbRulesOn', { name: thumbRules.name }) : t('review.assist.thumbRulesHouse')}
            </span>
            <button onClick={() => void thumbRulesCall({ kind: 'thumb', action: 'edit', seed: houseThumbRulesFile() })} disabled={asking !== false}>{t('review.assist.thumbRulesEdit')}</button>
            <button onClick={() => void pickThumbRules()} disabled={asking !== false || thumbRulesAsk !== null}>{t('review.assist.thumbRulesImport')}</button>
            {/* A file too big to be read is still a file: it can be removed from here. */}
            {(thumbRules || thumbRulesLimit === 'tooBig') && <button onClick={() => { setNotice(null); setThumbRulesAsk({ kind: 'clear' }); }} disabled={asking !== false || thumbRulesAsk !== null}>{t('review.assist.thumbRulesClear')}</button>}
          </div>
          {/* Replacing or removing the file loses what the person, or their agent, wrote in it: asked first. */}
          {thumbRulesAsk && (
            <div className="rv-row rv-confirm" role="alertdialog" aria-label={t(thumbRulesAsk.kind === 'clear' ? 'review.assist.thumbRulesAskClear' : 'review.assist.thumbRulesAskImport')}>
              <span className="lab rv-grow">{t(thumbRulesAsk.kind === 'clear' ? 'review.assist.thumbRulesAskClear' : 'review.assist.thumbRulesAskImport')}</span>
              <button onClick={() => setThumbRulesAsk(null)}>{t('review.assist.thumbRulesKeep')}</button>
              <button className="rv-danger" onClick={() => void confirmThumbRules()} disabled={asking !== false}>{t(thumbRulesAsk.kind === 'clear' ? 'review.assist.thumbRulesYesClear' : 'review.assist.replaceYes')}</button>
            </div>
          )}
          {thumbRulesLimit && <p className="lab rv-warn" role="status">{t(thumbRulesLimit === 'tooBig' ? 'review.assist.thumbRulesTooBig' : 'review.assist.thumbRulesCut')}</p>}
          {thumbRulesError && <p className="rv-error" role="alert">{thumbRulesError}</p>}
          {rulesError && <p className="rv-error" role="alert">{rulesError}</p>}
          {wasCut && <p className="lab rv-warn">{t('review.assist.cut')}</p>}
        </div>
      )}
    </>
  );
}

/** The proposals kept: titles, the description, the thumbnail ideas. */
function ContentProposals({ asking, assist, confirmCaption, ideas, onThumbIdea, proposeIdeas, root, saveTitle, setConfirmCaption, state, t, takeDescription }: {
  asking: false | 'all' | 'ideas';
  assist: Assist | null;
  confirmCaption: string | null;
  ideas: ThumbIdea[];
  onThumbIdea: (idea: ThumbIdea) => void;
  proposeIdeas: () => Promise<void>;
  root: FilmVideo['first'];
  saveTitle: (value: string) => Promise<void>;
  setConfirmCaption: Dispatch<SetStateAction<string | null>>;
  state: Answer['state'] | undefined;
  t: T;
  takeDescription: (text: string, replace?: boolean) => Promise<void>;
}) {
  return (
    <>
      {assist && (
        <div className="rv-col rv-proposals">
          <span className="lab">{t('review.assist.titles')}{assist.model && !(ASSIST_ENGINES as readonly string[]).includes(assist.model) ? <span className="rv-model-badge" title={assist.model}>{assist.model}</span> : null}</span>
          <div className="rv-proposal-grid" role="group" aria-label={t('review.assist.titles')}>
            {assist.titles.map((title) => (
              <button key={title} className={`chip-tile${root.postTitle === title ? ' chosen' : ''}`} aria-pressed={root.postTitle === title}
                onClick={() => void saveTitle(title)}>{title}</button>
            ))}
          </div>
          <div className="rv-row">
            <span className="lab rv-grow">{t('review.assist.description')}</span>
            {confirmCaption === null && <button onClick={() => void takeDescription(assist.description)}>{t('review.assist.useDescription')}</button>}
          </div>
          <p className="rv-question rv-proposal-text">{assist.description}</p>
          {confirmCaption !== null && (
            <div className="rv-row" role="alertdialog" aria-label={t('review.assist.replaceAsk')}>
              <span className="lab rv-grow">{t('review.assist.replaceAsk')}</span>
              <button onClick={() => void takeDescription(confirmCaption, true)}>{t('review.assist.replaceYes')}</button>
              <button onClick={() => setConfirmCaption(null)}>{t('review.assist.replaceNo')}</button>
            </div>
          )}
          <div className="rv-row">
            <span className="lab rv-grow">{t('review.assist.thumbs')}</span>
            {/* The thumbnail call alone: the title may have been chosen since, and the titles stay. */}
            {state === 'ready' && (
              <button disabled={asking !== false} onClick={() => void proposeIdeas()}>
                {asking === 'ideas' ? t('review.assist.proposing') : t(ideas.length ? 'review.assist.ideasAgain' : 'review.assist.ideasFirst')}
              </button>
            )}
          </div>
          <div className="rv-proposal-grid">
            {ideas.map((idea) => (
              <div key={`${idea.picture}|${idea.words}`} className="rv-proposal-idea">
                {idea.words && <strong>{idea.words.replace(/\*/g, '')}</strong>}
                <span className="rv-grow">{idea.picture}</span>
                <span className="lab">{t(`review.thumb.looks.${idea.template}`)} · {t(`review.thumb.accents.${idea.accent}`)}</span>
                <button onClick={() => onThumbIdea(idea)}>{t('review.assist.toGenerator')}</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
