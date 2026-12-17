// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceAssistant — a real, hands-free conversational agent (infinity logo).
 *
 * Flow: open → spoken greeting → listen (VAD auto-stop) → interpret → run an app
 * action OR answer via the model → speak → listen again … a continuous dialogue
 * with memory + personality, until the user says goodbye or closes it.
 */
import { useThemeHex } from '../../../theme/useThemeHex';
import { readCommandsMode, resolveCommands } from '../../../lib/harnessPrefs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import InfinityLoader from '../InfinityLoader';
import { useTextToSpeech, type SpeechStream } from '../../widgets/chat/useTextToSpeech';
import { useConversationListen, micProvedDead, type ListenError, type ListenLevel } from './useConversationListen';
import { warmLocalIfConfigured } from '../../widgets/chat/useTextToSpeech';
import { readVoiceEngine } from '../../widgets/chat/localTtsEngines';
import { sttTimeoutStep } from '../../widgets/chat/sttCeiling';
import { TurnPipeline } from './TurnPipeline';
import { readSttModel, sttHasWarmProcess } from '../../widgets/chat/sttModels';
import { useBargeIn, readBargeIn, type BargeInFailure } from './useBargeIn';
import { OrbFace } from './OrbFace';
import { OrbSkin } from './OrbSkin';
import { useOrbFace } from './orbFaceConfig';
import { detectMood, type OrbMood } from './voiceMood';
import { noteUserWords } from '../../../lib/userVoice';
import { interpretVoice, closingIntent, type VoiceActionItem } from './voiceCommands';
import { announceRun, followedRun, startRefusal, RUN_POLL_MS, type FollowedRun, type ProducedFile } from './hermesVoiceTurn';
import { requestCaptureFlow } from '../../canvas/captureDoorEvent';
import { addTaskChecked } from '../../widgets/todo/todoActions';
import { loadTodos, readTodos, readTodoState } from '../../widgets/todo/todoStore';
import { listOf } from '../../widgets/todo/todoShared';
import { loadAgenda, readAgenda, readAgendaState } from '../../widgets/agenda/agendaStore';
import { buildDayContext } from '../../widgets/chat/dayContext';
import { launchAppById } from '../../widgets/launchApp';
import { useIntentCatalogue } from '../../../hooks/useIntentCatalogue';
import { useAssistantName } from '../../../hooks/useAssistantName';
import { AssistantConfirmCard, type AssistantOutcome } from '../assistant/AssistantConfirmCard';
import { requestWindowOp, windowOpRefusalKey } from '../../../lib/keybindings';
import { useTaughtCommands } from '../../../lib/routines';
import { startRoutine, startSentence } from '../../../lib/routineRun';
import { beginThinking } from '../../../lib/assistantThinking';
import { toBase64Utf8 } from '../../../lib/utf8Base64';
import { spokenTaskTarget, spokenTaskAdded } from './voiceTaskTarget';
import { wantsSpeakerClip, speakerCheckLine } from './speakerObservation';
import { previousUserLine, voiceRetrievalFields } from './voiceRetrieval';
import { buildSpokenRequest, spokenUserName, type SpokenTurnInputs } from './spokenRequest';
import { dayRouteText, openOrbQuestion } from './orbQuestion';
import { classifyVoiceRoute } from './voiceComplexity';
import { foldLetters } from './endOfSentence';
import { spokenWeather, weatherErrorLine } from './voiceWeather';
import { WeatherCard, type WeatherCardState } from './WeatherCard';
import { StarterChips } from './StarterChips';
import { starterChips, withPendingStarter, type StarterChip } from '../../../lib/starterChips';
import { takeSentence, isMeaningful, stripRolePrefix, EXIT_RE } from './voiceTurnText';
import { readOrbFreeTone, useCompactVoiceRef, useModelIdentityRef } from './orbTone';
import { readOrbOpenMind } from './orbMind';
import { openMindActive } from './orbMindModel';
import { readThinkingMode } from '../../widgets/chat/retrievalPrefs';
import { splitThinking } from '../../widgets/chat/thinkingBlocks';
import { speakingLens } from '../../widgets/chat/avatarVoice';
import { claimVoiceSession, releaseVoiceSession, onVoiceTakeover } from './voiceSession';
import { OrbTurnSink } from './OrbTurnSink';
import { driveCandidate, noteDriveVoice, notePendingDetail, noteRecentGestures, openAppVocabulary } from './orbDriveRoute';
import { againFromSentence, answerGuide, offerDecision, offerOnOpen, refreshUserTrees, resetGuide } from './guidedDoors';
import { actGuide, openGuideSettings } from './guideTurn';
import { correctForApp, PRODUCT_NAMES, vocabularyOf } from './transcriptFix';
import { correctTranscript, LEARN_AFTER, markUsed, noteRepair, readLearned, repairOf, writeLearned, type Heard } from './transcriptLearn';
import { correctionRefusalLine, driveLogLine, driveOutcome, ORB_DRIVE_CEILING_MS, type DriveReply } from './orbDriveTurn';
import { OrbNetWarm } from './OrbNetWarm';
import { OrbPresence } from './OrbPresence';
import { presencePhaseOf } from './orbPresencePhase';
import { OrbIsland } from './OrbIsland';
import { OrbCardPause } from './OrbCardPause';
import { OrbAuraLayer } from './OrbAuraLayer';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { interpretReadiness } from '../../widgets/chat/intelligenceReadiness';
import { orbAudioActive, orbAudioIdle } from '../../../lib/orbAudioState';
import { getDevFlag, DEV_FLAG_VOICE_THINKING_AB } from '../../../lib/devMode';
import { isFloatingOrbWindow } from '../../../lib/shellWindow';
import { emitOrb, endOrbSim, orbClosed, orbSilent, orbSimulated, setOrbQuiet, silentSpeechStream, ORB_DRAIN_EVENT, ORB_ROUTED_EVENT, ORB_SAID_EVENT } from './orbSimState';
import OrbTypedField from './OrbTypedField';
import { useOrbIslandStatus } from './useOrbIslandStatus';
import { trackWarmup, waitForWarmup } from '../../../lib/voiceTurnStatus';
import { sttEngineName } from './voiceEngineNames';
import OrbLanguageNotice from './OrbLanguageNotice';
import OrbConsentModal from './OrbConsentModal';
import { orbConsentDue } from './orbConsentModel';
import { useOrbConsent } from './useOrbConsent';
import { noteOrbTurn, settleOrbTurn } from '../../../lib/orbReviewLive';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';
import { CreditPacks } from '../../widgets/wallet/CreditPacks';

/** How long the cause of a refused turn may be looked for: the orb is silent meanwhile. */
const REFUSAL_PROBE_MS = 3_000;

interface VoiceAssistantProps {
  open: boolean;
  onClose: () => void;
  lang: string | undefined;
  widgets: VoiceActionItem[];
  /** Runs an action id. `open: true` = a widget must be OPEN afterwards, never
   *  toggled (VoiceActionDetail): « ouvre mon agenda » on an open agenda used
   *  to close it here while the orb said « Agenda » (verifier pass,
   *  2026-09-25). A system command ('cmd.*') ignores the flag. `besideOrb`:
   *  the window lands beside an orb drawn over the board, never under her
   *  (doc 159 §7). */
  onAction: (id: string, opts?: { open?: boolean; besideOrb?: boolean }) => void;
  /**
   * Where the conversation is drawn.
   *
   * `overlay` (default) is the fullscreen one behind the infinity logo: it
   * hides the app root while it runs, which is what makes it cheap on the GPU
   * and also what makes it a place you GO.
   *
   * `inline` renders the same conversation inside whatever box the host gives
   * it, hides nothing, and blocks nothing — the canvas stays yours while you
   * talk. Same engine, same turn machinery; only the frame differs.
   */
  variant?: 'overlay' | 'inline';
  /** Inline only: the orb's diameter, so it fits the host's box. */
  orbSize?: number;
  /** Distinguishes this session from the other one for the takeover rule. */
  sessionId?: string;
  /**
   * Inline only: every turn of the conversation, as it is recorded — what the
   * human said, and what she answered or did. A host that passes it OWNS the
   * transcript (the chat writes it as messages), so the session stops drawing
   * the words itself and keeps only the orb and its status.
   */
  onTurn?: (turn: VoiceTurn) => void;
  /**
   * Every turn, as `onTurn` gets it, for a host that RECORDS the conversation
   * without drawing it (the pinned orb writes it to the conversation store).
   * Unlike `onTurn` it takes nothing away: the session still draws its words.
   */
  onRecord?: (turn: VoiceTurn) => void;
  /**
   * Inline only: the session sits as one row on top of a window that shows
   * something else (the chat, zoomed in). Same session, same engine; only a
   * small orb, the status and the way out are drawn.
   */
  compact?: boolean;
  /**
   * Inline only: the orb and its light, not a word (the pinned orb « orb only »,
   * doc 156 §6). What waits on a click (the card « <name> va faire : … ») or an
   * error the colour alone cannot explain brings the words back for as long as
   * it lasts, and `onNeedsWords` tells the host so it can make room for them.
   */
  bare?: boolean;
  onNeedsWords?: (needs: boolean) => void;
  /**
   * Inline only (doc 159 C): a field to type a sentence, sent down the same path
   * as a spoken one. Its words come with it: a bare session that shows a field
   * shows the conversation too, since a typed question answered in a colour
   * alone is an answer nobody can read.
   */
  typedField?: boolean;
  /** Inline only (doc 159 C): typed before the session opened, it is the first turn instead of a listen. */
  firstUtterance?: string;
  /**
   * No speech engine on this machine (doc 159 C): the microphone is never
   * opened, so no turn ends on « no transcription engine », and the field is
   * the way in.
   */
  micOff?: boolean;
}

/**
 * Tells the host of a bare session whether its words are back. A child, so the
 * session gains no hook; gone (the session ended), the host makes no room.
 */
function NeedsWords({ needs, onChange }: { needs: boolean; onChange: (needs: boolean) => void }) {
  useEffect(() => { onChange(needs); }, [needs, onChange]);
  useEffect(() => () => onChange(false), [onChange]);
  return null;
}

/** One line of the spoken conversation, handed to the host. */
export type VoiceTurn = {
  role: 'user' | 'assistant';
  content: string;
  /**
   * An answer that was the orb DOING something (an app opened, a window
   * closed, a task added, a run handed to Hermes, the goodbye), never a reply
   * of the model, a weather report or an apology. The chat stores it on the
   * message, and a spoken conversation whose every answer carries it is a
   * history of commands rather than a conversation.
   */
  command?: true;
  /**
   * A line said only to keep the talk going (the apology for an answer that
   * never came). Stored on the message so the memory mirror leaves it out.
   */
  aside?: true;
  /**
   * The apology was a refusal for want of Mnemosyne credit: the chat that
   * holds the words draws the packs under it (chat/ChatCreditDoors).
   */
  creditBlock?: { reason: CreditRefusal };
};

/** Longest the mic waits for the voice engine to start (a cold XTTS took 78 s). */
const VOICE_WARM_WAIT_MS = 120_000;

type Phase = 'greeting' | 'listening' | 'thinking' | 'speaking' | 'idle' | 'loading';
type Turn = VoiceTurn;
type Reveal = 'replace' | 'append' | 'none';

/** Silent listens the orb chains before it waits for a tap (≈ 7 s each). */
const QUIET_RELISTENS = 2;

/** How long the orb waits for a forecast (two calls of 10 s each in main). */
const WEATHER_DEADLINE_MS = 25_000;

const MIN_SENTENCE = 14; // don't flush tiny fragments to TTS (choppy)
/**
 * …but the FIRST one may be tiny, because it is the only one the user waits for.
 *
 * Everything after it is synthesized while earlier audio plays, so its length is
 * free. The opening sentence is not: nothing is playing yet, and its synthesis
 * time is the whole of the silence between the user finishing and hearing a
 * reply. Measured on the sponsored route, retrieval costs ~260ms and the model
 * produces its ENTIRE answer in 1.2–1.9s — so what is left in that gap is this.
 *
 * At 14, "Bien sûr." (9 chars) was held back and merged into the next sentence,
 * making the user wait for two sentences to hear one.
 */
const MIN_FIRST_SENTENCE = 6;

/** A reasoning trace that ends on its closing tag, with no answer after it. */
const TRAILING_CLOSE = /<\/(think|thinking)>\s*$/i;
/** The start of a reasoning tag still arriving at the end of the stream ("<", "</thi"). */
const PARTIAL_TAG = /<\/?(?:t(?:h(?:i(?:n(?:k(?:i(?:n(?:g)?)?)?)?)?)?)?)?$/i;


