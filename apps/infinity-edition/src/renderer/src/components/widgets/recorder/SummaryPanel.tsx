// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SummaryPanel — a conversation read back as a note, and what that cost.
 *
 * The note is written BEFORE anybody is asked where to file it. A summary that
 * lands straight in a vault is a summary nobody read, and this one is a guess
 * about a guess: a model reading a transcript that a model produced. So it
 * exists on its own page first, and filing it is a separate gesture.
 *
 * ## What this screen must always be able to say
 *
 * 🚨 WHO the model will see. The thread is handed over with every line
 * attributed — the two tracks are the whole reason this recorder exists — and
 * the speakers it will read are printed here before anything is spent. The
 * first version dropped the labels on the way and got back a note naming a
 * speaker "Sarah", a name nobody had said, in a document that reads as a
 * record of who said what.
 *
 * 🚨 That the CONTEXT is background, not speech. It is the only place a name
 * can legitimately enter a note, and it is typed by the person, never deduced.
 *
 * 🚨 Two numbers, never confused. Before: an ESTIMATE, arithmetic on
 * characters, labelled as such. After: the COST, read from the app's own call
 * journal. And the journal is read by TIME WINDOW, which is shared — so when
 * the window holds more calls than this job made, the figure says so instead
 * of presenting somebody else's spending as the price of a summary.
 *
 * ⚖️ And the note SURVIVES being left. Going back to check a sentence in the
 * transcript used to throw it away, so reading it twice meant paying twice.
 *
 * @module widgets/recorder/SummaryPanel
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, FileText, FolderInput, Loader2, RefreshCw } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import CapturedMarkdown from '../../canvas/CapturedMarkdown';
import { formatStartedAt } from './recorderModel';
import {
  speakersOf, toModelText, type ThreadTurn, type TranscriptTurn, type VoiceLabels,
} from './transcriptModel';
import {
  buildChunkPrompt, buildNotePrompt, estimateChars, measureCost, planSummary, roughTokens,
  CONTEXT_MAX_CHARS, ECHO_MARK, type MeasuredCost,
} from './summaryPlan';
import { readDraft, saveDraft } from './summaryStore';
import { toBase64Utf8 as toBase64 } from '../../../lib/utf8Base64';
import { creditRefusalOf } from '../../../lib/creditRefusal';
import { CreditPacksWhen } from '../wallet/CreditPacks';

interface Props {
  /** Which recording this note belongs to — and which draft is its own. */
  sessionId: string;
  turns: ThreadTurn[];
  /** The track names, from the one place that owns them. */
  labels: Record<TranscriptTurn['track'], string>;
  /** What the note is called before anybody renames it. */
  title: string;
  onBack: () => void;
}

/** Rule 9. A pass that has not answered in five minutes is not going to. */
const PASS_TIMEOUT_MS = 300_000;

/** Long enough that typing is not interrupted, short enough that a window
 *  closed on a thought keeps it. */
const CONTEXT_SAVE_MS = 400;

const CARD: React.CSSProperties = {
  border: '1px solid var(--border-subtle)', borderRadius: 8, padding: 10,
  display: 'flex', flexDirection: 'column', gap: 8,
};

const BTN: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', borderRadius: 8,
  fontSize: 12, cursor: 'pointer', border: '1px solid var(--border-subtle)',
  background: 'var(--bg-surface)', color: 'var(--text-primary)',
};

const MUTED: React.CSSProperties = { fontSize: 10, color: 'var(--text-muted)' };

interface Inferred { success?: boolean; text?: string; error?: string; errorCode?: string }

/**
 * A pass the model refused. The message is what the screen shows (unchanged);
 * `code` is the route's raw `errorCode`, read for the credit packs.
 */
class PassRefused extends Error {
  readonly code: string | undefined;
  constructor(message: string, code: string | undefined) {
    super(message);
    this.code = code;
  }
}

/** Whether a failed pass was refused for want of Mnemosyne credit (its raw code, never its sentence). */
function refusedForCredit(err: unknown): boolean {
  return err instanceof PassRefused && creditRefusalOf(err.code) !== null;
}

async function onePass(
  systemPrompt: string, prompt: string,
): Promise<string> {
  // The 5-minute ceiling is cleared as soon as the pass answers: a race
  // never cancels its loser, and a multi-pass note left one timer per pass.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const res = await Promise.race([
    window.mnemo.model.infer({
      prompt, systemPrompt, stream: false, disableRAG: true,
      temperature: 0.2, maxTokens: 1_200,
    }) as Promise<Inferred | undefined>,
    new Promise<'timeout'>(r => { timer = setTimeout(() => r('timeout'), PASS_TIMEOUT_MS); }),
  ]).finally(() => clearTimeout(timer));
  if (res === 'timeout') throw new Error('SUMMARY_TIMEOUT');
  if (!res || res.success === false || typeof res.text !== 'string') {
    throw new PassRefused(res?.error ?? 'SUMMARY_FAILED', res?.errorCode);
  }
  return res.text.trim();
}

