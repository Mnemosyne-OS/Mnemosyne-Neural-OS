// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Preload — Mnemosyne OS Infinity Edition
 *
 * Electron contextBridge isolating all IPC communication.
 * Renderer components access only `window.mnemo.*` (no direct Electron imports).
 *
 * ## Architecture
 * - Each namespace (window, profile, vault, model, etc.) maps to a set of IPC channels
 * - Subscriptions (on*) return an unsubscribe function for cleanup
 * - All promises resolve from `ipcMain.handle()` in the main process
 *
 * ## Type Safety
 * Keep in sync with `renderer/src/types/global.d.ts` (MnemoAPI interface). A
 * namespace exposed here and absent there is reachable but untyped — two
 * screens then retype it locally (E24, 2026-09-05). A channel registered in
 * main and absent here is unreachable from every window (A6). Neither drift
 * fails `tsc` or a test; the sweep checked both by hand.
 *
 * @module preload
 * @see {@link file://../renderer/src/types/global.d.ts} MnemoAPI type definitions
 */
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { exposeFounderBridge } from './founder';
import type { QuitConsolidationConfig } from '../shared/types/quitConsolidation';
import type { SystemMetrics } from '../shared/types/ipc/metricsCollect';
import type { OcrProgressEvent } from '../shared/types/ipc/activityBus';
import type { ManualCheckResult, UpdateProgress } from '../shared/types/autoUpdate';
import type { UpdateChannelStatus } from '../shared/types/ipc/updateHandlers';
import type { GestureSettings } from '../shared/gesture/gestureSettingsModel';
import type { WakeSettings } from '../shared/wake/wakeSettingsModel';
import type { CrossRerankStatus } from '../shared/types/ipc/crossRerankHandlers';
import type { MigrationProgress } from '../shared/types/models/embedSpaceMigration';
import type { EngineBenchProgress } from '../shared/types/bench/engineBench';
import type { LocalBenchProgress } from '../shared/types/bench/localModelBench';
import type { CardOffer } from '../shared/types/models/embedGpuOffer';
import type { Review as ReviewRecord } from '../shared/types/review/reviewStore';
import type { TranscriptAnswer as ReviewTranscriptAnswer } from '../shared/types/ipc/reviewHandlers';
import type { EncodeJob as EncodeJobRecord } from '../shared/types/encodeQueue/encodeQueue';
import type { NoteFilmEnv, SourceView as NoteFilmSourceView, NoteFilmJob } from '../shared/types/noteFilm/noteFilmService';
/** One message of a running NPU job (main/ipc/npuHandlers.ts). */
type NpuProgressEvent = { job: 'install' | 'download' | 'prepare'; pct: number; stage: string; received?: number; total?: number; done?: boolean; error?: string };
import type { NoteFilmScript } from '../shared/noteFilm/noteFilmFormat';
import type { NoteFilmSourceRequest as VideoNoteSource } from '../shared/types/noteFilm/noteFilmSource';

/** What the VideoNote window asks to render (doc 245 §11.1). */
interface VideoNoteRenderRequest {
  source: VideoNoteSource;
  script: NoteFilmScript;
  design: 'avatar' | 'velvet';
  aspect: '16:9' | '9:16';
  subtitles: boolean;
  music: boolean;
  face?: string;
  voice?: { engine?: string; clone?: string; language?: string };
}
import type { ReviewBotState as ReviewBotView } from '../shared/types/review/reviewBotStore';
import type { PublishKeysState as PublishKeysView } from '../shared/types/review/publishKeys';
import type { FilmProject as FilmProjectRecord } from '../shared/types/filmProject/filmProjectStore';
import type { FilmProjectRow as FilmProjectListRow } from '../shared/filmProject/filmStatus';
import type { FrozenDay, MyDayModule, MyDaySettings } from '../shared/myDay/myDayTypes';
import type { MyDayState } from '../shared/myDay/myDayTypes';
import type { FeedPreviewItem, FeedSource, FeedState } from '../shared/types/feeds/feedTypes';
import type { FeedFormat } from '../shared/types/feeds/feedParse';
import type { UnlinkedReview as UnlinkedFilmReview } from '../shared/types/filmProject/filmProjectData';
import type { FilmStatus as FilmStatusView } from '../shared/filmProject/filmStatus';
import type { SeriesForPanel as SeriesRecord, SeriesSummary as SeriesSummaryRecord } from '../shared/types/series/seriesStore';
import type { DubJobState as DubJobRecord, DubRequest as DubRequestRecord, DubSummary as DubSummaryRecord } from '../shared/types/dub/dubJob';
import type { DubStatus as DubStatusRecord } from '../shared/types/ipc/dubHandlers';
import type { RetrievalPrefs } from '../shared/types/retrieval/retrievalPrefsMirror';
import type { TurnReceipt as HarnessTurnReceipt } from '../shared/types/harness/promptReceipt';
import type { UserPaths as HarnessUserPaths } from '../shared/types/harness/userPaths';
import type { CartridgeVerdict } from '../shared/types/carrier/cartridgeFormat';
import type { AudioRemovalResult, FolderMoveResult, FolderRequest, ImportProgress, ImportResult, RecorderCapabilities, RecorderListData, TranscriptResult } from '../shared/types/ipc/recorderHandlers';
import type { Batch, DocumentLabels } from '../shared/types/recorder/batches';
import type { QueueEvent, QueueState } from '../shared/types/recorder/transcriptionQueue';
import type { SessionSummary as RecordingSession } from '../shared/types/recorder/recorderSession';
import type { TranscribeEvent } from '../shared/types/recorder/transcription';
import type { LiveState } from '../shared/types/recorder/liveTranscript';
import type {
  VoiceprintStatus, SampleRow as VoiceSampleRow,
} from '../shared/types/recorder/voiceprint';
import type { VoiceModelJob } from '../shared/types/ipc/voiceprintHandlers';

/** The vectorisation pause as main pushes it (models/embedPause). */
type EmbedPauseStateView = {
  busy: boolean;
  paused: boolean;
  hold?: { kind: 'timed'; until: number } | { kind: 'restart' } | null;
  carried?: boolean;
  /** Who holds a lease ('arcade', 'voice'), doc 178. */
  holders?: string[];
};
import type { HealthReport } from '../shared/health/healthModel';
import type { HermesWatchAct } from '../shared/types/hermes/hermesWatches';

/** The card question main asks (doc 189 §3); mirrors main/ipc/phraseMatteAsk.ts. */
type PhraseMatteRoomQuestion = {
  requestId: string;
  holders: Array<{ id: string; kind: string; detail: string | null; approxBytes: number | null }>;
  freeMb: number | null;
  needMb: number;
};

/**
 * A local model held in RAM/VRAM right now (models/runtimeRegistry). Mirrored
 * here rather than imported so the preload bundle stays free of main-side code.
 * `approxBytes` and `device` are null when UNKNOWN — the panel shows "—", it
 * never substitutes a zero.
 */
/**
 * Who answers the agents on the SDK port (7799) right now.
 *
 * `serving: false` with a `reason` means another process holds it — in
 * practice a headless mnemosyne daemon a previous agent session left behind.
 * The app then looks healthy while every SDK and MCP call is answered
 * elsewhere, from its own handles on the same vault files.
 *
 * 🎭 `clients` are sockets, `apps` are those that registered a manifest: a
 * connection that never got through the handshake is the first and not the
 * second. Both are NULL when this process is not the one serving: the clients
 * are on the other process's socket, so zero would be a measurement nobody
 * took.
 */
interface AgentPortStatus {
  serving: boolean;
  port: number;
  /** When this process started serving, or null. */
  since: number | null;
  /** Why it is not serving, when it is not. */
  reason: string | null;
  clients: number | null;
  apps: number | null;
}

interface LoadedRuntimeInfo {
  id: string;
  kind: 'llm' | 'embed' | 'stt-local' | 'stt-gpu' | 'tts-neural' | 'ocr' | 'img';
  detail: string | null;
  busy: boolean;
  approxBytes: number | null;
  device: string | null;
}

/** A call to a remote model, in flight or just ended (models/cloud/callMeter). */
interface CloudCallInfo {
  provider: string;
  model: string;
  route: 'byok' | 'sponsored' | 'local' | 'selfhosted';
  endedAt: number | null;
}

/**
 * A reclaimable directory (storage/diskUsage). `tier` is the CONSEQUENCE of
 * deleting it: 'safe' is derived data, 'redownload' costs bandwidth,
 * 'reinstall' costs a Python venv rebuild. `bytes` is null when absent.
 * Absolute paths stay main-side.
 */
interface PurgeTargetInfo {
  id: string;
  tier: 'safe' | 'redownload' | 'reinstall';
  bytes: number | null;
  needsRuntimeStop: boolean;
}

/**
 * [DOC-65-F1] Outcome of the vault-slug dry run. Structural only — the human
 * reads `report`, this is for a UI that wants to count things.
 */
interface VaultSlugPlan {
  vaultsDir: string;
  health: { total: number; truncated: number; collisions: number; marginChars: number };
  collisions: Array<{
    dbFileName: string;
    truncated: boolean;
    vaults: Array<{ id: string; displayName: string; absolutePath: string }>;
  }>;
  entries: Array<{
    id: string;
    displayName: string;
    slug: string;
    kept: boolean;
    legacyDbFileName: string;
    slugDbFileName: string;
    legacyTruncated: boolean;
    legacyExists: boolean;
    legacyBytes: number | null;
    targetExists: boolean;
    noop: boolean;
    /** Already lives on its own slug database: nothing to rename (doc 67 §6). */
    onSlug: boolean;
  }>;
  orphans: string[];
  renameCount: number;
  safe: boolean;
  blockers: string[];
  /** Blockers other than a shared database or an occupied target, as main wrote them. */
  otherBlockers: string[];
}

/** [DOC-67-§6] What one database still shared holds, read-only (main/vault/sharedDbFile). */
type VaultSlugCollisionCensus =
  | { state: 'unreadable'; error: string }
  | { state: 'empty' }
  | { state: 'emptied' }
  | {
    state: 'rows';
    byVault: Array<{ id: string; n: number }>;
    unattributed: Array<{ label: string; n: number }>;
    otherRows: number;
  };

/**
 * Carrier passphrase state (doc 65 §5.3). Repeated across five channels, so it
 * is named once here. Holds no secret — deliberately: the carrier key, the salt
 * and the verifier all stay main-side.
 */
interface CarrierStatus {
  /** Whether this carrier seals its secrets with a passphrase at all. */
  passphraseSet: boolean;
  /** Whether the session currently holds the carrier key. */
  unlocked: boolean;
  /** Whether this host can unlock without asking. */
  machineTrusted: boolean;
  /** False ⇒ this host can never stay silent; it asks every boot. */
  osKeystoreAvailable: boolean;
}

/** The assistant's personality, as exposed to the renderer (main/soul/soulProfile.ts). */
interface SoulConfigDTO {
  enabled: boolean;
  source: 'none' | 'builtin' | 'psyche';
  name: string;
  archetype?: string;
  personaPrompt: string;
  /** Ready-to-splice persona block, framed main-side. '' when disabled. */
  personaBlock: string;
  importedAt?: string;
  ocean?: { openness: number; conscientiousness: number; extraversion: number; agreeableness: number; neuroticism: number };
}

contextBridge.exposeInMainWorld('mnemo', {
  // ── To-do bridge — an external agent files tasks THROUGH the renderer ─────
  // The backlog file has one writer (the renderer's todoStore), so main asks
  // the window to apply an agent's plan and the window answers on the second
  // channel. See main/ipc/todoBridgeHandlers.ts.
  todo: {
    onExternalAdd: (cb: (req: unknown) => void): (() => void) => {
      const handler = (_e: unknown, req: unknown) => cb(req);
      ipcRenderer.on('todo:externalAdd', handler);
      return () => ipcRenderer.off('todo:externalAdd', handler);
    },
    externalAddDone: (result: unknown) => ipcRenderer.send('todo:externalAddDone', result),
    // The CHANGE door (edit / check off / move / remove, and the lists), plus
    // reads. Its own channel pair so the add path stays exactly as it was.
    onExternalOp: (cb: (req: unknown) => void): (() => void) => {
      const handler = (_e: unknown, req: unknown) => cb(req);
      ipcRenderer.on('todo:externalOp', handler);
      return () => ipcRenderer.off('todo:externalOp', handler);
    },
    externalOpDone: (result: unknown) => ipcRenderer.send('todo:externalOpDone', result),
    // Main wrote the file directly (no window was open) and one appeared while
    // it was writing: this window is holding the older copy. See
    // main/widgets/headlessWidgetFile.
    onExternalReload: (cb: () => void): (() => void) => {
      const handler = (): void => cb();
      ipcRenderer.on('todo:externalReload', handler);
      return () => ipcRenderer.off('todo:externalReload', handler);
    },
  },
  // Same shape as `todo` above, for the calendar. See main/ipc/agendaBridgeHandlers.ts.
  agenda: {
    onExternalAdd: (cb: (req: unknown) => void): (() => void) => {
      const handler = (_e: unknown, req: unknown) => cb(req);
      ipcRenderer.on('agenda:externalAdd', handler);
      return () => ipcRenderer.off('agenda:externalAdd', handler);
    },
    externalAddDone: (result: unknown) => ipcRenderer.send('agenda:externalAddDone', result),
    onExternalOp: (cb: (req: unknown) => void): (() => void) => {
      const handler = (_e: unknown, req: unknown) => cb(req);
      ipcRenderer.on('agenda:externalOp', handler);
      return () => ipcRenderer.off('agenda:externalOp', handler);
    },
    externalOpDone: (result: unknown) => ipcRenderer.send('agenda:externalOpDone', result),
    onExternalReload: (cb: () => void): (() => void) => {
      const handler = (): void => cb();
      ipcRenderer.on('agenda:externalReload', handler);
      return () => ipcRenderer.off('agenda:externalReload', handler);
    },
  },
  // An agent's status card on the cockpit, applied by the renderer's store; and
  // the human's reply to it, written into the agent's mailbox by main. See
  // main/ipc/cockpitBridgeHandlers.ts (doc 110 §9).
  // An agent drives an OPEN cartridge (doc 149): each window says which actions
  // it serves, main sends it the calls, the window answers. See
  // main/ipc/cartridgeAgentBridgeHandlers.ts.
  cartridgeAgent: {
    serve: (payload: { cartridgeId: string; actions: string[] }) => ipcRenderer.send('cartridgeAgent:serve', payload),
    onCall: (cb: (req: { callId: string; cartridgeId: string; action: string; args: Record<string, unknown> }) => void): (() => void) => {
      const handler = (_e: unknown, req: { callId: string; cartridgeId: string; action: string; args: Record<string, unknown> }) => cb(req);
      ipcRenderer.on('cartridgeAgent:call', handler);
      return () => ipcRenderer.off('cartridgeAgent:call', handler);
    },
    callDone: (result: { callId: string; ok: boolean; result?: unknown; error?: string }) => ipcRenderer.send('cartridgeAgent:callDone', result),
    onOpen: (cb: (req: { requestId: string; cartridgeId: string }) => void): (() => void) => {
      const handler = (_e: unknown, req: { requestId: string; cartridgeId: string }) => cb(req);
      ipcRenderer.on('cartridgeAgent:open', handler);
      return () => ipcRenderer.off('cartridgeAgent:open', handler);
    },
    openDone: (result: { requestId: string; ok: boolean; error?: string; detail?: string }) => ipcRenderer.send('cartridgeAgent:openDone', result),
  },
  // The orb drives the apps itself through the same door: one call to the fast
  // model plans the steps (doc 149 §19). See main/ipc/orbDriveHandlers.ts.
  orb: {
    // `corrects` / `defaults` (doc 168 §12.7): the gesture the sentence corrects, and the values that hold for arguments a plan leaves out.
    drive: (req: {
      text: string; lang?: string; appId?: string; answers?: Array<{ ask: string; answer: string }>; simulated?: boolean;
      corrects?: { cartridgeId: string; action: string; args: Record<string, unknown>; wrote: Record<string, string | number | boolean>; by: string[] };
      defaults?: Array<{ cartridgeId: string; action: string; args: Record<string, string | number | boolean> }>;
    }) => ipcRenderer.invoke('orb:drive', req),
    // While it listens, keep the cloud model's connection warm (doc 149 §19.2).
    warm: () => ipcRenderer.invoke('orb:warm'),
    // During a turn the orb holds the machine: background work waits (doc 178).
    // `card`: the orb's voice runs on the graphics card (doc 178 §14.7).
    presence: (phase: 'listening' | 'thinking' | 'speaking', card: boolean) => ipcRenderer.invoke('orb:presence', { phase, card }),
  },
  cockpit: {
    onExternalUpdate: (cb: (req: unknown) => void): (() => void) => {
      const handler = (_e: unknown, req: unknown) => cb(req);
      ipcRenderer.on('cockpit:externalUpdate', handler);
      return () => ipcRenderer.off('cockpit:externalUpdate', handler);
    },
    externalUpdateDone: (result: unknown) => ipcRenderer.send('cockpit:externalUpdateDone', result),
    reply: (payload: { session: string; tree: string; text: string }) => ipcRenderer.invoke('cockpit:reply', payload),
    cardAction: (payload: { session: string; actionId: string }) => ipcRenderer.invoke('cockpit:cardAction', payload),
    exportMarkdown: (payload: { transcript: string; title?: string; who?: { human: string; assistant: string } }) =>
      ipcRenderer.invoke('cockpit:exportMarkdown', payload),
    keepConversations: (payload: { workspaceId: string; items: Array<{ transcript: string; title?: string }> }) =>
      ipcRenderer.invoke('agent:keepConversations', payload),
    keepRules: () => ipcRenderer.invoke('agent:keepRules'),
    keepRuleSet: (payload: { projectDir: string; workspaceId: string; vaultName?: string }) =>
      ipcRenderer.invoke('agent:keepRuleSet', payload),
    keepRuleRevoke: (payload: { id: string }) => ipcRenderer.invoke('agent:keepRuleRevoke', payload),
    keepRuleRun: () => ipcRenderer.invoke('agent:keepRuleRun'),
    agentMemoryScan: () => ipcRenderer.invoke('cockpit:agentMemoryScan'),
    agentMemoryFree: () => ipcRenderer.invoke('cockpit:agentMemoryFree'),
  },
  // The Chantier (doc 158): the last day of development, read in main —
  // commits of every local branch, doc titles, what each coding session wrote.
  chantier: {
    read: (payload: { sessions: Array<{ session: string; transcript: string | null; tree: string | null }>; trees?: string[]; windowHours?: number }) =>
      ipcRenderer.invoke('chantier:read', payload),
  },
  // ── Window controls ───────────────────────────────────────────────────────
  window: {
    platform: process.platform,
    minimize: () => ipcRenderer.send('window-minimize'),
    maximize: () => ipcRenderer.send('window-maximize'),
    close: () => ipcRenderer.send('window-close'),
    /** Flash the taskbar/Dock entry (todo alarms). Never raises the window. */
    attention: (on: boolean) => ipcRenderer.send('window-attention', on === true),
  },

  // ── Version info (dynamic — reads from package.json at runtime) ──────────
  version: {
    get: (): Promise<unknown> => ipcRenderer.invoke('version:get'),
  },

  // ── "What's new" (the notes of the running version, once per version) ─────
  // The signed catalog's security advisories for what is installed — the one
  // cartridge signal allowed outside the Hub (main/ipc/hubSecurityHandlers).
  hubSecurity: {
    status: (): Promise<unknown> => ipcRenderer.invoke('hubSecurity:status'),
    dismiss: (key: string): Promise<unknown> => ipcRenderer.invoke('hubSecurity:dismiss', key),
  },

  // Local engines installed on another recipe than this app asks for, and
  // "don't tell me again" for one recipe (main/ipc/engineUpdateHandlers).
  engineUpdates: {
    status: (): Promise<unknown> => ipcRenderer.invoke('engineUpdates:status'),
    dismiss: (key: string): Promise<unknown> => ipcRenderer.invoke('engineUpdates:dismiss', key),
  },

  // The scenario's file moves, with a receipt and an undo (main/ipc/scenarioFilingHandlers, doc 164 §5.1).
  scenario: {
    filing: (req: unknown): Promise<unknown> => ipcRenderer.invoke('scenario:filing', req),
  },

  // The programs on the OS launcher shelf, and launching one of them (main/ipc/externalAppsHandlers.ts).
  externalApps: {
    list: (): Promise<unknown> => ipcRenderer.invoke('externalApps:list'),
    launch: (id: string): Promise<unknown> => ipcRenderer.invoke('externalApps:launch', id),
  },
  whatsNew: {
    status: (locale: string, opts?: { newest?: boolean }): Promise<unknown> => ipcRenderer.invoke('whatsNew:status', locale, opts),
    update: (patch: { markSeen?: boolean }): Promise<unknown> => ipcRenderer.invoke('whatsNew:update', patch),
    openFolder: (): Promise<unknown> => ipcRenderer.invoke('whatsNew:openFolder'),
  },

  // ── Logs (in-app Log viewer — main-process console stream) ─────────────────
  logs: {
    getRecent: (): Promise<{ success: boolean; data?: { ts: number; level: string; text: string }[]; error?: string }> =>
      ipcRenderer.invoke('logs:getRecent'),
    getFilePath: (): Promise<{ success: boolean; data?: string; error?: string }> =>
      ipcRenderer.invoke('logs:getFilePath'),
    onEntry: (cb: (entry: { ts: number; level: string; text: string }) => void) => {
      const listener = (_e: unknown, entry: { ts: number; level: string; text: string }) => cb(entry);
      ipcRenderer.on('logs:entry', listener);
      return () => ipcRenderer.removeListener('logs:entry', listener);
    },
    /** One line of renderer telemetry into the app journal. Fire-and-forget:
     *  a note must never delay, or break, the thing it is describing. */
    note: (text: string): void => ipcRenderer.send('logs:note', text),
    /** One renderer FAILURE into the journal, at error level. Fire-and-forget
     *  for the same reason: the reporting path must not break the broken path. */
    error: (text: string): void => ipcRenderer.send('logs:error', text),
  },

  // ── Locale (cross-window language sync — see main/ipc/localeHandlers.ts) ───
  locale: {
    setLanguage: (lang: string): void => ipcRenderer.send('locale:setLanguage', lang),
    onLanguageChanged: (cb: (lang: string) => void): (() => void) => {
      const listener = (_e: unknown, lang: string) => cb(lang);
      ipcRenderer.on('locale:languageChanged', listener);
      return () => ipcRenderer.removeListener('locale:languageChanged', listener);
    },
  },

  // ── Profile ───────────────────────────────────────────────────────────────
  profile: {
    has: (): Promise<boolean> => ipcRenderer.invoke('profile:has'),
    get: (): Promise<unknown> => ipcRenderer.invoke('profile:get'),
    save: (profile: unknown): Promise<boolean> => ipcRenderer.invoke('profile:save', profile),
    reset: (): Promise<boolean> => ipcRenderer.invoke('profile:reset'),
    clearSetupTodoStep: (step: string): Promise<boolean> =>
      ipcRenderer.invoke('profile:clearSetupTodoStep', step),
  },

  // ── System (factory wipe — erase all Mnemosyne data, then relaunch) ─────────
  system: {
    factoryWipe: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('system:factoryWipe'),
    exportBackup: (destPath: string, walletPassphrase?: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('system:exportBackup', destPath, walletPassphrase),
    restoreBackup: (zipPath: string, walletPassphrase?: string): Promise<{ success: boolean; error?: string; walletRestored?: boolean }> =>
      ipcRenderer.invoke('system:restoreBackup', zipPath, walletPassphrase),
    restart: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('system:restart'),
    uiReady: (): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('system:uiReady'),
    idleSeconds: (): Promise<{ success: boolean; seconds?: number; error?: string }> =>
      ipcRenderer.invoke('system:idleSeconds'),
    /** Who answers the agents on the SDK port — this process, or something else. */
    agentPort: (): Promise<{ success: boolean; status?: AgentPortStatus; error?: string }> =>
      ipcRenderer.invoke('system:agentPort'),
  },

  // ── Conversations ─────────────────────────────────────────────────────────
  conversation: {
    list:   (): Promise<unknown[]> => ipcRenderer.invoke('conversation:list'),
    get:    (id: string): Promise<unknown> => ipcRenderer.invoke('conversation:get', id),
    save:   (conv: unknown): Promise<boolean> => ipcRenderer.invoke('conversation:save', conv),
    delete: (id: string, forgetMemory?: boolean): Promise<boolean> => ipcRenderer.invoke('conversation:delete', id, forgetMemory),
    listVaults: (): Promise<{ success: boolean; vaults: { id: string; name: string; state: string; chronicleCount: number; appSandbox?: { appId: string }; knowledgePack?: { appId: string; pack: string } }[]; error?: string }> =>
      ipcRenderer.invoke('conversation:listVaults'),
    vectorize: (convId: string, targetVaultId: string): Promise<{ success: boolean; chronicleId?: number; unchanged?: boolean; error?: string; deferred?: boolean }> =>
      ipcRenderer.invoke('conversation:vectorize', { conversationId: convId, targetVaultId }),

    /** [LIVE-MEMORY] Human-gated: memorize the whole conversation history (idempotent) */
    backfill: (): Promise<{ scanned: number; updated: number; unchanged: number; failed: number; flipped: number; facts: number }> =>
      ipcRenderer.invoke('conversation:backfill'),
    /** [CONV-FACTS] Extract durable facts of ONE conversation into atomic PROFILE chronicles */
    extractFacts: (convId: string, targetVaultId?: string, force?: boolean): Promise<{ success: boolean; factCount?: number; unchanged?: boolean; skipped?: string; error?: string }> =>
      ipcRenderer.invoke('conversation:extractFacts', { conversationId: convId, targetVaultId, force }),
    extractDocument: (filePath: string, opts?: { forceOcr?: boolean; full?: boolean }): Promise<{ success: boolean; data?: { name: string; ext: string; text: string; truncated: boolean; chapters?: { title: string; offset: number }[] }; error?: string }> =>
      ipcRenderer.invoke('conversation:extractDocument', filePath, opts),
    downloadDocument: (url: string, filename?: string, appId?: string): Promise<{ success: boolean; data?: { path: string; name: string; bytes: number }; error?: string }> =>
      ipcRenderer.invoke('conversation:downloadDocument', url, filename, appId),
    renderPdfPage: (filePath: string, page: number): Promise<{ success: boolean; data?: { image: string; pages: number; w: number; h: number }; error?: string }> =>
      ipcRenderer.invoke('conversation:renderPdfPage', { filePath, page }),
  },

  // ── App update — the download, while it happens ────────────────────────────
  update: {
    /**
     * What is downloading right now, or `data: null` when nothing is. Read once
     * on mount: a renderer reload mid-transfer has no other way back in.
     */
    state: (): Promise<{ success: boolean; data: UpdateProgress | null }> =>
      ipcRenderer.invoke('update:state'),
    /** Live snapshots while an accepted update comes down. Returns an unsubscribe. */
    onProgress: (cb: (p: UpdateProgress) => void): (() => void) => {
      const handler = (_e: unknown, p: UpdateProgress) => cb(p);
      ipcRenderer.on('update:progress', handler);
      return () => ipcRenderer.off('update:progress', handler);
    },
    /** Stable or beta, and whether this build updates itself at all. */
    getChannel: (): Promise<{ success: boolean; data?: UpdateChannelStatus; error?: string }> =>
      ipcRenderer.invoke('update:channel:get'),
    /** Keep the choice on disk, then check the chosen channel at once. */
    setChannel: (channel: UpdateChannelStatus['channel']): Promise<{ success: boolean; data?: UpdateChannelStatus; error?: string }> =>
      ipcRenderer.invoke('update:channel:set', channel),
    /** Look for a newer release now; an offer opens the usual dialog, even after "Later". */
    checkNow: (): Promise<{ success: boolean; data?: ManualCheckResult; error?: string }> =>
      ipcRenderer.invoke('update:checkNow'),
  },

  // ── [QUIT-CONSOLIDATION] "Consolidate before closing?" prompt ───────────────
  quit: {
    /**
     * Saved prefs, how many live conversations still have facts to extract, and
     * the MEASURED duration estimate (null legs = never measured on this machine).
     */
    getState: (): Promise<{
      success: boolean;
      pending: number;
      config: QuitConsolidationConfig;
      estimate?: { conversations: number; factsSeconds: number | null; dreamSeconds: number | null };
      /** Whether AUTO's pinned local route has a model ready. Absent = not asked. */
      localReady?: boolean;
      error?: string;
    }> => ipcRenderer.invoke('quit:getState'),
    getConfig: (): Promise<{ success: boolean; config: QuitConsolidationConfig }> =>
      ipcRenderer.invoke('quit:getConfig'),
    setConfig: (config: QuitConsolidationConfig): Promise<{ success: boolean; config: QuitConsolidationConfig }> =>
      ipcRenderer.invoke('quit:setConfig', config),
    /** Run the consolidation now; the renderer closes the window afterwards. */
    runConsolidation: (options: { facts: boolean; dream: boolean }, forceLocal?: boolean): Promise<{ success: boolean; result?: { facts?: number; dream?: string; skipped?: string }; error?: string }> =>
      ipcRenderer.invoke('quit:runConsolidation', { options, forceLocal }),
    /**
     * "Close now" during a run — stop after the current step. Pass `false` to
     * undo it ("let it finish") while the closing countdown is still ticking.
     */
    abort: (on = true): Promise<{ success: boolean; aborting?: boolean }> =>
      ipcRenderer.invoke('quit:abort', on),
    /** Progress while a run is in flight — `lines` are new since the last event. */
    onProgress: (cb: (p: { phase: 'facts' | 'dream' | 'done'; stage?: 'model_load'; detail?: string; lines?: string[] }) => void): (() => void) => {
      const listener = (_e: unknown, p: { phase: 'facts' | 'dream' | 'done'; stage?: 'model_load'; detail?: string; lines?: string[] }) => cb(p);
      ipcRenderer.on('quit:progress', listener);
      return () => ipcRenderer.removeListener('quit:progress', listener);
    },
  },

  // ── Speech-to-text (hybrid: local Whisper + cloud) ──────────────────────────
  stt: {
    status: (modelId?: string): Promise<{ success: boolean; data?: { cloudReady: boolean; cloudProvider: string; localReady: boolean; gpuEngineReady: boolean; gpuDevice: string; gpuHasNvidia: boolean; gpuCudaLibs: boolean; gpuEngineUpdate?: { level: 'proposed' | 'required'; state: 'stale' | 'unknown'; installed: string | null; declared: string } | null } }> =>
      ipcRenderer.invoke('stt:status', modelId),
    transcribeCloud: (wav: ArrayBuffer, lang?: string): Promise<{ success: boolean; text?: string; error?: string }> =>
      ipcRenderer.invoke('stt:transcribeCloud', { wav, lang }),
    /** `context`: the orb's own closing question, Whisper's prompt (GPU engine only). */
    transcribeLocal: (pcm: ArrayBuffer, lang?: string, modelId?: string, context?: string): Promise<{ success: boolean; text?: string; error?: string }> =>
      ipcRenderer.invoke('stt:transcribeLocal', { pcm, lang, modelId, ...(context ? { context } : {}) }),
    downloadLocal: (modelId?: string, label?: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('stt:downloadLocal', modelId, label),
    deleteLocal: (modelId: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('stt:deleteLocal', modelId),
    onDownloadProgress: (cb: (p: unknown) => void): (() => void) => {
      const handler = (_e: unknown, p: unknown) => cb(p);
      ipcRenderer.on('stt:downloadProgress', handler);
      return () => ipcRenderer.off('stt:downloadProgress', handler);
    },
    // GPU speech engine (out-of-process faster-whisper sidecar) for large models.
    setupGpu: (label?: string): Promise<{ success: boolean; device?: string; error?: string }> =>
      ipcRenderer.invoke('stt:setupGpu', label),
    warmGpu: (modelId?: string): Promise<{ success: boolean; device?: string; error?: string }> =>
      ipcRenderer.invoke('stt:warmGpu', modelId),
    enableGpu: (label?: string): Promise<{ success: boolean; device?: string; error?: string }> =>
      ipcRenderer.invoke('stt:enableGpu', label),
    // Live streaming transcription
    /** [DOC-31 §12.11] `who` names the surface that asks, for main's journal (the sidecar holds one stream). */
    streamStart: (modelId: string, lang?: string, who?: string, context?: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('stt:streamStart', { modelId, lang, who, ...(context ? { context } : {}) }),
    streamChunk: (pcm: ArrayBuffer): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('stt:streamChunk', { pcm }),
    /** [DOC-31 §12.10] Run the final pass now, during the silence, and hold it under `id`. */
    streamPeek: (id: string): Promise<{ success: boolean; held?: boolean; text?: string; skipped?: string; ms?: number; queuedMs?: number; coveredTo?: number; error?: string }> =>
      ipcRenderer.invoke('stt:streamPeek', { id }),
    /** `reuse`: the id of a held pass to serve, when nobody spoke since it was asked. */
    streamStop: (opts?: { reuse?: string }): Promise<{ success: boolean; text?: string; final?: 'peek' | 'recomputed' | 'fresh' | 'tail'; why?: string; tail?: string; ms?: number; error?: string }> =>
      ipcRenderer.invoke('stt:streamStop', opts),
    /** [DOC-31 §12.9] heardTo / coveredTo: seconds of audio since the stream started; stepMs: the sidecar's read. */
    onStreamPartial: (cb: (p: { committed: string; partial: string; heardTo?: number; coveredTo?: number; stepMs?: number }) => void): (() => void) => {
      const handler = (_e: unknown, p: { committed: string; partial: string; heardTo?: number; coveredTo?: number; stepMs?: number }) => cb(p);
      ipcRenderer.on('stt:streamPartial', handler);
      return () => ipcRenderer.off('stt:streamPartial', handler);
    },
    /** Steps of a live-dictation start (spawn, model check, GPU load), pushed as they happen. */
    onStreamStage: (cb: (p: { stage: 'starting' | 'checking' | 'loading' | 'ready' }) => void): (() => void) => {
      const handler = (_e: unknown, p: { stage: 'starting' | 'checking' | 'loading' | 'ready' }) => cb(p);
      ipcRenderer.on('stt:streamStage', handler);
      return () => ipcRenderer.off('stt:streamStage', handler);
    },
    onSetupGpuProgress: (cb: (p: { pct: number; stage?: string }) => void): (() => void) => {
      const handler = (_e: unknown, p: { pct: number; stage?: string }) => cb(p);
      ipcRenderer.on('stt:setupGpuProgress', handler);
      return () => ipcRenderer.off('stt:setupGpuProgress', handler);
    },
  },

  // ── Conversation recorder (mic + system audio, two tracks on disk) ──────────
  /**
   * The enrolled voice of whoever owns this machine.
   *
   * 🚨 No vector crosses this bridge in either direction. The window sends
   * gestures and codes; it receives dates, labels and scores.
   */
  voiceprint: {
    status: (): Promise<{ success: boolean; data?: VoiceprintStatus; error?: string }> =>
      ipcRenderer.invoke('voiceprint:status'),
    downloadModel: (): Promise<{ success: boolean; data?: { ready: boolean }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:downloadModel'),
    /** Stop where it is. The partial is kept, so installing again resumes. */
    pauseDownload: (): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:pauseDownload'),
    deleteModel: (): Promise<{ success: boolean; data?: { ready: boolean }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:deleteModel'),
    /** Every push carries the whole state; the renderer replaces, never merges. */
    onDownload: (cb: (e: { job: VoiceModelJob | null; ready: boolean }) => void): (() => void) => {
      const h = (_: unknown, e: { job: VoiceModelJob | null; ready: boolean }) => cb(e);
      ipcRenderer.on('voiceprint:downloadEvent', h);
      return () => ipcRenderer.removeListener('voiceprint:downloadEvent', h);
    },
    /** Enrol from the MICROPHONE track of a recording the person picked. */
    enrolFromSession: (req: { sessionId: string; label?: string; fromMs?: number; code?: string }):
      Promise<{ success: boolean; data?: { sample: VoiceSampleRow }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:enrolFromSession', req),
    /**
     * Enrol from audio this window just recorded.
     *
     * 16 kHz mono WAV, capped in main. The DURATION is read from the file's own
     * header there, never taken from here.
     */
    enrolFromWav: (req: { wav: ArrayBuffer; label?: string; code?: string }):
      Promise<{ success: boolean; data?: { sample: VoiceSampleRow }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:enrolFromWav', req),
    /**
     * Score a clip the orb heard against the enrolled voice: OBSERVATION ONLY,
     * for the journal. 16 kHz mono WAV. Skipped by name when the sidecar is
     * cold or busy; a clip too short is no verdict, never "not you".
     */
    checkClip: (wav: ArrayBuffer): Promise<{ success: boolean; data?: { verdict: 'owner' | 'near' | 'other' | null; score: number | null; skipped?: 'SIDECAR_COLD' | 'SIDECAR_BUSY' | 'NOT_MEASURABLE' }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:checkClip', wav),
    removeSample: (id: string): Promise<{ success: boolean; data?: { removed: boolean }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:removeSample', id),
    forget: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('voiceprint:forget'),
    promote: (req: { id: string; label?: string; code?: string }):
      Promise<{ success: boolean; data?: { sample: VoiceSampleRow }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:promote', req),
    dismissNearMiss: (id: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('voiceprint:dismissNearMiss', id),
    /** The recovery codes come back HERE and never again. */
    guardSetup: (): Promise<{ success: boolean; data?: { secret: string; uri: string; recoveryCodes: string[] }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:guardSetup'),
    guardConfirm: (code: string): Promise<{ success: boolean; data?: { active: boolean }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:guardConfirm', code),
    guardDisable: (code: string): Promise<{ success: boolean; data?: { active: boolean }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:guardDisable', code),
    /** Checks a code now and returns a one-use pass, valid five minutes, for a gesture that finishes later. */
    guardPass: (code: string): Promise<{ success: boolean; data?: { pass: string }; error?: string }> =>
      ipcRenderer.invoke('voiceprint:guardPass', code),
  },

  recorder: {
    capabilities: (): Promise<{ success: boolean; data?: RecorderCapabilities; error?: string }> =>
      ipcRenderer.invoke('recorder:capabilities'),
    /**
     * `meeting`: the appointment on at REC (doc 153 §5), ids and title only.
     * `mode`: absent = a conversation; `'music'` = a music take (doc 249 §6),
     * the computer's sound alone. Main validates it and refuses any other value.
     */
    start: (systemAudio: boolean, meeting?: { eventId: string; sourceId?: string; title: string }, mode?: 'conversation' | 'music'): Promise<{ success: boolean; data?: { id: string; dir: string; startedAt: string }; error?: string }> =>
      ipcRenderer.invoke('recorder:start', { systemAudio, ...(meeting ? { meeting } : {}), ...(mode ? { mode } : {}) }),
    /**
     * One second of one track, as Int16 PCM: 16 kHz mono for `me` and `them`.
     * A `mix` chunk (music take) is interleaved at the rate and channel count
     * the capture measured, which `format` says with every chunk.
     */
    chunk: (track: 'me' | 'them' | 'mix', pcm: ArrayBuffer, format?: { sampleRate: number; channels: number }): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('recorder:chunk', { track, pcm, ...(format ? { sampleRate: format.sampleRate, channels: format.channels } : {}) }),
    stop: (): Promise<{ success: boolean; data?: RecordingSession; error?: string }> =>
      ipcRenderer.invoke('recorder:stop'),
    list: (): Promise<{ success: boolean; data?: RecorderListData; error?: string }> =>
      ipcRenderer.invoke('recorder:list'),
    delete: (id: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('recorder:delete', id),
    /** Delete the WAV copy of transcribed sessions, keep their transcripts. Answers per session. */
    deleteAudio: (ids: string[]): Promise<{ success: boolean; data?: { results: AudioRemovalResult[]; freedBytes: number }; error?: string }> =>
      ipcRenderer.invoke('recorder:deleteAudio', ids),
    /** Name a recording, or clear its name with an empty string. Answers with
     *  the session as it now is on disk, never with the name that was asked for. */
    rename: (id: string, label: string): Promise<{ success: boolean; data?: { session: RecordingSession }; error?: string }> =>
      ipcRenderer.invoke('recorder:rename', { id, label }),
    reveal: (id: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('recorder:reveal', id),
    /** Transcribe both tracks. Resolves when the job ends; progress arrives on
     *  `onTranscribe`, which is also what a window that joined late reads. */
    transcribe: (id: string, modelId: string, lang?: string): Promise<{ success: boolean; data?: { lines: number; filed?: boolean; fileError?: string }; error?: string }> =>
      ipcRenderer.invoke('recorder:transcribe', { id, modelId, lang }),
    cancelTranscribe: (): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }> =>
      ipcRenderer.invoke('recorder:cancelTranscribe'),
    transcript: (id: string): Promise<{ success: boolean; data?: TranscriptResult; error?: string }> =>
      ipcRenderer.invoke('recorder:transcript', id),
    /** A bounded slice of one track as a playable WAV (60 s max, capped in main). */
    excerpt: (id: string, track: 'me' | 'them' | 'solo' | 'mix', fromMs: number, durationMs: number): Promise<{ success: boolean; data?: { wav: ArrayBuffer }; error?: string }> =>
      ipcRenderer.invoke('recorder:excerpt', { id, track, fromMs, durationMs }),
    /** Decode audio files and folders into sessions; a folder becomes a batch.
     *  Answers per file, never one verdict. Progress arrives on `onImport`. */
    import: (paths: string[]): Promise<{ success: boolean; data?: ImportResult; error?: string }> =>
      ipcRenderer.invoke('recorder:import', paths),
    /** The OS picker, filtered to what the decoder accepts. `[]` = cancelled.
     *  `folder: true` picks folders instead (one dialog cannot offer both on Windows). */
    pickAudio: (opts?: { folder?: boolean }): Promise<{ success: boolean; data?: { paths: string[] }; error?: string }> =>
      ipcRenderer.invoke('recorder:pickAudio', opts ?? {}),
    /** Import progress, WHOLE at each push; null when the import ends. */
    onImport: (cb: (p: ImportProgress | null) => void): (() => void) => {
      const handler = (_: unknown, p: ImportProgress | null): void => cb(p);
      ipcRenderer.on('recorder:importEvent', handler);
      return () => ipcRenderer.off('recorder:importEvent', handler);
    },
    /** Put sessions on the transcription line (doc 112 §13). Answers the line. */
    queueStart: (ids: string[], modelId: string): Promise<{ success: boolean; data?: { queue: QueueState }; error?: string }> =>
      ipcRenderer.invoke('recorder:queueStart', { ids, modelId }),
    /** Stop the line: the file in flight writes nothing, no other file starts. */
    queueStop: (): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }> =>
      ipcRenderer.invoke('recorder:queueStop'),
    /** The line, WHOLE at each push. */
    onQueue: (cb: (e: QueueEvent) => void): (() => void) => {
      const handler = (_: unknown, e: QueueEvent): void => cb(e);
      ipcRenderer.on('recorder:queueEvent', handler);
      return () => ipcRenderer.off('recorder:queueEvent', handler);
    },
    /** Rename a batch, or choose its vault (`labels` required with a vault). */
    batchUpdate: (req: { id: string; name?: string; vault?: { workspaceId: string; name: string } | null; labels?: DocumentLabels }):
      Promise<{ success: boolean; data?: { batch: Batch; filed: number; fileFailed: { name: string; error: string }[] }; error?: string }> =>
      ipcRenderer.invoke('recorder:batchUpdate', req),
    /** Folders (doc 112 §18): create one, move recordings in or out, delete one. */
    folders: (req: FolderRequest): Promise<{
      success: boolean;
      data?: {
        batch?: Batch;
        results?: FolderMoveResult[];
        filed?: number;
        fileFailed?: { name: string; error: string }[];
        released?: number;
        failed?: FolderMoveResult[];
      };
      error?: string;
    }> => ipcRenderer.invoke('recorder:folders', req),
    onTranscribe: (cb: (e: TranscribeEvent) => void): (() => void) => {
      const handler = (_: unknown, e: TranscribeEvent): void => cb(e);
      ipcRenderer.on('recorder:transcribeEvent', handler);
      return () => ipcRenderer.off('recorder:transcribeEvent', handler);
    },
    /** Start the live view of the recording in flight (doc 154 lot 9). A gesture: it loads a model. */
    liveStart: (req?: { lang?: string; modelId?: string }): Promise<{ success: boolean; data?: LiveState; error?: string }> =>
      ipcRenderer.invoke('recorder:liveStart', req ?? {}),
    liveStop: (): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }> =>
      ipcRenderer.invoke('recorder:liveStop'),
    /** The live view, WHOLE at each push; null when it ends. */
    onLive: (cb: (state: LiveState | null) => void): (() => void) => {
      const handler = (_: unknown, state: LiveState | null): void => cb(state);
      ipcRenderer.on('recorder:liveEvent', handler);
      return () => ipcRenderer.off('recorder:liveEvent', handler);
    },
  },

  // ── Premium text-to-speech (ElevenLabs) ─────────────────────────────────────
  tts: {
    /** B5: the key lives in keys.enc. `apiKey` is optional and only for a copy
     *  the renderer still holds — main uses it and moves it into the store. */
    elevenVoices: (apiKey?: string): Promise<{ success: boolean; data?: { id: string; name: string }[]; error?: string }> =>
      ipcRenderer.invoke('tts:elevenVoices', apiKey),
    elevenSpeak: (text: string, voiceId: string, apiKey?: string, modelId?: string, protectedVaults?: string[]): Promise<{ success: boolean; pcmBase64?: string; sampleRate?: number; error?: string }> =>
      ipcRenderer.invoke('tts:elevenSpeak', { text, voiceId, apiKey, modelId, protectedVaults }),
    /** Store (or clear, with '') the ElevenLabs key; `persisted: false` carries the B4 refusal code. */
    elevenSetKey: (key: string): Promise<{ success: boolean; data?: { persisted: boolean; configured: boolean; code?: string; message?: string }; error?: string }> =>
      ipcRenderer.invoke('tts:elevenSetKey', key),
    /** THAT a key exists, never the key; `secure` = this machine can seal one. */
    elevenKeyState: (): Promise<{ success: boolean; data?: { configured: boolean; secure: boolean }; error?: string }> =>
      ipcRenderer.invoke('tts:elevenKeyState'),
    localStatus: (engine: string): Promise<{ success: boolean; data?: { ready: boolean; hasSpeaker?: boolean; speaker?: { at: string; seconds: number } | null; update?: { level: 'proposed' | 'required'; state: 'stale' | 'unknown'; installed: string | null; declared: string } | null }; error?: string }> =>
      ipcRenderer.invoke('tts:localStatus', engine),
    localDownload: (engine: string): Promise<{ success: boolean; cancelled?: boolean; error?: string }> =>
      ipcRenderer.invoke('tts:localDownload', engine),
    /** Stop an install in flight. Key: an engine id ('piper', 'qwen3', 'chatterbox', …) or `piper-voice:<id>`. */
    localCancel: (job: string): Promise<{ success: boolean; stopped: boolean }> =>
      ipcRenderer.invoke('tts:localCancel', job),
    /** Installs running right now, with their last position — a reloaded window
     *  has missed every pushed progress event and can only ask. */
    localJobs: (): Promise<{ success: boolean; data?: { jobs: Array<{ key: string; label: string; pct: number; stage?: string }> }; error?: string }> =>
      ipcRenderer.invoke('tts:localJobs'),
    /** `expressivity` shapes how ANIMATED this chunk lands (1 = the engine's own
     *  default); engines without a delivery knob ignore it. See
     *  expressivityForChunk in ttsChunking.
     *  `exaggeration` is the GLOBAL setting instead — baked into the voice
     *  conditioning, so it must not move between the chunks of one read.
     *  `flow` (doc 31 §12.7): `stream` asks the resident engine (Qwen3) for the
     *  head of the chunk as soon as it is ready; a reply carrying `more` has a rest, fetched by
     *  calling again with `continuation` set to that token. */
    localSpeak: (engine: string, text: string, voice: string, speed?: number, expressivity?: number, exaggeration?: number, flow?: { stream?: boolean; continuation?: string; clone?: string }): Promise<{ success: boolean; pcmBase64?: string; sampleRate?: number; more?: string; error?: string }> =>
      ipcRenderer.invoke('tts:localSpeak', { engine, text, voice, speed, expressivity, exaggeration, stream: flow?.stream, continuation: flow?.continuation, clone: flow?.clone }),
    /** The voice studio (doc 181 §10): whether a voice can be designed here, and which talker the server holds. */
    designStatus: (): Promise<{ success: boolean; data?: { engine: boolean; model: boolean; resident: 'base' | 'design' | null }; error?: string }> =>
      ipcRenderer.invoke('tts:designStatus'),
    /** One take of a described voice: the WAV to play and the facts the stage shows. Nothing is written. `pin` keeps a chosen take alive. */
    designTake: (req: { traits: string[]; free: string; lang: string; seed?: number; pin?: string }): Promise<{ success: boolean; data?: { id: string; wavBase64: string; seconds: number | null; ms: number; seed: number; cold: boolean; instruct: string }; error?: string }> =>
      ipcRenderer.invoke('tts:designTake', req),
    /** Keep a take under a name, as a voice of the library. */
    designKeep: (takeId: string, label: string): Promise<{ success: boolean; data?: { name: string; label: string; lang: string; instruct: string; traits: string[]; free: string; seed: number; seconds: number | null; at: string }; error?: string }> =>
      ipcRenderer.invoke('tts:designKeep', takeId, label),
    /** The voices the studio made and the person kept, newest first. */
    designList: (): Promise<{ success: boolean; data?: Array<{ name: string; label: string; lang: string; instruct: string; traits: string[]; free: string; seed: number; seconds: number | null; at: string }>; error?: string }> =>
      ipcRenderer.invoke('tts:designList'),
    /** A kept voice's take, as a base64 WAV, to hear it again. */
    designSample: (name: string): Promise<{ success: boolean; data?: string; error?: string }> =>
      ipcRenderer.invoke('tts:designSample', name),
    /** Remove a kept voice (only one the studio made). */
    designRemove: (name: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('tts:designRemove', name),
    /** Mark or unmark a kept voice as a favorite (favorites are listed first). */
    designFavorite: (name: string, favorite: boolean): Promise<{ success: boolean; data?: { name: string; label: string; lang: string; instruct: string; traits: string[]; free: string; seed: number; seconds: number | null; at: string; favorite: boolean }; error?: string }> =>
      ipcRenderer.invoke('tts:designFavorite', name, favorite),
    /** Rename a kept voice: its label only, the clone name avatars wear stays. */
    designRename: (name: string, label: string): Promise<{ success: boolean; data?: { name: string; label: string; lang: string; instruct: string; traits: string[]; free: string; seed: number; seconds: number | null; at: string; favorite: boolean }; error?: string }> =>
      ipcRenderer.invoke('tts:designRename', name, label),
    /** End a design session: takes not kept are dropped, the design talker leaves the card. */
    designRelease: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('tts:designRelease'),
    localWarm: (engine: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('tts:localWarm', engine),
    piperCatalog: (): Promise<{ success: boolean; data?: Array<{ id: string; langCode: string; langName: string; langNative: string; name: string; quality: string; numSpeakers: number }>; error?: string }> =>
      ipcRenderer.invoke('tts:piperCatalog'),
    piperInstalled: (): Promise<{ success: boolean; data?: { voices: string[] }; error?: string }> =>
      ipcRenderer.invoke('tts:piperInstalled'),
    clones: (): Promise<{ success: boolean; data?: { clones: Array<{ name: string; seconds: number; isDefault: boolean; warning: string | null }> }; error?: string }> =>
      ipcRenderer.invoke('tts:clones'),
    piperDownloadVoice: (voiceId: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('tts:piperDownloadVoice', voiceId),
    onLocalProgress: (cb: (p: { engine: string; data: unknown }) => void): (() => void) => {
      const handler = (_e: unknown, p: { engine: string; data: unknown }) => cb(p);
      ipcRenderer.on('tts:localProgress', handler);
      return () => ipcRenderer.off('tts:localProgress', handler);
    },
    /** Save the voice sample every cloning engine shares; replies with what landed on disk. */
    recordSpeaker: (wav: ArrayBuffer): Promise<{ success: boolean; data?: { speaker: { at: string; seconds: number } | null }; error?: string }> =>
      ipcRenderer.invoke('tts:recordSpeaker', wav),
    /** What the retired XTTS still occupies on the disk, the voice left out; null = nothing (doc 31 §13.6). */
    xttsLeftover: (): Promise<{ success: boolean; data?: { bytes: number | null }; error?: string }> =>
      ipcRenderer.invoke('tts:xttsLeftover'),
    /** Remove the retired XTTS on the person's click. The recorded voice is kept. */
    xttsFree: (): Promise<{ success: boolean; data?: { freedBytes: number | null }; error?: string }> =>
      ipcRenderer.invoke('tts:xttsFree'),
  },

  // ── Local OCR engines (RapidOCR / MinerU / GLM-OCR / LightOnOCR) ───────────
  ocr: {
    engines: (): Promise<{ success: boolean; data?: { engines: { id: string; label: string; gpu: boolean; blurb?: 'light' | 'heavy' | 'glm' | 'lighton'; available?: boolean; reason?: 'PLATFORM' }[]; active: string; pendingPdfs?: number }; error?: string }> =>
      ipcRenderer.invoke('ocr:engines'),
    status: (engine: string): Promise<{ success: boolean; data?: { ready: boolean; update?: { level: 'proposed' | 'required'; state: 'stale' | 'unknown'; installed: string | null; declared: string } | null }; error?: string }> =>
      ipcRenderer.invoke('ocr:status', engine),
    download: (engine: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('ocr:download', engine),
    installState: (): Promise<{ success: boolean; data?: { engine: string; pct: number; stage?: string } | null }> =>
      ipcRenderer.invoke('ocr:installState'),
    setActive: (engine: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('ocr:setActive', engine),
    extract: (filePath: string, engine?: string): Promise<{ success: boolean; data?: { text: string }; error?: string }> =>
      ipcRenderer.invoke('ocr:extract', { filePath, engine }),
    deleteEngine: (engine: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('ocr:deleteEngine', engine),
    /** Doc 240: read the chosen pages (0-based) with one engine, page by page and timed. */
    trial: (req: { filePath: string; engine: string; pages?: number[]; trialId: string }): Promise<{ success: boolean; data?: { pages: { index: number; text: string; seconds: number }[]; total: number | null; cancelled: boolean }; error?: string }> =>
      ipcRenderer.invoke('ocr:trial', req),
    /** Doc 240: the original page as a base64 JPEG. `pages` null = an image. */
    previewPage: (req: { filePath: string; page: number; engine?: string }): Promise<{ success: boolean; data?: { image: string; pages: number | null }; error?: string }> =>
      ipcRenderer.invoke('ocr:previewPage', req),
    /** Stops the trial `trialId`: the pages already read come back, `cancelled: true`. */
    cancelTrial: (trialId: string): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }> =>
      ipcRenderer.invoke('ocr:cancelTrial', trialId),
    onDownloadProgress: (cb: (p: { engine: string; pct: number; stage?: string }) => void): (() => void) => {
      const handler = (_e: unknown, p: { engine: string; pct: number; stage?: string }) => cb(p);
      ipcRenderer.on('ocr:downloadProgress', handler);
      return () => ipcRenderer.off('ocr:downloadProgress', handler);
    },
    /** Queue position, then page-by-page progress, while a document is OCR'd.
     *  Correlated by `filePath`, so a listener follows its OWN document. */
    onProgress: (cb: (p: OcrProgressEvent) => void): (() => void) => {
      const handler = (_e: unknown, p: OcrProgressEvent) => cb(p);
      ipcRenderer.on('ocr:progress', handler);
      return () => ipcRenderer.off('ocr:progress', handler);
    },
  },

  // ── The orb's notebook (doc 207): d1 reads what the router sent to the chat ──
  orbNotebook: {
    status: (): Promise<{ success: boolean; error?: string; data?: { supported: boolean; ready: boolean; enabled: boolean; bytes: number; installing: { pct: number } | null; threshold: number; stats: { read: number; flags: number; labelled: number; commands: number; precision: number | null; kindAgreement: number | null; shared: number; days: number; flagsPerDayMedian: number | null }; hasToken: boolean; dataset: string } }> =>
      ipcRenderer.invoke('orbNotebook:status'),
    install: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('orbNotebook:install'),
    remove: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('orbNotebook:remove'),
    setEnabled: (enabled: boolean): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('orbNotebook:setEnabled', { enabled }),
    observe: (req: { text: string; router: string; lang?: string }): Promise<{ success: boolean; error?: string; data?: { skipped: string } | { kind: string; confidence: number; flagged: boolean } }> =>
      ipcRenderer.invoke('orbNotebook:observe', req),
    list: (): Promise<{ success: boolean; error?: string; data?: { entries: { id: string; at: number; text: string; lang: string; router: string; d1: string; confidence: number; label?: { verdict: 'command' | 'no'; kind?: string; at: number }; rewrite?: string; share?: { state: 'never'; at: number } | { state: 'shared'; at: number; pr: string } }[]; stats: { read: number; flags: number; labelled: number; commands: number; precision: number | null; kindAgreement: number | null; shared: number; days: number; flagsPerDayMedian: number | null }; learned: { id: string; word: string; term: string; lang: string; target: string; targetLabel: string; entryId: string; sentence: string; at: number }[] } }> =>
      ipcRenderer.invoke('orbNotebook:list'),
    learned: (): Promise<{ success: boolean; error?: string; data?: { words: { id: string; word: string; term: string; lang: string; target: string; targetLabel: string; entryId: string; sentence: string; at: number }[] } }> =>
      ipcRenderer.invoke('orbNotebook:learned'),
    learn: (req: { entryId: string; word: string; term: string; lang: string; target: string; targetLabel: string }): Promise<{ success: boolean; error?: string; data?: { id: string; word: string; term: string; lang: string; target: string; targetLabel: string; entryId: string; sentence: string; at: number } }> =>
      ipcRenderer.invoke('orbNotebook:learn', req),
    unlearn: (id: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('orbNotebook:unlearn', { id }),
    label: (id: string, verdict: 'command' | 'no' | null, kind?: string): Promise<{ success: boolean; error?: string; data?: { id: string; at: number; text: string; lang: string; router: string; d1: string; confidence: number; label?: { verdict: 'command' | 'no'; kind?: string; at: number }; rewrite?: string; share?: { state: 'never'; at: number } | { state: 'shared'; at: number; pr: string } } }> =>
      ipcRenderer.invoke('orbNotebook:label', { id, verdict, kind }),
    rewrite: (id: string, text: string): Promise<{ success: boolean; error?: string; data?: { id: string; at: number; text: string; lang: string; router: string; d1: string; confidence: number; label?: { verdict: 'command' | 'no'; kind?: string; at: number }; rewrite?: string; share?: { state: 'never'; at: number } | { state: 'shared'; at: number; pr: string } } }> =>
      ipcRenderer.invoke('orbNotebook:rewrite', { id, text }),
    never: (id: string, never: boolean): Promise<{ success: boolean; error?: string; data?: { id: string; at: number; text: string; lang: string; router: string; d1: string; confidence: number; label?: { verdict: 'command' | 'no'; kind?: string; at: number }; rewrite?: string; share?: { state: 'never'; at: number } | { state: 'shared'; at: number; pr: string } } }> =>
      ipcRenderer.invoke('orbNotebook:never', { id, never }),
    preview: (ids: string[], contributor?: string): Promise<{ success: boolean; error?: string; data?: { content: string; ids: string[]; account: string | null; tokenVerdict: string; dataset: string } }> =>
      ipcRenderer.invoke('orbNotebook:preview', { ids, contributor }),
    share: (ids: string[], previewed: string, contributor?: string): Promise<{ success: boolean; error?: string; data?: { pr: string } }> =>
      ipcRenderer.invoke('orbNotebook:share', { ids, previewed, contributor }),
    onInstallProgress: (cb: (p: { pct: number }) => void): (() => void) => {
      const handler = (_e: unknown, p: { pct: number }) => cb(p);
      ipcRenderer.on('orbNotebook:installProgress', handler);
      return () => ipcRenderer.off('orbNotebook:installProgress', handler);
    },
    onChanged: (cb: () => void): (() => void) => {
      const handler = () => cb();
      ipcRenderer.on('orbNotebook:changed', handler);
      return () => ipcRenderer.off('orbNotebook:changed', handler);
    },
  },

  // ── Local image reader (LFM3-VL): the local route reads attached images ────
  vision: {
    status: (): Promise<{ success: boolean; data?: { supported: boolean; ready: boolean; bytes: number; installing: { pct: number; stage?: string } | null }; error?: string }> =>
      ipcRenderer.invoke('vision:status'),
    download: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('vision:download'),
    remove: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('vision:remove'),
    onDownloadProgress: (cb: (p: { pct: number; stage?: string }) => void): (() => void) => {
      const handler = (_e: unknown, p: { pct: number; stage?: string }) => cb(p);
      ipcRenderer.on('vision:downloadProgress', handler);
      return () => ipcRenderer.off('vision:downloadProgress', handler);
    },
  },

  // What local models are resident in RAM/VRAM, and dropping them on demand.
  runtime: {
    list: (): Promise<{ success: boolean; data?: { runtimes: LoadedRuntimeInfo[]; cloudCalls?: CloudCallInfo[] }; error?: string }> =>
      ipcRenderer.invoke('runtime:list'),
    unload: (id: string, force?: boolean): Promise<{ success: boolean; data?: { dropped: boolean; runtimes: LoadedRuntimeInfo[] }; error?: string }> =>
      ipcRenderer.invoke('runtime:unload', id, force),
    unloadIdle: (): Promise<{ success: boolean; data?: { unloaded: string[]; skipped: string[]; runtimes: LoadedRuntimeInfo[] }; error?: string }> =>
      ipcRenderer.invoke('runtime:unloadIdle'),
    /** Other apps holding memory, grouped by name. Read only — never closes anything. */
    otherApps: (): Promise<{ success: boolean; data?: { apps: Array<{ name: string; bytes: number; processes: number }> | null }; error?: string }> =>
      ipcRenderer.invoke('runtime:otherApps'),
  },

  // Reclaimable disk. `purge` is destructive and irreversible — the caller owns
  // the confirmation; `purgeSafe` only ever touches derived data.
  storage: {
    usage: (opts?: { cached?: boolean }): Promise<{ success: boolean; data?: { targets: PurgeTargetInfo[]; measuredAt: number; adjustedAt: number | null } | null; error?: string }> =>
      ipcRenderer.invoke('storage:usage', opts),
    purge: (id: string): Promise<{ success: boolean; data?: { freedBytes: number | null; targets: PurgeTargetInfo[]; measuredAt: number; adjustedAt: number | null }; error?: string }> =>
      ipcRenderer.invoke('storage:purge', id),
    purgeSafe: (): Promise<{ success: boolean; data?: { purged: string[]; freedBytes: number; targets: PurgeTargetInfo[]; measuredAt: number; adjustedAt: number | null }; error?: string }> =>
      ipcRenderer.invoke('storage:purgeSafe'),
    modelsDir: (): Promise<{ success: boolean; data?: { path: string }; error?: string }> =>
      ipcRenderer.invoke('storage:modelsDir'),
    openModelsDir: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('storage:openModelsDir'),
  },

  /** Native OS dialogs and folder probes (main/ipc/dialogHandlers). Paths cross as
   *  strings; main fences what may be read, scanned or deleted — never this file. */
  dialog: {
    /** The path of a dropped or picked File. `File.path` was removed in Electron
     *  32; `webUtils` is the supported read and only exists here, in the preload.
     *  No IPC: it is answered in this process. '' when the File has no path. */
    pathForFile: (file: File): string => webUtils.getPathForFile(file),
    /** `startIn` may be HOME-RELATIVE: main resolves it, so a caller that does
     *  not know the home directory can still open the picker in the right place. */
    selectFolder: (opts?: { title?: string; startIn?: string }): Promise<string | null> =>
      ipcRenderer.invoke('dialog:selectFolder', opts),
    scanFolderExtensions: (dirPath: string): Promise<{ success: boolean; data?: Record<string, number>; error?: string }> =>
      ipcRenderer.invoke('dialog:scanFolderExtensions', dirPath),
    selectFile: (filters?: { name: string; extensions: string[] }[], opts?: { startIn?: string }): Promise<string | null> =>
      ipcRenderer.invoke('dialog:selectFile', filters, opts),
    readFile: (filePath: string): Promise<{ success: boolean; content?: string; error?: string }> =>
      ipcRenderer.invoke('dialog:readFile', filePath),
    mediaUrl: (filePath: string): Promise<{ success: boolean; data?: { url: string; kind: 'video' | 'audio' }; error?: string }> =>
      ipcRenderer.invoke('dialog:mediaUrl', filePath),
    showSaveDialog: (options?: unknown): Promise<string | null> =>
      ipcRenderer.invoke('dialog:showSaveDialog', options),
    writeFile: (filePath: string, content: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('dialog:writeFile', filePath, content),
    /** `statFailed` marks an entry whose stat could not be read: its size and
     *  times are zeros that nobody measured, kept only so sorting survives (D10). */
    readDir: (dirPath: string): Promise<{ success: boolean; files?: { name: string; isDirectory: boolean; path: string; sizeBytes?: number; mtime?: number; ctime?: number; statFailed?: true }[]; error?: string }> =>
      ipcRenderer.invoke('dialog:readDir', dirPath),
    copyText: (text: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('dialog:copyText', text),
    openInOS: (filePath: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('dialog:openInOS', filePath),
    /** Opens a file with its OS default application (whitelisted extensions only). */
    openFileExternal: (filePath: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('dialog:openFileExternal', filePath),
    mkdir: (dirPath: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('dialog:mkdir', dirPath),
    /** Bytes (base64) into an app's own folder, by a path relative to it; never over a file (doc 179 §12). */
    writeAppBytes: (req: { folder: string; rel: string; base64: string }): Promise<{ success: boolean; error?: string; data?: { path: string; bytes: number } }> =>
      ipcRenderer.invoke('dialog:writeAppBytes', req),
    cloneRepo: (repoUrl: string, destPath: string): Promise<{ success: boolean; error?: string; path?: string }> =>
      ipcRenderer.invoke('dialog:cloneRepo', repoUrl, destPath),
    deleteFile: (filePath: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('dialog:deleteFile', filePath),
    rename: (oldPath: string, newPath: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('dialog:rename', oldPath, newPath),
    deleteDirectory: (dirPath: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('dialog:deleteDirectory', dirPath),
    /** Guarded recursive delete for cartridge-scaffolded PROJECT folders only
     *  (home-scoped, min depth 2, requires a project manifest marker). */
    deleteProjectDir: (dirPath: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('dialog:deleteProjectDir', dirPath),
    exportPdf: (title: string, htmlContent: string): Promise<{ success: boolean; canceled?: boolean; error?: string }> =>
      ipcRenderer.invoke('dialog:exportPdf', title, htmlContent),
    /** Writes an image to a path the human picked — raw bytes, or a data URL
     *  for a small one. Binary, which is why it is not `writeFile`: that one
     *  writes UTF-8 and refuses images. */
    exportImage: (req: { dataUrl?: string; bytes?: Uint8Array; kind?: 'png' | 'jpeg' | 'webp'; filePath: string }): Promise<{ success: boolean; error?: string; data?: { path: string; bytes: number } }> =>
      ipcRenderer.invoke('studio:exportImage', req),
    /** Prints a whole HTML page to PDF, on a given paper size, AFTER every
     *  picture in it has decoded. Not `dialog.exportPdf`, which is the notes
     *  exporter and wraps what it is given. */
    exportBoardPdf: (req: { html: string; filePath: string; widthMm?: number; heightMm?: number }): Promise<{ success: boolean; error?: string; data?: { path: string; bytes: number; pictures: number } }> =>
      ipcRenderer.invoke('studio:exportPdf', req),
  },

  // ── Display (multi-window) ─────────────────────────────────────────────────
  display: {
    getAll: () => ipcRenderer.invoke('display:getAll'),
    openOnDisplay: (index: number) => ipcRenderer.invoke('display:openOnDisplay', index),
    closeOnDisplay: (index: number) => ipcRenderer.invoke('display:closeOnDisplay', index),
    getOpenWindows: () => ipcRenderer.invoke('display:getOpenWindows'),
    duplicate: (displayIndex: number) => ipcRenderer.invoke('display:duplicate', displayIndex),
  },

  // ── Layout par display ────────────────────────────────────────────────────
  layout: {
    save: (displayId: number, layout: unknown) => ipcRenderer.invoke('layout:save', displayId, layout),
    // The `beforeunload` safety net only — blocks the renderer until the write
    // is on disk, so a quit can never race the async `save()` above away.
    saveSync: (displayId: number, layout: unknown) => { ipcRenderer.sendSync('layout:saveSync', displayId, layout); },
    get: (displayId: number) => ipcRenderer.invoke('layout:get', displayId),
    savePreset: (name: string, widgets: unknown) => ipcRenderer.invoke('layout:savePreset', name, widgets),
    loadPreset: (presetId: string) => ipcRenderer.invoke('layout:loadPreset', presetId),
    listPresets: () => ipcRenderer.invoke('layout:listPresets'),
    deletePreset: (presetId: string) => ipcRenderer.invoke('layout:deletePreset', presetId),
  },

  // ── Canvas weather ornament (Open-Meteo via main, keyless) ────────────────
  weather: {
    get: (city: string) => ipcRenderer.invoke('weather:get', { city }),
    getForecast: (city: string) => ipcRenderer.invoke('weather:getForecast', { city }),
    /** The orb's weather card: hour by hour, MET Norway + OpenStreetMap. */
    hourly: (req: { place: string; lang?: string }) => ipcRenderer.invoke('weather:hourly', req),
  },

  // ── PhoneBox on this computer (doc 263): the phone's remotes, read only in lot 1 ──
  phonebox: {
    overview: (req?: { port?: number }) => ipcRenderer.invoke('phonebox:overview', req),
  },

  // ── Création (doc 270 §5): an app written section by section, watched as it is written ──
  creation: {
    /** The models this machine would use per role, and whether each is on disk. */
    advice: () => ipcRenderer.invoke('creation:advice'),
    /** Writes the plan of a new app, then builds it. Answers at once with the creation's id. */
    start: (req: { request: string; cloud?: { roles: ('plan' | 'section' | 'escalate')[]; model?: string; capUsd?: number } }) => ipcRenderer.invoke('creation:start', req),
    /** Builds a planned or stopped creation. */
    build: (req: { id: string }) => ipcRenderer.invoke('creation:build', req),
    /** A phase of a built creation (one sentence), then its build (doc 283). */
    change: (req: { id: string; sentence: string; models?: { roles: ('plan' | 'section' | 'escalate')[]; model?: string; capUsd?: number } | null }) => ipcRenderer.invoke('creation:change', req),
    /** One turn of the chat that makes a request precise, on the person's cloud model (doc 283). */
    brief: (req: { kind: 'new' | 'change'; id?: string; route?: 'cloud' | 'local'; wish: string; turns: { role: 'assistant' | 'person'; text: string }[]; lang: string }) => ipcRenderer.invoke('creation:brief', req),
    stop: (req: { id: string }) => ipcRenderer.invoke('creation:stop', req),
    /** What runs now: the snapshot a screen starts from before following the events. */
    live: () => ipcRenderer.invoke('creation:live'),
    list: () => ipcRenderer.invoke('creation:list'),
    /** Deletes a creation for good (its cartridge unlinked first). Refused while its own job runs. */
    remove: (req: { id: string }) => ipcRenderer.invoke('creation:remove', req),
    /** Pins a creation to the top of the list, or unpins it. */
    pin: (req: { id: string; pinned: boolean }) => ipcRenderer.invoke('creation:pin', req),
    /** Writes a creation's preview again, with the « point » mode of the enlarged view (doc 283 §12). */
    preview: (req: { id: string }) => ipcRenderer.invoke('creation:preview', req),
    /** The deck of the person's memory over a period, written by code and built at once (doc 280 §17). */
    memoryDeck: (req: { period: 'last12' | 'year'; year?: number; language: string; name: string | null; vaults?: string[]; passages?: boolean; settings?: { level: string; split: string; look: { palette: string; allure: string }; motion: string; modules: readonly string[]; summaryModel: string | null; mascot: string | null } }) => ipcRenderer.invoke('creation:memoryDeck', req),
    /** The vaults a deck may read (tickable), then those it never reads, each with its reason. */
    memoryDeckVaults: () => ipcRenderer.invoke('creation:memoryDeckVaults'),
    /** main → screen: every live event of the creation jobs. Returns the unsubscribe. */
    onEvent: (callback: (event: unknown) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, event: unknown) => callback(event);
      ipcRenderer.on('creation:event', listener);
      return () => ipcRenderer.removeListener('creation:event', listener);
    },
  },

  // ── Check a suspicious message (doc 243 lot 1): rules only, nothing leaves the machine ──
  scamCheck: {
    analyze: (req: { text: string; sender?: string | null }) => ipcRenderer.invoke('scamCheck:analyze', req),
  },

  /**
   * The knowledge root: the one folder every Memory Pack goes into (doc 135
   * §6.6). `getRoot` also answers the folder to propose, resolved main-side.
   */
  knowledge: {
    getRoot: () => ipcRenderer.invoke('knowledge:getRoot'),
    setRoot: (path: string) => ipcRenderer.invoke('knowledge:setRoot', path),
    /** The vault of one Memory Pack. `appId` is the bridge's trusted pluginId. */
    ensurePack: (req: { appId: string; pack: string; lexicalOnly?: boolean }) => ipcRenderer.invoke('knowledge:ensurePack', req),
  },

  /**
   * The gesture channel's settings. `set` is what opens or closes the camera:
   * the switch and the permission are the same act (see main/media/cameraGate).
   */
  gesture: {
    get: () => ipcRenderer.invoke('gesture:get'),
    set: (s: GestureSettings) => ipcRenderer.invoke('gesture:set', s),
    scrollFocused: (dy: number) => ipcRenderer.invoke('gesture:scrollFocused', dy),
    scrollFrame: (src: string, dy: number) => ipcRenderer.invoke('gesture:scrollFrame', src, dy),
    onSettingsChanged: (cb: (s: GestureSettings) => void): (() => void) => {
      const listener = (_e: unknown, s: GestureSettings) => cb(s);
      ipcRenderer.on('gesture:settingsChanged', listener);
      return () => ipcRenderer.removeListener('gesture:settingsChanged', listener);
    },
  },

  /**
   * The wake word (doc 165). `set` is the switch of a microphone open all day:
   * main obeys a close before the disk and an open only after it. `pushAudio`
   * is fire-and-forget (a chunk every ~256 ms is not a question).
   */
  wake: {
    get: () => ipcRenderer.invoke('wake:get'),
    set: (s: WakeSettings) => ipcRenderer.invoke('wake:set', s),
    install: () => ipcRenderer.invoke('wake:install'),
    cancelInstall: () => ipcRenderer.invoke('wake:cancelInstall'),
    start: () => ipcRenderer.invoke('wake:start'),
    stop: () => ipcRenderer.invoke('wake:stop'),
    report: (outcome: string) => ipcRenderer.invoke('wake:report', outcome),
    pushAudio: (pcm: ArrayBuffer) => ipcRenderer.send('wake:audio', pcm),
    onEvent: (cb: (e: unknown) => void): (() => void) => {
      const listener = (_e: unknown, ev: unknown) => cb(ev);
      ipcRenderer.on('wake:event', listener);
      return () => ipcRenderer.removeListener('wake:event', listener);
    },
    onSettingsChanged: (cb: (s: WakeSettings) => void): (() => void) => {
      const listener = (_e: unknown, s: WakeSettings) => cb(s);
      ipcRenderer.on('wake:settingsChanged', listener);
      return () => ipcRenderer.removeListener('wake:settingsChanged', listener);
    },
    onSystem: (cb: (s: { locked: boolean; held?: string | null }) => void): (() => void) => {
      const listener = (_e: unknown, s: { locked: boolean; held?: string | null }) => cb(s);
      ipcRenderer.on('wake:system', listener);
      return () => ipcRenderer.removeListener('wake:system', listener);
    },
    onInstallProgress: (cb: (p: unknown) => void): (() => void) => {
      const listener = (_e: unknown, p: unknown) => cb(p);
      ipcRenderer.on('wake:installProgress', listener);
      return () => ipcRenderer.removeListener('wake:installProgress', listener);
    },
  },

  /**
   * The orb taken out of Mnemosyne, above every app (doc 156). `expand`,
   * `passThrough`, `drag` and `relay` answer only to the orb's own window.
   */
  orbFloat: {
    state: () => ipcRenderer.invoke('orb:float:state'),
    set: (open: boolean) => ipcRenderer.invoke('orb:float:set', open),
    expand: (shape: 'rest' | 'bare' | 'live' | boolean) => ipcRenderer.invoke('orb:float:expand', shape),
    passThrough: (ignore: boolean) => ipcRenderer.invoke('orb:float:passThrough', ignore),
    drag: (step: { phase: 'start' | 'move' | 'end'; dx?: number; dy?: number }) => ipcRenderer.invoke('orb:float:drag', step),
    relay: (type: string, detail: unknown) => ipcRenderer.invoke('orb:float:relay', { type, detail }),
    focusMain: () => ipcRenderer.invoke('orb:float:focusMain'),
    onChanged: (cb: (s: { open: boolean }) => void): (() => void) => {
      const listener = (_e: unknown, s: { open: boolean }) => cb(s);
      ipcRenderer.on('orb:float:changed', listener);
      return () => ipcRenderer.removeListener('orb:float:changed', listener);
    },
    onRelay: (cb: (r: { type: string; detail: unknown }) => void): (() => void) => {
      const listener = (_e: unknown, r: { type: string; detail: unknown }) => cb(r);
      ipcRenderer.on('orb:float:relay', listener);
      return () => ipcRenderer.removeListener('orb:float:relay', listener);
    },
  },

  /**
   * The Guard mode (doc 152). Main holds the state and decides every send;
   * the renderer listens, measures and reports an incident.
   */
  guard: {
    getState: () => ipcRenderer.invoke('guard:getState'),
    arm: (req: { rehearsal: boolean; texts?: { ceiling?: string } }) => ipcRenderer.invoke('guard:arm', req),
    disarm: (req: { cause: 'click' | 'voice' | 'mic'; text?: string }) => ipcRenderer.invoke('guard:disarm', req),
    setCode: (req: { code: string } | { clear: true }) => ipcRenderer.invoke('guard:setCode', req),
    lockInfo: () => ipcRenderer.invoke('guard:lockInfo'),
    unlock: (req: { method: 'code'; code: string; text?: string } | { method: 'biometric'; reason?: string; text?: string }) => ipcRenderer.invoke('guard:unlock', req),
    onEscape: (cb: (e: { why: string }) => void) => {
      const listener = (_e: unknown, e: { why: string }) => cb(e);
      ipcRenderer.on('guard:escape', listener);
      return () => ipcRenderer.removeListener('guard:escape', listener);
    },
    getSettings: () => ipcRenderer.invoke('guard:getSettings'),
    setSettings: (s: unknown) => ipcRenderer.invoke('guard:setSettings', s),
    incident: (inc: unknown) => ipcRenderer.invoke('guard:incident', inc),
    listIncidents: () => ipcRenderer.invoke('guard:listIncidents'),
    incidentAction: (req: { op: 'keep' | 'unkeep' | 'delete' | 'deleteAll'; id?: string }) => ipcRenderer.invoke('guard:incidentAction', req),
    readMedia: (req: { id: string; file: 'clip.wav' | 'photo-1.jpg' | 'photo-2.jpg' | 'clip.mp4' | 'clip.webm' }) => ipcRenderer.invoke('guard:readMedia', req),
    onStateChanged: (cb: (s: unknown) => void): (() => void) => {
      const listener = (_e: unknown, s: unknown) => cb(s);
      ipcRenderer.on('guard:stateChanged', listener);
      return () => ipcRenderer.removeListener('guard:stateChanged', listener);
    },
  },

  /**
   * Cross-encoder re-ranking (doc 84 §13). `set` is the whole opt-in: it is
   * what registers the core seam, and nothing else does.
   */
  crossRerank: {
    status: () => ipcRenderer.invoke('crossRerank:status'),
    set: (enabled: boolean) => ipcRenderer.invoke('crossRerank:set', { enabled }),
    install: () => ipcRenderer.invoke('crossRerank:install'),
    cancelInstall: () => ipcRenderer.invoke('crossRerank:cancelInstall'),
    onProgress: (cb: (p: { pct: number; file: string; done?: boolean }) => void): (() => void) => {
      const listener = (_e: unknown, p: { pct: number; file: string; done?: boolean }) => cb(p);
      ipcRenderer.on('crossRerank:progress', listener);
      return () => ipcRenderer.removeListener('crossRerank:progress', listener);
    },
    onChanged: (cb: (s: CrossRerankStatus) => void): (() => void) => {
      const listener = (_e: unknown, s: CrossRerankStatus) => cb(s);
      ipcRenderer.on('crossRerank:changed', listener);
      return () => ipcRenderer.removeListener('crossRerank:changed', listener);
    },
  },

  /**
   * The graphics-card text encoder and the embedding-space migration (doc 160).
   * `migrate` is the human's gesture; nothing else moves a vault's vectors.
   */
  /**
   * The orb's local model on the Intel NPU through OpenVINO GenAI (doc 294).
   * `start` returns once the job runs; the job reports on `onProgress`.
   */
  npu: {
    status: () => ipcRenderer.invoke('npu:status'),
    setEnabled: (on: boolean) => ipcRenderer.invoke('npu:setEnabled', { on }),
    start: (job: 'install' | 'download' | 'prepare') => ipcRenderer.invoke('npu:start', { job }),
    cancel: () => ipcRenderer.invoke('npu:cancel'),
    onProgress: (cb: (p: NpuProgressEvent) => void): (() => void) => {
      const listener = (_e: unknown, p: NpuProgressEvent) => cb(p);
      ipcRenderer.on('npu:progress', listener);
      return () => ipcRenderer.removeListener('npu:progress', listener);
    },
  },

  embedSpace: {
    status: (opts?: { counts?: boolean }) => ipcRenderer.invoke('embedSpace:status', { counts: opts?.counts === true }),
    /** `thenSwitch`: the offer card's button, which named the rows to re-encode (doc 160 §10.4). */
    install: (opts?: { thenSwitch?: boolean }) => ipcRenderer.invoke('embedSpace:install', { thenSwitch: opts?.thenSwitch === true }),
    cancelInstall: () => ipcRenderer.invoke('embedSpace:cancelInstall'),
    bench: () => ipcRenderer.invoke('embedSpace:bench'),
    migrate: (target: 'fp32' | 'q8') => ipcRenderer.invoke('embedSpace:migrate', { target }),
    stop: () => ipcRenderer.invoke('embedSpace:stop'),
    declineOffer: () => ipcRenderer.invoke('embedSpace:declineOffer'),
    onInstallProgress: (cb: (p: { pct: number; stage: string; received?: number; total?: number }) => void): (() => void) => {
      const listener = (_e: unknown, p: { pct: number; stage: string; received?: number; total?: number }) => cb(p);
      ipcRenderer.on('embedSpace:installProgress', listener);
      return () => ipcRenderer.removeListener('embedSpace:installProgress', listener);
    },
    onProgress: (cb: (p: MigrationProgress) => void): (() => void) => {
      const listener = (_e: unknown, p: MigrationProgress) => cb(p);
      ipcRenderer.on('embedSpace:progress', listener);
      return () => ipcRenderer.removeListener('embedSpace:progress', listener);
    },
    onOffer: (cb: (o: CardOffer) => void): (() => void) => {
      const listener = (_e: unknown, o: CardOffer) => cb(o);
      ipcRenderer.on('embedSpace:offer', listener);
      return () => ipcRenderer.removeListener('embedSpace:offer', listener);
    },
  },

  /**
   * The community engine bench (doc 291): a throwaway sandbox, the real ingest
   * and retrieval, a result the human may send. `send` sends main's own copy.
   */
  engineBench: {
    run: () => ipcRenderer.invoke('engineBench:run'),
    cancel: () => ipcRenderer.invoke('engineBench:cancel'),
    send: () => ipcRenderer.invoke('engineBench:send'),
    onProgress: (cb: (p: EngineBenchProgress) => void): (() => void) => {
      const listener = (_e: unknown, p: EngineBenchProgress) => cb(p);
      ipcRenderer.on('engineBench:progress', listener);
      return () => ipcRenderer.removeListener('engineBench:progress', listener);
    },
  },

  /**
   * The community bench of the person's local model (doc 291 §Local model):
   * speed, notebook recall, tool calls. `send` sends main's own copy.
   */
  localModelBench: {
    status: (modelId?: string) => ipcRenderer.invoke('localModelBench:status', modelId),
    run: (chosen: string[], modelId?: string) => ipcRenderer.invoke('localModelBench:run', chosen, modelId),
    cancel: () => ipcRenderer.invoke('localModelBench:cancel'),
    send: () => ipcRenderer.invoke('localModelBench:send'),
    history: () => ipcRenderer.invoke('localModelBench:history'),
    onProgress: (cb: (p: LocalBenchProgress) => void): (() => void) => {
      const listener = (_e: unknown, p: LocalBenchProgress) => cb(p);
      ipcRenderer.on('localModelBench:progress', listener);
      return () => ipcRenderer.removeListener('localModelBench:progress', listener);
    },
  },

  /**
   * The phrase matte, Settings › Images (doc 189). Installing, turning it on
   * and removing it are the person's gestures; an app only ever asks for a
   * cut-out with phrases (`cartridgeStudio.removeBackground`).
   */
  phraseMatte: {
    status: () => ipcRenderer.invoke('phraseMatte:status'),
    install: () => ipcRenderer.invoke('phraseMatte:install'),
    cancelInstall: () => ipcRenderer.invoke('phraseMatte:cancelInstall'),
    setEnabled: (enabled: boolean) => ipcRenderer.invoke('phraseMatte:setEnabled', { enabled }),
    remove: () => ipcRenderer.invoke('phraseMatte:remove'),
    onInstallProgress: (cb: (p: { pct: number; stage: string; received?: number; total?: number }) => void): (() => void) => {
      const listener = (_e: unknown, p: { pct: number; stage: string; received?: number; total?: number }) => cb(p);
      ipcRenderer.on('phraseMatte:installProgress', listener);
      return () => ipcRenderer.removeListener('phraseMatte:installProgress', listener);
    },
    /** « Free the card? » — main asks before a cut-out that cannot load (phraseMatteAsk). */
    onAskRoom: (cb: (q: PhraseMatteRoomQuestion) => void): (() => void) => {
      const listener = (_e: unknown, q: PhraseMatteRoomQuestion) => cb(q);
      ipcRenderer.on('phraseMatte:askRoom', listener);
      return () => ipcRenderer.removeListener('phraseMatte:askRoom', listener);
    },
    answerRoom: (a: { requestId: string; ok: boolean; choice: 'free' | 'skip' }) => ipcRenderer.send('phraseMatte:askRoomDone', a),
  },

  /**
   * AFFiNE — read a local workspace into a folder the human picked.
   * `status` tells AFFiNE-not-installed apart from installed-but-empty; `import`
   * writes the Markdown. Read-only on AFFiNE's side, one press per import.
   */
  affine: {
    status: () => ipcRenderer.invoke('affine:status'),
    import: (request: { targetDir: string; workspaceKeys?: string[] }) =>
      ipcRenderer.invoke('affine:import', request),
  },

  /**
   * Notion (doc 197) — pull the pages a personal token can see into a folder
   * the human picked. The token is sealed in main and never comes back here.
   * Read-only on Notion's side, one press per import.
   */
  notion: {
    status: (request?: { verify?: boolean }) => ipcRenderer.invoke('notion:status', request),
    setToken: (token: string) => ipcRenderer.invoke('notion:setToken', { token }),
    removeToken: () => ipcRenderer.invoke('notion:removeToken'),
    import: (request: { targetDir: string; includeTranscripts?: boolean }) =>
      ipcRenderer.invoke('notion:import', request),
    onProgress: (cb: (p: { phase: 'listing' | 'pages' | 'done'; done: number; total: number }) => void): (() => void) => {
      const handler = (_: unknown, p: { phase: 'listing' | 'pages' | 'done'; done: number; total: number }): void => cb(p);
      ipcRenderer.on('notion:progress', handler);
      return () => ipcRenderer.off('notion:progress', handler);
    },
  },

  /**
   * Settings › Connectors: every watched folder, the notes system it comes
   * from (read off its marks on disk) and the vault it feeds. Read-only.
   */
  connectors: {
    notesSources: () => ipcRenderer.invoke('connectors:notesSources'),
    /** Projects graphify already mapped (doc 208 §5.11); `roots` are folders the person picked. */
    graphifyProjects: (roots?: string[]) => ipcRenderer.invoke('connectors:graphifyProjects', { roots: roots ?? [] }),
  },

  /**
   * The Code graph window (doc 208 §5.12): a small slice of a graphify
   * project's graph, and code.impact on one node. Only a project the graphify
   * search found is read. Read-only, graphify is never run.
   */
  codeGraph: {
    read: (project: string, request: { op: 'open' } | { op: 'search'; text: string } | { op: 'node'; id: string; visible?: string[] }) =>
      ipcRenderer.invoke('codeGraph:read', { project, request }),
    impact: (project: string, nodeId: string) => ipcRenderer.invoke('codeGraph:impact', { project, nodeId }),
  },

  /**
   * Chat import (doc 118 §11) — an exported conversation read in main and
   * written into a vault as one file per day, one heading per burst.
   * `inspect` and `bursts` never carry the whole export across the bridge.
   * Mirrors main/ipc/chatImportHandlers.ts.
   */
  chatImport: {
    inspect: (req: { path: string; gapMinutes?: number }) =>
      ipcRenderer.invoke('chatimport:inspect', req),
    bursts: (req: { path: string; conversationId: string; offset?: number; limit?: number; gapMinutes?: number }) =>
      ipcRenderer.invoke('chatimport:bursts', req),
    ingest: (req: { path: string; workspaceId: string; conversationIds?: string[]; gapMinutes?: number }) =>
      ipcRenderer.invoke('chatimport:ingest', req),
  },

  /**
   * Synaptic P2P (doc 107) — this install's identity, the trust list, tunnels
   * to peers, and the PublicSpine (the ONLY memory a peer can read).
   * `start` is the human gesture that opens a socket; nothing else does.
   * Mirrors main/ipc/p2pHandlers.ts.
   */
  p2p: {
    status: () => ipcRenderer.invoke('p2p:status'),
    card: () => ipcRenderer.invoke('p2p:card'),
    start: () => ipcRenderer.invoke('p2p:start'),
    stop: () => ipcRenderer.invoke('p2p:stop'),
    peers: () => ipcRenderer.invoke('p2p:peers'),
    addPeer: (input: { peerId: string; walletAddress: string; label?: string; addresses?: string[] }) =>
      ipcRenderer.invoke('p2p:addPeer', input),
    removePeer: (peerId: string) => ipcRenderer.invoke('p2p:removePeer', { peerId }),
    dial: (peerId: string, address?: string) => ipcRenderer.invoke('p2p:dial', { peerId, address }),
    query: (peerId: string, query: string) => ipcRenderer.invoke('p2p:query', { peerId, query }),
    publish: (input: { category: string; title: string; content: string }) =>
      ipcRenderer.invoke('p2p:publish', input),
    published: () => ipcRenderer.invoke('p2p:published'),
    // Lot 1 — sharing a VAULT (doc 107). Eligibility is decided by main at
    // every query, so a list read here is a view, never a permission.
    vaults: () => ipcRenderer.invoke('p2p:vaults'),
    grants: () => ipcRenderer.invoke('p2p:grants'),
    grantVault: (peerId: string, workspaceId: string) => ipcRenderer.invoke('p2p:grantVault', { peerId, workspaceId }),
    revokeVault: (peerId: string, workspaceId: string) => ipcRenderer.invoke('p2p:revokeVault', { peerId, workspaceId }),
    blocklist: () => ipcRenderer.invoke('p2p:blocklist'),
    setBlocklist: (words: string[]) => ipcRenderer.invoke('p2p:setBlocklist', { words }),
    scanVault: (workspaceId: string) => ipcRenderer.invoke('p2p:scanVault', { workspaceId }),
    // Lot 3 — courier mail (doc 107). A message is on disk before `sendMessage`
    // returns; `delivered` says whether the peer ACKed it in the same breath.
    inbox: () => ipcRenderer.invoke('p2p:inbox'),
    outbox: () => ipcRenderer.invoke('p2p:outbox'),
    sendMessage: (peerId: string, subject: string, body: string) => ipcRenderer.invoke('p2p:sendMessage', { peerId, subject, body }),
    markRead: (id: string) => ipcRenderer.invoke('p2p:markRead', { id, direction: 'in' }),
    deleteMessage: (id: string, direction: 'in' | 'out') => ipcRenderer.invoke('p2p:deleteMessage', { id, direction }),
    peerAlias: (walletAddress: string) => ipcRenderer.invoke('p2p:peerAlias', { walletAddress }),
    // Lot 6 — the conversation with a contact as one Markdown file in a vault (a human gesture).
    archiveConversation: (peerId: string, workspaceId: string, labels?: Record<string, string>) => ipcRenderer.invoke('p2p:archiveConversation', { peerId, workspaceId, labels }),
    /** Pushed to every window when the inbox changes; the poll only runs while ONLINE. */
    onInboxChanged: (cb: (p: { unread: number }) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, p: { unread: number }) => cb(p);
      ipcRenderer.on('p2p:inboxChanged', listener);
      return () => ipcRenderer.removeListener('p2p:inboxChanged', listener);
    },
    // Lot 7 — a replicated vault, written by several people (doc 107).
    sharedVaults: () => ipcRenderer.invoke('p2p:sharedVaults'),
    sharedInvites: () => ipcRenderer.invoke('p2p:sharedInvites'),
    createSharedVault: (name: string, workspaceId: string) => ipcRenderer.invoke('p2p:createSharedVault', { name, workspaceId }),
    inviteToSharedVault: (vaultId: string, peerId: string) => ipcRenderer.invoke('p2p:inviteToSharedVault', { vaultId, peerId }),
    revokeFromSharedVault: (vaultId: string, walletAddress: string) => ipcRenderer.invoke('p2p:revokeFromSharedVault', { vaultId, walletAddress }),
    acceptSharedInvite: (vaultId: string, workspaceId: string) => ipcRenderer.invoke('p2p:acceptSharedInvite', { vaultId, workspaceId }),
    declineSharedInvite: (vaultId: string) => ipcRenderer.invoke('p2p:declineSharedInvite', { vaultId }),
    leaveSharedVault: (vaultId: string) => ipcRenderer.invoke('p2p:leaveSharedVault', { vaultId }),
    syncSharedNow: (vaultId?: string) => ipcRenderer.invoke('p2p:syncSharedNow', { vaultId }),
    answerSharedProposal: (vaultId: string, proposalId: string, answer: 'accept' | 'refuse' | 'undo') => ipcRenderer.invoke('p2p:answerSharedProposal', { vaultId, proposalId, answer }),
    tailscaleStatus: () => ipcRenderer.invoke('p2p:tailscaleStatus'),
    tailscaleInstall: () => ipcRenderer.invoke('p2p:tailscaleInstall'),
    tailscaleConnect: () => ipcRenderer.invoke('p2p:tailscaleConnect'),
    machines: () => ipcRenderer.invoke('p2p:machines'),
    pairMachine: (peerId: string) => ipcRenderer.invoke('p2p:pairMachine', { peerId }),
    acceptMachine: (id: string) => ipcRenderer.invoke('p2p:acceptMachine', { id }),
    declineMachine: (id: string) => ipcRenderer.invoke('p2p:declineMachine', { id }),
    unpairMachine: (id: string) => ipcRenderer.invoke('p2p:unpairMachine', { id }),
    setMachineAgentsControl: (id: string, on: boolean) => ipcRenderer.invoke('p2p:setMachineAgentsControl', { id, on }),
    setMachineRoles: (roles: string[]) => ipcRenderer.invoke('p2p:setMachineRoles', { roles }),
    addMachineTask: (machineId: string, prompt: string, aspectRatio?: string) => ipcRenderer.invoke('p2p:addMachineTask', { machineId, prompt, aspectRatio }),
    removeMachineTask: (id: string) => ipcRenderer.invoke('p2p:removeMachineTask', { id }),
    /** Pushed to every window when a pairing changes or a proposal arrives. Returns the unsubscribe. */
    onMachinesChanged: (cb: () => void): (() => void) => {
      const listener = () => cb();
      ipcRenderer.on('p2p:machinesChanged', listener);
      return () => ipcRenderer.removeListener('p2p:machinesChanged', listener);
    },
    /** Pushed to every window when a replicated vault changes. Returns the unsubscribe. */
    onSharedChanged: (cb: () => void): (() => void) => {
      const listener = () => cb();
      ipcRenderer.on('p2p:sharedChanged', listener);
      return () => ipcRenderer.removeListener('p2p:sharedChanged', listener);
    },
  },

  // ── Canvas sticker library (Noto Animated Emoji via main, CC BY 4.0) ──────
  stickers: {
    catalog: () => ipcRenderer.invoke('stickers:catalog'),
    thumb: (cp: string) => ipcRenderer.invoke('stickers:thumb', { cp }),
    download: (cp: string) => ipcRenderer.invoke('stickers:download', { cp }),
    // A user-declared folder, walked recursively, and one preview per file.
    scanFolder: (path: string) => ipcRenderer.invoke('stickers:scanFolder', { path }),
    fileThumb: (path: string) => ipcRenderer.invoke('stickers:fileThumb', { path }),
    // The canvas reader for image ornaments: any drive, images only (see the
    // handler's header for why it is not behind the home fence).
    imageData: (path: string) => ipcRenderer.invoke('stickers:imageData', { path }),
  },

  /**
   * The spatial canvas. One channel, push-only: Chromium reports a ctrl+wheel
   * zoom intent at the WINDOW level, which is the only place it is visible when
   * the pointer sits over a cartridge iframe (the iframe keeps its own wheel
   * events). Coordinates are relative to the window's content box.
   */
  canvas: {
    onZoomGesture: (cb: (p: { direction: 'in' | 'out'; x: number; y: number }) => void): (() => void) => {
      const handler = (_e: unknown, p: { direction: 'in' | 'out'; x: number; y: number }) => cb(p);
      ipcRenderer.on('canvas:zoomGesture', handler);
      return () => ipcRenderer.off('canvas:zoomGesture', handler);
    },
    /** Every left press in the window, iframes included (window-content coordinates). */
    onFramePress: (cb: (p: { x: number; y: number }) => void): (() => void) => {
      const handler = (_e: unknown, p: { x: number; y: number }) => cb(p);
      ipcRenderer.on('canvas:framePress', handler);
      return () => ipcRenderer.off('canvas:framePress', handler);
    },
  },

  // ── Theia image memory (doc 86) — activation rides Settings ───────────────
  // [DOC-87] Web capture into memory — the vault picker's list + the landing.
  capture: {
    destinations: () => ipcRenderer.invoke('capture:destinations'),
    toVault: (req: { workspaceId: string; items: Array<{ bytesBase64?: string; url?: string; suggestedName?: string; mime?: string; hint?: 'image' }> }) =>
      ipcRenderer.invoke('capture:toVault', req),
    toStickers: (req: { items: Array<{ bytesBase64?: string; url?: string; suggestedName?: string; mime?: string; hint?: 'image' }> }) =>
      ipcRenderer.invoke('capture:toStickers', req),
    browserOpen: (req?: { url?: string }) => ipcRenderer.invoke('capture:browserOpen', req),
    /** The review screen's eyes (doc 87 §7): thumbnails, URL items staged once. */
    preview: (req: { items: Array<{ bytesBase64?: string; url?: string; suggestedName?: string; mime?: string; hint?: 'image' }> }) =>
      ipcRenderer.invoke('capture:preview', req),
    /** The PDF review: text, first pages rendered, highlighter notes recovered. */
    inspectPdf: (req: { bytesBase64: string }) => ipcRenderer.invoke('capture:inspectPdf', req),
    onFromBrowser: (cb: (p: { items: Array<{ url?: string; bytesBase64?: string; suggestedName?: string; mime?: string; hint?: 'image' }> }) => void): (() => void) => {
      const handler = (_e: unknown, p: { items: Array<{ url?: string; bytesBase64?: string; suggestedName?: string; mime?: string; hint?: 'image' }> }) => cb(p);
      ipcRenderer.on('capture:fromBrowser', handler);
      return () => ipcRenderer.off('capture:fromBrowser', handler);
    },
  },
  /** Local image generation (doc 92 §L6): the forge sidecar and its catalogue. */
  forge: {
    catalogue: () => ipcRenderer.invoke('forge:catalogue'),
    status: () => ipcRenderer.invoke('forge:status'),
    install: () => ipcRenderer.invoke('forge:install'),
    download: (modelId: string) => ipcRenderer.invoke('forge:download', { modelId }),
    addModel: (req: { source: string; label?: string; revision?: string }) =>
      ipcRenderer.invoke('forge:addModel', req),
    removeModel: (id: string) => ipcRenderer.invoke('forge:removeModel', { id }),
    unload: () => ipcRenderer.invoke('forge:unload'),
    memory: () => ipcRenderer.invoke('forge:memory'),
    cancel: () => ipcRenderer.invoke('forge:cancel'),
    deleteModel: (id: string) => ipcRenderer.invoke('forge:deleteModel', { id }),
    /** `pct` is null while the total is unknown — an indeterminate bar, never 0 % (D18). */
    onProgress: (cb: (p: { kind: string; pct: number | null; stage?: string; done?: boolean }) => void): (() => void) => {
      const handler = (_e: unknown, p: { kind: string; pct: number | null; stage?: string; done?: boolean }) => cb(p);
      ipcRenderer.on('forge:progress', handler);
      return () => ipcRenderer.off('forge:progress', handler);
    },
  },
  /**
   * The user's own Hugging Face account (doc 90).
   *
   * ⛔ There is no getter for the token, deliberately. The renderer is told
   * that one exists and whose account it opens; the value stays in the main
   * process, where it cannot be read by anything this window loads.
   */
  hf: {
    status: () => ipcRenderer.invoke('hf:status'),
    setToken: (token: string) => ipcRenderer.invoke('hf:setToken', { token }),
    verify: () => ipcRenderer.invoke('hf:verify'),
    clearToken: () => ipcRenderer.invoke('hf:clearToken'),
  },
  /**
   * The API keys sealed under a passphrase, so a macOS update does not lose
   * them (doc 155 §4). The renderer sends a passphrase and gets provider NAMES
   * back; no key value ever crosses this bridge.
   */
  keys: {
    transferStatus: () => ipcRenderer.invoke('keys:transferStatus'),
    transferExport: (passphrase: string) => ipcRenderer.invoke('keys:transferExport', passphrase),
    transferImport: (passphrase: string) => ipcRenderer.invoke('keys:transferImport', passphrase),
    transferDelete: () => ipcRenderer.invoke('keys:transferDelete'),
  },
  /**
   * The automatic encrypted backup to a folder the person owns (doc 216).
   * The passphrase crosses here renderer → main only; no key value comes back.
   */
  backup: {
    status: () => ipcRenderer.invoke('backup:status'),
    setup: (passphrase: string, settings: Record<string, unknown>) => ipcRenderer.invoke('backup:setup', passphrase, settings),
    update: (settings: Record<string, unknown>) => ipcRenderer.invoke('backup:update', settings),
    runNow: () => ipcRenderer.invoke('backup:runNow'),
    checkPassphrase: (passphrase: string) => ipcRenderer.invoke('backup:checkPassphrase', passphrase),
    listSets: (folder: string) => ipcRenderer.invoke('backup:listSets', folder),
    restore: (manifestPath: string, passphrase: string, keysOnly: boolean, replaceWallets = false) =>
      ipcRenderer.invoke('backup:restore', manifestPath, passphrase, keysOnly, replaceWallets),
    pickFolder: () => ipcRenderer.invoke('backup:pickFolder'),
    openFolder: () => ipcRenderer.invoke('backup:openFolder'),
  },
  /**
   * Connect a coding agent (Cursor, Antigravity, Claude Code) to the app's own
   * MCP servers (doc 155 lot 3). `connect` writes only after the person's click.
   */
  agentConnect: {
    status: () => ipcRenderer.invoke('agentConnect:status'),
    connect: (ide: string) => ipcRenderer.invoke('agentConnect:connect', ide),
  },
  /**
   * The agent's setup door (doc 155): an agent asks main to open Settings on a
   * page, main asks this window, the canvas opens it and answers.
   */
  setup: {
    onOpenSettings: (cb: (req: unknown) => void): (() => void) => {
      const handler = (_e: unknown, req: unknown) => cb(req);
      ipcRenderer.on('setup:openSettings', handler);
      return () => ipcRenderer.off('setup:openSettings', handler);
    },
    openSettingsDone: (result: unknown) => ipcRenderer.send('setup:openSettingsDone', result),
    // Lot 2: an agent's first-run plan, shown by the wizard; the person's answer goes back.
    onProposal: (cb: (req: unknown) => void): (() => void) => {
      const handler = (_e: unknown, req: unknown) => cb(req);
      ipcRenderer.on('setup:proposal', handler);
      return () => ipcRenderer.off('setup:proposal', handler);
    },
    proposalShown: (result: unknown) => ipcRenderer.send('setup:proposalShown', result),
    proposalOutcome: (answer: unknown) => ipcRenderer.send('setup:proposalOutcome', answer),
  },
  /** ffmpeg, downloaded from Settings > Video (doc 89 §1). Progress rides `onProgress`. */
  videoTools: {
    status: () => ipcRenderer.invoke('video:toolsStatus'),
    encoder: () => ipcRenderer.invoke('video:encoder'),
    download: () => ipcRenderer.invoke('video:downloadTools'),
    onProgress: (cb: (p: { pct: number; bytes?: number; total?: number; bps?: number | null; done?: boolean }) => void): (() => void) => {
      const handler = (_e: unknown, p: { pct: number; bytes?: number; total?: number; bps?: number | null; done?: boolean }) => cb(p);
      ipcRenderer.on('video:toolsProgress', handler);
      return () => ipcRenderer.off('video:toolsProgress', handler);
    },
  },
  /** Forge 3D's local model (doc 235): a sentence → a Three.js page, streamed by request id.
   *  The download is Settings' (› Video); cartridges reach status and generate through the bridge. */
  forge3d: {
    status: () => ipcRenderer.invoke('forge3d:status'),
    setup: () => ipcRenderer.invoke('forge3d:setup'),
    remove: () => ipcRenderer.invoke('forge3d:remove'),
    generate: (requestId: string, prompt: string) => ipcRenderer.invoke('forge3d:generate', { requestId, prompt }),
    cancel: (requestId: string) => ipcRenderer.invoke('forge3d:cancel', { requestId }),
    onDelta: (cb: (d: { requestId: string; thought: string; answer: string; tokens: number }) => void): (() => void) => {
      const handler = (_e: unknown, d: { requestId: string; thought: string; answer: string; tokens: number }) => cb(d);
      ipcRenderer.on('forge3d:delta', handler);
      return () => ipcRenderer.off('forge3d:delta', handler);
    },
    onSetupProgress: (cb: (p: { pct: number; done?: boolean }) => void): (() => void) => {
      const handler = (_e: unknown, p: { pct: number; done?: boolean }) => cb(p);
      ipcRenderer.on('forge3d:setupProgress', handler);
      return () => ipcRenderer.off('forge3d:setupProgress', handler);
    },
  },
  /** A video becomes a 3D object (doc 163): COLMAP + Brush, from Settings > Video.
   *  Download progress rides `onToolsProgress`; the job's whole view rides `onJob`. */
  splat: {
    status: () => ipcRenderer.invoke('splat:status'),
    download: () => ipcRenderer.invoke('splat:download'),
    start: (videoPath: string, quality: 'preview' | 'full', scope?: 'object' | 'scene' | 'place', frames?: number) => ipcRenderer.invoke('splat:start', { videoPath, quality, scope, frames }),
    redo: (fromId: string, quality: 'preview' | 'full', scope?: 'object' | 'scene' | 'place') => ipcRenderer.invoke('splat:start', { fromId, quality, scope }),
    resume: (fromId: string) => ipcRenderer.invoke('splat:start', { fromId, resume: true }),
    complete: (fromId: string, photos: string[], quality: 'preview' | 'full') => ipcRenderer.invoke('splat:start', { fromId, addPhotos: photos, quality, scope: 'place' }),
    startPhotos: (photosDir: string, quality: 'preview' | 'full', scope?: 'object' | 'scene' | 'place', frames?: number) => ipcRenderer.invoke('splat:start', { photosDir, quality, scope, frames }),
    continueJob: (id: string) => ipcRenderer.invoke('splat:continue', { id }),
    cancel: (id: string) => ipcRenderer.invoke('splat:cancel', { id }),
    keepNow: (id: string) => ipcRenderer.invoke('splat:keepNow', { id }),
    list: () => ipcRenderer.invoke('splat:list'),
    read: (id: string, file: string, offset?: number, length?: number) => ipcRenderer.invoke('splat:read', { id, file, offset, length }),
    free: (id: string, category: 'framesAll' | 'framesMasked' | 'video' | 'work') => ipcRenderer.invoke('splat:free', { id, category }),
    remove: (id: string) => ipcRenderer.invoke('splat:remove', { id }),
    setMain: (id: string) => ipcRenderer.invoke('splat:setMain', { id }),
    frames: (id: string, dir: 'all' | 'frames' | 'masked') => ipcRenderer.invoke('splat:frames', { id, dir }),
    align: (refId: string, movedId: string) => ipcRenderer.invoke('splat:align', { refId, movedId }),
    alignStatus: () => ipcRenderer.invoke('splat:alignStatus'),
    alignCancel: () => ipcRenderer.invoke('splat:alignCancel'),
    placePhotos: (placeId: string, photos: string[]) => ipcRenderer.invoke('splat:placePhotos', { placeId, photos }),
    placeStatus: () => ipcRenderer.invoke('splat:placeStatus'),
    placeCancel: () => ipcRenderer.invoke('splat:placeCancel'),
    onToolsProgress: (cb: (p: { pct: number; bytes?: number; total?: number; bps?: number | null; done?: boolean }) => void): (() => void) => {
      const handler = (_e: unknown, p: { pct: number; bytes?: number; total?: number; bps?: number | null; done?: boolean }) => cb(p);
      ipcRenderer.on('splat:toolsProgress', handler);
      return () => ipcRenderer.off('splat:toolsProgress', handler);
    },
    onJob: (cb: (v: { id: string; video: string; quality: 'preview' | 'full'; step: string; startedAt: number; stepStartedAt: number; framesTotal: number | null; framesKept: number | null; posesPlaced: number | null; coverageDeg: number | null; trainStep: number | null; trainSteps: number; cuda: boolean; outDir: string; error: string | null }) => void): (() => void) => {
      const handler = (_e: unknown, v: { id: string; video: string; quality: 'preview' | 'full'; step: string; startedAt: number; stepStartedAt: number; framesTotal: number | null; framesKept: number | null; posesPlaced: number | null; coverageDeg: number | null; trainStep: number | null; trainSteps: number; cuda: boolean; outDir: string; error: string | null }) => cb(v);
      ipcRenderer.on('splat:job', handler);
      return () => ipcRenderer.off('splat:job', handler);
    },
  },
  /** The assistant's faces of one's own (doc 180 §11), one file each in ~/.mnemosyne/faces. */
  faces: {
    list: () => ipcRenderer.invoke('faces:list'),
    save: (req: { name: string; spec: unknown; id?: string; source?: string }) => ipcRenderer.invoke('faces:save', req),
    delete: (req: { id: string }) => ipcRenderer.invoke('faces:delete', req),
  },
  /** The local explorer (doc 174): places, listings, memory per folder. */
  explorer: {
    mediaKey: () => ipcRenderer.invoke('explorer:mediaKey'),
    places: () => ipcRenderer.invoke('explorer:places'),
    addPlace: () => ipcRenderer.invoke('explorer:addPlace'),
    removePlace: (req: { path: string }) => ipcRenderer.invoke('explorer:removePlace', req),
    list: (req: {
      path: string; offset?: number; limit?: number;
      sort?: 'name' | 'date' | 'size' | 'kind';
      kind?: 'all' | 'image' | 'video' | 'audio' | 'doc' | 'other';
      q?: string;
    }) => ipcRenderer.invoke('explorer:list', req),
    setNever: (req: { path: string; never: boolean }) => ipcRenderer.invoke('explorer:setNever', req),
    forgetExcluded: (req: { path: string; dryRun?: boolean }) => ipcRenderer.invoke('explorer:forgetExcluded', req),
    reveal: (req: { path: string }) => ipcRenderer.invoke('explorer:reveal', req),
    openFile: (req: { path: string }) => ipcRenderer.invoke('explorer:openFile', req),
    readText: (req: { path: string }) => ipcRenderer.invoke('explorer:readText', req),
    writeText: (req: { path: string; content: string; mtimeMs: number; force?: boolean }) => ipcRenderer.invoke('explorer:writeText', req),
    noteApps: (req: { path: string }) => ipcRenderer.invoke('explorer:noteApps', req),
    openInApp: (req: { path: string; app: 'obsidian' | 'vscode' }) => ipcRenderer.invoke('explorer:openInApp', req),
    pdfInfo: (req: { path: string }) => ipcRenderer.invoke('explorer:pdfInfo', req),
    pdfPage: (req: { path: string; page: number; width: number }) => ipcRenderer.invoke('explorer:pdfPage', req),
    // Doc 248: a cartridge's own PDF granted to the reader.
    grantAppPdf: (req: { folder: string; rel: string }) => ipcRenderer.invoke('explorer:grantAppPdf', req),
    pdfSaveAnnotated: (req: { path: string; annotations: unknown[]; suffix: string }) => ipcRenderer.invoke('explorer:pdfSaveAnnotated', req),
    dragOut: (req: { path: string }) => ipcRenderer.invoke('explorer:dragOut', req),
    /** A file of a cartridge's own app folder dragged out of its window (doc 177 §27.6). */
    dragOutAppFile: (req: { folder: string; rel: string }): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('explorer:dragOutAppFile', req),
    copyFile: (req: { path: string }) => ipcRenderer.invoke('explorer:copyFile', req),
  },
  /** « Open with Mnemosyne »: files handed over by the OS, and « Mémoriser » (ipc/openWithHandlers). */
  openWith: {
    /** The files that arrived before the board listened, taken once; the next ones are pushed. */
    pending: () => ipcRenderer.invoke('openWith:pending'),
    /** Was this file handed over by the OS, and is it already in memory. */
    status: (req: { path: string }) => ipcRenderer.invoke('openWith:status', req),
    /** A copy of the handed-over file into the vault's watched folder. */
    memorize: (req: { path: string; workspaceId: string }) => ipcRenderer.invoke('openWith:memorize', req),
    onFile: (cb: (p: { path: string; name: string }) => void): (() => void) => {
      const handler = (_e: unknown, p: { path: string; name: string }) => cb(p);
      ipcRenderer.on('openWith:file', handler);
      return () => ipcRenderer.off('openWith:file', handler);
    },
    /** A Hugging Face « Use this model » link arrived while the board runs (openWith/modelLinks). */
    onModelLink: (cb: (link: { repo: string; file?: string; source: string }) => void): (() => void) => {
      const handler = (_e: unknown, link: { repo: string; file?: string; source: string }) => cb(link);
      ipcRenderer.on('openWith:modelLink', handler);
      return () => ipcRenderer.off('openWith:modelLink', handler);
    },
  },
  /** The explorer's music listens, judged and counted by main in their own vault (doc 200). */
  music: {
    listen: (req: { path: string; durationS: number | null; playedS: number }) => ipcRenderer.invoke('music:listen', req),
    track: (req: { path: string }) => ipcRenderer.invoke('music:track', req),
    listenStats: (req: { by: 'track' | 'artist'; from?: string; to?: string }) => ipcRenderer.invoke('music:listenStats', req),
  },
  /** Mnemosyne writes back into Obsidian (doc 174 §18): answers as new notes in `<vault>/_mnemosyne-notes/`. */
  obsidian: {
    vaults: () => ipcRenderer.invoke('obsidian:vaults'),
    exportNote: (req: { vault: string; answer: string; question?: string; sourcePaths?: string[]; sourcesHeading?: string }) => ipcRenderer.invoke('obsidian:exportNote', req),
    openNote: (req: { path: string }) => ipcRenderer.invoke('obsidian:openNote', req),
    noteTopic: (req: { op: 'preview' | 'write'; path: string; topic: string; mtimeMs?: number }) => ipcRenderer.invoke('obsidian:noteTopic', req),
    exportConversation: (req: { vault: string; conversationId: string; cutNotice?: string }) => ipcRenderer.invoke('obsidian:exportConversation', req),
  },
  /** Theia, the image memory (doc 86): engine install and GPU swap, indexing
   *  passes, the gallery, background matting. Progress rides `onProgress`. */
  theia: {
    status: () => ipcRenderer.invoke('theia:status'),
    setEnabled: (enabled: boolean) => ipcRenderer.invoke('theia:setEnabled', { enabled }),
    setOcrImages: (enabled: boolean) => ipcRenderer.invoke('theia:setOcrImages', { enabled }),
    setDocImages: (enabled: boolean) => ipcRenderer.invoke('theia:setDocImages', { enabled }),
    install: () => ipcRenderer.invoke('theia:install'),
    downloadModel: () => ipcRenderer.invoke('theia:downloadModel'),
    downloadUpscaler: () => ipcRenderer.invoke('theia:downloadUpscaler'),
    downloadDepth: () => ipcRenderer.invoke('theia:downloadDepth'),
    upgradeGpu: () => ipcRenderer.invoke('theia:upgradeGpu'),
    dismissGpuHint: () => ipcRenderer.invoke('theia:dismissGpuHint'),
    removeBackground: (path: string) => ipcRenderer.invoke('theia:removeBackground', { path }),
    // The free editing tier (doc 88) — same matte, three more answers.
    cropSubject: (path: string, margin?: number) => ipcRenderer.invoke('theia:cropSubject', { path, margin }),
    // Generation (doc 68): the staging vault and its human gate.
    imageRoutes: () => ipcRenderer.invoke('theia:imageRoutes'),
    // Brand kits an agent pushed (doc 244 §9): the list, and each new push.
    pushedKits: () => ipcRenderer.invoke('theia:pushedKits'),
    onKitsPushed: (cb: () => void): (() => void) => {
      const handler = (): void => cb();
      ipcRenderer.on('theia:kitsPushed', handler);
      return () => ipcRenderer.off('theia:kitsPushed', handler);
    },
    generateImage: (req: {
      prompt: string;
      model?: { id: string; method: string };
      workspaceId?: string;
      aspectRatio?: string;
      route?: string;
      edit?: { image: string; mask?: string; mimeType?: string };
      refs?: Array<{ data: string; mimeType: string }>;
      jobId?: string;
      preview?: boolean;
    }) => ipcRenderer.invoke('theia:generateImage', req),
    decomposeLayers: (req: { image: string; mimeType: string }) => ipcRenderer.invoke('theia:decomposeLayers', req),
    textLines: (imagePath: string) => ipcRenderer.invoke('theia:textLines', { path: imagePath }),
    textErase: (imagePath: string, boxes: Array<Array<[number, number]>>) => ipcRenderer.invoke('theia:textErase', { path: imagePath, boxes }),
    systemFonts: () => ipcRenderer.invoke('studio:systemFonts'),
    generationList: () => ipcRenderer.invoke('theia:generationList'),
    generationWrite: (dataUrl: string, suffix?: string) => ipcRenderer.invoke('theia:generationWrite', { dataUrl, suffix }),
    generationSave: (path: string, workspaceId: string) => ipcRenderer.invoke('theia:generationSave', { path, workspaceId }),
    generationDiscard: (path: string) => ipcRenderer.invoke('theia:generationDiscard', { path }),
    blurBackground: (path: string, radius?: number) => ipcRenderer.invoke('theia:blurBackground', { path, radius }),
    outlineSticker: (path: string, width?: number) => ipcRenderer.invoke('theia:outlineSticker', { path, width }),
    setRmbgModel: (model: 'lite' | 'hq') => ipcRenderer.invoke('theia:setRmbgModel', { model }),
    runIndex: () => ipcRenderer.invoke('theia:runIndex'),
    galleryVaults: () => ipcRenderer.invoke('theia:galleryVaults'),
    galleryImages: (req: {
      workspaceId: string; offset?: number; limit?: number;
      spine?: string; pinnedOnly?: boolean; minRating?: number;
    }) => ipcRenderer.invoke('theia:galleryImages', req),
    thumbs: (req: { items: Array<{ workspaceId: string; chronicleId: number }> }) =>
      ipcRenderer.invoke('theia:thumbs', req),
    explorerSearch: (req: { query: string; workspaceIds?: string[] }) =>
      ipcRenderer.invoke('theia:explorerSearch', req),
    imageMeta: (req: { workspaceId: string; chronicleId: number }) =>
      ipcRenderer.invoke('theia:imageMeta', req),
    imageMetaSet: (req: {
      workspaceId: string;
      chronicleIds: number[];
      patch: { spineLabel?: string; description?: string | null; rating?: number | null; pinned?: boolean };
    }) => ipcRenderer.invoke('theia:imageMetaSet', req),
    spineRename: (req: { workspaceId: string; fromSpine: string; toLabel: string }) =>
      ipcRenderer.invoke('theia:spineRename', req),
    galleryDelete: (req: { workspaceId: string; filePaths: string[] }) =>
      ipcRenderer.invoke('theia:galleryDelete', req),
    galleryImport: (req: { workspaceId: string }) =>
      ipcRenderer.invoke('theia:galleryImport', req),
    galleryMove: (req: { fromWorkspaceId: string; toWorkspaceId: string; filePaths: string[] }) =>
      ipcRenderer.invoke('theia:galleryMove', req),
    onProgress: (cb: (p: { kind: string; pct: number; stage?: string; done?: boolean; src?: string; path?: string; model?: string; bytes?: number; total?: number; bps?: number | null; jobId?: string; preview?: string }) => void): (() => void) => {
      const handler = (_e: unknown, p: { kind: string; pct: number; stage?: string; done?: boolean; src?: string; path?: string; model?: string; bytes?: number; total?: number; bps?: number | null; jobId?: string; preview?: string }) => cb(p);
      ipcRenderer.on('theia:progress', handler);
      return () => ipcRenderer.off('theia:progress', handler);
    },
    /** [DOC-IMAGES] The catch-up pass over documents already in memory. */
    onDocImageProgress: (cb: (p: { done: number; total: number; ingested: number; vault?: string; document?: string; finished?: true; cancelled?: true }) => void): (() => void) => {
      const handler = (_e: unknown, p: { done: number; total: number; ingested: number; vault?: string; document?: string; finished?: true; cancelled?: true }) => cb(p);
      ipcRenderer.on('docimages:progress', handler);
      return () => ipcRenderer.off('docimages:progress', handler);
    },
    /** [DOC-IMAGES] Stop the catch-up pass after the document it is reading. */
    cancelDocImages: (): Promise<{ success: boolean; error?: string; data?: { running: boolean } }> =>
      ipcRenderer.invoke('theia:cancelDocImages'),
    onIndexProgress: (cb: (p: { vaultName: string; derived: number; failed: number; done: number; total: number; finished?: true }) => void): (() => void) => {
      const handler = (_e: unknown, p: { vaultName: string; derived: number; failed: number; done: number; total: number; finished?: true }) => cb(p);
      ipcRenderer.on('theia:indexProgress', handler);
      return () => ipcRenderer.off('theia:indexProgress', handler);
    },
    onIndexed: (cb: (p: { derived: number; spinesAssigned: number; at: string }) => void): (() => void) => {
      const handler = (_e: unknown, p: { derived: number; spinesAssigned: number; at: string }) => cb(p);
      ipcRenderer.on('theia:indexed', handler);
      return () => ipcRenderer.off('theia:indexed', handler);
    },
    /** « Tu es pressé ? » — a big pass is starting on CPU with a CUDA GPU idle. */
    onGpuHint: (cb: (p: { pendingCount: number; gpuName: string | null; wheelsPresent: boolean }) => void): (() => void) => {
      const handler = (_e: unknown, p: { pendingCount: number; gpuName: string | null; wheelsPresent: boolean }) => cb(p);
      ipcRenderer.on('theia:gpuHint', handler);
      return () => ipcRenderer.off('theia:gpuHint', handler);
    },
  },



  // ── System metrics ────────────────────────────────────────────────────────
  metrics: {
    /**
     * The FULL SystemMetrics the worker samples — not just the six base fields.
     * The narrower declaration that used to live here hid the VRAM, temperatures,
     * per-core load and I/O throughput already being sent on every poll.
     */
    get: (): Promise<SystemMetrics> => ipcRenderer.invoke('metrics:get'),
  },

  // ── Agent ────────────────────────────────────────────────────────
  agent: {
    startScout: (query: string, source: string) => ipcRenderer.invoke('agent:startScout', { query, source }),
    stopScout: () => ipcRenderer.invoke('agent:stopScout'),
    onScoutLog: (cb: (msg: string) => void) => {
      const handler = (_: unknown, data: { message: string }) => cb(data.message);
      ipcRenderer.on('agent:scout_log', handler);
      return () => ipcRenderer.off('agent:scout_log', handler);
    }
  },

  // ── Model Manager (Cloud / Local / Hybrid) ────────────────────────────────
  model: {
    // Config
    getConfig:    ()             => ipcRenderer.invoke('model:getConfig'),
    reloadConfig: ()             => ipcRenderer.invoke('model:reloadConfig'),
    saveConfig:   (cfg: unknown) => ipcRenderer.invoke('model:saveConfig', cfg),
    /**
     * The model config changed OUTSIDE this window — the capture browser's Ask
     * panel switches the route from main. A notification, not a request: it is
     * already applied and persisted by the time it arrives.
     */
    onConfigChanged: (cb: (c: { llmModel?: string }) => void): (() => void) => {
      const listener = (_e: unknown, c: { llmModel?: string }) => cb(c);
      ipcRenderer.on('model:configChanged', listener);
      return () => ipcRenderer.removeListener('model:configChanged', listener);
    },
    getCloudKeyStatus: ()        => ipcRenderer.invoke('model:getCloudKeyStatus'),
    /** Models the provider will serve for this key. `apiKey` = one typed but not yet saved. */
    listCloudModels: (provider: string, apiKey?: string, baseUrl?: string) => ipcRenderer.invoke('model:listCloudModels', provider, apiKey, baseUrl),
    /** Call journal, already priced from the user's own rates (null where unknowable). */
    getCallLog: (limit?: number) => ipcRenderer.invoke('model:getCallLog', limit),
    clearCallLog: ()             => ipcRenderer.invoke('model:clearCallLog'),
    setCallRates: (rates: Record<string, { inputPerMTokUsd: number; outputPerMTokUsd: number }>) =>
      ipcRenderer.invoke('model:setCallRates', rates),
    getStatus:    ()             => ipcRenderer.invoke('model:getStatus'),
    getGpu:       ()             => ipcRenderer.invoke('model:getGpu'),

    // Registry
    getRegistry:  ()           => ipcRenderer.invoke('model:getRegistry'),
    getInstalled: ()           => ipcRenderer.invoke('model:getInstalled'),
    isReady:      (id: string) => ipcRenderer.invoke('model:isReady', id),
    /** Physical RAM in GB. Never the metrics collector's memTotal — that one
     *  falls back to a hardcoded 16 when the probe fails (see the handler). */
    getSystemRam: (): Promise<{ totalGb: number; freeGb: number }> =>
      ipcRenderer.invoke('model:getSystemRam'),
    warmLocal:    (id?: string): Promise<{ success: boolean; loaded?: boolean; modelId?: string; contextSize?: number; error?: string }> =>
      ipcRenderer.invoke('model:warmLocal', id),
    delete:       (id: string): Promise<{ success: boolean; error?: string; data?: { freedBytes: number } }> =>
      ipcRenderer.invoke('model:delete', id),

    // Custom user-added models
    listCustom:   ()           => ipcRenderer.invoke('model:listCustom'),
    addCustom:    (spec: { label?: string; source?: string; hfRepo?: string; hfFile?: string; filePath?: string }) => ipcRenderer.invoke('model:addCustom', spec),
    removeCustom: (id: string) => ipcRenderer.invoke('model:removeCustom', id),

    // Download — progress via separate listener
    download:       (modelId: string) => ipcRenderer.invoke('model:download', modelId),
    cancelDownload: (modelId: string) => ipcRenderer.send('model:cancelDownload', modelId),
    onDownloadProgress: (cb: (progress: unknown) => void) => {
      const handler = (_: unknown, progress: unknown) => cb(progress);
      ipcRenderer.on('model:downloadProgress', handler);
      return () => ipcRenderer.off('model:downloadProgress', handler);
    },

    // Inference streaming
    infer:   (req: unknown) => ipcRenderer.invoke('model:infer', req),
    // [DOC-129 lot 3] The verified-answer mode's second pass.
    verifyAnswer: (token: string, answer: string) => ipcRenderer.invoke('model:verifyAnswer', token, answer),
    abort:   () => ipcRenderer.invoke('model:abort'),
    // `cut` / `finishReason` ride the FINAL chunk only, and only when the
    // provider stopped the model before its own end (G21, main/models/inferenceTypes).
    onChunk: (cb: (chunk: { text: string; done: boolean; cut?: 'length' | 'safety' | 'other'; finishReason?: string; readProtectedVaults?: string[]; manualPages?: string[] }) => void) => {
      const handler = (_: unknown, chunk: { text: string; done: boolean; cut?: 'length' | 'safety' | 'other'; finishReason?: string; readProtectedVaults?: string[]; manualPages?: string[] }) => cb(chunk);
      ipcRenderer.on('model:inferChunk', handler);
      return () => ipcRenderer.off('model:inferChunk', handler);
    },
    /** Real-time pipeline stage notifications (embedding → search → compile → infer).
     *  `freed` rides a `model_load` step: the engines that left the card for the local model (doc 178 §10). */
    onStage: (cb: (stage: { stage: string; detail?: string; freed?: Array<{ id: string; kind: string; detail: string | null }> }) => void) => {
      const handler = (_: unknown, stage: { stage: string; detail?: string; freed?: Array<{ id: string; kind: string; detail: string | null }> }) => cb(stage);
      ipcRenderer.on('model:inferStage', handler);
      return () => ipcRenderer.off('model:inferStage', handler);
    },

    // Embedding
    embed: (texts: string[]) => ipcRenderer.invoke('model:embed', texts),
    // (No embedding-progress subscription: main never emitted one. A future
    // emitter brings its own channel here, with its type and its mock — A7.)
    // Whether a vectorisation is in flight, and the pause the arcade holds (models/embedPause).
    embedState: () => ipcRenderer.invoke('model:embedState'),
    setEmbedPause: (on: boolean) => ipcRenderer.invoke('model:setEmbedPause', on),
    // The person's own pause (models/embedHold): N minutes, until restart, or null to end it.
    setEmbedHold: (req: { minutes: number } | { untilRestart: true } | null) => ipcRenderer.invoke('model:setEmbedHold', req),
    embedDebt: () => ipcRenderer.invoke('model:embedDebt'),
    onEmbedState: (cb: (state: EmbedPauseStateView) => void) => {
      const handler = (_: unknown, state: EmbedPauseStateView) => cb(state);
      ipcRenderer.on('model:embedStateChanged', handler);
      return () => ipcRenderer.off('model:embedStateChanged', handler);
    },
  },

  // ── Activity bus (generic channel for all Mnemosyne processes) ─────────
  activity: {
    on: (cb: (event: {
      type: 'embed' | 'dream' | 'sync' | 'download' | 'infer';
      label: string;
      progress?: number;   // 0-100
      speed?: string;
      stage?: string;
      done?: boolean;
    }) => void) => {
      const handler = (_: unknown, event: unknown) => cb(event as never);
      ipcRenderer.on('activity:update', handler);
      return () => ipcRenderer.off('activity:update', handler);
    },
  },

  /** Provider fallback events from the model router (a cloud call that fell
   *  back to local, and why) — what the network badge listens to. */
  network: {
    onEvent: (cb: (event: { type?: string; provider?: string; fallbackTo?: string; reason?: string }) => void) => {
      const handler = (_: unknown, event: unknown) => cb(event as { type?: string; provider?: string; fallbackTo?: string; reason?: string });
      ipcRenderer.on('mnemosyne:network-event', handler);
      return () => ipcRenderer.off('mnemosyne:network-event', handler);
    }
  },

  // ── Vault v2 ──────────────────────────────────────────────────────────────
  vault: {
    /** Checks if a Vault v2 workspace is configured */
    hasWorkspace: (): Promise<boolean> =>
      ipcRenderer.invoke('vault:hasWorkspace'),

    /** Returns the global workspace config (VaultRootConfig) */
    getConfig: (): Promise<unknown> =>
      ipcRenderer.invoke('vault:getConfig'),

    /** Opens an OS dialog to select the root folder. Title is localized by the caller. */
    selectRootFolder: (opts?: { title?: string; startIn?: string }): Promise<string | null> =>
      ipcRenderer.invoke('dialog:selectFolder', opts),

    /** The workspace path onboarding proposes before the human changes it. */
    suggestedWorkspace: (): Promise<string> =>
      ipcRenderer.invoke('dialog:suggestedWorkspace'),
    probeWorkspace: (rootPath: string): Promise<{ success: boolean; data?: { exists: boolean; name?: string; vaults?: number }; error?: string }> =>
      ipcRenderer.invoke('vault:probeWorkspace', rootPath),

    /**
     * Initializes a workspace from onboarding.
     * Creates the folder, config.json, and template vaults per profile.
     */
    initialize: (opts: {
      rootPath:      string;
      workspaceName: string;
      profiles:      string[];
    }): Promise<{ success: boolean; error?: string; config?: unknown; vaults?: unknown[] }> =>
      ipcRenderer.invoke('vault:initialize', opts),

    /** Scans the vault directory tree (VaultTreeNode[]). `withKnowledge` adds the
     *  Memory Packs (doc 135 §6.6) — only for screens that file them apart. */
    scanTree: (opts?: { withKnowledge?: boolean }): Promise<{ success: boolean; nodes: unknown[]; error?: string }> =>
      ipcRenderer.invoke('vault:scanTree', opts),

    /**
     * Creates a vault or sub-vault on disk.
     * parentDir = rootPath for a root vault, absolute vaultDir for a sub-vault.
     */
    create: (opts: {
      parentDir:    string;
      displayName:  string;
      type:         string;
      color:        string;
      icon:         string;
      description?: string;
      parentId:     string | null;
      /** [PROVISIONAL] Create it as an emptiable scratch vault, walled until promoted. */
      provisional?: boolean;
      /** [MOTORS] Motors instead of the type's defaults, new vault only (doc 204). */
      spineMotors?: string[];
      /** [LEXICAL-ONLY] Born words-only, new vault only (doc 204 §7). */
      lexicalOnly?: boolean;
    }): Promise<{ success: boolean; manifest?: unknown; error?: string }> =>
      ipcRenderer.invoke('vault:create', opts),

    /**
     * [REPO-TRIAGE] Is this folder a git repo, and what does it hold (docs,
     * code by language, config, commits)? Reads only (doc 204 §3.2).
     */
    analyzeRepoFolder: (folderPath: string): Promise<{ success: boolean; error?: string; data?: unknown }> =>
      ipcRenderer.invoke('repo:analyzeFolder', folderPath),

    /** [REPO-TRIAGE] The vaults that ingested a repo whole, for the startup notice (doc 204 §11). Reads only. */
    mixedRepoVaults: (): Promise<{ success: boolean; error?: string; vaults?: unknown[]; partial?: boolean }> =>
      ipcRenderer.invoke('repo:mixedVaults'),

    /**
     * [RECLASSIFY] A vault that ingested a whole repo keeps its docs; its code
     * and commits leave it (doc 204 §8). `dryRun` counts and writes nothing.
     */
    reclassifyRepo: (args: {
      vaultDir: string; targetPath: string; keepExtensions: string[]; forgetExtensions: string[];
      removeGit: boolean; dryRun?: boolean;
    }): Promise<{ success: boolean; error?: string; data?: unknown }> =>
      ipcRenderer.invoke('vault:reclassifyRepo', args),

    /**
     * [RECLASSIFY] The background half of a sort (doc 204 §12): `list` what
     * runs, `pause` or `resume` one. Answers the current list.
     */
    reclassifyJob: (args: { action: 'list' | 'pause' | 'resume'; vaultId?: string }): Promise<{ success: boolean; error?: string; data?: unknown }> =>
      ipcRenderer.invoke('repo:reclassifyJob', args),

    /** [RECLASSIFY] Progress of a background sort, pushed by main (paced, every change of state). */
    onReclassifyProgress: (cb: (status: unknown) => void): (() => void) => {
      const handler = (_e: unknown, status: unknown) => cb(status);
      ipcRenderer.on('repo:reclassifyProgress', handler);
      return () => ipcRenderer.off('repo:reclassifyProgress', handler);
    },

    /** Reads a vault manifest (vault-meta.json) from its absolute directory */
    getManifest: (vaultDir: string): Promise<{ success: boolean; manifest?: unknown; error?: string }> =>
      ipcRenderer.invoke('vault:getManifest', vaultDir),

    /** Updates vault metadata (name, color, permissions, words-only flag…) */
    updateManifest: (vaultDir: string, patch: {
      displayName?:  string;
      color?:        string;
      icon?:         string;
      description?:  string;
      permissions?:  unknown;
      /** [LEXICAL-ONLY] Indexed by words alone, no vectors (doc 84 §17). */
      lexicalOnly?:  boolean;
      /** [DREAM-OPT-OUT] Out of the dream layer (doc 193 §6). */
      dreamExcluded?: boolean;
    }): Promise<{ success: boolean; manifest?: unknown; error?: string }> =>
      ipcRenderer.invoke('vault:updateManifest', vaultDir, patch),

    /** Deletes a vault: destroys its memory; with deleteDocs also removes the files */
    delete: (opts: { path: string; deleteDocs: boolean }): Promise<{ success: boolean; removed?: number; error?: string }> =>
      ipcRenderer.invoke('vault:delete', opts),

    /** Adds or updates a DocWatch source on a vault */
    setDocWatch: (vaultDir: string, target: {
      path:       string;
      extensions: string[];
      depth:      number;
      enabled:    boolean;
      lastSyncAt: string | null;
      description?: string;
      customSpine?: string;
      /** [POLICY] Standing auto-approve rule (globs relative to `path`). */
      autoApprove?: { patterns: string[]; quarantineHours?: number };
      ignore?: string[];
      /** [GIT-ONLY] Feeds the git motor, no file watched (doc 204 §3.4). */
      gitOnly?: boolean;
    }): Promise<{ success: boolean; manifest?: unknown; error?: string; watched?: boolean; watchError?: string }> =>
      ipcRenderer.invoke('vault:setDocWatch', vaultDir, target),

    /** Previews a DocWatch source config to see how files resolve to spines */
    previewDocWatch: (vaultDir: string, target: {
      path:       string;
      extensions: string[];
      depth:      number;
      description?: string;
      customSpine?: string;
    }): Promise<{
      success: boolean;
      items?: Array<{
        filePath: string;
        relativePath: string;
        spineType: string;
        reason: string;
      }>;
      error?: string;
    }> =>
      ipcRenderer.invoke('vault:previewDocWatch', vaultDir, target),

    /** Removes a DocWatch source from a vault */
    removeDocWatch: (vaultDir: string, watchPath: string): Promise<{ success: boolean; error?: string; watched?: boolean; watchError?: string }> =>
      ipcRenderer.invoke('vault:removeDocWatch', vaultDir, watchPath),

    /** [APP-SANDBOX] Human-only: unlocks an app sandbox vault's permanence (mixing + neural map) */
    unlockSandbox: (vaultDir: string): Promise<{ success: boolean; manifest?: unknown; error?: string }> =>
      ipcRenderer.invoke('vault:unlockSandbox', vaultDir),
    /** [PROVISIONAL] Human promotion of a scratch vault to permanent memory. */
    promoteProvisional: (vaultDir: string): Promise<{ success: boolean; manifest?: unknown; error?: string }> =>
      ipcRenderer.invoke('vault:promoteProvisional', vaultDir),
    /** [PROVISIONAL] Empties a provisional vault (chronicles + source registry). */
    purgeMemory: (vaultId: string): Promise<{
      success: boolean; purged?: number; purgedSources?: number | null; error?: string;
    }> => ipcRenderer.invoke('vault:purgeMemory', vaultId),

    /** [APP-SANDBOX] Idempotently creates+mounts an app's walled-off sandbox vault */
    ensureAppSandbox: (appId: string): Promise<{ success: boolean; vault?: string; created?: boolean; unlocked?: boolean; error?: string }> =>
      ipcRenderer.invoke('vault:ensureAppSandbox', appId),
    /** Save one picture into an app's OWN sandbox vault. Name only — never a path (doc 94). */
    saveSandboxImage: (req: { appId: string; name: string; base64: string }): Promise<{ success: boolean; data?: { path: string; bytes: number; vault?: string }; error?: string }> =>
      ipcRenderer.invoke('vault:saveSandboxImage', req),

    /** [APP-SANDBOX] Forget specific chronicles an app wrote in its OWN sandbox */
    forgetAppSandbox: (appId: string, ids: number[]): Promise<{ success: boolean; forgotten?: number; error?: string }> =>
      ipcRenderer.invoke('vault:forgetAppSandbox', appId, ids),

    /** [APP-SANDBOX] Persists an app's declarative tile descriptor (icon + host-computed metrics) */
    describeSandboxTile: (appId: string, tile: unknown): Promise<{ success: boolean; tile?: unknown; error?: string }> =>
      ipcRenderer.invoke('vault:describeSandboxTile', appId, tile),

    /** What an app holds in memory — `chronicles: -1` means "unknown, not zero". */
    appSandboxInfo: (appId: string): Promise<{
      success: boolean; exists?: boolean; vault?: string; chronicles?: number; images?: number; unlocked?: boolean; error?: string;
    }> => ipcRenderer.invoke('vault:appSandboxInfo', appId),

    /** IRREVERSIBLE: destroys an app's own sandbox vault. Human-gated, renderer-only. */
    purgeAppSandbox: (appId: string): Promise<{ success: boolean; removed?: number; trashedImages?: number; error?: string }> =>
      ipcRenderer.invoke('vault:purgeAppSandbox', appId),

    /**
     * Purge a folder's ingested memory from a vault (dryRun = count only; reversible by re-linking).
     * Its own files only: `shared` says another watched folder nested with it kept part.
     */
    purgeFolderMemory: (vaultId: string, folderPath: string, opts?: { dryRun?: boolean }): Promise<{
      success: boolean; error?: string; data?: { count?: number; purged?: number; shared?: boolean };
    }> => ipcRenderer.invoke('vault:purgeFolderMemory', vaultId, folderPath, opts),

    /** Writes the attention per vault (persisted, applied in the core, broadcast); resolves with whether it was written */
    setWeights: (weights: Record<string, number>): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('vault:setWeights', weights),

    /**
     * An attention set OUTSIDE this window (the capture browser's Ask panel
     * runs from main). Already applied and persisted when it arrives — this is
     * a notification, not a request, and the window must not write it back.
     * The sender of a change never receives its own echo.
     */
    onWeightsChanged: (cb: (a: { byId: Record<string, number>; byName: Record<string, number> }) => void): (() => void) => {
      const listener = (_e: unknown, a: { byId: Record<string, number>; byName: Record<string, number> }) => cb(a);
      ipcRenderer.on('vault:weightsChanged', listener);
      return () => ipcRenderer.removeListener('vault:weightsChanged', listener);
    },

    /** Returns real memory stats per vault (chronicles × 768D × 4B) */
    memoryStats: (): Promise<{
      success: boolean;
      stats: Array<{
        vaultId: string;
        displayName: string;
        state: string;
        /** null for a vault on disk that nothing has mounted — nobody counted (D10). */
        chronicleCount: number | null;
        estimatedBytes: number;
      }>;
      error?: string;
    }> => ipcRenderer.invoke('vault:memoryStats'),

    /** Returns all RESEARCH_PAPER chronicles across all mounted SubVaults */
    getScannedPapers: (): Promise<{
      success: boolean;
      papers?: Array<{
        title?: string;
        authors?: string[];
        summary?: string;
        source?: string;
        url?: string;
        vaultName?: string;
        [key: string]: unknown;
      }>;
      error?: string;
    }> =>
      ipcRenderer.invoke('vault:getScannedPapers'),

    /** SourceRegistry stats for a vault */
    sourceStats: (vaultId: string): Promise<{
      success: boolean;
      stats?: { total: number; active: number; deleted: number; totalBytes: number };
      error?: string;
    }> => ipcRenderer.invoke('vault:sourceStats', vaultId),

    /** Orphaned sources (memory without source file) */
    orphanedSources: (vaultId: string): Promise<{
      success: boolean;
      sources?: unknown[];
      error?: string;
    }> => ipcRenderer.invoke('vault:orphanedSources', vaultId),

    /** The files a vault actually took in, filtered and paged. `total` is the
     *  size of the match before the page was cut. */
    listSources: (vaultId: string, query?: {
      underPath?: string;
      extensions?: string[];
      statuses?: string[];
      query?: string;
      limit?: number;
      offset?: number;
    }): Promise<{
      success: boolean;
      sources?: {
        filePath: string; currentPath: string; fileHash: string;
        ingestedAt: string; updatedAt: string; chronicleId: string | null;
        sizeBytes: number; status: string; extension: string;
      }[];
      total?: number;
      error?: string;
    }> => ipcRenderer.invoke('vault:listSources', vaultId, query),

    /**
     * Full vault rescan:
     * Purges chronicles + registry sources, restarts chokidar for clean re-ingestion.
     */
    rescan: (workspaceId: string): Promise<{
      success: boolean;
      purgedSources?: number;
      purgedChronicles?: number;
      /** Memories with no source file queued for an in-place re-embed; null = could not be asked (doc 84 §22). */
      reembedQueued?: number | null;
      error?: string;
    }> => ipcRenderer.invoke('vault:rescan', workspaceId),

    /**
     * Returns the actual spine type distribution in a vault (from DB).
     * Used by the Spine Manager to display real types + counts.
     */
    spineStats: (workspaceId: string): Promise<{
      success: boolean;
      stats?: Array<{ spine_type: string; total: number; vectorized: number }>;
      error?: string;
    }> => ipcRenderer.invoke('vault:spineStats', workspaceId),

    /**
     * Reclassifies chronicles via SQL UPDATE (without re-embedding).
     * Accepts custom directory rules { "dir_name": "SPINE_TYPE" }
     * defined by the user in the Spine Manager.
     */
    /** [ATTENTION] The remembered per-vault RAG attention (vaultId → 0-100). */
    getWeights: (): Promise<{ success: boolean; weights?: Record<string, number>; error?: string }> =>
      ipcRenderer.invoke('vault:getWeights'),

    // ── [SPINE-ASSIGN] Vector-native spine assignment (no re-ingestion) ──────
    /** Spines this vault can assign into, with their descriptions and counts. */
    spineCatalog: (vaultId: string): Promise<{
      success: boolean;
      spines?: Array<{ id: string; label: string; description: string | null; count: number }>;
      error?: string;
    }> => ipcRenderer.invoke('vault:spineCatalog', vaultId),
    /** Writes what a spine is FOR — the text becomes its prototype vector. */
    spineDescribe: (vaultId: string, spineId: string, description: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('vault:spineDescribe', vaultId, spineId, description),
    /** Pins (or unpins) a chronicle as an example of a spine. */
    spineExample: (vaultId: string, spineId: string, chronicleId: number, pin: boolean): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('vault:spineExample', vaultId, spineId, chronicleId, pin),
    /** Runs the assignment pass; `dryRun` previews without writing. */
    spineAssign: (vaultId: string, opts?: {
      candidates?: string[]; scope?: string[]; dryRun?: boolean; floor?: number;
    }): Promise<{
      success: boolean;
      runId?: string; dim?: number; prototypeCount?: number; descriptionsSkipped?: number;
      moved?: number; uncertain?: number; alreadyBest?: number; otherSpace?: number; declared?: number; examined?: number;
      byTarget?: Record<string, number>;
      sample?: Array<{ chronicleId: number; from: string; to: string; score: number; margin: number }>;
      error?: string;
    }> => ipcRenderer.invoke('vault:spineAssign', vaultId, opts),
    /** Undoes a whole pass by its run id. */
    spineAssignUndo: (vaultId: string, runId: string): Promise<{ success: boolean; restored?: number; error?: string }> =>
      ipcRenderer.invoke('vault:spineAssignUndo', vaultId, runId),
    /** Passes that can still be undone, newest first. */
    spineAssignRuns: (vaultId: string): Promise<{
      success: boolean; runs?: Array<{ runId: string; moves: number; at: string }>; error?: string;
    }> => ipcRenderer.invoke('vault:spineAssignRuns', vaultId),

    reclassify: (
      workspaceId: string,
      userDirRules?: Record<string, string>,
      opts?: { dryRun?: boolean },
    ): Promise<{
      success: boolean;
      reclassified?: number;
      total?: number;
      /** Chronicles left untouched: no source file, or a writer-asserted spine. */
      skipped?: number;
      /** Would have changed, left on the topic the person declared for the file (doc 161 §13). */
      declared?: number;
      breakdown?: Record<string, number>;
      error?: string;
    }> => ipcRenderer.invoke('vault:reclassify', workspaceId, userDirRules ?? {}, opts),

    /**
     * Mirror one vault's typed folder rules (Settings › Spines) where MAIN can
     * read them, so every DocWatch ingest door applies them like the
     * Reclassify button. One direction: this window's localStorage stays the
     * source. `data` is what was WRITTEN after main's guard (doc 57 §11.3).
     */
    setDirRules: (
      vaultId: string,
      rules: Record<string, string>,
    ): Promise<{ success: boolean; error?: string; data?: Record<string, string> }> =>
      ipcRenderer.invoke('vault:setDirRules', vaultId, rules),

    /**
     * Forces a git history re-scan for a vault or all vaults.
     * Useful when commits preceding Mnemosyne init were not captured.
     */
    rescanGit: (vaultId?: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('vault:rescanGit', vaultId),

    /** Fires when the boot mount stream settles (and again when the lazy app
     *  sandboxes warm) — surfaces that read the vault SET at mount re-read. */
    onAllMounted: (cb: (p: { at: string }) => void): (() => void) => {
      const handler = (_e: unknown, p: { at: string }) => cb(p);
      ipcRenderer.on('vaults:mounted', handler);
      return () => ipcRenderer.off('vaults:mounted', handler);
    },
  },

  // ── DocWatch real-time observability ─────────────────────────────────────
  docwatch: {
    /**
     * Subscribes to real-time DocWatch events.
     * Returns an unsubscribe cleanup function.
     *
     * @example
     * const stop = mnemo.docwatch.onEvent(evt => console.log(evt));
     * // Plus tard :
     * stop();
     */
    onEvent: (
      callback: (event: {
        type:         string;
        vaultId:      string;
        vaultName:    string;
        fileName:     string;
        filePath:     string;
        sizeBytes?:   number;
        vectorDim?:   number;
        chronicleId?: string;
        message?:     string;
        timestamp:    string;
        /** [WATCHER-ERROR] 'watcher' = the vault's watcher itself died. */
        scope?:       'file' | 'watcher';
        /** [WATCHER-ERROR] The errno the failure carries, or absent. */
        errorCode?:   string;
      }) => void,
    ): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, evt: unknown) =>
        callback(evt as Parameters<typeof callback>[0]);
      ipcRenderer.on('docwatch:event', listener);
      return () => ipcRenderer.removeListener('docwatch:event', listener);
    },

    /** Current session stats (ingested / errors / skipped) per vault */
    getStats: (vaultId?: string): Promise<{
      success: boolean;
      stats: Record<string, { ingested: number; errors: number; skipped: number; lastFile: string }> | null;
    }> => ipcRenderer.invoke('docwatch:getStats', vaultId),

    /** Returns whether the DocWatch engine is active */
    isActive: (): Promise<{ active: boolean }> =>
      ipcRenderer.invoke('docwatch:isActive'),

    /**
     * Returns the N most recent buffered events from the main process.
     * Call on component mount to replay event history.
     */
    getRecentEvents: (limit = 50): Promise<{ events: unknown[] }> =>
      ipcRenderer.invoke('docwatch:getRecentEvents', limit),

    /** [F11] Watched-folders observability: live per-target watch state */
    getWatchState: (): Promise<{
      success: boolean;
      error?: string;
      data?: {
        engineLive: boolean;
        engineError: string | null;
        vaults: Array<{
          vaultId: string;
          vaultName: string;
          watcherLive: boolean;
          wave: {
            vaultId: string;
            vaultName: string;
            status: 'census' | 'pending' | 'running' | 'throttled' | 'deferred' | 'completed';
            fileCount: number;
            totalBytes: number;
            processed: number;
            errors: number;
            ratePerMin: number;
            etaSeconds: number | null;
            previouslyDeferredAt: string | null;
            policyAdmitted: number;
            policyImmature: number;
            startedAt: string;
          } | null;
          targets: Array<{
            path: string;
            enabled: boolean;
            exists: boolean;
            watchedNow: boolean;
            depth: number;
            extensions: string[];
            lastEvent: { type: string; fileName: string; at: string } | null;
            deferred: { fileCount: number; totalBytes: number; deferredAt: string } | null;
            autoApprove: { patterns: string[]; quarantineHours?: number } | null;
          }>;
        }>;
      };
    }> => ipcRenderer.invoke('docwatch:getWatchState'),

    /**
     * [WAVE] Subscribes to rescan-wave lifecycle events (governance prompt,
     * pass-2 progress). Returns an unsubscribe cleanup function.
     */
    onWave: (
      callback: (event: {
        kind:       'pending' | 'started' | 'progress' | 'completed' | 'deferred' | 'policy';
        vaultId:    string;
        vaultName:  string;
        status:     'census' | 'pending' | 'running' | 'throttled' | 'deferred' | 'completed';
        fileCount:  number;
        totalBytes: number;
        processed:  number;
        errors:     number;
        ratePerMin: number;
        etaSeconds: number | null;
        previouslyDeferredAt: string | null;
        policyAdmitted: number;
        policyImmature: number;
        uncoveredImages: number;
        ocrReadFiles: number;
        startedAt:  string;
        timestamp:  string;
        policy?:    Array<{ targetPath: string; patterns: string[]; admitted: number; immature: number }>;
      }) => void,
    ): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, evt: unknown) =>
        callback(evt as Parameters<typeof callback>[0]);
      ipcRenderer.on('docwatch:wave', listener);
      return () => ipcRenderer.removeListener('docwatch:wave', listener);
    },

    /** [WAVE] Live rescan-wave snapshots — rebuilds prompt/panel state on mount */
    getWaves: (): Promise<{
      success: boolean;
      error?: string;
      data?: {
        waves: Array<{
          vaultId: string;
          vaultName: string;
          status: 'census' | 'pending' | 'running' | 'throttled' | 'deferred' | 'completed';
          fileCount: number;
          totalBytes: number;
          processed: number;
          errors: number;
          ratePerMin: number;
          etaSeconds: number | null;
          previouslyDeferredAt: string | null;
          policyAdmitted: number;
          policyImmature: number;
          uncoveredImages: number;
          ocrReadFiles: number;
          startedAt: string;
        }>;
      };
    }> => ipcRenderer.invoke('docwatch:getWaves'),

    /**
     * [QUEUE] Subscribes to the sequential per-folder ingest line. Every event
     * carries the FULL snapshot (execution order, active entry first) — the
     * renderer replaces its list, never reconciles. Returns an unsubscribe
     * cleanup function.
     */
    onQueue: (
      callback: (event: {
        kind:    'enqueued' | 'started' | 'progress' | 'finished' | 'drained';
        entries: Array<{
          vaultId:    string;
          vaultName:  string;
          targetPath: string;
          fileCount:  number;
          processed:  number;
          status:     'waiting' | 'active';
          etaSeconds: number | null;
          enqueuedAt: string;
        }>;
        timestamp: string;
      }) => void,
    ): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, evt: unknown) =>
        callback(evt as Parameters<typeof callback>[0]);
      ipcRenderer.on('docwatch:queue', listener);
      return () => ipcRenderer.removeListener('docwatch:queue', listener);
    },

    /** [QUEUE] Snapshot of the ingest line — rebuilds panel/title-bar state on mount */
    getQueue: (): Promise<{
      success: boolean;
      error?: string;
      data?: {
        entries: Array<{
          vaultId:    string;
          vaultName:  string;
          targetPath: string;
          fileCount:  number;
          processed:  number;
          status:     'waiting' | 'active';
          etaSeconds: number | null;
          enqueuedAt: string;
        }>;
      };
    }> => ipcRenderer.invoke('docwatch:getQueue'),

    /** [WAVE] The human's governance decision on a pending wave */
    resolveWave: (vaultId: string, decision: 'start' | 'throttled' | 'defer'): Promise<{
      success: boolean;
      error?: string;
      resolved?: boolean;
    }> => ipcRenderer.invoke('docwatch:resolveWave', vaultId, decision),

    /** [WAVE] Switches a slowed-down wave to full speed while it runs */
    accelerateWave: (vaultId: string): Promise<{
      success: boolean;
      error?: string;
      accelerated?: boolean;
    }> => ipcRenderer.invoke('docwatch:accelerateWave', vaultId),

    /** [POLICY] Revokes a target's standing auto-approve rule (manifest + hot-wire) */
    revokeAutoApprove: (vaultId: string, targetPath: string): Promise<{
      success: boolean;
      error?: string;
      watched?: boolean;
      watchError?: string;
    }> => ipcRenderer.invoke('docwatch:revokeAutoApprove', vaultId, targetPath),
    getIngestGaps: (vaultId?: string): Promise<{
      success: boolean;
      error?: string;
      data?: {
        observed: boolean;
        uncoveredImages: number;
        uncoveredImageExts: Record<string, number>;
        ocrReadFiles: number;
        pendingEmbeds: number;
        pendingOcr: number;
      };
    }> => ipcRenderer.invoke('docwatch:getIngestGaps', vaultId),
    retryPending: (vaultId?: string): Promise<{
      success: boolean;
      error?: string;
      data?: { queued: number; vanished: number; embeds: number; ocr: number };
    }> => ipcRenderer.invoke('docwatch:retryPending', vaultId),
  },

  // ── Notes — spine manager actions (human-triggered) ────────────────────────
  notesSpines: {
    /** Recomputes the spines of every note under the folder from its current content — no re-embed. */
    reclassify: (folderPath: string): Promise<{
      success: boolean; error?: string; data?: { scanned: number; changed: number };
    }> => ipcRenderer.invoke('notes:reclassifySpines', folderPath),
    /** Removes the inherited `spine: IDEATIONAL` default line; the watcher re-ingests the changed files. */
    stripDefaults: (folderPath: string): Promise<{
      success: boolean; error?: string; data?: { scanned: number; stripped: number };
    }> => ipcRenderer.invoke('notes:stripDefaultSpines', folderPath),
    /** Closest neighbours of one note WITHOUT the display threshold — or indexed:false when it has no chronicle. */
    findConnections: (filePath: string): Promise<{
      success: boolean; error?: string;
      data?: { indexed: boolean; neighbors: Array<{ path: string; score: number }> };
    }> => ipcRenderer.invoke('notes:findConnections', filePath),
  },

  // ── Governance Layer — duplicate detection + arbitration ───────────────────
  /**
   * The apps registered on the SDK door (:7799), and taking one's access back.
   *
   * A permission that can be given and never found again is a one-way door;
   * this is the other half, for the door an agent walks through.
   */
  sdkApps: {
    /** One row per registered app. `connections: 0` is a state, not a filter. */
    list: (): Promise<{
      success: boolean; error?: string;
      data?: Array<{
        id: string; name: string; version: string; scopes: string[];
        connections: number; firstParty: boolean;
      }>;
    }> => ipcRenderer.invoke('sdkApps:list'),

    /**
     * Cut one app off: registry entry deleted, every live connection closed,
     * consent withdrawn so it cannot register again without being asked.
     *
     * 🎭 `consentWithdrawn: false` means the connections are closed and it WILL
     * come back — a different sentence from a failure, and the caller must say
     * that one rather than print a success.
     */
    revoke: (appId: string): Promise<{
      success: boolean; error?: string;
      data?: { revoked: boolean; connections: number; closed: number; consentWithdrawn: boolean };
    }> => ipcRenderer.invoke('sdkApps:revoke', appId),

    /**
     * One SDK memory method (`sdk.ask`, `sdk.ingest`, `sdk.vaults.list`,
     * `sdk.spine.assignments`, `sdk.dream.bridges`) run for a cartridge, from
     * the bridge (doc 288 §10). `data` is what the method answers on :7799.
     */
    cartridgeCall: (req: { cartridgeId: string; method: string; params?: Record<string, unknown> }): Promise<{
      success: boolean; error?: string; data?: unknown;
    }> => ipcRenderer.invoke('sdkApps:cartridgeCall', req),
  },

  governance: {
    /** Cross-vault near-duplicate clusters (cached; `force` recomputes). Members carry their vaultId. */
    getDuplicateClusters: (opts?: { force?: boolean; cachedOnly?: boolean }): Promise<{
      success: boolean; error?: string; data?: { clusters: unknown[] };
    }> => ipcRenderer.invoke('governance:getDuplicateClusters', opts),

    /** Subscribe to governance change events (e.g. duplicate count updated). Returns an unsubscribe fn. */
    onEvent: (callback: (event: { type: string; clusterCount: number; ts: string }) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, evt: unknown) => callback(evt as Parameters<typeof callback>[0]);
      ipcRenderer.on('governance:event', listener);
      return () => ipcRenderer.removeListener('governance:event', listener);
    },

    /** Record the human's ruling on one cluster member (source of truth + relation). */
    setRelation: (vaultId: string, input: {
      filePath: string; clusterKey: string;
      relationType: 'canonical' | 'translation' | 'variant' | 'stale' | 'backup';
      canonicalPath?: string | null; lang?: string | null;
      decidedBy?: 'human' | 'auto'; reason?: string | null;
    }): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('governance:setRelation', { vaultId, input }),

    /** List existing rulings (optionally for one cluster). */
    getRelations: (vaultId: string, clusterKey?: string): Promise<{
      success: boolean; error?: string; data?: unknown[];
    }> => ipcRenderer.invoke('governance:getRelations', { vaultId, clusterKey }),

    /** Revert a ruling (reversible — never destructive to the memory). */
    clearRelation: (vaultId: string, filePath: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('governance:clearRelation', { vaultId, filePath }),

    /** [VERSION-FAMILY] doc 261 lot 2: version families of every active vault. */
    getVersionFamilies: (): Promise<{ success: boolean; error?: string; data?: { families: Array<{ vaultId: string; vaultName: string; newest: string; older: string[]; broken: string[] }> } }> =>
      ipcRenderer.invoke('governance:getVersionFamilies'),

    /** [VERSION-FAMILY] Break (`linked: false`) or restore (`linked: true`) one older file's version link. */
    setVersionLink: (vaultId: string, filePath: string, linked: boolean): Promise<{ success: boolean; error?: string; data?: { changed: boolean } }> =>
      ipcRenderer.invoke('governance:setVersionLink', { vaultId, filePath, linked }),

    /** [AUTO] Ask the LLM to analyse a cluster and propose a verdict (human ratifies). */
    analyzeCluster: (clusterKey: string, members: Array<{ filePath: string; id: number }>): Promise<{
      success: boolean; error?: string;
      data?: {
        notDuplicate: boolean; canonicalPath: string | null; summary: string;
        members: Array<{ filePath: string; relation: string; confidence: number; reason: string }>;
      };
    }> => ipcRenderer.invoke('governance:analyzeCluster', { clusterKey, members }),

    /** Read the duplicate-detection config (current rules + factory defaults). */
    getConfig: (): Promise<{
      success: boolean; error?: string;
      data?: { config: { ignoredBasenames: string[]; structuralExtensions: string[] }; defaults: { ignoredBasenames: string[]; structuralExtensions: string[] } };
    }> => ipcRenderer.invoke('governance:getConfig'),

    /** Update the duplicate-detection config and trigger a re-scan. */
    setConfig: (config: { ignoredBasenames: string[]; structuralExtensions: string[] }): Promise<{
      success: boolean; error?: string;
      data?: { config: { ignoredBasenames: string[]; structuralExtensions: string[] } };
    }> => ipcRenderer.invoke('governance:setConfig', config),
  },

  // ── Vault encryption at rest (SQLCipher AES-256) ───────────────────────────
  vaultEncryption: {
    /** Current custody state for the settings panel. Never returns key material. */
    status: (): Promise<{
      success: boolean; error?: string;
      data?: {
        armed: boolean;
        envelope: 'os-keystore' | null;
        createdAt: string | null;
        osKeystoreAvailable: boolean;
        activationPending: boolean;
        portableEnvelopeAvailable?: boolean;
        portableArmingPossible?: boolean;
      };
    }> => ipcRenderer.invoke('vaultEncryption:status'),

    /** Mint a fresh key + recovery phrase + spot-check quiz. Persists NOTHING. */
    begin: (): Promise<{
      success: boolean; error?: string;
      data?: { phrase: string; words: string[]; confirmPositions: number[] };
    }> => ipcRenderer.invoke('vaultEncryption:begin'),

    /** Verify the quiz answers, then arm encryption and migrate existing vaults. */
    confirm: (answers: Record<number, string>): Promise<{
      success: boolean; error?: string;
      data?: { armed: boolean; migrated: number; failures: Array<{ path: string; error?: string }>; restartRecommended: boolean };
    }> => ipcRenderer.invoke('vaultEncryption:confirm', { answers }),

    /** Check a written-down phrase against the armed key (no key ever leaves main). */
    verifyPhrase: (phrase: string): Promise<{
      success: boolean; error?: string; data?: { matches: boolean };
    }> => ipcRenderer.invoke('vaultEncryption:verifyPhrase', { phrase }),

    /** Re-seal a key from a recovery phrase on a fresh machine. */
    restore: (phrase: string): Promise<{
      success: boolean; error?: string; data?: { restored: boolean; migrated: number };
    }> => ipcRenderer.invoke('vaultEncryption:restore', { phrase }),

    /** Drop a pending activation (user backed out before confirming). */
    cancel: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('vaultEncryption:cancel'),
  },

  // ── Carrier passphrase envelope (doc 65 §5.3 — the portable secrets) ───────
  // The carrier key NEVER crosses this bridge: a passphrase goes in, a verdict
  // comes back. `error` is a stable code the renderer runs through t().
  /**
   * The portable cartridge (doc 66): a memory written to a drive, and read back.
   * `plan` and `inspect` only look; `export` and `import` are the two that move
   * bytes, and both take the slugs the human chose.
   */
  cartridge: {
    /** What a cartridge would carry, sized, before anything is written. */
    plan: (): Promise<{
      success: boolean; error?: string;
      data?: {
        vaults: { slug: string; displayName: string; bytes: number }[];
        skipped: { displayName: string; reason: 'NO_SLUG' | 'DB_MISSING' | 'DB_UNREADABLE' }[];
        configFiles: number;
        totalBytes: number;
        /** Whether the memory on the drive will be SQLCipher-encrypted —
         *  measured from the databases' own header bytes, never from a key
         *  file existing. */
        encrypted: boolean;
        /** The vaults that would travel in CLEARTEXT, named. */
        plaintextVaults: string[];
      };
    }> => ipcRenderer.invoke('cartridge:plan'),

    /** Writes the chosen vaults under `<destPath>/Mnemosyne/`. */
    export: (destPath: string, slugs: string[]): Promise<{
      success: boolean; error?: string;
      data?: { manifestPath?: string; vaults: number };
    }> => ipcRenderer.invoke('cartridge:export', { destPath, slugs }),

    /** Reads a carrier and says what is on it. Touches nothing on this machine. */
    inspect: (path: string): Promise<{
      success: boolean; error?: string;
      data?: {
        root: string;
        verdict: CartridgeVerdict;
        unclean: { host: string; at: string } | null;
        /** The wallet the manifest CLAIMS signed it… */
        signature: { wallet: string } | null;
        /** …and whether anything here actually checked it. */
        signatureChecked: boolean;
        createdAt: string | null;
        appVersion: string | null;
        hostId: string | null;
        secrets: 'none' | 'credits' | 'keys' | null;
        vaults: { slug: string; displayName: string; bytes: number }[];
      };
    }> => ipcRenderer.invoke('cartridge:inspect', { path }),

    /** Stages the chosen vaults; the next start applies them. */
    import: (path: string, slugs: string[]): Promise<{
      success: boolean; error?: string;
      data?: {
        stagedVaults?: number; configFiles?: number; verdict?: CartridgeVerdict;
        /** Config entries the import declined, each with its reason. */
        refusedConfig?: { file: string; why: 'not-a-plain-name' | 'secret' | 'would-strand-secrets' }[];
      };
    }> => ipcRenderer.invoke('cartridge:import', { path, slugs }),
  },

  carrier: {
    /** Whether a passphrase is set, the session unlocked, this machine trusted. */
    status: (): Promise<{
      success: boolean; error?: string;
      data?: CarrierStatus;
    }> => ipcRenderer.invoke('carrier:status'),

    /** First-time set. Refuses (ALREADY_SET) if this carrier already has one. */
    setPassphrase: (passphrase: string): Promise<{
      success: boolean; error?: string; data?: CarrierStatus;
    }> => ipcRenderer.invoke('carrier:setPassphrase', { passphrase }),

    /** Open the session from a typed passphrase, optionally trusting this host. */
    unlock: (passphrase: string, trustMachine = true): Promise<{
      success: boolean; error?: string; data?: CarrierStatus;
    }> => ipcRenderer.invoke('carrier:unlock', { passphrase, trustMachine }),

    /** Re-seal every secret under a new passphrase. Journalled: an interrupted
     *  change is finished (or rolled back) at the next boot. */
    changePassphrase: (oldPassphrase: string, newPassphrase: string): Promise<{
      success: boolean; error?: string;
      data?: CarrierStatus & { resealed: string[]; machineRetrusted: boolean };
    }> => ipcRenderer.invoke('carrier:changePassphrase', { oldPassphrase, newPassphrase }),

    /** Drop the key from memory. The carrier and machine trust are untouched. */
    lock: (): Promise<{ success: boolean; error?: string; data?: CarrierStatus }> =>
      ipcRenderer.invoke('carrier:lock'),

    /** Delete machine.key — next boot on this host asks again. Touches no data. */
    forgetThisMachine: (): Promise<{
      success: boolean; error?: string; data?: CarrierStatus & { removed: boolean };
    }> => ipcRenderer.invoke('carrier:forgetThisMachine'),
  },

  // ── [DOC-65-F1] Vault database slugs — DRY RUN ONLY ────────────────────────
  // Reports what renaming the databases to stable slugs would do. There is no
  // executor: lot 4 touches irreplaceable data, so the plan ships first.
  vaultSlug: {
    /** What a slug migration would do. Writes nothing. */
    plan: (): Promise<{
      success: boolean; error?: string;
      data?: {
        plan: VaultSlugPlan; report: string; staged: boolean; labels?: Record<string, string>;
        census?: Record<string, VaultSlugCollisionCensus>;
      };
    }> => ipcRenderer.invoke('vaultSlug:plan'),

    /** Stage it for the next boot. Renames nothing now — SQLite holds locks on
     *  open databases, so the work happens before anything mounts. Refuses an
     *  unsafe plan. */
    stage: (): Promise<{
      success: boolean; error?: string;
      data?: { staged: number; restartRequired: boolean; blockers?: string[] };
    }> => ipcRenderer.invoke('vaultSlug:stage'),
  },

  // ── Cross-vault folder overlap (de-dup of nested tracked folders) ──────────
  overlap: {
    /** Preview the resolution plan (detect nested-folder overlaps + size the purge). */
    scan: (): Promise<{
      success: boolean; error?: string;
      data?: {
        plan: {
          actions: Array<{
            winnerVaultId: string; winnerDisplayName: string;
            loserVaultId: string; loserDisplayName: string;
            ancestorPath: string; excludedPath: string;
            ignoreGlobs: string[];
            /** null: the count could not be measured (never 0 for unknown). */
            duplicateCount: number | null;
          }>;
          totalDuplicates: number | null;
        };
      };
    }> => ipcRenderer.invoke('overlap:scan'),

    /**
     * Apply the resolution to the pairs the person confirmed ({ vault: loser
     * vault id, folder: excluded path, expected: the count shown }), or to every
     * action with `all: true`. Errors: NOTHING_CHOSEN, PLAN_CHANGED, COUNT_UNKNOWN, BAD_REQUEST.
     */
    resolve: (args: {
      mode?: 'auto' | 'manual';
      pairs?: Array<{ vault: string; folder: string; expected: number }>;
      all?: true;
    }): Promise<{
      success: boolean; error?: string; detail?: string;
      data?: {
        report: {
          actions: Array<{
            loserVaultId: string; winnerVaultId: string; excludedPath: string;
            targetFound: boolean; globsAdded: string[]; ruledFiles: number; purged: number;
          }>;
          totalPurged: number; totalRuled: number;
        };
      };
    }> => ipcRenderer.invoke('overlap:resolve', args),
  },

  // ── Memory health scan (read-only; main/ipc/healthHandlers) ────────────────
  health: {
    /**
     * Measure what the registry, the word index and the disk say about each
     * other. `deep` also compares file CONTENT and costs seconds, so it is a
     * separate press and never the default.
     *
     * ⛔ It repairs NOTHING. Every fix belongs to a channel that already says who
     * is allowed to run it (`overlap:resolve` above, the vault handlers for a
     * purge). A scan that could also repair is a scan nobody dares to run.
     *
     * 🎭 A finding's `count` is `number | null`: `null` is "could not look" and
     * must never reach a screen as 0.
     */
    scan: (args?: { deep?: boolean }): Promise<{
      success: boolean; error?: string; data?: HealthReport;
    }> => ipcRenderer.invoke('health:scan', args),
  },

  // ── Dream State config + on-demand LLM interpretation ──────────────────────
  dream: {
    /** Current config (categories + interpretation) + the category→spines map. */
    getConfig: (): Promise<{
      success: boolean; error?: string;
      data?: {
        config: {
          enabled: boolean;
          dreamLayer: number;
          autoSeal: boolean;
          categories: Record<string, boolean>;
          interpret: {
            enabled: boolean;
            model: 'local' | 'cloud';
            kinds: Record<string, boolean>;
            offer: 'surprising' | 'balanced' | 'all';
            dailyCap: number;
          };
        };
        categories: Record<string, readonly string[]>;
        /** Whether the engine runs now (null: the boot still mounting); `config.enabled` is what the next start does. */
        engineRunning?: boolean | null;
      };
    }> => ipcRenderer.invoke('dream:getConfig'),

    /** Persist config; categories/dreamLayer apply live, `enabled` needs a restart. */
    setConfig: (config: {
      enabled?: boolean;
      dreamLayer?: number;
      autoSeal?: boolean;
      categories: Record<string, boolean>;
      interpret?: {
        enabled?: boolean;
        model?: 'local' | 'cloud';
        kinds?: Record<string, boolean>;
        offer?: 'surprising' | 'balanced' | 'all';
        dailyCap?: number;
      };
    }): Promise<{ success: boolean; error?: string; data?: { config: unknown; requiresRestart?: boolean; engineRunning?: boolean | null } }> =>
      ipcRenderer.invoke('dream:setConfig', config),

    /** Trigger a dream scan now (instead of waiting for idle). */
    forceScan: (): Promise<{ success: boolean; error?: string; data?: { ran: boolean; newBridges: number } }> =>
      ipcRenderer.invoke('dream:forceScan'),

    /** On-demand LLM interpretation of one dream bridge (cost-guarded, cached). */
    interpretLead: (pair: { aVault: string; aId: number; bVault: string; bId: number }): Promise<{
      success: boolean; error?: string;
      data?: {
        verdict?: { actionable: boolean; kind: string; summary: string; confidence: number; model: string; at: string };
        cached?: boolean; skipped?: string; cap?: number; used?: number;
      };
    }> => ipcRenderer.invoke('dream:interpretLead', pair),

    /** Aggregated dashboard read: engine state, ledgers, deep-dream job, routing. */
    getDashboard: (): Promise<{
      success: boolean; error?: string;
      data?: {
        enabled: boolean;
        deepDream: {
          running: boolean; phase: string; startedAt: string | null; finishedAt: string | null;
          error: string | null;
          spineSort: { scanned: number; total: number; updated: number; createdSubspines: string[]; failedBatches: number; refused: number; refusedExamples: string[]; declared?: number } | null;
          consolidation: {
            topicsEligible: number; consolidated: number; sealed: number; drafts: number;
            skippedFresh: number; skippedRevoked: number; failed: number; durationMs: number; currentTopic?: string;
          } | null;
          bridges: { newBridges: number; primeIndex: number } | null;
          routes: { spineSort: string; consolidate: string } | null;
        } | null;
        /**
         * A run a previous process died under (crash, kill — not a quit). While
         * present the automatic dream does not start on its own. Absent on the
         * not-enabled branch.
         */
        interruptedRun?: { startedAt: string; phase: string; lastStep: string } | null;
        /** Last COMPLETED run (persisted — survives restart). Same shape as deepDream. */
        lastRun: {
          running: boolean; phase: string; startedAt: string | null; finishedAt: string | null;
          error: string | null;
          spineSort: { scanned: number; total: number; updated: number; createdSubspines: string[]; failedBatches: number; refused: number; refusedExamples: string[]; declared?: number } | null;
          consolidation: {
            topicsEligible: number; consolidated: number; sealed: number; drafts: number;
            skippedFresh: number; skippedRevoked: number; failed: number; durationMs: number; currentTopic?: string;
          } | null;
          bridges: { newBridges: number; primeIndex: number } | null;
          routes: { spineSort: string; consolidate: string } | null;
        } | null;
        consolidations: Array<{
          id: number; spine: string; status: 'draft' | 'sealed' | 'revoked';
          ledgerChars: number; sourceCount: number; sourceVaults: string[];
          model: string; route: string; gate: string; durationMs: number; updatedAt: string;
        }>;
        counts: { draft: number; sealed: number; revoked: number };
        scanner: {
          cycle: unknown; latestPrimeIndex: { primeIndex: number; scannedAt: string } | null;
          sessions: unknown[]; totalBridges: number;
        } | null;
        dreamChronicles: { consolidations: number; drafts: number; leads: number };
        routing: Array<{ id: string; pref: 'auto' | 'local' | 'cloud'; localModelId: string; cloudModelId: string; resolved: string; mode: 'local' | 'cloud' }>;
        localModels: Array<{ id: string; label: string; ready: boolean }>;
        dreamLayer: number;
      };
    }> => ipcRenderer.invoke('dream:getDashboard'),

    /** Forced dodo mode — run the full deep-dream sequence now. */
    runDeepDream: (): Promise<{ success: boolean; error?: string; data?: { started: boolean } }> =>
      ipcRenderer.invoke('dream:runDeepDream'),

    /** Graceful stop — the current step finishes, the rest is skipped. */
    stopDeepDream: (): Promise<{ success: boolean; error?: string; data?: { stopped: boolean } }> =>
      ipcRenderer.invoke('dream:stopDeepDream'),

    /** Morning governance on one consolidation: approve draft / revoke / reset. */
    reviewConsolidation: (args: { id: number; action: 'approve' | 'revoke' | 'reset' }): Promise<{
      success: boolean; error?: string; data?: { done: boolean };
    }> => ipcRenderer.invoke('dream:reviewConsolidation', args),

    /** Full detail of one consolidation — the ledger text + per-vault sources */
    getConsolidation: (id: number): Promise<{
      success: boolean; error?: string;
      data?: {
        id: number; spine: string; status: string; gate: string | null;
        model: string | null; route: string | null; durationMs: number | null;
        updatedAt: string; ledger: string;
        sources: Array<{ vault: string; count: number }>;
      };
    }> => ipcRenderer.invoke('dream:getConsolidation', id),

    /** Dream bridge explorer (doc 193) — every pair, both memories resolved, counted. */
    listBridges: (): Promise<{ success: boolean; error?: string; data?: unknown }> =>
      ipcRenderer.invoke('dream:listBridges'),
    /** One pair side by side; opening it takes it out of "new". */
    getBridge: (args: { key: string }): Promise<{ success: boolean; error?: string; data?: unknown }> =>
      ipcRenderer.invoke('dream:getBridge', args),
    /** The human's triage on one or many pairs — never a deletion. */
    setBridgeStatus: (args: { keys: string[]; status: 'new' | 'seen' | 'kept' | 'pinned' | 'dismissed' }): Promise<{ success: boolean; error?: string; data?: unknown }> =>
      ipcRenderer.invoke('dream:setBridgeStatus', args),
    /** One inference (cached per pair): why the dream linked these two memories. */
    explainBridge: (args: { key: string; regenerate?: boolean; lang?: string }): Promise<{ success: boolean; error?: string; data?: unknown }> =>
      ipcRenderer.invoke('dream:explainBridge', args),
  },

  // ── Task→tier routing (doc 54 — local/cloud + pinned model per task) ───────
  tasks: {
    /** Current prefs/pins + live resolution + installed chat models. */
    getRouting: (): Promise<{
      success: boolean; error?: string;
      data?: {
        tasks: Record<string, { route: 'auto' | 'local' | 'cloud'; localModelId?: string; cloudModelId?: string }>;
        resolved: Array<{ id: string; pref: 'auto' | 'local' | 'cloud'; localModelId: string; cloudModelId: string; resolved: string; mode: 'local' | 'cloud' }>;
        localModels: Array<{ id: string; label: string; ready: boolean }>;
      };
    }> => ipcRenderer.invoke('tasks:getRouting'),

    /** Persist prefs/pins ('auto' resolution stays live per call). */
    setRouting: (args: {
      tasks: Record<string, { route: 'auto' | 'local' | 'cloud'; localModelId?: string; cloudModelId?: string } | 'auto' | 'local' | 'cloud'>;
    }): Promise<{
      success: boolean; error?: string;
      data?: {
        tasks: Record<string, { route: 'auto' | 'local' | 'cloud'; localModelId?: string; cloudModelId?: string }>;
        resolved: Array<{ id: string; pref: 'auto' | 'local' | 'cloud'; localModelId: string; cloudModelId: string; resolved: string; mode: 'local' | 'cloud' }>;
        localModels: Array<{ id: string; label: string; ready: boolean }>;
      };
    }> => ipcRenderer.invoke('tasks:setRouting', args),
  },

  // ── Web search (opt-in, sovereign) ─────────────────────────────────────────
  web: {
    /** Run an opt-in web search (SearXNG + optional content read). Echoes the exact query sent. */
    search: (query: string, preparedQuery?: string): Promise<{
      success: boolean; error?: string;
      data?: {
        query: string;
        originalQuery: string;
        provider: 'jina' | 'searxng' | 'hermes';
        results: Array<{ title: string; url: string; snippet: string; content?: string; engine?: string }>;
        dropped: number;
      };
    }> => ipcRenderer.invoke('web:search', query, preparedQuery),

    /** Ask a small model whether this question needs the live web (any language). */
    triage: (question: string): Promise<{
      success: boolean; error?: string;
      data?: { needsWeb: boolean; query: string } | null;
    }> => ipcRenderer.invoke('web:triage', question),

    /** [DOC-214 §7] One whole https page read on this machine (the Translator). Error = a code.
     *  `appId`: the cartridge that asked, from the bridge (doc 284 §12.6). */
    readPage: (url: string, appId?: string): Promise<{
      success: boolean; error?: string;
      data?: { url: string; title: string | null; published: string | null; text: string; truncated: boolean };
    }> => ipcRenderer.invoke('web:readPage', url, appId),

    /** Probe the backend with a control query: reachable AND returning on-topic results. */
    test: (): Promise<{
      success: boolean; error?: string;
      data?: { ok: boolean; ms: number; count: number; relevant: boolean; sample?: string; error?: string };
    }> => ipcRenderer.invoke('web:test'),

    /** Subscribe to pipeline progress (reformulating → web_search → web_reading). */
    onProgress: (cb: (p: { stage: string }) => void) => {
      const handler = (_: unknown, p: { stage: string }) => cb(p);
      ipcRenderer.on('web:progress', handler);
      return () => ipcRenderer.off('web:progress', handler);
    },

    /** Docker availability + our SearXNG container's state. */
    searxngStatus: (): Promise<{
      success: boolean; error?: string;
      data?: { docker: 'no-cli' | 'no-daemon' | 'ready'; container: 'absent' | 'stopped' | 'running'; url: string };
    }> => ipcRenderer.invoke('web:searxngStatus'),

    /** One-click local SearXNG: pull → run → wait until it answers JSON. */
    searxngStart: (): Promise<{
      success: boolean; error?: string;
      data?: { ok: boolean; url: string; error?: string; docker: 'no-cli' | 'no-daemon' | 'ready' };
    }> => ipcRenderer.invoke('web:searxngStart'),

    /** Stop the local SearXNG container. */
    searxngStop: (): Promise<{ success: boolean; error?: string; data?: { ok: boolean; error?: string } }> =>
      ipcRenderer.invoke('web:searxngStop'),

    /** Subscribe to container start progress (checking → pulling → starting → waiting → ready). */
    onSearxngProgress: (cb: (p: { phase: string }) => void) => {
      const handler = (_: unknown, p: { phase: string }) => cb(p);
      ipcRenderer.on('web:searxngProgress', handler);
      return () => ipcRenderer.off('web:searxngProgress', handler);
    },

    /** Subscribe to config changes, so an open chat picks up a new setup immediately. */
    onConfigChanged: (cb: (cfg: { enabled: boolean; provider: 'jina' | 'searxng' | 'hermes'; searxngUrl: string; triggerWords: string[]; jinaApiKey?: string; hermesConsentAt?: string | null; pageReader?: 'jina' | 'local' }) => void) => {
      const handler = (_: unknown, cfg: { enabled: boolean; provider: 'jina' | 'searxng' | 'hermes'; searxngUrl: string; triggerWords: string[]; jinaApiKey?: string; hermesConsentAt?: string | null; pageReader?: 'jina' | 'local' }) => cb(cfg);
      ipcRenderer.on('web:configChanged', handler);
      return () => ipcRenderer.off('web:configChanged', handler);
    },

    /** Read the persisted web-search configuration. */
    getConfig: (): Promise<{
      success: boolean; error?: string;
      data?: { enabled: boolean; provider: 'jina' | 'searxng' | 'hermes'; searxngUrl: string; maxResults: number; reformulate: boolean; depth: 'fast' | 'deep'; strictRelevance: boolean; triggerWords: string[]; jinaApiKey?: string; hermesConsentAt?: string | null; pageReader?: 'jina' | 'local' };
    }> => ipcRenderer.invoke('web:getConfig'),

    /** Persist a partial web-search configuration patch. */
    setConfig: (patch: {
      enabled?: boolean; provider?: 'jina' | 'searxng' | 'hermes'; searxngUrl?: string; maxResults?: number; reformulate?: boolean; depth?: 'fast' | 'deep'; strictRelevance?: boolean; triggerWords?: string[]; jinaApiKey?: string;
      /** Hermes provider consent: true stamps it in main, false withdraws it. */
      hermesConsent?: boolean;
      /** Who reads full pages: Jina Reader, or this machine. */
      pageReader?: 'jina' | 'local';
    }): Promise<{ success: boolean; error?: string; data?: unknown }> =>
      ipcRenderer.invoke('web:setConfig', patch),
  },

  // ── Soul: the assistant's personality (Psyche soul.json or an archetype) ────
  soul: {
    /** Read the active personality. */
    get: (): Promise<{ success: boolean; error?: string; data?: SoulConfigDTO }> =>
      ipcRenderer.invoke('soul:get'),

    /** Adopt a soul.json forged in Psyche — the caller passes the file's contents. */
    import: (rawJson: string): Promise<{ success: boolean; error?: string; data?: SoulConfigDTO }> =>
      ipcRenderer.invoke('soul:import', rawJson),

    /** Adopt one of the 16 built-in archetypes. */

    /** Turn the personality on or off without forgetting it. */
    setEnabled: (enabled: boolean): Promise<{ success: boolean; error?: string; data?: SoulConfigDTO }> =>
      ipcRenderer.invoke('soul:setEnabled', enabled),

    /** Forget the personality entirely. */
    clear: (): Promise<{ success: boolean; error?: string; data?: SoulConfigDTO }> =>
      ipcRenderer.invoke('soul:clear'),

    /** Subscribe to personality changes, so an open chat picks them up live. */
    onChanged: (cb: (cfg: SoulConfigDTO) => void) => {
      const handler = (_: unknown, cfg: SoulConfigDTO) => cb(cfg);
      ipcRenderer.on('soul:changed', handler);
      return () => ipcRenderer.off('soul:changed', handler);
    },
  },

  // ── Capabilities ("skills") — discrete actions Mnemosyne can run ────────────
  capability: {
    /** List every registered capability (id + description + arg schema). */
    list: (): Promise<{
      success: boolean; error?: string;
      data?: Array<{
        id: string; title: string; description: string;
        args: Record<string, { type: 'string' | 'number' | 'boolean'; required?: boolean; description: string }>;
      }>;
    }> => ipcRenderer.invoke('capability:list'),

    /** Run a capability by id with its arguments. */
    run: (id: string, args: Record<string, unknown>): Promise<{ success: boolean; error?: string; data?: unknown }> =>
      ipcRenderer.invoke('capability:run', id, args),

    /** List the user's persisted declarative ("composed") skills. */
    listDeclarative: (): Promise<{ success: boolean; error?: string; data?: unknown[] }> =>
      ipcRenderer.invoke('capability:listDeclarative'),
    /** Insert/update a declarative skill; returns the full list. */
    saveDeclarative: (skill: unknown): Promise<{ success: boolean; error?: string; data?: unknown[] }> =>
      ipcRenderer.invoke('capability:saveDeclarative', skill),
    /** Delete a declarative skill by id; returns the remaining list. */
    deleteDeclarative: (id: string): Promise<{ success: boolean; error?: string; data?: unknown[] }> =>
      ipcRenderer.invoke('capability:deleteDeclarative', id),
    /** Run a declarative skill by id with collected inputs. */
    runDeclarative: (id: string, inputs: Record<string, string>): Promise<{ success: boolean; error?: string; data?: unknown }> =>
      ipcRenderer.invoke('capability:runDeclarative', id, inputs),
  },

  // ── Memory probe (retrieval-only, for the chat's Auto web mode) ─────────────
  memory: {
    /** Retrieval-only: returns the top similarity score + hit count, no generation. */
    probe: (req: { query: string; vaultId?: string; queryMode?: 'HYBRID' | 'UNIFIED' }): Promise<{
      success: boolean; error?: string; data?: { topScore: number; count: number; weakBelow: number };
    }> => ipcRenderer.invoke('memory:probe', req),
    /**
     * What the memory holds about a person or a subject (doc 154 lot 1). Local
     * retrieval only, MAXIMUM vaults never served; every line carries its source.
     */
    recallLocal: (req: { kind: 'person'; name?: string; email?: string; limit?: number } | { kind: 'topic'; text: string; limit?: number; auto?: boolean } | { kind: 'term'; text: string; limit?: number }): Promise<{
      success: boolean; error?: string;
      data?: { lines: Array<{ vault: string; filePath?: string; date?: string; excerpt: string }>; withheld: number };
    }> => ipcRenderer.invoke('memory:recallLocal', req),
    /**
     * The candidates a question names (open interface lot 2): main holds the
     * rule for when a vault name counts, and answers only among `candidates`.
     */
    vaultsNamedIn: (req: { question: string; candidates: Array<{ key: string; name: string }> }): Promise<{
      success: boolean; error?: string; data?: string[];
    }> => ipcRenderer.invoke('memory:vaultsNamedIn', req),
  },

  /** The assistant's day (doc 154 lots 3-5). */
  daily: {
    /**
     * The morning briefing's text to Hermes' Telegram home channel. Refused
     * unless the gateway already runs; no model is called.
     */
    briefingTelegram: (req: { text: string }): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('daily:briefingTelegram', req),
    /**
     * Until when main keeps its own sound quiet (a cartridge watch's
     * notification) while an appointment is under way; null lifts it.
     */
    setQuiet: (req: { until: number | null }): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('daily:setQuiet', req),
    /** The quiet window in force, for a window that opened mid-meeting. */
    getQuiet: (): Promise<{ success: boolean; error?: string; data?: { until: number | null } }> =>
      ipcRenderer.invoke('daily:getQuiet'),
    /** Every change of the quiet window, pushed by main to every window. Returns the unsubscribe. */
    onQuietChanged: (cb: (state: { until: number | null }) => void) => {
      const handler = (_: unknown, state: { until: number | null }) => cb(state);
      ipcRenderer.on('daily:quietChanged', handler);
      return () => { ipcRenderer.off('daily:quietChanged', handler); };
    },
    /**
     * A routine's playlist step (doc 154 lot 5): MnemoPlayer's declared
     * `playPlaylist` through the agents' door, as the person's own.
     */
    playPlaylist: (req: { name: string }): Promise<{ success: boolean; error?: string; detail?: string }> =>
      ipcRenderer.invoke('daily:playPlaylist', req),
    /**
     * An app action step of an adopted routine file (doc 154 §5.2): any
     * action the installed app declares, never a spend, the person's own.
     */
    runAction: (req: { cartridgeId: string; action: string; args?: Record<string, unknown> }): Promise<{ success: boolean; error?: string; detail?: string }> =>
      ipcRenderer.invoke('daily:runAction', req),
    /** The routine files of `~/.mnemosyne/routines` (doc 154 §5.2), each read as a routine or with its error. */
    routineFiles: (): Promise<{ success: boolean; error?: string; data?: { files: Array<{ file: string; ok: true; title: string; summary?: string; steps: Array<{ cartridgeId: string; action: string; args: Record<string, unknown> }>; hash: string } | { file: string; ok: false; error: string }>; skipped: number; dir: string; max: number } }> =>
      ipcRenderer.invoke('daily:routineFiles'),
  },

  /** The My Day screen (doc 282): modules, frozen days, likes and favourites, the person's feeds. */
  myDay: {
    get: (): Promise<{ success: boolean; error?: string; data?: MyDayState }> => ipcRenderer.invoke('myDay:get'),
    setModules: (modules: MyDayModule[]): Promise<{ success: boolean; error?: string; data?: MyDayModule[] }> =>
      ipcRenderer.invoke('myDay:setModules', modules),
    setSettings: (patch: Partial<MyDaySettings>): Promise<{ success: boolean; error?: string; data?: MyDaySettings }> =>
      ipcRenderer.invoke('myDay:setSettings', patch),
    like: (req: { item: unknown; on: boolean }): Promise<{ success: boolean; error?: string; data?: number }> =>
      ipcRenderer.invoke('myDay:like', req),
    favorite: (req: { on: true; item: unknown; vaultId: string; fileName: string } | { on: false; key: string }): Promise<{ success: boolean; error?: string; data?: number }> =>
      ipcRenderer.invoke('myDay:favorite', req),
    writeDay: (req: { day: string; snapshot: unknown }): Promise<{ success: boolean; error?: string; data?: { cut: string[] } }> =>
      ipcRenderer.invoke('myDay:writeDay', req),
    readDay: (day: string): Promise<{ success: boolean; error?: string; data?: FrozenDay | null }> => ipcRenderer.invoke('myDay:readDay', day),
    listDays: (): Promise<{ success: boolean; error?: string; data?: string[] }> => ipcRenderer.invoke('myDay:listDays'),
    feeds: (): Promise<{ success: boolean; error?: string; data?: Pick<FeedState, 'sources' | 'items' | 'status' | 'intervalMin'> }> =>
      ipcRenderer.invoke('myDay:feeds'),
    feedAdd: (req: { url?: string; format?: FeedFormat; label?: string; hfAuthor?: string }): Promise<{ success: boolean; error?: string; data?: FeedSource }> =>
      ipcRenderer.invoke('myDay:feedAdd', req),
    feedRemove: (id: string): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('myDay:feedRemove', id),
    feedImportOpml: (text: string): Promise<{ success: boolean; error?: string; data?: { added: number; refused: Array<{ url: string; error: string }> } }> =>
      ipcRenderer.invoke('myDay:feedImportOpml', text),
    feedRefresh: (ids?: string[]): Promise<{ success: boolean; error?: string; data?: Pick<FeedState, 'sources' | 'items' | 'status' | 'intervalMin'> }> =>
      ipcRenderer.invoke('myDay:feedRefresh', ids),
    feedInterval: (min: number): Promise<{ success: boolean; error?: string; data?: number }> => ipcRenderer.invoke('myDay:feedInterval', min),
    feedPreview: (url: string): Promise<{ success: boolean; error?: string; data?: { items: FeedPreviewItem[]; stored: boolean } }> =>
      ipcRenderer.invoke('myDay:feedPreview', url),
    feedImages: (urls: string[]): Promise<{ success: boolean; error?: string; data?: { images: Record<string, string>; failed: number } }> =>
      ipcRenderer.invoke('myDay:feedImages', urls),
    onFeedsChanged: (cb: () => void) => {
      const handler = () => cb();
      ipcRenderer.on('myDay:feedsChanged', handler);
      return () => { ipcRenderer.off('myDay:feedsChanged', handler); };
    },
  },

  /** The Films window (doc 200): the registered film folders, and where each piece stands. */
  filmProject: {
    list: (): Promise<{ success: boolean; error?: string; data?: FilmProjectListRow[] }> =>
      ipcRenderer.invoke('filmProject:list'),
    get: (req: { id: string }): Promise<{ success: boolean; error?: string; data?: { project: FilmProjectRecord; status: FilmStatusView; unlinked: UnlinkedFilmReview[] } }> =>
      ipcRenderer.invoke('filmProject:get', req),
    /** Attaches a review (and its version chain) opened before it named its film. */
    linkReview: (req: { id: string; reviewId: string }): Promise<{ success: boolean; error?: string; data?: string[] }> =>
      ipcRenderer.invoke('filmProject:linkReview', req),
    /** The folder picker opens in main: the path never comes from here. */
    add: (): Promise<{ success: boolean; error?: string; data?: { project: FilmProjectRecord; added: boolean } }> =>
      ipcRenderer.invoke('filmProject:add'),
    /** Where a picture comes from, as the person says it; `source: null` takes it back. */
    setSource: (req: { id: string; rel: string; source: 'own' | 'licensed' | null; note?: string }): Promise<{ success: boolean; error?: string; data?: FilmStatusView }> =>
      ipcRenderer.invoke('filmProject:setSource', req),
    /** The planned publication day of a film, `YYYY-MM-DD`, or null to clear it (doc 282 §12.2). */
    setPublishAt: (req: { id: string; day: string | null }): Promise<{ success: boolean; error?: string; data?: { id: string; publishAt?: string } }> =>
      ipcRenderer.invoke('filmProject:setPublishAt', req),
    /** Whisper on every take (GPU): only on the person's press. */
    checkVoice: (req: { id: string }): Promise<{ success: boolean; error?: string; data?: { status: FilmStatusView; failed: string[] } }> =>
      ipcRenderer.invoke('filmProject:checkVoice', req),
  },

  /** Slide series (doc 211): visuals an agent pushed, each slide with its versions. */
  series: {
    list: (): Promise<{ success: boolean; error?: string; data?: SeriesSummaryRecord[] }> =>
      ipcRenderer.invoke('series:list'),
    get: (req: { id: string }): Promise<{ success: boolean; error?: string; data?: SeriesRecord }> =>
      ipcRenderer.invoke('series:get', req),
    /** Keeps one version of a slide; `version: null` follows the latest again. */
    setCurrent: (req: { id: string; slideId: string; version: number | null }): Promise<{ success: boolean; error?: string; data?: SeriesRecord }> =>
      ipcRenderer.invoke('series:setCurrent', req),
    /** The save dialog opens in main; one page per slide with its kept version. */
    exportPdf: (req: { id: string }): Promise<{ success: boolean; error?: string; data?: { canceled: true } | { canceled: false; path: string; pages: number; bytes: number } }> =>
      ipcRenderer.invoke('series:exportPdf', req),
    /** Fires after an agent push or a kept version. */
    onChanged: (cb: (e: { id: string }) => void): (() => void) => {
      const listener = (_e: unknown, payload: { id: string }) => cb(payload);
      ipcRenderer.on('series:changed', listener);
      return () => ipcRenderer.removeListener('series:changed', listener);
    },
  },

  /** Annotated screen captures for coding agents (doc 220). */
  captures: {
    begin: () => ipcRenderer.invoke('captures:begin'),
    snapshot: (req: { token: string }) => ipcRenderer.invoke('captures:snapshot', req),
    finish: (req: unknown) => ipcRenderer.invoke('captures:finish', req),
    cancel: (req: { token: string }) => ipcRenderer.invoke('captures:cancel', req),
    newFolder: (req: { label: string }) => ipcRenderer.invoke('captures:newFolder', req),
    folders: () => ipcRenderer.invoke('captures:folders'),
    list: (req?: { folder?: string }) => ipcRenderer.invoke('captures:list', req ?? {}),
    agents: () => ipcRenderer.invoke('captures:agents'),
    update: (req: { id: string; patch: unknown }) => ipcRenderer.invoke('captures:update', req),
    move: (req: { id: string; folder: string }) => ipcRenderer.invoke('captures:move', req),
    trash: (req: { id: string }) => ipcRenderer.invoke('captures:trash', req),
    shortcut: () => ipcRenderer.invoke('captures:shortcut'),
    /** The marked picture to the clipboard: a saved capture by id, or the veil's bytes. */
    copy: (req: { id: string } | { png: Uint8Array }) => ipcRenderer.invoke('captures:copy', req),
    /** The veil asks one frame of the rewind (JPEG bytes). */
    frame: (req: { token: string; index: number }) => ipcRenderer.invoke('captures:frame', req),
    /** The rewind switch (doc 220 §9): on keeps the last seconds of the screen under the cursor, in RAM. */
    rewind: (req: { on: boolean }) => ipcRenderer.invoke('captures:rewind', req),
    rewindState: () => ipcRenderer.invoke('captures:rewindState'),
    onRewindChanged: (cb: (state: unknown) => void): (() => void) => {
      const listener = (_e: unknown, payload: unknown) => cb(payload);
      ipcRenderer.on('captures:rewindChanged', listener);
      return () => ipcRenderer.removeListener('captures:rewindChanged', listener);
    },
    /** The recorder page's wire (main only listens to its own hidden window). */
    rewindRecorder: {
      onAsk: (cb: (msg: unknown) => void): (() => void) => {
        const listener = (_e: unknown, payload: unknown) => cb(payload);
        ipcRenderer.on('captures:rewindAsk', listener);
        return () => ipcRenderer.removeListener('captures:rewindAsk', listener);
      },
      reply: (id: number, data: unknown) => ipcRenderer.send('captures:rewindReply', id, data),
      stats: (s: unknown) => ipcRenderer.send('captures:rewindStats', s),
    },
    /** Fires after a save, an edit, or an agent reading / closing a capture. */
    onChanged: (cb: (e: { id: string | null }) => void): (() => void) => {
      const listener = (_e: unknown, payload: { id: string | null }) => cb(payload);
      ipcRenderer.on('captures:changed', listener);
      return () => ipcRenderer.removeListener('captures:changed', listener);
    },
  },

  /** Video dubbing (doc 215): one video, its lines, their voice, the final file. */
  dub: {
    status: (): Promise<{ success: boolean; error?: string; data?: DubStatusRecord }> => ipcRenderer.invoke('dub:status'),
    /** The open dialog runs in main; the path it returns is the only one `start` accepts. */
    pickVideo: (): Promise<{ success: boolean; error?: string; data?: string | null }> => ipcRenderer.invoke('dub:pickVideo'),
    list: (): Promise<{ success: boolean; error?: string; data?: DubSummaryRecord[] }> => ipcRenderer.invoke('dub:list'),
    get: (req: { id: string }): Promise<{ success: boolean; error?: string; data?: DubJobRecord }> => ipcRenderer.invoke('dub:get', req),
    start: (req: { request: DubRequestRecord }): Promise<{ success: boolean; error?: string; data?: DubJobRecord }> => ipcRenderer.invoke('dub:start', req),
    render: (req: { id: string; allowOverflow?: boolean }): Promise<{ success: boolean; error?: string; data?: DubJobRecord }> => ipcRenderer.invoke('dub:render', req),
    editLine: (req: { id: string; index: number; text: string }): Promise<{ success: boolean; error?: string; data?: DubJobRecord }> => ipcRenderer.invoke('dub:editLine', req),
    respeak: (req: { id: string; index: number }): Promise<{ success: boolean; error?: string; data?: DubJobRecord }> => ipcRenderer.invoke('dub:respeak', req),
    cancel: (req: { id: string }): Promise<{ success: boolean; error?: string; data?: boolean }> => ipcRenderer.invoke('dub:cancel', req),
    reveal: (req: { id: string }): Promise<{ success: boolean; error?: string; data?: boolean }> => ipcRenderer.invoke('dub:reveal', req),
    /** Every change of a dub, as a full copy. Returns the unsubscribe. */
    onJob: (cb: (s: DubJobRecord) => void): (() => void) => {
      const listener = (_e: unknown, s: DubJobRecord) => cb(s);
      ipcRenderer.on('dub:job', listener);
      return () => ipcRenderer.removeListener('dub:job', listener);
    },
  },

  /**
   * The review door (doc 196): videos an agent asked about, and the answers.
   * `onChanged` fires on every opened / answered review.
   */
  review: {
    list: (): Promise<{ success: boolean; error?: string; data?: ReviewRecord[] }> =>
      ipcRenderer.invoke('review:list'),
    get: (req: { id: string }): Promise<{ success: boolean; error?: string; data?: ReviewRecord }> =>
      ipcRenderer.invoke('review:get', req),
    answer: (req: { id: string; verdict: 'approve' | 'changes' | 'reject' | null; text?: string; atSecond?: number; notes?: { atSecond: number; atFrame: number; text: string }[]; fps?: number }): Promise<{ success: boolean; error?: string; data?: ReviewRecord }> =>
      ipcRenderer.invoke('review:answer', req),
    /** The packet of frame notes: hold it to keep pinning, or wake the agent now. */
    wake: (req: { id: string; action: 'hold' | 'now' }): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('review:wake', req),
    /** The person's marks on a video (or several, `ids`): favourite, pin, category, language, film key, platforms, aside, kept by main on each first version (doc 196 §18, doc 244 §11). */
    flags: (req: ({ id: string } | { ids: string[] }) & { favourite?: boolean; pinned?: boolean; category?: string | null; lang?: string | null; film?: string | null; platforms?: string[]; aside?: boolean; caption?: string | null; postTitle?: string | null }): Promise<{ success: boolean; error?: string; data?: ReviewRecord }> =>
      ipcRenderer.invoke('review:flags', req),
    /** Opens the folder of a review's file (or of one of its copies), the file selected. */
    showFile: (req: { id: string; copy?: string; thumb?: boolean }): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('review:showFile', req),
    /** The category list (doc 196 §19): list, add, rename, move, remove. Answers the list. */
    categories: (req: { action: 'list' } | { action: 'add'; name: string } | { action: 'rename'; id: string; name: string } | { action: 'move'; id: string; to: number } | { action: 'remove'; id: string }): Promise<{ success: boolean; error?: string; data?: { id: string; name: string }[] }> =>
      ipcRenderer.invoke('review:categories', req),
    /** The file (or a copy) on the system clipboard; `data` says if the file went or only its path. */
    copyFile: (req: { id: string; copy?: string; thumb?: boolean }): Promise<{ success: boolean; error?: string; data?: 'file' | 'path' }> =>
      ipcRenderer.invoke('review:copyFile', req),
    /** Starts the system drag of the file (or a copy) out of the window; call it on dragstart. */
    dragOut: (req: { id: string; copy?: string; thumb?: boolean }): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('review:dragOut', req),
    /** A video's thumbnail (doc 244 §9): a PNG composed here, a generated picture (staging only), an agent's proposal, or clear. */
    thumb: (req: { id: string } & ({ bytes: Uint8Array; template?: true; over?: string } | { generated: string; model?: string; prompt?: string; kit?: string; png?: Uint8Array } | { fromReview: string } | { fromVersion: string } | { clear: true })): Promise<{ success: boolean; error?: string; data?: ReviewRecord }> =>
      ipcRenderer.invoke('review:thumb', req),
    /** One earlier thumbnail of a video to the system trash (doc 244 §9). */
    thumbForget: (req: { id: string; file: string }): Promise<{ success: boolean; error?: string; data?: ReviewRecord }> =>
      ipcRenderer.invoke('review:thumbForget', req),
    /** Per model: the thumbnails kept, set aside and deleted (doc 244 §9). */
    thumbStats: (): Promise<{ success: boolean; error?: string; data?: Array<{ model: string; kept: number; setAside: number; deleted: number }> }> =>
      ipcRenderer.invoke('review:thumbStats'),
    /** A version's transcript and the title, description and thumbnail proposals made from it (doc 244 §16). */
    transcript: (req: { id: string; action: 'get' | 'run' | 'cancel' | 'assist'; lang?: string | null; assist?: { titles: string[]; description: string; thumbs?: string[]; ideas?: { picture: string; words: string; template: string; accent: string }[]; model: string } }): Promise<{ success: boolean; error?: string; data?: ReviewTranscriptAnswer }> =>
      ipcRenderer.invoke('review:transcript', req),
    /** The person's writing rules for the proposals: a .md or .txt they import, kept as a copy (doc 244 §16.8). */
    writingRules: (req: { kind?: 'thumb'; action: 'get' | 'import' | 'clear' | 'edit'; path?: string; seed?: string }): Promise<{ success: boolean; error?: string; data?: { rules: { name: string; from: string; text: string; at: number } | null; cut?: boolean; tooBig?: boolean } }> =>
      ipcRenderer.invoke('review:writingRules', req),
    /** Records the draft as a comment and leaves it as cockpit mail for the session that opened the review (doc 196 §15.5). */
    wakeAgent: (req: { id: string; text?: string; atSecond?: number; notes?: { atSecond: number; atFrame: number; text: string }[]; fps?: number }): Promise<{ success: boolean; error?: string; data?: { review: ReviewRecord; mail: string } }> =>
      ipcRenderer.invoke('review:wakeAgent', req),
    /** A voice note recorded in the panel; main keeps it and writes it out locally. */
    answerVoice: (req: { id: string; bytes: Uint8Array; mime: string; verdict?: 'approve' | 'changes' | 'reject' | null; atSecond?: number }): Promise<{ success: boolean; error?: string; data?: ReviewRecord }> =>
      ipcRenderer.invoke('review:answerVoice', req),
    /** The review bot: whether one is saved, its pairing code, the paired chat. Never the token. */
    botState: (): Promise<{ success: boolean; error?: string; data?: ReviewBotView }> => ipcRenderer.invoke('review:botState'),
    botSave: (req: { token: string }): Promise<{ success: boolean; error?: string; data?: ReviewBotView }> => ipcRenderer.invoke('review:botSave', req),
    botForget: (): Promise<{ success: boolean; error?: string; data?: ReviewBotView }> => ipcRenderer.invoke('review:botForget'),
    /** Publishing (doc 196 §7): the person's gestures. Host first, then queue. */
    host: (req: { id: string }): Promise<{ success: boolean; error?: string; detail?: string; data?: ReviewRecord }> => ipcRenderer.invoke('review:host', req),
    queue: (req: { id: string; channels: { id: string; service: string }[]; text?: string; draft?: boolean; again?: string[]; youtubePrivacy?: 'private' | 'unlisted' | 'public' }): Promise<{ success: boolean; error?: string; detail?: string; data?: ReviewRecord }> =>
      ipcRenderer.invoke('review:queue', req),
    bufferChannels: (): Promise<{ success: boolean; error?: string; data?: { id: string; name: string; service: string; organization: string }[] }> => ipcRenderer.invoke('review:bufferChannels'),
    publishKeys: (): Promise<{ success: boolean; error?: string; data?: PublishKeysView }> => ipcRenderer.invoke('review:publishKeys'),
    cloudinarySave: (req: { cloudName: string; apiKey: string; apiSecret: string }): Promise<{ success: boolean; error?: string; detail?: string; data?: PublishKeysView }> => ipcRenderer.invoke('review:cloudinarySave', req),
    cloudinaryForget: (): Promise<{ success: boolean; error?: string; data?: PublishKeysView }> => ipcRenderer.invoke('review:cloudinaryForget'),
    bufferSave: (req: { apiKey: string }): Promise<{ success: boolean; error?: string; data?: PublishKeysView }> => ipcRenderer.invoke('review:bufferSave', req),
    bufferForget: (): Promise<{ success: boolean; error?: string; data?: PublishKeysView }> => ipcRenderer.invoke('review:bufferForget'),
    /** Moves the picked reviews to the system trash; their videos too when asked. */
    delete: (req: { ids: string[]; withVideos: boolean }): Promise<{ success: boolean; error?: string; data?: { removed: string[]; failed: string[]; trashedVideos: string[]; keptVideos: { file: string; reason: 'IN_USE' | 'OUTSIDE_SEND_FOLDERS' | 'MISSING' | 'FAILED' }[] } }> =>
      ipcRenderer.invoke('review:delete', req),
    onChanged: (cb: (e: { kind: 'opened' | 'answered' | 'updated'; review: ReviewRecord } | { kind: 'deleted'; ids: string[] }) => void): (() => void) => {
      const listener = (_e: unknown, payload: { kind: 'opened' | 'answered' | 'updated'; review: ReviewRecord } | { kind: 'deleted'; ids: string[] }) => cb(payload);
      ipcRenderer.on('review:changed', listener);
      return () => ipcRenderer.removeListener('review:changed', listener);
    },
  },

  /**
   * The encoding queue (doc 196 §20): "make this film smaller than N MB", one
   * job after another, followed across restarts of the app.
   */
  encodeQueue: {
    list: (): Promise<{ success: boolean; error?: string; data?: { jobs: EncodeJobRecord[]; ffmpeg: 'ready' | 'missing' | 'unsupported' } }> =>
      ipcRenderer.invoke('encodeQueue:list'),
    /** What a size gives for a review's film, before it is queued. */
    plan: (req: { reviewId: string; targetMB: number; maxHeight?: number | null }): Promise<{ success: boolean; error?: string; minMB?: number; data?: { seconds: number; width: number; height: number; sourceBytes: number | null; plan: { videoKbps: number; audioKbps: number; height: number | null } } }> =>
      ipcRenderer.invoke('encodeQueue:plan', req),
    add: (req: { reviewId: string; targetMB: number; maxHeight?: number | null }): Promise<{ success: boolean; error?: string; data?: { job: EncodeJobRecord; reused: boolean } }> =>
      ipcRenderer.invoke('encodeQueue:add', req),
    cancel: (req: { id: string }): Promise<{ success: boolean; error?: string; data?: EncodeJobRecord }> =>
      ipcRenderer.invoke('encodeQueue:cancel', req),
    /** Removes the finished jobs from the list; their copies stay. */
    clear: (): Promise<{ success: boolean; error?: string; data?: { removed: number } }> =>
      ipcRenderer.invoke('encodeQueue:clear'),
    onChanged: (cb: (e: { jobs: EncodeJobRecord[]; ffmpeg: 'ready' | 'missing' | 'unsupported' }) => void): (() => void) => {
      const listener = (_e: unknown, payload: { jobs: EncodeJobRecord[]; ffmpeg: 'ready' | 'missing' | 'unsupported' }) => cb(payload);
      ipcRenderer.on('encodeQueue:changed', listener);
      return () => ipcRenderer.removeListener('encodeQueue:changed', listener);
    },
  },

  /**
   * VideoNote (doc 245): a note, a folder or a tag becomes a video. A model
   * writes the script, the person reads it, the app renders the film.
   */
  videoNote: {
    env: (): Promise<{ success: boolean; error?: string; data?: NoteFilmEnv }> =>
      ipcRenderer.invoke('videonote:env'),
    read: (req: { source: VideoNoteSource }): Promise<{ success: boolean; error?: string; data?: NoteFilmSourceView }> =>
      ipcRenderer.invoke('videonote:read', req),
    write: (req: { source: VideoNoteSource; route: 'local' | 'cloud' }): Promise<{ success: boolean; error?: string; data?: { script: NoteFilmScript; linksDropped: string[]; attempts: number; route: 'local' | 'cloud' } }> =>
      ipcRenderer.invoke('videonote:write', req),
    render: (req: VideoNoteRenderRequest): Promise<{ success: boolean; error?: string; data?: { job: NoteFilmJob } }> =>
      ipcRenderer.invoke('videonote:render', req),
    status: (req: { jobId: string }): Promise<{ success: boolean; error?: string; data?: { job: NoteFilmJob } }> =>
      ipcRenderer.invoke('videonote:status', req),
  },

  /**
   * Hermes Telegram home channel (Bot API). No recipient argument — only the
   * chat the person configured in the assistant `.env`.
   */
  telegram: {
    /**
     * Push one absolute local file (video, photo, audio, pdf) to the home chat.
     * No gateway, no model, no approval card. Caps: 48 MB, allow-listed types.
     */
    sendHomeFile: (req: { path: string; caption?: string }): Promise<{
      success: boolean;
      error?: string;
      data?: { method: string; bytes: number; filename: string };
    }> => ipcRenderer.invoke('telegram:sendHomeFile', req),
  },

  /** Guided paths written beside the manual (doc 182). */
  doors: {
    /**
     * Runs the app action a SHIPPED path holds at this place (an app opened on
     * one of its screens). The window names the place, never the action: main
     * reads the gesture from the compiled tree.
     */
    run: (req: { locale: string; page: string; node: string; branch: string }): Promise<{ success: boolean; error?: string; detail?: string }> =>
      ipcRenderer.invoke('doors:run', req),
  },

  /** What surrounds the model, seen and set by the person (doc 207). */
  harness: {
    /** The last turn of each surface, block by block: labels and sizes, never the text. */
    lastTurn: (): Promise<{ success: boolean; error?: string; data?: Record<string, HarnessTurnReceipt> }> =>
      ipcRenderer.invoke('harness:lastTurn'),
    /** The person's own guided paths in ~/.mnemosyne/harness, checked like the shipped ones, and the files refused with why. */
    userPaths: (): Promise<{ success: boolean; error?: string; data?: HarnessUserPaths }> =>
      ipcRenderer.invoke('harness:userPaths'),
    /** Asks the person, in main's own box, to let one of their paths run app actions (doc 207 §11.3). */
    approvePath: (req: { locale: string; guide: string }): Promise<{ success: boolean; error?: string; data?: { approved: boolean } }> =>
      ipcRenderer.invoke('harness:approvePath', req),
    /** Withdraws that approval. */
    /** Mirrors the resolved Harness settings to main, so an agent can read them (doc 207 §12.2). */
    mirrorPrefs: (prefs: { chatManual: string; orbManual: string; chatCommands: string; orbCommands: string; pathsOff: string[] }): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('harness:mirrorPrefs', prefs),
    /** An agent's Harness change (`harness.set`): apply it, then the mirror tells main (doc 207 §12.2). */
    onApplyPrefs: (cb: (change: { chatManual?: string; orbManual?: string; chatCommands?: string; orbCommands?: string; paths?: Record<string, boolean> }) => void): (() => void) => {
      const listener = (_e: unknown, change: { chatManual?: string; orbManual?: string; chatCommands?: string; orbCommands?: string; paths?: Record<string, boolean> }) => cb(change);
      ipcRenderer.on('harness:applyPrefs', listener);
      return () => ipcRenderer.removeListener('harness:applyPrefs', listener);
    },
    /** Writes the harness report's HTML page, opens it, answers its path (doc 207 §12.3). */
    report: (): Promise<{ success: boolean; error?: string; data?: { file: string; opened: boolean } }> =>
      ipcRenderer.invoke('harness:report'),
    revokePath: (req: { locale: string; guide: string }): Promise<{ success: boolean; error?: string; data?: { revoked: boolean } }> =>
      ipcRenderer.invoke('harness:revokePath', req),
  },

  /**
   * « Qu'est-ce que je regarde ? » (doc 154 lot 7): ONE still picture of a
   * screen, taken on the person's gesture, refused to anything but a shell
   * window's own top document. Nothing is written to disk.
   */
  screenLook: {
    /** The screens there are (no pixels), to choose one when there are several. */
    sources: (): Promise<{ success: boolean; error?: string; data?: { sources: Array<{ id: string; name: string; width?: number; height?: number; primary?: boolean }> } }> =>
      ipcRenderer.invoke('screen:lookSources'),
    /** One JPEG of the chosen screen (or of the only one), the app's own windows excluded where the OS allows. */
    capture: (req: { sourceId?: string }): Promise<{ success: boolean; error?: string; detail?: string; data?: { jpegBase64: string; width: number; height: number; sourceName: string; selfExcluded: boolean } }> =>
      ipcRenderer.invoke('screen:lookCapture', req),
  },

  /**
   * The mail door (doc 154 lot 8): IMAP + SMTP with an app password typed in
   * Settings › Mail, sealed in main. 🚨 The password is never returned.
   */
  mail: {
    /** The account (no password), and whether a password is stored. */
    status: (): Promise<{ success: boolean; error?: string; data?: { state: 'none' | 'unreadable' | 'ok'; account?: { preset: 'gmail' | 'outlook' | 'icloud' | 'proton' | 'custom'; imap: { host: string; port: number; security: 'tls' | 'starttls' }; smtp: { host: string; port: number; security: 'tls' | 'starttls' }; user: string; fromName?: string; inBriefing: boolean }; hasPassword: boolean } }> =>
      ipcRenderer.invoke('mail:status'),
    /** Store the account (a password only when one is typed); `forget` removes it. */
    save: (req: { account?: { preset: 'gmail' | 'outlook' | 'icloud' | 'proton' | 'custom'; imap: { host: string; port: number; security: 'tls' | 'starttls' }; smtp: { host: string; port: number; security: 'tls' | 'starttls' }; user: string; fromName?: string; inBriefing: boolean }; password?: string; forget?: true }): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('mail:save', req),
    /** Connect to IMAP and SMTP and leave, sending nothing. */
    verify: (req?: { account?: { preset: 'gmail' | 'outlook' | 'icloud' | 'proton' | 'custom'; imap: { host: string; port: number; security: 'tls' | 'starttls' }; smtp: { host: string; port: number; security: 'tls' | 'starttls' }; user: string; fromName?: string; inBriefing: boolean }; password?: string }): Promise<{ success: boolean; error?: string; data?: { imap: string; smtp: string } }> =>
      ipcRenderer.invoke('mail:verify', req ?? {}),
    /** Send ONE message (the recap dialog, after the person's confirmation). */
    send: (req: { to: string[]; cc?: string[]; bcc?: string[]; subject: string; text: string; inReplyTo?: string; references?: string[] }): Promise<{ success: boolean; error?: string; data?: { sent: number; refused: number; copy?: 'server' | 'appended' | 'no-folder' | 'failed'; messageId?: string } }> =>
      ipcRenderer.invoke('mail:send', req),
    /** Put the message in the account's drafts; nothing is sent. */
    saveDraft: (req: { to: string[]; cc?: string[]; bcc?: string[]; subject: string; text: string; inReplyTo?: string; references?: string[] }): Promise<{ success: boolean; error?: string; data?: { mailbox: string; draft?: { uidValidity: string; uid: number } } }> =>
      ipcRenderer.invoke('mail:saveDraft', req),
    /** Unread count and the last five envelopes, for the briefing (only when ticked). */
    inboxPeek: (): Promise<{ success: boolean; error?: string; data?: { unread: number | null; recent: Array<{ fromName: string | null; subject: string; date: string | null }>; readAt?: string } }> =>
      ipcRenderer.invoke('mail:inboxPeek'),
    /** The newest letters of one sender, envelopes only (doc 282 §5.4, the newsletter module). */
    newsletterPeek: (req: { from: string }): Promise<{ success: boolean; error?: string; data?: Array<{ uid: number; subject: string; date: string | null }> }> =>
      ipcRenderer.invoke('mail:newsletterPeek', req),
    // ── The Mail window (doc 157): reading the mailbox, shell windows only ──
    /** Which folders the server has, by role. */
    folders: (): Promise<{ success: boolean; error?: string; data?: { roles: Array<'inbox' | 'sent' | 'drafts' | 'archive' | 'trash'> } }> =>
      ipcRenderer.invoke('mail:folders'),
    /** A page of 50 envelopes, newest first, or older than `beforeUid`. No body. */
    list: (req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; beforeUid?: number }): Promise<{ success: boolean; error?: string; data?: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; items: Array<{ uid: number; from: { name?: string; address?: string } | null; to: { name?: string; address?: string } | null; subject: string; date: string | null; unread: boolean | null; hasAttachment: boolean | null }>; hasMore: boolean; unread: number | null } }> =>
      ipcRenderer.invoke('mail:list', req),
    /** The messages whose sender or subject match, searched on the server. */
    search: (req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; query: string; beforeUid?: number }): Promise<{ success: boolean; error?: string; data?: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; items: Array<{ uid: number; from: { name?: string; address?: string } | null; to: { name?: string; address?: string } | null; subject: string; date: string | null; unread: boolean | null; hasAttachment: boolean | null }>; hasMore: boolean; unread: number | null } }> =>
      ipcRenderer.invoke('mail:search', req),
    /** One message; marks it read unless `markSeen: false`, and says what it did. */
    get: (req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; uid: number; markSeen?: boolean }): Promise<{ success: boolean; error?: string; data?: { uid: number; from: { name?: string; address?: string } | null; to: Array<{ name?: string; address?: string }>; cc: Array<{ name?: string; address?: string }>; bcc: Array<{ name?: string; address?: string }>; replyTo: { name?: string; address?: string } | null; subject: string; date: string | null; messageId?: string; inReplyTo?: string; bodyKind: 'text' | 'html' | 'none'; body: string; truncated: boolean; html: string | null; htmlTruncated: boolean; inline: Array<{ cid: string; part: string; type: string }>; attachments: Array<{ part: string; filename: string | null; type: string; size: number | null; approx: boolean }>; seen: 'marked' | 'already' | 'failed' | 'not-asked' } }> =>
      ipcRenderer.invoke('mail:get', req),
    /** Mark read / unread. */
    setSeen: (req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; uid: number; seen: boolean }): Promise<{ success: boolean; error?: string; data?: { seen: boolean } }> =>
      ipcRenderer.invoke('mail:setSeen', req),
    /** Move to the archive or to the trash. Never a deletion. */
    move: (req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; uid: number; to: 'archive' | 'trash' }): Promise<{ success: boolean; error?: string; data?: { folder: string } }> =>
      ipcRenderer.invoke('mail:move', req),
    /** The OS save dialog, then the attachment streamed to the chosen file. Never opened. */
    saveAttachment: (req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; uid: number; part: string; suggestedName?: string }): Promise<{ success: boolean; error?: string; data?: { canceled: true } | { canceled: false; path: string; bytes: number } }> =>
      ipcRenderer.invoke('mail:saveAttachment', req),
    /**
     * The images of an HTML mail as data URLs (doc 157): `inline` = its cid:
     * parts (the person's IMAP server); `remote` = up to 8 https images, only
     * after the person's « Afficher les images ».
     */
    images: (req: { kind: 'inline'; role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; uid: number; cids: string[] } | { kind: 'remote'; urls: string[] }): Promise<{ success: boolean; error?: string; data?: { images: Record<string, string>; failed: number } }> =>
      ipcRenderer.invoke('mail:images', req),
  },

  // ── Retrieval journal (RAG observability) ──────────────────────────────────
  /** The voice chosen in Settings › Voice, mirrored so the assistant behind
   *  Hermes speaks in it (doc 123, 2026-09-23). Write-only: localStorage
   *  stays the source; `data` is what main kept after its guard. */
  voicePrefs: {
    set: (prefs: unknown): Promise<{ success: boolean; error?: string; data?: unknown }> =>
      ipcRenderer.invoke('voice:setPrefs', prefs),
  },
  /** The consent journal (doc 184 §8): the dated proof of each « I accept », kept in ~/.mnemosyne. */
  consent: {
    record: (entry: unknown): Promise<{ success: boolean; error?: string; data?: { count: number } }> =>
      ipcRenderer.invoke('consent:record', entry),
    list: (): Promise<{ success: boolean; error?: string; data?: { entries: unknown[] } }> =>
      ipcRenderer.invoke('consent:list'),
  },
  retrieval: {
    /** Recent retrieval entries (newest first; optional limit). */
    getLog: (limit?: number): Promise<{ success: boolean; error?: string; data?: { entries: unknown[] } }> =>
      ipcRenderer.invoke('retrieval:getLog', limit),
    /** Clear the journal (explicit, user-initiated). Returns how many were removed. */
    clearLog: (): Promise<{ success: boolean; error?: string; data?: { removed: number } }> =>
      ipcRenderer.invoke('retrieval:clearLog'),
    /** Retrieval-only probe with full sources (no generation) — powers the tuning comparator. */
    query: (req: { query: string; vaultId?: string; topK?: number; queryMode?: 'HYBRID' | 'UNIFIED'; rerank?: { lambda?: number }; recencyBias?: boolean }): Promise<{
      success: boolean; error?: string; data?: { sources: unknown[]; count: number; topScore?: number; embedMs: number; queryMs: number };
    }> => ipcRenderer.invoke('retrieval:query', req),
    /**
     * Mirror the human's retrieval settings where MAIN can read them.
     *
     * They live in this window's localStorage, which main cannot open — so the
     * surfaces main drives (the capture browser's Ask panel) answered on the
     * built-in defaults while the chat used whatever was tuned. One direction:
     * this window tells main, never the other way round, so localStorage stays
     * the single source. `data` is what was WRITTEN after main's guard, which
     * may be less than what was sent.
     */
    setPrefs: (prefs: RetrievalPrefs): Promise<{ success: boolean; error?: string; data?: RetrievalPrefs }> =>
      ipcRenderer.invoke('retrieval:setPrefs', prefs),
  },

  // ── Social Engine data plane (Layer 2 multi-network hub) ──────────────────
  social: {
    ingest: (req: { vault?: string; content: string; spineType?: string; checksum?: string; sourceRef?: string; appId?: string }): Promise<{
      success: boolean; error?: string; data?: { chronicleId?: string };
    }> => ipcRenderer.invoke('social:ingest', req),
    query: (req?: { vault?: string; limit?: number; appId?: string }): Promise<{
      success: boolean; error?: string; data?: { chronicles: unknown[] };
    }> => ipcRenderer.invoke('social:query', req ?? {}),
    /** `encoding` says how to read `body`: an image/audio/video body comes
     *  back base64, because decoding it as UTF-8 destroys it. */
    fetch: (req: { url: string; fresh?: boolean; appId?: string }): Promise<{
      success: boolean; error?: string;
      data?: {
        status: number; body: string; encoding?: 'utf8' | 'base64';
        truncated?: boolean; contentType?: string;
        readAt?: string; shared?: boolean; retryAt?: string;
      };
    }> => ipcRenderer.invoke('social:fetch', req),
  },

  // ── Neural Map ────────────────────────────────────────────────────────────
  neural: {
    /**
     * Returns the semantic graph across all active vaults.
     * `limit`: max nodes (default 600, max 1500).
     * `threshold`: cosine threshold for edges (default 0.65).
     * `vaultIds`: optional filter by workspaceId.
     */
    getTopologyMap: (opts?: {
      vaultIds?: string[];
      limit?: number;
      threshold?: number;
      /** Absolute folder roots: hold EVERY chronicle under them, nothing sampled. */
      pathRoots?: string[];
    }): Promise<{
      success: boolean;
      nodes?: Array<{
        /** Unique on the map; `chronicleId` is the chronicle's id in its vault. */
        id: number; chronicleId: number; label: string; spineType: string;
        vectorDim: 'local' | 'cloud' | 'dual' | 'none';
        vaultId: string; vaultName: string;
      }>;
      links?: Array<{
        source: number; target: number; weight: number; interVault: boolean;
      }>;
      meta?: { totalNodes: number; totalLinks: number; vaults: string[] };
      error?: string;
    }> => ipcRenderer.invoke('neural:getTopologyMap', opts ?? {}),

    /**
     * Detects cross-vault semantic epiphanies (similarity >= 0.78).
     * Returns { success, epiphanies }.
     */
    getEpiphanies: (): Promise<{
      success: boolean;
      epiphanies?: Array<{
        id: string;
        similarity: number;
        kind?: 'dream' | 'cosine';
        dbs?: number;
        offerable?: boolean;
        sourceVaultId?: string;
        targetVaultId?: string;
        sourceId: number;
        sourceLabel: string;
        sourceVault: string;
        sourceSpine: string;
        targetId: number;
        targetLabel: string;
        targetVault: string;
        targetSpine: string;
      }>;
      error?: string;
    }> => ipcRenderer.invoke('neural:getEpiphanies'),

    onLinksProgress: (cb: (data: { links: unknown[]; progress: number; isDone: boolean }) => void) => {
      const handler = (_: unknown, data: { links: unknown[]; progress: number; isDone: boolean }) => cb(data);
      ipcRenderer.on('neural:topology-links-chunk', handler);
      return () => ipcRenderer.off('neural:topology-links-chunk', handler);
    },

    getNodeContent: (req: { vaultId: string; id: number }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        id: number;
        spineType: string;
        vaultId: string;
        vaultName: string;
        content: string;
        filePath?: string;
      };
    }> => ipcRenderer.invoke('neural:getNodeContent', req),
  },

  // ── Plugins (Cartridges) ──────────────────────────────────────────────────
  catalog: {
    /** `fresh`: past the gate's 60 s CDN cache (right after a publish). */
    get: (opts?: { fresh?: boolean }): Promise<{ success: boolean; data?: unknown; error?: string }> =>
      ipcRenderer.invoke('catalog:get', opts),
    /** The website's app pages (prose + screenshot URLs) for the hub's detail view. */
    sitePages: () => ipcRenderer.invoke('catalog:sitePages'),
    /** One screenshot of the website, as a data: URI (the renderer loads no remote image). */
    siteShot: (url: string) => ipcRenderer.invoke('catalog:siteShot', { url }),
  },

  /** Cartridge lifecycle (doc 39): discovery, install/update/remove, dev
   *  servers, standalone windows, permissions. Licence gates live main-side. */
  plugins: {
    launchWindow: (pluginId: string, opts?: { instance?: string }): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:launchWindow', pluginId, opts),
    /** Cartridge ids currently open in their own window. */
    running: (): Promise<{ success: boolean; data?: { windows: string[] }; error?: string }> =>
      ipcRenderer.invoke('plugins:running'),
    discover: (): Promise<{ success: boolean; plugins?: unknown[]; error?: string }> =>
      ipcRenderer.invoke('plugins:discover'),
    getInstalled: (): Promise<{ success: boolean; plugins?: unknown[]; error?: string }> =>
      ipcRenderer.invoke('plugins:getInstalled'),
    grantAccess: (pluginId: string, vaultId: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:grantAccess', pluginId, vaultId),
    revokeAccess: (pluginId: string, vaultId: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:revokeAccess', pluginId, vaultId),
    serverGrant: (pluginId: string, op: 'get' | 'allow' | 'withdraw'): Promise<{ success: boolean; data?: { declared: boolean; granted: boolean }; error?: string }> =>
      ipcRenderer.invoke('plugins:serverGrant', pluginId, op),
    getAuthorizedVaults: (pluginId: string): Promise<{ success: boolean; vaults?: string[]; error?: string }> =>
      ipcRenderer.invoke('plugins:getAuthorizedVaults', pluginId),
    verifyAccess: (pluginId: string, vaultId: string, level: 'OPEN'|'NORMAL'|'MAXIMUM'): Promise<{ success: boolean; isAuthorized?: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:verifyAccess', pluginId, vaultId, level),
    verifyPermission: (pluginId: string, permission: string): Promise<{ success: boolean; isAuthorized?: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:verifyPermission', pluginId, permission),
    startDevServer: (pluginId: string): Promise<{ success: boolean; portReady: boolean; error?: string; url?: string }> =>
      ipcRenderer.invoke('plugins:startDevServer', pluginId),
    stopDevServer: (pluginId: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:stopDevServer', pluginId),
    install: (pluginId: string, gitUrl: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:install', pluginId, gitUrl),
    update: (pluginId: string, gitUrl: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:update', pluginId, gitUrl),
    uninstall: (pluginId: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:uninstall', pluginId),
    linkDev: (dirPath: string): Promise<{ success: boolean; id?: string; error?: string }> =>
      ipcRenderer.invoke('plugins:linkDev', dirPath),
    unlinkDev: (dirPath: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:unlinkDev', dirPath),
    getLinkedDev: (): Promise<{ success: boolean; data?: Array<{ path: string; id?: string; displayName?: string; version?: string; repository?: string; valid: boolean; error?: string }>; error?: string }> =>
      ipcRenderer.invoke('plugins:getLinkedDev'),
    /** Last commit of each linked dev cartridge, keyed by its path. */
    devGitActivity: (): Promise<{ success: boolean; data?: Record<string, { state: 'ok'; at: string; subject: string } | { state: 'none' } | { state: 'error'; error: string }>; error?: string }> =>
      ipcRenderer.invoke('plugins:devGitActivity'),
    listOrphans: (): Promise<{ success: boolean; data?: Array<{ name: string; absolutePath: string; sizeBytes: number }>; error?: string }> =>
      ipcRenderer.invoke('plugins:listOrphans'),
    purgeOrphans: (names?: string[]): Promise<{ success: boolean; data?: { success: boolean; purged: string[]; errors: Array<{ name: string; error: string }> }; error?: string }> =>
      ipcRenderer.invoke('plugins:purgeOrphans', names),
    externalStatus: (): Promise<{ success: boolean; data?: { count: number; allowed: boolean }; error?: string }> =>
      ipcRenderer.invoke('plugins:externalStatus'),
    checkRepo: (gitUrl: string): Promise<{ success: boolean; data?: { id: string; displayName?: string; version: string }; error?: string }> =>
      ipcRenderer.invoke('plugins:checkRepo', gitUrl),
    /** Cartridges installed from a repository: is a newer version published?
     *  Cached main-side (1 h; `force` = 1 min floor). Unknown is never "current". */
    checkUpdates: (opts?: { force?: boolean }): Promise<{
      success: boolean;
      data?: {
        checkedAt: string;
        results: Array<{
          id: string; installedVersion: string; gitUrl: string | null;
          status: 'update' | 'current' | 'unknown'; latestVersion?: string; ref?: string; reason?: string;
        }>;
      };
      error?: string;
    }> => ipcRenderer.invoke('plugins:checkUpdates', opts),
    /** Phase 1 of an update: download + check next to the installed copy. */
    stageUpdate: (pluginId: string): Promise<{
      success: boolean;
      data?: {
        token: string; pluginId: string; fromVersion: string; toVersion: string; newer: boolean;
        addedPermissions: string[]; removedPermissions: string[]; changelog: string | null;
        flags: string[]; gitUrl: string;
      };
      error?: string;
    }> => ipcRenderer.invoke('plugins:stageUpdate', pluginId),
    /** Phase 2: swap the staged copy in (the old one is removed only after). */
    commitUpdate: (token: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:commitUpdate', token),
    discardUpdate: (token: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('plugins:discardUpdate', token),
    /** A cartridge was updated or uninstalled: its canvas copies reload or close. */
    onChanged: (cb: (event: { pluginId: string; kind: 'updated' | 'uninstalled' }) => void): (() => void) => {
      const handler = (_e: unknown, event: { pluginId: string; kind: 'updated' | 'uninstalled' }): void => cb(event);
      ipcRenderer.on('plugins:changed', handler);
      return () => ipcRenderer.off('plugins:changed', handler);
    },
  },

  /** The sovereign wallet (the Engramm licence's identity): address and
   *  balances only — no key ever crosses this boundary. */
  wallet: {
    get: (): Promise<{ address: string | null }> => ipcRenderer.invoke('mnemosync:get-sovereign-wallet'),
    getBalance: (): Promise<{ ethBalance: string; usdcBalance: string; offline?: boolean; noWallet?: boolean }> => ipcRenderer.invoke('mnemosync:get-sovereign-wallet-balance'),
    verifyLicense: (contractAddress?: string): Promise<{ success: boolean; verified?: boolean; source?: string; expiresAt?: string | null }> =>
      ipcRenderer.invoke('mnemosync:verify-mnemoapp-nft', contractAddress),
    exportPrivateKey: (): Promise<{ privateKey: string }> => ipcRenderer.invoke('mnemosync:export-sovereign-wallet-private-key'),
    generate: (): Promise<{ address: string }> => ipcRenderer.invoke('mnemosync:generate-sovereign-wallet'),
    licenseSupply: (): Promise<{ success: boolean; data?: { total: number; maxSupply: number | null }; error?: string }> =>
      ipcRenderer.invoke('mnemosync:license-supply'),
    recoverWithHostname: (oldName: string): Promise<{ success: boolean; data?: { recovered: string[] }; error?: string }> =>
      ipcRenderer.invoke('mnemosync:recover-wallet-with-hostname', oldName),
    /** An app's document fingerprint signed over a text main writes (doc 177 §27.3); the key stays in main. */
    signAppDocument: (req: { pluginId: string; sha256: string }): Promise<{ success: boolean; error?: string; data?: { wallet: string; signature: string } }> =>
      ipcRenderer.invoke('wallet:signAppDocument', req),
    /** Whether that wallet signed that fingerprint for that app, and whether it is this install's. */
    verifyAppDocument: (req: { pluginId: string; sha256: string; wallet: string; signature: string }): Promise<{ success: boolean; error?: string; data?: { valid: boolean; mine: boolean } }> =>
      ipcRenderer.invoke('wallet:verifyAppDocument', req),
  },

  /** This install's licence verdict (doc 33), read-only: main caches the
   *  on-chain answer and says where it came from. */
  license: {
    getStatus: (force?: boolean): Promise<{ success: boolean; data?: { licensed: boolean; source: string; expiresAt?: string; isFounder?: boolean; unverified?: true }; error?: string }> =>
      ipcRenderer.invoke('license:status', force),
  },

  // User path: ask the founder for a gifted license (offline-durable queue).
  licenseRequest: {
    request: (input?: { note?: string }) => ipcRenderer.invoke('licenseReq:request', input),
    requestStatus: () => ipcRenderer.invoke('licenseReq:requestStatus'),
    /** "Not interested" on the early-tester offer: an empty ping to the gate's counter. */
    offerDeclined: () => ipcRenderer.invoke('licenseReq:offerDeclined'),
  },

  /** MnemoHub creator submissions (doc 39): a cartridge proposed to the catalogue,
   *  and the state of what this wallet already proposed. */
  submissions: {
    submit: (form: { appId: string; name: string; category: string; icon: string; description: string; repoUrl: string; tier: 'free' | 'premium' }) =>
      ipcRenderer.invoke('submissions:submit', form),
    myList: () => ipcRenderer.invoke('submissions:myList'),
    resubmit: (id: string) => ipcRenderer.invoke('submissions:resubmit', id),
    reviewList: (status?: string) => ipcRenderer.invoke('submissions:reviewList', status),
    /** Founder-only: publish an approved submission to the live signed catalog. */
    publish: (id: string) => ipcRenderer.invoke('catalog:publish', id),
    /** Founder-only: re-sign the catalog with the versions the repos serve at HEAD. */
    syncCatalogVersions: () => ipcRenderer.invoke('catalog:syncVersions'),
  },

  /** MnemoHub creator alias: is it free, and claim it for this wallet. */
  hubProfile: {
    check: (alias: string) => ipcRenderer.invoke('hubProfile:check', alias),
    claim: (alias: string) => ipcRenderer.invoke('hubProfile:claim', alias),
    me: () => ipcRenderer.invoke('hubProfile:me'),
  },

  // What people say about the app, and what breaks in it (doc 101).
  feedback: {
    /** Exactly what a bug report would carry about this machine, shown before sending. */
    diagnostics: (input?: { surface?: string; language?: string }) =>
      ipcRenderer.invoke('feedback:diagnostics', input),
    submit: (input: {
      kind: 'praise' | 'bug' | 'request' | 'message'; message: string; stars?: number;
      consentPublic?: boolean; replyOk?: boolean; surface?: string; language?: string; subject?: string;
    }) => ipcRenderer.invoke('feedback:submit', input),
    pending: () => ipcRenderer.invoke('feedback:pending'),
    // Store ratings (doc 70): averages, the reviews of one app, and a vote.
    appRatings: () => ipcRenderer.invoke('feedback:appRatings'),
    appReviews: (app: string) => ipcRenderer.invoke('feedback:appReviews', { app }),
    rateApp: (input: { app: string; stars: number; text?: string }) =>
      ipcRenderer.invoke('feedback:rateApp', input),
    // The person's switch: founder messages off / on (doc 101 §18).
    founderMute: (muted: boolean) => ipcRenderer.invoke('feedback:founderMute', { muted }),
    // A Messages window opened or closed: main looks once, and keeps a live conversation looked at.
    messagesOpen: (open: boolean) => ipcRenderer.invoke('feedback:messagesOpen', { open }),
    // The author's conversations with the founder (doc 101 §14).
    threads: () => ipcRenderer.invoke('feedback:threads'),
    threadsRefresh: () => ipcRenderer.invoke('feedback:threadsRefresh'),
    threadReply: (input: { id: string; text: string }) => ipcRenderer.invoke('feedback:threadReply', input),
    threadSeen: (id: string) => ipcRenderer.invoke('feedback:threadSeen', id),
    threadDelete: (id: string) => ipcRenderer.invoke('feedback:threadDelete', { id }),
    // The founder's announcements to every install (doc 101 §15).
    broadcasts: () => ipcRenderer.invoke('broadcasts:list'),
    broadcastsRefresh: (opts?: { fresh?: boolean }) => ipcRenderer.invoke('broadcasts:refresh', opts),
    broadcastsSeen: (ids: string[]) => ipcRenderer.invoke('broadcasts:seen', { ids }),
    broadcastsPrefs: (input: { hide?: string[]; muted?: boolean }) => ipcRenderer.invoke('broadcasts:prefs', input),
    onBroadcastsChanged: (cb: (view: unknown) => void): (() => void) => {
      const handler = (_e: unknown, view: unknown) => cb(view);
      ipcRenderer.on('broadcasts:changed', handler);
      return () => ipcRenderer.off('broadcasts:changed', handler);
    },
    onThreadsChanged: (cb: (view: unknown) => void): (() => void) => {
      const handler = (_e: unknown, view: unknown) => cb(view);
      ipcRenderer.on('feedback:threadsChanged', handler);
      return () => ipcRenderer.off('feedback:threadsChanged', handler);
    },
  },


  // One origin per cartridge (doc 287): the one-time copy of its old shared storage.
  cartridgeOrigin: {
    prepareCopy: (req: { pluginId: string }) => ipcRenderer.invoke('cartridgeOrigin:prepareCopy', req),
    finishCopy: (req: { pluginId: string; ok: boolean; report?: Record<string, unknown>; error?: string }) =>
      ipcRenderer.invoke('cartridgeOrigin:finishCopy', req),
  },
  // Durable, origin-independent settings for a cartridge (doc 73).
  cartridgeState: {
    get: (req: { cartridgeId: string }) => ipcRenderer.invoke('cartridgeState:get', req),
    set: (req: { cartridgeId: string; state: Record<string, unknown> }) =>
      ipcRenderer.invoke('cartridgeState:set', req),
    clear: (req: { cartridgeId: string }) => ipcRenderer.invoke('cartridgeState:clear', req),
    // Main changed a cartridge's mirror under it (an agent door, widgets/phemeDoor).
    // A nudge only: the cartridge re-reads the mirror itself.
    onChanged: (cb: (data: { cartridgeId: string }) => void) => {
      const handler = (_e: Electron.IpcRendererEvent, data: { cartridgeId: string }) => cb(data);
      ipcRenderer.on('cartridgeState:changed', handler);
      return () => ipcRenderer.removeListener('cartridgeState:changed', handler);
    },
  },

  // The organisation's headless server (doc 271). The address and the token are
  // set here only; the token never comes back to the renderer.
  orgServer: {
    status: (req?: { refresh?: boolean }) => ipcRenderer.invoke('orgServer:status', req),
    connect: (req: { url: string; token: string }) => ipcRenderer.invoke('orgServer:connect', req),
    disconnect: () => ipcRenderer.invoke('orgServer:disconnect'),
    query: (req: { space: string; text: string; limit?: number }) => ipcRenderer.invoke('orgServer:query', req),
    ask: (req: { space: string; question: string; topK?: number }) => ipcRenderer.invoke('orgServer:ask', req),
  },

  // Reading a device on the user's OWN network (doc 94). Consent is asked by
  // the main process, per cartridge and per host:port — revoke is not on the
  // cartridge bridge, so an app cannot tidy away what it was given.
  lan: {
    fetch: (req: { cartridgeId: string; cartridgeName?: string; url: string; authorization?: string; accept?: string }) =>
      ipcRenderer.invoke('lan:fetch', req),
    grants: () => ipcRenderer.invoke('lan:grants'),
    revoke: (req: { cartridgeId: string; hostKey: string }) => ipcRenderer.invoke('lan:revoke', req),
  },
  // The person's own interface (open interface prep, lot 6): Settings ›
  // Developer. Shell only: main refuses a cartridge frame on both channels.
  customInterface: {
    get: () => ipcRenderer.invoke('customInterface:get'),
    set: (req: { enabled: boolean; url?: string }) => ipcRenderer.invoke('customInterface:set', req),
  },
  // The diagnostic port (doc 284 lot 5): the person's switch that opens the
  // network journal to the agents of their IDE. Shell only: main refuses a
  // cartridge frame on `egress:portSet`.
  egress: {
    portStatus: () => ipcRenderer.invoke('egress:portStatus'),
    portSet: (req: { enabled: boolean }) => ipcRenderer.invoke('egress:portSet', req),
    onPortChanged: (cb: (state: { enabled: boolean; changedAt: string | null }) => void) => {
      const listener = (_e: unknown, state: { enabled: boolean; changedAt: string | null }) => cb(state);
      ipcRenderer.on('egress:portChanged', listener);
      return () => ipcRenderer.removeListener('egress:portChanged', listener);
    },
    // The journal on the person's own screen, the strict mode, the inspection
    // mode (doc 284 §12.4 to §12.7). Shell only: main refuses a cartridge frame on each.
    read: (req: { minutes?: number }) => ipcRenderer.invoke('egress:read', req),
    modes: () => ipcRenderer.invoke('egress:modes'),
    setModes: (req: { strict?: boolean; cut?: boolean; inspect?: { minutes: number; consent: true } | null }) => ipcRenderer.invoke('egress:setModes', req),
    body: (req: { sha256: string }) => ipcRenderer.invoke('egress:body', req),
    onModesChanged: (cb: (modes: unknown) => void) => {
      const listener = (_e: unknown, modes: unknown) => cb(modes);
      ipcRenderer.on('egress:modesChanged', listener);
      return () => ipcRenderer.removeListener('egress:modesChanged', listener);
    },
  },
  // A server on the internet the person named (doc 288 §9): the LAN door's twin, same grants.
  server: {
    fetch: (req: { cartridgeId: string; cartridgeName?: string; url: string; authorization?: string; accept?: string }) =>
      ipcRenderer.invoke('server:fetch', req),
  },

  // The person's EcoFlow batteries through the official cloud API (doc 219).
  // App window only: no cartridge action reaches these channels.
  ecoflow: {
    state: () => ipcRenderer.invoke('ecoflow:state'),
    setKeys: (req: { accessKey: string; secretKey: string; region: 'eu' | 'us' | 'global' }) => ipcRenderer.invoke('ecoflow:setKeys', req),
    removeKeys: () => ipcRenderer.invoke('ecoflow:removeKeys'),
    devices: () => ipcRenderer.invoke('ecoflow:devices'),
    read: (req: { sn: string }) => ipcRenderer.invoke('ecoflow:read', req),
    command: (req: { sn: string; command: string; value: number | boolean }) => ipcRenderer.invoke('ecoflow:command', req),
  },

  // Photographing with the phone (doc 176): a series server on the PC's own
  // network, its working folder, and where a finished series goes.
  phoneCapture: {
    status: () => ipcRenderer.invoke('phoneCapture:status'),
    start: (req: { address: string; continueSeries?: string; redo?: string[] }) => ipcRenderer.invoke('phoneCapture:start', req),
    stop: () => ipcRenderer.invoke('phoneCapture:stop'),
    deliver: (req: { seriesId: string; workspaceId?: string; folder?: string }) => ipcRenderer.invoke('phoneCapture:deliver', req),
    discard: (req: { seriesId: string }) => ipcRenderer.invoke('phoneCapture:discard', req),
    removePhotos: (req: { seriesId: string; names: string[]; seen: number }) => ipcRenderer.invoke('phoneCapture:removePhotos', req),
    firewall: (req: { address: string }) => ipcRenderer.invoke('phoneCapture:firewall', req),
    allowFirewall: () => ipcRenderer.invoke('phoneCapture:allowFirewall'),
  },

  // Reading the history of a repository the human declared (doc 140 §7). The
  // folder is picked in a native dialog in main; a cartridge names it by id.
  // MnemoBreach's account search (doc 141 §4). The key goes in once and never
  // comes back out: keyState says THAT there is one. lookup only answers for an
  // email the calling cartridge declared, checked in main.
  breach: {
    keyState: () => ipcRenderer.invoke('breach:keyState'),
    setKey: (req: { key: string }) => ipcRenderer.invoke('breach:setKey', req),
    removeKey: () => ipcRenderer.invoke('breach:removeKey'),
    lookup: (req: { cartridgeId: string; account: string }) => ipcRenderer.invoke('breach:lookup', req),
  },
  // ProspectionCRM's places door (doc 198 §16): the person's own Apify key,
  // sealed in main, never returned. lookup = ONE company, the input built in main.
  places: {
    keyState: () => ipcRenderer.invoke('places:keyState'),
    setKey: (req: { key: string }) => ipcRenderer.invoke('places:setKey', req),
    removeKey: () => ipcRenderer.invoke('places:removeKey'),
    lookup: (req: { cartridgeId: string; query: string; location: string; language: string }) => ipcRenderer.invoke('places:lookup', req),
  },
  // Public Tenders' TED door (doc 254 lot 1): structured filters in, a normalised
  // subset out. The query is built in main, never by the cartridge.
  tenders: {
    tedCounts: (req: { keys: string[]; filters?: unknown }) => ipcRenderer.invoke('tenders:tedCounts', req),
    tedSearch: (req: { country?: string; region?: string; filters?: unknown; page?: number; lang?: string }) => ipcRenderer.invoke('tenders:tedSearch', req),
  },
  // What follows a batch an app handed the host to send (doc 198 §18.2).
  // record = the host's dialog just sent to this address for this app.
  // inbound = for the addresses named, whether one wrote since; bounded in main
  // by what was recorded, and answered as an address and a time, nothing else.
  mailOutbox: {
    record: (req: { app: string; address: string; messageId?: string }): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('mailOutbox:record', req),
    inbound: (req: { app: string; addresses: string[] }): Promise<{ success: boolean; error?: string; data?: { checked: number; unknown: number; received: Array<{ address: string; at: string }> } }> =>
      ipcRenderer.invoke('mailOutbox:inbound', req),
  },

  // Doc 145 §10.2: what a cartridge needs to make and publish a website. The
  // app id is the bridge's trusted pluginId; the hosting token goes in once and
  // never comes back out; a site folder is picked in main's native dialog.
  cartridgeStudio: {
    imageGenerate: (req: { appId: string; params: Record<string, unknown> }) => ipcRenderer.invoke('cartridge:imageGenerate', req),
    videoGenerate: (req: { appId: string; params: Record<string, unknown> }) => ipcRenderer.invoke('cartridge:videoGenerate', req),
    videoStatus: (req: { appId: string; jobId: string }) => ipcRenderer.invoke('cartridge:videoStatus', req),
    upscaleStatus: () => ipcRenderer.invoke('cartridge:upscaleStatus'),
    upscale: (req: { path: string; scale: number }) => ipcRenderer.invoke('cartridge:upscale', req),
    depthStatus: () => ipcRenderer.invoke('cartridge:depthStatus'),
    depth: (req: { path: string }) => ipcRenderer.invoke('cartridge:depth', req),
    removeBackground: (req: { path: string; phrases?: string[] }) => ipcRenderer.invoke('cartridge:removeBackground', req),
    videoToolsStatus: () => ipcRenderer.invoke('cartridge:videoToolsStatus'),
    filmJoin: (req: { parts: Array<{ path: string; in?: number; out?: number }>; outBase: string; web?: boolean; webLevel?: 'light' | 'balanced' | 'sharp' }) => ipcRenderer.invoke('cartridge:filmJoin', req),
  },
  site: {
    declareFolder: (req: { pluginId: string }) => ipcRenderer.invoke('site:declareFolder', req),
    folders: (req: { pluginId: string }) => ipcRenderer.invoke('site:folders', req),
    forgetFolder: (req: { pluginId: string; siteId: string }) => ipcRenderer.invoke('site:forgetFolder', req),
    saveAsset: (req: { pluginId: string; siteId: string; name: string; base64: string }) => ipcRenderer.invoke('site:saveAsset', req),
    tokenState: () => ipcRenderer.invoke('site:tokenState'),
    setToken: (req: { token: string }) => ipcRenderer.invoke('site:setToken', req),
    removeToken: () => ipcRenderer.invoke('site:removeToken'),
    deploy: (req: { pluginId: string; siteId: string; projectName: string }) => ipcRenderer.invoke('site:deploy', req),
    hosting: (req: { projectName: string }) => ipcRenderer.invoke('site:hosting', req),
    addDomain: (req: { projectName: string; domain: string }) => ipcRenderer.invoke('site:addDomain', req),
    removeDomain: (req: { projectName: string; domain: string }) => ipcRenderer.invoke('site:removeDomain', req),
    traffic: (req: { projectName: string; days: number }) => ipcRenderer.invoke('site:traffic', req),
  },
  // A6 reopened 2026-10-13 (doc 151 §5): the Google connector, BYO OAuth. Cartridges
  // reach it only through the youtube.* bridge actions, which fix the services.
  google: {
    setClient: (req: { id: string; secret: string }) => ipcRenderer.invoke('google:setClient', req),
    connect: (req: { services: string[]; loginHint?: string }) => ipcRenderer.invoke('google:connect', req),
    status: (req: { services: string[] }) => ipcRenderer.invoke('google:status', req),
    disconnect: (req: { services: string[] }) => ipcRenderer.invoke('google:disconnect', req),
    reset: () => ipcRenderer.invoke('google:reset'),
  },
  // Doc 153: the Agenda's Google Calendar door. main fixes the services of the
  // connect; the renderer reads a window and creates an event on a click.
  calendar: {
    accountState: () => ipcRenderer.invoke('calendar:accountState'),
    connect: () => ipcRenderer.invoke('calendar:connect'),
    disconnect: () => ipcRenderer.invoke('calendar:disconnect'),
    listEvents: (req: { from: number; to: number; calendarId?: string }) => ipcRenderer.invoke('calendar:listEvents', req),
    createEvent: (req: { title: string; startAt: number; endAt?: number; allDay?: boolean; location?: string; description?: string }) =>
      ipcRenderer.invoke('calendar:createEvent', req),
    // Doc 168 lot 3: the other calendars, edits sent back, and a delete the person asked for.
    listCalendars: () => ipcRenderer.invoke('calendar:listCalendars'),
    updateEvent: (req: { calendarId: string; eventId: string; title: string; startAt: number; endAt?: number; allDay?: boolean; location?: string; description?: string }) =>
      ipcRenderer.invoke('calendar:updateEvent', req),
    deleteEvent: (req: { calendarId: string; eventId: string }) => ipcRenderer.invoke('calendar:deleteEvent', req),
  },
  // Doc 168 lot 4: the Agenda's other calendars (ICS subscriptions, CalDAV accounts).
  // The address and the password go in once, at add; main seals them and never hands them back.
  calendarSources: {
    list: () => ipcRenderer.invoke('calendarSources:list'),
    add: (req: { kind: 'ics' | 'caldav'; url: string; username?: string; password?: string; name?: string; color?: string }) =>
      ipcRenderer.invoke('calendarSources:add', req),
    update: (req: { id: string; name?: string; color?: string; enabled?: boolean; calendars?: Array<{ url: string; enabled: boolean }> }) =>
      ipcRenderer.invoke('calendarSources:update', req),
    remove: (req: { id: string }) => ipcRenderer.invoke('calendarSources:remove', req),
    fetch: (req: { id: string; from: number; to: number }) => ipcRenderer.invoke('calendarSources:fetch', req),
    updateEvent: (req: { id: string; resource: string; uid: string; title: string; startAt: number; endAt?: number; allDay?: boolean; location?: string; description?: string }) =>
      ipcRenderer.invoke('calendarSources:updateEvent', req),
    deleteEvent: (req: { id: string; resource: string }) => ipcRenderer.invoke('calendarSources:deleteEvent', req),
  },
  // Doc 151: a cartridge's YouTube door. The API key goes in once and never comes back;
  // the account calls use the Google sign-in above; a video file is picked in main.
  youtube: {
    keyState: () => ipcRenderer.invoke('youtube:keyState'),
    setKey: (req: { key: string }) => ipcRenderer.invoke('youtube:setKey', req),
    removeKey: () => ipcRenderer.invoke('youtube:removeKey'),
    search: (req: { query: string; live?: boolean; maxResults?: number }) => ipcRenderer.invoke('youtube:search', req),
    accountState: () => ipcRenderer.invoke('youtube:accountState'),
    channel: () => ipcRenderer.invoke('youtube:channel'),
    videos: () => ipcRenderer.invoke('youtube:videos'),
    playlists: () => ipcRenderer.invoke('youtube:playlists'),
    comments: () => ipcRenderer.invoke('youtube:comments'),
    reply: (req: { threadId: string; text: string }) => ipcRenderer.invoke('youtube:reply', req),
    pickVideo: (req: { pluginId: string }) => ipcRenderer.invoke('youtube:pickVideo', req),
    upload: (req: { pluginId: string; fileId: string; title: string; description?: string; tags?: string[]; madeForKids: boolean }) => ipcRenderer.invoke('youtube:upload', req),
    uploadStatus: (req: { pluginId: string; jobId: string }) => ipcRenderer.invoke('youtube:uploadStatus', req),
    uploadCancel: (req: { pluginId: string; jobId: string }) => ipcRenderer.invoke('youtube:uploadCancel', req),
  },
  // Doc 145 §10.13: a cartridge's work carried away to a folder the person picks (a USB key) and brought back.
  takeaway: {
    pickFolder: (req: { pluginId: string; purpose: 'export' | 'import'; subfolder?: string }) => ipcRenderer.invoke('takeaway:pickFolder', req),
    write: (req: { pluginId: string; folderId: string; rel: string; base64?: string; text?: string }) => ipcRenderer.invoke('takeaway:write', req),
    copyFrom: (req: { pluginId: string; folderId: string; rel: string; from: string }) => ipcRenderer.invoke('takeaway:copyFrom', req),
    list: (req: { pluginId: string; folderId: string; rel?: string }) => ipcRenderer.invoke('takeaway:list', req),
    read: (req: { pluginId: string; folderId: string; rel: string }) => ipcRenderer.invoke('takeaway:read', req),
    copyTo: (req: { pluginId: string; folderId: string; rel: string; to: string }) => ipcRenderer.invoke('takeaway:copyTo', req),
  },

  // ── kicad:run door (doc 218 §5): kicad-cli on a project the human picked ──
  kicad: {
    status: () => ipcRenderer.invoke('kicad:status'),
    declareProject: (req: { pluginId: string }) => ipcRenderer.invoke('kicad:declareProject', req),
    projects: (req: { pluginId: string }) => ipcRenderer.invoke('kicad:projects', req),
    forgetProject: (req: { pluginId: string; projectId: string }) => ipcRenderer.invoke('kicad:forgetProject', req),
    readSources: (req: { pluginId: string; projectId: string }) => ipcRenderer.invoke('kicad:readSources', req),
    run: (req: { pluginId: string; projectId: string; job: string; fabricator?: string; side?: string }) =>
      ipcRenderer.invoke('kicad:run', req),
    reveal: (req: { pluginId: string; projectId: string; job: string }) => ipcRenderer.invoke('kicad:reveal', req),
  },

  git: {
    declareRepo: (req: { pluginId: string }) => ipcRenderer.invoke('git:declareRepo', req),
    repos: (req: { pluginId: string }) => ipcRenderer.invoke('git:repos', req),
    forgetRepo: (req: { pluginId: string; repoId: string }) => ipcRenderer.invoke('git:forgetRepo', req),
    log: (req: { pluginId: string; repoId: string; limit?: number; skip?: number; allBranches?: boolean }) =>
      ipcRenderer.invoke('git:log', req),
  },

  // ── Dev desktop preview door (doc 131 lot 0b): main asks, the board answers ──
  devPreview: {
    onRequest: (callback: (req: unknown) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, req: unknown) => callback(req);
      ipcRenderer.on('dev:previewRequest', listener);
      return () => ipcRenderer.removeListener('dev:previewRequest', listener);
    },
    done: (answer: unknown) => ipcRenderer.send('dev:previewDone', answer),
  },

  // ── Data widgets (doc 130): the renderer hands over a SPEC, never a path ──
  dataWidget: {
    read: (spec: unknown) => ipcRenderer.invoke('dataWidget:read', { spec }),
    /** The template library (lot 5): no root = the declared folders; a root = its sub-folders and columns. */
    inspect: (req: { root?: string; sub?: string }) => ipcRenderer.invoke('dataWidget:inspect', req),
    /** The human places widgets themselves: main re-checks every spec and runs the license verdict. */
    placeSpecs: (specs: unknown[]) => ipcRenderer.invoke('dataWidget:placeSpecs', { specs }),
    /** main → board: the human pressed « Place » on an agent's proposal card (lot 2). */
    onPlace: (callback: (specs: unknown[]) => void): (() => void) => {
      const listener = (_e: Electron.IpcRendererEvent, msg: unknown) => {
        const m = msg as { spec?: unknown; specs?: unknown } | null;
        callback(Array.isArray(m?.specs) ? m.specs : m && 'spec' in m ? [m.spec] : []);
      };
      ipcRenderer.on('dataWidget:place', listener);
      return () => ipcRenderer.removeListener('dataWidget:place', listener);
    },
  },

  // GitHub Watch (doc 193): the founder's GitHub, read in main. Founders only;
  // the token stays in main and never crosses this bridge.
  githubWatch: {
    snapshot: () => ipcRenderer.invoke('githubWatch:snapshot'),
    checkNow: (opts?: { volets?: string[] }) => ipcRenderer.invoke('githubWatch:checkNow', opts),
    setFollows: (input: { creators?: string[]; projects?: string[] }) =>
      ipcRenderer.invoke('githubWatch:setFollows', input),
    detail: (ref: { repo: string; number: number }) => ipcRenderer.invoke('githubWatch:detail', ref),
  },

  // Background watching for cartridges (doc 72) — the host keeps looking
  // while a cartridge's window is closed.
  watch: {
    register: (req: { cartridgeId: string; targets: unknown[]; intervalMin?: number; notify?: boolean }) =>
      ipcRenderer.invoke('watch:register', req),
    unregister: (req: { cartridgeId: string }) => ipcRenderer.invoke('watch:unregister', req),
    status: (req: { cartridgeId: string }) => ipcRenderer.invoke('watch:status', req),
    inbox: (req: { cartridgeId: string }) => ipcRenderer.invoke('watch:inbox', req),
    clearInbox: (req: { cartridgeId: string; ids?: string[] }) => ipcRenderer.invoke('watch:clearInbox', req),
    checkNow: (req: { cartridgeId: string }) => ipcRenderer.invoke('watch:checkNow', req),
    onActivate: (cb: (payload: { cartridgeId: string }) => void) => {
      const listener = (_e: unknown, payload: { cartridgeId: string }) => cb(payload);
      ipcRenderer.on('watch:activate', listener);
      return () => ipcRenderer.removeListener('watch:activate', listener);
    },
  },

  // herdr, the agent multiplexer (doc 133 lot 1b): the app installs a pinned copy.
  // Local OSV mirror for MnemoVulns (doc 135): status, size, download/replace, delta, cancel, query.
  vulns: {
    mirrorStatus: (ecosystem?: string) => ipcRenderer.invoke('vulns:mirrorStatus', ecosystem),
    mirrorDumpSize: (ecosystem?: string) => ipcRenderer.invoke('vulns:mirrorDumpSize', ecosystem),
    mirrorDownload: (ecosystem?: string) => ipcRenderer.invoke('vulns:mirrorDownload', ecosystem),
    mirrorUpdate: (ecosystem?: string) => ipcRenderer.invoke('vulns:mirrorUpdate', ecosystem),
    mirrorCancel: (ecosystem?: string) => ipcRenderer.invoke('vulns:mirrorCancel', ecosystem),
    mirrorQuery: (names: string[], ecosystem?: string) => ipcRenderer.invoke('vulns:mirrorQuery', names, ecosystem),
  },
  // Trademark registries for MnemoMarks (doc 135 §7): the human's own key, sealed in main, and its check.
  marks: {
    keyState: (registry: string) => ipcRenderer.invoke('marks:keyState', registry),
    keySet: (registry: string, key: string) => ipcRenderer.invoke('marks:keySet', registry, key),
    keyClear: (registry: string) => ipcRenderer.invoke('marks:keyClear', registry),
    verify: (registry: string) => ipcRenderer.invoke('marks:verify', registry),
    mirrorStatus: (registry: string) => ipcRenderer.invoke('marks:mirrorStatus', registry),
    mirrorPlan: (registry: string) => ipcRenderer.invoke('marks:mirrorPlan', registry),
    mirrorDownload: (registry: string) => ipcRenderer.invoke('marks:mirrorDownload', registry),
    mirrorCancel: (registry: string) => ipcRenderer.invoke('marks:mirrorCancel', registry),
    mirrorRemove: (registry: string) => ipcRenderer.invoke('marks:mirrorRemove', registry),
    search: (names: string[]) => ipcRenderer.invoke('marks:search', names),
  },
  // The local model served to external agents through the brain proxy (doc 266).
  localAgents: {
    status: () => ipcRenderer.invoke('localAgents:status'),
    revealKey: () => ipcRenderer.invoke('localAgents:revealKey'),
    setConfig: (req: { enabled?: boolean; model?: string | null }) => ipcRenderer.invoke('localAgents:setConfig', req),
  },
  // The person's corrections to the local brain (hermes/correctionJournal): Settings › Models.
  corrections: {
    list: () => ipcRenderer.invoke('corrections:list'),
    add: (req: { rule: string; rejected?: string; corrected?: string }) => ipcRenderer.invoke('corrections:add', req),
    setActive: (req: { id: string; active: boolean }) => ipcRenderer.invoke('corrections:setActive', req),
    remove: (req: { id: string }) => ipcRenderer.invoke('corrections:remove', req),
  },
  // The remote agents door (doc 167): Settings › Agents opens and closes it.
  remoteAgents: {
    status: () => ipcRenderer.invoke('remoteAgents:status'),
    enable: () => ipcRenderer.invoke('remoteAgents:enable'),
    disable: () => ipcRenderer.invoke('remoteAgents:disable'),
    revokeClient: (clientId: string) => ipcRenderer.invoke('remoteAgents:revokeClient', clientId),
    vaults: () => ipcRenderer.invoke('remoteAgents:vaults'),
    setConfig: (patch: { writeVault?: string; readVaults?: string[]; groups?: string[]; consentMode?: 'global' | 'perAgent'; agent?: { clientId: string; groups: string[]; readVaults: string[] } | { clientId: string; reset: true }; openAtStart?: boolean; reach?: 'public' | 'tailnet' }) => ipcRenderer.invoke('remoteAgents:setConfig', patch),
    onChanged: (cb: (status: unknown) => void): (() => void) => {
      const listener = (_e: unknown, status: unknown) => cb(status);
      ipcRenderer.on('remoteAgents:changed', listener);
      return () => ipcRenderer.removeListener('remoteAgents:changed', listener);
    },
  },
  herdr: {
    managedInstall: () => ipcRenderer.invoke('herdr:managedInstall'),
    managedInstallStatus: () => ipcRenderer.invoke('herdr:managedInstallStatus'),
    managedInstallCancel: () => ipcRenderer.invoke('herdr:managedInstallCancel'),
    /** What the watcher of the local herdr sees (doc 133 lot 2). */
    watchStatus: () => ipcRenderer.invoke('herdr:watchStatus'),
    /** Open herdr in a terminal window the person sees. */
    openTerminal: () => ipcRenderer.invoke('herdr:openTerminal'),
    /** Start an agent of `kind` in the folder `cwd`, in a new herdr workspace. */
    launch: (req: { kind: string; cwd: string }) => ipcRenderer.invoke('herdr:launch', req),
  },

  // Hermes Agent cockpit (doc 80) — Mnemosyne observes the local Hermes
  // install. The inbound arrow (Hermes reading OUR memory) is the MCP's job.
  hermes: {
    status: () => ipcRenderer.invoke('hermes:status'),
    chat: (req: { messages: Array<{ role: string; content: string }>; port?: number }) =>
      ipcRenderer.invoke('hermes:chat', req),
    // Streaming chat turn: resolves with the final reply; deltas arrive on
    // onChatChunk, correlated by streamId.
    chatStream: (req: { messages: Array<{ role: string; content: string }>; port?: number; streamId: string }) =>
      ipcRenderer.invoke('hermes:chatStream', req),
    chatStreamCancel: (req: { streamId: string }) =>
      ipcRenderer.invoke('hermes:chatStreamCancel', req),
    onChatChunk: (cb: (p: { streamId: string; delta: string }) => void): (() => void) => {
      const handler = (_e: unknown, p: { streamId: string; delta: string }) => cb(p);
      ipcRenderer.on('hermes:chatChunk', handler);
      return () => ipcRenderer.off('hermes:chatChunk', handler);
    },
    skills: () => ipcRenderer.invoke('hermes:skills'),
    skillInstall: (req?: { identifier?: string }) => ipcRenderer.invoke('hermes:skillInstall', req),
    skillUninstall: (req: { name: string }) => ipcRenderer.invoke('hermes:skillUninstall', req),
    skillsSetDisabled: (req: { disabled: string[] }) => ipcRenderer.invoke('hermes:skillsSetDisabled', req),
    skillsOpenFolder: () => ipcRenderer.invoke('hermes:skillsOpenFolder'),
    skillImport: () => ipcRenderer.invoke('hermes:skillImport'),
    skillInstallStatus: () => ipcRenderer.invoke('hermes:skillInstallStatus'),
    inbox: () => ipcRenderer.invoke('hermes:inbox'),
    inboxReject: (req: { vaultId: string; chronicleId: number }) =>
      ipcRenderer.invoke('hermes:inboxReject', req),
    inboxKeep: (req: { vaultId: string; chronicleId: number }) =>
      ipcRenderer.invoke('hermes:inboxKeep', req),
    inboxMove: (req: { vaultId: string; chronicleId: number; targetVaultId: string }) =>
      ipcRenderer.invoke('hermes:inboxMove', req),
    proxyStatus: () => ipcRenderer.invoke('hermes:proxyStatus'),
    proxySetConfig: (req: { enabled?: boolean; dailyCallCap?: number; dailyTokenCap?: number; dailyLocalCallCap?: number; brain?: { kind: string; model?: string } }) =>
      ipcRenderer.invoke('hermes:proxySetConfig', req),
    proxyApplyConfig: () => ipcRenderer.invoke('hermes:proxyApplyConfig'),
    proxyApplyAux: () => ipcRenderer.invoke('hermes:proxyApplyAux'),
    searchStatus: () => ipcRenderer.invoke('hermes:searchStatus'),
    searchApply: () => ipcRenderer.invoke('hermes:searchApply'),
    profileGet: () => ipcRenderer.invoke('hermes:profileGet'),
    profileSet: (req: { content: string }) => ipcRenderer.invoke('hermes:profileSet', req),
    gatewayStart: (req?: { profile?: string; locale?: string }) => ipcRenderer.invoke('hermes:gatewayStart', req),
    gatewayStop: (req?: { profile?: string }) => ipcRenderer.invoke('hermes:gatewayStop', req),
    autoStartGet: () => ipcRenderer.invoke('hermes:autoStartGet'),
    autoStartSet: (req: { enabled: boolean; locale?: string }) => ipcRenderer.invoke('hermes:autoStartSet', req),
    gatewayLogs: (req?: { profile?: string }) => ipcRenderer.invoke('hermes:gatewayLogs', req),
    agentProfiles: () => ipcRenderer.invoke('hermes:agentProfiles'),
    agentProfileCreate: (req: { name: string }) => ipcRenderer.invoke('hermes:agentProfileCreate', req),
    agentProfileTelegram: (req: { profile: string; token?: string; allowedUsers?: string }) =>
      ipcRenderer.invoke('hermes:agentProfileTelegram', req),
    channels: () => ipcRenderer.invoke('hermes:channels'),
    channelSetTelegram: (req: { token?: string; allowedUsers?: string }) =>
      ipcRenderer.invoke('hermes:channelSetTelegram', req),
    connectors: () => ipcRenderer.invoke('hermes:connectors'),
    connectorSetApify: (req: { token: string | null }) => ipcRenderer.invoke('hermes:connectorSetApify', req),
    connectorMoliProbe: (req: { address: string }) => ipcRenderer.invoke('hermes:connectorMoliProbe', req),
    connectorSetMoli: (req: { address: string | null }) => ipcRenderer.invoke('hermes:connectorSetMoli', req),
    toolsets: () => ipcRenderer.invoke('hermes:toolsets'),
    toolsetsSet: (req: { platforms: Record<string, string[]> }) =>
      ipcRenderer.invoke('hermes:toolsetsSet', req),
    securityPosture: () => ipcRenderer.invoke('hermes:securityPosture'),
    applyPreset: (req: { preset: 'fortress' | 'balanced' | 'yolo' }) =>
      ipcRenderer.invoke('hermes:applyPreset', req),
    update: () => ipcRenderer.invoke('hermes:update'),
    updateStatus: () => ipcRenderer.invoke('hermes:updateStatus'),
    managedInstall: (req?: { force?: boolean; locale?: string }) => ipcRenderer.invoke('hermes:managedInstall', req),
    managedInstallStatus: () => ipcRenderer.invoke('hermes:managedInstallStatus'),
    /** Which voice answers on a channel, and whether the app's chosen voice CAN (doc 123, 2026-09-23). */
    voiceRoute: () => ipcRenderer.invoke('hermes:voiceRoute'),
    voiceRouteSet: (req: { route: 'edge' | 'app'; locale?: string }) => ipcRenderer.invoke('hermes:voiceRouteSet', req),
    managedInstallCancel: () => ipcRenderer.invoke('hermes:managedInstallCancel'),
    runStart: (req: { input: string; memory?: boolean }) => ipcRenderer.invoke('hermes:runStart', req),
    runList: () => ipcRenderer.invoke('hermes:runList'),
    runApprove: (req: { runId: string; choice: 'once' | 'session' | 'always' | 'deny' }) =>
      ipcRenderer.invoke('hermes:runApprove', req),
    runStop: (req: { runId: string }) => ipcRenderer.invoke('hermes:runStop', req),
    // Nightly watches + the web search engine (2026-10-02).
    watchesList: () => ipcRenderer.invoke('hermes:watchesList'),
    watchesAct: (req: HermesWatchAct) => ipcRenderer.invoke('hermes:watchesAct', req),
    watchReport: (req: { id: string; file?: string }) => ipcRenderer.invoke('hermes:watchReport', req),
    searchFreeInstall: () => ipcRenderer.invoke('hermes:searchFreeInstall'),
    searchSetBrave: (req: { key: string | null }) => ipcRenderer.invoke('hermes:searchSetBrave', req),
  },

  /** Mnemosyne Cloud credits (doc 63): balance, metered trail, admin rails.
   *  Every amount here is the GATE's figure, never one computed on this side. */
  credits: {
    /** Cached 30 s in main; `fresh` bypasses it (the manual refresh button). */
    status: (opts?: { fresh?: boolean }) => ipcRenderer.invoke('credits:status', opts),
    /** Every balance main read from the gate, pushed (main owns the cadence, doc 284 §10). */
    onBalanceChanged: (cb: (answer: { success: boolean; data?: unknown; error?: string }) => void): (() => void) => {
      const listener = (_e: unknown, answer: { success: boolean; data?: unknown; error?: string }) => cb(answer);
      ipcRenderer.on('credits:balanceChanged', listener);
      return () => ipcRenderer.removeListener('credits:balanceChanged', listener);
    },
    /** This wallet's own metered trail — the gate's figures, not ours. */
    usage: () => ipcRenderer.invoke('credits:usage'),
    purchaseOptions: () => ipcRenderer.invoke('credits:purchaseOptions'),
    /** The gate's public price list, per provider (cached 5 min in main). */
    prices: (opts?: { fresh?: boolean }) => ipcRenderer.invoke('credits:prices', opts),
    /** The person's choice of providers; `accepted: null` = never chose. */
    doorsGet: () => ipcRenderer.invoke('credits:doorsGet'),
    doorsSet: (accepted: string[] | null) => ipcRenderer.invoke('credits:doorsSet', accepted),
    request: (input?: { note?: string }) => ipcRenderer.invoke('credits:request', input),
    requestStatus: () => ipcRenderer.invoke('credits:requestStatus'),
  },
  // ── Spine Studio (governed taxonomy + acronym lens) ───────────────────────
  spineStudio: {
    tree: () => ipcRenderer.invoke('spine:studio:tree'),
    addSubspine: (input: { id: string; parentId: string; label: string; color?: string; icon?: string; origin?: string }) =>
      ipcRenderer.invoke('spine:studio:addSubspine', input),
    setColor: (id: string, color: string) => ipcRenderer.invoke('spine:studio:setColor', id, color),
    setLabel: (id: string, label: string) => ipcRenderer.invoke('spine:studio:setLabel', id, label),
    removeSubspine: (id: string) => ipcRenderer.invoke('spine:studio:removeSubspine', id),
    acronyms: () => ipcRenderer.invoke('spine:studio:acronyms'),
    setAcronymRejected: (acronym: string, expansion: string, rejected: boolean) =>
      ipcRenderer.invoke('spine:studio:setAcronymRejected', acronym, expansion, rejected),
    proposals: () => ipcRenderer.invoke('spine:proposals:list'),
    approveProposal: (id: string) => ipcRenderer.invoke('spine:proposals:approve', id),
    dismissProposal: (id: string) => ipcRenderer.invoke('spine:proposals:dismiss', id),
    /** LLM spine classifier job (Spine Sense) — batched, preemptible, resumable */
    llmScanStart: (opts: { vault: string; batchSize?: number; limit?: number }) =>
      ipcRenderer.invoke('spine:llmScan:start', opts),
    llmScanStatus: () => ipcRenderer.invoke('spine:llmScan:status'),
    llmScanStop: () => ipcRenderer.invoke('spine:llmScan:stop'),
  },

  // ── Topic studio (doc 161): what a note is ABOUT, declared or corrected ──
  spineTopics: {
    preview: (opts: { vaultId: string; filter?: 'unsorted' | 'all'; limit?: number; offset?: number; draft?: Record<string, string> }) =>
      ipcRenderer.invoke('spine:topics:preview', opts),
    create: (input: { label: string }) => ipcRenderer.invoke('spine:topics:create', input),
    apply: (opts: { vaultId: string; assignments?: Array<{ filePath: string; topic: string }>; rules?: Array<{ kind: 'tag' | 'folder' | 'property'; match: string; topic: string }>; dryRun?: boolean }) =>
      ipcRenderer.invoke('spine:topics:apply', opts),
    undo: (opts: { vaultId: string; runId?: string; op?: 'list' | 'undo' }) => ipcRenderer.invoke('spine:topics:undo', opts),
    rules: (opts: { vaultId: string; op: 'list' | 'count' | 'remove' | 'signals' | 'offer' | 'answer'; kind?: 'tag' | 'folder' | 'property'; match?: string; key?: string; answer?: 'dismissed' }) =>
      ipcRenderer.invoke('spine:topics:rules', opts),
    askModel: (opts: { vaultId: string; op: 'estimate' | 'run' | 'stop'; filePaths?: string[] }) =>
      ipcRenderer.invoke('spine:topics:askModel', opts),
    // What agents proposed (doc 161 §14): read with the preview, dismissed here.
    proposals: (opts: { vaultId: string; op: 'list' | 'dismiss'; ids?: number[] }) =>
      ipcRenderer.invoke('spine:topics:proposals', opts),
    // Every vault counted at once (doc 161 §15): the dashboard, and the archive offer.
    census: (opts?: { fresh?: boolean }) => ipcRenderer.invoke('spine:topics:census', opts),
    archive: (opts: { op: 'archive' | 'restore'; ids?: string[]; batch?: string }) =>
      ipcRenderer.invoke('spine:topics:archive', opts),
    onProposalsChanged: (cb: (info: { vaultId: string }) => void): (() => void) => {
      const handler = (_e: unknown, info: { vaultId: string }) => cb(info);
      ipcRenderer.on('spine:topics:proposalsChanged', handler);
      return () => ipcRenderer.off('spine:topics:proposalsChanged', handler);
    },
  },

  // ── Night translation (doc 195): a local model translates, a human applies ──
  i18nNight: {
    getState: () => ipcRenderer.invoke('i18nNight:getState'),
    setConfig: (patch: Record<string, unknown>) => ipcRenderer.invoke('i18nNight:setConfig', patch),
    run: (opts?: { trial?: boolean }) => ipcRenderer.invoke('i18nNight:run', opts),
    stop: () => ipcRenderer.invoke('i18nNight:stop'),
    proposals: (q?: Record<string, unknown>) => ipcRenderer.invoke('i18nNight:proposals', q),
    spotCheck: (q?: { n?: number; seed?: number; lang?: string }) => ipcRenderer.invoke('i18nNight:spotCheck', q),
    decide: (decisions: Array<Record<string, unknown>>) => ipcRenderer.invoke('i18nNight:decide', decisions),
    apply: () => ipcRenderer.invoke('i18nNight:apply'),
  },

  // ── Nocturnal spine sorter (preemptible night LLM) ────────────────────────
  nocturnal: {
    getConfig: () => ipcRenderer.invoke('nocturnal:getConfig'),
    setConfig: (patch: Record<string, unknown>) => ipcRenderer.invoke('nocturnal:setConfig', patch),
    status: () => ipcRenderer.invoke('nocturnal:status'),
    runNow: (opts?: { confirm?: string }) => ipcRenderer.invoke('nocturnal:runNow', opts),
    stop: () => ipcRenderer.invoke('nocturnal:stop'),
  },

  openExternal: (url: string): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('mnemosync:open-external', url),
  getGlobalConfig: (): Promise<Record<string, unknown>> => ipcRenderer.invoke('mnemosync:get-config'),
});

// The Founders Console's methods live on their own key (docs/OPEN_INTERFACE_PREP.md,
// lot 4). The public interface replaces ./founder with a module whose
// exposeFounderBridge does nothing.
exposeFounderBridge();

// ── Global types for TypeScript in the renderer ─────────────────────────────
// Note: MnemoAPI is declared in global.d.ts via window.mnemo
// This file exports utility types only
export type { };
