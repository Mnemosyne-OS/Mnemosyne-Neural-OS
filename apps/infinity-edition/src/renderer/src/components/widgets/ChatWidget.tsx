// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatWidget — Connected to window.mnemo.model.infer with real streaming.
 *
 * Pipeline:
 *   1. Builds a custom Mnemosyne system prompt (user name + language)
 *   2. Aggregates conversation history as context (last 10 messages)
 *   3. Fires model:infer → tokens streamed via model:inferChunk
 *   4. Displays each token in real-time in the response bubble
 *   5. Error handling: displays error messages inline in the chat
 *   6. RAG sources displayed in collapsible detail per message
 *
 * Submodules live in ./chat/ : prompt builders, markdown archiver,
 * conversation manager hook, vault scope hook, and presentational pieces.
 */
import { readCommandsMode, resolveCommands } from '../../lib/harnessPrefs';
import { useState, useRef, useEffect, useCallback, useMemo, type RefObject } from 'react';
import WidgetShell from './WidgetShell';
import ChatSidebar from './ChatSidebar';
import { useHoverTip } from './chat/useHoverTip';
import { ChatQuickRail } from './chat/ChatQuickRail';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import { useI18n } from '../../i18n/useI18n';
import ChatFar from './chat/ChatFar';
import { useChatFarTools } from './chat/useChatFarTools';
import { isFreshConversation } from './chat/chatFarToolsModel';
import type { ThinkingMode } from './chat/thinkingModes';
import VoiceMemoryModal from '../shell/voice/VoiceMemoryModal';
import { voiceMemoryVerdict, voiceFloorGb, type MemoryVerdict } from '../shell/voice/voiceMemoryGate';
import type { VoiceTurn } from '../shell/voice/VoiceAssistant';
import { readSttModel, isGpuSidecarModel, sttWeightsGb } from './chat/sttModels';
import { readLocalEngine, localTtsWeightsGb } from './chat/localTtsEngines';
import { readTtsEngine } from './chat/ttsPreferences';
import ChatMiniOrb from './chat/ChatMiniOrb';
import { useFarView } from '../../hooks/useFarView';
import { ALL_ACTIONS, requestVoiceAction, requestWindowOp, windowOpRefusalKey, type WindowOp } from '../../lib/keybindings';
import { interpretTypedCommand, interpretTypedWindowOp, interpretTypedLaunch, interpretTypedRoutine, buildOpenedNote, extractHermesRequest, isQuestionForOrb, screenLookRequest } from '../shell/voice/voiceCommands';
import { StarterChips } from '../shell/voice/StarterChips';
import { starterChips, type StarterChip } from '../../lib/starterChips';
import { useAssistantName } from '../../hooks/useAssistantName';
import { AssistantConfirmCard, type AssistantOutcome } from '../shell/assistant/AssistantConfirmCard';
import { isImageCreation } from '../../lib/imageDefault';
import { useIntentCatalogue } from '../../hooks/useIntentCatalogue';
import { useTaughtCommands } from '../../lib/routines';
import { startRoutine, startSentence } from '../../lib/routineRun';
import { beginThinking } from '../../lib/assistantThinking';
import { launchAppById } from './launchApp';

/** What "open the notes" may reach — the same set the fullscreen assistant has. */
const VOICE_WIDGET_ACTIONS = ALL_ACTIONS
  .filter(a => a.group === 'widget')
  .map(a => ({ id: a.id, label: a.label ?? a.id }));
/** The line written for a typed window operation, from the canvas's answer. */
const WINDOW_OP_KEYS: Record<WindowOp, string> = {
  close: 'chat.windowClosed',
  fullscreen: 'chat.windowFullscreen',
  restore: 'chat.windowRestored',
};
import { ChatHeaderActions } from './chat/ChatHeaderActions';
import { ChatToolbox } from './chat/ChatToolbox';
import { ChatActionBar } from './chat/ChatActionBar';
import { useTaskPlan } from './chat/useTaskPlan';
import TaskPlanDialog from './chat/TaskPlanDialog';
// [CHAT-OPS] Asking for a change and having it happen. The decision layer
// only; every act it proposes is one the MCP door already performs.
import { useChatOps, useOpsRequest } from './chat/useChatOps';
import { detectOpsIntent } from './chat/chatOpsIntent';
import { opsLog } from './chat/chatOpsLog';
import { OPS_TURN_NOTICE, type ProposedChange } from './chat/chatOpsPlan';
import { applyChanges } from './chat/chatOpsApply';
import ChatOpsDialog from './chat/ChatOpsDialog';
import { ObsidianConversationExport } from './chat/ObsidianConversationExport';
import { useTodoStore } from './todo/todoStore';
import { useAgendaStore } from './agenda/agendaStore';
import { importTaskPlan, type TaskPlan } from './todo/todoPlan';
import { categoriesOf, catLabel } from './todo/todoShared';
import { resolveFocusStrategy } from './chat/retrievalPrefs';
import { WIDE_READING_PX, sideAnswerIndex, creditBlockField, type FocusedNode, type Message } from './chat/chatTypes';
import { ChatSidePanel } from './chat/ChatSidePanel';
import { buildDocumentBlock, toInferMedia } from './chat/attachmentUtils';
import { useChatAttachments } from './chat/useChatAttachments';
import { useChatSettings, WEB_ACTIVE_MAX_K } from './chat/useChatSettings';
import { ChatComposer } from './chat/ChatComposer';
import { ChatIntelligenceGate } from './chat/ChatIntelligenceGate';
import { ChatWebPrereqNotice } from './chat/ChatWebPrereqNotice';
import { useIntelligenceReadiness } from './chat/useIntelligenceReadiness';
import { useStickyScroll } from './chat/useStickyScroll';
import { gatherExternalContext } from './chat/externalContext';
import { composeTurnSystemPrompt, buildTypedCommandsBlock } from './chat/turnPrompt';
import { buildDayContext } from './chat/dayContext';
import { dayRouteText } from '../shell/voice/orbQuestion';
import { buildLensBlock } from './chat/mbtiLens';
import { buildContextPrompt, compactTurnText, composeInferencePrompts, composeTurnHead } from './chat/promptBuilders';
import { useCompactChatRef } from '../shell/voice/orbTone';
import { useConversationManager } from './chat/useConversationManager';
import { useVaultScope } from './chat/useVaultScope';
import { ChatScopePill } from './chat/ChatScopePill';
import { pruneOrgSelection, pruneScope, scopeModeOf, turnScopeStamp } from './chat/chatScopeSelection';
import { useScopeAttention } from './chat/useScopeAttention';
import { useAutoScope } from './chat/useAutoScope';
import { ChatModelPill } from './chat/ChatModelPill';
import { useInferenceRunner, abortActiveStream, type InferRequest } from './chat/useInferenceRunner';
import { useAltResponse } from './chat/useAltResponse';
import { useChatActions } from './chat/useChatActions';
import { useChatModelState } from './chat/useChatModelState';
import { useChatLiveConfig } from './chat/useChatLiveConfig';

import { ChatMessages } from './chat/ChatMessages';
import { FocusedNodeBadge } from './chat/FocusedNodeBadge';
import SaveToVaultDialog from './chat/SaveToVaultDialog';
import { noteUserWords } from '../../lib/userVoice';

interface ChatWidgetProps {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
  /** Spawn a new chat widget on the canvas */
  onSpawnChat?: () => void;
  /** Open the Vault widget on the canvas */
  /** Pre-focus the chat on a graph node's memory (e.g. Neural Map → "open a chat here"). */
  initialFocusedNode?: FocusedNode;
  /**
   * Tells the canvas the node was cleared, so it leaves the widget's ROW too.
   * `initialFocusedNode` is persisted with the layout and read only at mount:
   * without this, the ✕ on the badge lasted until the next remount (close and
   * reopen from the dock, a desktop switch, the next boot) and the node came
   * back every time (field 2026-09-05).
   */
  onClearFocusedNode?: () => void;
}