type T = ReturnType<typeof useI18n>['t'];

/** What it really cost: the journal's figure, never "free" for what it could not read. */
function CostSaid({ cost, t }: { cost: MeasuredCost | null; t: T }) {
  return (
    <div style={{ ...MUTED, fontFamily: 'var(--font-mono)' }} data-testid="summary-cost">
      {cost === null
        // 🎭 The journal could not be read. Not "it was free".
        ? t('summary.costUnknown')
        : cost.usd === null
          ? t('summary.costNone', { calls: String(cost.calls) })
          : t(cost.floor ? 'summary.costFloor' : 'summary.costExact', {
            calls: String(cost.calls), usd: cost.usd.toFixed(4),
          })}
      {cost !== null && cost.localCalls > 0
        && ` · ${t('summary.costLocal', { n: String(cost.localCalls) })}`}
      {/* 🚨 The window is time, and time is shared. */}
      {cost !== null && cost.foreign > 0
        && ` · ${t('summary.costForeign', { n: String(cost.foreign) })}`}
    </div>
  );
}

/** Where it goes, asked after it has been read. */
function FileCard({ filedIn, vaults, picked, setPicked, filing, file, t }: {
  filedIn: string | null; vaults: { workspaceId: string; name: string }[] | null; picked: string;
  setPicked: (v: string) => void; filing: boolean; file: () => Promise<void>; t: T;
}) {
  return (
    <div style={CARD} data-testid="summary-file">
      <strong style={{ fontSize: 12 }}>{t('summary.fileTitle')}</strong>
      {filedIn !== null ? (
        <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
          {t('summary.filed', { vault: filedIn })}
        </span>
      ) : vaults === null ? (
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('summary.vaultsLoading')}</span>
      ) : vaults.length === 0 ? (
        // 🎭 Nothing is wrong: this machine has no vault that takes files.
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('summary.noVault')}</span>
      ) : (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            aria-label={t('summary.pickVault')}
            value={picked}
            onChange={e => setPicked(e.target.value)}
            style={{
              fontSize: 11, padding: '4px 6px', borderRadius: 6, maxWidth: 220,
              background: 'var(--bg-surface)', color: 'var(--text-secondary)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <option value="">{t('summary.pickVault')}</option>
            {vaults.map(v => <option key={v.workspaceId} value={v.workspaceId}>{v.name}</option>)}
          </select>
          <button
            type="button" data-testid="summary-file-go"
            disabled={!picked || filing}
            onClick={() => void file()}
            style={{ ...BTN, opacity: picked ? 1 : 0.5 }}
          >
            {filing
              ? <Loader2 className="mnemo-spin" size={13} />
              : <FolderInput size={13} strokeWidth={1.6} />}
            {t('summary.file')}
          </button>
        </div>
      )}
    </div>
  );
}

/** The run button's icon and words: running, again, or first time. */
function RunLabel({ running, hasNote, done, total, t }: { running: boolean; hasNote: boolean; done: number; total: number; t: T }) {
  return (
    <>
      {running
        ? <Loader2 className="mnemo-spin" size={13} />
        : hasNote
          ? <RefreshCw size={13} strokeWidth={1.6} />
          : <FileText size={13} strokeWidth={1.6} />}
      {running
        ? t('summary.running', { done: String(done), total: String(total) })
        : t(hasNote ? 'summary.again' : 'summary.run')}
    </>
  );
}