export function VoiceAssistant({
  open, onClose, lang, widgets, onAction,
  variant = 'overlay', orbSize, sessionId, onTurn, onRecord, compact = false, bare = false, onNeedsWords,
  typedField = false, firstUtterance, micOff = false,
}: VoiceAssistantProps) {
  const inline = variant === 'inline';
  // Read where the session reads them (startListening, the opening), never
  // through an effect's dependencies: a change must not reopen the session.
  const micOffRef = useRef(micOff);
  micOffRef.current = micOff;
  const firstUtteranceRef = useRef(firstUtterance);
  firstUtteranceRef.current = firstUtterance;
  const compactRow = inline && compact;
  // The words live in the host when it takes them (see `onTurn`).
  const hostHoldsText = inline && !!onTurn;
  const myId = sessionId ?? variant;
  const { t } = useI18n();
  // Every window this install can open, cartridges included (field 2026-09-18:
  // « ouvre la console » — the Founders Console is a cartridge).
  const catalogue = useIntentCatalogue(lang);
  // The name the person gave their assistant (doc 123 §10): the trigger and the card use it.
  const assistantName = useAssistantName();
  // Read per listen (startListening), never a dependency: a name loading must not reopen the mic.
  const assistantNameRef = useRef(assistantName);
  assistantNameRef.current = assistantName;
  // [DOC-159 §14] Who speaks when the tone is free: kept current, read per turn.
  const modelIdentityRef = useModelIdentityRef();
  const compactVoiceRef = useCompactVoiceRef();
  // The names a garbled transcript is brought back to (doc 158 §23.3): windows, apps, the assistant, the product.
  const fixVocab = useMemo(() => vocabularyOf([
    ...widgets.map(w => w.label), ...catalogue.map(e => e.label), ...(assistantName ? [assistantName] : []), ...PRODUCT_NAMES,
  ], lang ?? 'fr'), [widgets, catalogue, assistantName, lang]);
  // A request waiting on the card « <name> va faire : … » (doc 123 §10.2).
  // `simulated`: the sentence came from the agent door (doc 149 §18), so the card always asks.
  const [assistantAsk, setAssistantAsk] = useState<{ id: number; request: string; simulated?: boolean } | null>(null);
  /** The weather card shown next to the orb's spoken weather answer. */
  const [weatherCard, setWeatherCard] = useState<WeatherCardState | null>(null);
  /** Which weather question is current: an older answer arriving late is dropped. */
  const weatherAskRef = useRef(0);
  /** A starter chip's beginning (« La météo à »), waiting for the words that finish it. */
  const pendingPrefixRef = useRef<string | null>(null);
  /** The last sentence the orb answered as a question: the one a next sentence that acts may repair (§23.4). */
  /** [doc 207] The next handleUtterance is a typed sentence or a chip, not speech. */
  const typedTurnRef = useRef(false);
  const missedRef = useRef<Heard | null>(null);
  /** The starter chips show until the first question of this opening. */
  const [asked, setAsked] = useState(false);
  /** Is the task engine installed? null = not known (the image chip hides). */
  const [tasksReady, setTasksReady] = useState<boolean | null>(null);
  // Every line said while a task is followed names that assistant: the
  // `voiceAgent.hermes.*` sentences all take {{name}} (doc 123 §10).
  const tTask = useCallback<typeof t>((key, vars) => t(key, { name: assistantName, ...vars }), [t, assistantName]);
  // The phrases the person taught in Settings › Voice: read before every list.
  // Taught commands AND enabled routines (doc 154 lot 5): one list, one matcher.
  const custom = useTaughtCommands();
  const tts = useTextToSpeech();
  // Named in main's journal when it asks for the sidecar's one stream (doc 31 §12.11).
  const listen = useConversationListen(myId);
  const bargeIn = useBargeIn();
  // The barge-in microphone did not open in this session: said once, and not
  // tried again on every sentence (a refused prompt stays refused).
  const [bargeInFailure, setBargeInFailure] = useState<BargeInFailure | null>(null);
  const bargeInFailedRef = useRef(false);
  const { face } = useOrbFace();
  const [phase, setPhase] = useState<Phase>('idle');
  const [transcript, setTranscript] = useState('');
  const [response, setResponse] = useState('');
  /** The last answer was a refusal for want of credit: the packs show under it (overlay only). */
  const [creditBlock, setCreditBlock] = useState<CreditRefusal | null>(null);
  const [error, setError] = useState<string | null>(null);
  // [DOC-184] The text accepted before the first conversation. `consentAsk`:
  // the dialog is up. `consentLater`: closed without accepting, the orb rests
  // and says why. `pendingHeardRef`: a sentence that arrived before the
  // acceptance (typed, from an agent, the first utterance), answered once it is given.
  const orbConsent = useOrbConsent();
  const [consentAsk, setConsentAsk] = useState(false);
  /** The dialog is up, read synchronously: the resume runs once, whichever of the button or the other window's acceptance comes first. */
  const consentAskRef = useRef(false);
  /** The opening is still warming the voice up: it starts the session itself once warm, the consent must not start it a second time. */
  const openingPendingRef = useRef(false);
  /** The latest resume (set where it is defined, after the early return of a closed orb). */
  const resumeRef = useRef<() => void>(() => {});
  // [DOC-184 §5] Accepted in another window (the board, while the pinned orb
  // shows the text): this one closes its dialog and starts, never asks twice.
  const consentDueNow = orbConsent.due;
  // [DOC-207 lot 4] The person's own paths, read when the orb mounts; again at
  // every opening (below), so this window follows Settings › Harness.
  useEffect(() => { void refreshUserTrees(); }, []);
  useEffect(() => {
    if (open && consentAsk && !consentDueNow) resumeRef.current();
  }, [open, consentAsk, consentDueNow]);
  const [consentLater, setConsentLater] = useState(false);
  const pendingHeardRef = useRef<string | null>(null);
  /** « Later » was pressed: the listen that follows the warm-up must not bring the dialog back. A tap does. */
  const consentLaterRef = useRef(false);
  const [impatient, setImpatient] = useState(false); // wake-up dragging on → the orb gets visibly restless
  const [mood, setMood] = useState<OrbMood>('neutral'); // face reacts to the conversation's tone
  // The sentence ended and its final text is being made (the title bar says so).
  const [transcribing, setTranscribing] = useState(false);
  const [viewMin, setViewMin] = useState(() => Math.min(window.innerWidth, window.innerHeight)); // viewport's smaller side, for the full-screen orb option

  const historyRef = useRef<Turn[]>([]);
  const onTurnRef = useRef(onTurn);
  onTurnRef.current = onTurn;
  const onRecordRef = useRef(onRecord);
  onRecordRef.current = onRecord;
  /** A turn to the host: its transcript (`onTurn`) and its record (`onRecord`) alike. */
  const handOver = useCallback((turn: Turn) => {
    onTurnRef.current?.(turn);
    onRecordRef.current?.(turn);
  }, []);
  /**
   * The ONE place a turn is recorded: the model's recent history and the
   * host's transcript are fed from here, so a line spoken by any route (an
   * opened window, a refusal, a Hermes announcement) cannot reach one and
   * miss the other.
   */
  const recordTurn = useCallback((turn: Turn) => {
    historyRef.current.push(turn);
    handOver(turn);
  }, [handOver]);
  const nameRef = useRef<string>('');
  /** Drawn once per opening: on which turns of THIS conversation she may say the name (nameRhythm). */
  const nameSeedRef = useRef<number>(0);
  const closingRef = useRef(false);
  const prevBusyRef = useRef(false);                          // loading OR playing (for the turn-end pump)
  const speakingRef = useRef(false);                          // busy = synthesizing or playing
  // ── Speech stream: ONE gapless pipeline per spoken turn. Sentences pushed
  // while earlier ones play are synthesized ahead — no more full-synthesis
  // hole between sentences (2.5-4 s on XTTS with the old per-sentence queue).
  const streamRef = useRef<SpeechStream | null>(null);
  /** [VAULT-GOV] Protected vaults the CURRENT turn's answer is grounded in, as main
   *  reports them on each chunk. The stream reads it when it opens, so a protected
   *  answer is never handed to the cloud voice (doc 77 §5, M2). */
  const groundedInRef = useRef<{ protectedVaults: string[] }>({ protectedVaults: [] });
  const onDrainRef = useRef<'listen' | 'close' | 'none'>('none'); // what to do once the turn is spoken
  const streamingRef = useRef(false);                         // model still producing tokens
  const abortRef = useRef<(() => void) | null>(null);         // tear down the live inference
  const pumpRef = useRef<() => void>(() => {});
  const listenTimerRef = useRef<number | null>(null);         // settle delay before re-listening
  const onSpeechEndRef = useRef<() => void>(() => {});
  /** [DOC-31 §12.5] The latest pause handler, read by the listen loop (see onPause). */
  const onPauseRef = useRef<(words: string, from: 'pause' | 'pass') => void>(() => {});
  const onPassStaleRef = useRef<() => void>(() => {});
  /** [DOC-31 §12.5] The question already sent ahead in this utterance, folded. */
  const prefetchedRef = useRef('');
  // Is a voice enrolled and current? Asked ONCE per orb open (below) and read
  // at every listen: it decides whether a probe clip is kept at all. Unknown
  // (call pending or failed) reads as "no clip" — see speakerObservation.
  const speakerCurrentRef = useRef(false);
  // The Hermes run the orb follows (doc 123 lot 5): main pushes no run event,
  // so it is POLLED, and every transition is spoken from hermesVoiceTurn.
  const hermesRunRef = useRef<FollowedRun | null>(null);
  const hermesPollRef = useRef<number | null>(null);
  const [hermesRun, setHermesRun] = useState<FollowedRun | null>(null);

  /** Silent listens in a row since the last sentence heard (see onErr). */
  const quietRelistensRef = useRef(0);
  /**
   * A sentence was heard since the person last started the orb (opening or tap).
   * Giving up without one is not an empty room, it is a microphone that sends
   * silence (field 2026-10-17: 50 listens of « Sous-titrage ST' 501 », the
   * phantom Whisper writes on silence, and the orb went back to rest without a word).
   */
  const heardSinceStartRef = useRef(false);
  /**
   * Every silent listen since that start proved the microphone dead (no frame,
   * frames that stopped, or digital silence). A person who keeps quiet in a
   * real room leaves a level: then the orb rests without a word (field
   * 2026-10-22, Tony: « si je parle pas elle dit de vérifier »).
   */
  const micDeadSinceStartRef = useRef(true);
  /** The loudest frame across those silent listens, for the journal. */
  const quietPeakRef = useRef<number | null>(null);
  /** Says « I hear nothing, check your mic » (set once enqueue exists, below). */
  const sayNothingHeardRef = useRef<() => void>(() => {});
  /** The latest startListening, for paths that run before it is defined (onErr, the turn-failure catch). */
  const startListeningRef = useRef<() => void>(() => {});
  const onErr = useCallback((code: ListenError, level?: ListenLevel) => {
    streamRef.current?.end(); // don't leave the turn's stream open on a listen error
    if (code === 'no-speech') {
      micDeadSinceStartRef.current = micDeadSinceStartRef.current && micProvedDead(level);
      if (level?.peakRms != null) quietPeakRef.current = Math.max(quietPeakRef.current ?? 0, level.peakRms);
      // A pause is not the end of the conversation (field 2026-10-04: « d'un
      // coup ça met clic pour parler… frustration »): listen again, up to
      // QUIET_RELISTENS times in a row, THEN wait for a tap. Bounded, so an
      // empty room does not keep the mic open for ever.
      if (!closingRef.current && quietRelistensRef.current < QUIET_RELISTENS) {
        quietRelistensRef.current += 1;
        startListeningRef.current();
        return;
      }
      if (!closingRef.current && !heardSinceStartRef.current && micDeadSinceStartRef.current) {
        sayNothingHeardRef.current();
        return;
      }
      if (!heardSinceStartRef.current) {
        window.mnemo.logs?.note?.(`[voice] ${QUIET_RELISTENS + 1} listens heard no sentence, the mic carried sound (peak RMS ${quietPeakRef.current ?? 'unread'}): rest, unannounced`);
      }
      orbAudioIdle(myId); // the mic closes for good: the cartridges get their sound back
      setPhase('idle');
      return;
    }
    // [DOC-31 §12.11, §14.14] A session in ANOTHER window took the sidecar's one
    // stream (inside this window, voiceSession's takeover already closes us).
    // One microphone across windows is the same rule: this conversation ends,
    // without an error in red (Tony, 2026-10-16: « arrêt sans erreur »).
    if (String(code).includes('STREAM_TAKEN_OVER')) {
      console.warn('[voice] another window took the one live stream: this conversation ends');
      orbAudioIdle(myId);
      setPhase('idle');
      onClose();
      return;
    }
    // A ceiling names the half that hung. "It is taking too long" would send the
    // user looking at the wrong thing — the model and the microphone fail for
    // completely different reasons.
    const step = sttTimeoutStep(code);
    setError(code === 'mic-denied' ? (t('voice.micDenied') || 'Microphone access denied.')
      : code === 'no-engine' ? (t('voiceAgent.noEngine') || 'No transcription engine — set it in Settings → Voice.')
      : code === 'ENGINE_CRASHED' || code === 'ENGINE_NOT_STARTED' ? t('chat.voiceEngineCrashed')
      // A transcription is running elsewhere in the sidecar.
      : code === 'ENGINE_BUSY' ? t('chat.voiceEngineBusy')
      : code === 'ENGINE_TIMEOUT' ? t('chat.voiceEngineTimeout')
      : step === 'start' ? (t('voiceAgent.timeoutModel') || 'The transcription model did not answer. Try again, or unload it in Settings → Intelligence.')
      : step === 'mic' ? (t('voiceAgent.timeoutMic') || 'The microphone did not open. Check the device in Settings → Voice.')
      : code);
    orbAudioIdle(myId);
    setPhase('idle');
  }, [t, myId, onClose]);

  const handleRef = useRef<(text: string, wav: ArrayBuffer | null) => void | Promise<void>>(() => {});

  const onBargeInRef = useRef<() => void>(() => {});

  const startListening = useCallback(() => {
    if (closingRef.current) return;
    // [DOC-184] Nothing listens before the text is accepted: the dialog comes up instead.
    if (orbConsentDue()) {
      orbAudioIdle(myId); setPhase('idle');
      if (!consentLaterRef.current) { setConsentLater(false); consentAskRef.current = true; setConsentAsk(true); }
      return;
    }
    // A simulated turn, or an orb an agent opened quietly (doc 149 §18): the
    // microphone stays shut until the person taps the orb.
    // No speech engine (doc 159 C): the same rest, the typed field is the way in.
    if (orbSilent() || micOffRef.current) { orbAudioIdle(myId); setPhase('idle'); return; }
    bargeIn.stop(); // never run the barge-in monitor and the recorder at once
    setError(null);
    setTranscribing(false);
    // 'loading' (not 'listening') until the mic is actually live: on a cold first
    // use streamStart loads the model into VRAM (seconds), and the mic isn't
    // capturing yet — showing "listening" then would make the user speak into the
    // void. The listen.listening effect flips this to 'listening' once live.
    setPhase('loading');
    setTranscript('');
    prefetchedRef.current = ''; // a new utterance: nothing sent ahead yet
    setMood('neutral'); // fresh turn → reset the face until the words come in
    // The mic opens: cartridges playing sound lower it, or Whisper hears the music.
    orbAudioActive(myId);
    listen.start(
      lang,
      // A turn that THROWS must not freeze the orb on « J'écoute » with no mic
      // open (field 2026-10-04 23:51: a sentence heard, then nothing in the
      // journal): the error goes to the app journal and the orb listens again.
      (text, wav) => {
        Promise.resolve()
          .then(() => handleRef.current(text, wav))
          .catch((err: unknown) => {
            const msg = err instanceof Error ? `${err.message} @ ${(err.stack ?? '').split('\n').slice(1, 3).join(' | ')}` : String(err);
            console.error('[voice] turn failed:', err);
            window.mnemo.logs?.note?.(`[voice] turn failed on «${text.slice(0, 80)}»: ${msg.slice(0, 400)}`);
            if (!closingRef.current) startListeningRef.current();
          });
      },
      onErr,
      () => onSpeechEndRef.current(),
      (partial) => { if (!closingRef.current) setTranscript(partial); }, // live words as you speak (streaming)
      speakerCurrentRef.current, // keep a probe clip only when there is a voice to compare it with
      (words, from) => onPauseRef.current(words, from), // [DOC-31 §12.5] memory looked up during the silence
      () => onPassStaleRef.current(), // [DOC-31 §12.13] the early answer is not the turn's anymore
      // The question the orb just asked goes to Whisper as the text before the reply.
      openOrbQuestion(historyRef.current),
      // Her name alone on a silent mic is Whisper's phantom, not a summons (field 2026-12-11).
      assistantNameRef.current,
    );
  }, [listen, lang, onErr, bargeIn, myId]);
  startListeningRef.current = startListening;

  /** The turn's speech stream — created on first spoken text, closed by endTurn. */
  const ensureStream = useCallback(() => {
    if (!streamRef.current && orbSilent()) {
      // A silent simulated turn (doc 149 §18): nothing is synthesized, the end drains at once.
      const silentStream: SpeechStream = silentSpeechStream(() => { if (streamRef.current === silentStream) pumpRef.current(); });
      streamRef.current = silentStream;
    }
    if (!streamRef.current) {
      speakingRef.current = true; // busy synchronously (the state update lands async)
      // 🚨 Barge-in is NOT armed here: this is the stream's creation, and on a
      // cold local voice the first sample comes up to ~45 s later. Armed now,
      // the monitor held the microphone open through the whole load — the title
      // bar read « À l'écoute · barge-in » while the orb waited on XTTS, and a
      // word said meanwhile threw away the answer being voiced (field
      // 2026-10-15). It is armed in `enqueue`, when audio actually starts.
      // The orb speaks: cartridges stay low until the answer is over.
      orbAudioActive(myId);
      streamRef.current = tts.speakStream('assistant', lang, groundedInRef.current);
    }
    return streamRef.current;
  }, [tts, lang, myId]);

  /** No more speech this turn — the pipeline drains, then busy→idle pumps. */
  const endTurn = useCallback(() => { streamRef.current?.end(); }, []);

  /** User talked over the assistant → stop everything and listen to them. */
  const onBargeIn = useCallback(() => {
    bargeIn.stop();
    abortRef.current?.();
    streamRef.current = null; // the turn's pipeline dies with tts.stop()
    streamingRef.current = false;
    onDrainRef.current = 'listen';
    tts.stop(); // → busy→idle effect → pump → starts listening
  }, [bargeIn, tts]);
  onBargeInRef.current = onBargeIn;

  /** The monitor could not open the microphone: the switch is on and does nothing, so say why. */
  const onBargeInFailed = useCallback((code: BargeInFailure) => {
    if (bargeInFailedRef.current) return;
    bargeInFailedRef.current = true;
    setBargeInFailure(code);
    window.mnemo.logs?.note?.(`[voice] barge-in unavailable for this session: ${code}`);
  }, []);

  /** The turn's speech fully played out → do the drain action. */
  const pump = useCallback(() => {
    if (speakingRef.current) return;
    if (streamingRef.current) return; // model still producing — the stream is still open
    streamRef.current = null;         // this turn's stream is spent; next turn creates a fresh one
    bargeIn.stop(); // turn fully spoken — stop the barge-in monitor
    const action = onDrainRef.current;
    onDrainRef.current = 'none';
    // Read BEFORE the event: the door ends the simulation when it hears it.
    const silent = orbSilent();
    emitOrb(ORB_DRAIN_EVENT, { action });
    if (action === 'close') onClose();
    else if (action === 'listen' && !silent) {
      // Brief settle so we don't catch the tail/echo of our own voice as "speech".
      if (listenTimerRef.current) clearTimeout(listenTimerRef.current);
      listenTimerRef.current = window.setTimeout(() => {
        if (!closingRef.current && !speakingRef.current) startListening();
      }, 280);
    }
    else { orbAudioIdle(myId); setPhase('idle'); }
  }, [startListening, onClose, bargeIn, myId]);
  pumpRef.current = pump;

  const enqueue = useCallback((text: string, reveal: Reveal) => {
    if (!text) return;
    emitOrb(ORB_SAID_EVENT, { text });
    const stream = ensureStream();
    stream.push(text, () => {
      // Fires when THIS sentence's audio actually starts → reveal in sync.
      // Something plays now, so there is something to talk over: arm "talk over
      // me" (idempotent across sentences). A stale stream (barge-in, close) arms nothing.
      if (streamRef.current === stream && readBargeIn() && !bargeInFailedRef.current && !closingRef.current) {
        void bargeIn.start(() => onBargeInRef.current(), onBargeInFailed);
      }
      if (reveal === 'none') { setPhase('thinking'); return; }
      setPhase('speaking');
      if (reveal === 'replace') setResponse(text);
      else setResponse(prev => (prev ? prev + ' ' : '') + text);
    });
  }, [ensureStream, bargeIn, onBargeInFailed]);

  /**
   * What to say when the model refused, by its code (the chat's ladder,
   * useInferenceRunner): a new install with no key and no credits heard
   * « I could not answer, try again? », which no retry ever fixes. Null keeps
   * the generic sentence for an error that is not about the route.
   */
  const refusalSentence = useCallback(async (code?: string): Promise<{ text?: string; credit?: CreditRefusal }> => {
    // No grant and a spent balance alike: « no credits left » is true of both,
    // and the packs under it are the way on (lib/creditRefusal).
    const credit = creditRefusalOf(code);
    if (credit) return { text: t('voiceAgent.noCredits'), credit };
    if (code === 'CLOUD_AUTH_FAILED') return { text: t('voiceAgent.cloudAuth') };
    // Read only after a refusal, never per turn, on the chat's own probes
    // (useIntelligenceReadiness): the keys, the credit balance and the local
    // models actually on disk. Short deadlines: the orb is silent meanwhile.
    const quick = <T,>(p: Promise<T>, what: string): Promise<T | null> =>
      withDeadlineCode(p, 'TIMEOUT', REFUSAL_PROBE_MS).catch((err: unknown) => {
        console.warn(`[voice] ${what} unreadable after a refused turn:`, err);
        return null;
      });
    const [keys, credits, installed] = await Promise.all([
      quick(window.mnemo.model.getCloudKeyStatus(), 'key status'),
      quick(window.mnemo.credits.status(), 'credit balance'),
      quick(window.mnemo.model.getInstalled() as Promise<Array<{ id: string; task?: string }>>, 'installed models'),
    ]);
    // Keys that exist but cannot be opened are not « no key »: the chat says « Clés verrouillées ».
    if (keys?.unreadable) return { text: t('voiceAgent.keysLocked') };
    let readyLocalModels: number | null = null;
    if (installed) {
      const chat = installed.filter(m => !m.task || m.task === 'llm' || m.task === 'chat');
      const flags = await Promise.all(chat.map(m => quick(window.mnemo.model.isReady(m.id), 'model readiness')));
      readyLocalModels = flags.some(f => f === null) ? null : flags.filter(Boolean).length;
    }
    const verdict = interpretReadiness({
      cloudProviders: keys ? (keys.providers ?? []) : null,
      vertexConfigured: !!keys?.serviceAccountJsonPath,
      readyLocalModels,
      credits: credits?.success && credits.data
        ? { kind: 'account', status: credits.data.status, grantedUsdMicro: credits.data.grantedUsdMicro, usedUsdMicro: credits.data.usedUsdMicro }
        : { kind: 'unreadable' },
    });
    if (verdict === 'none') return { text: t('voiceAgent.noModel') };
    if (verdict === 'exhausted') return { text: t('voiceAgent.noCredits'), credit: 'exhausted' };
    return {};
  }, [t]);

  /** The model errored or returned nothing → SAY so (spoken + shown) instead of
   *  silently looping back to listening, which reads as "it doesn't work". */
  const failTurn = useCallback((reason: string, sentence?: string, credit?: CreditRefusal) => {
    console.warn('[voice] turn produced no answer:', reason);
    streamingRef.current = false;
    onDrainRef.current = 'listen';
    const said = sentence || t('voiceAgent.answerFailed') || "Désolé, je n'ai pas réussi à répondre. On réessaie ?";
    // Shown to the host, kept out of the model's history: the next turn is a
    // fresh try, not a reply to an apology.
    handOver({ role: 'assistant', content: said, aside: true, ...(credit ? { creditBlock: { reason: credit } } : {}) });
    setCreditBlock(credit ?? null);
    enqueue(said, 'replace');
    endTurn();
  }, [enqueue, endTurn, handOver, t]);

  /** The orb gave up listening without one sentence since it was started: it says so, shown and spoken, then rests. */
  const sayNothingHeard = useCallback(() => {
    window.mnemo.logs?.note?.(`[voice] ${QUIET_RELISTENS + 1} listens heard no sentence and the mic carried no sound (peak RMS ${quietPeakRef.current ?? 'none'}): told to check the mic`);
    const said = t('voiceAgent.nothingHeard');
    onDrainRef.current = 'none';
    // Said once, in the answer: not also as an error, which the status line and
    // the title bar both repeat (field 2026-10-22: the same sentence three times).
    enqueue(said, 'replace');
    endTurn();
  }, [enqueue, endTurn, t]);
  sayNothingHeardRef.current = sayNothingHeard;

  /**
   * A sentence that arrives OUTSIDE a turn — a Hermes run changed state while
   * the orb was listening. The mic is stopped first (a listen.stop() is a
   * cancel: nothing half-heard becomes a turn), the sentence is spoken, and
   * the drain listens again — or, with 'none', leaves the mic shut (the orb
   * sleeps while a run works). Mid-speech it is appended to what is playing.
   */
  const announce = useCallback((sentence: string, drain: 'listen' | 'close' | 'none' = 'listen') => {
    if (closingRef.current) return;
    const midSpeech = speakingRef.current;
    if (!midSpeech) listen.stop();
    recordTurn({ role: 'assistant', content: sentence, command: true });
    onDrainRef.current = drain;
    enqueue(sentence, midSpeech ? 'append' : 'replace');
    endTurn();
  }, [listen, enqueue, endTurn, recordTurn]);

  /**
   * What a run produced goes to the CAPTURE door (doc 87), bytes and all: the
   * same review, vault picker and standing choice as a paste — the human
   * sorts, nothing enters memory on its own (doc 123 lot 5, 2026-09-23). A
   * file that cannot be read is dropped and counted; the journal names it.
   */
  const handOverProductions = useCallback(async (runId: string, files: ProducedFile[]): Promise<number> => {
    const items: Array<{ bytesBase64: string; suggestedName: string; mime: string; hint?: 'image' }> = [];
    for (const f of files) {
      try {
        const r = await window.mnemo.dialog.readFile(f.path);
        const content = r.success && typeof r.content === 'string' ? r.content : '';
        if (!content) { window.mnemo.logs?.note?.(`[voice] hermes run ${runId}: cannot read ${f.path}: ${r.error ?? 'empty'}`); continue; }
        // A binary read is a data URL; a text read is the text itself.
        const bytesBase64 = content.startsWith('data:')
          ? content.slice(content.indexOf(',') + 1)
          : toBase64Utf8(content);
        items.push({ bytesBase64, suggestedName: f.name, mime: f.mime, ...(f.kind === 'image' ? { hint: 'image' as const } : {}) });
      } catch (err) {
        window.mnemo.logs?.note?.(`[voice] hermes run ${runId}: read failed ${f.path}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (items.length > 0) requestCaptureFlow({ items, door: 'hermes', dropped: files.length - items.length });
    window.mnemo.logs?.note?.(`[voice] hermes run ${runId}: ${items.length}/${files.length} file(s) handed to the capture door`);
    return items.length;
  }, []);

  const stopHermesWatch = useCallback(() => {
    if (hermesPollRef.current !== null) { clearInterval(hermesPollRef.current); hermesPollRef.current = null; }
    hermesRunRef.current = null;
    setHermesRun(null);
  }, []);

  /** Follow one run by polling; speak its transitions; pin its images on the board. */
  const watchHermesRun = useCallback((run: FollowedRun) => {
    stopHermesWatch();
    hermesRunRef.current = run;
    setHermesRun(run);
    hermesPollRef.current = window.setInterval(async () => {
      const cur = hermesRunRef.current;
      if (!cur || closingRef.current) return;
      const r = await window.mnemo.hermes.runList();
      if (!r.success || !r.data) {
        // A door that did not answer is not a run that vanished: try again next tick.
        console.warn('[voice] hermes runList failed while following a run:', r.error);
        return;
      }
      if (hermesRunRef.current !== cur) return; // stopped or replaced meanwhile
      const view = r.data.runs.find((v) => v.runId === cur.runId) ?? null;
      const a = announceRun(cur, view, tTask);
      hermesRunRef.current = a.next;
      setHermesRun(a.next);
      if (a.terminal) window.mnemo.logs?.note?.(`[voice] hermes run ${cur.runId} ended: ${view?.status ?? 'gone'}${view?.error ? ` — ${view.error.slice(0, 200)}` : ''} (${a.files.length} file(s))`);
      const handed = a.files.length > 0 ? await handOverProductions(cur.runId, a.files) : 0;
      // Files on the board mean the review is up: the orb says so and CLOSES,
      // so the person looks at what was made instead of at a listening orb.
      // While the run works the orb SLEEPS (field 2026-10-04: « elle se met en
      // veille et s'active quand la tâche est finie »): a mid-run sentence
      // (an approval parked on the board) is said and the mic stays shut; only
      // the run's end wakes it to listen.
      if (a.spoken) announce(handed > 0 ? `${a.spoken} ${tTask('voiceAgent.hermes.review')}` : a.spoken, handed > 0 ? 'close' : a.terminal ? 'listen' : 'none');
      if (a.terminal) stopHermesWatch();
    }, RUN_POLL_MS);
  }, [stopHermesWatch, announce, handOverProductions, tTask]);

  // Speech just ended → show "thinking" while we transcribe + the model starts.
  const onSpeechEnd = useCallback(() => {
    if (closingRef.current) return;
    setTranscribing(true);
    setPhase('thinking');
  }, []);
  onSpeechEndRef.current = onSpeechEnd;

  /**
   * What a spoken answer's request is built from, read now. The turn and the
   * early answer of the pause read it here, the same way, or main would never
   * adopt one (doc 31 §12.13).
   *
   * @param text - The sentence the answer is for
   * @param history - The orb's history WITHOUT that sentence
   * @param opened - The window a compound sentence already opened
   * @param now - The clock of the day block. 🪤 The block names the minute
   *   (`Now: … HH:MM`): read at the pass and again at the turn 0.5 to 2.5 s
   *   later, it changed minute about one turn in thirty, and main stopped the
   *   early answer as another request (cold review). The turn of the same words
   *   reads the pause's clock.
   */
  const readSpokenInputs = useCallback(async (text: string, history: readonly Turn[], opened?: string, now: number = Date.now()) => {
    // The To-do and the Agenda ride the spoken turn as they ride the typed one
    // (chat/dayContext, doc 96): « j'ai quoi dans ma liste de tâches ? » said
    // to the orb had NO answer here — the block only existed in the chat
    // (field, Tony, 2026-09-17 23:54). Both loads are idempotent and shared
    // with the widgets; an unread store yields an empty block, never "no tasks".
    await Promise.all([loadTodos(), loadAgenda()]);
    // A short reply to the orb's own question is about what it asked: « oui,
    // montre-moi » after « tu veux voir tes tâches ? » names no task, and the
    // detail stayed out (field 2026-11-25, orbQuestion.ts). A refusal stays on its own words.
    const { text: routed, answered } = dayRouteText(text, history);
    const day = buildDayContext({
      todo: readTodos(), todoReady: readTodoState().status === 'ready',
      agenda: readAgenda(), agendaReady: readAgendaState().status === 'ready',
    }, routed, t, now);
    // [DOC-181 §13.9] The personality of the avatar that speaks, read here so the
    // pause and the turn send the same prompt: a lens changed in the silence drops the early answer.
    const speaking = speakingLens();
    const inputs: SpokenTurnInputs = {
      text, history, lang, userName: nameRef.current, nameSeed: nameSeedRef.current, assistantName,
      // [DOC-159 §14] The tone switch is read at EVERY turn: the person flips it
      // from the orb's menu, the Settings, or the other orb window, mid-conversation.
      freeTone: readOrbFreeTone(), modelIdentity: modelIdentityRef.current,
      // [DOC-159 §15] The chat's modes, as the ring last set them: the thinking
      // mode is the chat's own key, the open-mind switch is the orb's.
      thinkingMode: readThinkingMode(), openMind: readOrbOpenMind(), lens: speaking.lens,
      commandLabels: catalogue.map(e => e.label), customPhrases: custom.map(c => c.phrase),
      dayBlock: day.block, dayDetailed: day.detailed, compact: compactVoiceRef.current, opened,
      // [DOC-207] Settings › Harness, read every turn like the tone switch.
      commands: resolveCommands(readCommandsMode('orb'), compactVoiceRef.current),
    };
    return { inputs, dayDecision: answered ? `${day.decision} (read with the orb's question, ${answered.length} chars)` : day.decision, speaking };
  }, [lang, assistantName, catalogue, custom, t, modelIdentityRef, compactVoiceRef]);

  // [DOC-31 §12.13] The words main is answering early and the clock their day
  // block was read at, until the turn takes that answer or the orb drops it.
  const earlyForRef = useRef<{ text: string; now: number } | null>(null);

  /** Tell main to drop the early answer: the turn will not ask for it. */
  const dropEarlyAnswer = useCallback((why: string) => {
    if (earlyForRef.current === null) return;
    earlyForRef.current = null;
    window.mnemo.model.infer({ prompt: '', dropEarlyAnswer: why })
      .catch((err: unknown) => {
        // Main drops it on its own when a turn asks another request, or after 15 s.
        window.mnemo.logs?.note?.(`[voice] early answer not dropped (${why}): ${err instanceof Error ? err.message : String(err)}`);
      });
  }, []);
  onPassStaleRef.current = () => dropEarlyAnswer('the voice resumed after the pass');

  /**
   * [DOC-31 §12.13] The silence pass is held: when the stop reuses it, its
   * words are the turn's, so main starts the answer now and keeps it for the
   * turn. The same request as the turn's, from the same function.
   */
  const startEarlyAnswer = useCallback((text: string) => {
    if (earlyForRef.current?.text === text) return; // these words are already being answered
    const mine = { text, now: Date.now() };
    earlyForRef.current = mine;
    void (async () => {
      // Not recorded yet: the history is the one the turn will build from.
      const { inputs } = await readSpokenInputs(text, historyRef.current, undefined, mine.now);
      // Dropped, or newer words, while the day context loaded: nothing to start.
      if (earlyForRef.current !== mine || closingRef.current) return;
      await window.mnemo.model.infer({
        ...buildSpokenRequest(inputs),
        // Main starts nothing while the developer A/B is on, and says so.
        ...(getDevFlag(DEV_FLAG_VOICE_THINKING_AB) ? { thinkingAb: true } : {}),
        speculative: true,
      });
    })().catch((err: unknown) => {
      // The turn asks on its own: a lost early start costs time, never an answer.
      window.mnemo.logs?.note?.(`[voice] early answer not started: ${err instanceof Error ? err.message : String(err)}`);
    });
  }, [readSpokenInputs]);

  /**
   * [DOC-31 §12.5] The person paused: send the question the turn would ask, so
   * main looks its memory up during the silence that may end the sentence. The
   * same gates as the turn decide whether there is anything to look up: noise,
   * a goodbye, a command send nothing. Main refuses
   * anything billed; the turn takes the result only for the same search, and a
   * pause that leads to more words costs local work and nothing else.
   */
  const onPause = useCallback((partial: string, from: 'pause' | 'pass') => {
    if (closingRef.current || speakingRef.current) return;
    const prefix = pendingPrefixRef.current;
    // The same sentence the turn will send (withPendingStarter), or the pre-load answers another request.
    const heard = withPendingStarter(prefix, partial);
    if (!isMeaningful(heard) || closingIntent(heard, hermesRunRef.current !== null, EXIT_RE)) return;
    const result = interpretVoice(heard, widgets, t, catalogue, custom, assistantName);
    // [DOC-31 §12.13] A held pass's words are answered now when the turn would
    // stream an answer to them: a question the drive does not take.
    if (from === 'pass' && result.kind === 'ask' && driveCandidate(heard, result, assistantName) === null) startEarlyAnswer(heard);
    const question = result.kind === 'ask' ? heard
      : result.kind === 'action' && result.alsoAsk ? result.alsoAsk : null;
    if (!question) return;
    // Not recorded yet: the person's previous sentence is the LAST user line.
    const fields = voiceRetrievalFields(question, previousUserLine(historyRef.current, false, assistantName), lang ?? 'fr');
    const folded = foldLetters(fields.ragQuery); // the same comparison main makes (ragPrefetch.foldForMatch)
    if (!folded || folded === prefetchedRef.current) return; // a second pause on the same words
    prefetchedRef.current = folded;
    window.mnemo.model.infer({ prompt: question, ...fields, prefetchOnly: true })
      .catch((err: unknown) => {
        // The turn searches on its own: a lost prefetch costs time, never an answer.
        window.mnemo.logs?.note?.(`[voice] memory prefetch failed: ${err instanceof Error ? err.message : String(err)}`);
      });
  }, [widgets, t, catalogue, custom, assistantName, lang, startEarlyAnswer]);
  onPauseRef.current = onPause;

  /**
   * Stream the model answer; flush each completed sentence to the speech queue.
   *
   * @param clock - The day block's clock of an early answer started for these
   *   words (doc 31 §12.13), so the two requests stay the same bytes
   */
  const streamAnswer = useCallback(async (text: string, opened?: string, clock?: number) => {
    // Effort the question asks for (said in the route line below; the request
    // reads it itself). The model is always the global one, with memory.
    const route = classifyVoiceRoute(text);
    // The current sentence is already the LAST line of the history: the request
    // is built from the lines before it, as the pause built its early answer.
    const { inputs, dayDecision, speaking } = await readSpokenInputs(text, historyRef.current.slice(0, -1), opened, clock);
    // Said on every turn: the compact prompt changes what the model reads, so the log must show it.
    window.mnemo.logs?.note?.(`[voice] day context: ${dayDecision}${inputs.compact ? ` · compact prompt (small local model)${inputs.dayDetailed ? '' : ', day block left out'}` : ''}`);
    // Said on every turn, 'off' included: this line is how a lens is proven to reach the answer.
    window.mnemo.logs?.note?.(`[voice] lens ${speaking.lens} · avatar ${speaking.avatarId ?? 'unread'} · desktop ${speaking.desktopId ?? 'unknown'}`);
    const { freeTone, thinkingMode, openMind } = inputs;

    // A fresh holder per turn: the previous turn's grounding must not colour this
    // one's voice, and a stream still draining keeps the holder it was opened with.
    groundedInRef.current = { protectedVaults: [] };
    let buf = '';
    let full = '';
    // What the model streamed, scratchpad included. A local reasoning model can still
    // think on a spoken turn (2026-11-04: LFM3 read its English `<think>` aloud before
    // a French answer), so only the answer outside the blocks is spoken and recorded.
    let raw = '';
    const takeAnswer = (text: string) => {
      raw += text;
      const split = splitThinking(raw).answer;
      // A stream that stops on a lone `</think>` is reasoning only: the chat keeps it
      // visible, the voice must never say the tag nor record the trace as the answer.
      if (TRAILING_CLOSE.test(split)) {
        buf = ''; full = '';
        return;
      }
      // A tag still arriving ("<thin") waits for its next chunk: spoken now, it would
      // be said, and the answer would no longer start with what was said.
      const answer = split.replace(PARTIAL_TAG, '');
      // A lone `</think>` turns everything streamed so far into reasoning: the answer
      // restarts from the tag. What was already spoken cannot be unsaid; what was not
      // is dropped, and the turn records the real answer only.
      if (!answer.startsWith(full) && !full.startsWith(answer)) {
        buf = answer; full = answer;
        return;
      }
      const fresh = answer.slice(full.length);
      if (fresh) { buf += fresh; full = answer; }
    };
    let chunks = 0;
    let aborted = false;
    // The first flush of the turn gets the lower threshold — see MIN_FIRST_SENTENCE.
    let spokeYet = false;
    // [DOC-182] The manual pages this answer read: a guided path offers itself after one of its own.
    let manualPages: string[] | undefined;
    const drainSentences = () => {
      for (;;) {
        const [sentence, rest] = takeSentence(buf, spokeYet ? MIN_SENTENCE : MIN_FIRST_SENTENCE);
        if (!sentence) break;
        buf = rest;
        const clean = stripRolePrefix(sentence);
        if (clean) { enqueue(clean, 'append'); spokeYet = true; }
      }
    };
    const finalize = () => {
      if (aborted) return;
      drainSentences();                         // emit any remaining whole sentences
      const tail = stripRolePrefix(buf); buf = '';
      if (tail) enqueue(tail, 'append');
      streamingRef.current = false;
      if (full.trim()) {
        // [DOC-182] Said after the answer, never in its place. It waits for the next sentence.
        // The turn's own language, read with its inputs: `lang` is not a dependency of this callback.
        // Said on every turn, offer or not, with its reason (doc 182 §11.6). A throw
        // here would skip the end of the turn below: it is said, and the turn ends.
        let offer: string | null = null;
        try {
          const decision = offerDecision(manualPages, inputs.lang, text);
          offer = decision.line;
          window.mnemo.logs?.note?.(`[guide] turn end: pages=${manualPages?.length ? manualPages.join(',') : 'none'} lang=${inputs.lang ?? 'none'} → ${offer ? 'said' : 'nothing'} (${decision.why})`);
        } catch (err) {
          window.mnemo.logs?.note?.(`[guide] turn end: the decision failed: ${err instanceof Error ? err.message : String(err)}`);
        }
        if (offer) {
          notePendingDetail(null, undefined);
          enqueue(offer, 'append');
        }
        recordTurn({ role: 'assistant', content: stripRolePrefix(full) + (offer ? ` ${offer}` : '') });
        streamRef.current?.end(); // turn's speech complete → pipeline drains → busy→idle pumps
        pumpRef.current();        // in case nothing was ever spoken (fillers off)
      } else {
        failTurn('empty answer'); // model returned nothing → say so, don't silently relisten
      }
    };

    const unsub = window.mnemo.model.onChunk((chunk: { text: string; done: boolean; readProtectedVaults?: string[]; manualPages?: string[] }) => {
      if (aborted) return;
      if (chunk.manualPages?.length) manualPages = chunk.manualPages;
      // Read BEFORE the text: the first sentence of this chunk may open the stream.
      if (chunk.readProtectedVaults?.length) groundedInRef.current.protectedVaults = chunk.readProtectedVaults;
      // Process text FIRST — some providers send the final tokens together with
      // done:true; handling done first would drop that last piece (cut ending).
      if (chunk.text) { chunks++; takeAnswer(chunk.text); drainSentences(); }
      if (chunk.done) { unsub(); finalize(); return; }
    });
    abortRef.current = () => { aborted = true; try { unsub(); } catch { /* ignore */ } streamingRef.current = false; };

    try {
      console.info(`[voice] route=${route} tone=${freeTone ? `free (${modelIdentityRef.current ?? 'model unknown'})` : 'mnemosyne'}`
        + ` mode=${thinkingMode} mind=${freeTone ? 'open (free tone)' : openMindActive(thinkingMode, openMind) ? 'open' : 'memory only'} — "${text.slice(0, 60)}"`);
      // [DOC-31 §12] Read once per turn and said on EVERY turn, off included: a line
      // printed only when the switch reads on is silent in exactly the case being
      // diagnosed (field 2026-10-15: two tries, the switch shown on, no pair, no line).
      const abSwitch = getDevFlag(DEV_FLAG_VOICE_THINKING_AB);
      window.mnemo.logs?.note?.(`[voice] A/B switch ${abSwitch ? 'on' : 'off'} in the ${isFloatingOrbWindow() ? 'pinned orb' : 'shell'} window`
        + `${abSwitch ? ': pair asked for this turn' : ''}`);
      const res = await window.mnemo.model.infer({
        ...buildSpokenRequest(inputs),
        // [DOC-31 §12] Developer switch: main answers this same request twice more
        // after it (reasoning on / off), never spoken, and files the pair.
        ...(abSwitch ? { thinkingAb: true } : {}),
      }) as { success: boolean; text?: string; error?: string; errorCode?: string; readProtectedVaults?: string[]; manualPages?: string[] } | undefined;

      if (aborted) { unsub(); return; }
      if (res && res.success === false) {
        console.warn('[voice] infer failed', { error: res.error, chunks });
        unsub(); streamingRef.current = false;
        if (chunks > 0) { finalize(); return; }
        const refusal = await refusalSentence(res.errorCode);
        // Closed while the cause was read: the orb says nothing to an empty room.
        if (aborted) return;
        failTurn(res.error ?? 'no-answer', refusal.text, refusal.credit);
        return;
      }
      // Non-streaming providers: no chunks ever arrive → use the returned text.
      if (chunks === 0 && res?.readProtectedVaults?.length) groundedInRef.current.protectedVaults = res.readProtectedVaults;
      if (chunks === 0 && res?.manualPages?.length) manualPages = res.manualPages;
      if (chunks === 0 && res?.text) { takeAnswer(res.text); unsub(); finalize(); }
      // else: done:true arrives via onChunk → finalize there.
    } catch (e) {
      unsub(); streamingRef.current = false;
      if (aborted) return;
      if (chunks === 0) failTurn(e instanceof Error ? e.message : String(e)); else finalize();
    }
  }, [enqueue, failTurn, refusalSentence, recordTurn, readSpokenInputs, modelIdentityRef]);

  const handleUtterance = useCallback(async (heard: string, wav: ArrayBuffer | null) => {
    setTranscribing(false); // the final text is here: whatever follows is not transcription
    // Read once, here: the turns that follow are spoken unless their caller says otherwise.
    const typedTurn = typedTurnRef.current;
    typedTurnRef.current = false;
    // Every sentence dropped here is a line in the app journal: field
    // 2026-10-04 23:43, a sentence was heard, never routed, and the orb sat on
    // « J'écoute » with no mic open — and nothing said which gate took it.
    if (closingRef.current) { window.mnemo.logs?.note?.('[voice] utterance dropped: orb closing'); return; } // orb closed while transcribing → don't answer into the void
    // [DOC-184] Nothing reaches a model before the text is accepted. The sentence
    // waits and is answered once it is, never lost and never sent.
    if (orbConsentDue()) {
      pendingHeardRef.current = heard;
      window.mnemo.logs?.note?.('[voice] utterance held: the orb consent is not accepted yet');
      consentLaterRef.current = false;
      setConsentLater(false); consentAskRef.current = true; setConsentAsk(true); setPhase('idle');
      return;
    }
    // Drop noise / non-speech so a stray sound never triggers a pointless turn.
    if (!isMeaningful(heard)) { startListening(); return; }
    if (speakingRef.current) { // never cut a reply
      window.mnemo.logs?.note?.(`[voice] utterance dropped: still speaking a previous turn (active=${String(tts.activeKey)} loading=${String(tts.loadingKey)})`);
      return;
    }
    // A starter chip left its beginning waiting: the words heard finish it
    // (« La météo à » + « Lyon »), and the whole sentence takes its route.
    const prefix = pendingPrefixRef.current;
    pendingPrefixRef.current = null;
    // A question of its own, or words that already begin with the chip, are
    // not given the chip's start (withPendingStarter).
    let text = withPendingStarter(prefix, heard);
    // A name Whisper wrote as a sound-alike (« Ouvre à classe » for « Ouvre Atlas »), brought back
    // only when that changes what the orb does: a question it would answer becomes something it acts on.
    // The pairs the person taught by repairing a miss (§23.4) go first, under the same guard.
    const learnedRules = readLearned();
    const fixed = correctTranscript(text, fixVocab, learnedRules, (s) => {
      const r = interpretVoice(s, widgets, t, catalogue, custom, assistantName);
      return { kind: r.kind, acts: driveCandidate(s, r, assistantName) !== null };
    });
    if (fixed) {
      const said = (list: ReadonlyArray<{ from: string; to: string }>) => list.map(f => `«${f.from}» → «${f.to}»`).join(', ');
      if (fixed.learned.length) {
        window.mnemo.logs?.note?.(`[voice] transcript fixed (learned): ${said(fixed.learned)} (changes the route)`);
        if (!writeLearned(markUsed(learnedRules, fixed.learned, Date.now()))) window.mnemo.logs?.note?.('[voice] learned correction used, its count not saved');
      }
      if (fixed.fixes.length) window.mnemo.logs?.note?.(`[voice] transcript fixed: ${said(fixed.fixes)} (changes the route)`);
      text = fixed.text;
    }
    // A sentence that goes to an app, its words brought back to that app's own (« le système
    // Sangha » → « le système sanguin » for Atlas), only if it still goes to the same app (§23.5).
    const forApp = correctForApp(text, (s) => driveCandidate(s, interpretVoice(s, widgets, t, catalogue, custom, assistantName), assistantName), openAppVocabulary);
    if (forApp) {
      window.mnemo.logs?.note?.(`[voice] app words fixed${forApp.appId ? ` for ${forApp.appId}` : ''}: ${forApp.fixes.map(f => `«${f.from}» → «${f.to}»`).join(', ')}`);
      text = forApp.text;
    }
    setAsked(true);
    quietRelistensRef.current = 0;
    heardSinceStartRef.current = true;

    setTranscript(text);
    // A new question replaces the last card; a pending forecast is dropped.
    setWeatherCard(null);
    weatherAskRef.current = 0;
    setMood(detectMood(text)); // react to what the user just said (laugh with them, etc.)
    // The avatar's face mirrors their tone faintly (doc 180 §46); an agent's simulated turn is
    // not the person's words.
    if (!orbSimulated()) noteUserWords(text);
    setResponse('');
    setCreditBlock(null);
    recordTurn({ role: 'user', content: text });

    // « stop » while a Hermes run is followed: the run, not the orb, is what
    // stops — decided before the goodbye, which also lists « stop ».
    const closing = closingIntent(text, hermesRunRef.current !== null, EXIT_RE);
    if (closing === 'close-orb') {
      closingRef.current = true;
      onDrainRef.current = 'close';
      const bye = t('voiceAgent.goodbye') || 'À bientôt !';
      // Same rule as failTurn: the host's transcript, never the history.
      handOver({ role: 'assistant', content: bye, command: true });
      enqueue(bye, 'replace');
      endTurn();
      return;
    }

    if (closing === 'stop-run' && hermesRunRef.current) {
      const runId = hermesRunRef.current.runId;
      stopHermesWatch();
      const r = await window.mnemo.hermes.runStop({ runId });
      window.mnemo.logs?.note?.(`[voice] hermes run ${runId} stop: ${r.success ? 'ok' : `refused (${r.error ?? 'unknown'})`}`);
      const spoken = r.success ? tTask('voiceAgent.hermes.stopped') : (t('voiceAgent.answerFailed') || "Désolé, je n'ai pas réussi à répondre. On réessaie ?");
      recordTurn({ role: 'assistant', content: spoken, command: true });
      onDrainRef.current = 'listen';
      enqueue(spoken, 'replace');
      endTurn();
      return;
    }

    // [DOC-182/183] A guided path's question takes the sentence BEFORE the router:
    // « oui » routed would become a question to the model. « repropose-moi Muse »
    // forgets a refusal at any time. A sentence that answers nothing lets the path
    // go and takes its normal route below.
    const again = againFromSentence(text, lang, t);
    const guided = again ? null : answerGuide(text, lang, assistantName, t);
    if (again || guided?.kind === 'step') {
      notePendingDetail(null, undefined);
      const spoken = again ? again.say : guided?.kind === 'step' ? guided.say : '';
      if (again) window.mnemo.logs?.note?.(`[guide] forgot the refusal of ${again.app}`);
      if (guided?.kind === 'step') {
        window.mnemo.logs?.note?.(`[guide] answer taken${guided.learned ? `, learned ${guided.learned}` : ''}${guided.act ? `, act on ${guided.act.app}` : ''}`);
        if (guided.act) {
          // The path's words first (« Je t'ouvre Vitrine Studio »), then the gesture,
          // which may wait for a window: a silent « thinking » until it is open read as deafness.
          onDrainRef.current = 'listen';
          if (spoken) enqueue(spoken, 'replace');
          const failed = await actGuide(guided.act, lang, t);
          if (closingRef.current) return;
          if (failed) enqueue(failed, spoken ? 'append' : 'replace');
          recordTurn({ role: 'assistant', content: failed ? [spoken, failed].filter(Boolean).join(' ') : spoken, command: true });
          endTurn();
          return;
        }
      }
      // A settings page (the coding agent's connection): asked, or said where it is.
      const said = guided?.kind === 'step' && guided.settings ? (openGuideSettings(guided.settings, t) ?? spoken) : spoken;
      recordTurn({ role: 'assistant', content: said, command: true });
      onDrainRef.current = 'listen';
      enqueue(said, 'replace');
      endTurn();
      return;
    }
    if (guided?.kind === 'released') window.mnemo.logs?.note?.('[guide] the sentence answers no question of the path: let go');

    const result = interpretVoice(text, widgets, t, catalogue, custom, assistantName);
    window.mnemo.logs?.note?.(`[voice] routed as ${result.kind}${result.kind === 'hermes' ? ` → «${result.text.slice(0, 200)}»` : ''}${orbSimulated() ? ' (agent door)' : ''}`);
    emitOrb(ORB_ROUTED_EVENT, result);
    // Fire-and-forget, OBSERVATION ONLY for now: nothing here blocks or asks
    // for confirmation. The voiceprint's floor is measured on the person's own
    // samples (doc 112), but no gate has been tried against real commands yet:
    // logging the score of every command-shaped utterance is how that gets
    // judged, before anything is ever gated on it (same order as the gesture
    // channel: a measurement ships before a behaviour is hung on it).
    //
    // `wav` is only ever non-null when the print is calibrated (startListening
    // asks for the clip on that condition), and the verdict goes to the app
    // JOURNAL: a `console.info` reached the DevTools of a machine nobody has
    // open. A refusal (MODEL_MISSING, a failed embed) and a skip (the sidecar
    // cold or busy) are a line too. Still fire-and-forget: it never delays the
    // command (doc 31 §13.6 moved this check off XTTS).
    if (wav && (result.kind === 'action' || result.kind === 'task' || result.kind === 'hermes')) {
      const kind = result.kind;
      window.mnemo.voiceprint.checkClip(wav)
        .then(r => { window.mnemo.logs.note(speakerCheckLine(r, kind)); })
        .catch(err => {
          console.warn('[voice] speaker check failed', err);
          window.mnemo.logs.note(`[voice] speaker check (${kind}) failed: ${err instanceof Error ? err.message : String(err)}`);
        });
    }
    // The fast path (doc 149 §19): an app gesture beyond opening is planned by
    // ONE fast-model call in main and run through the agents' door — no card,
    // no local agent. An app that declares no action keeps the old route.
    const drive = driveCandidate(text, result, assistantName);
    // [DOC-31 §12.13] Only a streamed answer takes the early one (main stops it
    // on its own when the turn asks another request); any other route drops it.
    // The same words keep the clock their early answer was built with.
    const early = earlyForRef.current;
    const earlyClock = early?.text === text ? early.now : undefined;
    if (result.kind !== 'ask' || drive !== null) dropEarlyAnswer(`routed as ${drive ? 'a drive' : result.kind}`);
    else earlyForRef.current = null;
    // A sentence that acts right after one answered as a question may be its repair: the
    // pair is noted, and applied from the LEARN_AFTER-th time (§23.4). Only a miss is kept.
    const heardNow: Heard = { text, at: Date.now() };
    const acted = result.kind !== 'ask' || drive !== null;
    // [doc 207 §5.1] A sentence nobody took (the router said `ask`, the planner
    // passed): the decision model reads it AFTER the turn, observation only.
    // Never awaited, never spoken; main writes the verdict to its journal and
    // to the notebook. The agent door's simulated turns are not the person's
    // speech and are not read.
    // A TYPED sentence is not read either: the notebook collects what the orb
    // heard, and its rows go out as `orb-voice` (doc 207 §6.4, cold review T8).
    // [doc 207 §11.8] Every heard turn also goes to the live feed the review
    // window's far view draws: what the orb did, then the model's verdict.
    if (!orbSimulated() && !typedTurn) {
      const liveId = noteOrbTurn({ text, routed: result.kind, drive: drive !== null, acted });
      if (!acted) {
        const observe = window.mnemo.orbNotebook?.observe;
        if (!observe) settleOrbTurn(liveId, { success: false, error: 'UNAVAILABLE' });
        else {
          observe({ text, router: result.kind, lang: lang ?? 'fr' })
            .then((r) => settleOrbTurn(liveId, r))
            .catch((err: unknown) => {
              console.warn('[voice] crosscheck failed', err);
              settleOrbTurn(liveId, { success: false, error: err instanceof Error ? err.message : String(err) });
            });
        }
      }
    }
    const missed = missedRef.current;
    missedRef.current = acted ? null : heardNow;
    const repair = acted && missed ? repairOf(missed, heardNow, assistantName, lang ?? 'fr') : null;
    if (repair) {
      const { rules, rule } = noteRepair(readLearned(), repair, heardNow.at);
      const count = rule.seen > LEARN_AFTER ? `seen ${rule.seen} times` : rule.seen === LEARN_AFTER ? `${rule.seen}/${LEARN_AFTER}, applies from now` : `${rule.seen}/${LEARN_AFTER}`;
      window.mnemo.logs?.note?.(`[voice] learned: «${rule.from}» → «${rule.to}» (${count})${writeLearned(rules) ? '' : ' — not saved'}`);
    }
    if (drive?.refused) {
      // A correction that could apply to several appointments just written and names
      // none of them: the orb asks which, itself — a planner call here would pick one (doc 168 §12.7).
      const spoken = correctionRefusalLine(drive.refused.titles, t, lang ?? 'fr');
      window.mnemo.logs?.note?.(`[voice] correction refused ${drive.refused.code}: ${drive.refused.titles.join(', ')}`);
      notePendingDetail(null, undefined);
      recordTurn({ role: 'assistant', content: spoken, command: true });
      onDrainRef.current = 'listen';
      enqueue(spoken, 'replace');
      endTurn();
      return;
    }
    if (drive && window.mnemo.orb?.drive) {
      setPhase('thinking');
      // A tap (abortRef) while main works: what it answers later is dropped, never said into the silence.
      // ⚠️ main's steps already sent still run: the agents' door cannot call one back.
      let interrupted = false;
      abortRef.current = () => { interrupted = true; };
      // Bounded (rule 9): a step may wait minutes on the agents' door; the orb never thinks for ever.
      const r: DriveReply = await withDeadlineCode(
        window.mnemo.orb.drive({
          text: drive.text, lang: (lang ?? 'fr').slice(0, 2), ...(drive.appId ? { appId: drive.appId } : {}), ...(drive.answers?.length ? { answers: drive.answers } : {}),
          // The gesture a correction names, and the day named one turn earlier (doc 168 §12.7).
          ...(drive.corrects ? { corrects: drive.corrects } : {}), ...(drive.defaults?.length ? { defaults: drive.defaults } : {}),
          ...(orbSimulated() ? { simulated: true } : {}),
        }),
        'DRIVE_TIMEOUT', ORB_DRIVE_CEILING_MS,
      ).catch((err: unknown) => ({ success: false, error: err instanceof Error ? err.message : String(err) }));
      window.mnemo.logs?.note?.(driveLogLine(r));
      noteDriveVoice(r.success ? r.data : undefined);
      // What ran is retained, tap or not: main's steps already sent ran (doc 168 §12.7).
      noteRecentGestures(r.success ? r.data : undefined);
      abortRef.current = null;
      const heard = !(closingRef.current || interrupted);
      // A question the planner asked waits for the next sentence (set before it is said: an answer may cut in);
      // an answer dropped by a tap asked nothing.
      notePendingDetail(drive, heard && r.success ? r.data : undefined);
      if (!heard) return;
      // The name route (« Irina, … ») hears where the orb searched when nothing can do it (doc 149 §19.5).
      const outcome = driveOutcome(r, drive.fromAsk === true, t, { viaName: result.kind === 'hermes', lang: lang ?? 'fr' });
      if (!outcome.givenBack) {
        recordTurn({ role: 'assistant', content: outcome.spoken, command: true });
        onDrainRef.current = 'listen';
        enqueue(outcome.spoken, 'replace');
        endTurn();
        return;
      }
    } else {
      // Not sent to the drive: it does not answer a question the planner asked.
      notePendingDetail(null, undefined);
    }
    if (result.kind === 'screen') {
      // « Qu'est-ce que je regarde ? » (doc 154 lot 7): the picture is taken and
      // SHOWN in a dialog; nothing leaves before the person presses « Envoyer »
      // there. The orb does not wait on a human: it says where to look.
      const opened = await import('../../../lib/screenLook')
        .then((m) => m.openScreenLook({ question: result.text }))
        .catch((err: unknown) => { console.error('[voice] screen dialog not opened:', err); return false; });
      window.mnemo.logs?.note?.(`[voice] screen look: ${opened ? 'dialog on screen' : 'dialog failed'}`);
      const spoken = t(opened ? 'screenLook.orbOpened' : 'screenLook.orbFailed');
      recordTurn({ role: 'assistant', content: spoken, command: true });
      onDrainRef.current = 'listen';
      enqueue(spoken, 'replace');
      endTurn();
      return;
    }
    if (result.kind === 'routine') {
      // A taught routine (doc 154 lot 5): its steps in order, stopped at the
      // first refusal, and the sentence says which step and why. A routine
      // that launches a program for the first time runs NOTHING here: the
      // confirmation is on screen, and the orb says so instead of waiting.
      // Said at once (« Routine Mode travail lancée »), the outcome at the end:
      // a routine that opens MnemoPlayer can take seconds, and silence reads as deafness.
      enqueue(t('routines.started', { name: result.spoken }), 'replace');
      const start = await startRoutine(result.id).catch((err: unknown) => ({ status: 'failed' as const, code: err instanceof Error ? err.message : String(err) }));
      window.mnemo.logs?.note?.(`[voice] routine ${result.id}: ${start.status}${start.status === 'ran' ? ` (${start.report.stoppedAt === null ? 'all steps' : `stopped at ${start.report.stoppedAt + 1}`})` : ''}`);
      const spoken = startSentence(start, result.spoken, t);
      recordTurn({ role: 'assistant', content: spoken, command: true });
      onDrainRef.current = 'listen';
      enqueue(spoken, 'append');
      endTurn();
      return;
    }
    if (result.kind === 'launch') {
      // A program of the OS shelf, taught in Settings. Main re-checks the id
      // against the shelf; a refusal is spoken, never a name over nothing.
      const r = await window.mnemo.externalApps.launch(result.path);
      window.mnemo.logs?.note?.(`[voice] launch ${result.path}: ${r.success ? 'ok' : `refused (${r.error}${r.detail ? ` — ${r.detail}` : ''})`}`);
      // The chat's sentence, with the code: one refusal, one truth on both
      // surfaces (it said « je n'ai pas réussi à répondre » here before).
      const spoken = r.success ? result.spoken : t('chat.launchFailed', { name: result.spoken, error: r.error ?? 'unknown' });
      recordTurn({ role: 'assistant', content: spoken, command: true });
      onDrainRef.current = 'listen';
      enqueue(spoken, 'replace');
      endTurn();
      return;
    }
    if (result.kind === 'window') {
      // Resolved and answered by the canvas, synchronously: "Fermé" is said
      // only for a window that was there to close.
      const r = requestWindowOp(result.op, result.id ?? null);
      window.mnemo.logs?.note?.(`[voice] window ${result.op} on ${result.id ?? 'the front window'}: ${r.done ? `done (${r.label ?? '?'})` : `refused (${r.reason ?? 'unknown'})`}`);
      const spoken = r.done
        ? result.spoken
        : t(windowOpRefusalKey(r.reason));
      recordTurn({ role: 'assistant', content: spoken, command: true });
      onDrainRef.current = 'listen';
      enqueue(spoken, 'replace');
      endTurn();
      return;
    }
    if (result.kind === 'action') {
      if (result.appId) {
        // An installed cartridge: the launcher the ask line uses, never the
        // canvas toggle (which only knows built-in widget ids). A refusal is
        // SAID — a spoken "Founders Console" over a window that did not open
        // is the control that lies (doc 87 §6).
        const launched = await launchAppById(result.appId, { besideOrb: true });
        if (!launched.success) {
          window.mnemo.logs?.note?.(`[voice] launch "${result.appId}" refused: ${launched.error ?? 'unknown'}${launched.detail ? ` — ${launched.detail}` : ''}`);
          const spoken = t('chat.openFailed', { name: result.spoken, error: launched.error ?? 'unknown' });
          recordTurn({ role: 'assistant', content: spoken, command: true });
          onDrainRef.current = 'listen';
          enqueue(spoken, 'replace');
          endTurn();
          return;
        }
      } else {
        onAction(result.id, { open: true, besideOrb: true });
      }
      if (result.alsoAsk) {
        // « ouvre mon agenda et montre-moi mes rdv » : the window is open, the
        // rest of the sentence is a question — same path as any other one.
        onDrainRef.current = 'listen';
        streamingRef.current = true;
        setPhase('thinking');
        await streamAnswer(result.alsoAsk, result.spoken);
        return;
      }
      // [DOC-183 decision 2] An app a path knows: the orb offers to walk the person through it.
      const offer = result.appId ? offerOnOpen(result.appId, lang) : null;
      if (offer) notePendingDetail(null, undefined);
      // The opening says the app's bare name: a full stop keeps the offer its own sentence.
      const spoken = offer ? `${/[.!?…]$/.test(result.spoken.trim()) ? result.spoken.trim() : `${result.spoken.trim()}.`} ${offer}` : result.spoken;
      recordTurn({ role: 'assistant', content: spoken, command: true });
      onDrainRef.current = 'listen';
      enqueue(spoken, 'replace');
      endTurn();
      return;
    }
    if (result.kind === 'weather') {
      onDrainRef.current = 'listen';
      if (!result.place) {
        // No place said: ask for one, never guess a city. The answer (« Lyon »)
        // finishes the question, as a starter chip's would.
        pendingPrefixRef.current = t('starters.weather.prefix');
        const said = t('voiceAgent.weather.askPlace');
        recordTurn({ role: 'assistant', content: said });
        enqueue(said, 'replace');
        endTurn();
        return;
      }
      const place = result.place;
      const asked = Date.now();
      weatherAskRef.current = asked;
      setWeatherCard({ status: 'loading', place });
      setPhase('thinking');
      void (async () => {
        let res: Awaited<ReturnType<typeof window.mnemo.weather.hourly>>;
        let timer: number | undefined;
        try {
          res = await Promise.race([
            window.mnemo.weather.hourly({ place, lang: (lang ?? 'fr').slice(0, 2) }),
            new Promise<never>((_, rej) => { timer = window.setTimeout(() => rej(new Error('TIMEOUT')), WEATHER_DEADLINE_MS); }),
          ]);
        } catch (err) {
          res = { success: false, error: err instanceof Error ? err.message : String(err) };
        } finally {
          if (timer !== undefined) window.clearTimeout(timer);
        }
        if (weatherAskRef.current !== asked || closingRef.current) return; // a newer question, or the orb closed
        const said = res.success && res.data
          ? spokenWeather(res.data, t, lang ?? 'fr')
          : weatherErrorLine(res.error ?? 'unknown', place, t);
        if (res.success && res.data) setWeatherCard({ status: 'ready', data: res.data });
        else {
          window.mnemo.logs?.note?.(`[voice] weather for «${place}» failed: ${res.error ?? 'unknown'}`);
          setWeatherCard({ status: 'error', place, error: res.error ?? 'unknown' });
        }
        recordTurn({ role: 'assistant', content: said });
        enqueue(said, 'replace');
        endTurn();
      })();
      return;
    }
    if (result.kind === 'hermes') {
      // The words after the name go to the local agent as a RUN (doc 123 lot
      // 1), but only after the card « <name> va faire : … » is answered by a
      // CLICK (doc 123 §10.2): a trusted kind skips the question, never the
      // card's start chain. The run's own approvals stay on the board card.
      // Main pushes no run event, so once started the orb follows the run by
      // polling and speaks its transitions (hermesVoiceTurn).
      setAssistantAsk({ id: Date.now(), request: result.text, simulated: orbSimulated() });
      const said = t('assistant.spokenAsk', { name: assistantName });
      recordTurn({ role: 'assistant', content: said, command: true });
      onDrainRef.current = 'listen';
      enqueue(said, 'replace');
      endTurn();
      return;
    }
    if (result.kind === 'task') {
      // loadTodos is idempotent/shared — safe even if the Todo widget was
      // never opened this session (mutateTodos otherwise refuses to write
      // before the store's first read, see todoStore.ts).
      onDrainRef.current = 'listen';
      (async () => {
        await loadTodos();
        // The DEFAULT list, never the first tab (that is the human's own
        // order), and the confirmation says which list, in the app's language.
        const target = spokenTaskTarget(readTodos(), t);
        // Heard, not typed: the voice's, waiting in « À trier » (doc 170 §6).
        const outcome = await addTaskChecked(target.key, { text: result.text, origin: { by: 'voice' }, triage: true });
        const ok = outcome === 'ok';
        // The store appends: the last task of the list with this text is the one just written.
        const num = ok
          ? listOf(readTodos(), target.key).filter(x => x.text === result.text.trim()).at(-1)?.num
          : undefined;
        // The person's cap (doc 221) is a rule, not a fault: « on réessaie ? »
        // would invite the retry that cannot work.
        const spoken = outcome === 'cap'
          ? t('todo.assist.capRefused')
          : !ok
          ? (t('voiceAgent.answerFailed') || "Désolé, je n'ai pas réussi à répondre. On réessaie ?")
          : num !== undefined
            ? t('todo.board.voice.added', { list: target.label, task: result.text.trim(), num })
            : spokenTaskAdded(t, result.text, target.label, result.spoken);
        recordTurn({ role: 'assistant', content: spoken, command: true });
        enqueue(spoken, 'replace');
        endTurn();
      })();
      return;
    }

    // Streaming conversational answer: sentences play one after another as the
    // model produces them (the gapless pipeline keeps them tight, so no filler
    // is needed to mask latency anymore).
    onDrainRef.current = 'listen';
    streamingRef.current = true;
    setPhase('thinking');
    await streamAnswer(text, undefined, earlyClock);
  }, [widgets, catalogue, custom, assistantName, fixVocab, onAction, enqueue, endTurn, streamAnswer, startListening, t, tTask, stopHermesWatch, recordTurn, handOver, lang, tts.activeKey, tts.loadingKey, dropEarlyAnswer]);

  /** The card was answered: follow the run, or say why nothing started. */
  const onAssistantOutcome = useCallback((o: AssistantOutcome) => {
    if (o.kind === 'started') {
      watchHermesRun(followedRun(o.run, Date.now()));
      // Said, then the orb sleeps until the run ends (drain 'none' = no mic):
      // a task can take minutes, and an orb listening all that time hears the
      // room and calls it a turn.
      announce(t('assistant.startedAway', { name: assistantName }), 'none');
    } else if (o.kind === 'image') {
      // The card stays and shows the picture; the orb says it is there.
      announce(t('assistant.image.doneSpoken'));
    } else if (o.kind === 'refused') {
      announce(t('assistant.refused'));
    } else {
      window.mnemo.logs?.note?.(`[voice] assistant request not started: ${o.error}`);
      announce(o.error === 'GATEWAY_NOT_RUNNING' ? startRefusal(o.error, tTask) : o.line);
    }
    // The card stays, showing its last line, until the next request or the orb closes.
  }, [watchHermesRun, announce, t, tTask, assistantName]);

  // Keep the ref pointing at the latest handler so the listen loop never calls a stale one.
  handleRef.current = handleUtterance;

  /** A starter chip: send its sentence, or say its question and wait for the rest. */
  const onStarter = useCallback((chip: StarterChip) => {
    if (closingRef.current) return;
    setOrbQuiet(false); // a click is the person: an orb an agent opened quietly listens again
    setAsked(true);
    if (chip.kind === 'send') {
      listen.stop();
      if (listenTimerRef.current) { clearTimeout(listenTimerRef.current); listenTimerRef.current = null; }
      typedTurnRef.current = true;
      void handleUtterance(chip.text, null);
      return;
    }
    pendingPrefixRef.current = chip.prefix;
    setTranscript(`${chip.prefix} …`);
    announce(chip.ask, 'listen');
  }, [listen, handleUtterance, announce]);

  /** [DOC-159 C] A typed sentence: the path of a spoken one, the microphone stopped first. */
  const onTyped = useCallback((text: string) => {
    if (closingRef.current) return;
    setOrbQuiet(false); // typing is the person, as a click is
    setAsked(true);
    listen.stop();
    if (listenTimerRef.current) { clearTimeout(listenTimerRef.current); listenTimerRef.current = null; }
    typedTurnRef.current = true;
    void handleUtterance(text, null);
  }, [listen, handleUtterance]);

  // Open / close lifecycle: warm up → listen on open; tear down on close.
  useEffect(() => {
    let cancelled = false;
    if (open) {
      closingRef.current = false;
      historyRef.current = [];
      // A new conversation, a new beat for the name: not every opening greets by name.
      nameSeedRef.current = Math.floor(Math.random() * 0x7fffffff);
      // [DOC-184] Up at once, not after the voice warm-up: the person reads while it loads.
      pendingHeardRef.current = null;
      consentLaterRef.current = false;
      setConsentLater(false);
      consentAskRef.current = orbConsentDue(); setConsentAsk(consentAskRef.current);
      openingPendingRef.current = true;
      // A question the planner asked in an earlier opening is not this conversation's.
      notePendingDetail(null, undefined);
      // Nor is a guided path's question (doc 182 §5).
      resetGuide();
      // [DOC-207] The person's paths as they are now: approved, withdrawn or changed since.
      void refreshUserTrees();
      pendingPrefixRef.current = null;
      setAsked(false);
      quietRelistensRef.current = 0;
      heardSinceStartRef.current = false;
      micDeadSinceStartRef.current = true;
      quietPeakRef.current = null;
      // A new session tries the barge-in microphone again (the other app may be gone).
      bargeInFailedRef.current = false;
      setBargeInFailure(null);
      // Once per opening: does the image chip lead somewhere? Unknown hides it.
      setTasksReady(null);
      window.mnemo.hermes.status()
        .then(r => setTasksReady(r?.success ? !!r.data?.installed : null))
        .catch(err => { console.warn('[voice] task engine status unavailable — image chip hidden', err); setTasksReady(null); });
      streamRef.current = null; streamingRef.current = false; onDrainRef.current = 'listen';
      setTranscript(''); setResponse(''); setError(null); setCreditBlock(null);
      setPhase('loading');
      window.mnemo.profile.get()
        .then((p: unknown) => { nameRef.current = spokenUserName(p); })
        .catch(err => { console.warn('[voice] profile unreadable, the orb addresses no one by name:', err); });
      // Once per open: is there a calibrated voiceprint to compare commands
      // against (doc 31 §13.6)? Read-only on main (no sidecar). Until it
      // answers, and if it fails, no probe clip is kept — an unknown is not a yes.
      speakerCurrentRef.current = false;
      window.mnemo.voiceprint.status()
        .then(r => {
          speakerCurrentRef.current = wantsSpeakerClip(r);
          if (!r?.success) console.warn('[voice] voiceprint status refused — no speaker observation this session', r?.error);
        })
        .catch(err => { speakerCurrentRef.current = false; console.warn('[voice] voiceprint status unavailable — no speaker observation this session', err); });
      // Warm the STT sidecar (spawn Python + import faster-whisper) the moment the
      // orb opens, so the first click doesn't pay the process cold-start. Fire-and-
      // forget; a no-op for cloud/worker STT (only the GPU sidecar and the NPU have a process).
      if (sttHasWarmProcess(readSttModel())) {
        // Watched until it settles: the title bar names this load and its clock.
        const stt = sttEngineName(readSttModel());
        const warm = window.mnemo.stt.warmGpu?.(readSttModel());
        trackWarmup('stt', stt.id, stt.name, warm);
        warm?.catch(() => { /* warms on first use; the title bar says it failed */ });
      }
      // Same reason, other end of the turn: a local voice engine spawns python,
      // imports torch and loads its weights, and doing that on the first
      // sentence TO SPEAK put the whole boot after the model had already
      // answered — 78s of "synthesis" for 2.5s of speech, measured 2026-08-28,
      // which reads as the model thinking. Here it overlaps with the human
      // speaking. No-op for the system voice and for piper, which hold nothing.
      // 🚨 The engine the orb SPEAKS with (readVoiceEngine), not read-aloud's:
      // with a declared split the orb warmed one model and paid the other's
      // cold start on its first word (doc 31 §13.3).
      warmLocalIfConfigured(readVoiceEngine());
      (async () => {
        // The mic opens once the voice can answer: a blue orb over « XTTS-v2 se
        // charge » invited a sentence whose reply waited on the load (field,
        // Tony, 2026-10-18). The warm-up itself still started at open. Bounded:
        // a start that never settles must not keep the orb deaf.
        await waitForWarmup('tts', readVoiceEngine(), VOICE_WARM_WAIT_MS);
        openingPendingRef.current = false;
        if (cancelled) return;
        // [DOC-159 C] A sentence typed while she rested opened this session: it
        // is the first turn, in place of the first listen.
        const first = firstUtteranceRef.current?.trim();
        if (first) { setAsked(true); void handleRef.current(first, null); return; }
        startListening();
      })();
    } else {
      // Mark closing FIRST: it gates startListening/pump/handleUtterance so a
      // transcription or inference that resolves AFTER the orb is closed can't
      // start speaking a reply into a closed orb.
      closingRef.current = true;
      abortRef.current?.();
      dropEarlyAnswer('the orb closed');
      consentAskRef.current = false; setConsentAsk(false); setConsentLater(false); pendingHeardRef.current = null; consentLaterRef.current = false; openingPendingRef.current = false;
      bargeIn.stop();
      if (listenTimerRef.current) { clearTimeout(listenTimerRef.current); listenTimerRef.current = null; }
      streamRef.current = null; streamingRef.current = false;
      listen.stop();
      orbClosed(); // a quiet opening, a simulation and an agent's opening end with the orb (doc 149 §18)
      tts.stop();
      // The run goes on without the orb; its card on the board is the truth.
      if (hermesPollRef.current !== null) { clearInterval(hermesPollRef.current); hermesPollRef.current = null; }
      hermesRunRef.current = null;
      setHermesRun(null);
      // A card not answered when the orb closes is dropped: nothing starts.
      setAssistantAsk(null);
      setWeatherCard(null);
      weatherAskRef.current = 0;
      orbAudioIdle(myId); // closed: the cartridges get their sound back
      setPhase('idle');
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  /**
   * Unconditional teardown on unmount — a SEPARATE effect from the one above.
   *
   * The overlay variant stays mounted for the app's whole life (only its
   * `open` prop toggles), so the branch above always gets to run its real
   * teardown. The inline variant does not: the chat window renders `<VoiceAssistant
   * open .../>` only while its session runs and REMOVES it from the tree
   * the instant `onClose` fires (Esc, the "End" button, or a spoken
   * "goodbye") — so React unmounts this component with `open` still `true`,
   * and the effect above's cleanup ran only `cancelled = true`, never
   * `listen.stop()` / `tts.stop()` / `bargeIn.stop()`. The microphone (and,
   * with barge-in on, a SECOND mic stream) stayed open with nothing on
   * screen still listening.
   *
   * `[]` deps: this must run its cleanup exactly once, on unmount, regardless
   * of how many times `open` has flipped in between.
   */
  useEffect(() => () => {
    closingRef.current = true;
    abortRef.current?.();
    dropEarlyAnswer('the orb closed');
    bargeIn.stop();
    if (listenTimerRef.current) { clearTimeout(listenTimerRef.current); listenTimerRef.current = null; }
    if (hermesPollRef.current !== null) { clearInterval(hermesPollRef.current); hermesPollRef.current = null; }
    listen.stop();
    tts.stop();
    orbAudioIdle(myId); // the inline orb unmounts with `open` still true
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // "Busy" spans the whole spoken turn (the stream pipeline holds
  // loadingKey→activeKey from first push until the last audio finishes after
  // end()); the busy→idle edge fires ONCE per turn → pump does the drain
  // action. Text reveal is per-sentence via the stream's onStart callbacks.
  useEffect(() => {
    const busy = tts.activeKey === 'assistant' || tts.loadingKey === 'assistant';
    speakingRef.current = busy;
    if (prevBusyRef.current && !busy) { pumpRef.current(); }
    prevBusyRef.current = busy;
  }, [tts.activeKey, tts.loadingKey]);

  // The mic goes live only after streamStart (a cold model load takes seconds).
  // Hold "loading" until listening actually turns true, then flip to it — so the
  // orb never shows "listening" while the mic isn't capturing yet.
  useEffect(() => {
    if (listen.listening) setPhase(p => (p === 'loading' ? 'listening' : p));
  }, [listen.listening]);

  // [DOC-180 §44] From the end of the person's sentence to her first spoken word (the
  // transcription, the model's `<think>`, its first sentence), the avatar's face searches
  // her memory. 'thinking' ends when the first sentence's audio starts (stream.push).
  useEffect(() => (open && phase === 'thinking' ? beginThinking('recall') : undefined), [open, phase]);

  // If the wake-up ('loading') drags on, the orb gets visibly impatient (eyes
  // sway, a little "pfff"). Reset the moment we leave loading.
  useEffect(() => {
    if (phase !== 'loading') { setImpatient(false); return; }
    const t = window.setTimeout(() => setImpatient(true), 4500);
    return () => clearTimeout(t);
  }, [phase]);

  // As Mnemosyne's own reply comes in, her face tracks its tone (grin on an
  // upbeat line, concerned on a negative one). Empty response = leave the mood
  // set from the user's utterance.
  useEffect(() => {
    if (response) setMood(detectMood(response));
  }, [response]);

  // Esc closes.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Keep the full-screen orb sized to the viewport across window resizes.
  useEffect(() => {
    const onResize = () => setViewMin(Math.min(window.innerWidth, window.innerHeight));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Freeze the whole app behind the overlay → its canvas/widget animations stop
  // consuming the GPU while the assistant is open (the overlay is portaled to
  // <body>, so it stays visible). This was the real GPU hog, not the orb.
  useEffect(() => {
    // …but NOT for an inline session: it is rendered inside that very root, so
    // hiding it would hide the conversation along with the canvas it is meant
    // to leave usable.
    if (!open || inline) return;
    const root = document.getElementById('root');
    if (!root) return;
    const prev = root.style.display;
    root.style.display = 'none';
    return () => { root.style.display = prev; };
  }, [open, inline]);

  /**
   * One microphone. Opening here ends whatever session was running elsewhere,
   * and a takeover by someone else closes this one — see voiceSession.
   */
  useEffect(() => {
    if (!open) return;
    claimVoiceSession(myId);
    const off = onVoiceTakeover((next) => { if (next !== myId) onClose(); });
    return () => { off(); releaseVoiceSession(myId); };
  }, [open, myId, onClose]);

  // What this turn is doing, for the title bar (lib/voiceTurnStatus).
  useOrbIslandStatus(myId, {
    open, phase, listening: listen.listening, transcribing, error,
    voiceLoading: tts.loadingKey === 'assistant', voicePlaying: tts.activeKey === 'assistant',
    sttModel: readSttModel(),
  }, t);

  // The orb's state colours are the theme's roles (skill style-cartouche §1),
  // resolved to hex because the light derives alpha variants from them.
  const roles = useThemeHex({
    '--accent-danger-text': '#ff5566',
    '--accent-warning-text': '#f5a623',
    '--accent-info-text': '#4ea1ff',
    '--accent': '#8b7bff',
  });

  if (!open) return null;

  // Ambilight color follows the response/state — concrete hex so we can derive
  // alpha variants (var() + hex-alpha concatenation is invalid CSS).
  const orbColor = error ? roles['--accent-danger-text']
    : phase === 'loading' ? roles['--accent-warning-text']  // warming up
    : listen.listening ? roles['--accent-info-text']       // listening
    : phase === 'thinking' ? roles['--accent-warning-text'] // thinking
    : roles['--accent'];                                     // speaking, idle

  // The infinity loader's motion mirrors the state (fast sweep while thinking,
  // synchronized breathing while speaking).
  const infVariant: 'trail' | 'pulse' = phase === 'speaking' ? 'pulse' : 'trail';
  const infSpeed = phase === 'thinking' ? 2.6 : listen.listening ? 1.3 : phase === 'speaking' ? 1.5 : 0.6;

  // The rendered orb size follows the active family's own scale setting — or
  // swallows the whole viewport when that family's full-screen option is on.
  const abstractOrb = face.skin !== 'face';
  // A "full screen" orb has no meaning inside a widget: inline always draws the
  // bounded one, at the size its host measured.
  const fullOrb = inline ? false : (abstractOrb ? face.orbFull : face.faceFull);
  const orbPx = inline
    ? Math.round(orbSize ?? 120)
    : fullOrb ? Math.round(viewMin * 0.98) : Math.round(142 * (abstractOrb ? face.orbScale : face.faceScale));

  // The one orb visual, whatever the family — reused by both layouts below.
  const orbVisual = face.skin !== 'face'
    // Abstract living orb (aurora/nebula/plasma/halo/constellation) —
    // breathes with the phase, amplitude driven by the voice while speaking.
    // [DOC-31 §14.14] Listening reaches the skin too: the storm's arcs run INTO her then.
    ? <OrbSkin skin={face.skin} size={orbPx} phase={listen.listening ? 'listening' : phase} color={orbColor} />
    // Full customizable face (orbFace config) — sphere, eyes, brows,
    // cheeks, lip-synced mouth, all reacting to phase + mood.
    : <OrbFace size={orbPx} phase={phase} color={orbColor} listening={listen.listening} error={!!error} impatient={impatient} mood={mood} config={face} />;

  // The light behind the orb (Settings › Voice › orb studio). It finds the orb by
  // `data-orb-anchor` in the box it fills; the layer reads the chosen look itself,
  // so the orb gains no hook.
  const aura = <OrbAuraLayer phase={listen.listening ? 'listening' : phase} color={orbColor} />;

  const statusText = consentLater && orbConsent.due ? t('voice.consent.laterStatus', { name: assistantName })
    : error ? `⚠ ${error}`
    // A run is followed and the orb is not listening: say who is working, not
    // « J'écoute » (field 2026-10-04) nor « Touchez l'orbe ».
    : hermesRun && !listen.listening && phase !== 'speaking'
      ? tTask('voiceAgent.hermes.working', { seconds: Math.max(0, Math.floor((Date.now() - hermesRun.startedAt) / 1000)) })
    : phase === 'loading' ? (t('voiceAgent.loading') || 'Waking up the model…')
    : listen.listening ? (t('voiceAgent.listeningAuto') || 'Listening…')
    : phase === 'thinking' ? (t('voiceAgent.thinking') || 'Thinking…')
    : phase === 'speaking' ? (t('voiceAgent.speaking') || 'Speaking…')
    // [DOC-159 C] « Touche l'orbe pour parler » to someone she cannot hear is a lie.
    : micOff ? t('voice.typed.noMic')
    : (t('voiceAgent.tapToSpeak') || 'Tap the orb to talk');

  const onOrbClick = () => {
    if (listen.listening || phase === 'speaking' || phase === 'thinking') {
      // Interrupt everything → idle. A tap is the person: a simulated turn ends here too.
      setOrbQuiet(false);
      endOrbSim();
      abortRef.current?.();
      bargeIn.stop();
      if (listenTimerRef.current) { clearTimeout(listenTimerRef.current); listenTimerRef.current = null; }
      streamRef.current = null; streamingRef.current = false; onDrainRef.current = 'none';
      listen.stop(); tts.stop(); orbAudioIdle(myId); setPhase('idle');
    } else {
      // A tap is the person: the orb an agent opened quietly listens again.
      // [DOC-184] After « Later », a tap brings the consent back.
      consentLaterRef.current = false;
      setOrbQuiet(false);
      endOrbSim();
      quietRelistensRef.current = 0; // a tap is a fresh start for the silence count
      heardSinceStartRef.current = false;
      micDeadSinceStartRef.current = true;
      quietPeakRef.current = null;
      startListening();
    }
  };

  /** The orb you press to talk. `glow` is the light's reach: a bare orb lives in a window barely wider than she is. */
  const orbButton = (glow: number) => (
    <button
      onClick={onOrbClick}
      aria-label={t('voice.orbAria')}
      data-orb-anchor
      style={{
        // Each family carries its own full-screen size (orbs default bigger).
        width: orbPx + 8, height: orbPx + 8, borderRadius: '50%', cursor: 'pointer', padding: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        // Pressable even inside a box that takes no click (the bare pinned orb, doc 156 §6).
        pointerEvents: 'auto',
        // Face and abstract skins draw their own sphere → keep the button bg
        // transparent (just the outer glow).
        background: 'transparent',
        border: 'none',
        boxShadow: `0 0 ${glow}px ${orbColor}55`,
        animation: 'assistantOrbIdle 3s ease-in-out infinite',
        transition: 'box-shadow 300ms',
      }}
    >
      {orbVisual}
    </button>
  );

  // [DOC-184] Accepted: the orb starts where it was stopped, with the sentence
  // that waited if there was one. Later: it rests and the status says why.
  const resumeAfterConsent = () => {
    if (!consentAskRef.current) return; // already resumed by the other path
    consentAskRef.current = false; setConsentAsk(false); setConsentLater(false); consentLaterRef.current = false;
    const held = pendingHeardRef.current;
    pendingHeardRef.current = null;
    if (held) { setAsked(true); void handleRef.current(held, null); }
    else if (!openingPendingRef.current) startListening();
  };
  resumeRef.current = resumeAfterConsent;
  const consentModal = open && consentAsk ? (
    <OrbConsentModal
      mode="ask"
      onAccepted={resumeAfterConsent}
      onDismiss={() => {
        consentAskRef.current = false; setConsentAsk(false); setConsentLater(true); consentLaterRef.current = true;
        pendingHeardRef.current = null;
        window.mnemo.logs?.note?.('[voice] orb consent closed without accepting: the orb rests');
      }}
    />
  ) : null;

  const column = (
      <div onClick={e => e.stopPropagation()} style={{
        position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center',
        gap: inline ? 10 : 24,
        // Inline fills the box it was handed; the overlay centres a column in a
        // whole screen. Same content, two very different amounts of room.
        width: inline ? '100%' : 'min(820px, 86vw)',
        padding: inline ? 12 : 24,
        // Over the full-screen orb the column must not eat its clicks — only the
        // response box (scrollable) stays interactive.
        ...(fullOrb ? { paddingBottom: 40, pointerEvents: 'none' as const } : {}),
      }}>
        {/* Once per language learned on 2026-10-16: « tell us when I get it wrong » (doc 121 §10.7). */}
        {/* [DOC-184] Asked before the first conversation; the language notice waits for it. */}
        {consentModal}
        {!orbConsent.due && <OrbLanguageNotice lang={lang} onLeaveOrb={onClose} />}
        {/* Keeps the cloud model's connection warm while listening (doc 149 §19.2). */}
        <OrbNetWarm active={listen.listening} />
        <OrbPresence phase={presencePhaseOf(phase, listen.listening)} />
        {!fullOrb && orbButton(64)}

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 18 }}>
          {/* Loading/thinking indicator — OFF the face, next to the status text. */}
          {(phase === 'thinking' || phase === 'loading') && (
            <InfinityLoader size={22} color={orbColor} variant={infVariant} speed={infSpeed} />
          )}
          <div style={{ fontSize: 13, color: error ? 'var(--accent-danger-hover, #ff6666)' : 'var(--text-secondary)', textAlign: 'center' }}>
            {statusText}
          </div>
        </div>
        {bargeInFailure && (
          <div data-testid="orb-bargein-off" role="status" style={{ fontSize: 11, color: 'var(--text-secondary)', textAlign: 'center', lineHeight: 1.45 }}>
            {t('voiceAgent.bargeInOff')} {t(`voice.wake.err.${bargeInFailure}`)}
          </div>
        )}
        {/* The voice holds the graphics card: images and indexing wait (doc 178 §4.5). */}
        <OrbCardPause />

        {assistantAsk && (
          <div style={{ pointerEvents: 'auto', width: '100%', display: 'flex', justifyContent: 'center' }}>
            <AssistantConfirmCard
              key={assistantAsk.id}
              requestId={assistantAsk.id}
              name={assistantName}
              request={assistantAsk.request}
              t={t}
              locale={lang}
              onOutcome={onAssistantOutcome}
              alwaysAsk={assistantAsk.simulated === true}
            />
          </div>
        )}

        {!asked && !hostHoldsText && (
          <StarterChips
            title={t('starters.title')}
            chips={starterChips({ t, assistantName, tasksReady, locale: lang ?? 'fr' })}
            disabled={phase === 'speaking' || phase === 'thinking'}
            onPick={onStarter}
          />
        )}

        {weatherCard && (
          <div style={{ pointerEvents: 'auto', width: '100%', display: 'flex', justifyContent: 'center' }}>
            <WeatherCard state={weatherCard} t={t} locale={lang ?? 'fr'} />
          </div>
        )}

        {hermesRun && (listen.listening || phase === 'speaking') && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
            {tTask('voiceAgent.hermes.working', { seconds: Math.max(0, Math.floor((Date.now() - hermesRun.startedAt) / 1000)) })}
          </div>
        )}

        {transcript && !hostHoldsText && <div style={{ fontSize: 15, color: 'var(--text-primary)', textAlign: 'center', lineHeight: 1.5 }}>“{transcript}”</div>}

        {response && !hostHoldsText && (
          <div style={{
            fontSize: 15, color: 'var(--text-secondary)', textAlign: 'center', lineHeight: 1.65,
            padding: '20px 26px', borderRadius: 16, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
            width: '100%', maxHeight: inline ? 180 : fullOrb ? '34vh' : '50vh', overflowY: 'auto',
            ...(fullOrb ? { pointerEvents: 'auto' as const } : {}), // scrollable over the full orb
          }}>{response}</div>
        )}

        {/* A refusal for want of credit: the packs, one press from their
            confirmation. In a chat the host draws them under the message. */}
        {creditBlock && response && !hostHoldsText && (
          <div data-testid="voice-credit-packs" style={{ pointerEvents: 'auto', width: '100%' }}>
            <CreditPacks />
          </div>
        )}

        {inline && typedField && (
          <OrbTypedField
            onSubmit={onTyped}
            disabled={phase === 'thinking' || phase === 'speaking'}
            // A conversation a typed sentence opened, or one with no microphone:
            // the next sentence is typed, so the field is ready for it.
            autoFocus={!!firstUtterance || micOff}
          />
        )}

        {inline ? (
          // There is no backdrop to click here, and Esc belongs to the canvas
          // while you keep working — so the way out has to be visible.
          <button
            onClick={onClose}
            style={{
              fontSize: 11, padding: '4px 12px', borderRadius: 999, cursor: 'pointer',
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {t('voiceAgent.stop') || 'End'}
          </button>
        ) : (
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {t('voiceAgent.hint') || 'Speak naturally — say “open notes” or just chat. Say “goodbye” or press Esc to end.'}
          </div>
        )}
      </div>
  );

  // Bare: the orb and its light alone, until something needs words (see `bare`).
  // The host hears it from the same child in both layouts, at the same place,
  // so a switch between them never reads as the session ending.
  // [DOC-184] The consent needs words: the bare orb asks its host for room.
  const wordless = inline && !compact && bare && !typedField && !assistantAsk && !error && !bargeInFailure
    && !consentAsk && !(consentLater && orbConsent.due);
  const wordsReport = inline && !compact && bare && onNeedsWords
    ? <NeedsWords needs={!wordless} onChange={onNeedsWords} />
    : null;
  if (wordless) {
    return (
      <div data-testid="voice-bare" style={{
        position: 'relative', width: '100%', height: '100%', minHeight: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {wordsReport}
        <OrbNetWarm active={listen.listening} />
        <OrbPresence phase={presencePhaseOf(phase, listen.listening)} />
        {/* [DOC-31 §14.14] Her light centred on her by layout, a sphere turning:
            the measured one was drawn beside her on the board (field 2026-10-16). */}
        <OrbAuraLayer phase={listen.listening ? 'listening' : phase} color={orbColor} around={orbPx + 8} />
        {orbButton(24)}
        {/* Bare has no status line: the amber orb names what it waits on here. */}
        <OrbIsland t={t} orbPx={orbPx} />
      </div>
    );
  }

  // Compact: one row over a window that shows the conversation itself. The
  // session is still running, so the mic's state and the way out stay on
  // screen; the confirmation card too, since it waits on a click.
  if (compactRow) {
    return (
      <div data-testid="voice-compact" style={{
        display: 'flex', flexDirection: 'column', gap: 6, width: '100%',
        padding: '6px 10px', borderBottom: '1px solid var(--border-subtle)',
        background: 'var(--bg-panel)',
      }}>
        {consentModal}
        <OrbNetWarm active={listen.listening} />
        <OrbPresence phase={presencePhaseOf(phase, listen.listening)} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <button
            onClick={onOrbClick}
            aria-label={t('voice.orbAria')}
            style={{
              width: orbPx + 4, height: orbPx + 4, borderRadius: '50%', cursor: 'pointer', padding: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              background: 'transparent', border: 'none', boxShadow: `0 0 16px ${orbColor}55`,
            }}
          >
            {orbVisual}
          </button>
          <div style={{
            flex: 1, minWidth: 0, fontSize: 12,
            color: error ? 'var(--accent-danger-hover, #ff6666)' : 'var(--text-secondary)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {hermesRun
              ? tTask('voiceAgent.hermes.working', { seconds: Math.max(0, Math.floor((Date.now() - hermesRun.startedAt) / 1000)) })
              : statusText}
          </div>
          <button
            onClick={onClose}
            style={{
              fontSize: 11, padding: '3px 10px', borderRadius: 999, cursor: 'pointer', flexShrink: 0,
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {t('voiceAgent.stop') || 'End'}
          </button>
        </div>
        {weatherCard && <WeatherCard state={weatherCard} t={t} locale={lang ?? 'fr'} />}
        {assistantAsk && (
          <AssistantConfirmCard
            key={assistantAsk.id}
            requestId={assistantAsk.id}
            name={assistantName}
            request={assistantAsk.request}
            t={t}
            locale={lang}
            onOutcome={onAssistantOutcome}
            alwaysAsk={assistantAsk.simulated === true}
          />
        )}
      </div>
    );
  }

  // Inline: no portal, no backdrop, nothing hidden. The conversation lives in
  // the host's box and the rest of the app keeps working — which is the whole
  // point of this variant.
  if (inline) {
    return (
      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        width: '100%', height: '100%', minHeight: 0, overflowY: 'auto',
        position: 'relative',
      }}>
        {wordsReport}
        {/* The same breakdown of the wait the fullscreen session has had all
            along. It was written for both and rendered by one: pressing the orb
            on the canvas showed a single frozen word while a model load that
            can take minutes ran behind it — the exact picture this component
            exists to replace, on the path where it happens most. */}
        {aura}
        <TurnPipeline active={phase === 'thinking' || phase === 'loading'} side="left" t={t} />
        {column}
      </div>
    );
  }

  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 13000,
        // No backdrop-filter: it re-blurs the whole screen behind every frame the
        // orb animates → maxes the (integrated) GPU. A near-opaque bg looks the same.
        background: 'var(--voice-stage)',
        // Full-screen orb → the dialogue column docks to the bottom, over the orb.
        display: 'flex', alignItems: fullOrb ? 'flex-end' : 'center', justifyContent: 'center',
        overflow: 'hidden',
        animation: 'mnemoTipFade 160ms ease',
      }}
    >
      {/* Ambilight — ambient glow that bleeds the state color across the screen */}
      <div
        aria-hidden
        style={{
          position: 'absolute', left: '50%', top: '46%', width: 560, height: 560,
          borderRadius: '50%', pointerEvents: 'none', filter: 'blur(44px)',
          // Brighter + faster pulse while speaking → the light "reacts" to her voice.
          background: `radial-gradient(circle, ${orbColor}${phase === 'speaking' ? 'aa' : '66'} 0%, ${orbColor}${phase === 'speaking' ? '33' : '22'} 38%, transparent 70%)`,
          animation: `ambilightBreathe ${phase === 'speaking' ? '1.4s' : '3.4s'} ease-in-out infinite`,
          transition: 'background 400ms ease',
        }}
      />

      {/* The light behind the orb, over the ambilight and under everything else. */}
      {aura}

      {/* What the wait is made of. Docked to the side so arriving steps never
          shift the transcript or the reply, and inert to clicks so it can never
          steal a tap meant for the orb. */}
      <TurnPipeline active={phase === 'thinking' || phase === 'loading'} side="left" t={t} />

      {/* Full-screen orb: its own viewport-filling layer BEHIND the dialogue;
          the whole screen becomes the tap-to-talk target (Esc still closes). */}
      {fullOrb && (
        <button
          onClick={e => { e.stopPropagation(); onOrbClick(); }}
          aria-label={t('voice.orbAria')}
          data-orb-anchor
          style={{
            position: 'absolute', inset: 0, padding: 0, border: 'none', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'transparent',
          }}
        >
          {orbVisual}
        </button>
      )}

      {column}

      {/* The orb on the agent door (doc 149 §18): a child, so the orb gains no hook. */}
      <OrbTurnSink
        interpret={(said) => interpretVoice(said, widgets, t, catalogue, custom, assistantName)}
        wouldDrive={(said, routed) => driveCandidate(said, routed, assistantName) !== null}
        handle={(said) => handleRef.current(said, null)}
        isBusy={() => speakingRef.current || streamingRef.current || closingRef.current || phase === 'thinking'}
        stopMic={() => listen.stop()}
      />
    </div>,
    document.body,
  );
}
