// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TranscriptPanel — one recorded conversation, read as a conversation.
 *
 * ## What this surface must always say
 *
 * 🎭 Why there is no transcript, when there is none. Four different reasons
 * send a person to four different places — nobody has pressed the button yet,
 * the engine is not installed, no model is downloaded, another transcription
 * is running — and a single greyed button would send all four to the same
 * dead end. Each has its own sentence.
 *
 * 🎭 That a job is MOVING. A percentage that cannot be computed is not drawn:
 * a bar is a very convincing way of showing a number nobody measured. The
 * clock beside it runs off the job's start, so it keeps moving even when the
 * sidecar has gone quiet loading a 1.6 GB model — and an estimate only appears
 * once enough audio has gone through for it to mean anything.
 *
 * ⚖️ That the audio is the record and the text is a reading of it. Every turn
 * can be played back, because Whisper mishears names, numbers and anything
 * said over somebody else — which is most of what people come back for.
 *
 * @module widgets/recorder/TranscriptPanel
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import {
  AlertTriangle, ArrowLeft, Check, Copy, Download, FileText, Loader2, Pause, Play, Search, Square,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import SummaryPanel from './SummaryPanel';
import MeetingFollowUp from './MeetingFollowUp';
import RecapMailButton from './RecapMailButton';
import { RenameField, RenamePencil } from './RenameField';
import { STT_MODELS } from '../chat/sttModels';
import { TRANSCRIBE_MODEL_KEY, formatStartedAt } from './recorderModel';
import {
  etaMs, formatEta, highlight, jobFraction, matchTurns, timecode, toModelText, toPlainText,
  type ThreadTurn, type VoiceLabels,
} from './transcriptModel';
import { threadMarkdown, threadOf } from './transcriptDocument';
import { ECHO_MARK } from './summaryPlan';
import { ownerMarksFor, speakerLabelsOf } from './meetingPlan';
import { promiseSourceFor } from './meetingPromises';
import { useExcerptPlayer } from './useExcerptPlayer';
import SessionPlayerBar from './SessionPlayerBar';
import { pause as pauseSessionPlayer, play as playSessionFrom } from './sessionPlayer';
import TranscribeHud from './TranscribeHud';
import { lastLineKey } from './useLinePulse';
import PlayheadFollower from './PlayheadFollower';
import { playableTracks } from './sessionPlayerModel';
import type { UseRecorder } from './useRecorder';
import type { FarOpenTarget } from './farModel';

/** One remembered choice for the panel AND the batch button (doc 112 §13). */
const MODEL_KEY = TRANSCRIBE_MODEL_KEY;

/**
  * The catalogue's label for a model id, or the id itself — never a blank.
  *
  * 🪤 The trailing ★ is stripped: it marks the recommended row in Settings and
  * means nothing in the header of a transcript, where it reads as a stray
  * character next to the device name.
  */
function modelLabel(id: string): string {
  return (STT_MODELS.find(m => m.id === id)?.label ?? id).replace(/\s*★\s*$/, '');
}

interface Props {
  session: RecordingSession;
  r: UseRecorder;
  onBack: () => void;
  /**
   * Where a press from afar asked to land (doc 112 §17.2): the thread (the
   * default), the summary page, or the tasks button lit up. Read once, at
   * mount: the widget keys this panel on every opening.
   */
  initialView?: FarOpenTarget;
}

type T = ReturnType<typeof useI18n>['t'];
type Labels = { me: string; them: string; solo: string };
type Job = NonNullable<UseRecorder['transcribing']>;
type ExcerptPlayerState = ReturnType<typeof useExcerptPlayer>;
type Shown = Array<{ turn: ThreadTurn; i: number }>;
interface ThreadToolsProps {
  query: string; setQuery: (v: string) => void; copied: boolean; copy: () => Promise<void>; exportMd: () => Promise<void>;
  setSummaryOpen: (v: boolean) => void; modelText: string; session: RecordingSession;
  followUpOwner: ReturnType<typeof ownerMarksFor>; trackLabels: ReturnType<typeof speakerLabelsOf>;
  promiseSource: ReturnType<typeof promiseSourceFor>; lang: string; pendingView: FarOpenTarget | null;
  setPendingView: (v: FarOpenTarget | null) => void; t: T;
}
interface ThreadProps {
  session: RecordingSession; shown: Shown; player: ExcerptPlayerState; echoes: Set<number>; labels: Labels;
  r: UseRecorder; query: string; t: T;
}

/** Progress, time left and time spent of OUR job; nulls for any other. */
function clocksOf(ours: Job | null, now: number): { fraction: number | null; eta: number | null; elapsed: number | null } {
  return {
    fraction: jobFraction(ours),
    eta: etaMs(ours, now),
    elapsed: ours ? Math.max(0, now - new Date(ours.startedAt).getTime()) : null,
  };
}

/** Where a promise of this recording points back to (doc 153). */
function promiseSourceOf(id: string, startedAt: string, label: string | undefined, meeting: RecordingSession['meeting']) {
  return promiseSourceFor({
    id, startedAt,
    ...(label ? { label } : {}),
    ...(meeting ? { meetingTitle: meeting.title } : {}),
  });
}

/** Which recording this is: back, the title (renamable), the date, model and device, the meeting. */
function Header({ session, r, title, transcript, renaming, setRenaming, lang, onBack, t }: {
  session: RecordingSession; r: UseRecorder; title: string; transcript: RecordingTranscript | null;
  renaming: boolean; setRenaming: (v: boolean) => void; lang: string; onBack: () => void; t: T;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <button
        type="button"
        onClick={onBack}
        aria-label={t('recorder.back')}
        title={t('recorder.back')}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 2 }}
      >
        <ArrowLeft size={16} />
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        {/* Named here as well as in the list: this is where somebody has just
            read the thing and knows what it should be called. Both write the
            same field of the same file. */}
        {renaming ? (
          <RenameField
            initial={session.label ?? ''}
            placeholder={formatStartedAt(session.startedAt, lang)}
            label={t('recorder.rename')}
            testId="transcript-rename-input"
            style={{ fontSize: 13, fontWeight: 600, width: '100%' }}
            onDone={(next) => {
              setRenaming(false);
              if (next !== null) void r.rename(session.id, next);
            }}
          />
        ) : (
          <div style={{
            fontSize: 13, color: 'var(--text-primary)', fontWeight: 600,
            display: 'flex', alignItems: 'center', gap: 4, minWidth: 0,
          }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {title}
            </span>
            {/* Same refusal as the list, said the same way. */}
            {r.active?.id !== session.id && (
              <RenamePencil
                label={t('recorder.rename')}
                testId="transcript-rename"
                onClick={() => setRenaming(true)}
              />
            )}
          </div>
        )}
        {/* The same rule as the row in the list: a named recording keeps
            its date under the title, where the title no longer carries it.
            🎭 Model and device are what actually ran it — the reason it took
            the time it took, and the thing to change if the reading is poor.
            A language nobody detected prints nothing at all. */}
        {(session.label || transcript) && (
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            {[
              session.label ? formatStartedAt(session.startedAt, lang) : null,
              transcript ? modelLabel(transcript.model) : null,
              transcript?.device || null,
              transcript?.language || null,
            ].filter(Boolean).join(' · ')}
          </div>
        )}
        {/* The appointment it was recorded during, declared at REC (doc 153 §5). */}
        {session.meeting && (
          <div data-testid="transcript-meeting" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
            {t('recorder.followUp.meeting', { title: session.meeting.title })}
          </div>
        )}
      </div>
    </div>
  );
}