export default function SummaryPanel({ sessionId, turns, labels, title, onBack }: Props) {
  const { t, lang } = useI18n();
  /**
   * What was left here last time, read ONCE during the first render.
   *
   * 🚨 Not in an effect. Read after the first paint, the note would arrive a
   * frame late and the background a frame after the textarea that shows it —
   * and the effect that KEEPS the background would have run once already, on
   * the empty value it was about to replace. The panel is mounted per
   * recording (`key` on the session id), so there is no later moment at which
   * this could change under it.
   */
  const [draft] = useState(() => readDraft(sessionId));
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [note, setNote] = useState<string | null>(draft?.note ?? null);
  const [noteAt, setNoteAt] = useState<number | null>(draft?.noteAt ?? null);
  /** Whether the note on screen was produced by THIS mount. The cost belongs
   *  to a run, not to a note: a restored one has no figure and says nothing
   *  rather than reporting the journal as unreadable. */
  const [ranHere, setRanHere] = useState(false);
  const [context, setContext] = useState(draft?.context ?? '');
  const [draftLost, setDraftLost] = useState(false);
  const [cost, setCost] = useState<MeasuredCost | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The error on screen is a pass refused for want of Mnemosyne credit: the packs show under it. */
  const [creditRefused, setCreditRefused] = useState(false);
  const [vaults, setVaults] = useState<{ workspaceId: string; name: string }[] | null>(null);
  const [picked, setPicked] = useState('');
  const [filedIn, setFiledIn] = useState<string | null>(null);
  const [filing, setFiling] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // The background is kept as it is typed, so a window closed mid-thought does
  // not lose it. Rule 10: the pending write is cancelled on the way out.
  useEffect(function keepContextAsTyped() {
    const h = window.setTimeout(() => {
      // ⚖️ Opening a recording and touching nothing writes nothing. Otherwise
      // every recording anybody ever looked at leaves a record behind saying
      // that its background is empty.
      if (!context && !readDraft(sessionId)) return;
      saveDraft(sessionId, { context });
    }, CONTEXT_SAVE_MS);
    return () => window.clearTimeout(h);
  }, [context, sessionId]);

  const voices: VoiceLabels = useMemo(
    () => ({ owner: t('summary.voiceOwner'), other: t('summary.voiceOther') }),
    [t],
  );
  const speakers = useMemo(
    () => speakersOf(turns, labels, voices), [turns, labels, voices],
  );
  const plan = useMemo(() => planSummary(turns), [turns]);
  const chars = estimateChars(plan, context.trim().length);

  const render = useCallback(
    (from: number, to: number) =>
      toModelText(turns.slice(from, to), labels, { voices, echoLabel: ECHO_MARK }),
    [turns, labels, voices],
  );

  const run = useCallback(async function runImpl() {
    setRunning(true);
    setError(null);
    setCreditRefused(false);
    setDone(0);
    setCost(null);
    const ctx = context.trim() || undefined;
    const startedAt = Date.now();
    try {
      let final: string;
      if (plan.singlePass) {
        // 🚨 The NOTE prompt, not the stretch prompt: a short conversation and
        // a long one must come back as the same kind of document.
        const only = plan.chunks[0];
        const whole = render(only?.from ?? 0, only?.to ?? turns.length);
        const one = buildNotePrompt(whole, { context: ctx });
        final = await onePass(one.systemPrompt, one.prompt);
      } else {
        const parts: string[] = [];
        // `entries()` rather than an index and a `!`: the chunk comes from the
        // iteration itself, so there is no element the type system has to be
        // told about.
        for (const [i, c] of plan.chunks.entries()) {
          const { systemPrompt, prompt } = buildChunkPrompt(
            render(c.from, c.to), i, plan.chunks.length, ctx,
          );
          const out = await onePass(systemPrompt, prompt);
          if (!alive.current) return;
          parts.push(out);
          setDone(i + 1);
        }
        const reduce = buildNotePrompt(
          parts.map((p, i) => `--- stretch ${i + 1} ---\n${p}`).join('\n\n'),
          { fromStretches: true, context: ctx },
        );
        final = await onePass(reduce.systemPrompt, reduce.prompt);
      }
      if (!alive.current) return;
      const at = Date.now();
      setNote(final);
      setNoteAt(at);
      setRanHere(true);
      setFiledIn(null);
      // 🎭 Said only when storage REFUSED it. A note that is not being kept is
      // a note that will vanish the moment this panel is left, which is the
      // whole reason any of this is written down.
      setDraftLost(!saveDraft(sessionId, { note: final, noteAt: at }));

      // The journal is the app's own ledger, and the only place a real figure
      // exists: the inference bridge does not report usage.
      const log = await window.mnemo.model.getCallLog(200);
      if (!alive.current) return;
      if (log.success && log.data) {
        setCost(measureCost(log.data.entries, startedAt, plan.calls));
      }
    } catch (err) {
      if (!alive.current) return;
      setError(err instanceof Error ? err.message : String(err));
      setCreditRefused(refusedForCredit(err));
    } finally {
      if (alive.current) setRunning(false);
    }
  }, [plan, turns, context, sessionId, render]);

  // The destinations are read once a note exists — never before, because
  // nothing is filed until somebody has read it.
  useEffect(function readDestinationsOnceNoted() {
    if (note === null || vaults !== null) return;
    void window.mnemo.capture.destinations().then((res) => {
      if (!alive.current) return;
      setVaults(res.success && res.data ? res.data.vaults : []);
    });
  }, [note, vaults]);

  const file = useCallback(async function fileImpl() {
    if (!note || !picked) return;
    setFiling(true);
    setError(null);
    setCreditRefused(false);
    try {
      const res = await window.mnemo.capture.toVault({
        workspaceId: picked,
        items: [{
          bytesBase64: toBase64(note),
          suggestedName: `${title.replace(/[\\/:*?"<>|]/g, '-')}.md`,
          mime: 'text/markdown',
        }],
      });
      if (!alive.current) return;
      if (!res.success) { setError(res.error ?? 'FILE_FAILED'); return; }
      setFiledIn(vaults?.find(v => v.workspaceId === picked)?.name ?? picked);
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setFiling(false);
    }
  }, [note, picked, title, vaults]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          type="button" onClick={onBack} aria-label={t('recorder.back')}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 2 }}
        >
          <ArrowLeft size={16} />
        </button>
        <strong style={{ fontSize: 14 }}>{t('summary.title')}</strong>
      </div>

      {/* 🚨 The page scrolls. A note is several screens of text in a window
          380 px wide, and the first version simply ran off the bottom: the
          part nobody could read was the part that said what was decided. */}
      <div
        data-testid="summary-scroll"
        style={{
          flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column',
          gap: 10, maxWidth: '72ch',
        }}
      >
        {error && (
          <div data-testid="summary-error" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>
            {t('summary.failed')} <code>{error}</code>
          </div>
        )}
        <CreditPacksWhen when={[error, creditRefused]} testId="summary-credit-packs" />

        {/* ── Who is in it, what it is about, and what that will cost ───── */}
        <div style={CARD} data-testid="summary-plan">
          <span style={{ fontSize: 12 }}>
            {plan.singlePass
              ? t('summary.planOne', { turns: String(turns.length) })
              : t('summary.planMany', {
                turns: String(turns.length), chunks: String(plan.chunks.length),
              })}
          </span>

          {/* 🚨 The speakers the model will read, named before anything is
              spent — and they are LABELS, derived from the tracks and from a
              voiceprint that was actually measured. Nothing here is a person's
              name unless the person typed it just below. */}
          {speakers.length > 0 && (
            <span data-testid="summary-speakers" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              {t('summary.speakers', { list: speakers.join(' · ') })}
            </span>
          )}

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              {t('summary.contextLabel')}
            </span>
            <textarea
              data-testid="summary-context"
              value={context}
              maxLength={CONTEXT_MAX_CHARS}
              rows={3}
              placeholder={t('summary.contextPlaceholder')}
              onChange={e => setContext(e.target.value)}
              style={{
                resize: 'vertical', minHeight: 54, padding: 6, borderRadius: 6, fontSize: 11,
                lineHeight: 1.45, fontFamily: 'inherit',
                background: 'var(--bg-surface)', color: 'var(--text-primary)',
                border: '1px solid var(--border-subtle)',
              }}
            />
            {/* ⚖️ Said where it is typed: this is the only place a name may
                come from, and it is not part of the conversation. */}
            <span style={MUTED}>
              {t('summary.contextWhy')} {context.length}/{CONTEXT_MAX_CHARS}
            </span>
          </label>

          {/* 🎭 Labelled an ESTIMATE and given in characters, which is what was
              counted. The token figure is a rule of thumb and says so. */}
          <span style={{ ...MUTED, fontFamily: 'var(--font-mono)' }}>
            {t('summary.estimate', {
              calls: String(plan.calls),
              chars: String(chars),
              tokens: String(roughTokens(chars)),
            })}
          </span>
          <div>
            <button
              type="button" data-testid="summary-run"
              disabled={running || plan.calls === 0}
              onClick={() => void run()}
              style={{ ...BTN, opacity: plan.calls === 0 ? 0.5 : 1 }}
            >
              <RunLabel running={running} hasNote={note !== null} done={done} total={plan.chunks.length} t={t} />
            </button>
          </div>
        </div>

        {/* ── The note ─────────────────────────────────────────────────── */}
        {note !== null && (
          <>
            <div style={CARD} data-testid="summary-note">
              {/* 🎭 A note read back from an earlier run says when it was made.
                  An undated one on the same screen as a fresh estimate reads as
                  something that just happened. */}
              {!ranHere && noteAt !== null && (
                <span data-testid="summary-restored" style={MUTED}>
                  {t('summary.restored', { when: formatStartedAt(new Date(noteAt).toISOString(), lang) })}
                </span>
              )}
              <CapturedMarkdown text={note} />
            </div>

            {draftLost && (
              <div data-testid="summary-draft-lost" style={{ fontSize: 10, color: 'var(--accent-danger)' }}>
                {t('summary.draftLost')}
              </div>
            )}

            {/* ── What it really cost ─────────────────────────────────── */}
            {ranHere && <CostSaid cost={cost} t={t} />}

            {/* ── Where it goes, asked after it has been read ─────────── */}
            <FileCard filedIn={filedIn} vaults={vaults} picked={picked} setPicked={setPicked} filing={filing} file={file} t={t} />
          </>
        )}
      </div>
    </div>
  );
}