export default function ChatWidget(props: ChatWidgetProps) {
  const { t, lang } = useI18n();
  // Every window this install can open, cartridges included — what a typed
  // command may name, and what the model is told it can suggest.
  const catalogue = useIntentCatalogue(lang);
  // Taught commands AND enabled routines (doc 154 lot 5): the orb reads the same list.
  const custom = useTaughtCommands();
  // Typed « Irina, cherche … » goes to the assistant like the spoken one (doc 123 §10.1).
  const assistantName = useAssistantName();
  // True for a local model flagged compactVoice or compactChat: the names line and the short commands block.
  const compactModelRef = useCompactChatRef();
  const [assistantAsk, setAssistantAsk] = useState<{ id: number; request: string } | null>(null);

  // ── Persisted UI settings (top-K, query/RAG/thinking modes, web, voice…) ─────
  // All localStorage-backed knobs + their persist effects live in useChatSettings.
  const settings = useChatSettings();
  // Can anything answer a question at all? Only consulted on first run: it decides
  // whether the composer is shown or replaced by the intelligence gate.
  const readiness = useIntelligenceReadiness();
  const gated = readiness.firstRun
    && (readiness.verdict === 'none' || readiness.verdict === 'exhausted' || readiness.verdict === 'offline');
  const {
    topK, setTopK, queryMode, setQueryMode, ragStrategy, ragFocusK,
    thinkingMode, setThinkingMode, lambda, setLambda,
    webMode, setWebMode, webActive, openMind, setOpenMind, verifyMode, setVerifyMode, voiceMode, setVoiceMode,
    imageRecall, setImageRecall,
    // setCompanionVoice is NOT destructured: the toggle is wired straight from
    // `settings` into ChatHeaderActions, so a local binding here is dead weight.
    companionVoice,
    mbtiLens, setMbtiLens,
  } = settings;

  // ── Conversation-scoped + runtime + model state (NOT persisted knobs) ───────
  // Conversation memorization is ON by default ('live'): a memory OS that
  // forgets its own conversations unless the user finds a buried toggle is
  // broken by default. Loading an old conversation still restores ITS saved mode.
  const [vecMode, setVecMode] = useState<VectorizationMode>('live');
  // targetVaultId = memorization WRITE target; ragScopeVaultIds = RAG READ scope.
  // These are INDEPENDENT — conflating them silently killed federated recall (the
  // scope got locked to the vectorization target). See ChatScopePill.
  // The read scope is a SET: [] = federated, ['disabled'] = no RAG, otherwise the
  // chosen vaults (chat/chatScopeSelection owns the vocabulary).
  const [targetVaultId, setTargetVaultId] = useState<string>('');
  const [ragScopeVaultIds, setRagScopeVaultIds] = useState<string[]>([]);
  const [isVectorizing, setIsVectorizing] = useState(false);
  const [isExtractingFacts, setIsExtractingFacts] = useState(false);
  const [webSearching, setWebSearching] = useState(false);

  // ── Attachments (images/video for vision + documents for inline analysis) ───
  const {
    attachments, setAttachments, mediaInputRef,
    openMediaPicker, onMediaInputChange, attachDocument, removeAttachment, onInputPaste, onInputDrop,
  } = useChatAttachments(props.id, (draft) => {
    // A routed document's draft (doc 214 D9): only into an EMPTY composer, so
    // a question already being typed is never overwritten.
    setInput(prev => (prev.trim() ? prev : draft));
    requestAnimationFrame(() => inputRef.current?.focus());
  });
  // What the active model can do, and the K clamp its real context window imposes.
  const { profile, modelMode, sysMem, caps, localMaxK } = useChatModelState({ topK, setTopK });
  // The two settings the chat must FOLLOW while it is open (web search + soul).
  const { webConfigured, webProvider, triggerWords, personaBlock } = useChatLiveConfig();
  // Warn if media is attached that the current model can't use.
  const showVisionWarn =
    (attachments.some(a => a.kind === 'image') && !caps.canImage) ||
    (attachments.some(a => a.kind === 'video') && !caps.canVideo);


  // ── Messages / streaming state ──────────────────────────────────────────────
  // A new chat opens empty: a canned greeting said nothing about the person and
  // still went into every saved conversation and every prompt's history.
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  // While a reply is written, the face on the backdrop thinks (doc 180 §28).
  useEffect(() => (isStreaming ? beginThinking() : undefined), [isStreaming]);

  /**
   * Distance swaps the conversation for her orb, and the orb can start a spoken
   * turn that does NOT take over the screen — the point being that the canvas
   * stays usable while you talk.
   */
  const far = useFarView(props.id);
  const [canvasVoice, setCanvasVoice] = useState(false);
  /** Full screen: the conversation is laid out to be read, not squeezed. */
  const [isMax, setIsMax] = useState(false);
  /** Full screen: the answer the reader clicked, for the side panel. null = the latest. */
  const [pickedAnswer, setPickedAnswer] = useState<number | null>(null);
  /**
   * A spoken turn becomes a chat message, pill and all: the session writes the
   * transcript here so that zooming in on the window reads it. Saved with the
   * conversation like any typed line. An answer that was an action keeps its
   * `command` flag: a session made only of those is filed in the command
   * history, not among the conversations.
   */
  const appendVoiceTurn = useCallback(function appendVoiceTurnImpl(turn: VoiceTurn) {
    const content = turn.content.trim();
    if (!content) return;
    setMessages(prev => [...prev, {
      role: turn.role === 'user' ? 'user' : 'mnemosyne', content, spoken: true,
      ...(turn.command ? { command: true } : {}),
      ...(turn.aside ? { aside: true } : {}),
      // A spoken refusal for want of credit gets the chat's doors, packs first.
      ...(turn.creditBlock ? { creditBlock: turn.creditBlock } : {}),
    }]);
  }, []);
  /**
   * The memory warning standing between the press and the session, or null.
   *
   * Pressing the orb was the only model-loading entry point in the app with no
   * gate at all: one press can spawn a Whisper sidecar, a llama worker holding
   * a GGUF and a TTS tower, two of them fire-and-forget. It now looks first —
   * and only warns, never refuses: see voiceMemoryGate.
   */
  // The To-do and the Agenda, read live for the [TODAY] block of a turn and for
  // the task-plan dialog's list picker. 🪤 Declared HERE, above the send
  // callback: they used to sit further down, next to the JSX that consumed them,
  // and a callback cannot close over a const declared after it.
  const todoStore = useTodoStore();
  const agendaStore = useAgendaStore();

  const [memoryWarning, setMemoryWarning] = useState<Extract<MemoryVerdict, { kind: 'short' }> | null>(null);

  /**
   * Read what this press would load, ask whether there is room, and either
   * start or raise the warning. Everything unmeasurable resolves to "unknown",
   * which starts the session — a sensor we could not read is not a reason to
   * stand between someone and their assistant.
   */
  const startVoice = useCallback(async function startVoiceImpl() {
    let sttFloorGb: number | null = null;
    let ttsFloorGb: number | null = null;
    try {
      const sttId = readSttModel();
      if (isGpuSidecarModel(sttId)) sttFloorGb = sttWeightsGb(sttId);
      // Warmed at session open now, so it belongs in the number.
      if (readTtsEngine() === 'local') ttsFloorGb = localTtsWeightsGb(readLocalEngine());

      // The floor first, and the machine only if there is something to weigh it
      // against. On a default install nothing about to start declares a size,
      // so the press costs no extra IPC at all rather than a system-memory read
      // whose answer could not change anything.
      const floorGb = voiceFloorGb({ sttFloorGb, ttsFloorGb });
      // The verdict, in the log. A gate that decides in silence cannot be told
      // apart from a gate that is not wired: the first time this shipped, the
      // dialog did not appear on a machine at 85% memory and there was nothing
      // anywhere to say which of the three floors had come back null.
      // Renderer console lines land in the main log, so this is readable after
      // the fact rather than only with devtools open.
      console.info(`[VOICE-MEM] floors stt=${sttFloorGb} tts=${ttsFloorGb} → ${floorGb}`);
      if (floorGb === null) { setCanvasVoice(true); return; }

      const ram = await window.mnemo.model.getSystemRam();
      const freeGb = typeof ram?.freeGb === 'number' && Number.isFinite(ram.freeGb) ? ram.freeGb : null;
      const verdict = voiceMemoryVerdict(freeGb, floorGb);
      console.info(`[VOICE-MEM] free=${freeGb} floor=${floorGb} → ${verdict.kind}`);
      if (verdict.kind === 'short') { setMemoryWarning(verdict); return; }
    } catch (err) {
      // The check failing is not the session failing. Log it and open.
      console.error('[VOICE] memory pre-flight failed:', err);
    }
    setCanvasVoice(true);
  }, []);
  /*
   * Zooming back in used to END the spoken session — the reasoning being that
   * the orb it belongs to was gone and a microphone left open behind a panel
   * nobody is looking at is not a feature.
   *
   * The premise was wrong: a session in flight KEEPS the orb on screen at any
   * zoom (see the render branch below), so the microphone is never behind
   * anything. What the rule actually did was cut a conversation in the middle
   * because the wheel moved (field 2026-08-28) — and the wheel moves for
   * reasons that have nothing to do with the conversation, like going to look
   * at something while she answers.
   *
   * A spoken session now ends the way it began: by a human saying so.
   */
  const scrollRef    = useRef<HTMLDivElement>(null);
  const inputRef     = useRef<HTMLTextAreaElement>(null);
  const cleanupRef   = useRef<(() => void) | null>(null);

  const [selectedNode, setSelectedNode] = useState<FocusedNode | null>(props.initialFocusedNode ?? null);

  useEffect(() => {
    const handleNodeSelected = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail && detail.node) {
        setSelectedNode(detail.node);
      } else {
        setSelectedNode(null);
      }
    };
    window.addEventListener('mnemo:node-selected', handleNodeSelected);
    return () => window.removeEventListener('mnemo:node-selected', handleNodeSelected);
  }, []);

  const { onClearFocusedNode } = props;
  const clearFocusedNode = useCallback(() => {
    setSelectedNode(null);
    // The row too, or the node is back at the next remount (see the prop).
    onClearFocusedNode?.();
    window.dispatchEvent(new CustomEvent('mnemo:node-selected', { detail: { node: null } }));
  }, [onClearFocusedNode]);

  // Ref to trigger inference OUTSIDE of setState — avoids double call in StrictMode
  const pendingInfer = useRef<InferRequest | null>(null);


  // ── Vault RAG scope (list + weights sync + toggle) ──────────────────────────
  // The scope hook clears a stale selection if the vault vanishes — point it at
  // the READ scope, since a dangling read scope is what breaks retrieval.
  const { vaultList, orgSpaces, orgConnected, weights: vaultWeights } = useVaultScope(useCallback(
    (known: string[]) => setRagScopeVaultIds(prev => pruneScope(prev, known)),
    [],
  ));

  // [ORG-SERVER] The organisation server's spaces ticked for this window (doc 271 §6.1).
  // Their own state, never part of the local scope: that scope is a VIEW of the
  // vaults' attention (useScopeAttention), which knows nothing of a server space,
  // and a projection would drop the tick or, worse, mute every local vault. They
  // are ADDED to whatever the local scope reads, and never saved with the
  // conversation: a reopened conversation does not ask the server on its own.
  const [orgScopeIds, setOrgScopeIds] = useState<string[]>([]);
  // Disconnected: the selection empties (it could no longer be unticked, the family
  // being gone). A space the account no longer lists leaves it. An EMPTY list while
  // still connected (server unreachable at start) keeps it: main says why it was not read.
  useEffect(() => {
    setOrgScopeIds(prev => pruneOrgSelection(prev, orgSpaces.map(s => s.id), orgConnected));
  }, [orgSpaces, orgConnected]);
  // Labels under an answer name the server's spaces too; nothing else reads this list.
  const labelVaultList = useMemo(() => (orgSpaces.length ? [...vaultList, ...orgSpaces] : vaultList), [vaultList, orgSpaces]);

  // ── The pill is a VIEW of the attention ─────────────────────────────────────
  // Which vaults answer had two writers that never spoke — the pad's attention
  // and this scope — so soloing a vault over there narrowed every answer while
  // the pill went on saying « Tous ». One stored fact now, two editors, and the
  // one the human touched last wins. Rules + traps: chat/useScopeAttention.
  const { applyScope, setScopeFromConversation } = useScopeAttention({
    vaultList, weights: vaultWeights, scope: ragScopeVaultIds, setScope: setRagScopeVaultIds,
  });

  // AUTO: the human said the model may pick the vaults itself, question by
  // question. One extra call before the answer, and it always falls back to
  // federated — chat/useAutoScope carries the rules and what it may never see.
  const autoScope = useAutoScope();

  // Memorization WRITE target: '' = auto, which the main process routes to the
  // dedicated "Conversations" vault (created on first use). Deliberately NOT
  // "first vault in the list" — that dumped conversations into arbitrary
  // domain vaults depending on mount order. The user can still pick a
  // specific vault per conversation in the toolbox ("Conversations (auto)"
  // is the default option there).

  // ── Conversation lifecycle (history, autosave, CRUD) ────────────────────────
  const {
    convId,
    convList,
    showHistory,
    setShowHistory,
    newConversation,
    loadConversation,
    deleteConversation,
    renameConversation,
    setConversationColor,
    togglePinned,
    protectedLock,
    lockProtected,
    clearProtectedLock,
  } = useConversationManager({
    messages, setMessages, isStreaming,
    vecMode, setVecMode,
    targetVaultId, setTargetVaultId,
    ragScopeVaultIds, setRagScopeVaultIds: setScopeFromConversation,
    inputRef, t,
  });

  // The alt tab (a second opinion against the OTHER read-scope) lives in
  // chat/useAltResponse — including the [VAULT-GOV] refusal path it must render.
  const { switchTab } = useAltResponse({
    messages, setMessages, isStreaming, setIsStreaming, vaultList, cleanupRef,
    personaBlock, mbtiLens, profile, lang, topK, queryMode, thinkingMode,
    lambda, openMind, voiceMode, companionVoice, protectedLock, t,
  });

  // Follow the stream ONLY while the reader is at the bottom. Scrolling up to read a
  // long answer while it is still being written must not be undone by the next token.
  const { stuck, jumpToBottom, stick } = useStickyScroll(scrollRef, messages);

  // The side panel follows the conversation: a new question, or another
  // conversation, drops the reader's pick and the panel returns to the latest.
  const questionCount = messages.reduce((n, m) => n + (m.role === 'user' ? 1 : 0), 0);
  useEffect(() => { setPickedAnswer(null); }, [convId, questionCount]);
  const sideIdx = sideAnswerIndex(messages, pickedAnswer);

  // Auto-grow the input textarea up to a max height (resets when cleared on send)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input]);

  // Cleanup on unmount. Closing the widget mid-answer used to only drop the
  // chunk/stage listeners (`cleanupRef.current?.()`), leaving the underlying
  // model call — local compute, or a billed cloud request — running to
  // completion with nobody left to show it: chat is the app's most
  // expensive surface, and a stream nobody watches still spends tokens.
  // `abortActiveStream` is a no-op when nothing is streaming.
  useEffect(() => () => abortActiveStream(cleanupRef), []);

  // ── Streaming inference engine (startInfer + stop) ──────────────────────────
  // [VAULT-GOV] An answer grounded in a protected vault locks the CONVERSATION, on
  // any route. Dated once, at the first such answer.
  const onGrounding = useCallback(
    (vaults: string[]) => lockProtected(vaults, new Date().toISOString()),
    [lockProtected],
  );
  // [DOC-129] Read when a verdict comes back, to tell "still on screen" (its autosave
  // writes it) from "switched away" (its file must be written).
  const currentConversationId = useRef(convId);
  currentConversationId.current = convId;
  const { startInfer, stop, retryWithProtectedConsent } = useInferenceRunner({ setMessages, setIsStreaming, cleanupRef, inputRef, onGrounding, currentConversationId, widgetId: props.id });

  // Inference trigger — executed ONCE after setState
  // Replaces setTimeout(() => startInfer(...), 0) which could run 2x
  // in StrictMode / Concurrent React (the real double-response bug)
  useEffect(() => {
    if (!pendingInfer.current) return;
    const req = pendingInfer.current;
    pendingInfer.current = null;
    startInfer(req);
  }, [messages, startInfer]); // Trigger inference on messages update

  // [CHAT-OPS] "Move my Tuesday appointment", "tick that off". The two files
  // are already IN the turn (chat/dayContext) and the app already knows how to
  // change them (the ops door an MCP agent uses); what was missing between the
  // two is noticing the request and drafting the change.
  //
  // 🚨 The draft runs AFTER the answer, never beside it: `model.infer` shares
  // one lock with the streaming turn, and a second call in flight would either
  // queue behind it or fight it for the same worker.
  const chatOps = useChatOps();
  const opsStores = useCallback(() => ({
    todo: todoStore.data, todoReady: todoStore.status === 'ready',
    agenda: agendaStore.data, agendaReady: agendaStore.status === 'ready',
  }), [todoStore.data, todoStore.status, agendaStore.data, agendaStore.status]);
  const onOpsRequest = useCallback((request: string) => {
    void chatOps.run(request, opsStores(), t, lang);
  }, [chatOps, opsStores, t, lang]);
  const askOps = useOpsRequest(isStreaming, onOpsRequest);

  const send = useCallback(async (overrideText?: string) => {
    const text = (typeof overrideText === 'string' ? overrideText : input).trim();
    if ((!text && attachments.length === 0) || isStreaming || webSearching) return;
    // The avatar's face reads what they wrote and mirrors its tone faintly (doc 180 §46), whatever
    // the turn becomes below (a command, a request card, an answer): the orb notes every turn too.
    noteUserWords(text);
    // [TYPED-COMMAND] "ouvre mon agenda", typed. The spoken assistant has run
    // this for weeks; the written chat handed the same words to the model,
    // which answered that it cannot open windows (field, Tony, 2026-09-17:
    // « tu l'as en vocal pas en écrit »). Same interpreter, same catalogue,
    // same event the far-view orb rides. No inference, no memory read: the
    // turn is answered by the window appearing, and the line says which one.
    // [TYPED-COMMAND] close / fullscreen / restore, on a named window or on the
    // one used last. The canvas answers synchronously, and the line says what
    // it did — or that no such window was open (never "Fermé" over nothing).
    // [TYPED-COMMAND] a taught phrase that launches a program of the OS shelf.
    // [TYPED-COMMAND] a taught routine (doc 154 lot 5): its steps, then one
    // line that says they all ran or which one stopped it and why.
    // [TYPED-COMMAND] « qu'est-ce que je regarde ? » (doc 154 lot 7): the screen
    // dialog opens; the picture is shown there and leaves only on its « Envoyer ».
    if (attachments.length === 0 && screenLookRequest(text)) {
      setInput('');
      const opened = await import('../../lib/screenLook')
        .then((m) => m.openScreenLook({ question: text }))
        .catch((err: unknown) => { console.error('[CHAT] screen dialog not opened:', err); return false; });
      opsLog(`typed screen look: ${opened ? 'dialog on screen' : 'dialog failed'}`);
      setMessages(prev => [
        ...prev,
        { role: 'user' as const, content: text },
        { role: 'mnemosyne' as const, ...(opened ? {} : { error: true }), content: t(opened ? 'screenLook.chatOpened' : 'screenLook.orbFailed') },
      ]);
      stick();
      return;
    }
    const routine = attachments.length === 0 ? interpretTypedRoutine(text, custom) : null;
    if (routine) {
      setInput('');
      const start = await startRoutine(routine.id).catch((err: unknown) => ({ status: 'failed' as const, code: err instanceof Error ? err.message : String(err) }));
      opsLog(`typed routine ${routine.id}: ${start.status}${start.status === 'ran' ? ` (${start.report.stoppedAt === null ? 'all steps' : `stopped at ${start.report.stoppedAt + 1}`})` : ''}`);
      const failed = start.status === 'missing' || start.status === 'failed' || (start.status === 'ran' && start.report.stoppedAt !== null);
      setMessages(prev => [
        ...prev,
        { role: 'user' as const, content: text },
        { role: 'mnemosyne' as const, ...(failed ? { error: true } : {}), content: startSentence(start, routine.spoken, t) },
      ]);
      stick();
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    const launch = attachments.length === 0 ? interpretTypedLaunch(text, custom) : null;
    if (launch) {
      const r = await window.mnemo.externalApps.launch(launch.path);
      opsLog(`typed launch ${launch.path}: ${r.success ? 'ok' : `refused (${r.error}${r.detail ? ` — ${r.detail}` : ''})`}`);
      setInput('');
      setMessages(prev => [
        ...prev,
        { role: 'user' as const, content: text },
        r.success
          ? { role: 'mnemosyne' as const, content: t('chat.launched', { name: launch.spoken }) }
          : { role: 'mnemosyne' as const, error: true, content: t('chat.launchFailed', { name: launch.spoken, error: r.error }) },
      ]);
      stick();
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    const winOp = attachments.length === 0 ? interpretTypedWindowOp(text, VOICE_WIDGET_ACTIONS, catalogue, custom) : null;
    if (winOp) {
      const r = requestWindowOp(winOp.op, winOp.id ?? null);
      opsLog(`typed window ${winOp.op} on ${winOp.id ?? 'the front window'}: ${r.done ? `done (${r.label ?? '?'})` : `refused (${r.reason ?? 'unknown'})`}`);
      setInput('');
      setMessages(prev => [
        ...prev,
        { role: 'user' as const, content: text },
        r.done
          ? { role: 'mnemosyne' as const, content: t(WINDOW_OP_KEYS[winOp.op], { name: r.label ?? '' }) }
          : { role: 'mnemosyne' as const, error: true, content: t(windowOpRefusalKey(r.reason)) },
      ]);
      stick();
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    const typed = attachments.length === 0 ? interpretTypedCommand(text, VOICE_WIDGET_ACTIONS, catalogue, custom) : null;
    if (typed) {
      opsLog(`typed command — opening "${typed.id}"${typed.alsoAsk ? ' (first clause; the sentence goes to the model too)' : ''}`);
      if (typed.appId) {
        // An installed cartridge: the launcher the ask line uses, never the
        // canvas toggle (which only knows built-in widget ids). A refusal is
        // said in the conversation, with its code.
        const launched = await launchAppById(typed.appId);
        if (!launched.success) {
          opsLog(`launch "${typed.appId}" refused: ${launched.error ?? 'unknown'}${launched.detail ? ` — ${launched.detail}` : ''}`);
          setInput('');
          setMessages(prev => [
            ...prev,
            { role: 'user' as const, content: text },
            { role: 'mnemosyne' as const, error: true, content: t('chat.openFailed', { name: typed.spoken, error: launched.error ?? 'unknown' }) },
          ]);
          return;
        }
      } else {
        requestVoiceAction(typed.id, { open: true });
      }
    }
    // A bare command is answered by the window itself. A compound sentence
    // ("ouvre mon agenda et dis-moi…") opened its window above and goes on as
    // an ordinary turn, with a note telling the model what just happened.
    if (typed && !typed.alsoAsk) {
      setInput('');
      setMessages(prev => [
        ...prev,
        { role: 'user' as const, content: text },
        { role: 'mnemosyne' as const, content: t('chat.openedWindow', { name: typed.spoken }) },
      ]);
      stick();
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    // [ASSISTANT] « Irina, cherche les horaires du musée » — the name first,
    // like the orb (doc 123 §10.1). A bare command above already won; what is
    // left becomes the card « <name> va faire : … », answered by a click. The
    // card lives beside the composer and never in the message list: a saved
    // conversation must not carry a button that could start a run again.
    const named = attachments.length === 0 && !typed ? extractHermesRequest(text, assistantName) : null;
    // A QUESTION after the name is answered here, from memory, like the orb
    // does; only a request becomes a task (field 2026-10-04).
    // A NEW picture needs no name: « crée une image de chat » typed alone went
    // to the chat model, which answered with an invented « /imagine » command
    // and drew nothing (field 2026-11-13). The card asks how before anything.
    const pictureAsk = attachments.length === 0 && !typed && !named && isImageCreation(text) ? text.trim() : null;
    const forAssistant = named && !isQuestionForOrb(named) ? named : pictureAsk;
    if (forAssistant) {
      opsLog(`assistant request (${forAssistant.length} chars) — card shown`);
      setInput('');
      setMessages(prev => [...prev, { role: 'user' as const, content: text }]);
      setAssistantAsk({ id: Date.now(), request: forAssistant });
      stick();
      return;
    }
    setInput('');
    const sentAttachments = attachments;
    setAttachments([]);
    const docBlock = buildDocumentBlock(sentAttachments);
    const media = toInferMedia(sentAttachments, caps); // caps-filtered (image/video)
    const hasVisual = sentAttachments.some(a => a.kind === 'image' || a.kind === 'video');
    // Model-facing instruction when the user sent only an attachment (no text).
    const promptText = text || (hasVisual ? t('chat.defaultAnalyzeImage') : t('chat.defaultAnalyzeDoc'));

    const history = messages;                  // snapshot before this turn
    const fNode = selectedNode ?? undefined;
    const activeVaultIds = vaultList.filter(v => v.state === 'ACTIVE').map(v => v.id);
    // The scope is a SET. `vaultIds` is what main actually runs (one query per
    // vault, results concatenated); `tgt` stays the first id so everything still
    // written against a single vault — the web-context gatherer, the message
    // badge — keeps naming a real vault instead of nothing.
    const scopeMode = scopeModeOf(ragScopeVaultIds);
    // AUTO resolves below, once the bubble is on screen: the routing call takes
    // a second or two, and a press that shows nothing reads as a press that did
    // nothing. `let` for that one reason.
    let scopeIds = scopeMode === 'focus' ? ragScopeVaultIds : [];
    const disableRAG = scopeMode === 'off';
    const streamIdx = history.length + 1;       // [...history, userMsg] → bubble lands here
    // The scope stamped on the answer. Rebuilt after an AUTO pick, so the badge
    // names the vaults that were actually read — and says nobody typed them.
    const scopeStamp = (ids: string[]) =>
      turnScopeStamp(ids, { disableRAG, activeVaultIds, auto: scopeMode === 'auto' });

    // 1) User message + streaming bubble appear immediately (no wait on the web).
    setMessages([
      ...history,
      { role: 'user' as const, content: text, focusedNode: fNode, attachments: sentAttachments.length ? sentAttachments : undefined },
      {
        role: 'mnemosyne' as const, content: '', streaming: true,
        pipelineStage: scopeMode === 'auto'
          ? 'scope_pick'
          : webMode === 'on' ? 'web_search' : webMode === 'auto' ? 'memory_search' : 'embedding',
        ragScope: scopeStamp(scopeIds),
        activeTab: 'current' as const,
      },
    ]);
    setIsStreaming(true);
    stick();   // the user's own turn: always bring them back down
    requestAnimationFrame(() => inputRef.current?.focus());

    // 1.2) AUTO — ask the model which vaults this question needs. An empty
    //      verdict is federated, never "no memory": every failure of the router
    //      leaves MORE memory in reach, not less (chat/useAutoScope).
    if (scopeMode === 'auto') {
      const verdict = await autoScope.pick(promptText, vaultList);
      scopeIds = verdict.vaultIds;
      setMessages(prev => prev.map((m, i) => (
        i === streamIdx ? { ...m, ragScope: scopeStamp(scopeIds), pipelineStage: 'memory_search' } : m
      )));
    }
    const tgt = scopeIds[0];

    // 1.5) Everything this turn looks at outside memory: a pasted page, a web search,
    //       or neither. Routing, progress and the merged sources panel live in
    //       chat/externalContext.ts.
    const external = await gatherExternalContext(promptText, {
      webMode, webConfigured, triggerWords, vaultId: tgt, queryMode,
      onStage: stage => setMessages(prev => prev.map((m, i) => i === streamIdx ? { ...m, pipelineStage: stage } : m)),
      onSearching: setWebSearching,
      t,
    });

    // 2) Queue inference. Setting pendingInfer before the setMessages below lets the
    //    effect above fire startInfer once; the stage resets so the memory pipeline shows.
    const contextBlock = [external.urlBlock, external.webBlock].filter(Boolean).join('\n');
    // The user's own To-do and Agenda, live. 🚨 Deliberately NOT part of
    // `contextBlock`: that variable decides `hasExternalContext`, which tells the
    // model whether anything was fetched from OUTSIDE. This came from two files on
    // their own disk, and letting it flip that flag would have the model reporting
    // a web search that never ran.
    // A short reply to the chat's own closing question is routed with it, as on
    // the orb (orbQuestion.dayRouteText): « oui, montre-moi » after « tu veux voir
    // tes tâches ? » gets the detail; « non merci » does not.
    const dayRoute = dayRouteText(promptText, history);
    const day = buildDayContext(
      {
        todo: todoStore.data, todoReady: todoStore.status === 'ready',
        agenda: agendaStore.data, agendaReady: agendaStore.status === 'ready',
      },
      dayRoute.text,
      t,
    );
    if (day.block) console.info(`[DAY-CONTEXT] ${day.decision}${dayRoute.answered ? ` (read with the chat's question, ${dayRoute.answered.length} chars)` : ''}`);
    // [CHAT-OPS] Did they just ask for a CHANGE? Decided without a model, on a
    // closed vocabulary: this runs on every turn, including the ones that are
    // only questions. `askOps` holds the request until this turn answer is
    // finished; the notice below only stops that reply from denying what the
    // dialog is about to offer.
    const opsIntent = detectOpsIntent(promptText);
    // 🎭 The refusal is journalled too, with the half it DID find. "Nothing
    // happened" and "it did not read this as a request" are the two things a
    // field trial has to tell apart, and only one of them is a defect.
    if (opsIntent.wanted) {
      opsLog(`"${opsIntent.action}" + "${opsIntent.object}" — a change was asked for`);
      askOps(promptText);
    } else {
      opsLog(`not read as a request for a change (act: ${opsIntent.action ?? 'none'}, subject: ${opsIntent.object ?? 'none'}) — the toolbox button forces it`);
    }
    const chatCommandsBlock = (form: 'full' | 'short' | 'off'): string => form === 'off' ? ''
      : buildTypedCommandsBlock({ windowLabels: catalogue.map(e => e.label), taughtPhrases: custom.map(c => c.phrase), assistantName, lang, compact: form === 'short' });
    const systemPrompt = composeTurnSystemPrompt({
      profile, lang, thinkingMode, openMind, voiceMode, companionVoice, personaBlock,
      lensBlock: buildLensBlock(mbtiLens),
      hasExternalContext: contextBlock.length > 0,
      // The [TODAY] block is NOT external context (see above) — but the
      // no-live-source notice lists "schedules" among what cannot be looked
      // up, so it has to be told the agenda in front of it is the exception.
      hasDayContext: day.block.length > 0,
      question: promptText,
      // [DOC-207] Settings › Harness: auto (the model's size decides), full, short or none.
      commandsBlock: chatCommandsBlock(resolveCommands(readCommandsMode('chat'), compactModelRef.current)) + (typed?.alsoAsk ? buildOpenedNote(typed.spoken) : ''),
    });
    // Attached documents go into the MODEL prompt only: their extracted text would
    // dominate the query vector and make the memory search miss the actual topic.
    // A small local model gets both names right before the question (chat/promptBuilders.compactTurnText).
    const basePrompt = buildContextPrompt(history, compactTurnText(promptText, { compact: compactModelRef.current, assistantName, profile }), fNode) + docBlock;
    // [MEASURED 2026-08-03] The lens no longer drives retrieval — coupling an
    // archetype to λ/strategy cost up to −31 pts on factual recall (bench
    // campaign, docs/papers/personality-conditioned-retrieval/). The lens keeps
    // its voice (lensBlock above); retrieval follows the pinned strategy or the
    // thinking mode, and nothing else.
    const focus = { strategy: resolveFocusStrategy(ragStrategy, thinkingMode), lambda };
    const { prompt, ragQuery } = composeInferencePrompts(
      composeTurnHead(contextBlock, day.block, opsIntent.wanted ? OPS_TURN_NOTICE : ''),
      basePrompt, promptText);

    pendingInfer.current = {
      prompt,
      ragQuery,
      systemPrompt, streamIdx,
      reqTopK: webActive ? Math.min(topK, WEB_ACTIVE_MAX_K) : topK,
      reqQueryMode: queryMode,
      vaultId: tgt,
      // Sent only for a real subset: with one vault `vaultId` already says it,
      // and main gives `vaultIds` precedence — passing a single-element list
      // would be two ways of saying the same thing, free to disagree later.
      vaultIds: scopeIds.length > 1 ? scopeIds : undefined,
      // [ORG-SERVER] Added to the local scope, read by the server (doc 271 §6).
      orgSpaces: !disableRAG && orgScopeIds.length > 0 ? orgScopeIds : undefined,
      disableRAG, userText: promptText, reqRerank: { lambda: focus.lambda },
      // [THEIA] OFF takes the visual channel out of the turn entirely — no
      // query, no thumbnails, and nothing about images in the prompt.
      disableImageRecall: !imageRecall,
      // Focus precedence: a strategy the user PINNED always wins. Left on 'auto', an
      // active lens drives it — that is what makes an archetype more than a costume.
      // With no lens either, the Mode de pensée decides, exactly as before.
      // `k` stays undefined on purpose: the main-side gearbox sizes it to the model, and
      // a lens has no business second-guessing that.
      ragSelect: {
        strategy: focus.strategy,
        k: typeof ragFocusK === 'number' ? ragFocusK : undefined,
      },
      images: media.length ? media : undefined,
      // [VAULT-GOV] What earlier turns of THIS conversation read. The guard is per
      // turn, the rolling history is per conversation: without this, a turn answered
      // locally from the journal comes back inside the next prompt with nothing left
      // to say where it came from.
      conversationLockVaults: protectedLock?.vaults,
      // [DOC-129] Verified answers: main keeps what this turn read, for the check.
      verify: verifyMode,
      conversationId: convId,
    };
    setMessages(prev => prev.map((m, i) => i === streamIdx ? { ...m, pipelineStage: 'embedding', webSearch: external.panel } : m));
    // setAttachments: raw useState setter from useChatAttachments, stable by
    // contract — declaring it costs nothing and keeps the rule honest.
  }, [askOps, catalogue, custom, assistantName, input, attachments, setAttachments, caps, isStreaming, webSearching, stick, personaBlock, mbtiLens, webMode, webActive, webConfigured, triggerWords, openMind, verifyMode, convId, voiceMode, companionVoice, imageRecall, messages, profile, lang, topK, queryMode, ragScopeVaultIds, ragStrategy, ragFocusK, vaultList, autoScope, thinkingMode, lambda, selectedNode, protectedLock, orgScopeIds, t,
    // 🪤 The DATA and the STATUS, never the store objects: `useTodoStore`
    // returns `{ ...snapshot, reload }`, a fresh object on every render, so
    // depending on it would rebuild `send` on every render for nothing.
    todoStore.data, todoStore.status, agendaStore.data, agendaStore.status,
    // A ref: stable, read at send time. Named so the rule stays honest.
    compactModelRef]);

  /**
   * Does the image starter chip lead somewhere? Asked once per chat window;
   * unknown hides the chip (a button that leads to a refusal reads as broken).
   */
  const [tasksReady, setTasksReady] = useState<boolean | null>(null);
  useEffect(function readTasksReadyImpl() {
    let alive = true;
    window.mnemo.hermes.status()
      .then(r => { if (alive) setTasksReady(r?.success ? !!r.data?.installed : null); })
      .catch(err => { console.warn('[chat] task engine status unavailable — image chip hidden', err); });
    return () => { alive = false; };
  }, []);

  /** A starter chip: send its sentence, or put its beginning in the composer. */
  const onStarter = useCallback(function onStarterImpl(chip: StarterChip) {
    if (chip.kind === 'send') { void send(chip.text); return; }
    setInput(`${chip.prefix} `);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }, [send]);

  /** The assistant card was answered: one line in the conversation says what happened, the card goes. */
  const onAssistantOutcome = useCallback(function onAssistantOutcomeImpl(o: AssistantOutcome) {
    const line = o.kind === 'started' ? t('assistant.started', { name: assistantName })
      : o.kind === 'image' ? t('assistant.image.done', { model: o.model })
      : o.kind === 'refused' ? t('assistant.refused') : o.line;
    opsLog(`assistant request ${o.kind}${o.kind === 'failed' ? ` (${o.error})` : ''}`);
    setMessages(prev => [...prev, {
      role: 'mnemosyne' as const, content: line,
      ...(o.kind === 'failed' ? { error: true } : {}),
      // The picture stays in the conversation once the card goes.
      ...(o.kind === 'image' ? { generatedImage: { path: o.path, model: o.model } } : {}),
    }]);
    // A picture can land after a newer request replaced its card: that card stays.
    setAssistantAsk(prev => (o.kind !== 'started' && o.requestId !== undefined && prev && prev.id !== o.requestId ? prev : null));
    stick();
  }, [t, assistantName, setMessages, stick]);

  // ── Save a reply to a vault (write_note_to_vault skill) ─────────────────────
  const {
    saveDraft, saveToVault, confirmSave, cancelSave, onVectorizeNow, onExtractFacts,
  } = useChatActions({
    vaultList, targetVaultId, convId, messages, setMessages,
    isVectorizing, setIsVectorizing, isExtractingFacts, setIsExtractingFacts, t,
  });

  // [TASK-PLAN] "Make tasks out of what we said." The model drafts, the human
  // approves in TaskPlanDialog, and only then does the backlog change (doc 96
  // §13). Reading the store here is what makes the dialog's list chips real —
  // and mounting it is what asks for the file, so a plan never lands on an
  // unread backlog.
  const taskPlan = useTaskPlan();
  const onPlanTasks = useCallback(() => {
    void taskPlan.run(messages, lang);
  }, [taskPlan, messages, lang]);
  const onCreateTasks = useCallback(async (plan: TaskPlan) => {
    // The human read this plan and pressed Create: it is not triaged (doc 170).
    const result = await importTaskPlan({ ...plan, origin: { by: 'chat' } }, t);
    if (result.ok) {
      setMessages(prev => [...prev, {
        role: 'mnemosyne',
        content: t('chat.taskPlan.done', { count: result.added, list: result.label }),
      }]);
    }
    return result;
  }, [t, setMessages]);
  useEffect(function sayTaskPlanErrorImpl() {
    if (!taskPlan.error) return;
    // The refusal is said in the conversation, where the button was pressed.
    setMessages(prev => [...prev, {
      role: 'mnemosyne', error: true,
      content: t(`chat.taskPlan.err.${taskPlan.error}`) + (taskPlan.errorDetail ? ` (${taskPlan.errorDetail})` : ''),
      // Refused for want of credit: the doors under it, as under a refused turn.
      ...creditBlockField(taskPlan.creditRefusal),
    }]);
    taskPlan.clear();
  }, [taskPlan.error, taskPlan.errorDetail, taskPlan, t, setMessages]);

  // The toolbox button: the same draft, asked for by hand. The detector reads a
  // closed vocabulary, and a vocabulary is never every sentence — without this,
  // a request it does not recognise has no way in at all.
  const onAskOps = useCallback(function onAskOpsImpl() {
    const lastUser = [...messages].reverse().find(m => m.role === 'user' && m.content);
    if (!lastUser) return;
    void chatOps.run(lastUser.content, opsStores(), t, lang);
  }, [messages, chatOps, opsStores, t, lang]);
  const onApplyOps = useCallback(async (changes: ProposedChange[]) => {
    const report = await applyChanges(changes, t);
    // Said in the conversation, where the request was made — and it names the
    // refusals, because a batch reported as "done" is how four changes out of
    // five disappear under a green sentence.
    setMessages(prev => [...prev, {
      role: 'mnemosyne',
      content: report.failed > 0
        ? t('chat.ops.doneWithFailures', { applied: report.applied, failed: report.failed })
        : t('chat.ops.done', { applied: report.applied }),
    }]);
    return report;
  }, [t, setMessages]);
  useEffect(function sayOpsErrorImpl() {
    if (!chatOps.error) return;
    setMessages(prev => [...prev, {
      role: 'mnemosyne', error: true,
      content: t(`chat.ops.err.${chatOps.error}`) + (chatOps.errorDetail ? ` (${chatOps.errorDetail})` : ''),
      ...creditBlockField(chatOps.creditRefusal),
    }]);
    chatOps.clear();
  }, [chatOps.error, chatOps.errorDetail, chatOps, t, setMessages]);


  // Header actions: new chat + history toggle + vec mode + streaming indicator
  const headerTip = useHoverTip();
  // Safe max K for the toolbox slider: local models are capped to what the real
  // (possibly degraded) context window holds; web-active turns clamp further.
  const maxSafeK = useMemo(function maxSafeKImpl() {
    const localBase = sysMem < 24 ? 5 : 10;
    const base = modelMode === 'local'
      ? (localMaxK != null ? Math.min(localBase, localMaxK) : localBase)
      : 100;
    return webActive ? Math.min(base, WEB_ACTIVE_MAX_K) : base;
  }, [sysMem, modelMode, localMaxK, webActive]);


  // [DOC-59 §6.11] The icons under her orb seen from afar: the orb's ring row,
  // on this window's own setters (the pill and the rail write the same facts).
  const onFarThinkingMode = useCallback((m: ThinkingMode, l: number) => { setThinkingMode(m); setLambda(l); }, [setThinkingMode, setLambda]);
  const farTools = useChatFarTools({
    fresh: isFreshConversation(messages),
    streaming: isStreaming,
    newConversation,
    scopeIds: ragScopeVaultIds,
    onScope: applyScope,
    vaultList,
    thinkingMode,
    onThinkingMode: onFarThinkingMode,
  });

  // The header keeps the state dot and nothing else — every control moved into
  // the settings rail (see ChatHeaderActions).
  const headerActions = (
    <ChatHeaderActions
      t={t}
      headerTip={headerTip}
      isVectorizing={isVectorizing}
      isStreaming={isStreaming}
      webSearching={webSearching}
    />
  );

  /**
   * The full settings panel, built here and handed to the rail whole.
   *
   * It needs a dozen values the rail has no reason to know (vault list, K
   * ceiling, vectorisation target, the extract handlers). Passing the rendered
   * node keeps that wiring where the state already lives, instead of turning the
   * rail into a passthrough for props it never reads.
   */
  const toolbox = (
    <ChatToolbox
      t={t}
      thinkingMode={settings.thinkingMode}
      lambda={settings.lambda}
      onThinkingMode={(m, l) => { settings.setThinkingMode(m); settings.setLambda(l); }}
      onLambda={settings.setLambda}
      topK={settings.topK}
      maxSafeK={maxSafeK}
      onTopK={settings.setTopK}
      queryMode={settings.queryMode}
      onQueryMode={settings.setQueryMode}
      ragStrategy={settings.ragStrategy}
      onRagStrategy={settings.setRagStrategy}
      ragFocusK={settings.ragFocusK}
      onRagFocusK={settings.setRagFocusK}
      vecMode={vecMode}
      onVecMode={(m) => setVecMode(m as VectorizationMode)}
      vaultList={vaultList.map(v => ({ id: v.id, name: v.name }))}
      targetVaultId={targetVaultId}
      onTargetVault={setTargetVaultId}
      isVectorizing={isVectorizing}
      onVectorizeNow={onVectorizeNow}
      webMode={settings.webMode}
      onWebMode={settings.setWebMode}
      webConfigured={webConfigured}
      openMind={settings.openMind}
      onOpenMind={settings.setOpenMind}
      companionVoice={settings.companionVoice}
      onCompanionVoice={settings.setCompanionVoice}
      liveThinking={settings.liveThinking}
      onLiveThinking={settings.setLiveThinking}
    />
  );

  // When the history sidebar is open, the chat column must stay readable. Grow
  // the widget to fit the (persisted) sidebar width + a comfortable chat column.
  const historyMinWidth = useMemo(function historyMinWidthImpl() {
    const saved = Number(localStorage.getItem('mnemo:chat_sidebar_w'));
    const sidebar = Number.isFinite(saved) && saved >= 170 && saved <= 420 ? saved : 230;
    // sidebar + ~340px reading column + the settings panel unfolded (42 + a 13px
    // handle), which is real width in the flow rather than an overlay.
    return sidebar + 340 + 55;
  }, []);

  return (
    <>
      <style>{`
        @keyframes cursor-blink {
          0%,100% { opacity: 1 } 50% { opacity: 0 }
        }
        .streaming-cursor::after {
          content: '▋';
          animation: cursor-blink 0.6s step-end infinite;
          color: var(--accent-violet, #7c4dff);
          font-size: 0.85em;
          margin-left: 2px;
        }
        .conv-row:hover .conv-del { opacity: 0.6 !important; }
        .conv-row:hover .conv-del:hover { opacity: 1 !important; color: hsla(0,70%,65%,1) !important; }
      `}</style>

      <WidgetShell
        {...props}
        icon="◎"
        title="Mnemosyne OS"
        // Its body becomes her orb past the threshold — no glyph over it, and
        // no frame either: from across the board she is a thing sitting on the
        // plane, not a rectangle containing a picture of one. The window's own
        // handles still size her, which is how she becomes a small mark or a
        // landmark on the board.
        hasFarView
        bareFarView
        /*
         * Rolled up, the chat is her orb rather than a bar reading "Mnemosyne
         * OS". A conversation collapsed to a title bar says nothing a
         * conversation is about, and the orb is what you actually look for on
         * the board. The shell draws it as a square with no container, resizable
         * on its own — so it can be scenery or a landmark, the human's call.
         */
        miniView={<ChatMiniOrb />}
        headerActions={headerActions}
        initW={460}
        initH={560}
        minW={356}
        /*
         * The settings rail stacks 12 buttons — ~370px — and it CANNOT scroll:
         * any overflow on that column clips the panels that open sideways out of
         * it. So the frame has to be tall enough to hold it: rail 370 + title bar
         * 36 + scope row 28 + composer 53, plus a sliver of conversation.
         */
        minH={510}
        canMaximize={true}
        onModeChange={(m) => setIsMax(m === 'max')}
        canResize={true}
        ensureMinWidth={showHistory ? historyMinWidth : undefined}
      >
        {/* Two slots in a fixed order. Slot 1 is HER: the orb from afar, and
            while a spoken session runs, that session — compact over the chat
            when zoomed in. Keeping it in the same slot is what keeps the
            session alive across the zoom (a remount would close the mic).
            Slot 2 is the written chat, where the spoken turns land as
            messages: zooming in IS how the transcript is read. */}
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, width: '100%' }}>
        {(far || canvasVoice) && (
          /* A conversation is the one thing here that cannot be read at a
             distance: shrunk, it is grey lines, not a summary. So the window
             shows HER instead, and the press starts a spoken turn in place. */
          <ChatFar
            widgetId={props.id}
            voiceOpen={canvasVoice}
            compact={!far}
            onStartVoice={() => void startVoice()}
            onCloseVoice={() => setCanvasVoice(false)}
            voiceActions={VOICE_WIDGET_ACTIONS}
            onVoiceAction={requestVoiceAction}
            onVoiceTurn={appendVoiceTurn}
            tools={farTools}
            lang={lang}
            t={t}
          />
        )}
        {!far && (
        <>
        {/* ── Horizontal layout: sidebar + chat ─────────────────────── */}
        <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>

          {/* ── Conversation History Sidebar ──────────────────────────── */}
          {showHistory && (
            <ChatSidebar
              convList={convList}
              convId={convId}
              onLoadConversation={loadConversation}
              onDeleteConversation={deleteConversation}
              onRenameConversation={renameConversation}
              onSetColor={setConversationColor}
              onTogglePin={togglePinned}
              isStreaming={isStreaming}
            />
          )}

          {/* ── Chat column + its settings panel ────────────────────────
              A row, not a stack: the panel is a sibling of the reading column,
              so it reserves its width instead of floating over the last ~44px
              of every message. Folded, it costs a 13px handle. */}
          <div style={{ flex: 1, display: 'flex', minWidth: 0, position: 'relative' }}>
            {/* Reading column. Kept at this indent level so the diff stays about
                the layout change rather than about whitespace. */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, position: 'relative' }}>

            {/* ── RAG read-scope pill (always visible, 1-click switch) ──── */}
            <ChatScopePill
              scopeVaultIds={ragScopeVaultIds}
              onScope={applyScope}
              vaultList={vaultList}
              orgSpaces={orgSpaces}
              orgScopeIds={orgScopeIds}
              onOrgScope={setOrgScopeIds}
              t={t}
              trailing={<ChatModelPill t={t} />}
              protectedLock={protectedLock}
              onLiftLock={clearProtectedLock}
            />

            {/* ── Focused Node Badge ───────────────────────────────────── */}
            {selectedNode && (
              <FocusedNodeBadge node={selectedNode} onClear={clearFocusedNode} />
            )}

            {/* ── Messages ─────────────────────────────────────────────── */}
            <ChatMessages
              onSendProtectedAnyway={retryWithProtectedConsent}
              protectedLock={protectedLock}
              messages={messages}
              assistantName={assistantName}
              vaultList={labelVaultList}
              lang={lang}
              isStreaming={isStreaming}
              scrollRef={scrollRef}
              showJumpToLatest={!stuck && isStreaming}
              onJumpToLatest={jumpToBottom}
              onSwitchTab={switchTab}
              onSaveToVault={saveToVault}
              voiceMode={voiceMode}
              convId={convId}
              wide={isMax}
              selectedIdx={sideIdx}
              onSelect={setPickedAnswer}
              liveThinking={settings.liveThinking}
            />

            {/* ── An empty chat: « Qu'est-ce que je peux faire pour toi ? » ── */}
            {messages.length === 0 && !isStreaming && (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '0 12px 12px' }}>
                <StarterChips
                  title={t('starters.title')}
                  chips={starterChips({ t, assistantName, tasksReady, locale: lang, surface: 'chat' })}
                  onPick={onStarter}
                />
              </div>
            )}

            {/* ── Web search cannot run: said before a question is spent ─── */}
            <ChatWebPrereqNotice t={t} active={webActive} provider={webProvider} />

            {/* ── « <name> va faire : … » — the assistant's card (doc 123 §10.2) ── */}
            {assistantAsk && (
              <div style={{ padding: '0 12px 8px' }}>
                <AssistantConfirmCard
                  key={assistantAsk.id}
                  requestId={assistantAsk.id}
                  name={assistantName}
                  request={assistantAsk.request}
                  t={t}
                  locale={lang}
                  onOutcome={onAssistantOutcome}
                />
              </div>
            )}

            {/* ── What this conversation can be turned into (facts, tasks, the
                last request) — one click, named in words, see ChatActionBar. ── */}
            {!gated && messages.some(m => m.role === 'user') && (
              <ChatActionBar
                t={t}
                onExtractFacts={vecMode !== 'disabled' ? onExtractFacts : undefined}
                isExtractingFacts={isExtractingFacts}
                onPlanTasks={onPlanTasks}
                isPlanningTasks={taskPlan.planning}
                onAskOps={onAskOps}
                isPlanningOps={chatOps.planning}
                disabled={isStreaming}
                extra={<ObsidianConversationExport conversationId={convId} streaming={isStreaming} />}
              />
            )}

            {/* ── Composer, or the first-run gate in its place ─────────────
                Nothing can answer yet and this install has never had a working
                route: the doors go where the question would have been typed,
                instead of letting a first paragraph be written for an error. */}
            {/* Full screen: the composer sits under the reading column, same
                width, so the eye does not travel a monitor to type. */}
            <div style={isMax ? { width: '100%', maxWidth: WIDE_READING_PX + 48, margin: '0 auto', paddingBottom: 12 } : { display: 'contents' }}>
            {gated ? <ChatIntelligenceGate t={t} readiness={readiness} /> : <ChatComposer
              t={t}
              lang={lang}
              attachments={attachments}
              onRemoveAttachment={removeAttachment}
              showVisionWarn={showVisionWarn}
              caps={caps}
              mediaInputRef={mediaInputRef}
              onMediaInputChange={onMediaInputChange}
              openMediaPicker={openMediaPicker}
              attachDocument={attachDocument}
              input={input}
              setInput={setInput}
              inputRef={inputRef}
              onInputPaste={onInputPaste}
              onInputDrop={onInputDrop}
              send={send}
              isStreaming={isStreaming}
              stop={stop}
              headerTip={headerTip}
            />}
            </div>

          </div>{/* close reading column */}

          {/* Full screen: what the answer stands on, laid open beside it. */}
          {isMax && <ChatSidePanel messages={messages} index={sideIdx} vaultList={labelVaultList} t={t} />}

          {/* ── Quick settings, hinged on the right edge ───────────────── */}
          <ChatQuickRail
            t={t}
            newConversation={newConversation}
            onSpawnChat={props.onSpawnChat}
            showHistory={showHistory}
            onShowHistory={setShowHistory}
            toolbox={toolbox}
            thinkingMode={thinkingMode}
            onThinkingMode={(m, l) => { setThinkingMode(m); setLambda(l); }}
            queryMode={queryMode}
            onQueryMode={setQueryMode}
            webMode={webMode}
            onWebMode={setWebMode}
            webConfigured={webConfigured}
            openMind={openMind}
            onOpenMind={setOpenMind}
            verifyMode={verifyMode}
            onVerifyMode={setVerifyMode}
            mbtiLens={mbtiLens}
            onMbtiLens={setMbtiLens}
            voiceMode={voiceMode}
            onVoiceMode={setVoiceMode}
            imageRecall={imageRecall}
            onImageRecall={setImageRecall}
          />

          </div>{/* close chat column + rail row */}
        </div>{/* close flex row */}
        </>
        )}
        </div>{/* close the two slots */}
      </WidgetShell>

      {headerTip.node}
      {saveDraft && (
        <SaveToVaultDialog
          vaults={saveDraft.targets}
          defaultVaultId={saveDraft.defaultVaultId}
          defaultFilename={saveDraft.defaultFilename}
          onConfirm={v => void confirmSave(v)}
          onClose={cancelSave}
          t={t}
        />
      )}

      {/* [TASK-PLAN] The plan, for approval. Portalled: the chat may be a small
          box on a zoomed-out board. Closing writes nothing. */}
      {taskPlan.draft && (
        <TaskPlanDialog
          draft={taskPlan.draft}
          lists={categoriesOf(todoStore.data).map(c => ({ cat: c, label: catLabel(c, t) }))}
          onCreate={onCreateTasks}
          onClose={taskPlan.clear}
          t={t}
        />
      )}

      {/* [CHAT-OPS] The changes she understood, before any file moves. Same
          rule as the plan above: closing writes nothing. */}
      {chatOps.draft && (
        <ChatOpsDialog
          draft={chatOps.draft}
          request={chatOps.request}
          onApply={onApplyOps}
          onClose={chatOps.clear}
          t={t}
        />
      )}

      {/* The memory warning in front of the orb. It portals to <body>, so it
          shows whole even though the chat is a small box on a zoomed-out
          board. Proceeding is always available — the reading is a warning. */}
      {memoryWarning && (
        <VoiceMemoryModal
          verdict={memoryWarning}
          t={t}
          onCancel={() => setMemoryWarning(null)}
          onProceed={() => { setMemoryWarning(null); setCanvasVoice(true); }}
        />
      )}
    </>
  );
}