/** The job running on this recording: phase, cancel, HUD, bar, clocks, the tail. */
function TranscribeProgress({ job, labels, r, fraction, tail, tailRef, elapsed, eta, multiTrack, t }: {
  job: Job; labels: Labels; r: UseRecorder; fraction: number | null; tail: Job['tail'];
  tailRef: MutableRefObject<HTMLDivElement | null>; elapsed: number | null; eta: number | null; multiTrack: boolean; t: T;
}) {
  return (
    <div
      data-testid="transcribe-progress"
      className="rec-hud-band rec-glass"
      style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
        <Loader2 size={13} style={{ color: 'var(--accent)' }} />
        <span style={{ flex: 1, color: 'var(--text-primary)' }}>
          {job.phase === 'loading' && t('recorder.phaseLoading')}
          {job.phase === 'identifying' && t('recorder.phaseIdentifying')}
          {job.phase === 'saving' && t('recorder.phaseSaving')}
          {job.phase === 'transcribing' && t('recorder.phaseTranscribing', {
            track: job.track ? labels[job.track] : '',
          })}
        </span>
        <button
          type="button"
          onClick={() => void r.cancelTranscribe()}
          style={{
            display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: 'pointer',
            background: 'none', border: '1px solid var(--border-subtle)', borderRadius: 6,
            padding: '3px 8px', color: 'var(--text-secondary)',
          }}
        >
          <Square size={10} /> {t('recorder.cancelTranscribe')}
        </button>
      </div>

      <TranscribeHud fraction={fraction} lastLine={lastLineKey(tail)} />

      {/* 🎭 A bar ONLY when there is a measured total behind it. */}
      {fraction !== null && (
        <div style={{
          height: 4, borderRadius: 2, overflow: 'hidden',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        }}>
          <div
            data-testid="transcribe-bar"
            style={{
              width: `${Math.round(fraction * 100)}%`, height: '100%',
              background: 'var(--accent)', transition: 'width 300ms linear',
            }}
          />
        </div>
      )}

      <div style={{
        display: 'flex', gap: 12, fontSize: 10, color: 'var(--text-muted)',
        fontFamily: 'var(--font-mono)',
      }}>
        {/* The clock never stops, whatever the sidecar is doing — it is the
            proof of life a frozen percentage cannot give. */}
        <span data-testid="transcribe-elapsed">{t('recorder.elapsed')} {timecode(elapsed)}</span>
        <span>{timecode(job.doneMs)}{job.totalMs != null ? ` / ${timecode(job.totalMs)}` : ''}</span>
        {/* 🎭 No estimate until the rate means something. "—" is honest. */}
        <span style={{ marginLeft: 'auto' }}>{t('recorder.remaining')} {formatEta(eta)}</span>
      </div>

      {/* ── What is being heard, right now ───────────────────────────────
          🚨 A TAIL, never the document. It is bounded, it is in the order
          the WORK produced it, and NOTHING here is on disk: a cancel takes
          all of it, which is exactly what the cancel message promises. */}
      {tail.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div
            ref={tailRef}
            data-testid="transcribe-tail"
            style={{
              maxHeight: 132, overflowY: 'auto', display: 'flex',
              flexDirection: 'column', gap: 3, fontSize: 11, lineHeight: 1.45,
              color: 'var(--text-secondary)',
            }}
          >
            {tail.map(line => (
              <div key={`${line.track}:${line.startMs}`} className="rec-tail-line" style={{ display: 'flex', gap: 6 }}>
                <span style={{
                  fontFamily: 'var(--font-mono)', fontSize: 9, flexShrink: 0,
                  color: 'var(--text-muted)', paddingTop: 2,
                }}>
                  {timecode(line.startMs)}
                </span>
                <span>{line.text}</span>
              </div>
            ))}
          </div>
          {/* 🚨 Said only where it is true: one track has no order to
              explain, and a caveat about a situation the person is not in
              is noise on the one screen they are watching. */}
          {multiTrack && (
            <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>
              {t('recorder.liveTailOrder')}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** The transcribe button, and the model when there is a choice. */
function TranscribeRow({ r, session, chosen, models, pickModel, transcript, t }: {
  r: UseRecorder; session: RecordingSession; chosen: string; models: string[]; pickModel: (id: string) => void;
  transcript: RecordingTranscript | null; t: T;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <button
        type="button"
        data-testid="transcribe-button"
        onClick={() => void r.transcribe(session.id, chosen)}
        /* 🚨 Hairline at rest, like the REC button two panels up — in this
           app a filled control means something IS HAPPENING, and `--accent`
           is already spoken for twice on this screen: the progress bar and
           the search highlight. A button that wears the colour of work in
           progress before it has done any is the interface shouting. */
        style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8,
          cursor: 'pointer', border: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)', color: 'var(--text-primary)',
          fontWeight: 600, fontSize: 12,
        }}
      >
        <FileText size={13} strokeWidth={1.6} />
        {t(transcript ? 'recorder.retranscribe' : 'recorder.transcribe')}
      </button>
      {/* One model, no chooser: a select with a single option is furniture. */}
      {models.length > 1 && (
        <select
          value={chosen}
          aria-label={t('recorder.model')}
          onChange={(e) => pickModel(e.target.value)}
          style={{
            fontSize: 11, padding: '4px 6px', borderRadius: 6,
            background: 'var(--bg-surface)', color: 'var(--text-secondary)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          {models.map(id => <option key={id} value={id}>{modelLabel(id)}</option>)}
        </select>
      )}
      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{t('recorder.localOnly')}</span>
    </div>
  );
}

/** The whole recording, playable; or why it is not, while another one records. */
function ListenLine({ r, session, onBeforePlay, t }: {
  r: UseRecorder; session: RecordingSession; onBeforePlay: () => void; t: T;
}) {
  return (
    <>
    {r.active === null && playableTracks(session.tracks).length > 0 && (
      <SessionPlayerBar session={session} onBeforePlay={onBeforePlay} />
    )}
    {/* Another recording runs: the other side is captured from the
        speakers, so whatever plays now would be recorded as the other
        person (doc 112 §15.4). Said, so the missing player is not a mystery. */}
    {r.active !== null && r.active.id !== session.id && playableTracks(session.tracks).length > 0 && (
      <div className="rec-line" data-testid="listen-blocked">{t('recorder.player.blockedWhileRecording')}</div>
    )}
    </>
  );
}

/** The state band: exactly one of these is true. */
function StateBand({
  job, jobIsOurs, r, session, hasAudio, models, chosen, pickModel, transcript, labels, fraction, tail, tailRef, elapsed, eta, multiTrack, t,
}: {
  job: Job | null; jobIsOurs: boolean; r: UseRecorder; session: RecordingSession; hasAudio: boolean; models: string[];
  chosen: string; pickModel: (id: string) => void; transcript: RecordingTranscript | null; labels: Labels;
  fraction: number | null; tail: Job['tail']; tailRef: MutableRefObject<HTMLDivElement | null>;
  elapsed: number | null; eta: number | null; multiTrack: boolean; t: T;
}) {
  return (
    jobIsOurs && job ? (
      <TranscribeProgress
        job={job} labels={labels} r={r} fraction={fraction} tail={tail} tailRef={tailRef}
        elapsed={elapsed} eta={eta} multiTrack={multiTrack} t={t}
      />
    ) : job ? (
      <Band icon="wait">{t('recorder.transcribingOther')}</Band>
    ) : r.active?.id === session.id ? (
      /* 🚨 The recording in flight has open files whose headers still say
         zero: transcribing it would write the first minutes of a meeting
         that is still going, as THE transcript of that session. Main refuses
         it (IS_RECORDING); this is the same refusal said before the click. */
      <Band icon="wait">{t('recorder.stillRecording')}</Band>
    ) : !hasAudio ? (
      /* The WAV copy was deleted and the words kept (doc 112 §14): there is
         nothing left to transcribe, and offering the button would only earn
         a NO_AUDIO from main. */
      <Band icon="wait">{t('recorder.ui.audioRemovedBand')}</Band>
    ) : r.readiness === null ? (
      <Band icon="wait">{t('recorder.engineChecking')}</Band>
    ) : !r.readiness.engineReady ? (
      <Band icon="warn">
        {t('recorder.engineMissing')}
        <span style={{ color: 'var(--text-muted)' }}> {t('recorder.engineWhere')}</span>
      </Band>
    ) : models.length === 0 ? (
      <Band icon="warn">
        {t('recorder.modelMissing')}
        <span style={{ color: 'var(--text-muted)' }}> {t('recorder.engineWhere')}</span>
      </Band>
    ) : (
      <TranscribeRow r={r} session={session} chosen={chosen} models={models} pickModel={pickModel} transcript={transcript} t={t} />
    )
  );
}

function ErrorLines({ transcribeError, playerError, readError, saved, t }: {
  transcribeError: string | null; playerError: string | null; readError: string | null; saved: string | null; t: T;
}) {
  return (
    <>

      {/* The reason the last job produced nothing. A cancel says what a cancel
          cost — that nothing was written — because a half-transcribed
          conversation would read as a conversation with a silent participant. */}
      {transcribeError && (
        <div style={{ fontSize: 11, color: 'var(--accent-danger)' }} data-testid="transcribe-error">
          {transcribeError === 'CANCELLED' ? t('recorder.cancelled')
            /* Reachable by a race: pressing Transcribe in the instant a
               recording starts. The refusal has a sentence, so it must not
               arrive here as a raw code. */
            : transcribeError === 'IS_RECORDING' ? t('recorder.stillRecording')
            : <>{t('recorder.transcribeFailed')} <code>{transcribeError}</code></>}
        </div>
      )}
      {playerError && (
        <div style={{ fontSize: 11, color: 'var(--accent-danger)' }}>
          {t('recorder.excerptFailed')} <code>{playerError}</code>
        </div>
      )}
      {readError && (
        <div style={{ fontSize: 11, color: 'var(--accent-danger)' }}>
          <code>{readError}</code>
        </div>
      )}
      {saved && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {t('recorder.exported')} <code>{saved}</code>
        </div>
      )}
    </>
  );
}

/** Search, copy, export, the summary page, the follow-up and the recap mail. */
function ThreadTools({
  query, setQuery, copied, copy, exportMd, setSummaryOpen, modelText, session, followUpOwner, trackLabels,
  promiseSource, lang, pendingView, setPendingView, t,
}: ThreadToolsProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <div style={{
        flex: 1, minWidth: 120, display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px',
        borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
      }}>
        <Search size={12} style={{ color: 'var(--text-muted)' }} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('recorder.searchPlaceholder')}
          aria-label={t('recorder.searchPlaceholder')}
          style={{
            flex: 1, minWidth: 0, background: 'none', border: 'none', outline: 'none',
            color: 'var(--text-primary)', fontSize: 12,
          }}
        />
      </div>
      <button
        type="button"
        onClick={() => void copy()}
        title={t('recorder.copy')}
        aria-label={t('recorder.copy')}
        data-testid="copy-transcript"
        // The confirmation is an ICON, which no test can read as text —
        // and one that asserted on a '✓' passed while the button
        // confirmed a copy main had refused. The state is an attribute so
        // it can be checked at all.
        data-copied={copied ? 'yes' : 'no'}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
      >
        {copied ? <Check size={14} style={{ color: 'var(--accent)' }} /> : <Copy size={14} />}
      </button>
      <button
        type="button"
        onClick={() => void exportMd()}
        title={t('recorder.exportMd')}
        aria-label={t('recorder.exportMd')}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
      >
        <Download size={14} />
      </button>
      {/* The conversation read back as a note. A separate page, because a
          summary of a transcript is a guess about a guess and belongs
          somewhere it can be read before it is filed anywhere. */}
      <button
        type="button"
        data-testid="open-summary"
        onClick={() => setSummaryOpen(true)}
        style={{
          display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: 'pointer',
          background: 'none', border: '1px solid var(--border-subtle)', borderRadius: 6,
          padding: '3px 8px', color: 'var(--text-secondary)',
        }}
      >
        <FileText size={12} strokeWidth={1.6} /> {t('summary.open')}
      </button>
      {/* The tasks and the follow-up appointments the meeting decided:
          drafts first, written only on the human's click. */}
      <MeetingFollowUp
        modelText={modelText}
        heldAt={new Date(session.startedAt).getTime()}
        {...(session.meeting ? { meetingTitle: session.meeting.title, meetingEventId: session.meeting.eventId } : {})}
        {...(followUpOwner ? { owner: followUpOwner } : {})}
        trackLabels={trackLabels}
        source={promiseSource}
        lang={lang}
        t={t}
        hint={pendingView === 'tasks'}
        onHinted={() => setPendingView(null)}
      />
      {/* The recap mail to the participants: a draft, sent only by the person's click (doc 154 lot 8). */}
      <RecapMailButton
        sessionId={session.id}
        heldAt={new Date(session.startedAt).getTime()}
        {...(session.meeting ? { meetingTitle: session.meeting.title, meetingEventId: session.meeting.eventId } : {})}
        t={t}
      />
    </div>
  );
}

/** How many turns are shown, and the echo switch with its note. */
function TurnsBar({ shownCount, hiddenEchoes, hideEcho, setHideEcho, t }: {
  shownCount: number; hiddenEchoes: number; hideEcho: boolean; setHideEcho: (f: (v: boolean) => boolean) => void; t: T;
}) {
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
          {t('recorder.turns', { count: String(shownCount) })}
        </span>
        {/* Only offered when there is something to hide: a switch for a
            condition that is not happening is furniture. */}
        {hiddenEchoes > 0 && (
          <button
            type="button"
            data-testid="echo-toggle"
            aria-pressed={hideEcho}
            onClick={() => setHideEcho(v => !v)}
            style={{
              fontSize: 10, padding: '2px 6px', borderRadius: 5, cursor: 'pointer',
              background: 'none', border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {t(hideEcho ? 'recorder.echoShow' : 'recorder.echoHide', { count: String(hiddenEchoes) })}
          </button>
        )}
      </div>
      {/* ⚖️ Said once, above the thread, rather than on every marked line:
          it explains a whole class of lines, and it names the fix. */}
      {hiddenEchoes > 0 && (
        <div style={{ fontSize: 10, lineHeight: 1.5, color: 'var(--text-muted)' }}>
          {t('recorder.echoNote')}
        </div>
      )}
    </>
  );
}

/** The thread itself. */
function Thread({ session, shown, player, echoes, labels, r, query, t }: ThreadProps) {
  return (
    <div className="rec-tp-thread" style={{ flex: 1, overflowY: 'auto', minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* The line under the whole-recording playhead lights up. */}
      <PlayheadFollower sessionId={session.id} />
      {shown.length === 0 ? (
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('recorder.noMatch')}</div>
      ) : shown.map(({ turn, i }) => (
        <TurnRow
          key={`${turn.track}-${turn.startMs}-${i}`}
          turn={turn} i={i} player={player} echoes={echoes} labels={labels} r={r} session={session} query={query} t={t}
        />
      ))}
    </div>
  );
}

/** One turn of the thread: who, when, the marks, the excerpt, the words. */
function TurnRow({ turn, i, player, echoes, labels, r, session, query, t }: {
  turn: ThreadTurn; i: number; player: ExcerptPlayerState; echoes: Set<number>; labels: Labels;
  r: UseRecorder; session: RecordingSession; query: string; t: T;
}) {
  const playing = player.playingAt === turn.startMs;
  const loading = player.loadingAt === turn.startMs;
  const mine = turn.track === 'me';
  const isEcho = echoes.has(i);
  /* A long turn shows its RANGE: with only its start, a paragraph
     covering fifteen seconds reads as if it all happened at that
     instant — which is what made "you" look like it spoke before
     "them" on the first real recording. */
  const spans = turn.endMs - turn.startMs >= 5_000;
  return (
    <div
      data-testid={`turn-${turn.track}-${turn.startMs}`}
      className="rec-turn"
      data-turn-start={turn.startMs}
      data-turn-end={turn.endMs}
      style={{ display: 'flex', flexDirection: 'column', gap: 3 }}
    >
      <div className="rec-turn-meta" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10 }}>
        <span style={{
          // The speaker is told apart by colour before it is read —
          // the two tracks are the whole point of the recorder.
          color: isEcho ? 'var(--text-muted)'
            : mine ? 'var(--accent)' : 'var(--text-secondary)',
          fontWeight: 600,
        }}>
          {labels[turn.track]}
        </span>
        {/* 🚨 Only the two verdicts worth a mark are drawn. 'other'
            gets NOTHING: on an imported recording almost every line
            is somebody else, and a badge on each one would be a
            wall of noise saying what the absence of a badge already
            says. Nothing at all is also what an unmeasured line
            shows, which is the honest overlap — neither claims the
            owner spoke. */}
        {(turn.speaker === 'owner' || turn.speaker === 'near') && (
          <span
            data-testid={`speaker-${turn.speaker}`}
            title={turn.speaker === 'owner'
              ? t('recorder.speakerOwnerWhy') : t('recorder.speakerNearWhy')}
            style={{
              fontSize: 9, padding: '1px 5px', borderRadius: 4,
              border: '1px solid var(--border-subtle)',
              color: turn.speaker === 'owner' ? 'var(--accent)' : 'var(--text-muted)',
            }}
          >
            {turn.speaker === 'owner'
              ? t('recorder.speakerOwner') : t('recorder.speakerNear')}
          </span>
        )}
        {/* The timecode is a door into the whole recording: the
            player starts here and keeps going. Plain text once the
            audio is gone. */}
        {r.active === null && playableTracks(session.tracks).length > 0 ? (
          <button
            type="button"
            className="rec-timecode"
            data-testid={`seek-${turn.startMs}`}
            title={t('recorder.player.fromHere')}
            aria-label={`${t('recorder.player.fromHere')} ${timecode(turn.startMs)}`}
            onClick={() => { player.stop(); playSessionFrom(session, turn.startMs); }}
          >
            {timecode(turn.startMs)}{spans ? ` → ${timecode(turn.endMs)}` : ''}
          </button>
        ) : (
          <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
            {timecode(turn.startMs)}{spans ? ` → ${timecode(turn.endMs)}` : ''}
          </span>
        )}
        {/* 🚨 Marked, never removed: the person has to be able to
            disagree with the guess, and a line taken off the screen
            cannot be disagreed with. */}
        {isEcho && (
          <span
            data-testid={`echo-${turn.startMs}`}
            style={{
              fontSize: 9, padding: '1px 5px', borderRadius: 4,
              border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
            }}
          >
            {t('recorder.echoBadge')}
          </span>
        )}
        {/* No button for a track whose audio is gone (doc 112 §14):
            a play control that can only fail is a dead control. */}
        {r.active === null && session.tracks?.[turn.track] && (
          <ExcerptButton turn={turn} playing={playing} loading={loading} player={player} t={t} />
        )}
      </div>
      <div className="rec-turn-text" style={{
        fontSize: 12, lineHeight: 1.55, color: 'var(--text-primary)',
        // A reading column. Maximised, the window is wide enough for
        // 200-character lines, and the eye loses the start of the
        // next one — every publication caps this for the same reason.
        maxWidth: '72ch',
        borderLeft: `2px solid ${isEcho ? 'var(--border-subtle)'
          : mine ? 'var(--accent)' : 'var(--border-subtle)'}`,
        opacity: isEcho ? 0.6 : 1,
        paddingLeft: 8, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
      }}>
        {/* Marked from a SPLIT of the text, never from markup built
            out of it: this is somebody's speech, not a template. */}
        {highlight(turn.text, query).map((part, i) => (
          <span
            key={i}
            style={part.hit
              ? { background: 'var(--accent)', color: 'var(--bg-void)', borderRadius: 2 }
              : undefined}
          >
            {part.text}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Plays the line alone; the whole recording pauses for it. */
function ExcerptButton({ turn, playing, loading, player, t }: {
  turn: ThreadTurn; playing: boolean; loading: boolean; player: ExcerptPlayerState; t: T;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        if (playing) { player.stop(); return; }
        // One sound at a time: the whole recording PAUSES for the
        // line, so its ▶ resumes where the person was.
        pauseSessionPlayer();
        player.play(turn.track, turn.startMs, turn.endMs);
      }}
      title={t(playing ? 'recorder.stopExcerpt' : 'recorder.playExcerpt')}
      aria-label={t(playing ? 'recorder.stopExcerpt' : 'recorder.playExcerpt')}
      style={{
        background: 'none', border: 'none', cursor: 'pointer', padding: 0,
        color: playing ? 'var(--accent)' : 'var(--text-muted)', display: 'flex',
      }}
    >
      {loading ? <Loader2 size={11} /> : playing ? <Pause size={11} /> : <Play size={11} />}
    </button>
  );
}

/** The transcript: loading, unreadable, none, empty, or the thread. */
function ResultView({
  result, readError, transcript, turnCount, query, setQuery, copied, copy, exportMd, setSummaryOpen, modelText, session,
  followUpOwner, trackLabels, promiseSource, lang, pendingView, setPendingView, shown, hiddenEchoes, hideEcho, setHideEcho,
  player, echoes, labels, r, t,
}: ThreadToolsProps & Omit<ThreadProps, 'query' | 't'> & {
  result: TranscriptResult | null; readError: string | null; transcript: RecordingTranscript | null; turnCount: number;
  hiddenEchoes: number; hideEcho: boolean; setHideEcho: (f: (v: boolean) => boolean) => void;
}) {
  return (
    result === null && !readError ? (
      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('recorder.transcriptLoading')}</div>
    ) : result?.state === 'unreadable' ? (
      <Band icon="warn">{t('recorder.transcriptUnreadable')}</Band>
    ) : result?.state === 'none' ? (
      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('recorder.transcriptNone')}</div>
    ) : transcript && turnCount === 0 ? (
      /* 🎭 A transcript that ran and found nothing is a RESULT. An empty
         panel here would read as a feature that did not work. */
      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('recorder.transcriptEmpty')}</div>
    ) : transcript ? (
      <>
        <ThreadTools
          query={query} setQuery={setQuery} copied={copied} copy={copy} exportMd={exportMd} setSummaryOpen={setSummaryOpen}
          modelText={modelText} session={session} followUpOwner={followUpOwner} trackLabels={trackLabels}
          promiseSource={promiseSource} lang={lang} pendingView={pendingView} setPendingView={setPendingView} t={t}
        />

        <TurnsBar shownCount={shown.length} hiddenEchoes={hiddenEchoes} hideEcho={hideEcho} setHideEcho={setHideEcho} t={t} />

        <Thread session={session} shown={shown} player={player} echoes={echoes} labels={labels} r={r} query={query} t={t} />
      </>
    ) : null
  );
}

export default function TranscriptPanel({ session, r, onBack, initialView = 'thread' }: Props) {
  const { t, lang } = useI18n();
  /** null = still reading. Rule 11: loading is a state, not the absence of one. */
  const [result, setResult] = useState<TranscriptResult | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [hideEcho, setHideEcho] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [modelId, setModelId] = useState<string>(() => {
    try { return localStorage.getItem(MODEL_KEY) ?? ''; } catch { return ''; }
  });
  const alive = useRef(true);
  const tailRef = useRef<HTMLDivElement | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  /**
   * The view a press from afar asked for and not reached yet. Both need the
   * thread (the summary reads it, the tasks button only exists beside it), so
   * it waits for the transcript, then is spent once; a recording with no
   * thread to show drops it, so a transcription finished later does not jump
   * to a page nobody asked for any more.
   */
  const [pendingView, setPendingView] = useState<FarOpenTarget | null>(initialView === 'thread' ? null : initialView);
  const [renaming, setRenaming] = useState(false);
  const player = useExcerptPlayer(session.id);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  /** Re-read on a new session AND on every finished job (`transcribedAt`). */
  useEffect(function readTranscriptOnSessionOrJob() {
    let current = true;
    setResult(null);
    setReadError(null);
    void window.mnemo.recorder.transcript(session.id).then((res) => {
      if (!current || !alive.current) return;
      if (res.success && res.data) setResult(res.data);
      else setReadError(res.error ?? 'TRANSCRIPT_UNREADABLE');
    });
    return () => { current = false; };
  }, [session.id, r.transcribedAt]);

  const job = r.transcribing;
  const jobIsOurs = job?.sessionId === session.id;
  /**
   * The live tail, only ever OUR job's.
   *
   * 🎭 Redundant BY CONSTRUCTION today — the tail is drawn inside the
   * `jobIsOurs` branch, so another session's words cannot reach the screen
   * either way, and a mutant that drops this guard survives. Kept because the
   * scroll effect below reads it OUTSIDE that branch, and because the day
   * somebody renders the tail somewhere else this is the line that was already
   * right.
   */
  const tail = jobIsOurs ? (job?.tail ?? []) : [];
  const last = tail.length > 0 ? tail[tail.length - 1] : null;
  /** Only a session with more than one track has an order worth explaining. */
  const multiTrack = Object.keys(session.tracks ?? {}).length > 1;
  /** The WAV copy is still on disk (doc 112 §14): deleting it empties `tracks`. */
  const hasAudio = Object.keys(session.tracks ?? {}).length > 0;

  // Follow the words down. 🪤 Keyed on the LAST line rather than on the array:
  // every tick ships a whole new array, so a dependency on it would re-run on
  // ticks that carried no words at all — including while somebody is reading
  // back up the tail.
  useEffect(() => {
    const el = tailRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last?.track, last?.startMs]);

  /**
   * A clock only while something is counting (rule 13's sibling for timers).
   *
   * 🪤 Keyed on WHETHER a job exists, never on the job OBJECT. Main sends a
   * fresh snapshot on every segment, so depending on `job` re-ran this effect
   * several times a second: each run cleared the interval and started a new
   * one, which therefore never reached its first tick. The counter froze for
   * exactly as long as the transcription was producing segments — and this
   * counter is the one thing here that is supposed to be impossible to fake.
   * The test missed it because no events arrive during a test.
   */
  const counting = job !== null;
  useEffect(() => {
    if (!counting) return;
    const h = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(h);
  }, [counting]);

  const transcript = result?.state === 'ok' ? result.transcript : null;
  /**
   * The thread, carrying what the screen has worked out about it.
   *
   * 🚨 Built by `threadOf`, the same chain main uses when it files this
   * transcript into a vault (doc 112 §13): one assembly, so the export and the
   * filed copy cannot disagree. Echoes are decided on the WHOLE thread, before
   * the search filters it, and the verdict travels WITH the turn because the
   * summary reads slices of this list — an index would land on somebody
   * else's sentence once a stretch is cut out.
   */
  const thread = useMemo<ThreadTurn[]>(
    () => (transcript ? threadOf(transcript.lines) : []),
    [transcript],
  );
  const turns = thread;

  const hasThread = !!transcript && turns.length > 0;
  useEffect(function openThePendingView() {
    if (pendingView === null || result === null) return;
    if (pendingView === 'summary' && hasThread) setSummaryOpen(true);
    // 'tasks' is spent by the follow-up button once it has lit itself up.
    if (pendingView === 'summary' || !hasThread) setPendingView(null);
  }, [pendingView, result, hasThread]);
  /** Which turns are the speakers coming back into the microphone, by index. */
  const echoes = useMemo(
    () => new Set(thread.flatMap((turn, i) => (turn.echo ? [i] : []))),
    [thread],
  );
  /** The voice names the copy and the export print: the summary's own. */
  const voices = useMemo<VoiceLabels>(
    () => ({ owner: t('summary.voiceOwner'), other: t('summary.voiceOther') }),
    [t],
  );
  /**
   * 🪤 A SET, not `matched.includes(turn)`.
   *
   * The filter below runs once per turn, and `includes` scans the whole match
   * list each time: quadratic, re-run on every keystroke in the search box.
   * Two hours of speech is around 500 turns, so a single keypress was a
   * quarter of a million comparisons — invisible on the 35-second recordings
   * this was built against, and exactly the shape of "why is the CPU busy".
   */
  const matched = useMemo(() => new Set(matchTurns(turns, query)), [turns, query]);
  /** Kept as pairs so a hidden turn cannot shift what `echoes` indexes. */
  const shown = useMemo(
    () => turns
      .map((turn, i) => ({ turn, i }))
      .filter(({ turn, i }) => matched.has(turn) && !(hideEcho && echoes.has(i))),
    [turns, matched, echoes, hideEcho],
  );
  const hiddenEchoes = useMemo(
    () => turns.filter((turn, i) => matched.has(turn) && echoes.has(i)).length,
    [turns, matched, echoes],
  );
  const labels = useMemo(
    () => ({
      me: t('recorder.trackMe'),
      them: t('recorder.trackThem'),
      // 🎭 An imported file has no side. "Audio" names the track without
      // claiming who is speaking on it — calling it "You" would put somebody
      // else's voice memo under the human's name.
      solo: t('recorder.trackSolo'),
    }),
    [t],
  );
  const title = session.label || formatStartedAt(session.startedAt, lang);
  /**
   * How the owner reads in that text, so a promise can be given a direction
   * (doc 154 lot 2). Absent when no line is theirs: the model is then asked
   * for no promise.
   */
  const followUpOwner = useMemo(() => ownerMarksFor(thread, labels, voices), [thread, labels, voices]);
  /** Every label a line can carry, voice verdicts included: never a person's name. */
  const trackLabels = useMemo(() => speakerLabelsOf(labels, voices), [labels, voices]);
  /** Where a promise read from this conversation was heard: this recording, its day, its title. */
  const promiseSource = useMemo(
    () => promiseSourceOf(session.id, session.startedAt, session.label, session.meeting),
    [session.id, session.startedAt, session.label, session.meeting],
  );
  /** The thread as the after-meeting chain reads it: every line attributed (doc 153 §5). */
  const modelText = useMemo(() => toModelText(thread, labels, { voices, echoLabel: ECHO_MARK }), [thread, labels, voices]);

  /**
   * Which models this machine can actually run.
   *
   * 🎭 `readiness === null` is "not asked yet" and must never render as "you
   * have nothing": it is the state a widget is in for its first few hundred
   * milliseconds, and a sentence telling someone to go and install an engine
   * they already have is worse than saying nothing.
   */
  const models = r.readiness?.models ?? [];
  const chosen = models.includes(modelId) ? modelId : (models[0] ?? '');

  const pickModel = useCallback((id: string) => {
    setModelId(id);
    try { localStorage.setItem(MODEL_KEY, id); } catch { /* private mode */ }
  }, []);

  const copy = useCallback(async function copyImpl() {
    const res = await window.mnemo.dialog.copyText(toPlainText(thread, labels, { voices, echoLabel: ECHO_MARK }));
    if (!alive.current) return;
    // 🎭 The tick is shown only if main REPORTED the copy. A confirmation for
    // a clipboard write that failed is the interface lying about the one thing
    // the person cannot check without leaving.
    if (res.success) {
      setCopied(true);
      window.setTimeout(() => { if (alive.current) setCopied(false); }, 2000);
    }
  }, [thread, labels, voices]);

  const exportMd = useCallback(async function exportMdImpl() {
    const path = await window.mnemo.dialog.showSaveDialog({
      defaultPath: `${title.replace(/[\\/:*?"<>|]/g, '-')}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    // Cancelling the picker is an answer, not a failure: nothing is said.
    if (!path || !alive.current) return;
    const res = await window.mnemo.dialog.writeFile(path, threadMarkdown(thread, labels, title, voices));
    if (!alive.current) return;
    setSaved(res.success ? path : null);
    if (!res.success) setReadError(res.error ?? 'EXPORT_FAILED');
  }, [thread, labels, title, voices]);

  const { fraction, eta, elapsed } = clocksOf(jobIsOurs ? job : null, now);

  // 🚨 The summary REPLACES this view rather than sitting beside it: a note
  // that has to be read before it is filed does not compete with the thread it
  // came from.
  if (summaryOpen) {
    return (
      <SummaryPanel
        // The draft it restores is read once, on mount: the key makes that a
        // structural guarantee rather than a fact about how this screen is
        // reached today.
        key={session.id}
        sessionId={session.id}
        turns={thread}
        labels={labels}
        title={title}
        onBack={() => setSummaryOpen(false)}
      />
    );
  }

  return (
    // `rec-tp`: a wide window lays this out in two columns (recorderCss, doc
    // 112 §17): everything below on the left, the thread alone on the right.
    <div className="rec-tp" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 10 }}>

      {/* ── Which recording this is ─────────────────────────────────────── */}
      <Header
        session={session} r={r} title={title} transcript={transcript} renaming={renaming} setRenaming={setRenaming}
        lang={lang} onBack={onBack} t={t}
      />

      {/* ── The whole recording, playable before, during and after the
          transcription. No bar once the audio was removed (doc 112 §14):
          a play control that can only fail is a dead control. ─────────── */}
      <ListenLine r={r} session={session} onBeforePlay={player.stop} t={t} />

      {/* ── The state band: exactly one of these is true ─────────────────── */}
      <StateBand
        job={job} jobIsOurs={jobIsOurs} r={r} session={session} hasAudio={hasAudio} models={models} chosen={chosen}
        pickModel={pickModel} transcript={transcript} labels={labels} fraction={fraction} tail={tail} tailRef={tailRef}
        elapsed={elapsed} eta={eta} multiTrack={multiTrack} t={t}
      />

      <ErrorLines transcribeError={r.transcribeError} playerError={player.error} readError={readError} saved={saved} t={t} />

      {/* ── The transcript ───────────────────────────────────────────────── */}
      <ResultView
        result={result} readError={readError} transcript={transcript} turnCount={turns.length}
        query={query} setQuery={setQuery} copied={copied} copy={copy} exportMd={exportMd} setSummaryOpen={setSummaryOpen}
        modelText={modelText} session={session} followUpOwner={followUpOwner} trackLabels={trackLabels}
        promiseSource={promiseSource} lang={lang} pendingView={pendingView} setPendingView={setPendingView}
        shown={shown} hiddenEchoes={hiddenEchoes} hideEcho={hideEcho} setHideEcho={setHideEcho}
        player={player} echoes={echoes} labels={labels} r={r} t={t}
      />
    </div>
  );
}

/** One sentence with an icon that says whether it is a wait or a problem. */
function Band({ icon, children }: { icon: 'wait' | 'warn'; children: React.ReactNode }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 11, lineHeight: 1.5,
      color: icon === 'warn' ? 'var(--accent-danger)' : 'var(--text-muted)',
    }}>
      {icon === 'warn' ? <AlertTriangle size={12} style={{ flexShrink: 0, marginTop: 2 }} />
        : <Loader2 size={12} style={{ flexShrink: 0, marginTop: 2 }} />}
      <span>{children}</span>
    </div>
  );
}
