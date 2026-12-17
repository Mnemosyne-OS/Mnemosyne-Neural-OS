// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * global.d.ts — Global types for the Infinity Edition renderer
 *
 * Extends Window with the mnemo API (Electron preload bridge).
 * IMPORTANT: keep in sync with `preload/index.ts`.
 * The types below reflect the full API exposed by contextBridge.
 */

/**
 * What a document is doing while the host reads it — a union, because "waiting"
 * has no page count and a 0 there would read as an empty document.
 */
type OcrProgressEvent =
  | { filePath: string; phase: 'queued'; ahead: number }
  | { filePath: string; phase: 'reading'; page: number; of: number };

// ── The Code graph window (doc 208 §5.12), mirrors main/codeGraph ──────────────
declare global {

  /** One graphify node as `codeGraph:read` sends it (main/codeGraph/codeGraphIndex). */
  interface CodeGraphNode {
    id: string;
    /** `createOAuthServer()`, `.avatarFilm()` (a method), `index.ts` (a file). */
    label: string;
    file: string | null;
    line: number | null;
    community: number | null;
    /** `Community 12` until the person names the groups. */
    communityName: string | null;
    /** `code`, `concept` (a dependency), `rationale` (a NOTE comment)… */
    fileType: string;
    isFile: boolean;
    /** A package outside the project. */
    external: boolean;
    /** Links in the WHOLE graph. */
    degree: number;
  }

  /** One pair of nodes, however many relations join them. */
  interface CodeGraphLink {
    source: string;
    target: string;
    relations: string[];
    /** EXTRACTED = read in the code; INFERRED / AMBIGUOUS = guessed by graphify. */
    confidence: 'EXTRACTED' | 'INFERRED' | 'AMBIGUOUS';
  }

  type CodeGraphRequest =
    | { op: 'open' }
    | { op: 'search'; text: string }
    | { op: 'node'; id: string; visible?: string[] };

  type CodeGraphData =
    | {
        op: 'open';
        graph: { builtAt: number; lastCommitAt: number | null; stale: boolean | null; nodeCount: number; linkCount: number };
        gods: CodeGraphNode[];
        links: CodeGraphLink[];
      }
    | { op: 'search'; matches: CodeGraphNode[]; total: number }
    | { op: 'node'; center: CodeGraphNode; neighbors: CodeGraphNode[]; total: number; links: CodeGraphLink[] };

  /** One `git grep` line code.impact could not explain by the graph. */
  interface CodeImpactGrepHit { file: string; line: number; text: string }

  /** code.impact's answer (main/codeImpact/codeImpactRun `ImpactAnswer`, success branch). */
  interface CodeImpactAnswer {
    success: true;
    symbol: string;
    ambiguous: boolean;
    targets: Array<{
      label: string;
      file: string | null;
      line: number | null;
      callers: Array<{ label: string; file: string | null; line: number | null; depth: number; calls: string; confidence: string }>;
      truncated: boolean;
    }>;
    gaps: {
      tests: CodeImpactGrepHit[];
      otherPackages: CodeImpactGrepHit[];
      unexplained: CodeImpactGrepHit[];
      docs: CodeImpactGrepHit[];
      otherFiles: number;
      truncated: boolean;
    } | null;
    gapsError: string | null;
    graph: { path: string; builtAt: number | null; lastCommitAt: number | null; stale: boolean | null };
    memory: unknown[] | null;
    memoryError: string | null;
    notes: string[];
  }
}


// ── Shared types ─────────────────────────────────────────────────────────────

/** Real-time event emitted by the DocWatch engine during file monitoring */
interface DocWatchEvent {
  type: 'detected' | 'skipped' | 'embedding' | 'indexing' | 'ingested' | 'deleted' | 'error';
  vaultId: string;
  vaultName: string;
  fileName: string;
  filePath: string;
  sizeBytes?: number;
  vectorDim?: number;
  chronicleId?: string;
  message?: string;
  timestamp: string;
  /** [WATCHER-ERROR] 'watcher' = the vault's watcher itself died (the folder is
   *  no longer watched at all); 'file' (default) = one file's pipeline failed. */
  scope?: 'file' | 'watcher';
  /** [WATCHER-ERROR] The errno the failure ACTUALLY carries ('ENOSPC', 'EACCES'…),
   *  absent when it carries none. Naming a cause without it would be invented. */
  errorCode?: string;
}

declare global {
  /** Forge 3D's model state (main/forge3d/glbCoder.ts glbCoderStatus, doc 235). */
  interface Forge3dStatusView {
    supported: boolean;
    ready: boolean;
    busy: boolean;
    /** Bytes a setup would download now (server, CUDA runtime, weights); 0 when ready. */
    downloadBytes: number;
    /** FORGE_UNSUPPORTED · FORGE_NOT_INSTALLED, or null when ready. */
    reason: string | null;
  }
  /** The end of one Forge 3D answer (main/forge3d/glbCoderProtocol.ts readDone). */
  interface Forge3dDoneView {
    finishReason: string | null;
    outputTokens: number | null;
    promptTokens: number | null;
    genMs: number | null;
    tokPerSec: number | null;
  }

  /** One file of `~/.mnemosyne/routines` (packages/cli/src/routine-files.ts, doc 154 §5.2): a routine to propose, or its error. */
  type RoutineFileEntry =
    | { file: string; ok: true; title: string; summary?: string; steps: Array<{ cartridgeId: string; action: string; args: Record<string, unknown> }>; hash: string }
    | { file: string; ok: false; error: string };

  /** One block of the prompt a turn sent (main/harness/promptReceipt.ts, doc 207 lot 2). */
  interface HarnessReceiptBlock { role: 'system' | 'user'; label: string; chars: number; tokens: number }
  /** What one turn sent, block by block: sizes and labels, never the text. */
  interface HarnessTurnReceipt { at: string; surface: string; blocks: HarnessReceiptBlock[]; totalChars: number; totalTokens: number }
  /** What one of the person's paths does (main/harness/userPaths.ts, doc 207 §11.2). */
  interface HarnessPathAnalysis {
    /** Each app it touches, named as the installed cartridge declares it (else its id). */
    names: Record<string, string>;
    actions: Array<{ node: string; branch: string; app: string; action: string; effect: 'read' | 'write' | 'spend' }>;
    opens: string[]; settings: string[]; handsOver: string[];
    triggers: { afterPages: string[]; onOpenApps: string[] };
    warnings: Array<'actions' | 'spend' | 'write' | 'broadTrigger' | 'opensOnBuiltIn'>;
  }
  /** One of the person's paths the checks took: live (no action), approved, or pending its approval. */
  interface HarnessUserPathEntry { locale: string; file: string; guide: string; page: string; title: string; hash: string; analysis: HarnessPathAnalysis; state: 'live' | 'approved' | 'pending' }
  /** The person's own guided paths (main/harness/userPaths.ts, doc 207 §11). Trees are `DoorsTree`s, typed by the module that walks them. */
  interface HarnessUserPaths { dir: string; trees: Record<string, unknown[]>; paths: HarnessUserPathEntry[]; refused: Array<{ file: string; reason: string }> }
  /** What a sound file says about itself (main/music/audioTags.ts, doc 200 §2). `artist` absent = null, never guessed. */
  /** A Hugging Face « Use this model » link (main/openWith/modelLinks): it only prefills the add-a-model form. */
  interface OpenWithModelLink {
    /** `owner/repo`. */
    repo: string;
    /** The `.gguf` path inside the repo, when the page passed one. */
    file?: string;
    /** `owner/repo[/file]`, what the form's Hugging Face field is filled with. */
    source: string;
  }
  interface MusicTrackIdentity {
    title: string;
    artist: string | null;
    album: string | null;
    source: 'tags' | 'filename';
  }
  /** A track's listens, from the ledger (doc 200 §4). */
  interface MusicTrackCount { count: number; lastAt: string | null }
  /** Main's listen rule (main/music/listenRule.ts): tracks ≥ minTrackS, played ≥ min(fraction × length, capS). */
  interface MusicListenRule { minTrackS: number; fraction: number; capS: number }
  /** One endpoint of a dream bridge (main/dream/bridgeExplorer.ts, doc 193 §2.2). */
  interface DreamBridgeSideView {
    id: number; spine: string;
    state: 'resolved' | 'inferred' | 'ambiguous' | 'missing';
    vault: string | null; vaultLabel: string | null; label: string; candidates: number;
  }
  type DreamBridgeStatus = 'new' | 'seen' | 'kept' | 'pinned' | 'dismissed';
  /** One unordered pair of memories the dream linked, however many scans saw it. */
  interface DreamBridgeEntryView {
    key: string; a: DreamBridgeSideView; b: DreamBridgeSideView;
    resolution: 'resolved' | 'inferred' | 'unresolved';
    sightings: number; firstSeen: string; lastSeen: string; maxDbs: number; cosine: number;
    nearCopy: boolean; crossVault: boolean; ledgers: string[]; status: DreamBridgeStatus;
    /** A side lies in a vault switched out of the dream (doc 193 §6). */
    optedOut: boolean;
  }
  interface DreamBridgeCountsView {
    total: number; rows: number; nearCopies: number; optedOut: number;
    byStatus: Record<DreamBridgeStatus, number>;
    byResolution: Record<'resolved' | 'inferred' | 'unresolved', number>;
  }
  interface DreamBridgeExplanationView {
    kind: 'same_topic' | 'continuation' | 'contrast' | 'near_copy' | 'no_link';
    text: string; model: 'local' | 'cloud'; modelLabel: string; inferred: boolean; lang: string; at: string;
  }
  /** What one "explain" would cost, read before the click. */
  interface DreamBridgeExplainRouteView {
    enabled: boolean; used: number; cap: number; model: 'local' | 'cloud'; mode: 'local' | 'cloud'; label: string;
  }
  /** One take of a described voice (main/models/voiceDesign.ts, doc 181 §10): heard, not kept yet. */
  interface DesignTake {
    id: string;
    /** The WAV the talker made, base64. */
    wavBase64: string;
    /** How long it plays, read from its header; null when it could not be read. */
    seconds: number | null;
    /** How long the talker took. */
    ms: number;
    seed: number;
    /** True when this take paid the design talker's load. */
    cold: boolean;
    /** The English the talker read the description as. */
    instruct: string;
  }

  /** A voice the studio made and the person kept: a named voice of the library. */
  interface DesignedVoice {
    /** The clone name (its file in `speakers/`): what an avatar or an agent asks for. */
    name: string;
    /** The name as the person typed it. */
    label: string;
    lang: string;
    instruct: string;
    traits: string[];
    free: string;
    seed: number;
    seconds: number | null;
    at: string;
    /** Marked by the person: listed first. */
    favorite: boolean;
  }

  /** One finished 3D object (main/splat/splatLibrary.ts); a field nobody wrote is null. */
  interface SplatEntry {
    id: string; createdAt: string | null; quality: 'preview' | 'full' | null;
    /** The object alone, the whole scene (doc 163 lot 4) or a place (doc 166 §14); null for an object made before the choice. */
    scope: 'object' | 'scene' | 'place' | null;
    framesKept: number | null; posesPlaced: number | null; coverageDeg: number | null;
    /** What the viewer loads; `scene.ply` only for objects made before the `.spz`. */
    sceneFile: 'scene.spz' | 'scene.ply'; sceneBytes: number; sourceBytes: number | null; spzError: string | null; thumb: string | null;
    /** Files and bytes per category, measured from disk; a category absent or unreadable is not here. */
    weights: Partial<Record<'video' | 'framesAll' | 'frames' | 'framesMasked' | 'scene' | 'sceneCompact' | 'cameras' | 'work', { files: number; bytes: number }>>;
    /** When the video was filmed (manifest, else the video's mtime); null = unknown. */
    filmedAt: string | null;
    /** Reference objects this one was aligned to (doc 163 lot 5). */
    alignedTo: string[];
    /** What each « free the space » button would give back, measured at this listing; absent = nothing left (or unreadable). */
    freeable: Partial<Record<SplatFreeable, { files: number; bytes: number }>>;
    /** When each freed category went to the recycle bin. */
    freed: Partial<Record<SplatFreeable, string>>;
    /** The object this one was redone from, null for a first version. */
    redoOf: string | null;
    /** Stopped at `step` of `of` by a pause or a crash (`reason`, absent from an older host), resumable; null otherwise. */
    paused?: { step: number; of: number; reason?: 'KEPT' | 'GPU_LOST' | 'TRAIN_FAILED' } | null;
    /** The first object of its chain of redos: the objects that share it are versions of one object. */
    versionOf: string;
    /** The version its object shows: the one the person declared, else the newest. */
    main: boolean;
  }
  /** The categories of an object the person can send to the bin (main/splat/splatLibrary.ts FREEABLE). */
/** A placement of day photos in a place (doc 166 §16): its step, and the viewpoints found when done. */
interface SplatPlaceView {
  placeId: string;
  photos: string[];
  step: 'preparing' | 'features' | 'matching' | 'placing' | 'done' | 'failed' | 'cancelled';
  startedAt: number;
  stepStartedAt: number;
  placed: Array<{ photo: string; centre: [number, number, number]; look: [number, number, number]; up: [number, number, number] }> | null;
  error: string | null;
}

  type SplatFreeable = 'framesAll' | 'framesMasked' | 'video' | 'work';
  /** An alignment of two dates (main/splat/splatAlign.ts). */
  interface SplatAlignView {
    refId: string; movedId: string;
    step: 'features' | 'matching' | 'placing' | 'measuring' | 'done' | 'failed' | 'cancelled';
    startedAt: number; stepStartedAt: number;
    summary: { verdict: 'aligned' | 'weak' | 'failed'; placed: number; total: number; linked: number | null; reprojectionPx: number | null; sharedPoints: number; residualPct: number | null; reasons: string[] } | null;
    error: string | null;
  }
  /** One video-to-3D job, as main sends it (main/splat/splatJob.ts). Counts are null until measured. */
  interface SplatJobView {
    id: string; video: string; quality: 'preview' | 'full'; scope: 'object' | 'scene' | 'place';
    step: 'frames' | 'poses' | 'coverage' | 'matte' | 'train' | 'done' | 'needsConfirm' | 'failed' | 'cancelled';
    startedAt: number; stepStartedAt: number;
    framesTotal: number | null; framesKept: number | null; posesPlaced: number | null; coverageDeg: number | null;
    /** A paused object resumed: the step Brush started again from; null for a job from the start. */
    trainFrom?: number | null;
    /** Which COLMAP mapper placed the frames; whether the frames were picked by measured sharpness. */
    placer: 'global' | 'incremental' | null; blurRead: boolean | null;
    /** The object this job was redone from, null for a job from a video. */
    redoOf: string | null;
    /** Paused at `step` of `of`, resumable; null otherwise. */
    paused?: { step: number; of: number } | null;
    framesMatted: number | null; matteTotal: number | null;
    trainStep: number | null; trainStepAt: number | null; trainSteps: number; cuda: boolean; outDir: string; error: string | null;
    /** A video or a folder of photos; frames written so far while read; COLMAP's log; the step of the live cloud. */
    source: 'video' | 'photos'; framesSeen: number | null;
    colmap: { phase: 'features' | 'matching' | 'mapping'; done: number | null; of: number | null; points: Record<string, number> } | null;
    liveStep: number | null;
    /** The images the job keeps (the person's number, else 100); absent from an older main. */
    framesTarget?: number;
    /** Brush writes a file every this many steps (its first sign of progress); the photos COLMAP left out. */
    trainExportEvery?: number;
    unplacedPhotos?: string[] | null;
    /** Brush stopped early but its object at that step was kept; the bound on its splats. */
    trainStopped?: { step: number; reason: 'GPU_LOST' | 'TRAIN_FAILED' | 'KEPT'; detail: string } | null;
    maxSplats?: number | null;
    /** A place completed by a day's photos: the photos asked and how many COLMAP placed (null until measured). */
    added?: { of: number; placed: number | null } | null;
  }

/** package.json `version`, replaced at build time by vite.config.ts `define`
 *  (and by vitest.config.ts under test). Read by the boot splash, which paints
 *  before any IPC answer could arrive. */
const __APP_VERSION__: string;

/** The open phone-capture series, or `active: false` (doc 176 §3). */
/** Settings of the automatic backup (doc 216). Mirrors main/backup/backupService. */
interface BackupSettingsView {
  destination: string | null;
  frequency: 'daily' | 'weekly' | 'manual';
  keep: number;
}

/** The last run, success or not. Mirrors BackupLastRun. */
interface BackupLastRunView {
  at: string;
  ok: boolean;
  setId?: string;
  error?: 'DESTINATION_MISSING' | 'NO_SPACE' | 'WRITE_FAILED' | 'NOT_SET_UP' | 'KEY_UNREADABLE' | 'FAILED';
  detail?: string;
  files?: number;
  plainBytes?: number;
  newBytes?: number;
  failed?: string[];
  unreadable?: string[];
}

interface BackupStatusView {
  configured: boolean;
  /** False for a backup set up without a password. */
  passwordProtected: boolean;
  settings: BackupSettingsView;
  destinationPresent: boolean;
  lastRun: BackupLastRunView | null;
  lastSuccessAt: string | null;
  running: { done: number; total: number } | null;
  suggestions: Array<{ kind: 'onedrive' | 'gdrive' | 'dropbox' | 'icloud'; path: string }>;
  minPassphrase: number;
}

/** A set found in a folder, readable without the passphrase. */
interface BackupSetView {
  path: string;
  setId: string;
  createdAt: string;
  platform: string;
  files: number;
  plainBytes: number;
  secrets: string[];
  sealedFiles: string[];
  vaultKey: boolean;
  failed: number;
  /** False when the set was made without a password. */
  needsPassword: boolean;
}

interface PhoneCaptureStatus {
  active: boolean;
  /** What the QR code carries: https, the PC's address, a per-series token. */
  url: string | null;
  address: string | null;
  seriesId: string | null;
  count: number;
  /** A phone loaded the page: its certificate warning was passed. */
  phoneSeen: boolean;
  /** The phone opened the page with no certificate refused first: it trusts the PC's authority. Null before. */
  phoneTrusted: boolean | null;
  /** Where the phone downloads the PC's authority (plain HTTP); null when that server could not open. */
  caUrl: string | null;
  /** The first 8 bytes of the authority's SHA-256 fingerprint (« A1 B2 … »), to check on the phone (CAP-01). */
  caFingerprint: string | null;
  startedAt: number | null;
  lastPhotoAt: number | null;
}

/** A closed phone-capture series waiting in the working folder. */
interface PhoneCaptureSeries {
  id: string;
  photos: number;
  /** Where it waits (the app's working folder); absent on `stop`'s answer. */
  dir?: string;
  /** From the series' folder name; null when unreadable, never guessed. */
  startedAt: number | null;
}

/** A standing keep rule for agent sessions (doc 132 lot 2) and its last pass. */
interface AgentKeepRuleView {
  id: string;
  projectDir: string;
  workspaceId: string;
  vaultName: string;
  quarantineHours: number;
  createdAt: string;
  receipt: {
    at: string; kept: number; unchanged: number; waiting: number; deferred: number; held: number;
    failed: Array<{ session: string; error: string }>;
    error?: string;
  } | null;
}

/** One message of an imported conversation, as it crosses the bridge. */
interface ChatImportTurn {
  speaker: string;
  role: 'self' | 'peer' | 'unknown';
  text: string;
  /** Naive ISO, no zone — the wall clock the file states. Null when unreadable. */
  at: string | null;
  /** The producer's own word for an attachment (`photo`, `sticker`…). */
  media: string | null;
  /** Something was sent and nothing was typed. */
  mediaOnly: boolean;
  /** Who originally wrote it, when this is a forward. The words are theirs. */
  forwardedFrom: string | null;
  /** URLs the visible text does not spell out. */
  links: string[];
  /** The text was cut for the wire; `bursts({ fullText: true })` gives the whole (doc 118 §22). */
  cut?: boolean;
}

/** An unbroken stretch of talking — the unit one chronicle is made of. */
interface ChatImportBurst {
  day: string | null;
  startedAt: string | null;
  endedAt: string | null;
  turns: ChatImportTurn[];
}

interface ChatImportPage {
  total: number;
  offset: number;
  bursts: ChatImportBurst[];
}

/**
 * A file's structure and the reader's verdict, safe to paste in a public issue.
 * ⚠ Mirrors `main/chatimport/shape.ts` + `shapeReportOf` in chatImportHandlers.
 */
interface ChatImportShapeReport {
  report: 'mnemosyne-chat-import-shape/1';
  bytes: number;
  syntax: 'json' | 'text' | 'not-json';
  top: string | null;
  records: number | null;
  sampled: number;
  paths: { path: string; kinds: Record<string, number> }[];
  pathsOmitted: number;
  vocabulary: Record<string, string[]>;
  vocabularyOther: Record<string, number>;
  lines: number | null;
  reader: {
    connectorId: string | null;
    verified: boolean;
    note: string | null;
    totals: {
      conversations: number; turns: number; skipped: number; abandoned: number;
      seen: number | null; accountedFor: number | null;
      skippedBy: { reason: string; count: number }[];
    } | null;
  };
}

interface ChatImportConversation {
  id: string;
  /**
   * The lone exchanges a SESSION was stitched from at this pause (an export
   * with no threads, doc 118 §21). Null for a real thread.
   */
  exchanges: string[] | null;
  name: string | null;
  kind: string | null;
  participants: string[];
  self: string | null;
  turns: number;
  bursts: number;
  startedAt: string | null;
  endedAt: string | null;
  /** 🎭 Null for a provider archive, which accounts per FILE. */
  seen: number | null;
  accountedFor: number | null;
  abandoned: number;
  skipped: { reason: string; count: number }[];
}

  /** [QUIT-CONSOLIDATION] Saved prefs for the "consolidate before closing?" prompt. */
  interface QuitConsolidationConfig {
    /** Ask before closing (when there is pending content). */
    promptEnabled: boolean;
    /** Run the saved options silently on every close, no prompt. */
    auto: boolean;
    options: {
      /** Extract durable facts of live conversations (fast, local). */
      facts: boolean;
      /** Run a deep dream of consolidation (longer, opt-in). */
      dream: boolean;
    };
  }

  /** [WAVE] Snapshot of one vault's two-pass rescan wave (census → pass 2). */
  interface IngestWaveState {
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
    /** [POLICY] Files admitted out of this wave by a standing rule. */
    policyAdmitted: number;
    /** [POLICY] Rule-matched files still inside their maturation quarantine. */
    policyImmature: number;
    /**
     * [GAPS] Images this wave saw inside a governed target and could not take
     * in, because image ingestion is off. NOT part of fileCount: they never
     * became candidates.
     */
    uncoveredImages: number;
    /** [GAPS] Files in this wave whose text came from the OCR engine. */
    ocrReadFiles: number;
    startedAt: string;
  }

  /**
   * [GAPS] What did not enter memory, for the end-of-wave card.
   *
   * `observed` is the honesty flag: false means no watcher ran for this scope,
   * so the zeros below are the absence of a measurement rather than a measured
   * absence. Render a dash on false, never "0 images ignorées".
   */
  interface IngestGapReport {
    observed: boolean;
    uncoveredImages: number;
    uncoveredImageExts: Record<string, number>;
    ocrReadFiles: number;
    pendingEmbeds: number;
    pendingOcr: number;
  }

  /** [POLICY] One target's rule admissions in a wave — the per-rule trace. */
  interface IngestWavePolicyDetail {
    targetPath: string;
    patterns: string[];
    admitted: number;
    immature: number;
  }

  /** [WAVE] Rescan-wave lifecycle event pushed by the main process. */
  interface IngestWaveEvent extends IngestWaveState {
    kind: 'pending' | 'started' | 'progress' | 'completed' | 'deferred' | 'policy';
    timestamp: string;
    /** [POLICY] Per-target rule breakdown — set on kind 'policy' only. */
    policy?: IngestWavePolicyDetail[];
  }

  /**
   * One file a vault actually took in, from the SourceRegistry.
   *
   * `status` is reported, never collapsed: a `deleted` source means the file
   * is gone from disk and its memory is intact, which is a different fact from
   * a file that was never taken. Merging them would answer a question about
   * the disk when the question was about the vault.
   */
  interface IngestedSource {
    /** Where the file was when it was first read. */
    filePath: string;
    /** Where it is now, which differs after a move. */
    currentPath: string;
    fileHash: string;
    ingestedAt: string;
    updatedAt: string;
    chronicleId: string | null;
    sizeBytes: number;
    status: 'active' | 'updated' | 'moved' | 'deleted' | 'pending_ocr' | 'pending_embed';
    /** With its dot, as the registry stores it. */
    extension: string;
  }

  /** What a source listing asks for. Nothing set means everything. */
  interface IngestedSourceQuery {
    underPath?: string;
    extensions?: string[];
    statuses?: IngestedSource['status'][];
    query?: string;
    limit?: number;
    offset?: number;
  }

  /** [QUEUE] One folder's position in the sequential ingest line. */
  interface IngestQueueEntry {
    vaultId: string;
    vaultName: string;
    /** Resolved owning-target folder; '' for items no enabled target owns. */
    targetPath: string;
    fileCount: number;
    processed: number;
    status: 'waiting' | 'active';
    /** Seconds until this folder FINISHES (cumulative over the line ahead). */
    etaSeconds: number | null;
    enqueuedAt: string;
  }

  /** [QUEUE] Ingest-line event — every event carries the full snapshot. */
  interface IngestQueueEvent {
    kind: 'enqueued' | 'started' | 'progress' | 'finished' | 'drained';
    /** Execution order: the active entry first, then the waiting FIFO. */
    entries: IngestQueueEntry[];
    timestamp: string;
  }
}

declare global {
  /** One row of `plugins.checkUpdates` — a cartridge installed from a repository.
   *  🎭 `unknown` (offline, no manifest, no source) is never "up to date". */
  interface CartridgeUpdateCheck {
    id: string;
    installedVersion: string;
    gitUrl: string | null;
    status: 'update' | 'current' | 'unknown';
    latestVersion?: string;
    ref?: string;
    reason?: string;
  }

  /** What an update will change, shown before anything is replaced. */
  interface StagedCartridgeUpdate {
    token: string;
    pluginId: string;
    fromVersion: string;
    toVersion: string;
    /** False when the published copy is not newer than the installed one. */
    newer: boolean;
    addedPermissions: string[];
    removedPermissions: string[];
    /** Top of the new version's CHANGELOG since the installed one, or null. */
    changelog: string | null;
    /** Advisory static red flags in the new code. */
    flags: string[];
    gitUrl: string;
  }

  /** A creator's public hub identity (alias permanently bound to a wallet).
   *  Global: rendered by SubmitAppForm's PublisherIdentityCard (this file is a
   *  module — an interface outside `declare global` is invisible to components). */
  interface HubProfileRecord {
    alias: string;
    wallet: string;
    claimedAt: string;
  }
}

declare global {
  /** Which pose triggers which of the three remappable actions (doc 106 §18).
   *  Mirrors shared/gesture/gestureSettingsModel.ts's GestureAssignments — kept
   *  in step by hand, same reason GestureSettings itself is duplicated here. */
  interface GestureAssignments {
    recenter: 'twoHand' | 'oneHand';
    desktopSwitch: 'twoHand' | 'oneHand';
    select: 'pinch' | 'openHand';
  }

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
   * second. Both are NULL when this process is not the one serving: the
   * clients are on the other process's socket, so zero would be a measurement
   * nobody took.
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

  /** One pose a human taught for one action — mirrors LearnedGesture of
   *  shared/gesture/gestureSettingsModel.ts (hand-copied, like the rest). */
  interface GestureLearnedPose {
    space: 'shape-v1';
    samples: number[][];
    center: number[];
    radius: number;
    createdAt: string | null;
  }

  /** A human's own measured pinch — mirrors GesturePinchCalibration. */
  interface GesturePinchCalibration {
    pinchClose: number;
    pinchOpen: number;
    /**
     * WHICH measurement the two numbers are, so a calibration taken against
     * the old raw thumb-to-index distance (whose value depended on how far
     * the person sat from the camera) is not read as a palm-relative one.
     * ⚠ Mirrors `shared/gesture/gestureSettingsModel.ts` — the two are hand-copied,
     * so a field added there and not here is a renderer that will not compile.
     */
    space: 'palm';
  }

  /** Guard mode (doc 152). ⚠ Mirrors `shared/guard/guardModel.ts` and
   *  `main/guard/guardStore.ts`; hand-copied, like the rest. */
  interface GuardCalibration {
    /** p95 of the room's RMS over the calibration, in dBFS. */
    floorDb: number;
    peakDb: number;
    at: string;
    device: string | null;
  }
  interface GuardSettings {
    calibration: GuardCalibration | null;
    marginDb: number;
    minAboveMs: number;
    exitDelayS: 30 | 60 | 120;
    announce: boolean;
    announcePreset: 'serious' | 'firm' | 'fun' | 'custom';
    announceText: string;
    alertModal: boolean;
    alertPreset: 'serious' | 'firm' | 'fun' | 'custom';
    alertTitle: string;
    alertText: string;
    retentionDays: 1 | 7 | 30;
    /** The avatar that watches; null = the active desktop's (doc 152 §21.3). */
    avatarId: string | null;
    screen: boolean;
    effect: 'none' | 'pulse' | 'alarm' | 'scan';
    expression: 'none' | 'anger' | 'surprise' | 'fear' | 'amused';
    siren: boolean;
    lock: boolean;
    entryDelayS: 0 | 15 | 30 | 60;
    video: boolean;
    motionSensitivity: 'low' | 'medium' | 'high';
    videoClipS: 10 | 20 | 30;
    allScreens: boolean;
  }
  interface GuardSendResult { at: string; ok: boolean; error?: string }
  interface GuardState {
    phase: 'disarmed' | 'exit' | 'armed';
    rehearsal: boolean;
    since: string | null;
    exitEndsAt: string | null;
    telegram: 'ready' | 'no-assistant' | 'no-bot' | 'no-home';
    cameraAllowed: boolean;
    lastSend: GuardSendResult | null;
    incidents: number;
    /** A window of the app is making sound: the detector is deaf. */
    appAudible: boolean;
    /** Locked (doc 152 §21.6): only a verified unlock disarms. */
    locked: boolean;
    /** Locked and the microphone lost: still armed, watching without sound (camera, touches). */
    earless: boolean;
    /** Too many wrong codes: no try before this ISO time. */
    unlockBlockedUntil: string | null;
    /** The displays left to right, for the reaction's wave (doc 152 §21.7). */
    screens?: { x: number; width: number }[];
  }
  interface GuardLockInfo {
    codeSet: boolean;
    biometric: 'windows-hello' | 'touch-id' | null;
  }
  /** `data` of guard:unlock: the state in force, and on a wrong code whether it was an intrusion. */
  interface GuardUnlockData {
    state: GuardState;
    intrusion?: boolean;
    waitUntil?: string | null;
  }
  interface GuardIncidentRecord {
    id: string;
    startedAt: number;
    peakDb: number;
    triggers: { atMs: number; peakDb: number; aboveMs: number }[];
    clipMs: number;
    triggerOffsetMs: number;
    photos: number;
    photoNote: string | null;
    rehearsal: boolean;
    keep: boolean;
    send: GuardSendResult | null;
    notSent: 'rehearsal' | 'telegram' | 'ceiling' | 'unlocked' | 'quit' | null;
    /** What opened it; absent on incidents written before doc 152 §21 (= sound). */
    source?: 'sound' | 'motion' | 'touch';
    /** The video clip it carries (doc 152 §21.5), absent when none. */
    video?: 'mp4' | 'webm' | null;
    /** Why a clip sent along was dropped, when it was. */
    videoNote?: 'VIDEO_TOO_LARGE' | 'BAD_VIDEO' | null;
  }
  /** What the renderer reports for one incident (16 kHz mono s16le clip, JPEG photos). */
  interface GuardIncidentInput {
    startedAt: number;
    peakDb: number;
    triggers: { atMs: number; peakDb: number; aboveMs: number }[];
    pcm: Uint8Array;
    triggerOffsetMs: number;
    photos: Uint8Array[];
    photoNote: string | null;
    caption: string;
    /** What opened the incident (doc 152 §21). */
    source: 'sound' | 'motion' | 'touch';
    /** The video clip of the incident, when the camera watched (§21.5). */
    video?: { bytes: Uint8Array; mime: 'video/mp4' | 'video/webm' } | null;
  }

  /** The wake word's switch (doc 165). `enabled` decides whether a microphone
   *  stays open all day. Kept in step by hand with shared/wake/wakeSettingsModel.ts. */
  interface WakeSettingsDTO {
    enabled: boolean;
    /** How the name sounds in words the engine knows; '' = as written. */
    spokenAs: string;
  }
  /** The phrases the engine kept, and the words its vocabulary lacks. */
  interface WakeConfiguredDTO { names: string[]; missing: string[] }
  /** Today's wakes, counted in main (main/ipc/wakeHandlers.ts). Counts only. */
  interface WakeCountsDTO { day: string; wakes: number; confirmed: number; falseWakes: number }
  /** What `wake:get` answers (main/ipc/wakeHandlers.ts WakeStatus). */
  interface WakeStatusDTO {
    settings: WakeSettingsDTO;
    installed: boolean;
    installing: boolean;
    running: boolean;
    /** Null = not configured this session. */
    configured: WakeConfiguredDTO | null;
    name: string;
    locked: boolean;
    /** Held off by the app itself, with its reason (`live-dub`); null when not. */
    held: string | null;
    lastError: string | null;
    today: WakeCountsDTO;
  }
  /** What the engine tells the listener; positions are samples of the stream it was sent. */
  type WakeEngineEventDTO =
    | { kind: 'speech'; on: boolean; at: number }
    | { kind: 'wake'; name: string; start: number; end: number }
    | { kind: 'error'; code: string; detail: string }
    | { kind: 'exited'; detail: string };

  /** What the human decided about the gesture channel. `enabled` is the camera
   *  permission itself, not a preference about one.
   *  Global: named by GestureSettings.tsx (this file is a module — an interface
   *  outside `declare global` is invisible to components). */
  interface GestureSettings {
    enabled: boolean;
    /** Chosen camera `deviceId`, or null for the system default. */
    cameraId: string | null;
    /** Viewports panned per full-frame hand travel. */
    sensitivity: number;
    assignments: GestureAssignments;
    calibration: GesturePinchCalibration | null;
    /** Show the big on/off button on the canvas (it writes `enabled`). */
    quickButton: boolean;
    /** Show the gesture cheat-sheet on the canvas (its cross turns it off). */
    hud: boolean;
    /** How long the hand rests on a pad tile before it opens, in ms. */
    padHoldMs: number;
    /** Dock ids not shown on the gesture pad. */
    padHidden: string[];
    /** Draw the tracked hands over the board, as a pointer. */
    handOverlay: boolean;
    /** Its opacity, 0.1 to 1. */
    handOverlayOpacity: number;
    /** Its size around the wrist, 0.5 to 3. */
    handOverlayScale: number;
    /** Poses the human taught, by action (doc 106 §31). */
    learned: Partial<Record<'pad' | 'close' | 'recenter' | 'desktopNext' | 'desktopPrev', GestureLearnedPose>>;
  }

  /**
   * The cross-encoder's state (doc 84 §13), as Settings must render it.
   *
   * 🚨 THREE facts, never merged — the whole point of this shape. `enabled` is
   * what the human asked for, `installed` is whether the weights exist, and
   * `active` is whether the core is actually re-ranking right now. Collapsing
   * them into one boolean is how a row says "on" over a feature that does
   * nothing, which is the failure this page exists to make impossible.
   *
   * Global: named by CrossRerankSection.tsx — an interface outside
   * `declare global` is invisible to components (paid for twice already).
   * ⚠ Mirrors `main/ipc/crossRerankHandlers.ts`; the two are hand-copied.
   */
  interface CrossRerankStatus {
    enabled: boolean;
    installed: boolean;
    active: boolean;
    installing: boolean;
    modelId: string;
    licence: string;
    /** What the download weighs, so the row can say it BEFORE asking. */
    downloadBytes: number;
    /** What it weighs on disk, or null when absent. Never a stand-in 0. */
    installedBytes: number | null;
  }

  /**
   * The community engine bench (doc 291).
   * ⚠ Mirrors `main/bench/engineBench.ts`; hand-copied.
   */
  interface EngineBenchProgress {
    phase: 'prepare' | 'ingest' | 'query' | 'cleanup';
    done: number;
    total: number;
  }

  interface EngineBenchResult {
    schema: number;
    runner: string;
    dataset: { id: string; version: string; sha256: string };
    startedAt: string;
    finishedAt: string;
    machine: {
      platform: string; osRelease: string; arch: string; cpu: string;
      cpuCores: number | null; ramGb: number | null; gpus: string[]; gpuNote: string | null;
    };
    engine: { server: string; model: string; quant: string | null };
    benches: {
      memory: {
        lines: number; ingestMs: number; ingestLinesPerSec: number; textOnly: number;
        asked: number; hit1: number; hit5: number; mrr: number; semanticUsed: number;
        queryMsMedian: number; queryMsP95: number;
        embed: { provider: string; model: string; passagePrecision: string; queryPrecision: string; passageDevice: string };
        cases: Array<{ id: string; rank: number; ms: number; semantic: boolean }>;
      };
    };
  }

  /**
   * The community bench of the local model (doc 291 §Local model).
   * ⚠ Mirrors `main/bench/localModelBench.ts` and `main/ipc/localModelBenchHandlers.ts`; hand-copied.
   */
  type LocalBenchKey = 'speed' | 'recall' | 'tools';

  interface LocalBenchProgress {
    phase: 'load' | LocalBenchKey | 'cleanup';
    done: number;
    total: number;
    item?: { id: string; ok?: boolean; tokPerSec?: number | null; ttftMs?: number | null; size?: string };
  }

  interface LocalModelBenchStatus {
    /** The text models on disk; `id` goes back in status and run. */
    models: Array<{ id: string; name: string; quant: string | null; active: boolean }>;
    modelId: string | null;
    model: { name: string; quant: string | null; downloaded: boolean } | null;
    loaded: boolean;
    busy: boolean;
    nativeTools: boolean;
  }

  /** One run that ended on this machine (main/bench/localBenchHistory.ts). */
  interface LocalBenchHistoryEntry {
    at: string;
    model: string;
    quant: string | null;
    tokPerSec: number | null;
    ttftMs: number | null;
    recall: { correct: number; asked: number } | null;
    tools: { correct: number; asked: number; mode: 'native' | 'prompted' } | null;
    sentId: string | null;
  }

  interface LocalModelBenchResult {
    schema: number;
    runner: string;
    dataset: { id: string; version: string; sha256: string };
    startedAt: string;
    finishedAt: string;
    machine: EngineBenchResult['machine'];
    engine: { server: string; model: string; quant: string | null };
    benches: {
      speed?: {
        warmupMs: number | null;
        runs: Array<{
          case: string; promptTokens: number | null; outputTokens: number | null; ttftMs: number | null;
          genTokPerSec: number | null; promptTokPerSec: number | null; source: 'server' | 'client';
        }>;
      };
      recall?: {
        asked: number; correct: number; truncatedSuspected: boolean;
        cases: Array<{ id: string; size: string; ok: boolean; ms: number | null; promptTokens: number | null }>;
      };
      tools?: {
        asked: number; correct: number; mode: 'native' | 'prompted';
        cases: Array<{ id: string; ok: boolean; rightTool: boolean; argsOk: boolean; ms: number | null }>;
      };
    };
  }

  /**
   * Where a move to another embedding space stands (doc 160 §5.3).
   * ⚠ Mirrors `main/models/embedSpaceMigration.ts`; hand-copied.
   */
  interface EmbedSpaceMigrationProgress {
    running: boolean;
    target: 'q8' | 'fp32';
    total: number;
    done: number;
    failed: number;
    vaultsDone: number;
    vaultsTotal: number;
    current: string | null;
    startedAt: string | null;
    /** Rows per second, measured. Null until 25 rows are through: no estimate from nothing. */
    rate: number | null;
    outcome: { phase: 'done' | 'stopped' | 'refused'; reason?: string; error?: string } | null;
  }

  /** One of the NPU engine's long jobs (doc 294 §6). */
  type NpuJob = 'install' | 'download' | 'prepare';

  /** One message of a running NPU job; the last one carries `done` (and `error` when it failed). */
  interface NpuProgressEvent {
    job: NpuJob;
    pct: number;
    stage: string;
    received?: number;
    total?: number;
    done?: boolean;
    error?: string;
  }

  /**
   * The Intel NPU engine's Settings card (doc 294).
   * ⚠ Mirrors `main/ipc/npuHandlers.ts`; hand-copied.
   */
  interface NpuStatus {
    platformOk: boolean;
    enabled: boolean;
    pin: string;
    installed: boolean;
    pkgVersion: string | null;
    versionOk: boolean | null;
    devices: string[] | null;
    model: { repo: string; present: boolean; bytes: number; dir: string };
    prepared: { at: string; deviceName: string; loadMs: number; sameAsCpu: boolean } | null;
    inUse: { deviceName: string; pkgVersion: string | null; loadMs: number; cacheHit: boolean; unverified: boolean } | null;
    last: { entryId: string; used: boolean; reason: string | null; detail: string | null; at: string } | null;
    activeModel: string | null;
    activeHasTwin: boolean;
    job: NpuJob | null;
    devOverride: boolean;
  }

  /**
   * The graphics-card encoder and this machine's embedding space (doc 160).
   * ⚠ Mirrors `main/ipc/embedSpaceHandlers.ts`; hand-copied.
   */
  interface EmbedSpaceStatus {
    gpu: { name: string; vramMb: number | null } | null;
    install: { at: string; cudaSource: 'theia-torch' | 'nvidia-wheels'; cudaPins: 'cu124' | 'cu128'; scriptVersion: number } | null;
    files: { card: boolean; cpuFp32: boolean; q8: boolean };
    downloadBytes: number;
    state: { target: 'q8' | 'fp32'; phase: 'idle' | 'migrating' | 'done'; startedAt?: string; finishedAt?: string; legacySpace?: string | null; offerDeclinedAt?: string };
    refusal: { fp32: string | null; q8: string | null };
    /** Null when not asked: counting reads every vault. */
    counts: { fp32: number; q8: number } | null;
    progress: EmbedSpaceMigrationProgress;
    installing: boolean;
    card: { warm: boolean; lastError: string | null };
  }

  /** The card encoder's offer (doc 160 §10.4). ⚠ Mirrors `main/models/embedGpuOffer.ts` CardOffer; hand-copied. */
  interface EmbedSpaceCardOffer {
    reason: 'empty' | 'big';
    gpuName: string;
    rows: number;
    files: number;
    vaultName: string;
    modelBytes: number;
    engineBytesMax: number;
    installed: boolean;
  }

  /** The card question of the phrase matte. ⚠ Mirrors `main/ipc/phraseMatteAsk.ts`; hand-copied. */
  interface PhraseMatteRoomQuestion {
    requestId: string;
    holders: Array<{ id: string; kind: LoadedRuntimeInfo['kind']; detail: string | null; approxBytes: number | null }>;
    freeMb: number | null;
    needMb: number;
  }

  /**
   * The phrase matte (doc 189). ⚠ Mirrors `main/ipc/phraseMatteHandlers.ts`; hand-copied.
   */
  interface PhraseMatteStatus {
    gpu: { name: string; vramMb: number | null } | null;
    /** Whether this card can run it: the install is greyed out when `ok` is false. */
    hardware: { ok: boolean; reason: 'NO_GPU' | 'VRAM_TOO_SMALL' | null; haveMb: number | null; needMb: number };
    install: { at: string; torch: string } | null;
    filesReady: boolean;
    downloadBytes: number;
    /** Bytes a paused download already holds; Install resumes from them. */
    partBytes: number;
    enabled: boolean;
    installing: boolean;
    server: { warm: boolean; busy: boolean; lastError: string | null };
    update: { level: 'proposed' | 'required'; state: 'stale' | 'unknown'; installed: string | null; declared: string } | null;
  }

  /**
   * The retrieval preferences as main receives them — already RESOLVED.
   *
   * 🚨 `focusStrategy` is never 'auto' here: 'auto' is answered by the thinking
   * mode, whose table lives in the renderer. Sending the raw value would force
   * main to keep a second copy of that table, and two copies of one rule is how
   * the chat and the Ask panel come to retrieve differently on one machine.
   *
   * Every field optional: an absent one means nothing readable was mirrored for
   * it, never that the human chose the default.
   *
   * Global: named by retrievalPrefs.ts and useChatSettings.ts — an interface
   * outside `declare global` is invisible to components.
   * ⚠ Mirrors `main/retrieval/retrievalPrefsMirror.ts`; the two are hand-copied.
   */
  interface MirroredRetrievalPrefs {
    topK?: number;
    queryMode?: 'HYBRID' | 'UNIFIED';
    lambda?: number;
    focusStrategy?: 'topk' | 'mmr' | 'phyllotaxis';
    focusK?: number;
  }
}

/**
 * doc 101 §14 — inside `declare global` because the Messages widget and the
 * arrival card name these types (an interface outside it is invisible to them).
 */
declare global {
  /** One entry under a feedback row, as the gate stores it (doc 101 §14). */
  interface FeedbackThreadEntry {
    from: 'founder' | 'author';
    at: string;
    text: string;
    /** Founder entries: the signing wallet and its signature over the words. */
    by?: string;
    sig?: string;
  }

  /** One of the author's conversations, as the app keeps it (doc 101 §14). */
  interface FounderThread {
    id: string;
    /** `conversation` = the founder wrote first (doc 101 §18). */
    kind: 'praise' | 'bug' | 'request' | 'message' | 'conversation';
    /** What the author first sent. Empty on a founder-opened conversation. */
    message: string;
    stars?: number;
    /** What it is about: the person's own line, or the founder's. */
    subject?: string;
    /** Founder-opened only: the founder signed this subject. `false` = never shown as theirs. */
    subjectVerified?: boolean;
    /** `founder` = the founder wrote first. */
    openedBy?: 'founder';
    createdAt: string;
    updatedAt: string;
    entries: Array<{
      from: 'founder' | 'author';
      at: string;
      text: string;
      /**
       * Founder entries only: the signature over these words came from a known
       * founder wallet. `false` = never print "the founder" over it.
       */
      verified?: boolean;
    }>;
    /** Founder entries the author has not opened yet. */
    unread: number;
  }

  /** One announcement from the founder, VERIFIED in main (doc 101 §15). */
  interface FounderBroadcast {
    id: string;
    at: string;
    /** One entry per language; `en` always present. */
    text: Partial<Record<'en' | 'fr' | 'es' | 'de' | 'pt' | 'ru' | 'zh', string>> & { en: string };
    unread: boolean;
  }

  /** What the Messages window and the announcement card read. */
  interface FounderBroadcastsView {
    items: FounderBroadcast[];
    unread: number;
    /** The person turned announcements off on this machine. */
    muted: boolean;
    checkedAt: string | null;
    error: string | null;
  }

  /** Everything the Messages widget and the arrival card read. */
  interface FounderThreadsView {
    /** This install asks the gate: a consented send, or a registered mailbox (doc 101 §18). */
    listening: boolean;
    /** The person turned founder messages off. */
    founderMuted: boolean;
    /** The founder can write first and this install will hear it. */
    canHear: boolean;
    threads: FounderThread[];
    unread: number;
    /** When the gate last answered; null = never. */
    checkedAt: string | null;
    /** The last check failed: the list may be stale, and the screen says so. */
    error: string | null;
  }
}

/** A creator submission as stored on the gate (reviewer view — doc 39 §6). */
interface SubmissionReviewRecord {
  id: string;
  payload: {
    appId: string;
    name: string;
    category: string;
    icon: string;
    description: string;
    repoUrl: string;
    tier: 'free' | 'premium';
    wallet: string;
    submittedAt: string;
  };
  status: 'pending' | 'approved' | 'rejected' | 'published' | 'changes_requested';
  note?: string;
  receivedAt: string;
  decidedAt?: string;
  /** Host-side enrichment: the submitter's public alias from the registry. */
  developerAlias?: string;
  /** Host-side enrichment (reviewList only, doc 62 §15): the cartridge's icon from its local install. */
  localIconUrl?: string;
  /** The cartridge is installed or linked here, so `catalog:publish` can read its manifest. */
  installedLocally?: boolean;
  localVersion?: string;
  localPermissions?: string[];
  /** Read from `mnemo-plugin.json` at repo HEAD, approved free records only. Absent = not read. */
  repoVersion?: string;
  repoPermissions?: string[];
  /** Signed by this install's sovereign wallet. Absent = no signer to compare with. */
  mine?: boolean;
}

declare global {
/** [RECLASSIFY] Where a background repo sort is (doc 204 §12); mirrors main/repoTriage/reclassifyJobs. */
interface ReclassifyJobStatus {
  vaultId: string;
  vaultName: string;
  state: 'waiting' | 'running' | 'paused' | 'done' | 'error';
  phase: 'git' | 'files';
  gitDone: number;
  gitTotal: number;
  filesDone: number;
  filesTotal: number;
  error?: string;
}
/** [REPO-TRIAGE] One group of a repo's files (doc 204 §3.2). */
interface RepoFolderGroup {
  files: number;
  /** Files DocWatch reads. */
  readableFiles: number;
  /** The readable extensions present, sorted: the split target's list. */
  extensions: string[];
}
/** [REPO-TRIAGE] What `vault.analyzeRepoFolder` answers; mirrors main/repoTriage/analyzeRepo. */
interface RepoFolderAnalysis {
  isRepo: boolean;
  repoRoot: string | null;
  isRepoRoot: boolean;
  name: string;
  docs: RepoFolderGroup;
  code: Array<RepoFolderGroup & { language: string }>;
  config: RepoFolderGroup;
  /** Null when it could not be read: absent, never 0. */
  commits: number | null;
  totalFiles: number;
  truncated: boolean;
}

/**
 * [DOC-65-F1] Outcome of the vault-slug dry run. Structural only — the human
 * reads the accompanying `report` string; this is for a UI that counts things.
 *
 * ⚠️ Inside `declare global` because this file is a module: the first component
 * to use it (`VaultSlugSection`, 2026-09-19) could not see it. The fourth time
 * this exact trap has been paid for in this file.
 */
/** Doc 219: which EcoFlow cloud the account lives on. */
type EcoflowRegion = 'eu' | 'us' | 'global';
type EcoflowModelId = 'delta2' | 'delta2max' | 'river2pro';
type EcoflowCommandId = 'acOut' | 'dcOut' | 'carOut' | 'maxChargeSoc' | 'minDischargeSoc';
type EcoflowControl = { kind: 'switch' } | { kind: 'percent'; min: number; max: number };
interface EcoflowKeyState {
  present: boolean;
  region: EcoflowRegion | null;
  savedAt: number | null;
  seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable';
}
interface EcoflowDeviceInfo {
  sn: string;
  name: string;
  productName: string | null;
  /** null = EcoFlow did not say. */
  online: boolean | null;
  /** null = read-only (no documented command set for this model). */
  model: EcoflowModelId | null;
}
interface EcoflowReading {
  sn: string;
  model: EcoflowModelId | null;
  /** Each null when the device did not give it: never drawn as 0. */
  headline: { soc: number | null; inWatts: number | null; outWatts: number | null; remainMin: number | null };
  controls: Partial<Record<EcoflowCommandId, EcoflowControl>>;
  current: Partial<Record<EcoflowCommandId, number | null>>;
  quotas: Record<string, unknown>;
  readAt: number;
}
interface EcoflowCommandOutcome {
  /** The device's word after the command, re-read 2 s later. */
  verdict: 'applied' | 'not_applied' | 'unknown' | 'side_effect';
  observed: number | null;
  expected: number;
}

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
  otherBlockers?: string[];
}

/**
 * [DOC-67-§6] What one database still shared by several vaults holds, read-only.
 * `rows` counts the chronicles by the vault each one names (a label the writer
 * filled, not a proof of ownership); `otherRows` are counted, never attributed.
 * `emptied`: written to, then emptied — no row left, and not split automatically.
 */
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
}

/**
 * Carrier passphrase state (doc 65 §5.3). Holds no secret, deliberately: the
 * carrier key, the KDF salt and the verifier never leave the main process.
 */
declare global {
/**
 * One snapshot of an app update coming down (main/autoUpdate.ts). Every
 * "unknown" leg is a null, never a zero: a bar parked at 0 % claims a
 * measurement nobody made.
 *
 * Global: UpdateDownloadCard names it (this file is a module, so an interface
 * outside `declare global` is invisible to components).
 */
interface UpdateDownload {
  version: string;
  phase: 'downloading' | 'downloaded' | 'failed';
  /** 0-100, or null when the feed gave no usable total → indeterminate bar. */
  pct: number | null;
  transferred: number;
  total: number | null;
  bytesPerSecond: number | null;
  /** Seconds left — only when BOTH a total and a rate are known. */
  etaSeconds: number | null;
  /** On 'failed': the install refuses our signature, which no retry fixes. */
  blocked?: boolean;
}

/**
 * Which releases this install is offered (doc 91 §10). A beta is a version
 * published before it is given to everyone; the choice is a file in userData,
 * read by main at boot. Global for the same reason as UpdateDownload.
 */
interface UpdateChannelStatus {
  channel: 'stable' | 'beta';
  /** False when this build never checks for updates (dev, a Linux deb install). */
  active: boolean;
}

/** What a manual "check now" found (main/autoUpdate.ts ManualCheckResult). */
type UpdateCheckNowResult =
  | { status: 'inactive' }
  | { status: 'downloading'; version: string }
  | { status: 'upToDate'; version: string }
  | { status: 'available'; version: string }
  | { status: 'error'; error: string };
}

/**
 * A local model held in RAM/VRAM right now (main/models/runtimeRegistry).
 * `approxBytes` = weights size on disk when we can stat it, null when unknown.
 */
interface LoadedRuntimeInfo {
  id: string;
  kind: 'llm' | 'embed' | 'embed-gpu' | 'phrase-matte' | 'wake' | 'stt-local' | 'stt-gpu' | 'tts-neural' | 'ocr' | 'img' | 'img-rmbg' | 'img-forge' | 'crosscheck' | 'rerank';
  detail: string | null;
  busy: boolean;
  approxBytes: number | null;
  device: string | null;
}

/**
 * A call to a remote model, in flight or ended a few seconds ago
 * (main/models/cloud/callMeter). It holds no memory here: it is listed beside
 * the engines, never among them.
 */
interface CloudCallInfo {
  provider: string;
  model: string;
  route: 'byok' | 'sponsored' | 'local' | 'selfhosted';
  /** Null while the call is in flight. */
  endedAt: number | null;
}

/**
 * A reclaimable directory (main/storage/diskUsage). `tier` is the CONSEQUENCE
 * of deleting it, not its size. Absolute paths stay main-side.
 */
interface PurgeTargetInfo {
  id: string;
  tier: 'safe' | 'redownload' | 'reinstall';
  bytes: number | null;
  needsRuntimeStop: boolean;
}

declare global {
/** Why a vault stayed home rather than travelling on the cartridge. */
type CartridgeSkipReason = 'NO_SLUG' | 'DB_MISSING' | 'DB_UNREADABLE';

/**
 * Why one `config/…` entry on a cartridge was not written onto this machine.
 *
 * Three reasons, three sentences — folded into one they would read as "some
 * settings did not come across", which is what hides a hostile drive behind
 * an ordinary one.
 */
interface CartridgeConfigRefusal {
  file: string;
  why: 'not-a-plain-name' | 'secret' | 'would-strand-secrets';
}

/** What a cartridge would carry, sized, before a byte is written. */
interface CartridgePlanDTO {
  vaults: { slug: string; displayName: string; bytes: number }[];
  /** Never silently dropped: every vault left out, with its reason. */
  skipped: { displayName: string; reason: CartridgeSkipReason }[];
  configFiles: number;
  totalBytes: number;
  /**
   * Whether the memory on the drive will be SQLCipher-encrypted.
   *
   * 🚨 MEASURED from the header bytes of the databases that will actually
   * travel, never from a key file existing: encryption is armed before the
   * migration sweep rewrites anything, and the sweep can report
   * MIGRATION_INCOMPLETE with the key already in place.
   */
  encrypted: boolean;
  /**
   * The vaults that will travel in CLEARTEXT, named.
   *
   * 🎭 Empty with `encrypted: false` is a cartridge carrying no vault at all —
   * nothing in the clear, and nothing encrypted either.
   */
  plaintextVaults: string[];
}

/** The reader's verdict. `ok: true` with `signer: null` means UNSIGNED, which
 *  is a state and not a failure. */
type CartridgeVerdictDTO =
  | { ok: true; signer: string | null }
  | { ok: false; reason: 'FORMAT_NEWER'; format: number }
  | { ok: false; reason: 'MANIFEST_UNREADABLE' }
  | { ok: false; reason: 'DIGEST_MISMATCH' }
  | { ok: false; reason: 'FILE_MISSING'; file: string }
  | { ok: false; reason: 'FILE_CHANGED'; file: string }
  | { ok: false; reason: 'SIGNATURE_MISMATCH'; wallet: string };

interface CartridgeInspectionDTO {
  root: string;
  verdict: CartridgeVerdictDTO;
  /** The last mount that was never closed — doc 66 §6's dirty flag. */
  unclean: { host: string; at: string } | null;
  signature: { wallet: string } | null;
  signatureChecked: boolean;
  createdAt: string | null;
  appVersion: string | null;
  hostId: string | null;
  secrets: 'none' | 'credits' | 'keys' | null;
  vaults: { slug: string; displayName: string; bytes: number }[];
}
}

interface CarrierStatus {
  /** Whether this carrier seals its secrets with a passphrase at all. */
  passphraseSet: boolean;
  /** Whether the session currently holds the carrier key. */
  unlocked: boolean;
  /** Whether this host can unlock without asking (machine.key is present). */
  machineTrusted: boolean;
  /** False ⇒ this host can never stay silent; it asks every boot. */
  osKeystoreAvailable: boolean;
}

/** One managed Hermes install job (doc 123 §4 lot 0), as main reports it.
 *  Mirrors main/hermes/hermesManagedInstall.ts `ManagedInstallState`. */
interface HermesManagedInstallState {
  running: boolean;
  stage: 'python' | 'download' | 'verify' | 'extract' | 'venv' | 'deps' | 'config' | 'check' | 'done' | null;
  /** Measured fraction of the current stage; null = nothing measured it. */
  pct: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** Last run's failure; null while running or on success. */
  error: string | null;
  cancelled: boolean;
  output: string[];
  /** What the marker proves is installed, or null. */
  installed: { tag: string; version: string; installedAt: string; versionLine: string } | null;
  /** What config.yaml launches the memory server with (read back), or null = no memory wired. */
  memory: { command: string; args: string[] } | null;
  home: string;
  pin: { tag: string; version: string; bytes: number };
}

/** Settings › Intelligence, « Local model for agents » (doc 266). Mirrors main's `LocalAgentsStatus`. */
interface LocalAgentsStatusView {
  enabled: boolean;
  running: boolean;
  model: string | null;
  baseUrl: string;
  modelId: string;
  models: Array<{ id: string; name: string; cannotAct: 'not-server-engine' | 'context-too-small' | null }>;
  localCallsToday: number;
  dailyLocalCallCap: number;
}

/** Settings › Models, « Corrections ». Mirrors main's `CorrectionsState` (ipc/correctionHandlers). */
interface CorrectionsStateView {
  entries: Array<{
    id: string;
    at: string;
    rule: string;
    rejected: string | null;
    corrected: string | null;
    model: string | null;
    active: boolean;
    /** This rule reaches the local brain's prompt now. */
    injected: boolean;
    /** Why an ACTIVE rule is not sent: the same rule is newer, or it is past the limit. */
    notSent: 'duplicate' | 'limit' | null;
  }>;
  maxInjected: number;
  maxRuleChars: number;
  /** The assistant's brain is a local model now (the rules only go to a local brain). */
  brainIsLocal: boolean;
}

/** The remote agents door (doc 167), as main reports it.
 *  Mirrors main/remoteAgents/remoteDoorHost.ts `RemoteAgentsStatus`. */
interface RemoteAgentsStatusView {
  door: 'off' | 'starting' | 'on' | 'failed';
  error: string | null;
  tunnel: {
    phase: 'off' | 'checking' | 'not-installed' | 'not-running' | 'needs-login' | 'funnel-present' | 'needs-enable' | 'starting' | 'open' | 'failed';
    /** What the tunnel publishes or is about to: the internet (Funnel) or the tailnet (Serve); null when off (doc 167 §17). */
    reach: 'public' | 'tailnet' | null;
    url: string | null;
    enableUrl: string | null;
    error: string | null;
  };
  /** Only when the door is on and the tunnel printed its public URL. */
  mcpUrl: string | null;
  writeVault: string;
  /** Whether the write vault exists on this machine; null = not read yet. */
  writeVaultExists: boolean | null;
  readVaults: string[];
  groups: string[];
  /** The agents with a setting of their own, by client id (doc 167 §12); the others follow the default. */
  agents: Record<string, { groups: string[]; readVaults: string[] }>;
  /** Whether the door reopens when the app starts (doc 167 §14). */
  openAtStart: boolean;
  /** This run's door was opened by the start, not by a click. */
  openedAtStart: boolean;
  /** Who reaches the door, as chosen (doc 167 §17); `tunnel.reach` is what is published now. */
  reach: 'public' | 'tailnet';
  /** What a box ticked later does to agents already approved: given to all, or asked again (doc 167 §10). */
  consentMode: 'global' | 'perAgent';
  clients: Array<{ clientId: string; clientName: string | null }>;
  lastCall: RemoteAgentsCallView | null;
  /** The last calls, newest first, refused ones included. */
  journal: RemoteAgentsCallView[];
  pendingConsents: number;
}

/** One call of a remote agent: answered by the memory, refused by the door, or failed in the memory. */
interface RemoteAgentsCallView {
  tool: string;
  outcome: 'answered' | 'refused' | 'error';
  at: string;
  clientId: string | null;
}

/** One managed herdr install job (doc 133 lot 1b), as main reports it.
 *  Mirrors main/herdr/herdrManagedInstall.ts `HerdrInstallState`. */
/** Mirrors `RegistryKeyState` in main/marks/registryKeyStore.ts. Never the key. */
interface MarksKeyState {
  registry: string;
  present: boolean;
  savedAt: number | null;
  seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable';
  unreadable: boolean;
}

/** Mirrors `RegisterState` in main/marks/registerMirror.ts. */
interface MarksRegisterState {
  registry: string;
  phase: 'idle' | 'planning' | 'downloading' | 'indexing';
  startedAt: number | null;
  done: number | null;
  total: number | null;
  error: string | null;
  installed: { asOf: string; dataDate: string | null; sourceLastModified: string | null; counts: Record<string, number> | null; sizeBytes: number | null } | null;
  unreadable: string | null;
}

/** Mirrors `VerifyResult` in main/marks/usptoOdp.ts. */
type MarksVerifyResult =
  | { state: 'ok'; at: number; products: Record<string, { state: 'ok'; listing: { product: string; files: number; bytes: number | null; bytesPartial: boolean; newest: { name: string; bytes: number | null; date: string | null } | null }; shape?: string[] } | { state: 'missing'; status: number }>; catalog: { id: string; title: string | null }[] | null }
  | { state: 'refused'; at: number; status: number }
  | { state: 'unreachable'; at: number; why: string }
  | { state: 'unexpected'; at: number; status: number; sample: string };

/** Mirrors `MirrorState` in main/vulns/osvMirror.ts. */
interface OsvMirrorState {
  ecosystem: string;
  phase: 'idle' | 'downloading' | 'building' | 'updating';
  startedAt: number | null;
  done: number | null;
  total: number | null;
  error: string | null;
  last: { kind: 'built' | 'updated' | 'upToDate'; count: number; at: string } | null;
  installed: { records: number; asOf: string; newestModified: string; sizeBytes: number | null } | null;
  unreadable: string | null;
}

interface HerdrManagedInstallState {
  running: boolean;
  stage: 'download' | 'verify' | 'place' | 'check' | 'done' | null;
  /** Measured fraction of the download; null = nothing counted. */
  pct: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** Last run's failure code; null while running or on success. */
  error: string | null;
  cancelled: boolean;
  installed: { tag: string; version: string; installedAt: string; versionLine: string } | null;
  exe: string | null;
  /** null = herdr publishes no build for this machine. */
  asset: { name: string; bytes: number } | null;
  pin: { tag: string; version: string };
}

/** Which web search engine Hermes will call. Mirrors
 *  main/hermes/hermesSearchEngine.ts `SearchEngineStatus`. */
interface HermesSearchEngineStatus {
  engine: string | null;
  source: 'config' | 'env' | 'package' | null;
  ddgsInstalled: boolean;
  braveKey: boolean;
}

/** One nightly watch (a Hermes cron job). Mirrors main/hermes/hermesWatches.ts `WatchView`. */
interface HermesWatchView {
  id: string;
  name: string;
  prompt: string;
  schedule: string;
  state: string;
  enabled: boolean;
  deliver: string | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  narrowed: boolean;
  reports: Array<{ file: string; at: string; bytes: number }>;
  /** tokens null = not measured, never 0. */
  runs: Array<{ startedAt: string; endedAt: string | null; tokens: number | null; calls: number }>;
}

type HermesWatchAct =
  | { op: 'create'; topic: string; hour: number; deliver: 'local' | 'telegram' }
  | { op: 'remove' | 'pause' | 'resume' | 'run'; id: string }
  | { op: 'keepAwake'; on: boolean };

/** One Hermes task (doc 123 lot 1), as main follows it. Mirrors
 *  main/hermes/hermesRuns.ts `RunView`. */
interface HermesRunView {
  runId: string;
  input: string;
  status: 'queued' | 'running' | 'waiting_for_approval' | 'stopping' | 'completed' | 'failed' | 'cancelled' | 'unknown';
  startedAt: string;
  lastEventAt: string;
  /** The gated action the run is parked on, or null. */
  approval: {
    requestId: string | null;
    /** Redacted by the gateway before it hit the wire. */
    command: string | null;
    description: string | null;
    choices: Array<'once' | 'session' | 'always' | 'deny'>;
    smartDenied: boolean;
    receivedAt: string;
  } | null;
  /** Hermes' `approvals.timeout`, seconds — its clock, the card counts from receivedAt. */
  approvalTimeoutSec: number;
  output: string;
  error: string | null;
  log: string[];
  stream: 'live' | 'ended' | 'lost';
  /**
   * Why each flagged command Hermes' guardian approved WITHOUT asking ran —
   * Hermes' own words. Optional: a main from before 2026-09-26 sends none, and
   * absent is « not known », never « none ».
   */
  autoApproved?: string[];
}

/** A site folder as a cartridge sees it (doc 145): never its path. */
interface SiteFolderDTO {
  id: string;
  name: string;
  addedAt: string;
  missing: boolean;
}

/** The hosting token's state. 🚨 Never the token. */
interface SiteTokenStateDTO {
  present: boolean;
  savedAt: number | null;
  seal: string;
}

/** The Google sign-in as main reports it (A6, doc 151 §5): never a token or the client secret. */
interface GoogleConnectionStatusDTO {
  connected: boolean;
  /** A client is available: the person's own, or the one the app ships with (doc 212). */
  hasClient: boolean;
  /** Whose client a connect would use. Null or absent when there is none. Never the id. */
  clientSource?: 'own' | 'builtin' | null;
  email?: string;
  scopes?: string[];
}

/** One public video a YouTube search found (doc 151). */
interface YoutubeSearchHitDTO {
  id: string;
  title: string;
  channel: string;
  thumbnail: string | null;
  live: boolean;
  publishedAt: string | null;
}

interface YoutubeCommentLineDTO {
  id: string;
  author: string;
  text: string;
  publishedAt: string | null;
  likes: number | null;
}

/** A comment thread on the person's channel, with its replies. */
interface YoutubeCommentThreadDTO extends YoutubeCommentLineDTO {
  videoId: string;
  canReply: boolean;
  replyCount: number | null;
  replies: YoutubeCommentLineDTO[];
}

/** An upload job: `confirmed` is what Google said it holds; `privacy` is what YouTube ANSWERED. */
interface YoutubeUploadStatusDTO {
  jobId: string;
  name: string;
  state: 'starting' | 'uploading' | 'done' | 'failed' | 'cancelled';
  confirmed: number;
  total: number;
  startedAt: number;
  videoId?: string;
  privacy?: string;
  error?: string;
}

/** A Veo clip job as the video runner reports it. */
interface VideoJobDTO {
  id: string;
  state: 'running' | 'done' | 'failed';
  model: string;
  durationSeconds: number;
  aspectRatio: string;
  hasEndImage: boolean;
  gateJobId: string;
  startedAt: number;
  endedAt: number | null;
  reservedUsdMicro: number | null;
  billedUsdMicro: number | null;
  path: string | null;
  bytes: number | null;
  error?: string | null;
}

/** What the screen may know about the HIBP key (doc 141). Never the key. */
interface HibpKeyStateDTO {
  present: boolean;
  /** Epoch ms, or null when unknown / absent. */
  savedAt: number | null;
  seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable';
}

/** What the screen may know about the Apify key (doc 198 §16). Never the key. */
interface ApifyKeyStateDTO {
  present: boolean;
  /** Epoch ms, or null when unknown / absent. */
  savedAt: number | null;
  seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable';
}

/** One KiCad project a cartridge was given (doc 218 §5): its name, never its path. */
interface KicadProjectDTO {
  id: string;
  name: string;
  addedAt: string;
  hasBoard: boolean;
  hasSchematic: boolean;
  missing: boolean;
}

/** One open TED notice, the subset the tenders door returns (doc 254 lot 1). */
interface TedNoticeDTO {
  id: string;
  title: string;
  buyer: string;
  city?: string;
  country?: string;
  natures: string[];
  procedure?: string;
  deadline?: string;
  published?: string;
  places: string[];
  documents: string[];
  noticeUrl: string;
  pdfUrl: string;
}

/** One Google Maps place, the subset the places door returns (doc 198 §16). */
interface PlaceFoundDTO {
  title: string;
  website?: string;
  phone?: string;
  address?: string;
  mapsUrl?: string;
  rating?: number;
  category?: string;
}

/** Live Mnemosyne Cloud credit balance for the current sovereign wallet. */
interface CreditBalanceInfo {
  wallet: string;
  status: 'active' | 'suspended';
  grantedUsdMicro: number;
  usedUsdMicro: number;
}

/** One model a credit call may be served by, priced AS BILLED (USD). */
interface CreditPriceModel {
  model: string;
  inputPerMTokUsd: number;
  outputPerMTokUsd: number;
}

/** A company that can answer a credit call (a "door" on the gate). */
interface CreditPriceProvider {
  door: string;
  company: string;
  country: string;
  /** Open on the gate right now. */
  open: boolean;
  /** Used for an app that never chose its providers. */
  usedByDefault: boolean;
  /** Text only: no tools, no images through this provider. */
  textOnly: boolean;
  models: CreditPriceModel[];
}

/** The gate's public price list (GET /api/credits/prices). */
interface CreditPriceList {
  asOf: string;
  currency: 'USD';
  markup: number;
  providers: CreditPriceProvider[];
  images: Array<{ model: string; perImageUsd: number }>;
  imagesAvailable: boolean;
}

/** One buyable credit pack, with the checkout link main built for this wallet. */
interface CreditPackOffer {
  id: string;
  usdMicro: number;
  url: string;
  /** The licence only: cloud credit added at payment, as the gate announces it. */
  bonusCreditUsdMicro?: number;
}

/** What the wallet's "Add credit" chooser may offer, as the gate sees it. */
interface CreditPurchaseOptions {
  enabled: boolean;
  packs: CreditPackOffer[];
  /** The Engramm license, when the gate is selling it. Null hides the button. */
  license: CreditPackOffer | null;
}

/**
 * How a watch target's body is read. Closed set on purpose: accepting a
 * cartridge-supplied pattern would put a ReDoS surface in the main process.
 */
/**
 * `atom` / `json` / `hash` answer "is there anything NEW?" by identity.
 * `value` answers "what does it read now?" — the one a sensor needs, since a
 * temperature moving from 19 to 21 keeps the same id (doc 94 §11).
 */
type WatchExtractMode = 'atom' | 'json' | 'hash' | 'value';

interface WatchTargetSpec {
  /** https, or plain http when `lan` is true. */
  url: string;
  spec: {
    mode: WatchExtractMode;
    /** json/value mode: dot-path to the item array, e.g. "hits". */
    arrayPath?: string;
    /** json/value mode: dot-path to each item's id, e.g. "entity_id". */
    idField?: string;
    /** Optional human label, used in the notification body. */
    labelField?: string;
    /** value mode: dot-path to the reading, e.g. "state". An item without one is DROPPED, never read as 0. */
    valueField?: string;
    /** value mode: dot-path to the reading's unit, e.g. "attributes.unit_of_measurement". */
    unitField?: string;
    /**
     * value mode: quantisation step for numeric readings, e.g. 0.5. Absent
     * means every distinct reading counts as a change. Quantisation, not a
     * deadband: a reading oscillating across a bucket boundary still flips.
     */
    step?: number;
  };
  /** Shown as the source in notifications and inbox rows. */
  label?: string;
  /**
   * This target is a device on the user's OWN network. Declared rather than
   * inferred from the scheme, since a local box behind a certificate is https
   * and still local. Requires the `net:lan` permission AND a standing grant for
   * that `host:port`; both are re-checked on every pass, so revoking really
   * stops the polling.
   */
  lan?: boolean;
}

interface WatchInboxItem {
  id: string;
  label?: string;
  source: string;
  at: string;
  /** value mode: the reading as the source wrote it, including non-numeric ones ("open", "home"). */
  state?: string;
  /** value mode: the reading as a number, present ONLY when it really is one. Absent means not measured. */
  value?: number;
  /** value mode: the unit, when the source declared one. */
  unit?: string;
}

interface WatchStatus {
  registered: boolean;
  targets: number;
  intervalMin: number;
  lastRunAt: string | null;
  /** The last run's failure, kept so the cartridge can say WHY nothing came. */
  lastError: string | null;
  unread: number;
  /** When a throttled source of this watch will be asked again (ISO); null when none is. */
  retryAt?: string | null;
}

/** What GitHub Watch shows (doc 193); the shape lives with the reader in main. */
type GithubWatchSnapshot = import('../../../shared/types/github/githubWatch').GithubWatchSnapshot;
type EgressScreenReadT = import('../../../shared/types/net/egressScreenTypes').EgressScreenRead;
type EgressModesT = import('../../../shared/types/net/egressScreenTypes').EgressModes;
type EgressKeptBodyT = import('../../../shared/types/net/egressScreenTypes').KeptBody;
type GithubWatchDetail = import('../../../shared/types/github/githubWatch').ItemDetail;
/** A review of the review door (doc 196), as main stores it. */
type ReviewRecord = import('../../../shared/types/review/reviewStore').Review;
/** The My Day screen (doc 282); the shapes live with its store in main. */
type MyDayStateT = import('../../../shared/myDay/myDayTypes').MyDayState;
type MyDayModuleT = import('../../../shared/myDay/myDayTypes').MyDayModule;
type MyDaySettingsT = import('../../../shared/myDay/myDayTypes').MyDaySettings;
type FrozenDayT = import('../../../shared/myDay/myDayTypes').FrozenDay;
type FeedSourceT = import('../../../shared/types/feeds/feedTypes').FeedSource;
type FeedFormatT = import('../../../shared/types/feeds/feedParse').FeedFormat;
type FeedsViewT = Pick<import('../../../shared/types/feeds/feedTypes').FeedState, 'sources' | 'items' | 'status' | 'intervalMin'>;
type PhoneBoxOverview = import('../../../shared/types/phonebox/phoneboxOverview').PhoneBoxOverview;
/** What a creation job is doing now, and its events (doc 270 §5.3); the shapes live with the hub in main. */
type CreationLiveSnapshot = import('../../../shared/types/creation/creationLive').LiveSnapshot;
type CreationLiveEvent = import('../../../shared/types/creation/creationLive').LiveEvent;
type CreationModelLine = import('../../../shared/types/ipc/creationHandlers').CreationModelLine;
type CreationListingLine = import('../../../shared/types/creation/creationStore').CreationListing;
type CreationBriefTurn = import('../../../shared/types/creation/creationBrief').BriefTurn;
type CreationBriefReply = import('../../../shared/types/creation/creationBrief').BriefReply;
type ReviewTranscriptAnswer = import('../../../shared/types/ipc/reviewHandlers').TranscriptAnswer;
type EncodeJobRecord = import('../../../shared/types/encodeQueue/encodeQueue').EncodeJob;
type VideoNoteEnv = import('../../../shared/types/noteFilm/noteFilmService').NoteFilmEnv;
type VideoNoteSourceView = import('../../../shared/types/noteFilm/noteFilmService').SourceView;
type VideoNoteJob = import('../../../shared/types/noteFilm/noteFilmService').NoteFilmJob;
type VideoNoteScript = import('../../../shared/noteFilm/noteFilmFormat').NoteFilmScript;
type VideoNoteSource = import('../../../shared/types/noteFilm/noteFilmSource').NoteFilmSourceRequest;
type ReviewVerdict = import('../../../shared/types/review/reviewStore').ReviewVerdict;
type ReviewBotView = import('../../../shared/types/review/reviewBotStore').ReviewBotState;
type PublishKeysView = import('../../../shared/types/review/publishKeys').PublishKeysState;
/** A film project of the Films window (doc 200), and where its pieces stand. */
type FilmProjectRecord = import('../../../shared/types/filmProject/filmProjectStore').FilmProject;
type FilmProjectListRow = import('../../../shared/filmProject/filmStatus').FilmProjectRow;
type FilmStatusView = import('../../../shared/filmProject/filmStatus').FilmStatus;
type UnlinkedFilmReview = import('../../../shared/types/filmProject/filmProjectData').UnlinkedReview;
type SeriesRecord = import('../../../shared/types/series/seriesStore').SeriesForPanel;
type SeriesSummaryRecord = import('../../../shared/types/series/seriesStore').SeriesSummary;
/** Screen captures (doc 220): the record, a folder, an agent offered, what the veil reads. */
type CaptureItemRecord = import('../../../shared/types/captures/captureStore').CaptureRecord;
type CaptureFolderRecord = import('../../../shared/types/captures/captureStore').FolderSummary;
type CapturePatchRequest = import('../../../shared/types/captures/captureStore').CapturePatch;
type CaptureAgentOffer = import('../../../shared/types/captures/captureAgents').OfferedAgent;
type CaptureSnapshotRecord = import('../../../shared/types/captures/captureSession').CaptureSnapshot;
type CaptureFinishRequest = import('../../../shared/types/captures/captureSession').FinishInput & { again?: boolean };
type CaptureRewindState = import('../../../shared/types/captures/rewindHost').RewindState;
type DubJobRecord = import('../../../shared/types/dub/dubJob').DubJobState;
type DubRequestRecord = import('../../../shared/types/dub/dubJob').DubRequest;
type DubSummaryRecord = import('../../../shared/types/dub/dubJob').DubSummary;
type DubStatusRecord = import('../../../shared/types/ipc/dubHandlers').DubStatus;

/** One input a declarative skill collects before running. */
interface SkillInput {
  key: string;
  label: string;
  type: 'string';
  required?: boolean;
  default?: string;
}

/** One step of a declarative skill's pipeline (fetch_url | synthesize | write_note). */
interface SkillStep {
  type: 'fetch_url' | 'synthesize' | 'write_note';
  as?: string;
  url?: string;
  prompt?: string;
  system?: string;
  vaultId?: string;
  subdir?: string;
  filename?: string;
  content?: string;
}

/** A user-authored, persisted declarative skill (pipeline of steps). */
interface DeclarativeSkill {
  id: string;
  title: string;
  description: string;
  inputs: SkillInput[];
  steps: SkillStep[];
  createdAt?: string;
  updatedAt?: string;
}

/** Global activity event for the TitleBar indicator (download, embed, dream, sync, infer) */
interface ActivityEvent {
  type: 'embed' | 'dream' | 'sync' | 'download' | 'infer' | 'encode';
  label: string;
  progress?: number;
  speed?: string;
  /** Where a long job is; the label names the job (main/ipc/activityBus). */
  stage?: string;
  done?: boolean;
}

/** Node in the neural topology graph (3D canvas) */
interface TopologyNode {
  /** Unique on the map (not the chronicle id: that one repeats across vaults). */
  id: number;
  /** The chronicle's id in its vault — what getNodeContent reads, with vaultId. */
  chronicleId: number;
  label: string;
  spineType: string;
  vectorDim: 'local' | 'cloud' | 'dual' | 'none';
  vaultId: string;
  vaultName: string;
}

/** Edge/link between two topology nodes with cosine similarity weight */
interface TopologyLink {
  source: number;
  target: number;
  weight: number;
  interVault: boolean;
}

// ── MnemoAPI — complete preload surface ──────────────────────────────────────

/**
 * MnemoAPI — Complete typed surface for the Electron preload bridge.
 *
 * Every method maps 1:1 to an IPC channel in `preload/index.ts`.
 * Keep this in sync with the preload when adding new channels.
 *
 * @see {@link file://./../../preload/index.ts} for the preload implementation
 */

/** Runtime version info returned by version:get */
interface VersionInfo {
  app: string;
  core: string;
  electron: string;
  node: string;
  chrome: string;
  platform: string;
  arch: string;
}

// ── Synaptic P2P (main/ipc/p2pHandlers.ts, main/network/p2p-bridge.ts) ──────
// Inside `declare global` for the same reason as the blocks below (doc 91 §7).
declare global {

/** Data on success, a NAMED reason otherwise (a missing bridge says why). */
type P2PResult<T> = { success: true; data: T } | { success: false; error: string };

type P2PMachineRole = 'images' | 'transcription' | 'voice' | 'watch' | 'agents';

/** One task this machine handed to another (doc 133 lot 6). */
interface P2PMachineTask {
  id: string; machineId: string; machineLabel: string; kind: 'image.generate'; prompt: string; aspectRatio?: string;
  state: 'waiting' | 'sent' | 'running' | 'fetching' | 'done' | 'failed';
  createdAt: string; since: string; error?: string; file?: string; resent?: number;
}

/** The human's own machines, as main answers `p2p:machines` (doc 133 lot 5). */
interface P2PMachinesView {
  wallet: string | null;
  roles: P2PMachineRole[];
  /** `notPaired`: the machine answers but removed this one while it was away. */
  machines: Array<{ id: string; label: string; peerId: string; wallet: string; pairedAt: string; online: boolean; roles: P2PMachineRole[] | null; notPaired: boolean; agentsControl: boolean }>;
  tasks: P2PMachineTask[];
  incoming: Array<{ id: string; peerId: string; label: string; code: string; expiresAt: number }>;
  outgoing: Array<{ id: string; peerId: string; label: string; code: string; expiresAt: number }>;
}

type P2PNodeStatus = 'OFFLINE' | 'BOOTING' | 'ONLINE' | 'SHUTTING_DOWN';

interface P2PStatus {
  status: P2PNodeStatus;
  /** This install's PeerId — known while OFFLINE, it is derived from the sealed key. */
  peerId: string;
  /** The sovereign wallet — the P2P identity IS the Base address (boot mints it when absent). null only if boot could not. */
  walletAddress: string | null;
  identitySeal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable';
  /** Empty while OFFLINE. */
  listenAddresses: string[];
  connectedPeers: string[];
  /** Peers whose wallet was PROVEN on the wire — the only ones that can query. */
  authenticatedPeers: string[];
  trustedPeers: number;
  /** Entries of the peers file that could not be read — dropped, and said. */
  peersDropped: number;
  /** Where an unreadable peers file was moved, or null. */
  peersQuarantined: string | null;
  publicSpineReady: boolean;
  /** Distinct vaults granted to at least one peer (doc 107 lot 1). */
  sharedVaults: number;
  /** Grants of the shares file that could not be read — dropped, and said. */
  sharesDropped: number;
  sharesQuarantined: string | null;
  blocklistWords: number;
  /** Chronicles the outbound guard held back since this install started — MEASURED. */
  heldOutbound: number;
  /** Inbound messages nobody has opened (doc 107 lot 3). */
  unreadInbox: number;
  /** Outbound messages no peer has ACKed yet. */
  pendingOutbox: number;
  /** Records of the messages file that could not be read — dropped, and said. */
  messagesDropped: number;
  messagesQuarantined: string | null;
  /** Oldest records the file's ceiling removed since this install started — COUNTED. */
  messagesTrimmed: number;
  /** Lot 7 — replicated vaults. */
  sharedReplicas: number;
  sharedInvites: number;
  sharedDropped: number;
  sharedQuarantined: string | null;
  sharedQuotaRefusals: number;
}

/**
 * One courier message (doc 107 lot 3). On an inbound record `peerId` and
 * `walletAddress` are what the wire PROVED, never what the message claimed;
 * `sentAt` is the sender's clock as claimed, `createdAt` this install's.
 */
interface P2PMessage {
  id: string;
  direction: 'in' | 'out';
  peerId: string;
  walletAddress: string;
  subject: string;
  body: string;
  createdAt: string;
  sentAt: string | null;
  /** Out: when the peer ACKed. null = still pending. */
  deliveredAt: string | null;
  /** In: when the human opened it. */
  readAt: string | null;
  attempts: number;
  /** Out: why the last attempt did not deliver, or null. */
  lastError: string | null;
}

interface P2PSendResult {
  message: P2PMessage;
  /** True when the peer ACKed in the same breath; false = written, waiting. */
  delivered: boolean;
  error: string | null;
}

/**
 * 🎭 Three answers: a name (`registry`), no name claimed (`registry` + null),
 * or the registry could not be asked (`unreachable` / `unavailable`) — an
 * UNKNOWN, never "no pseudonym".
 */
interface P2PAliasVerdict {
  alias: string | null;
  source: 'registry' | 'unreachable' | 'unavailable';
}

interface P2PCard {
  peerId: string;
  walletAddress: string | null;
  addresses: string[];
}

/** Mirrors `main/network/p2p/tailscale.ts` — how a peer on another network reaches this one. */
type P2PTailscaleState = 'not-installed' | 'daemon-down' | 'needs-login' | 'needs-approval' | 'stopped' | 'starting' | 'running' | 'unreadable';
interface P2PTailscaleStatus {
  state: P2PTailscaleState;
  ipv4: string | null;
  hostName: string | null;
  oneClickInstall: boolean;
  error: string | null;
}
type P2PTailscaleInstallResult = { mode: 'installer-launched'; file: string } | { mode: 'download-page' };
type P2PTailscaleConnectResult = { mode: 'login-page'; url: string } | { mode: 'connected' };

interface P2PTrustedPeer {
  peerId: string;
  walletAddress: string;
  label: string;
  addresses: string[];
  addedAt: string;
  /** The vault this contact's conversation was last archived into — the human's standing choice. */
  archiveVault?: string;
}

/** Where a conversation archive was written, and how many messages it holds. */
// ── Lot 7 — a replicated vault (mirrors main/network/p2p/sharedVaultService views) ──

type P2PMemberSyncState = 'upToDate' | 'behind' | 'unknown';

interface P2PMemberSync {
  walletAddress: string;
  label: string;
  peerId: string | null;
  state: P2PMemberSyncState;
  /** ms since the last first-hand manifest; null = never compared. */
  ageMs: number | null;
  missingAtThem: number | null;
  missingAtMe: number | null;
  forks: number | null;
  /** What other members reported of this one — source, age of THAT report, verdict. */
  secondHand: Array<{ via: string; viaLabel: string; ageMs: number; matchesMine: boolean; fileCount: number }>;
  inviteDeliveredAt: string | null;
}

interface P2PSyncLine {
  /** `missing` null = no member has ever been compared. */
  mine: { files: number; missing: number | null; comparedMembers: number };
  members: P2PMemberSync[];
  headline: { total: number; upToDate: number; behind: number; unknown: number; measuredAgoMs: number | null };
}

interface P2PSharedFile {
  relPath: string;
  hash: string;
  parentHash: string | null;
  author: string;
  /** '' when the author is this install. */
  authorLabel: string;
  authoredAt: string;
  receivedAt: string;
  fromPeerId: string | null;
  fork: boolean;
  /** Members whose last manifest holds THIS version; `compared` = members with a manifest at all. */
  holders: string[];
  compared: number;
}

interface P2PSharedVault {
  vaultId: string;
  name: string;
  createdBy: string;
  createdAt: string;
  isCreator: boolean;
  workspaceId: string;
  members: P2PMemberSync[];
  files: P2PSharedFile[];
  retired: Array<{ relPath: string; hash: string; by: string; byLabel: string; at: string }>;
  forks: Array<{ relPath: string; keptAs: string; author: string; at: string }>;
  held: Array<{ relPath: string; hash: string; reason: string; at: string }>;
  line: P2PSyncLine;
  lastScanAt: string | null;
  /**
   * Replica files the local watcher never reads (deeper than `depth`, -1 = no
   * limit, or outside `extensions`), measured at the last scan; null = not measured.
   */
  notMemory: {
    depth: number;
    extensions: string[];
    count: number;
    sample: Array<{ relPath: string; reason: 'DEPTH' | 'EXTENSION' }>;
  } | null;
  /** When the creator removed ME from this vault, or null. */
  revokedAt: string | null;
  /** Wipes other members sent, waiting for my answer, and the last ones decided (P2P-05). */
  proposals: P2PSharedProposal[];
}

/** A version another member sent that would empty or cut a file I hold: never written without my yes (P2P-05). */
interface P2PSharedProposal {
  id: string;
  relPath: string;
  kind: 'empty' | 'shrink';
  hash: string;
  parentHash: string | null;
  author: string;
  authorLabel: string;
  authoredAt: string;
  fromPeerId: string | null;
  currentHash: string;
  currentLength: number;
  bodyLength: number;
  receivedAt: string;
  status: 'pending' | 'accepted' | 'refused' | 'undone';
  decidedAt: string | null;
  /** Where the replaced version was copied when I accepted; null before. */
  backupPath: string | null;
  /** The file still holds what my yes wrote: undo can write the copy back. */
  canUndo: boolean;
}

interface P2PSharedInvite {
  vaultId: string;
  name: string;
  createdBy: string;
  fromPeerId: string;
  members: Array<{ wallet: string; label: string }>;
  receivedAt: string;
}

interface P2PSyncNowReport {
  vaults: number;
  exchanged: number;
  unreachable: string[];
  /** Members reached who refused the exchange, with the code. */
  refused: Array<{ name: string; code: string }>;
  /** Vaults skipped because the creator removed me. */
  revoked: string[];
  filesSent: number;
  held: number;
  /** Members whose daily inbound quota stopped my push. */
  quotaReached: string[];
  /** Members keeping a wipe I sent until they say yes (P2P-05). */
  awaitingApproval: string[];
  /** Members who refused a wipe I sent (P2P-05). */
  wipeRefused: string[];
}

interface P2PArchiveResult {
  path: string;
  fileName: string;
  workspaceId: string;
  messages: number;
}

interface P2PDialResult {
  success: boolean;
  peerId: string;
  latencyMs: number;
  error?: string;
  /** The peer's wallet as proven on the wire. Present only on success. */
  walletAddress?: string;
}

interface P2PPublicEntry {
  id: number;
  category: 'ARCHITECTURE_DECISION' | 'API_CONTRACT' | 'DEPENDENCY_POLICY' | 'TEAM_CHRONICLE' | 'VAULT_CHRONICLE';
  title: string;
  content: string;
  hash_sha256: string;
  shared_by: string;
  created_at: string;
  /** VAULT_CHRONICLE only: the vault's name on the peer's machine, never a path. */
  vault?: string;
  /** VAULT_CHRONICLE only: the source's last two path segments (`folder/file.md`) — never a location on the owner's machine. */
  ref?: string;
  /** True when the content was cut to the wire cap — never read it as the whole. */
  truncated?: boolean;
}

/** Why a vault may not be shared. Named, so the screen never shows a shorter list. */
type P2PVaultBlockReason = 'MAXIMUM' | 'SANDBOX' | 'NOT_ACTIVE';

/**
 * 'APP' is an app's own sandbox (doc 58). Its name is derived from the app id,
 * which among a person's own vaults reads as a broken name — the row leads
 * with the cartridge's human name when one is installed, and keeps this name
 * beside it so the Vault Pad and this screen still agree (field 2026-09-14).
 */
type P2PVaultKind = 'MINE' | 'APP';

/** The cartridge behind an app sandbox. `name` null = no installed cartridge answers to `appId`. */
interface P2PVaultApp {
  appId: string;
  name: string | null;
  /** The cartridge's manifest `acceptsSharedFiles` (may its vault be a shared copy). null = no installed cartridge answers. */
  acceptsSharedFiles: boolean | null;
}

interface P2PShareableVault {
  workspaceId: string;
  displayName: string;
  kind: P2PVaultKind;
  /** The owning cartridge when `kind` is 'APP', else null. */
  app: P2PVaultApp | null;
  /** null = could not be counted. Absent ≠ zero. */
  chronicleCount: number | null;
  eligible: boolean;
  reason: P2PVaultBlockReason | null;
}

interface P2PVaultGrant {
  peerId: string;
  workspaceId: string;
  grantedAt: string;
}

interface P2PScanFinding {
  ref: string;
  spineType: string;
  secrets: string[];
  words: string[];
  /** Four characters and a length per match ("ghp_… (40)") — never the run itself. */
  samples: string[];
}

interface P2PScanReport {
  workspaceId: string;
  /** Chronicles the scan actually read. */
  scanned: number;
  /** Chronicles the vault holds, null when it could not be counted. */
  total: number | null;
  /** True when a spine type was scanned on its most recent slice only. */
  partial: boolean;
  findings: P2PScanFinding[];
  held: number;
  durationMs: number;
}

interface P2PQueryResult {
  success: boolean;
  peerId: string;
  entries: P2PPublicEntry[];
  latencyMs: number;
  error?: string;
}

}

// ── "What's new" (main/ipc/whatsNewHandlers.ts, main/whatsNew/*) ────────────
// Inside `declare global`: a top-level interface in this file is invisible to
// the component modules (doc 91 §7 trap), only the global block reaches them.
declare global {

/** Every IPC result of the whatsNew namespace: data on success, a message otherwise. */
type WhatsNewResult<T> = { success: true; data: T } | { success: false; error: string };

// ── External programs (main/ipc/externalAppsHandlers.ts) ───────────────────
/** One entry of the OS launcher shelf: `id` is what `launch` takes back. */
interface ExternalApp { id: string; name: string }
/** `error` is a code (INVALID / NOT_ALLOWED / NOT_FOUND / TIMEOUT / FAILED); `detail` the OS's words when it has any. */
type ExternalAppsResult<T> = { success: true; data: T } | { success: false; error: string; detail?: string };

// ── Hub security advisories (main/ipc/hubSecurityHandlers.ts) ──────────────
// Same reason as above for living inside `declare global`: an interface
// declared at this file's top level reaches no component (doc 91 §7 trap).

/** Data on success, a message otherwise. */
type HubSecurityResult<T> = { success: true; data: T } | { success: false; error: string };

/** One cartridge whose installed version is below the catalog's `criticalSince`. */
interface HubSecurityAdvisory {
  appId: string;
  appName: string;
  installedVersion: string;
  latestVersion: string;
  criticalSince: string;
  /** `appId@criticalSince` — what a dismissal is recorded against. */
  key: string;
}

interface HubSecurityStatus {
  advisories: HubSecurityAdvisory[];
  /** Where the catalog came from. `empty` = nobody could be asked. */
  source: 'network' | 'cache' | 'empty';
  /** False when no signed catalog was available; `advisories` is then empty
   *  and MUST NOT be read as "up to date". */
  verified: boolean;
}

interface HubSecurityState {
  dismissed: string[];
}

// ── Local engine updates (main/ipc/engineUpdateHandlers.ts) ────────────────

/** One installed local engine on another recipe than this app asks for. */
interface EngineUpdateItem {
  engine: string;
  /** Product name, never translated. */
  label: string;
  /** Where the engine is updated in Settings. */
  page: 'ocr' | 'voice';
  level: 'proposed' | 'required';
  /** `engine@declaredRecipe` — what a dismissal is recorded against. */
  key: string;
}

// ── Scenario file moves, receipt and undo (main/ipc/scenarioFilingHandlers.ts, doc 164 §5.1) ──

/** `data` may come with a failure too, and then partly: RECEIPT_NOT_WRITTEN says what DID move or come back. */
type ScenarioFilingResult<T> = { success: true; data: T } | { success: false; error: string; data?: Partial<T> };

interface ScenarioFiledMove {
  from: string;
  to: string;
}

interface ScenarioLeftFile {
  path: string;
  reason: 'missing' | 'not-a-file' | 'cloud' | 'failed';
  error?: string;
}

interface ScenarioFilingList {
  /** False when the receipts file exists and does not parse: nothing can move. */
  readable: boolean;
  courseRoot: string | null;
  /** A root was picked and its folder is gone. */
  courseRootGone: boolean;
}

interface ScenarioFilingMoved {
  receiptId: string;
  moved: ScenarioFiledMove[];
  left: ScenarioLeftFile[];
  cloud: 'checked' | 'unchecked';
}

interface ScenarioFilingUndone {
  back: Array<{ from: string; to: string; renamed: boolean; forgotten: number | null }>;
  gone: string[];
  failed: Array<{ path: string; error: string }>;
  /** Every move of the receipt is back or gone. */
  complete: boolean;
}

type WhatsNewCategory = 'added' | 'changed' | 'fixed' | 'removed' | 'security' | 'notes';

/** One bullet: a bold lead sentence and the prose after it (either may be empty). */
/** The icons a zone block may wear (main/whatsNew/whatsNewParse WHATS_NEW_GROUP_ICONS). */
type WhatsNewGroupIcon = 'orb' | 'day' | 'agents' | 'timeline' | 'apps' | 'shield' | 'memory' | 'voice' | 'spark';

interface WhatsNewItem {
  lead: string;
  text: string;
  /** The zone (`### [icon] Title`) the bullet sits in; absent before any zone of its section. */
  group?: { title: string; icon: WhatsNewGroupIcon };
}

interface WhatsNewSection {
  category: WhatsNewCategory;
  /** The heading as written in the notes file, in that file's language. */
  heading: string;
  items: WhatsNewItem[];
}

/** The parsed notes of one version in one language. */
interface WhatsNewPage {
  version: string;
  locale: string;
  /** ISO date. */
  date: string;
  /** The release's name. */
  title: string;
  /** Paragraph(s) before the first section, joined by a blank line. */
  intro: string;
  sections: WhatsNewSection[];
  /** A boxed feature with a splash drawing (`hands`, `library`). Absent when none. */
  spotlight?: { art: 'hands' | 'library'; title: string; text: string };
  /** A line said first, in a strip above everything; absent unless the notes declare one. */
  banner?: string;
  /** A second strip under `banner`. Never present without it. */
  banner2?: string;
  /** "Did you know?": one inline-markdown line on an app or feature, boxed after the changes. */
  tip?: string;
}

interface WhatsNewState {
  /** The last version whose notes were shown. null = never. */
  seenVersion: string | null;
}

interface WhatsNewStatus extends WhatsNewState {
  /** The running app version. */
  version: string;
  /** Whether the modal should come up on its own right now. */
  show: boolean;
  /**
   * The notes to show: the running version's, or, when it has none, the
   * newest the bundle carries (for the dev preview). `pageVersion` says which.
   */
  page: WhatsNewPage | null;
  pageVersion: string | null;
  /** The language `page` is in — English when the asked language has no file, and the modal says so. */
  pageLocale: string | null;
  /** Absolute path of the on-disk notes folder — null when it could not be written this session. */
  folder: string | null;
}

}

/**
 * What `metrics:get` actually returns (main/ipc/metricsCollect.ts SystemMetrics).
 *
 * This used to declare only the six base fields plus a GPU stub, so the renderer
 * could not SEE the VRAM, temperatures, per-core load, disk/network throughput or
 * process list the worker was already sampling and sending on every poll. The
 * data was collected at full cost and thrown away at the type boundary.
 *
 * Every extended field is optional because the collector degrades per-platform:
 * no nvidia-smi, no VRAM; a locked-down OS, no process list. Absent means
 * "this machine cannot tell", which the UI must show as such rather than as zero.
 */
interface SystemMetricsView {
  /** Percent, or null when the sampler could not read the load (D6). */
  cpuLoad: number | null;
  /** Percent of total RAM in use. */
  memUsed: number;
  /** Total RAM in GB. */
  memTotal: number;
  memUsedBytes: number;
  memFreeBytes: number;
  /** Package temperature in °C, null when unreadable. */
  tempCpu: number | null;
  /** Per-core load, in core order. */
  cpuCores?: number[];
  /** GHz. */
  cpuSpeed?: number;
  cpuModel?: string;
  gpuInfo?: {
    controllers: Array<{
      model: string;
      /** The maker as the system names it; absent when it names none (doc 175). */
      vendor?: string;
      utilizationGpu?: number;
      temperatureGpu?: number;
      /** MB. */
      vramTotal?: number;
      /** MB. */
      vramUsed?: number;
    }>;
  };
  diskStats?: { readSpeedBytes: number; writeSpeedBytes: number };
  netStats?: { rxSpeedBytes: number; txSpeedBytes: number };
  processList?: Array<{
    pid: number;
    name: string;
    cpu: number;
    /** MB. */
    ram: number;
    threads: number;
    state: 'Running' | 'Sleeping' | 'Zombie' | 'Suspended';
  }>;
  /**
   * Bytes Mnemosyne itself put on the wire, cumulative since launch. NOT the
   * same unit as `netStats` (machine-wide rates), and it excludes spawned
   * sidecars, which own their own sockets — label it "Mnemosyne", never "total".
   */
  appNetwork?: {
    sentBytes: number;
    receivedBytes: number;
    byBucket: Record<'cloud' | 'gate' | 'models' | 'other', { sentBytes: number; receivedBytes: number }>;
    requests: number;
    since: string;
  };
  /**
   * Mnemosyne's OWN processes, named: the main process, each window (by the
   * display it was opened on), the GPU process, Chromium's utility services.
   *
   * ⛔ It leaves out the sidecars — Theia, the voice engines, Whisper, OCR, the model
   * workers, a cartridge's Vite — which are child processes Chromium cannot
   * see, and which are often the biggest thing in RAM. Never present
   * `chromiumMemBytes` as what the app costs; the Runtimes panel is where the
   * resident models are listed and dropped.
   */
  appProcesses?: {
    rows: Array<{
      pid: number;
      role: 'main' | 'window' | 'gpu' | 'utility' | 'other';
      /** Display indexes served — `display-N.json` is that window's layout and its desktops. */
      displays?: number[];
      otherWindows?: string[];
      service?: string;
      /** 🚨 `null` on the first sample a pid appears in — Chromium's first reading is 0 by construction, not a measured idle. */
      cpuPercent: number | null;
      /** 🚨 `null` when Chromium would not report it — never a 0 nobody measured. */
      memBytes: number | null;
      peakMemBytes: number | null;
    }>;
    /** Sum of the readable rows only; `partial` means the panel must write `≥`. */
    chromiumMemBytes: number;
    partial: boolean;
    sampledAt: string;
  };
}

/** A captured main-process log line (in-app Log viewer). */
interface LogEntry {
  ts: number;
  level: 'log' | 'info' | 'warn' | 'error' | 'debug';
  text: string;
}

declare global {
  /**
   * What this machine can actually record (`recorder:capabilities`).
   *
   * 🎭 `systemAudio: false` always arrives WITH a reason: a dead REC button
   * with no sentence next to it reads as a broken app.
   */
  interface RecorderCapabilities {
    systemAudio: boolean;
    systemAudioReason?: 'unsupported-platform' | 'needs-macos-13';
    platform: string;
    dir: string;
  }

  /** One track of a recording, as the manifest on disk reports it. */
  interface RecordingTrack {
    file: string;
    bytes: number;
    durationMs: number;
  }

  /**
   * One recorded conversation.
   *
   * `endedAt: null` means the recording was interrupted (quit, crash, window
   * closed) — the audio is there and the durations are measured from the files
   * themselves, but nobody pressed stop. `broken` means the directory exists
   * and its manifest does not parse; the row is still shown.
   */
  interface RecordingSession {
    /**
     * Set when this session is a file somebody imported, never something this
     * machine recorded. Carries the original file name, which is the only
     * thing that still says WHICH file it was once it has been converted.
     */
    imported?: { name: string };
    id: string;
    /**
     * A conversation, or a music take (doc 249 §6): the computer's sound alone,
     * one stereo file (`tracks.mix`) at the sound card's rate. Never
     * transcribed. Absent from an older main, which only knew conversations.
     */
    kind?: 'conversation' | 'music';
    /** A music take's format, measured on the stream it was captured from. */
    sampleRate?: number;
    channels?: number;
    startedAt: string;
    endedAt: string | null;
    systemAudio: boolean;
    tracks: { me?: RecordingTrack; them?: RecordingTrack; solo?: RecordingTrack; mix?: RecordingTrack };
    label?: string;
    dir: string;
    broken?: boolean;
    /**
     * A `transcript.json` sits next to the audio.
     *
     * 🎭 Presence only. Whether it READS is a separate question with its own
     * three-state answer (`recorder.transcript`), because a file that went bad
     * must not offer a button that overwrites it as if nothing were there.
     */
    transcript?: boolean;
    /** The appointment this recording was made during, declared at REC (doc 153 §5). */
    meeting?: RecordingMeetingDTO;
    /** The batch this file was imported in (doc 112 §13), by id. */
    batch?: string;
    /** Where its transcript was last written into a vault. */
    filed?: { workspaceId: string; path: string; at: string };
    /**
     * The WAV copy was deleted and the transcript kept (doc 112 §14). `tracks`
     * is then EMPTY, and this says what the audio was: its size (null when
     * unmeasured) and the conversation's length (null when never measured).
     */
    audioRemoved?: { at: string; bytes: number | null; durationMs: number | null };
  }

  /** The words a filed transcript is written with: the five labels a line can carry. */
  interface RecorderDocumentLabels {
    me: string;
    them: string;
    solo: string;
    owner: string;
    other: string;
  }

  /**
   * A group of imported files (doc 112 §13): a folder, or files picked together.
   *
   * 🎭 `name` is absent until somebody (or a folder) gave one: the screen
   * shows the date, never an invented name.
   */
  interface RecorderBatch {
    id: string;
    createdAt: string;
    name?: string;
    vault?: { workspaceId: string; name: string };
    labels?: RecorderDocumentLabels;
  }

  /** One file on the transcription line. */
  interface RecorderQueueItem {
    sessionId: string;
    modelId: string;
    state: 'waiting' | 'running' | 'done' | 'failed' | 'stopped';
    /** Audio to transcribe, in ms; null when it could not be measured. */
    plannedMs: number | null;
    error?: string;
    filed?: boolean;
    fileError?: string;
  }

  /** The transcription line, WHOLE at each push. `ended` once nothing is left to run. */
  interface RecorderQueueState {
    items: RecorderQueueItem[];
    startedAt: string;
    stopping: boolean;
    ended?: { at: string; reason: 'done' | 'stopped' | 'fatal'; error?: string };
  }

  /** Import progress: files handled so far, the total, the one being decoded,
   *  and every refusal so far (the undecodable ones from the first push). */
  interface RecorderImportProgress {
    done: number;
    total: number;
    name: string;
    failed: { name: string; error: string }[];
  }

  /** What an import answers: per file, never one verdict. */
  interface RecorderImportResult {
    imported: string[];
    failed: { name: string; error: string }[];
    /** Folders past the file cap: what was kept, out of how many found. */
    truncated: { name: string; kept: number; found: number }[];
    /** Files were imported but their batch could not be written: why. */
    batchError: string | null;
  }

  /** Which appointment a recording belongs to: ids and the title it had then. */
  interface RecordingMeetingDTO {
    eventId: string;
    sourceId?: string;
    title: string;
  }

  /** A recall request (doc 154): a person by name and/or email, or a subject. */
  type LocalRecallRequestDTO =
    | { kind: 'person'; name?: string; email?: string; limit?: number }
    /** `auto`: asked by the card without a click — refused with a remote embedder (doc 154). */
    | { kind: 'topic'; text: string; limit?: number; auto?: boolean }
    /** A term heard in a meeting, clicked on the live card (doc 154 lot 9): short words count, never auto. */
    | { kind: 'term'; text: string; limit?: number };

  /** One sourced line of a local recall: the vault always, the file and the date when known. */
  interface RecallLineDTO {
    vault: string;
    filePath?: string;
    date?: string;
    excerpt: string;
  }

  /** One participant of a Google event (doc 154). The owner's entry carries no email. */
  interface CalendarAttendeeDTO {
    name?: string;
    email?: string;
    response?: 'accepted' | 'declined' | 'tentative' | 'needsAction';
    organizer?: true;
    self?: true;
  }

  /** One Google Calendar event as main hands it over (doc 153). The owner's email never rides in it. */
  interface CalendarEventDTO {
    id: string;
    calendarId: string;
    title: string;
    startAt: number;
    endAt?: number;
    allDay: boolean;
    location?: string;
    description?: string;
    htmlLink?: string;
    meetUrl?: string;
    /** Participants and organizer (doc 154). Absent when Google lists nobody. */
    attendees?: CalendarAttendeeDTO[];
    /** Epoch ms of Google's last change (doc 168 lot 3). */
    updated?: number;
  }

  /** One appointment of an ICS feed or a CalDAV calendar (doc 168 lot 4), series expanded. */
  interface ExternalEventDTO {
    uid: string;
    /** The UID, or `<uid>#<stamp>` for an occurrence of a series. */
    key: string;
    recurring: boolean;
    title: string;
    startAt: number;
    endAt?: number;
    allDay: boolean;
    location?: string;
    description?: string;
    url?: string;
    updated?: number;
    /** CalDAV: the resource path it lives in. */
    resource?: string;
  }

  /** A calendar source as the renderer may see it: no secret, no address beyond the host. */
  interface CalendarSourceDTO {
    id: string;
    kind: 'ics' | 'caldav';
    name: string;
    host: string;
    color: string;
    enabled: boolean;
    createdAt: number;
    calendars?: Array<{ url: string; name: string; color?: string; enabled: boolean }>;
  }

  /** One calendar of the Google list (doc 168 lot 3). The primary one is 'primary', never its email. */
  interface CalendarListEntryDTO {
    id: string;
    name: string;
    color?: string;
    primary: boolean;
    writable: boolean;
  }

  /** What the Agenda may know of the Google sign-in for the calendar. Never an email or a token. */
  interface CalendarAccountStateDTO {
    hasClient: boolean;
    /** Whose client a connect would use (doc 212). Null or absent when there is none. */
    clientSource?: 'own' | 'builtin' | null;
    connected: boolean;
    canRead: boolean;
    canWrite: boolean;
  }

  /** One timed line of a transcript, attributed to the track it came from. */
  interface TranscriptLine {
    /** `solo` is the single track of an imported file: one voice, nobody named. */
    track: 'me' | 'them' | 'solo';
    /** Milliseconds from the start of the recording — never seconds. */
    startMs: number;
    endMs: number;
    text: string;
    /**
     * Whether the enrolled voice said this.
     *
     * 🎭 ABSENT is the ordinary case and means nobody measured: no enrolment,
     * no fingerprint model, an enrolment not yet calibrated, or a line too
     * short to see a voice in. A measured "somebody else" says `other`.
     */
    speaker?: 'owner' | 'near' | 'other';
  }

  /**
   * A transcribed conversation: both tracks woven into one thread, ordered by
   * when each line began.
   *
   * 🎭 `language: null` is "the transcriber named none", not "unknown
   * language"; `durationMs: null` in a track is "not measured", never zero.
   */
  interface RecordingTranscript {
    version: 1;
    createdAt: string;
    model: string;
    device: string;
    language: string | null;
    tracks: {
      me?: { lines: number; durationMs: number | null };
      them?: { lines: number; durationMs: number | null };
      solo?: { lines: number; durationMs: number | null };
    };
    lines: TranscriptLine[];
  }

  /** What `recorder.transcript()` answers — three states, never a boolean. */
  type TranscriptResult =
    | { state: 'none' }
    | { state: 'unreadable' }
    | { state: 'ok'; transcript: RecordingTranscript };

  /**
   * A transcription in flight.
   *
   * 🎭 `totalMs: null` is a recording whose length could not be measured: the
   * interface then shows the position and a clock, never a bar it cannot fill.
   * `device: ''` is "the sidecar has not said yet".
   */
  interface TranscribeJob {
    sessionId: string;
    /** `identifying` = matching the voices against the enrolled voiceprint
     *  (main/recorder/transcription.ts). It was missing here, so the banner
     *  showed a spinner over NO text for that whole phase (verifier, 2026-09-25). */
    phase: 'loading' | 'transcribing' | 'identifying' | 'saving';
    track: 'me' | 'them' | 'solo' | null;
    doneMs: number;
    totalMs: number | null;
    startedAt: string;
    /**
     * The last few lines heard — a TAIL, never the transcript.
     *
     * In the order the WORK produced it: tracks are transcribed one after the
     * other, so a two-track conversation arrives as one side then the other.
     * The interleaved document exists only once the job has finished.
     */
    tail: TranscriptLine[];
    device: string;
  }

  /**
   * The enrolled voice of whoever owns this machine.
   *
   * 🚨 No vector is ever declared here, because none ever crosses the bridge.
   * A window has no use for the 256 numbers that identify a person.
   */
  interface VoiceSampleRow {
    id: string;
    /** ISO 8601. The DATE is load-bearing: a floor is only measurable across days. */
    addedAt: string;
    label: string;
    durationMs: number;
    /** Recorded on purpose, or rescued from a near miss by a human. */
    source: 'enrolled' | 'promoted';
  }

  /** A voice that ALMOST matched: a cold, a dentist, another microphone. */
  interface VoiceNearMissRow {
    id: string;
    seenAt: string;
    score: number;
    durationMs: number;
    sessionId: string;
    text: string;
  }

  /**
   * 🎭 `measured: false` means NOTHING gets labelled — and the two gaps are two
   * different things to do next: record more samples, or come back another day.
   */
  interface VoiceCalibration {
    measured: boolean;
    gap: 'too-few-samples' | 'one-day-only' | null;
    floor: number | null;
    worstAgreement: number | null;
    samples: number;
    days: number;
  }

  /** 🎭 `total: 0` = the size was never learned; the screen shows bytes, not a bar. */
  interface VoiceModelJob {
    have: number;
    total: number;
    /** Set once it stopped for any reason other than finishing. */
    stoppedAt?: number;
  }

  interface VoiceprintStatus {
    samples: VoiceSampleRow[];
    nearMisses: VoiceNearMissRow[];
    calibration: VoiceCalibration;
    guardActive: boolean;
    recoveryLeft: number;
    modelReady: boolean;
    /** What this build expects the model to weigh. */
    modelBytes: number;
    /** An install in flight or paused, so a window opening late joins it. */
    download: VoiceModelJob | null;
  }

  /** Every push carries the whole state; the renderer replaces, never merges. */
  interface TranscribeEvent {
    job: TranscribeJob | null;
    finished?: { sessionId: string; ok: boolean; error?: string };
  }

  /** One line of the live view (doc 154 lot 9). `cut`: a window boundary went through it. */
  interface MeetingLiveLine {
    track: 'me' | 'them' | 'solo';
    startMs: number;
    endMs: number;
    text: string;
    cut?: true;
  }

  /** A subject that came back in the meeting, read without a model. */
  interface MeetingLiveTopic {
    text: string;
    count: number;
    kind: 'name' | 'acronym' | 'product' | 'number';
  }

  /**
   * The live view of the recording in flight (main/recorder/liveTranscript).
   * Every event carries ALL of it; null = no live view. It writes nothing: the
   * transcript of a recording stays the one made after the meeting.
   */
  interface MeetingLiveState {
    sessionId: string;
    phase: 'starting' | 'live' | 'paused' | 'unavailable' | 'failed';
    pause: 'voice' | 'busy' | null;
    reason: 'NO_ENGINE' | 'NO_MODEL' | null;
    error: string | null;
    modelId: string | null;
    device: string;
    startedAt: string;
    lines: MeetingLiveLine[];
    pending: MeetingLiveLine[];
    /** Audio received and not yet settled, ms, the worst track; null before any audio. */
    lagMs: number | null;
    /** Past what the card may still call live: it says « en retard de N s ». */
    behind: boolean;
    skippedMs: number;
    topics: MeetingLiveTopic[];
  }

  /**
   * What this machine can transcribe with.
   *
   * Two facts, because "no engine" and "engine but no model" are two different
   * next steps for the person reading them.
   */
  interface TranscribeReadiness {
    engineReady: boolean;
    models: string[];
  }

  /** One retrieved source, as the retrieval journal and the tuning probe both report it. */
  interface RetrievalLogSource {
    vault: string;
    score?: number;
    spineType?: string;
    filePath?: string;
    preview: string;
  }

  /** One RAG retrieval, as journaled by the main process (`retrieval:getLog`). */
  interface RetrievalLogEntry {
    ts: number;
    query: string;
    scope: { vaultId?: string; vaultName?: string; federated: boolean };
    params: { topK: number; queryMode?: string; rerankLambda?: number; recencyBias: boolean };
    embedMs: number;
    queryMs: number;
    count: number;
    topScore?: number;
    /**
     * What the cross-encoder did to this ranking, when one ran (doc 84 §15).
     *
     * ABSENT means no re-ranker was registered — NOT "it did nothing". `moved: 0`
     * is a re-ranker that agreed with the fusion, which is worth seeing and is
     * the only way to tell seconds spent for nothing from a pass that never
     * happened.
     *
     * ⚠ Mirrors `main/retrieval/RetrievalLog.ts`; the two are hand-copied, and
     * they had already drifted once — the field was added on the main side and
     * the page that renders it did not compile until this was here too.
     */
    crossRerank?: { status: string; scored: number; moved: number; ms: number; error?: string };
    sources: RetrievalLogSource[];
  }

  /** A retrieval-only probe's answer (`retrieval:query`): sources, no generation. */
  interface RetrievalQueryResult {
    sources: RetrievalLogSource[];
    count: number;
    topScore?: number;
    embedMs: number;
    queryMs: number;
  }
}

interface MnemoAPI {
  /** An external agent files tasks THROUGH the renderer's store (main/ipc/todoBridgeHandlers). */
  todo: {
    /** A plan main wants applied; answer it with `externalAddDone`. Returns an unsubscribe. */
    onExternalAdd(cb: (req: {
      requestId: string; list?: string; createList?: boolean; color?: string;
      tasks: Array<import('@mnemosyne-workspace/widget-docs/todo/todoExternal').CleanTask>; source: string; sourceName?: string;
    }) => void): () => void;
    externalAddDone(result: {
      requestId: string; ok: boolean; error?: string; lists?: string[];
      listKey?: string; listLabel?: string; added?: number; created?: boolean;
      /** Present only when the plan LOST lines: empty texts, and tasks past the cap. */
      dropped?: { empty: number; overflow: number };
    }): void;
    /**
     * The CHANGE door: `read` asks for a snapshot, `ops` asks for a batch of
     * edits / removals. Exactly one of the two is present.
     */
    onExternalOp(cb: (req: {
      requestId: string;
      read?: { list?: string; includeDone?: boolean; limit?: number };
      ops?: unknown[];
      source?: string; sourceName?: string;
    }) => void): () => void;
    externalOpDone(result: Record<string, unknown>): void;
    /** Main wrote the file with no window open, and this one is behind. */
    onExternalReload(cb: () => void): () => void;
  };
  /** An external agent files appointments THROUGH the renderer's store (main/ipc/agendaBridgeHandlers). */
  agenda: {
    onExternalAdd(cb: (req: {
      requestId: string;
      events: Array<{
        title: string; start: string | number; end?: string | number; allDay?: boolean;
        location?: string; description?: string;
        recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly'; alarmMinutesBefore?: number;
      }>;
      source: string;
    }) => void): () => void;
    /** `skipped`/`truncated` = what the plan did NOT file (agendaPlan measures both). */
    externalAddDone(result: {
      requestId: string; ok: boolean; error?: string; added?: number;
      skipped?: number; truncated?: number;
    }): void;
    /** The CHANGE door for the calendar. Same shape as the backlog's. */
    onExternalOp(cb: (req: {
      requestId: string;
      read?: { from?: number; to?: number; includePast?: boolean; limit?: number };
      ops?: unknown[];
      source?: string; sourceName?: string;
    }) => void): () => void;
    externalOpDone(result: Record<string, unknown>): void;
    onExternalReload(cb: () => void): () => void;
  };
  /** An agent drives an OPEN cartridge (main/ipc/cartridgeAgentBridgeHandlers, doc 149). */
  cartridgeAgent: {
    serve(payload: { cartridgeId: string; actions: string[] }): void;
    onCall(cb: (req: { callId: string; cartridgeId: string; action: string; args: Record<string, unknown> }) => void): () => void;
    callDone(result: { callId: string; ok: boolean; result?: unknown; error?: string }): void;
    /** Main asks the primary window to open a closed cartridge for an agent call. */
    onOpen(cb: (req: { requestId: string; cartridgeId: string }) => void): () => void;
    openDone(result: { requestId: string; ok: boolean; error?: string; detail?: string }): void;
  };
  /** The orb drives the apps itself: one fast-model call plans the steps, the agents' door runs them (main/ipc/orbDriveHandlers, doc 149 §19). */
  orb: {
    /** `simulated`: the sentence came from the agent door (doc 149 §18): its steps count as an agent's. */
    /** `answers`: the planner's questions for a missing detail and the person's answers, oldest first; `text` stays the request they answer. */
    /** `corrects`: the gesture done just before that the sentence corrects (doc 168 §12.7); `defaults`: values for the arguments a planned step leaves out. */
    drive(req: {
      text: string; lang?: string; appId?: string; answers?: Array<{ ask: string; answer: string }>; simulated?: boolean;
      corrects?: { cartridgeId: string; action: string; args: Record<string, unknown>; wrote: Record<string, string | number | boolean>; by: string[] };
      defaults?: Array<{ cartridgeId: string; action: string; args: Record<string, string | number | boolean> }>;
    }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        ok: boolean;
        error?: 'NOT_DRIVABLE' | 'NO_STEPS' | 'NEEDS_DETAIL' | 'PLAN_FAILED' | 'BAD_PLAN' | 'SPEND_REFUSED' | 'STEP_REFUSED' | 'TIMEOUT';
        detail?: string;
        say?: string;
        apps: string[];
        /** `args`: what the step ran with; `out`: the primitives the app reported for a step that ran (`say`/`voice` left out), for the orb to retain the gesture (doc 168 §12.7). */
        steps: Array<{ cartridgeId: string; action: string; ok: boolean; error?: string; detail?: string; ms: number; args?: Record<string, unknown>; out?: Record<string, string | number | boolean> }>;
        planMs: number;
        runMs: number;
        /** The steps came from a remembered recipe: no model call. */
        replayed?: boolean;
        /** A step was refused and a second planner call, told why, planned the rest. */
        repaired?: boolean;
        /** A line the app wrote for the person (a step's `say`, a TO_PERSON refusal): said instead of the planner's. */
        spoken?: string;
        /** The app holds the next sentences (a review question waits for its answer), or lets them go. */
        voice?: { cartridgeId: string; hold: boolean };
        /** NEEDS_DETAIL: the planner's question for what the request lacks, said by the orb. */
        ask?: string;
        /** Apps that joined the scope by what they declare they do, not named nor open (shared/orb/orbCapabilities). */
        found?: string[];
        /** The wider search when no app could take it: what was searched (`null` = not read) and what can be named but not driven. */
        searched?: {
          apps: number;
          programs: number | null;
          hub: number | null;
          music: number | null;
          tracks: Array<{ kind: 'program' | 'hub' | 'music'; name: string; because: string[] }>;
        };
      };
    }>;
    /** While the orb listens: keep the cloud model's connection warm (doc 149 §19.2). Never waits for it. */
    warm(): Promise<{ success: boolean; error?: string; data?: { warming: boolean } }>;
    /** During a turn (listening, thinking, speaking) the orb holds the machine: vectorisation, Theia and DocWatch wait. Renewed while the turn runs. */
    presence(phase: 'listening' | 'thinking' | 'speaking', card: boolean): Promise<{ success: boolean; error?: string }>;
  };
  /** An agent's status card reaches the cockpit THROUGH the renderer's store (main/ipc/cockpitBridgeHandlers, doc 110 §9). */
  cockpit: {
    onExternalUpdate(cb: (req: {
      requestId: string; session: string;
      state: 'working' | 'waiting' | 'done' | 'blocked' | 'closed';
      title?: string; status?: string; detail?: string[]; tree?: string;
      attention?: boolean; pendingMail?: number; source: string; sourceName?: string;
      /** What the transcript measures — absent fields stay absent, never zero. */
      stats?: {
        startedAt?: string; lastAt?: string; files?: number; filesCapped?: boolean;
        subagents?: number; transcript?: string;
      };
      /** Buttons the human can answer with (doc 123 lot 1); the id goes back on cardAction. */
      actions?: Array<{ id: string; tone?: 'primary' | 'default' | 'danger' }>;
      /** When the question stops being asked, ISO — the asker's clock. */
      deadlineAt?: string;
      /** The card takes a typed reply without a mailbox (doc 133 lot 3). */
      replyable?: boolean;
    }) => void): () => void;
    externalUpdateDone(result: { requestId: string; ok: boolean; pinned?: boolean; error?: string }): void;
    /** The human's reply: left in the session's mailbox (`data.file`), or, for a
     *  session whose module takes replies (herdr), sent by that module. */
    reply(payload: { session: string; tree: string; text: string }): Promise<{ success: boolean; error?: string; data?: { file: string } }>;
    /** A button pressed on a card, routed by session prefix to the module that put it there. */
    cardAction(payload: { session: string; actionId: string }): Promise<{ success: boolean; error?: string }>;
    /** The conversation as Markdown, written beside its transcript. `who` names the two voices. */
    exportMarkdown(payload: { transcript: string; title?: string; who?: { human: string; assistant: string } }):
      Promise<{ success: boolean; error?: string; data?: { file: string; turns: number; skipped: number } }>;
    /** Agent sessions kept in a vault as Markdown files DocWatch ingests (doc 132 lot 1). One result per session. */
    keepConversations(payload: { workspaceId: string; items: Array<{ transcript: string; title?: string }> }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        dir: string;
        results: Array<
          | { transcript: string; ok: true; file: string; written: boolean; sections: number; injected: number;
              held: Array<{ section: number; secrets: string[]; words: number; samples: string[] }> }
          | { transcript: string; ok: false; error: string }
        >;
      };
    }>;
    /** The standing keep rules (doc 132 lot 2), each with its last pass receipt (null before the first). */
    keepRules(): Promise<{ success: boolean; error?: string; data?: { rules: AgentKeepRuleView[] } }>;
    /** Asks the human in a native dialog, then keeps the finished sessions of one project folder. */
    keepRuleSet(payload: { projectDir: string; workspaceId: string; vaultName?: string }):
      Promise<{ success: boolean; error?: string; data?: { rule: Omit<AgentKeepRuleView, 'receipt'> } }>;
    /** Removes a rule. What it kept stays in the vault. */
    keepRuleRevoke(payload: { id: string }): Promise<{ success: boolean; error?: string }>;
    /** Runs every rule now; answers when the pass is done. */
    keepRuleRun(): Promise<{ success: boolean; error?: string }>;
    /** What freeing the Claude app's idle conversations WOULD release (doc 110 §13.1). Reads only. */
    agentMemoryScan(): Promise<{ success: boolean; error?: string; data?: { sessions: number; busy: number; hosts: number; bytes: number } }>;
    /** Frees them. `bytes` counts only what the OS confirmed killed. */
    agentMemoryFree(): Promise<{ success: boolean; error?: string; data?: { sessions: number; busy: number; hosts: number; bytes: number } }>;
  };
  /**
   * The Chantier (doc 158). Paths and names only. A session whose transcript
   * could not be read carries its error, never an empty list of files.
   */
  chantier: {
    read(payload: {
      sessions: Array<{ session: string; transcript: string | null; tree: string | null }>;
      trees?: string[];
      windowHours?: number;
    }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        /** `authoredAt`: the author date, kept through a rebase (doc 158 §13); null when unreadable. */
        commits: Array<{ sha: string; at: number; type: string | null; scope: string | null; subject: string; files: string[]; onHead: boolean; authoredAt?: number | null }>;
        docTitles: Record<string, string>;
        /**
         * `shas`: short shas git printed after `git commit` in the session's
         * (and its subagents') tool results — the recorded link to its commits
         * (doc 158 §10). `commands`: the `git commit` commands they ran, with
         * the command's time, whose subject a commit of the window carries
         * (§13). Only the part of the transcript read: floors.
         */
        sessions: Record<string,
          | { ok: true; paths: string[]; relPaths?: string[]; capped: boolean; subagents: string[]; receipt: boolean; shas: string[]; commands?: Array<{ subject: string; at: number }>; tests?: Array<{ at: number | null; command: string | null; outcome: 'red' | 'green' | 'unknown'; failed: number | null; passed: number | null; failing: string[]; cited: string[]; subagent?: string }> }
          | { ok: false; error: string }>;
        gitErrors: Record<string, string>;
        trees: string[];
        /** The window main read, in hours, after clamping. */
        windowHours?: number;
        /** A tree hit the commit cap: the oldest commits of the window are missing. */
        commitsCapped?: boolean;
        /** Sessions of these trees with no cockpit card, found in the harness's folders (doc 158 §12). */
        discovered?: Array<{
          session: string; transcript: string; tree: string | null; title: string | null; seenAt: number;
          result: { ok: true; paths: string[]; relPaths?: string[]; capped: boolean; subagents: string[]; receipt: boolean; shas?: string[]; commands?: Array<{ subject: string; at: number }>; tests?: Array<{ at: number | null; command: string | null; outcome: 'red' | 'green' | 'unknown'; failed: number | null; passed: number | null; failing: string[]; cited: string[]; subagent?: string }> } | { ok: false; error: string };
        }>;
        /** More cardless transcripts matched than were read. */
        discoveredCapped?: boolean;
        /**
         * Which session started which, from the Claude desktop app's records
         * (doc 158 §16). Null or absent = not read. A session missing from
         * the list has no record: its lineage is unknown, not « started by nobody ».
         */
        lineage?: Array<{ session: string; parent: string | null; parentUnread: boolean; title: string | null }> | null;
        lineageCapped?: boolean;
        /**
         * The agent mailbox of every tree read, last 72 h, newest first (doc 158 §20).
         * `from` is a free label, never a proven id. Absent from an older main: not read.
         */
        mail?: Array<{ id: string; tree: string; from: string; to: string; at: number; subject: string; body: string; deliveredTo: string[] }>;
        /** Trees whose mailbox exists and could not be listed: unknown, never empty. */
        mailUnlistable?: string[];
        mailCapped?: boolean;
        /**
         * The settings files the user's agents wrote, `<tree>/.claude/ide-timeline.json`
         * (doc 158 §21), raw; a file that does not parse carries the parser's words.
         */
        views?: Array<{ tree: string; file: string; mtimeMs?: number; raw?: unknown; error?: string }>;
      };
    }>;
  };
  window: {
    /** Operating system: 'darwin' | 'win32' | 'linux' */
    platform: string;
    minimize(): void;
    maximize(): void;
    close(): void;
    /**
     * Flash the taskbar / Dock entry to ask for attention (todo alarms).
     * Never raises or focuses the window — pass false to stop.
     */
    attention(on: boolean): void;
  };

  /** Dynamic version info — all values read from package.json at runtime */
  version: {
    get(): Promise<VersionInfo>;
  };

  /**
   * Security advisories for INSTALLED cartridges, from the signed catalog
   * (main/ipc/hubSecurityHandlers.ts). The only cartridge signal allowed to
   * speak outside MnemoHub, and it installs nothing.
   */
  hubSecurity: {
    /** What should be warned about right now. Empty is never "you are safe". */
    status(): Promise<HubSecurityResult<HubSecurityStatus>>;
    /** Record that the human answered this advisory. It never speaks again. */
    dismiss(key: string): Promise<HubSecurityResult<HubSecurityState>>;
  };

  /** Local engines to update (main/ipc/engineUpdateHandlers.ts). Installs nothing. */
  engineUpdates: {
    status(): Promise<HubSecurityResult<{ items: EngineUpdateItem[] }>>;
    /** "Don't tell me again" for one recipe. Refused for a required update. */
    dismiss(key: string): Promise<HubSecurityResult<{ dismissed: string[] }>>;
  };

  /**
   * The scenario's file moves (main/ipc/scenarioFilingHandlers.ts, doc 164 §5.1).
   * `move` takes at most 8 files into ONE folder memory watches; `undo` puts a
   * whole receipt back and takes the files out of the subject's memory.
   */
  scenario: {
    filing(req: { op: 'list' }): Promise<ScenarioFilingResult<ScenarioFilingList>>;
    filing(req: { op: 'setRoot'; path: string }): Promise<ScenarioFilingResult<{ courseRoot: string }>>;
    /** `receiptId`: the id the panel chose before its first chunk, so a late chunk stays undoable. */
    filing(req: { op: 'move'; files: string[]; destDir: string; receiptId?: string | null }): Promise<ScenarioFilingResult<ScenarioFilingMoved>>;
    filing(req: { op: 'undo'; receiptId: string }): Promise<ScenarioFilingResult<ScenarioFilingUndone>>;
    /** Main opens the OS folder dialog; `setRoot` keeps only the folder this returned. */
    filing(req: { op: 'pickRoot'; title?: string }): Promise<ScenarioFilingResult<{ path: string | null }>>;
    /** A subject folder inside the course root, wherever the root is (another drive included). */
    filing(req: { op: 'makeFolder'; root: string; name: string }): Promise<ScenarioFilingResult<{ path: string }>>;
    /** The course folder in the OS file manager; only a course root is opened. */
    filing(req: { op: 'openRoot'; path: string }): Promise<ScenarioFilingResult<{ path: string }>>;
  };

  /**
   * The programs installed on this computer, as the OS launcher shelf lists
   * them, and launching one — refused in main unless the id is on that shelf.
   */
  externalApps: {
    list(): Promise<ExternalAppsResult<ExternalApp[]>>;
    launch(id: string): Promise<ExternalAppsResult<{ launched: true }>>;
  };
  /**
   * "What's new" — the notes of the running version, shown once per version
   * after an update (main/ipc/whatsNewHandlers.ts). The notes come from the
   * bundle, so they describe THIS binary; the "seen" state is a file in
   * userData, never localStorage. No opt-out: they come back at every update.
   */
  whatsNew: {
    /** Status for `locale`; `page` falls back to English and `pageLocale` says so. */
    status(locale: string, opts?: { newest?: boolean }): Promise<WhatsNewResult<WhatsNewStatus>>;
    /** Mark the running version seen. */
    update(patch: { markSeen?: boolean }): Promise<WhatsNewResult<WhatsNewState>>;
    /** Reveal the on-disk notes folder in the OS file manager. */
    openFolder(): Promise<WhatsNewResult<{ folder: string }>>;
  };

  /** In-app Log viewer — main-process console ring buffer + live stream */
  logs: {
    getRecent(): Promise<{ success: boolean; data?: LogEntry[]; error?: string }>;
    getFilePath(): Promise<{ success: boolean; data?: string; error?: string }>;
    /** Subscribe to live log entries; returns an unsubscribe function. */
    onEntry(cb: (entry: LogEntry) => void): () => void;
    /** One line of renderer telemetry into the app journal (fire-and-forget).
     *  The audio pipeline lives here, so without this everything that explains
     *  what a listener hears reaches DevTools and nowhere else. */
    note(text: string): void;
    /**
     * One renderer FAILURE into the journal, at error level (fire-and-forget).
     *
     * Without it a React crash, a rejected promise or a `console.error` reaches
     * the DevTools of a machine nobody has open — which is why a bug report
     * could name the window and not the error (doc 101 §10).
     */
    error(text: string): void;
  };

  /** Cross-window language sync — see main/ipc/localeHandlers.ts */
  locale: {
    /** Broadcast this window's language change to every other open window. */
    setLanguage(lang: string): void;
    /** Subscribe to a language change broadcast by another window; returns an unsubscribe function. */
    onLanguageChanged(cb: (lang: string) => void): () => void;
  };

  profile: {
    has(): Promise<boolean>;
    get(): Promise<unknown>;
    save(profile: unknown): Promise<boolean>;
    reset(): Promise<boolean>;
    clearSetupTodoStep(step: string): Promise<boolean>;
  };

  system: {
    factoryWipe(): Promise<{ success: boolean; error?: string }>;
    exportBackup(destPath: string, walletPassphrase?: string): Promise<{ success: boolean; error?: string }>;
    restoreBackup(zipPath: string, walletPassphrase?: string): Promise<{ success: boolean; error?: string; walletRestored?: boolean }>;
    restart(): Promise<{ success: boolean; error?: string }>;
    /** Signals that the UX finished loading; releases the main-process heavy-boot latch. */
    uiReady(): Promise<{ success: boolean }>;
    /** Seconds since the last user input on the machine (OS powerMonitor). `success: false` = unknown, never 0. */
    idleSeconds(): Promise<{ success: boolean; seconds?: number; error?: string }>;
    agentPort(): Promise<{ success: boolean; status?: AgentPortStatus; error?: string }>;
  };

  conversation: {
    list(): Promise<ConversationMeta[]>;
    get(id: string): Promise<ConversationData | null>;
    save(conv: ConversationData): Promise<boolean>;
    /** Delete a conversation; with forgetMemory, also purge its mirrored chronicle from the vaults */
    delete(id: string, forgetMemory?: boolean): Promise<boolean>;
    /** List available vaults for vectorization target */
    listVaults(): Promise<{
      success: boolean;
      /**
       * `name` is the manifest's displayName, sent back as a key. An app's
       * sandbox or a Memory Pack carries its marker: `vaultLabel` names it.
       */
      vaults: {
        id: string; name: string; state: string; chronicleCount: number;
        appSandbox?: { appId: string };
        knowledgePack?: { appId: string; pack: string };
      }[];
      error?: string;
    }>;
    /** Vectorize a conversation into a target vault */
    vectorize(convId: string, targetVaultId: string): Promise<{
      success: boolean;
      chronicleId?: number;
      unchanged?: boolean;
      error?: string;
      /** Vectorisation is parked (the voice holds the card): one pass when it goes on (doc 178 §9). */
      deferred?: boolean;
    }>;
    /** [LIVE-MEMORY] Human-gated: memorize the whole conversation history (idempotent) */
    backfill(): Promise<{ scanned: number; updated: number; unchanged: number; failed: number; flipped: number; facts: number }>;
    /** [CONV-FACTS] Extract durable facts of ONE conversation into atomic, individually-retrievable PROFILE chronicles */
    extractFacts(convId: string, targetVaultId?: string, force?: boolean): Promise<{ success: boolean; factCount?: number; unchanged?: boolean; skipped?: string; error?: string }>;
    /** Extract plain text from an attached document (PDF/DOCX/MD/…) for inline analysis.
     *  `forceOcr` re-analyses every page image, ignoring a poor embedded text layer. */
    extractDocument(filePath: string, opts?: { forceOcr?: boolean; full?: boolean }): Promise<{
      success: boolean;
      data?: { name: string; ext: string; text: string; truncated: boolean; chapters?: { title: string; offset: number }[] };
      error?: string;
    }>;
    /** Download a remote document (PDF/EPUB/JSON/…) to a managed local file for import.
     *  `filename` names the saved file when the URL basename has no usable extension.
     *  `appId` is the cartridge that asked: the bridge passes the id it resolved. */
    downloadDocument(url: string, filename?: string, appId?: string): Promise<{
      success: boolean;
      data?: { path: string; name: string; bytes: number };
      error?: string;
    }>;
    /** Render one PDF page to a JPEG (base64) — reader side-by-side compare view */
    renderPdfPage(filePath: string, page: number): Promise<{
      success: boolean;
      data?: { image: string; pages: number; w: number; h: number };
      error?: string;
    }>;
  };

  /**
   * App update download. The dialogs themselves are native (main/autoUpdate.ts);
   * this is only the part a native message box cannot do — showing the transfer
   * while it runs.
   */
  update: {
    /** `data: null` = nothing is downloading. That is an answer, not an error. */
    state(): Promise<{ success: boolean; data: UpdateDownload | null }>;
    /** Live snapshots; returns an unsubscribe function. */
    onProgress(cb: (p: UpdateDownload) => void): () => void;
    /** Stable or beta, and whether this build updates itself at all. */
    getChannel(): Promise<{ success: boolean; data?: UpdateChannelStatus; error?: string }>;
    /** Keeps the choice on disk, then checks the chosen channel at once. */
    setChannel(channel: UpdateChannelStatus['channel']): Promise<{ success: boolean; data?: UpdateChannelStatus; error?: string }>;
    /** Look for a newer release now; an offer opens the usual dialog, even after "Later". */
    checkNow(): Promise<{ success: boolean; data?: UpdateCheckNowResult; error?: string }>;
  };

  /** [QUIT-CONSOLIDATION] "Consolidate before closing?" prompt. */
  quit: {
    /** `owner: false` → this window's close does not end the session (cartridge
     *  window, extra display window): `pending` is forced to 0, so no prompt. */
    getState(): Promise<{
      success: boolean;
      owner: boolean;
      pending: number;
      config: QuitConsolidationConfig;
      /** MEASURED estimate; a null leg means "never measured here" — say so, don't guess. */
      estimate?: { conversations: number; factsSeconds: number | null; dreamSeconds: number | null };
      /**
       * Whether AUTO's pinned local route has a model ready. Absent means nobody
       * asked (an older main, a non-owner window), which is not the same answer
       * as `false` and must not be shown as one.
       */
      localReady?: boolean;
      error?: string;
    }>;
    getConfig(): Promise<{ success: boolean; config: QuitConsolidationConfig }>;
    setConfig(config: QuitConsolidationConfig): Promise<{ success: boolean; config: QuitConsolidationConfig }>;
    runConsolidation(options: { facts: boolean; dream: boolean }, forceLocal?: boolean): Promise<{ success: boolean; result?: { facts?: number; factsAborted?: boolean; dream?: string; skipped?: string }; error?: string }>;
    /** `on: false` undoes a requested close ("let it finish"). */
    abort(on?: boolean): Promise<{ success: boolean; aborting?: boolean }>;
    /**
     * `lines` are new terminal lines since the previous event, oldest first.
     * `stage: 'model_load'` says the leg is waiting on weights rather than
     * working, which is the difference between a slow pass and a hung one.
     */
    onProgress(cb: (p: { phase: 'facts' | 'dream' | 'done'; stage?: 'model_load'; detail?: string; lines?: string[] }) => void): () => void;
  };

  /**
   * Conversation recorder — the microphone and the system mix, two tracks.
   *
   * The renderer owns both audio graphs; main owns the files. `chunk` carries
   * one second of Int16 PCM at 16 kHz per call.
   */
  /**
   * The enrolled voice of whoever owns this machine.
   *
   * 🚨 No vector crosses in either direction: gestures and codes go out,
   * dates, labels and scores come back.
   */
  voiceprint: {
    status(): Promise<{ success: boolean; data?: VoiceprintStatus; error?: string }>;
    downloadModel(): Promise<{ success: boolean; data?: { ready: boolean }; error?: string }>;
    pauseDownload(): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }>;
    deleteModel(): Promise<{ success: boolean; data?: { ready: boolean }; error?: string }>;
    onDownload(cb: (e: { job: VoiceModelJob | null; ready: boolean }) => void): () => void;
    enrolFromSession(req: { sessionId: string; label?: string; fromMs?: number; code?: string }):
      Promise<{ success: boolean; data?: { sample: VoiceSampleRow }; error?: string }>;
    /** Enrol from audio the window just recorded: 16 kHz mono WAV. */
    enrolFromWav(req: { wav: ArrayBuffer; label?: string; code?: string }):
      Promise<{ success: boolean; data?: { sample: VoiceSampleRow }; error?: string }>;
    /** Score a clip the orb heard: OBSERVATION ONLY, for the journal (doc 31 §13.6). */
    checkClip(wav: ArrayBuffer): Promise<{ success: boolean; data?: { verdict: 'owner' | 'near' | 'other' | null; score: number | null; skipped?: 'SIDECAR_COLD' | 'SIDECAR_BUSY' | 'NOT_MEASURABLE' }; error?: string }>;
    removeSample(id: string): Promise<{ success: boolean; data?: { removed: boolean }; error?: string }>;
    forget(): Promise<{ success: boolean; error?: string }>;
    promote(req: { id: string; label?: string; code?: string }):
      Promise<{ success: boolean; data?: { sample: VoiceSampleRow }; error?: string }>;
    dismissNearMiss(id: string): Promise<{ success: boolean; error?: string }>;
    /** 🚨 The recovery codes are returned here and never again. */
    guardSetup(): Promise<{ success: boolean; data?: { secret: string; uri: string; recoveryCodes: string[] }; error?: string }>;
    guardConfirm(code: string): Promise<{ success: boolean; data?: { active: boolean }; error?: string }>;
    guardDisable(code: string): Promise<{ success: boolean; data?: { active: boolean }; error?: string }>;
    /** Checks a code NOW; the one-use pass (5 min) is what a later gesture sends as its `code`. */
    guardPass(code: string): Promise<{ success: boolean; data?: { pass: string }; error?: string }>;
  };

  recorder: {
    capabilities(): Promise<{ success: boolean; data?: RecorderCapabilities; error?: string }>;
    /**
     * `meeting`: the appointment on at REC (doc 153 §5). `mode`: absent = a
     * conversation, `'music'` = a music take (doc 249 §6). Errors: BAD_MODE,
     * SYSTEM_AUDIO_UNSUPPORTED (music on a machine without loopback), ALREADY_RECORDING.
     */
    start(systemAudio: boolean, meeting?: RecordingMeetingDTO, mode?: 'conversation' | 'music'): Promise<{ success: boolean; data?: { id: string; dir: string; startedAt: string }; error?: string }>;
    /** A `mix` chunk (music take) says its measured `format` with every chunk. */
    chunk(track: 'me' | 'them' | 'mix', pcm: ArrayBuffer, format?: { sampleRate: number; channels: number }): Promise<{ success: boolean; error?: string }>;
    /** NO_SOUND_CAPTURED: a music take that never received a sample, nothing kept. */
    stop(): Promise<{ success: boolean; data?: RecordingSession; error?: string }>;
    list(): Promise<{ success: boolean; data?: { sessions: RecordingSession[]; active: { id: string; dir: string; startedAt: string; systemAudio: boolean; kind?: 'conversation' | 'music' } | null; transcribing: TranscribeJob | null; readiness: TranscribeReadiness; live: MeetingLiveState | null; batches: RecorderBatch[]; batchesUnreadable: boolean; queue: RecorderQueueState | null }; error?: string }>;
    delete(id: string): Promise<{ success: boolean; error?: string }>;
    /** Delete the WAV copy of transcribed sessions, keep their transcripts. Answers per session. */
    deleteAudio(ids: string[]): Promise<{ success: boolean; data?: { results: { id: string; ok: boolean; error?: string; freedBytes?: number }[]; freedBytes: number }; error?: string }>;
    /** Name a recording, or clear its name with an empty string. */
    rename(id: string, label: string): Promise<{ success: boolean; data?: { session: RecordingSession }; error?: string }>;
    reveal(id: string): Promise<{ success: boolean; error?: string }>;
    /** Resolves when the whole job ends. Progress arrives on `onTranscribe`. */
    transcribe(id: string, modelId: string, lang?: string): Promise<{ success: boolean; data?: { lines: number; filed?: boolean; fileError?: string }; error?: string }>;
    cancelTranscribe(): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }>;
    transcript(id: string): Promise<{ success: boolean; data?: TranscriptResult; error?: string }>;
    /** A slice of one track as a playable WAV. Capped at 60 s in main. */
    excerpt(id: string, track: 'me' | 'them' | 'solo' | 'mix', fromMs: number, durationMs: number): Promise<{ success: boolean; data?: { wav: ArrayBuffer }; error?: string }>;
    /** Files AND folders: a folder becomes a batch (doc 112 §13). Progress on `onImport`. */
    import(paths: string[]): Promise<{ success: boolean; data?: RecorderImportResult; error?: string }>;
    /** `folder: true` opens a folder dialog instead of a file one. */
    pickAudio(opts?: { folder?: boolean }): Promise<{ success: boolean; data?: { paths: string[] }; error?: string }>;
    /** Import progress, WHOLE at each push; null when the import ends. */
    onImport(cb: (p: RecorderImportProgress | null) => void): () => void;
    /** Put sessions on the transcription line. Answers the line. */
    queueStart(ids: string[], modelId: string): Promise<{ success: boolean; data?: { queue: RecorderQueueState }; error?: string }>;
    queueStop(): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }>;
    /** The line, WHOLE at each push. */
    onQueue(cb: (e: { queue: RecorderQueueState | null }) => void): () => void;
    /** Rename a batch or choose its vault; `labels` travel with a vault. */
    batchUpdate(req: { id: string; name?: string; vault?: { workspaceId: string; name: string } | null; labels?: RecorderDocumentLabels }):
      Promise<{ success: boolean; data?: { batch: RecorderBatch; filed: number; fileFailed: { name: string; error: string }[] }; error?: string }>;
    /**
     * Folders (doc 112 §18). `create` answers `batch`; `move` answers per
     * session (`results`) and what it filed into the folder's vault; `delete`
     * answers `released`, or PARTIAL with the recordings that could not leave.
     */
    folders(req: { op: 'create'; name?: string } | { op: 'move'; ids: string[]; folderId: string | null } | { op: 'delete'; id: string }):
      Promise<{ success: boolean; data?: {
        batch?: RecorderBatch;
        results?: { id: string; ok: boolean; error?: string }[];
        filed?: number;
        fileFailed?: { name: string; error: string }[];
        released?: number;
        failed?: { id: string; ok: boolean; error?: string }[];
      }; error?: string }>;
    onTranscribe(cb: (e: TranscribeEvent) => void): () => void;
    /** Start the live view of the recording in flight (a gesture: it loads a model). */
    liveStart(req?: { lang?: string; modelId?: string }): Promise<{ success: boolean; data?: MeetingLiveState; error?: string }>;
    liveStop(): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }>;
    /** The live view, WHOLE at each push; null when it ends. */
    onLive(cb: (state: MeetingLiveState | null) => void): () => void;
  };

  /** Speech-to-text (hybrid: local Whisper + cloud). */
  stt: {
    status(modelId?: string): Promise<{ success: boolean; data?: { cloudReady: boolean; cloudProvider: string; localReady: boolean; gpuEngineReady: boolean; gpuDevice: string; gpuHasNvidia: boolean; gpuCudaLibs: boolean; gpuEngineUpdate?: { level: 'proposed' | 'required'; state: 'stale' | 'unknown'; installed: string | null; declared: string } | null; npu?: { hint: boolean; seen: boolean | null; prepared: boolean } | null } }>;
    transcribeCloud(wav: ArrayBuffer, lang?: string): Promise<{ success: boolean; text?: string; error?: string }>;
    /** `context`: the orb's own closing question, Whisper's prompt (GPU engine only). */
    transcribeLocal(pcm: ArrayBuffer, lang?: string, modelId?: string, context?: string): Promise<{ success: boolean; text?: string; error?: string }>;
    downloadLocal(modelId?: string, label?: string): Promise<{ success: boolean; error?: string }>;
    deleteLocal(modelId: string): Promise<{ success: boolean; error?: string }>;
    onDownloadProgress(cb: (p: unknown) => void): () => void;
    setupGpu(label?: string): Promise<{ success: boolean; device?: string; error?: string }>;
    warmGpu(modelId?: string): Promise<{ success: boolean; device?: string; error?: string }>;
    enableGpu(label?: string): Promise<{ success: boolean; device?: string; error?: string }>;
    onSetupGpuProgress(cb: (p: { pct: number; stage?: string }) => void): () => void;
    /** [DOC-31 §12.11] `who` names the surface that asks, for main's journal (the sidecar holds one stream). */
    streamStart(modelId: string, lang?: string, who?: string, context?: string): Promise<{ success: boolean; error?: string }>;
    streamChunk(pcm: ArrayBuffer): Promise<{ success: boolean; error?: string }>;
    /** [DOC-31 §12.10] Run the final pass now, during the silence, and hold it under `id`. */
    streamPeek(id: string): Promise<{ success: boolean; held?: boolean; text?: string; skipped?: string; ms?: number; queuedMs?: number; coveredTo?: number; error?: string }>;
    /** `reuse`: the id of a held pass to serve, when nobody spoke since it was asked. */
    streamStop(opts?: { reuse?: string }): Promise<{ success: boolean; text?: string; final?: 'peek' | 'recomputed' | 'fresh' | 'tail'; why?: string; tail?: string; ms?: number; error?: string }>;
    /** [DOC-31 §12.9] heardTo / coveredTo: seconds of audio since the stream started; stepMs: the sidecar's read. */
    onStreamPartial(cb: (p: { committed: string; partial: string; heardTo?: number; coveredTo?: number; stepMs?: number }) => void): () => void;
    onStreamStage(cb: (p: { stage: 'starting' | 'checking' | 'loading' | 'ready' }) => void): () => void;
  };

  /** Premium text-to-speech (ElevenLabs). */
  tts: {
    /** B5: the key lives in keys.enc; `apiKey` is only for a copy the renderer still holds (migrated on use). */
    elevenVoices(apiKey?: string): Promise<{ success: boolean; data?: { id: string; name: string }[]; error?: string }>;
    /** Store (or clear, with '') the ElevenLabs key; `persisted: false` carries the B4 refusal code. */
    elevenSetKey(key: string): Promise<{ success: boolean; data?: { persisted: boolean; configured: boolean; code?: string; message?: string }; error?: string }>;
    /** THAT a key exists, never the key; `secure` = this machine can seal one. */
    elevenKeyState(): Promise<{ success: boolean; data?: { configured: boolean; secure: boolean }; error?: string }>;
    /** `protectedVaults` refuses the cloud voice for text grounded in a protected vault. */
    elevenSpeak(text: string, voiceId: string, apiKey?: string, modelId?: string, protectedVaults?: string[]): Promise<{ success: boolean; pcmBase64?: string; sampleRate?: number; error?: string }>;
    /** The reference sample as it is ON DISK — `at` is its mtime, `seconds` its
     *  length. null = none. Never inferred from a renderer flag: a save that
     *  silently fails leaves the PREVIOUS sample in place, and a boolean cannot
     *  tell that apart from a fresh one. */
    localStatus(engine: string): Promise<{ success: boolean; data?: { ready: boolean; hasSpeaker?: boolean; speaker?: { at: string; seconds: number } | null; update?: { level: 'proposed' | 'required'; state: 'stale' | 'unknown'; installed: string | null; declared: string } | null }; error?: string }>;
    /** `cancelled: true` = the user stopped it; not an error to report. */
    localDownload(engine: string): Promise<{ success: boolean; cancelled?: boolean; error?: string }>;
    /** Stop an install in flight. Key: an engine id ('piper', 'qwen3', 'chatterbox', …) or `piper-voice:<id>`. */
    localCancel(job: string): Promise<{ success: boolean; stopped: boolean }>;
    /** Installs running right now, with their last position. A reloaded window
     *  has missed every pushed progress event and can only ask main. */
    localJobs(): Promise<{ success: boolean; data?: { jobs: Array<{ key: string; label: string; pct: number; stage?: string }> }; error?: string }>;
    /** `expressivity` shapes how ANIMATED this chunk lands (1 = the engine's own
     *  default); engines without a delivery knob ignore it. See
     *  expressivityForChunk in ttsChunking.
     *  `exaggeration` is the GLOBAL setting instead — baked into the voice
     *  conditioning, so it must not move between the chunks of one read.
     *  `flow` (doc 31 §12.7): `stream` asks the resident engine (Qwen3) for the
     *  head of the chunk as soon as it is ready; a reply carrying `more` has a rest, fetched by
     *  calling again with `continuation` set to that token. */
    localSpeak(engine: string, text: string, voice: string, speed?: number, expressivity?: number, exaggeration?: number, flow?: { stream?: boolean; continuation?: string; clone?: string }): Promise<{ success: boolean; pcmBase64?: string; sampleRate?: number; more?: string; error?: string }>;
    /** The voice studio (doc 181 §10): whether a voice can be designed here, and which talker the server holds. */
    designStatus(): Promise<{ success: boolean; data?: { engine: boolean; model: boolean; resident: 'base' | 'design' | null }; error?: string }>;
    /** One take of a described voice: the WAV to play and the facts the stage shows. Nothing is written. `pin` keeps a chosen take alive. */
    designTake(req: { traits: string[]; free: string; lang: string; seed?: number; pin?: string }): Promise<{ success: boolean; data?: DesignTake; error?: string }>;
    /** Keep a take under a name, as a voice of the library. */
    designKeep(takeId: string, label: string): Promise<{ success: boolean; data?: DesignedVoice; error?: string }>;
    /** The voices the studio made and the person kept, newest first. */
    designList(): Promise<{ success: boolean; data?: DesignedVoice[]; error?: string }>;
    /** A kept voice's take, as a base64 WAV, to hear it again. */
    designSample(name: string): Promise<{ success: boolean; data?: string; error?: string }>;
    /** Remove a kept voice (only one the studio made). */
    designRemove(name: string): Promise<{ success: boolean; error?: string }>;
    /** Mark or unmark a kept voice as a favorite (favorites are listed first). */
    designFavorite(name: string, favorite: boolean): Promise<{ success: boolean; data?: DesignedVoice; error?: string }>;
    /** Rename a kept voice: its label only, the clone name avatars wear stays. */
    designRename(name: string, label: string): Promise<{ success: boolean; data?: DesignedVoice; error?: string }>;
    /** End a design session: takes not kept are dropped, the design talker leaves the card. */
    designRelease(): Promise<{ success: boolean; error?: string }>;
    localWarm(engine: string): Promise<{ success: boolean; error?: string }>;
    piperCatalog(): Promise<{ success: boolean; data?: Array<{ id: string; langCode: string; langName: string; langNative: string; name: string; quality: string; numSpeakers: number }>; error?: string }>;
    piperInstalled(): Promise<{ success: boolean; data?: { voices: string[] }; error?: string }>;
    clones(): Promise<{ success: boolean; data?: { clones: Array<{ name: string; seconds: number; isDefault: boolean; warning: string | null }> }; error?: string }>;
    piperDownloadVoice(voiceId: string): Promise<{ success: boolean; error?: string }>;
    onLocalProgress(cb: (p: { engine: string; data: unknown }) => void): () => void;
    /** Save the voice sample every cloning engine shares; replies with what actually landed on disk. */
    recordSpeaker(wav: ArrayBuffer): Promise<{ success: boolean; data?: { speaker: { at: string; seconds: number } | null }; error?: string }>;
    /** What the retired XTTS still occupies on the disk, the voice left out; null = nothing (doc 31 §13.6). */
    xttsLeftover(): Promise<{ success: boolean; data?: { bytes: number | null }; error?: string }>;
    /** Remove the retired XTTS on the person's click. The recorded voice is kept. */
    xttsFree(): Promise<{ success: boolean; data?: { freedBytes: number | null }; error?: string }>;
  };

  /** The orb's notebook (doc 207): the decision model's flags, the person's labels, the share to the common dataset. */
  orbNotebook: {
    status(): Promise<{ success: boolean; error?: string; data?: { supported: boolean; ready: boolean; enabled: boolean; bytes: number; installing: { pct: number } | null; threshold: number; stats: { read: number; flags: number; labelled: number; commands: number; precision: number | null; kindAgreement: number | null; shared: number; days: number; flagsPerDayMedian: number | null }; hasToken: boolean; dataset: string } }>;
    install(): Promise<{ success: boolean; error?: string }>;
    remove(): Promise<{ success: boolean; error?: string }>;
    setEnabled(enabled: boolean): Promise<{ success: boolean; error?: string }>;
    observe(req: { text: string; router: string; lang?: string }): Promise<{ success: boolean; error?: string; data?: { skipped: string } | { kind: string; confidence: number; flagged: boolean } }>;
    list(): Promise<{ success: boolean; error?: string; data?: { entries: { id: string; at: number; text: string; lang: string; router: string; d1: string; confidence: number; label?: { verdict: 'command' | 'no'; kind?: string; at: number }; rewrite?: string; share?: { state: 'never'; at: number } | { state: 'shared'; at: number; pr: string } }[]; stats: { read: number; flags: number; labelled: number; commands: number; precision: number | null; kindAgreement: number | null; shared: number; days: number; flagsPerDayMedian: number | null }; learned: { id: string; word: string; term: string; lang: string; target: string; targetLabel: string; entryId: string; sentence: string; at: number }[] } }>;
    /** The words the person taught the orb (doc 207 §14), for the catalogue the router reads. */
    learned(): Promise<{ success: boolean; error?: string; data?: { words: { id: string; word: string; term: string; lang: string; target: string; targetLabel: string; entryId: string; sentence: string; at: number }[] } }>;
    /** Keeps a word the person clicked on a line answered « command ». The guards ran in the renderer. */
    learn(req: { entryId: string; word: string; term: string; lang: string; target: string; targetLabel: string }): Promise<{ success: boolean; error?: string; data?: { id: string; word: string; term: string; lang: string; target: string; targetLabel: string; entryId: string; sentence: string; at: number } }>;
    /** Forgets a learned word. */
    unlearn(id: string): Promise<{ success: boolean; error?: string }>;
    label(id: string, verdict: 'command' | 'no' | null, kind?: string): Promise<{ success: boolean; error?: string; data?: { id: string; at: number; text: string; lang: string; router: string; d1: string; confidence: number; label?: { verdict: 'command' | 'no'; kind?: string; at: number }; rewrite?: string; share?: { state: 'never'; at: number } | { state: 'shared'; at: number; pr: string } } }>;
    rewrite(id: string, text: string): Promise<{ success: boolean; error?: string; data?: { id: string; at: number; text: string; lang: string; router: string; d1: string; confidence: number; label?: { verdict: 'command' | 'no'; kind?: string; at: number }; rewrite?: string; share?: { state: 'never'; at: number } | { state: 'shared'; at: number; pr: string } } }>;
    never(id: string, never: boolean): Promise<{ success: boolean; error?: string; data?: { id: string; at: number; text: string; lang: string; router: string; d1: string; confidence: number; label?: { verdict: 'command' | 'no'; kind?: string; at: number }; rewrite?: string; share?: { state: 'never'; at: number } | { state: 'shared'; at: number; pr: string } } }>;
    preview(ids: string[], contributor?: string): Promise<{ success: boolean; error?: string; data?: { content: string; ids: string[]; account: string | null; tokenVerdict: string; dataset: string } }>;
    share(ids: string[], previewed: string, contributor?: string): Promise<{ success: boolean; error?: string; data?: { pr: string } }>;
    onInstallProgress(cb: (p: { pct: number }) => void): () => void;
    onChanged(cb: () => void): () => void;
  };

  /** The local image reader (LFM3-VL): lets the local route read attached images, as text. */
  vision: {
    status(): Promise<{ success: boolean; data?: { supported: boolean; ready: boolean; bytes: number; installing: { pct: number; stage?: string } | null }; error?: string }>;
    download(): Promise<{ success: boolean; error?: string }>;
    remove(): Promise<{ success: boolean; error?: string }>;
    onDownloadProgress(cb: (p: { pct: number; stage?: string }) => void): () => void;
  };

  /**
   * Local OCR engines (RapidOCR / MinerU / GLM-OCR / LightOnOCR) for scanned PDFs and images.
   * `available: false` = this machine cannot run the engine (`reason` says why);
   * absent = runnable. `blurb` absent = the line follows `gpu` (heavy / light).
   */
  ocr: {
    engines(): Promise<{ success: boolean; data?: { engines: { id: string; label: string; gpu: boolean; blurb?: 'light' | 'heavy' | 'glm' | 'lighton'; available?: boolean; reason?: 'PLATFORM' }[]; active: string; pendingPdfs?: number }; error?: string }>;
    status(engine: string): Promise<{ success: boolean; data?: { ready: boolean; update?: { level: 'proposed' | 'required'; state: 'stale' | 'unknown'; installed: string | null; declared: string } | null }; error?: string }>;
    download(engine: string): Promise<{ success: boolean; error?: string }>;
    installState(): Promise<{ success: boolean; data?: { engine: string; pct: number; stage?: string } | null }>;
    setActive(engine: string): Promise<{ success: boolean; error?: string }>;
    extract(filePath: string, engine?: string): Promise<{ success: boolean; data?: { text: string }; error?: string }>;
    deleteEngine(engine: string): Promise<{ success: boolean; error?: string }>;
    /** Doc 240: read the chosen pages (0-based) with one engine, page by page and timed. `total` null = an image. */
    trial(req: { filePath: string; engine: string; pages?: number[]; trialId: string }): Promise<{ success: boolean; data?: { pages: { index: number; text: string; seconds: number }[]; total: number | null; cancelled: boolean }; error?: string }>;
    /** Doc 240: the original page as a base64 JPEG. `pages` null = an image. */
    previewPage(req: { filePath: string; page: number; engine?: string }): Promise<{ success: boolean; data?: { image: string; pages: number | null }; error?: string }>;
    /** Stops the trial `trialId`: the pages already read come back, `cancelled: true`. */
    cancelTrial(trialId: string): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }>;
    onDownloadProgress(cb: (p: { engine: string; pct: number; stage?: string }) => void): () => void;
    /** Queue position, then page-by-page progress, correlated by file path. */
    onProgress(cb: (p: OcrProgressEvent) => void): () => void;
  };

  /**
   * Local models resident in RAM/VRAM. `approxBytes` / `device` are null when
   * unknown — render "—", never a stand-in 0.
   */
  runtime: {
    /** `cloudCalls` is absent from a main that does not list them: a screen then draws no call, having none to draw. */
    list(): Promise<{ success: boolean; data?: { runtimes: LoadedRuntimeInfo[]; cloudCalls?: CloudCallInfo[] }; error?: string }>;
    unload(id: string, force?: boolean): Promise<{ success: boolean; data?: { dropped: boolean; runtimes: LoadedRuntimeInfo[] }; error?: string }>;
    unloadIdle(): Promise<{ success: boolean; data?: { unloaded: string[]; skipped: string[]; runtimes: LoadedRuntimeInfo[] }; error?: string }>;
    /** Other apps holding memory, grouped by name. Read only. `apps: null` = could not enumerate. */
    otherApps(): Promise<{ success: boolean; data?: { apps: Array<{ name: string; bytes: number; processes: number }> | null }; error?: string }>;
  };

  /** Reclaimable disk. `purge` is destructive and irreversible. */
  storage: {
    /**
     * Measures (a 20 GB walk), or with `{ cached: true }` answers from the last
     * measurement of the session without walking: `data: null` = never measured.
     * `adjustedAt` = a delete elsewhere was taken off the figure since `measuredAt`.
     */
    usage(opts?: { cached?: boolean }): Promise<{ success: boolean; data?: { targets: PurgeTargetInfo[]; measuredAt: number; adjustedAt: number | null } | null; error?: string }>;
    purge(id: string): Promise<{ success: boolean; data?: { freedBytes: number | null; targets: PurgeTargetInfo[]; measuredAt: number; adjustedAt: number | null }; error?: string }>;
    purgeSafe(): Promise<{ success: boolean; data?: { purged: string[]; freedBytes: number; targets: PurgeTargetInfo[]; measuredAt: number; adjustedAt: number | null }; error?: string }>;
    /** The absolute folder every downloaded model lands in (`~/.mnemosyne/models`). */
    modelsDir(): Promise<{ success: boolean; data?: { path: string }; error?: string }>;
    /** Opens that folder in the OS file manager, creating it first. Error: `OPEN_FAILED`. */
    openModelsDir(): Promise<{ success: boolean; error?: string }>;
  };

  dialog: {
    /**
     * The absolute path of a dropped or picked File (`webUtils.getPathForFile`;
     * `File.path` was removed in Electron 32). Synchronous, no IPC. Returns ''
     * for a File that has no path on disk (built in memory, dragged from a page).
     */
    pathForFile?(file: File): string;
    /** `startIn` may be home-relative; main resolves and never returns it. */
    selectFolder(opts?: { title?: string; startIn?: string }): Promise<string | null>;
    /**
     * File counts per extension (no dot), for the extensions DocWatch reads only,
     * in `data`. A folder that cannot be listed answers `FOLDER_UNREADABLE`,
     * never an empty count.
     */
    scanFolderExtensions(dirPath: string): Promise<{ success: boolean; data?: Record<string, number>; error?: string }>;
    selectFile(filters?: { name: string; extensions: string[] }[], opts?: { startIn?: string }): Promise<string | null>;
    readFile(filePath: string): Promise<{ success: boolean; content?: string; error?: string }>;
    /** A streaming `mnemo-media://` URL for one film or sound, past readFile's 50 MB ceiling.
     *  PATH_OUTSIDE_HOME · CREDENTIAL_FILE · NOT_A_FILM_OR_SOUND · NOT_FOUND. */
    mediaUrl(filePath: string): Promise<{ success: boolean; data?: { url: string; kind: 'video' | 'audio' }; error?: string }>;
    showSaveDialog(options?: unknown): Promise<string | null>;
    writeFile(filePath: string, content: string): Promise<{ success: boolean; error?: string }>;
    /** `statFailed` marks an entry whose stat could not be read: its size and times are zeros nobody measured (D10). */
    readDir(dirPath: string): Promise<{ success: boolean; files?: { name: string; isDirectory: boolean; path: string; sizeBytes?: number; mtime?: number; ctime?: number; statFailed?: true }[]; error?: string }>;
    /** OS clipboard write via Electron (navigator.clipboard rejects here). */
    copyText(text: string): Promise<{ success: boolean; error?: string }>;
    openInOS(filePath: string): Promise<{ success: boolean; error?: string }>;
    openFileExternal(filePath: string): Promise<{ success: boolean; error?: string }>;
    mkdir(dirPath: string): Promise<{ success: boolean; error?: string }>;
    /** Bytes (base64) into an app's own folder (`…/Mnemosyne Apps/<app>`), by a relative path; never over a file. */
    writeAppBytes(req: { folder: string; rel: string; base64: string }): Promise<{ success: boolean; error?: string; data?: { path: string; bytes: number } }>;
    cloneRepo(repoUrl: string, destPath: string): Promise<{ success: boolean; error?: string; path?: string }>;
    deleteFile(filePath: string): Promise<{ success: boolean; error?: string }>;
    rename(oldPath: string, newPath: string): Promise<{ success: boolean; error?: string }>;
    deleteDirectory(dirPath: string): Promise<{ success: boolean; error?: string }>;
    deleteProjectDir(dirPath: string): Promise<{ success: boolean; error?: string }>;
    exportPdf(title: string, htmlContent: string): Promise<{ success: boolean; canceled?: boolean; error?: string }>;
    exportImage(req: { dataUrl?: string; bytes?: Uint8Array; kind?: 'png' | 'jpeg' | 'webp'; filePath: string }): Promise<{ success: boolean; error?: string; data?: { path: string; bytes: number } }>;
    exportBoardPdf(req: { html: string; filePath: string; widthMm?: number; heightMm?: number }): Promise<{ success: boolean; error?: string; data?: { path: string; bytes: number; pictures: number } }>;
  };

  display: {
    getAll(): Promise<unknown[]>;
    openOnDisplay(index: number): Promise<void>;
    closeOnDisplay(index: number): Promise<void>;
    getOpenWindows(): Promise<number[]>;
    duplicate(displayIndex: number): Promise<void>;
  };

  layout: {
    save(displayId: number, layout: unknown): Promise<{ success: boolean; error?: string }>;
    /** Synchronous twin of `save`, for `beforeunload` — see useLayoutPersistence. */
    saveSync(displayId: number, layout: unknown): void;
    get(displayId: number): Promise<{ widgets: unknown[]; savedAt: string } | null>;
    savePreset(name: string, widgets: unknown): Promise<{ success: boolean; id: string }>;
    loadPreset(presetId: string): Promise<{ id: string; name: string; widgets: unknown[]; createdAt: string } | null>;
    listPresets(): Promise<{ id: string; name: string; createdAt: string; updatedAt: string }[]>;
    deletePreset(presetId: string): Promise<{ success: boolean }>;
  };

  weather: {
    get(city: string): Promise<{
      success: boolean;
      error?: string;
      data?: { city: string; country?: string; tempC: number; weatherCode: number; isDay: boolean };
    }>;
    getForecast(city: string): Promise<{
      success: boolean;
      error?: string;
      data?: {
        city: string;
        country?: string;
        days: Array<{
          date: string;
          weatherCode: number;
          tempMaxC: number;
          tempMinC: number;
          precipitationProbability?: number;
        }>;
      };
    }>;
    /**
     * The orb's weather card (main/weather/metWeather): the place the
     * geocoder TOOK (label = which one), hour by hour, every missing value
     * null — never 0. Errors: EMPTY_PLACE, PLACE_NOT_FOUND,
     * GEOCODER_UNREACHABLE, FORECAST_UNREACHABLE, FORECAST_UNREADABLE.
     */
    hourly(req: { place: string; lang?: string }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        place: { query: string; name: string; label: string; lat: number; lon: number };
        now: { time: string; temperature: number | null; symbol: string | null; precipitation: number | null; windSpeed: number | null };
        hours: Array<{ time: string; temperature: number | null; symbol: string | null; precipitation: number | null }>;
        next24: { min: number; max: number } | null;
        updatedAt: string | null;
        fetchedAt: string;
        source: 'MET Norway';
        placeSource: 'OpenStreetMap';
      };
    }>;
  };

  /**
   * PhoneBox on this computer (doc 263, main/ipc/phoneboxHandlers): is its
   * agent there, is a phone on it, and the phone's remotes with the calls that
   * no longer match a declared action. Read only. An agent that does not
   * answer is `{ reachable: false }`, not an error.
   */
  phonebox: {
    overview(req?: { port?: number }): Promise<{ success: boolean; error?: string; data?: PhoneBoxOverview }>;
  };

  /**
   * Création (doc 270 §5, main/ipc/creationHandlers): the person types what
   * they want; the app writes it section by section, each section checked in
   * a hidden browser, and this screen follows it live. `start` writes the plan,
   * then builds at once. Local models only; a missing model is refused by name
   * (`MODEL_NOT_DOWNLOADED:<id>`, `CREATION_NO_MODEL:<role>`).
   */
  creation: {
    /** `cloudProvider`: the active cloud provider the screen may offer, null when none is set. */
    advice(): Promise<{ success: boolean; error?: string; data?: { lines: CreationModelLine[]; missing: string[]; cloudProvider?: string | null } }>;
    /**
     * `cloud`: the roles the person sends to their cloud model (and which model of the active
     * provider; absent = its own). Refusals: CREATION_NO_CLOUD, CREATION_BAD_CLOUD.
     */
    start(req: { request: string; cloud?: { roles: ('plan' | 'section' | 'escalate')[]; model?: string; capUsd?: number } }): Promise<{ success: boolean; error?: string; data?: { id: string } }>;
    build(req: { id: string }): Promise<{ success: boolean; error?: string; data?: { id: string } }>;
    /** A phase of a built creation (one sentence the person validated), then its build (doc 283). */
    change(req: { id: string; sentence: string; models?: { roles: ('plan' | 'section' | 'escalate')[]; model?: string; capUsd?: number } | null }): Promise<{ success: boolean; error?: string; data?: { id: string } }>;
    /**
     * One turn of the chat that makes a request precise (doc 283), on the person's
     * cloud model. `costUsd`: what the turn cost, null when a call said nothing;
     * a failed turn that reached the cloud carries it too, without `reply`.
     * `route: 'local'` (a change only) asks the creation's own plan model (doc 283 §10): free.
     */
    brief(req: { kind: 'new' | 'change'; id?: string; route?: 'cloud' | 'local'; wish: string; turns: CreationBriefTurn[]; lang: string }): Promise<{ success: boolean; error?: string; data?: { reply?: CreationBriefReply; costUsd: number | null; route?: 'cloud' | 'local' } }>;
    stop(req: { id: string }): Promise<{ success: boolean; error?: string; data?: { stopped: boolean } }>;
    live(): Promise<{ success: boolean; error?: string; data?: CreationLiveSnapshot }>;
    list(): Promise<{ success: boolean; error?: string; data?: { creations: CreationListingLine[]; running: string | null } }>;
    /** Writes a creation's preview again, with the « point » mode of the enlarged view (doc 283 §12). Refusal: CREATION_UNKNOWN. */
    preview(req: { id: string }): Promise<{ success: boolean; error?: string; data?: { slug: string } }>;
    /**
     * Deletes a creation for good: its cartridge unlinked first, then its folder.
     * `CREATION_BUSY:<id>` while its own job runs; `removed` false when there was no folder.
     */
    remove(req: { id: string }): Promise<{ success: boolean; error?: string; data?: { removed: boolean } }>;
    /** Pins a creation to the top of the list, or unpins it (kept on disk beside the creation). */
    pin(req: { id: string; pinned: boolean }): Promise<{ success: boolean; error?: string; data?: { pinned: boolean } }>;
    /**
     * The deck of the person's memory over a period (doc 280 §17): `id` null and `empty` true when
     * nothing was added then; `leftOut` counts the vaults kept out, by reason.
     */
    /**
     * The vaults a deck may read (`leftOut` null, tickable), then those it never reads with their reason,
     * each by name. `kind` is its group; `hasImages` says it holds indexed pictures (a gallery can be made of it).
     */
    memoryDeckVaults(): Promise<{
      success: boolean; error?: string;
      data?: { vaults: Array<{
        id: string; name: string;
        leftOut: 'inactive' | 'unreadable' | 'protected' | 'hidden' | 'provisional' | null;
        kind: 'images' | 'notes' | 'code' | 'conversations' | 'social' | 'apps' | 'other';
        hasImages: boolean;
      }> };
    }>;
    memoryDeck(req: { period: 'last12' | 'year'; year?: number; language: string; name: string | null; vaults?: string[]; passages?: boolean; settings?: { level: string; split: string; look: { palette: string; allure: string }; motion: string; modules: readonly string[]; summaryModel: string | null; mascot: string | null } }): Promise<{
      success: boolean; error?: string;
      data?: { id: string | null; empty: boolean; leftOut: Partial<Record<'inactive' | 'unreadable' | 'protected' | 'hidden' | 'provisional', number>> };
    }>;
    /** main → screen: every live event. Returns the unsubscribe. */
    onEvent(callback: (event: CreationLiveEvent) => void): () => void;
  };

  /**
   * Check a suspicious message (doc 243 lot 1, main/ipc/scamCheckHandlers):
   * a level 0-3 and the rule signals behind it, strongest first. Rules only,
   * nothing leaves the machine; level 0 means no signal was found, never
   * « safe ». Errors: EMPTY_TEXT, TOO_LONG, BAD_SENDER, ANALYZE_FAILED.
   */
  scamCheck: {
    analyze(req: { text: string; sender?: string | null }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        level: 0 | 1 | 2 | 3;
        reasons: Array<{
          id: string;
          strength: 'strong' | 'medium' | 'weak';
          evidence: string;
          detail?: { host: string; officialDomain: string };
        }>;
        extracted: { linkHosts: string[]; emails: string[]; phones: string[]; ipLinks: string[] };
      };
    }>;
  };

  /**
   * The knowledge root (doc 135 §6.6): the folder every Memory Pack goes
   * into, chosen once. `reading` has THREE states — `unreadable` is never
   * `unset`. `suggested` is the folder to propose, resolved main-side.
   */
  knowledge: {
    getRoot(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        reading: import('../../../shared/types/knowledge/knowledgeRoot').KnowledgeRootReading;
        suggested: string;
      };
    }>;
    /** Refuses with a KNOWLEDGE_ROOT_* code (worded by mnemohub/knowledgeErrors). */
    setRoot(path: string): Promise<{ success: boolean; error?: string; data?: { path: string } }>;
    /** The vault of one Memory Pack (doc 135 §6.6.2), created on first call.
     *  `appId` is the bridge's TRUSTED pluginId, never a cartridge's payload. */
    ensurePack(req: { appId: string; pack: string; lexicalOnly?: boolean }): Promise<{
      success: boolean; error?: string; vault?: string; created?: boolean;
      /** `<knowledge root>/<app>/`, where the cartridge keeps its readable files. */
      folder?: string;
    }>;
  };

  /**
   * The gesture channel (Settings → Gestures). `set` governs the camera
   * permission itself, not just a preference.
   */
  gesture: {
    get(): Promise<{ success: boolean; error?: string; data?: GestureSettings }>;
    set(s: GestureSettings): Promise<{ success: boolean; error?: string; data?: GestureSettings }>;
    /** The scroll gesture while ANOTHER window has the focus: scrolls the
     *  capture browser's page when that is the focused window, nothing else. */
    scrollFocused(dy: number): Promise<{ success: boolean; error?: string; data?: { scrolled: boolean } }>;
    /** The scroll gesture inside a cartridge window: main scrolls the
     *  sub-frame whose URL is `src` (an iframe the page cannot reach). */
    scrollFrame(src: string, dy: number): Promise<{ success: boolean; error?: string; data?: { scrolled: boolean } }>;
    /** Pushed to every window the instant `gesture:set` succeeds anywhere —
     *  the camera loop (GestureEngineHost) must start or stop on the SAME
     *  frame the switch flips, not on the next reload. */
    onSettingsChanged(cb: (s: GestureSettings) => void): () => void;
  };

  /**
   * The wake word (doc 165): the switch, its engine, and the stream of sound
   * the primary window's listener sends while the switch is on.
   */
  wake: {
    get(): Promise<{ success: boolean; error?: string; data?: WakeStatusDTO }>;
    /** Closing is obeyed before the disk; opening waits for the write. `data` = the state in force. */
    set(s: WakeSettingsDTO): Promise<{ success: boolean; error?: string; data?: WakeStatusDTO }>;
    install(): Promise<{ success: boolean; error?: string; data?: WakeStatusDTO }>;
    cancelInstall(): Promise<{ success: boolean }>;
    /** Starts (or re-arms) the engine for THIS window; refused with WAKE_OFF, LOCKED, NOT_INSTALLED, NOT_OWNER. */
    start(): Promise<{ success: boolean; error?: string; data?: WakeConfiguredDTO }>;
    stop(): Promise<{ success: boolean; error?: string }>;
    /** The orb's verdict on a wake: counted in main, never written. */
    report(outcome: 'confirmed' | 'notFirst' | 'empty'): Promise<{ success: boolean; error?: string; data?: WakeCountsDTO }>;
    /** 16-bit 16 kHz mono PCM. Fire-and-forget; dropped unless the gate is open for this window. */
    pushAudio(pcm: ArrayBuffer): void;
    onEvent(cb: (e: WakeEngineEventDTO) => void): () => void;
    onSettingsChanged(cb: (s: WakeSettingsDTO) => void): () => void;
    onSystem(cb: (s: { locked: boolean; held?: string | null }) => void): () => void;
    onInstallProgress(cb: (p: { pct: number; stage: string; received?: number; total?: number }) => void): () => void;
  };

  /**
   * The orb taken out of Mnemosyne, above every app (doc 156). `expand` and
   * `relay` answer only to the orb's own window (`NOT_THE_ORB` otherwise).
   */
  orbFloat: {
    state(): Promise<{ success: boolean; error?: string; data?: { open: boolean } }>;
    set(open: boolean): Promise<{ success: boolean; error?: string; data?: { open: boolean } }>;
    /** The shape of what the window holds (doc 156 §6); a boolean still reads as live / rest. */
    expand(shape: 'rest' | 'bare' | 'live' | boolean): Promise<{ success: boolean; error?: string }>;
    /**
     * Lets the clicks on the bare window's transparent margin through to the app
     * behind (true) or takes them again (false). `supported: false` on Linux.
     */
    passThrough(ignore: boolean): Promise<{ success: boolean; error?: string; data?: { supported: boolean; ignoring: boolean } }>;
    /** Moves the orb's own window with the pointer; `move` carries the travel since `start`. */
    drag(step: { phase: 'start' } | { phase: 'move'; dx: number; dy: number } | { phase: 'end' }): Promise<{ success: boolean; error?: string }>;
    /** Hands a board event to the main window: only the events of ORB_RELAY_EVENTS pass. */
    relay(type: string, detail: unknown): Promise<{ success: boolean; error?: string }>;
    focusMain(): Promise<{ success: boolean; error?: string }>;
    /** Pushed to every other window when the floating orb opens or closes. */
    onChanged(cb: (s: { open: boolean }) => void): () => void;
    /** The main window receives the orb's board events here. */
    onRelay(cb: (r: { type: string; detail: unknown }) => void): () => void;
  };

  /** The Guard mode (doc 152). Main holds the state and decides every send. */
  guard: {
    getState(): Promise<{ success: boolean; error?: string; data?: GuardState }>;
    /** Errors: NOT_CALIBRATED, ALREADY_ARMED. `data` is the state in force either way. */
    arm(req: { rehearsal: boolean; texts?: { ceiling?: string } }): Promise<{ success: boolean; error?: string; data?: GuardState }>;
    /** From the armed state (not a rehearsal), `text` is sent to Telegram: never a silent disarm. Locked: LOCKED, except the mic. */
    disarm(req: { cause: 'click' | 'voice' | 'mic'; text?: string }): Promise<{ success: boolean; error?: string; data?: GuardState }>;
    /** The lock code (doc 152 §21.6), hashed in main. Errors: ARMED, BAD_CODE. */
    setCode(req: { code: string } | { clear: true }): Promise<{ success: boolean; error?: string; data?: GuardLockInfo }>;
    lockInfo(): Promise<{ success: boolean; error?: string; data?: GuardLockInfo }>;
    /** A verified unlock disarms. Errors: WRONG_CODE, WAIT, NO_BIOMETRIC, HELLO_*, TOUCHID_REFUSED, NOT_LOCKED, BUSY. */
    unlock(req: { method: 'code'; code: string; text?: string } | { method: 'biometric'; reason?: string; text?: string }): Promise<{ success: boolean; error?: string; data?: GuardUnlockData }>;
    /** Primary window only: the locked app lost the focus or a locked window was asked to close (§21.6). */
    onEscape(cb: (e: { why: string }) => void): () => void;
    getSettings(): Promise<{ success: boolean; error?: string; data?: GuardSettings }>;
    setSettings(s: GuardSettings): Promise<{ success: boolean; error?: string; data?: GuardSettings }>;
    /** Errors: NOT_ARMED, BAD_*, CLIP_TOO_LONG, TOO_MANY_PHOTOS, PHOTO_TOO_LARGE. */
    incident(inc: GuardIncidentInput): Promise<{ success: boolean; error?: string; data?: GuardIncidentRecord }>;
    listIncidents(): Promise<{ success: boolean; error?: string; data?: GuardIncidentRecord[] }>;
    incidentAction(req: { op: 'keep' | 'unkeep' | 'delete' | 'deleteAll'; id?: string }): Promise<{ success: boolean; error?: string; data?: { removed: number } }>;
    /** A data URL of one clip or photo. */
    readMedia(req: { id: string; file: 'clip.wav' | 'photo-1.jpg' | 'photo-2.jpg' | 'clip.mp4' | 'clip.webm' }): Promise<{ success: boolean; error?: string; data?: string }>;
    onStateChanged(cb: (s: GuardState) => void): () => void;
  };

  /**
   * Cross-encoder re-ranking (Settings → Retrieval). doc 84 §13.
   * ⚠ Mirrors `main/ipc/crossRerankHandlers.ts`; the two are hand-copied.
   */
  crossRerank: {
    status(): Promise<{ success: boolean; error?: string; data?: CrossRerankStatus }>;
    /** The opt-in itself — this is what registers the core seam. */
    set(enabled: boolean): Promise<{ success: boolean; error?: string; data?: CrossRerankStatus }>;
    install(): Promise<{ success: boolean; error?: string; data?: CrossRerankStatus }>;
    cancelInstall(): Promise<{ success: boolean; error?: string; data?: CrossRerankStatus }>;
    onProgress(cb: (p: { pct: number; file: string; done?: boolean }) => void): () => void;
    /** Pushed to every window, so a second display's Settings page cannot go stale. */
    onChanged(cb: (s: CrossRerankStatus) => void): () => void;
  };

  /**
   * The orb's local model on the Intel NPU (doc 294).
   * ⚠ Mirrors `main/ipc/npuHandlers.ts`; hand-copied.
   */
  npu: {
    status(): Promise<{ success: boolean; error?: string; data?: NpuStatus }>;
    setEnabled(on: boolean): Promise<{ success: boolean; error?: string; data?: NpuStatus }>;
    /** Returns once the job runs; its end is the `done` message on onProgress. */
    start(job: NpuJob): Promise<{ success: boolean; error?: string; data?: NpuStatus }>;
    cancel(): Promise<{ success: boolean; error?: string }>;
    onProgress(cb: (p: NpuProgressEvent) => void): () => void;
  };

  /**
   * The graphics-card encoder and the embedding-space migration (doc 160).
   * ⚠ Mirrors `main/ipc/embedSpaceHandlers.ts`; hand-copied.
   */
  embedSpace: {
    status(opts?: { counts?: boolean }): Promise<{ success: boolean; error?: string; data?: EmbedSpaceStatus }>;
    /** `thenSwitch`: the offer card's button, which named the rows to re-encode (doc 160 §10.4). */
    install(opts?: { thenSwitch?: boolean }): Promise<{ success: boolean; error?: string; detail?: string; data?: EmbedSpaceStatus }>;
    cancelInstall(): Promise<{ success: boolean }>;
    bench(): Promise<{ success: boolean; error?: string; data?: { msPerPassage: number; device: string } }>;
    migrate(target: 'fp32' | 'q8'): Promise<{ success: boolean; error?: string; data?: EmbedSpaceMigrationProgress }>;
    stop(): Promise<{ success: boolean; error?: string; data?: EmbedSpaceMigrationProgress }>;
    onInstallProgress(cb: (p: { pct: number; stage: string; received?: number; total?: number }) => void): () => void;
    onProgress(cb: (p: EmbedSpaceMigrationProgress) => void): () => void;
    /** « Never » on the offer card: kept in embed-space.json. */
    declineOffer(): Promise<{ success: boolean; error?: string }>;
    /** The card's offer, pushed by main at the two moments of doc 160 §10.4. */
    onOffer(cb: (o: EmbedSpaceCardOffer) => void): () => void;
  };

  /**
   * The community engine bench (doc 291). `send` sends main's own copy of the last result.
   * ⚠ Mirrors `main/ipc/engineBenchHandlers.ts`; hand-copied.
   */
  engineBench: {
    run(): Promise<{ success: boolean; error?: string; data?: EngineBenchResult }>;
    cancel(): Promise<{ success: boolean }>;
    send(): Promise<{ success: boolean; error?: string; data?: { id: string } }>;
    onProgress(cb: (p: EngineBenchProgress) => void): () => void;
  };

  /**
   * The community bench of the local model (doc 291 §Local model). `send` sends main's own copy of the last result.
   * ⚠ Mirrors `main/ipc/localModelBenchHandlers.ts`; hand-copied.
   */
  localModelBench: {
    status(modelId?: string): Promise<{ success: boolean; error?: string; data?: LocalModelBenchStatus }>;
    run(chosen: LocalBenchKey[], modelId?: string): Promise<{ success: boolean; error?: string; data?: LocalModelBenchResult }>;
    cancel(): Promise<{ success: boolean }>;
    send(): Promise<{ success: boolean; error?: string; data?: { id: string } }>;
    history(): Promise<{ success: boolean; error?: string; data?: LocalBenchHistoryEntry[] }>;
    onProgress(cb: (p: LocalBenchProgress) => void): () => void;
  };

  /**
   * The phrase matte, Settings › Images (doc 189).
   * ⚠ Mirrors `main/ipc/phraseMatteHandlers.ts`; hand-copied.
   */
  phraseMatte: {
    status(): Promise<{ success: boolean; error?: string; data?: PhraseMatteStatus }>;
    install(): Promise<{ success: boolean; error?: string; detail?: string; data?: PhraseMatteStatus }>;
    cancelInstall(): Promise<{ success: boolean }>;
    setEnabled(enabled: boolean): Promise<{ success: boolean; error?: string; data?: PhraseMatteStatus }>;
    remove(): Promise<{ success: boolean; error?: string; data?: PhraseMatteStatus }>;
    onInstallProgress(cb: (p: { pct: number; stage: string; received?: number; total?: number }) => void): () => void;
    /** « Free the card? » before a cut-out by object name (doc 189 §3). */
    onAskRoom(cb: (q: PhraseMatteRoomQuestion) => void): () => void;
    answerRoom(a: { requestId: string; ok: boolean; choice: 'free' | 'skip' }): void;
  };

  /**
   * Synaptic P2P (doc 107). ⚠ Mirrors `main/ipc/p2pHandlers.ts`; hand-copied.
   * `start` is the only call that opens a socket, and it is a human gesture.
   */
  p2p: {
    status(): Promise<P2PResult<P2PStatus>>;
    /** What to hand a peer. Addresses are empty while OFFLINE; PeerId and wallet are not. */
    card(): Promise<P2PResult<P2PCard>>;
    start(): Promise<P2PResult<P2PStatus>>;
    stop(): Promise<P2PResult<P2PStatus>>;
    peers(): Promise<P2PResult<P2PTrustedPeer[]>>;
    /** Persisted BEFORE it is reported. Same peerId = replace. */
    addPeer(input: { peerId: string; walletAddress: string; label?: string; addresses?: string[] }): Promise<P2PResult<P2PTrustedPeer>>;
    removePeer(peerId: string): Promise<P2PResult<{ removed: boolean }>>;
    /** The given address, else each stored address until one answers. */
    dial(peerId: string, address?: string): Promise<P2PResult<P2PDialResult>>;
    /** Only an AUTHENTICATED peer answers; the reply is validated like any inbound bytes. */
    query(peerId: string, query: string): Promise<P2PResult<P2PQueryResult>>;
    publish(input: { category: P2PPublicEntry['category']; title: string; content: string }): Promise<P2PResult<{ entryId: number }>>;
    /** The newest 20 of what THIS install published. */
    published(): Promise<P2PResult<P2PPublicEntry[]>>;
    /** Every mounted vault, eligible or not, each with its reason. */
    vaults(): Promise<P2PResult<P2PShareableVault[]>>;
    grants(): Promise<P2PResult<P2PVaultGrant[]>>;
    /** Refused by name on an untrusted peer or a vault that may not be shared. */
    grantVault(peerId: string, workspaceId: string): Promise<P2PResult<P2PVaultGrant>>;
    revokeVault(peerId: string, workspaceId: string): Promise<P2PResult<{ revoked: boolean }>>;
    blocklist(): Promise<P2PResult<string[]>>;
    /** Returns what will actually be enforced — that is what the screen shows back. */
    setBlocklist(words: string[]): Promise<P2PResult<string[]>>;
    /** One pass with the guard. Refused by name on a vault that may not be shared. */
    scanVault(workspaceId: string): Promise<P2PResult<P2PScanReport>>;
    /** Lot 3 — courier mail. Newest first. */
    inbox(): Promise<P2PResult<P2PMessage[]>>;
    outbox(): Promise<P2PResult<P2PMessage[]>>;
    /** On disk before it returns. Refused by name (PEER_NOT_TRUSTED, MESSAGE_HELD: …) BEFORE anything is written. */
    sendMessage(peerId: string, subject: string, body: string): Promise<P2PResult<P2PSendResult>>;
    markRead(id: string): Promise<P2PResult<{ read: boolean }>>;
    deleteMessage(id: string, direction: 'in' | 'out'): Promise<P2PResult<{ deleted: boolean }>>;
    /** The registry's name for a wallet the wire PROVED. */
    peerAlias(walletAddress: string): Promise<P2PResult<P2PAliasVerdict>>;
    /** Pushed to every window when the inbox changes. Returns the unsubscribe. */
    onInboxChanged(cb: (p: { unread: number }) => void): () => void;
    /**
     * Lot 6: the whole thread with a contact, as ONE Markdown file written where
     * the vault's watcher reads it. Refused by name: PEER_NOT_TRUSTED,
     * NO_MESSAGES, VAULT_ACCEPTS_NO_MARKDOWN. The vault is remembered on the
     * contact (`archiveVault`) after a successful write.
     */
    /** `labels`: the archive's sentences in the app's language, as raw `{{name}}` templates (main fills them). */
    archiveConversation(peerId: string, workspaceId: string, labels?: Record<string, string>): Promise<P2PResult<P2PArchiveResult>>;
    /**
     * Lot 7 — a replicated vault, written by several people. Refused by name:
     * NO_WALLET, UNKNOWN_VAULT, NOT_CREATOR, PEER_NOT_TRUSTED, UNKNOWN_INVITE,
     * VAULT_ALREADY_REPLICATED, EMPTY_NAME.
     */
    sharedVaults(): Promise<P2PResult<P2PSharedVault[]>>;
    sharedInvites(): Promise<P2PResult<P2PSharedInvite[]>>;
    createSharedVault(name: string, workspaceId: string): Promise<P2PResult<P2PSharedVault>>;
    inviteToSharedVault(vaultId: string, peerId: string): Promise<P2PResult<P2PSharedVault>>;
    revokeFromSharedVault(vaultId: string, walletAddress: string): Promise<P2PResult<P2PSharedVault>>;
    acceptSharedInvite(vaultId: string, workspaceId: string): Promise<P2PResult<P2PSharedVault>>;
    declineSharedInvite(vaultId: string): Promise<P2PResult<{ declined: boolean }>>;
    leaveSharedVault(vaultId: string): Promise<P2PResult<{ left: boolean }>>;
    syncSharedNow(vaultId?: string): Promise<P2PResult<P2PSyncNowReport>>;
    /** P2P-05: accept, refuse or undo a wipe another member sent. */
    answerSharedProposal(vaultId: string, proposalId: string, answer: 'accept' | 'refuse' | 'undo'): Promise<P2PResult<P2PSharedVault>>;
    /** Tailscale on this machine: installed? signed in? its 100.x address. Works without the node. */
    tailscaleStatus(): Promise<P2PResult<P2PTailscaleStatus>>;
    /** Windows: download, verify the signature, launch the installer. Elsewhere: open the download page. */
    tailscaleInstall(): Promise<P2PResult<P2PTailscaleInstallResult>>;
    /** `tailscale up`: opens the sign-in page in the browser when one is needed. */
    tailscaleConnect(): Promise<P2PResult<P2PTailscaleConnectResult>>;
    /** Pushed to every window when a replicated vault changes. Returns the unsubscribe. */
    onSharedChanged(cb: () => void): () => void;
    /** The human's own paired machines, and proposals waiting on either screen (doc 133 lot 5). */
    machines(): Promise<P2PResult<P2PMachinesView>>;
    /** Proposes to pair with a trusted peer; returns the 6-digit code to compare with the other screen. */
    pairMachine(peerId: string): Promise<P2PResult<{ code: string; id: string }>>;
    /** Accepts a proposal after the human compared the codes. */
    acceptMachine(id: string): Promise<P2PResult<{ label: string }>>;
    declineMachine(id: string): Promise<P2PResult<{ declined: boolean }>>;
    /** Removes a pairing here; `told` says whether the other machine heard it. */
    unpairMachine(id: string): Promise<P2PResult<{ told: boolean }>>;
    /** P2P-01: lets one paired machine drive this PC's coding agents, or stops it. */
    setMachineAgentsControl(id: string, on: boolean): Promise<P2PResult<{ agentsControl: boolean }>>;
    onMachinesChanged(cb: () => void): () => void;
    /** Declares what THIS machine is for (lot 6). */
    setMachineRoles(roles: P2PMachineRole[]): Promise<P2PResult<{ roles: P2PMachineRole[] }>>;
    /** Hands a picture to a paired machine. It waits there if the machine is off. */
    addMachineTask(machineId: string, prompt: string, aspectRatio?: string): Promise<P2PResult<P2PMachineTask>>;
    removeMachineTask(id: string): Promise<P2PResult<{ removed: boolean }>>;
  };

  /**
   * Notion (doc 197) — pull the pages a personal token can see into a folder.
   * ⚠ Mirrors `main/ipc/notionHandlers.ts` and `main/notion/notionExport.ts`;
   * hand-copied. The token itself never crosses this bridge back.
   */
  notion: {
    /** `verify` asks Notion who the token belongs to (one call). Without it, `account` is null. */
    status(request?: { verify?: boolean }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        token: { present: boolean; savedAt: number | null; seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable' };
        account:
          | { ok: true; name: string | null; workspace: string | null; type: string | null }
          | { ok: false; error: 'UNAUTHORIZED' | 'NETWORK' | 'TIMEOUT' | 'REFUSED'; detail: string }
          | null;
        /** The last import that ended (kept on disk by main), with when; null when none ran. */
        lastImport: (NonNullable<Awaited<ReturnType<Window['mnemo']['notion']['import']>>['data']> & { at: string }) | null;
        /** The import running now, whichever screen started it. */
        running: { targetDir: string; startedAt: string } | null;
      };
    }>;
    setToken(token: string): Promise<{
      success: boolean;
      error?: 'EMPTY' | 'HAS_WHITESPACE' | 'LOOKS_LIKE_URL' | 'SEAL_REFUSED' | string;
      data?: { present: boolean; savedAt: number | null; seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable'; warning?: 'UNEXPECTED_SHAPE' };
    }>;
    removeToken(): Promise<{
      success: boolean;
      error?: string;
      data?: { present: boolean; savedAt: number | null; seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable' };
    }>;
    /** One human press, one import. No watcher, no schedule. */
    import(request: { targetDir: string; includeTranscripts?: boolean }): Promise<{
      success: boolean;
      /** A CODE: `NO_TOKEN`, `UNAUTHORIZED`, `IMPORT_RUNNING`, `NO_TARGET`, `TARGET_RELATIVE`,
       *  `TARGET_MISSING`, `TARGET_NOT_DIR`, `TARGET_FORBIDDEN`, `IMPORT_FAILED`. */
      error?: string;
      /** With `IMPORT_FAILED`: the technical cause, in English, for the record. */
      detail?: string;
      data?: {
        targetDir: string;
        pagesSeen: number;
        pagesWritten: number;
        pagesUnchanged: number;
        rowsWritten: number;
        filesSaved: number;
        /** Not downloaded again, earlier copy kept and linked. */
        filesKept: number;
        filesSkipped: { page: string; url: string; reason: string }[];
        blocksUnread: number;
        searchIncomplete: boolean;
        /** Written by an earlier import, not listed this time. Kept, never deleted. */
        notSeen: { id: string; file: string }[];
        removed: string[];
        failed: { id: string; title: string; reason: string }[];
        stoppedEarly: boolean;
      };
    }>;
    onProgress(cb: (p: { phase: 'listing' | 'pages' | 'done'; done: number; total: number }) => void): () => void;
  };

  /**
   * Settings › Connectors. ⚠ Mirrors `main/ipc/connectorsHandlers.ts`; hand-copied.
   */
  connectors: {
    notesSources(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        /** False when DocWatch did not start: the folders are then unknown, not absent. */
        engineLive: boolean;
        folders: {
          kind: 'notion-direct' | 'graphify' | 'obsidian' | 'logseq' | 'affine' | 'notion-export' | 'folder';
          path: string;
          vaultId: string;
          vaultName: string;
          enabled: boolean;
          exists: boolean;
          watchedNow: boolean;
          lastEventAt: string | null;
          lastSync: string | null;
        }[];
      };
    }>;
    /**
     * The projects graphify already mapped (doc 208 §5.11), under the watched
     * folders and the `roots` the person picked (fenced below the home folder).
     * Read-only: graphify is never run. Errors: TIMEOUT, SCAN_FAILED.
     */
    graphifyProjects(roots?: string[]): Promise<{
      success: boolean;
      error?: string;
      data?: {
        /** False when DocWatch did not start: watched folders were not searched. */
        engineLive: boolean;
        /** Picked folders the fence refused (OUTSIDE_HOME, NOT_A_FOLDER…). */
        refused: { path: string; error: string }[];
        projects: {
          /** The project's source folder, never `graphify-out/`. */
          path: string;
          graphAt: string | null;
          lastCommitAt: string | null;
          /** True when a commit is newer than the graph; null when unknown, never « up to date ». */
          stale: boolean | null;
        }[];
        /** A bound was reached: some projects may be missing. */
        truncated: boolean;
      };
    }>;
  };

  /**
   * The Code graph window (doc 208 §5.12). `read` answers a small slice of a
   * graphify project's graph, never the whole of it; `impact` is code.impact's
   * own answer on one node. Only a project the graphify search found is read
   * (UNKNOWN_PROJECT otherwise). Errors come as `CODE` or `CODE: detail`:
   * UNKNOWN_PROJECT, OUTSIDE_HOME, NOT_A_FOLDER, NO_GRAPH, GRAPH_FORMAT,
   * GRAPH_TOO_BIG, NODE_NOT_FOUND, NOT_A_SYMBOL, TIMEOUT, BAD_REQUEST.
   */
  codeGraph: {
    read(project: string, request: CodeGraphRequest): Promise<{ success: boolean; error?: string; data?: CodeGraphData }>;
    impact(project: string, nodeId: string): Promise<{ success: boolean; error?: string; data?: CodeImpactAnswer }>;
  };

  /**
   * AFFiNE — read a local workspace into a folder the human picked.
   * ⚠ Mirrors `main/ipc/affineHandlers.ts`; the two are hand-copied.
   */
  affine: {
    /** `dataDir: null` means AFFiNE is not installed. An empty `workspaces`
     *  with a non-null `dataDir` means installed but nothing to read — two
     *  different situations with two different next steps. */
    status(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        dataDir: string | null;
        workspaces: {
          id: string;
          peer: string;
          kind: 'workspace' | 'userspace';
          dbPath: string;
          layout: 'v1' | 'v2';
          /** `AFFiNE`, or `AFFiNE-canary` / `-beta` / `-internal` for the other
           *  release channels, which keep their own separate workspaces. */
          channel: string;
          /** Channel, peer and id together: a local copy and a synced one can
           *  share an id, so a tick and a request name a workspace by this. */
          key: string;
          /** The name given in AFFiNE, or null when it was not read (the id shows). */
          name: string | null;
        }[];
      };
    }>;
    /** One human press, one import. No watcher, no schedule. */
    import(request: { targetDir: string; workspaceKeys?: string[] }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        targetDir: string;
        workspaces: {
          workspaceId: string;
          peer: string;
          schema: string;
          filesWritten: number;
          blobsWritten: number;
          trashed: number;
          skipped: { id: string; reason: string }[];
          /** Images and attachments not written, each with its reason. */
          skippedBlobs: { key: string; reason: string }[];
          /** Files of an earlier export removed (doc renamed, deleted, trashed). */
          removed: string[];
          /** Images of an earlier export AFFiNE no longer lists, removed. */
          removedBlobs: string[];
          sidecars: string[];
        }[];
        /** Workspace keys asked for that no longer exist. */
        missing: string[];
        /** Workspaces the reader refused by name, the import went on. */
        failed: { id: string; peer: string; reason: string }[];
      };
    }>;
  };

  /**
   * Chat import (doc 118 §11) — an exported conversation becomes one file per
   * day and one chronicle per BURST.
   * ⚠ Mirrors `main/ipc/chatImportHandlers.ts`; the two are hand-copied.
   */
  chatImport: {
    /**
     * What this file is and what is in it. Never the whole export: the counts
     * and a bounded preview cross the bridge, the messages stay in main.
     *
     * 🎭 `verified: false` means this connector has never been run over a real
     * export — a belief about a format, not a measurement, and the screen has
     * to be able to say which one it is holding.
     */
    inspect(req: { path: string; gapMinutes?: number }): Promise<{
      success: boolean;
      /** `UNKNOWN_FORMAT` comes back with `report` in `data`, and nothing else. */
      error?: string;
      data?: {
        fileName: string;
        bytes: number;
        connectorId: string;
        sourceLabel: string;
        /** The platform in one word (`Gemini`, `ChatGPT`, `Telegram`): names the assisted import's vault. */
        platform: string;
        mark: { label: string; tint: string | null };
        verified: boolean;
        note: 'turnsOnly' | null;
        records: { seen: number; accountedFor: number; skipped: { reason: string; count: number }[] } | null;
        totals: {
          conversations: number; turns: number; skipped: number; abandoned: number;
          seen: number | null; accountedFor: number | null;
          /** Every skip by reason, largest first — the screen says WHY. */
          skippedBy: { reason: string; count: number }[];
        };
        conversations: ChatImportConversation[];
        preview: ChatImportPage | null;
        /** Messages kept, per speaker (`User`, `ChatGPT`…), largest first. */
        speakers: { name: string; role: 'self' | 'peer'; count: number }[];
        /** Members read out of a zip, in order; empty for a plain file (doc 118 §14). */
        members: string[];
        /** What the file looks like, none of what it says (chatimport/shape.ts). */
        report: ChatImportShapeReport;
      };
    }>;
    /** A page of one conversation, as bursts — what the widget renders. */
    bursts(req: {
      path: string; conversationId: string; offset?: number; limit?: number; gapMinutes?: number;
      /** One burst, its texts whole: what the reader asks when an answer was cut. */
      fullText?: boolean;
    }): Promise<{ success: boolean; error?: string; data?: ChatImportPage }>;
    /** One human press, one import. The vault must WATCH `.md`. */
    ingest(req: {
      path: string; workspaceId: string; conversationIds?: string[]; gapMinutes?: number;
    }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        written: number; bursts: number; turns: number; dir: string;
        failed: { name: string; error: string }[];
        missing: string[];
        /** The file ceiling was reached and the import stopped there. */
        capped: boolean;
        /** Conversations kept as they were: already imported at another pause (doc 118 §15). */
        gapConflicts: { name: string; gapMinutes: number }[];
        conversations: number;
      };
    }>;
  };

  stickers: {
    catalog(): Promise<{
      success: boolean;
      error?: string;
      data?: { icons: { cp: string; tags: string[]; categories: string[]; popularity: number }[] };
    }>;
    thumb(cp: string): Promise<{ success: boolean; error?: string; data?: string }>;
    download(cp: string): Promise<{ success: boolean; error?: string; data?: { path: string } }>;
    scanFolder(path: string): Promise<{
      success: boolean;
      error?: string;
      data?: { files: { path: string; name: string; rel: string }[]; truncated: boolean };
    }>;
    fileThumb(path: string): Promise<{ success: boolean; error?: string; data?: string }>;
    imageData(path: string): Promise<{ success: boolean; error?: string; data?: string }>;
  };

  /** Web capture into memory (doc 87) — vault picker list + the landing. */
  /** Spatial canvas — push-only: the window-level ctrl+wheel zoom intent, the
   *  one shape of the gesture that survives a cartridge iframe. */
  canvas: {
    onZoomGesture(cb: (p: { direction: 'in' | 'out'; x: number; y: number }) => void): () => void;
    /** Every left press in the window, cartridge iframes included. */
    onFramePress(cb: (p: { x: number; y: number }) => void): () => void;
  };

  capture: {
    /** Every active vault with a watched folder, and what its targets accept. */
    destinations(): Promise<{
      success: boolean; error?: string;
      /** `protection`: the manifest's level, null when unreadable. `sandbox`: still provisional (app sandbox, provisional vault, knowledge pack). `manifestRead`: the manifest itself was read. */
      data?: { vaults: Array<{ workspaceId: string; name: string; extensions: string[]; protection?: string | null; sandbox?: boolean; manifestRead?: boolean; path?: string | null }> };
    }>;
    /** Land bytes (or a downloaded URL) in the vault's watched folder — the
     *  watcher ingests the arrival; per-item failures, never batch-fatal. */
    toVault(req: {
      workspaceId: string;
      items: Array<{ bytesBase64?: string; url?: string; suggestedName?: string; mime?: string; hint?: 'image' }>;
    }): Promise<{
      success: boolean; error?: string;
      data?: { saved: number; failed: Array<{ name: string; error: string }> };
    }>;
    /** The picker's other exit: images land in stickersDir() as canvas
     *  DECORATION (no vault, no ingestion) and the returned paths are pinned
     *  as stickers by the caller. Images only — a PDF is not a sticker. */
    toStickers(req: {
      items: Array<{ bytesBase64?: string; url?: string; suggestedName?: string; mime?: string; hint?: 'image' }>;
    }): Promise<{
      success: boolean; error?: string;
      data?: { saved: Array<{ path: string }>; failed: Array<{ name: string; error: string }> };
    }>;
    /** The review screen's eyes (doc 87 §7): every item's bytes fetched
     *  (URL items staged for the later send), a thumbnail when they decode
     *  as an image, per-item errors — never a vanished item. */
    preview(req: {
      items: Array<{ bytesBase64?: string; url?: string; suggestedName?: string; mime?: string; hint?: 'image' }>;
    }): Promise<{
      success: boolean; error?: string;
      data?: {
        previews: Array<{
          index: number;
          /** A 320-px JPEG when main could decode (PNG/JPEG). */
          thumbBase64: string | null;
          /** The bytes themselves (≤ 4 MB) when main could NOT decode but the
           *  bytes are an image — the renderer's Chromium decodes WebP / AVIF /
           *  GIF / SVG. */
          rawBase64: string | null;
          /** What the BYTES say (sniffed), else the server's claim. */
          mime: string; bytes: number;
          width: number | null; height: number | null;
          /** false = the bytes are not an image at all (an HTML error page…). */
          isImage: boolean; error?: string;
        }>;
      };
    }>;
    /** The PDF review: text (capped), first pages as PNG data URLs (ABSENT
     *  when rendering failed — `previewError` says why), and the highlighter
     *  marks / notes the file already carries. */
    inspectPdf(req: { bytesBase64: string }): Promise<{
      success: boolean; error?: string;
      data?: {
        /** null when the parser reported no total — absent, never « 0 page(s) ». */
        pages: number | null; text: string; truncated: boolean;
        pageImages?: Array<{ page: number; dataUrl: string }>; previewError?: string;
        notes: Array<{ page: number; kind: 'highlight' | 'underline' | 'strikeout' | 'note' | 'freetext'; text: string; note: string }>;
        notesScannedPages: number;
      };
    }>;
    /** Opens (or fronts) the capture browser — its own window, doc 87 lot 3. */
    browserOpen(req?: { url?: string }): Promise<{ success: boolean; error?: string }>;
    /** Items captured IN the browser (right-click image, page screenshot) —
     *  routed to this window's picker with the 'browser' standing choice. */
    onFromBrowser(cb: (p: { items: Array<{ url?: string; bytesBase64?: string; suggestedName?: string; mime?: string; hint?: 'image' }> }) => void): () => void;
  };

  /** Local image generation (doc 92 §L6). A fit of 'unknown' means the GPU was
   *  unreadable, which is not the same as absent. */
  forge: {
    catalogue(): Promise<{
      success: boolean; error?: string;
      data?: {
        /** `gpuUsable`: whether the shared engine's torch can use the card.
         *  A present card on a CPU-only torch is `false`; unread is `null`. */
        machine: { totalRamGb: number; vramGb: number | null; gpuUsable: boolean | null };
        models: Array<{
          id: string; repo: string; label: string; license: string; approxBytes: number;
          category: 'general' | 'illustration' | 'anime' | 'photo' | 'fast' | 'heavy';
          fit: 'comfortable' | 'slow' | 'tight' | 'unknown'; ready: boolean; gated: boolean;
        }>;
        recommended: string | null;
        custom: Array<{ id: string; source: string; label: string; revision?: string; isLocalPath: boolean }>;
        excluded: Array<{ repo: string; why: string }>;
        /** The Hugging Face account state, so gated rows draw right the first
         *  time. `seal` is how the OS protects the token, and 'plaintext' is a
         *  fact about the machine, never an accusation. */
        hf: {
          present: boolean;
          savedAt: number | null;
          seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable';
          /** Where the human makes a token. Owned by the host so the button and
           *  the handler cannot drift apart. */
          tokenUrl: string;
        };
        engineInstalled: boolean;
        depsReady: boolean;
        warm: boolean;
        device: string;
        /** The job the HOST is running, so a panel reopened mid-download can
         *  say which row it belongs to. */
        activeJob: { kind: string; modelId: string | null; pct: number | null; stage?: string } | null;
        /** The last job that died, kept until another one starts: an
         *  interrupted download must not read as one nobody started. */
        lastFailure: { kind: string; modelId: string | null; error: string; at: number } | null;
        /** The model whose download the human stopped. Not a failure. */
        cancelledModel: string | null;
      };
    }>;
    status(): Promise<{ success: boolean; error?: string; data?: { device: string; torch: string | null; diffusers: string | null; freeVramGb: number | null } }>;
    install(): Promise<{ success: boolean; error?: string; data?: { depsReady: boolean } }>;
    download(modelId: string): Promise<{ success: boolean; error?: string; data?: { ready: boolean; files: number } }>;
    addModel(req: { source: string; label?: string; revision?: string }): Promise<{ success: boolean; error?: string; data?: { model: unknown; custom: unknown[] } }>;
    removeModel(id: string): Promise<{ success: boolean; error?: string; data?: { custom: unknown[] } }>;
    unload(): Promise<{ success: boolean; error?: string }>;
    /** What the local engine costs right now. Never spawns the sidecar:
     *  cold means running=false and residentMb=null, not a zero. */
    memory(): Promise<{
      success: boolean; error?: string;
      data?: { running: boolean; loaded: boolean | null; residentMb: number | null };
    }>;
    /** Stops the download in progress. The .part files stay, so it resumes. */
    cancel(): Promise<{ success: boolean; error?: string; data?: { cancelled: boolean; modelId: string | null } }>;
    /** Removes a downloaded model's weights. Irreversible. */
    deleteModel(id: string): Promise<{ success: boolean; error?: string; data?: { freedBytes: number } }>;
    onProgress(cb: (p: {
      /** `pct` is null while the total is unknown — an indeterminate readout, never 0 % (D18). */
      kind: string; modelId?: string | null; pct: number | null; stage?: string; done?: boolean; error?: string;
    }) => void): () => void;
  };

  /**
   * The API keys sealed in a file that survives an update (doc 155 §4, Settings › API):
   * to this machine when no passphrase is given, under a passphrase otherwise.
   * Names only: no key value ever reaches the renderer.
   */
  keys: {
    transferStatus(): Promise<{
      success: boolean; error?: string;
      data?: {
        /** 'unreadable' = the keys exist but this build cannot open them (macOS update). */
        store: 'readable' | 'none' | 'unreadable';
        providers: string[];
        hf: boolean;
        secure: boolean;
        /** The waiting export; createdAt and seal are null when the file is not a key export. */
        file: { path: string; createdAt: string | null; seal: 'machine' | 'passphrase' | null } | null;
        minPassphrase: number;
      };
    }>;
    /** '' seals to this machine. Errors: PASSPHRASE_TOO_SHORT (1 to 11 characters), KEYS_LOCKED, NOTHING_TO_EXPORT, WRITE_FAILED: … */
    transferExport(passphrase: string): Promise<{
      success: boolean; error?: string;
      data?: { path: string; seal: 'machine' | 'passphrase'; providers: string[]; hf: boolean };
    }>;
    /**
     * Fills only the providers with no key today; a complete import deletes the file.
     * The passphrase is ignored on a machine-sealed file. Errors: PASSPHRASE_EMPTY, NO_FILE,
     * NOT_A_KEY_FILE, WRONG_PASSPHRASE, OTHER_MACHINE, SAVE_REFUSED: …
     */
    transferImport(passphrase: string): Promise<{
      success: boolean; error?: string;
      data?: { written: string[]; kept: string[]; hf: 'imported' | 'kept' | 'absent' | 'refused'; fileDeleted: boolean };
    }>;
    transferDelete(): Promise<{ success: boolean; error?: string }>;
  };

  /**
   * The automatic encrypted backup to a folder the person owns: their cloud
   * client's folder, an external disk, a USB key (doc 216). Names and sizes
   * only: no key value ever reaches the renderer.
   */
  backup: {
    status(): Promise<{ success: boolean; error?: string; data?: BackupStatusView }>;
    /** Errors: PASSPHRASE_TOO_SHORT, DESTINATION_MISSING, ALREADY_RUNNING (a run goes). `noPassword: true` sets it up without a password (passphrase ignored). */
    setup(passphrase: string, settings: Partial<BackupSettingsView> & { noPassword?: boolean }): Promise<{ success: boolean; error?: string; data?: BackupStatusView }>;
    /** Errors: ALREADY_RUNNING for a new destination while a run goes (frequency and keep are taken). */
    update(settings: Partial<BackupSettingsView>): Promise<{ success: boolean; error?: string; data?: BackupSettingsView }>;
    /** Starts a run and answers at once. Errors: ALREADY_RUNNING. */
    runNow(): Promise<{ success: boolean; error?: string; data?: { started: boolean } }>;
    checkPassphrase(passphrase: string): Promise<{ success: boolean; error?: string; data?: { matches: boolean } }>;
    /** Errors: NO_FOLDER, NOT_A_BACKUP_FOLDER. */
    /** Errors: NO_FOLDER, FOLDER_MISSING (not there), FOLDER_UNREADABLE, NOT_A_BACKUP_FOLDER. */
    listSets(folder: string): Promise<{ success: boolean; error?: string; data?: { root: string; sets: BackupSetView[] } }>;
    /**
     * Errors: NOT_A_BACKUP, PASSPHRASE_EMPTY, PASSPHRASE_INVALID, VAULT_KEY_CONFLICT,
     * WALLET_CONFLICT (data.detail names the wallets; call again with replaceWallets once
     * the person confirmed), KIT_FAILED, OBJECT_DAMAGED, UNSAFE_PATH, WRITE_FAILED.
     * The app relaunches when files came back.
     */
    restore(manifestPath: string, passphrase: string, keysOnly: boolean, replaceWallets?: boolean): Promise<{
      success: boolean; error?: string; detail?: string;
      data?: { setId: string; vaults: number; homeFiles: number; relaunching: boolean; kit: { secrets: string[]; sealedFiles: string[]; movedAside: string[]; vaultKey: 'armed' | 'already' | 'absent'; failed: string[] } };
    }>;
    pickFolder(): Promise<{ success: boolean; error?: string; data?: { path: string | null } }>;
    openFolder(): Promise<{ success: boolean; error?: string }>;
  };

  /** Connect a coding agent to the app's own MCP servers (doc 155 lot 3). */
  agentConnect: {
    status(): Promise<{
      success: boolean; error?: string;
      data?: {
        ides: Array<{
          id: 'cursor' | 'antigravity' | 'claude-code';
          label: string;
          kind: 'json' | 'cli';
          /** Its folder exists in the home folder. */
          present: boolean;
          /**
           * What its config holds of ours. `connected` = both entries the app
           * wrote, launching this build; `foreign` = a pasted `mnemosyne` entry
           * (npx); `stale` = ours, older path; `partial` = one of the two.
           * null = unknown: Claude Code (never read) or a file that would not open.
           */
          state: 'connected' | 'stale' | 'partial' | 'foreign' | 'none' | null;
          path: string | null;
        }>;
        /** false = the app's MCP servers are not on disk: nothing can be connected. */
        bundled: boolean;
        /** false = an AppImage, whose path moves at every launch: only the npx line works. */
        stable: boolean;
        /** false = a dev build: it never writes an agent's config (its paths point into a checkout). */
        packaged: boolean;
        claudeCommands: string[];
        npxFallback: string;
      };
    }>;
    /** Errors: UNKNOWN_AGENT, RUN_THE_COMMAND, UNSTABLE_PATH, DEV_BUILD, NO_BUNDLE, UNREADABLE_CONFIG, READ_FAILED: …, WRITE_FAILED: … */
    connect(ide: string): Promise<{ success: boolean; error?: string; data?: { path: string; changed: boolean } }>;
  };

  /** The agent's setup door (doc 155): main asks the canvas to open Settings on a page. */
  setup: {
    onOpenSettings(cb: (req: { requestId: string; page: string }) => void): () => void;
    openSettingsDone(result: { requestId: string; ok: boolean; error?: string }): void;
    /** Lot 2: an agent's first-run plan. The wizard shows it and answers `proposalShown`. */
    onProposal(cb: (req: {
      requestId: string;
      id: string;
      plan: {
        userName?: string; aiName?: string; language?: string; identity?: string[];
        folders?: string[]; repos?: string[]; llm?: string; voice?: boolean; spines?: string[];
      };
      /** Measured by the app, one per kept folder. `partial` = the walk stopped early: a floor. */
      measures: Array<{ path: string; files: number; bytes: number; partial: boolean }>;
    }) => void): () => void;
    proposalShown(result: { requestId: string; ok: boolean; error?: string }): void;
    /** The person's answer. 'completed' is sent when the wizard's final save is done. */
    proposalOutcome(answer: { id: string; outcome: 'accepted' | 'dismissed' | 'completed' }): void;
  };

  /**
   * The user's own Hugging Face account, for repos that will not serve
   * anonymously (doc 90). No getter for the token: the renderer never holds it.
   */
  hf: {
    /** Local only — no network. Safe to call on every mount. */
    status(): Promise<{
      success: boolean; error?: string;
      data?: {
        present: boolean;
        savedAt: number | null;
        seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable';
        /** Where the human makes one. Owned by the host so the two cannot drift. */
        tokenUrl: string;
      };
    }>;
    /** Stores, then asks Hugging Face who it belongs to. The check is free.
     *  🚨 `verdict: 'unreachable'` is an UNKNOWN, never a rejection — the token
     *  is kept and the UI must not call it invalid. */
    setToken(token: string): Promise<{
      success: boolean; error?: string;
      data?: {
        present: boolean;
        savedAt: number | null;
        seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable';
        warning: 'UNEXPECTED_PREFIX' | null;
        verdict: 'valid' | 'rejected' | 'unreachable';
        account: string | null;
        detail: string | null;
      };
    }>;
    /** Re-asks about the stored token. Same three verdicts. */
    verify(): Promise<{
      success: boolean; error?: string;
      data?: { verdict: 'valid' | 'rejected' | 'unreachable'; account: string | null; detail: string | null };
    }>;
    /** Forgets the token. Downloaded weights stay: they are already theirs. */
    clearToken(): Promise<{
      success: boolean; error?: string;
      data?: { present: boolean; savedAt: number | null; seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable' };
    }>;
  };
  /** Theia image memory (doc 86) — engine install, weights download, index pass. */
  /** ffmpeg in Settings > Video (doc 89 §1). */
  videoTools: {
    status(): Promise<{ success: boolean; data?: { supported: boolean; installed: boolean; version: string; downloadBytes: number | null; downloading: boolean }; error?: string }>;
    /** The encoder found on this machine: h264_nvenc · h264_qsv · h264_amf · h264_mf, or libvpx-vp9 (WebM) without one. */
    encoder(): Promise<{ success: boolean; data?: { encoder: string }; error?: string }>;
    /** FFMPEG_CHECKSUM · FFMPEG_UNSUPPORTED_PLATFORM · FFMPEG_EXTRACT · ALREADY_RUNNING */
    download(): Promise<{ success: boolean; error?: string }>;
    onProgress(cb: (p: { pct: number; bytes?: number; total?: number; bps?: number | null; done?: boolean }) => void): () => void;
  };
  /** Forge 3D's local model (doc 235): GLB-3D-Coder 4B on the app's llama-server. */
  forge3d: {
    status(): Promise<{ success: boolean; error?: string; data?: Forge3dStatusView }>;
    /** FORGE_UNSUPPORTED · FORGE_BUSY · [ERR_LLM_SERVER_CHECKSUM] … · DOWNLOAD_STALLED:… */
    setup(): Promise<{ success: boolean; error?: string; data?: Forge3dStatusView }>;
    remove(): Promise<{ success: boolean; error?: string; data?: Forge3dStatusView }>;
    /** FORGE_BAD_PROMPT · FORGE_BUSY · FORGE_NOT_INSTALLED · FORGE_NO_GPU · FORGE_STOPPED · FORGE_STALLED · FORGE_STREAM_CUT … */
    generate(requestId: string, prompt: string): Promise<{ success: boolean; error?: string; data?: Forge3dDoneView }>;
    cancel(requestId: string): Promise<{ success: boolean; error?: string }>;
    onDelta(cb: (d: { requestId: string; thought: string; answer: string; tokens: number }) => void): () => void;
    onSetupProgress(cb: (p: { pct: number; done?: boolean }) => void): () => void;
  };
  /** A video becomes a 3D object (doc 163 lot 1). */
  splat: {
    status(): Promise<{ success: boolean; error?: string; data?: { supported: boolean; unsupportedReason: 'colmapNoLinux' | 'needsMacos15' | 'ffmpegNoMac' | 'noBuildForArch' | null; installed: boolean; version: string; flavor: 'cuda' | 'cpu' | null; wantFlavor: 'cuda' | 'cpu' | null; downloadBytes: number | null; downloading: boolean; ffmpegInstalled: boolean; framesReader?: 'ffmpeg' | 'chromium' | null; objectOnly: 'ready' | 'noEngine' | 'noMatte'; job: SplatJobView | null } }>;
    /** SPLAT_CHECKSUM · SPLAT_UNSUPPORTED_PLATFORM · SPLAT_EXTRACT · ALREADY_RUNNING */
    download(): Promise<{ success: boolean; error?: string; data?: { flavor: 'cuda' | 'cpu' } }>;
    /** NOT_A_VIDEO · PATH_OUTSIDE_HOME · NOT_A_FILE · ALREADY_RUNNING · WAITING_FOR_CONFIRM · SPLAT_NOT_INSTALLED · FFMPEG_NOT_INSTALLED · THEIA_ENGINE_REQUIRED · MATTE_NOT_INSTALLED */
    start(videoPath: string, quality: 'preview' | 'full', scope?: 'object' | 'scene' | 'place', frames?: number): Promise<{ success: boolean; error?: string; data?: SplatJobView }>;
    /** An object already made, with other settings: its frames, placement and cut-outs are reused. NO_SUCH_OBJECT · REDO_SOURCE_INCOMPLETE · ALREADY_RUNNING · … */
    redo(fromId: string, quality: 'preview' | 'full', scope?: 'object' | 'scene' | 'place'): Promise<{ success: boolean; error?: string; data?: SplatJobView }>;
    /** A paused object continued from its step, as a new version: quality, scope and total from its manifest. */
    resume(fromId: string): Promise<{ success: boolean; error?: string; data?: SplatJobView }>;
    /** A place made again with a day's photos placed in its model (doc 166 §16.y), a new version. NOT_A_PLACE · NO_PHOTOS · TOO_MANY_PHOTOS · PHOTOS_MISSING · PATH_OUTSIDE_HOME · FFMPEG_NOT_INSTALLED · … */
    complete(fromId: string, photos: string[], quality: 'preview' | 'full'): Promise<{ success: boolean; error?: string; data?: SplatJobView }>;
    /** A folder of photos instead of a video (20 to 400, in name order). NOT_A_FOLDER · PATH_OUTSIDE_HOME · TOO_FEW_PHOTOS · TOO_MANY_PHOTOS · FFMPEG_NOT_INSTALLED · … */
    startPhotos(photosDir: string, quality: 'preview' | 'full', scope?: 'object' | 'scene' | 'place', frames?: number): Promise<{ success: boolean; error?: string; data?: SplatJobView }>;
    continueJob(id: string): Promise<{ success: boolean; error?: string }>;
    cancel(id: string): Promise<{ success: boolean; error?: string }>;
    /** Stop Brush and keep its last object. NO_SUCH_JOB · NOTHING_TO_KEEP */
    keepNow(id: string): Promise<{ success: boolean; error?: string }>;
    /** The objects already made, newest first (doc 163 lot 2). */
    list(): Promise<{ success: boolean; error?: string; data?: { objects: SplatEntry[]; root?: string } }>;
    /** One piece (≤ 8 MB) of scene.spz · scene.ply · cameras.json · manifest.json · a frame (frames/ · frames-all/ · work/all/ · frames-masked/) · work/exports/live.spz. BAD_ID · BAD_FILE · NOT_FOUND */
    read(id: string, file: string, offset?: number, length?: number): Promise<{ success: boolean; error?: string; data?: { base64: string; offset: number; length: number; total: number } }>;
    /** The frame files of one folder of an object, or of the job making it (all · frames · masked). BAD_ID · BAD_DIR */
    frames(id: string, dir: 'all' | 'frames' | 'masked'): Promise<{ success: boolean; error?: string; data?: { names: string[] } }>;
    /** One category of one object to the recycle bin. NO_SUCH_OBJECT · NOT_FREEABLE · OBJECT_BUSY · NOTHING_TO_FREE · TRASH_FAILED */
    free(id: string, category: SplatFreeable): Promise<{ success: boolean; error?: string; data?: { freed: { files: number; bytes: number } | null; weights: SplatEntry['weights'] } }>;
    /** The whole object to the recycle bin; OBJECT_BUSY while a job writes or reads it. */
    remove(id: string): Promise<{ success: boolean; error?: string; data?: { removed: string } }>;
    /** This finished object becomes the main version of its object (doc 163, versions). NO_SUCH_OBJECT · NOT_FINISHED */
    setMain(id: string): Promise<{ success: boolean; error?: string; data?: { versionOf: string; main: string } }>;
    /** Two dates in one frame (doc 163 lot 5). BAD_ID · SAME_OBJECT · ALREADY_RUNNING · SPLAT_JOB_RUNNING · SPLAT_NOT_INSTALLED */
    align(refId: string, movedId: string): Promise<{ success: boolean; error?: string; data?: SplatAlignView }>;
    alignStatus(): Promise<{ success: boolean; error?: string; data?: SplatAlignView | null }>;
    /** NOT_RUNNING */
    alignCancel(): Promise<{ success: boolean; error?: string }>;
    /** The photos of one moment of a day placed in a place's model (doc 166 §16): a job, read with placeStatus. */
    placePhotos(placeId: string, photos: string[]): Promise<{ success: boolean; error?: string; data?: SplatPlaceView }>;
    placeStatus(): Promise<{ success: boolean; error?: string; data?: SplatPlaceView | null }>;
    placeCancel(): Promise<{ success: boolean; error?: string }>;
    onToolsProgress(cb: (p: { pct: number; bytes?: number; total?: number; bps?: number | null; done?: boolean }) => void): () => void;
    onJob(cb: (v: SplatJobView) => void): () => void;
  };
  /** The assistant's faces of one's own (doc 180 §11): one JSON file each in ~/.mnemosyne/faces. */
  faces: {
    list(): Promise<{ success: boolean; data?: Array<{ id: string; name: string; createdAt: number; spec: unknown; source?: string }>; error?: string }>;
    /** `id` replaces that kept face in place; `source` is the picture it was read from.
     *  BAD_SPEC when the spec could not be drawn, TOO_LARGE past 4 MB, BAD_ID / NOT_FOUND for an `id`, LICENSE_REQUIRED. */
    save(req: { name: string; spec: unknown; id?: string; source?: string }): Promise<{ success: boolean; data?: { id: string; name: string; createdAt: number; spec: unknown; source?: string }; error?: string }>;
    /** BAD_ID for an id that is not one of ours, NOT_FOUND when already gone. */
    delete(req: { id: string }): Promise<{ success: boolean; error?: string }>;
  };
  /**
   * The local explorer (doc 174). Every path is fenced in main: a watched
   * folder or a declared place, by name and by real path. Files and
   * thumbnails are read through `mnemo-media://`, with the key `mediaKey` gives.
   */
  explorer: {
    /** NOT_A_SHELL_FRAME when asked from inside a frame. */
    mediaKey(): Promise<{ success: boolean; error?: string; data?: { key: string } }>;
    places(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        watched: Array<{ path: string; name: string; vaultId: string; vaultName: string }>;
        declared: Array<{ path: string; name: string; memory: 'mem' | 'excluded' | 'none'; exists: boolean }>;
        excluded: Array<{ path: string; name: string; vaultName: string | null }>;
        /** Vaults a folder can be memorized into: no app sandbox, no Memory Pack; `private` = MAXIMUM. */
        vaults: Array<{ workspaceId: string; name: string; workspacePath: string; private: boolean }>;
        placesReadable: boolean;
        imageIngest: boolean;
        defaultExtensions: string[];
      };
    }>;
    /** Main opens the folder dialog. `path: null` = cancelled. DRIVE_ROOT, HOME_FOLDER, SECRET_FOLDER, APP_DATA, PLACES_UNREADABLE. */
    addPlace(): Promise<{ success: boolean; error?: string; data?: { path: string | null } }>;
    removePlace(req: { path: string }): Promise<{ success: boolean; error?: string; data?: { removed: boolean } }>;
    list(req: {
      path: string; offset?: number; limit?: number;
      sort?: 'name' | 'date' | 'size' | 'kind';
      kind?: 'all' | 'image' | 'video' | 'audio' | 'doc' | 'other';
      /** Name search over the WHOLE folder (case and accents ignored); `total` counts the matches. */
      q?: string;
    }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        path: string;
        name: string;
        memory: 'mem' | 'excluded' | 'none';
        vaultName: string | null;
        /** The owning vault's workspace id, the one `theia.explorerSearch` scopes by. */
        vaultId: string | null;
        /** True when this folder IS (or contains) a vault's watched root: never excludable. */
        watchedRoot: boolean;
        /** Watched folders holding this one or inside it: « Mémoriser » is refused when > 0 and the folder is not watched. */
        overlapping: number;
        /** Whether the chat can read an image from here (its fence is the home and the knowledge folder). */
        chatReadable: boolean;
        parent: string | null;
        files: Array<{
          name: string; path: string;
          kind: 'image' | 'video' | 'audio' | 'doc' | 'other';
          /** null when the stat failed — never 0. */
          size: number | null;
          mtime: number | null;
          memory: 'mem' | 'excluded' | 'none' | 'unread';
        }>;
        /** On the first page only. */
        folders: Array<{ name: string; path: string; memory: 'mem' | 'excluded' | 'none' }> | null;
        total: number;
        counts: Record<'all' | 'image' | 'video' | 'audio' | 'doc' | 'other', number>;
        /** On the first page only. */
        years: Array<{ year: number; count: number }> | null;
        statFailed: number;
      };
    }>;
    /** IS_WATCHED_ROOT, NOT_EXCLUDED, NOT_A_FOLDER, OUTSIDE_PLACES, PLACES_UNREADABLE. `applied: false` = written, takes effect at the next launch. */
    setNever(req: { path: string; never: boolean }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        scope: 'vault' | 'places'; path: string; vaultName: string | null;
        rewatched: boolean; applied: boolean; watchError?: string | null;
      };
    }>;
    /**
     * Forgets what an excluded folder memorized before its exclusion, in the
     * vaults that exclude it (doc 174 §4.1). `dryRun` only counts. `count` is
     * what was counted or forgotten. NOT_EXCLUDED, VAULT_NOT_MOUNTED, MANIFEST_UNREADABLE.
     */
    forgetExcluded(req: { path: string; dryRun?: boolean }): Promise<{
      success: boolean;
      error?: string;
      data?: { count: number; vaultName: string };
    }>;
    reveal(req: { path: string }): Promise<{ success: boolean; error?: string }>;
    /** NOT_OPENABLE for anything the explorer does not show (no executables). */
    openFile(req: { path: string }): Promise<{ success: boolean; error?: string }>;
    /** A Markdown note of a place (doc 174 §15): LF, no BOM. NOT_EDITABLE, TOO_LARGE, NOT_UTF8. */
    readText(req: { path: string }): Promise<{ success: boolean; error?: string; data?: { content: string; mtimeMs: number; size: number } }>;
    /**
     * Writes it back. CHANGED_ON_DISK (with the file's current `mtimeMs`) when
     * the file moved since `mtimeMs`; `force` overwrites after the person chose.
     */
    writeText(req: { path: string; content: string; mtimeMs: number; force?: boolean }): Promise<{ success: boolean; error?: string; data?: { mtimeMs: number; size?: number } }>;
    /** The installed programs that can open this file (doc 174 §16): Obsidian inside one of its vaults, VS Code for text. */
    noteApps(req: { path: string }): Promise<{ success: boolean; error?: string; data?: { apps: Array<{ id: 'obsidian' | 'vscode'; name: string }> } }>;
    /** APP_NOT_OFFERED when that program is not offered for this file. */
    openInApp(req: { path: string; app: 'obsidian' | 'vscode' }): Promise<{ success: boolean; error?: string }>;
    /** A PDF's page count (doc 174 §17). NOT_A_PDF, TOO_LARGE (200 MB). */
    pdfInfo(req: { path: string }): Promise<{ success: boolean; error?: string; data?: { pages: number } }>;
    /** One page drawn by main, `width` px wide (200-2400). BAD_PAGE, NOT_DRAWN. */
    pdfPage(req: { path: string; page: number; width: number }): Promise<{ success: boolean; error?: string; data?: { dataUrl: string; width: number | null; height: number | null } }>;
    /** Doc 248: grants the app folder's PDF `rel` to the PDF reader; answers its full path. */
    grantAppPdf(req: { folder: string; rel: string }): Promise<{ success: boolean; error?: string; data?: { path: string } }>;
    /** Doc 248: writes `<name> <suffix>.pdf` next to `path` with the annotations; never over a file. */
    pdfSaveAnnotated(req: { path: string; annotations: unknown[]; suffix: string }): Promise<{ success: boolean; error?: string; data?: { path: string; count: number } }>;
    /** Doc 248: the file dragged out of the window into another program (WhatsApp, a mail, a folder). */
    dragOut(req: { path: string }): Promise<{ success: boolean; error?: string }>;
    /** A file of a cartridge's own app folder (`.json`, `.pdf`) dragged out of its window (doc 177 §27.6). */
    dragOutAppFile(req: { folder: string; rel: string }): Promise<{ success: boolean; error?: string }>;
    /** Doc 248: the file on the clipboard; `path` when the OS can only take its path as text. */
    copyFile(req: { path: string }): Promise<{ success: boolean; error?: string; data?: { copied: 'file' | 'path' } }>;
  };
  /**
   * « Open with Mnemosyne » (ipc/openWithHandlers): a file the OS hands over
   * (a Markdown note, a PDF) opens in a file window on the board. Shell frames
   * only. Its exact path is let through the explorer's fence, nothing around it.
   */
  openWith: {
    /**
     * The files handed over before the board listened, taken once, and the
     * Hugging Face model link waiting, if any (`modelLinks`). Asking also
     * starts the two pushes below.
     */
    pending(): Promise<{ success: boolean; error?: string; data?: { files: Array<{ path: string; name: string }>; modelLinks?: OpenWithModelLink[] } }>;
    /** `opened` = handed over by the OS; `inMemory` = already read by a watched folder (`vaultName` says which). */
    status(req: { path: string }): Promise<{ success: boolean; error?: string; data?: { opened: boolean; inMemory: boolean; vaultName: string | null } }>;
    /** A COPY into the vault's watched folder; the original stays. NOT_HANDED_OVER, NOT_FOUND, NO_TARGET, VAULT_REFUSES_TYPE. */
    memorize(req: { path: string; workspaceId: string }): Promise<{ success: boolean; error?: string; data?: { copiedTo: string } }>;
    /** A file handed over while the board runs. Returns the unsubscribe. */
    onFile(cb: (p: { path: string; name: string }) => void): () => void;
    /** A Hugging Face « Use this model » link arrived while the board runs. Returns the unsubscribe. */
    onModelLink(cb: (link: OpenWithModelLink) => void): () => void;
  };
  /**
   * The explorer's music listens (doc 200). Main reads what a track is from
   * the file itself, judges each start against `rule`, and counts from the
   * listens vault's ledger. Shell frames only; paths behind the explorer's fence.
   */
  music: {
    /** One start of a track. `counted: false` carries why (TOO_SHORT_TRACK, BELOW_THRESHOLD, BAD_NUMBERS). */
    listen(req: { path: string; durationS: number | null; playedS: number }): Promise<{
      success: boolean; error?: string;
      data?: ({ counted: true; count: MusicTrackCount; identity: MusicTrackIdentity; vaultCreated: boolean }
        | { counted: false; verdict: 'TOO_SHORT_TRACK' | 'BELOW_THRESHOLD' | 'BAD_NUMBERS' }) & { rule: MusicListenRule };
    }>;
    /** What a track is and how many listens it has. NOT_A_SOUND, OUTSIDE_PLACES, NO_VAULT_ROOT. */
    track(req: { path: string }): Promise<{
      success: boolean; error?: string;
      data?: { identity: MusicTrackIdentity; count: MusicTrackCount; rule: MusicListenRule };
    }>;
    /** Counts by track or by artist, ISO bounds `from` inclusive, `to` exclusive. */
    listenStats(req: { by: 'track' | 'artist'; from?: string; to?: string }): Promise<{
      success: boolean; error?: string;
      data?: {
        rows: Array<{ key: string; title: string | null; artist: string | null; count: number; lastAt: string }>;
        total: number; noArtist: number; unreadable: number; rule: MusicListenRule;
      };
    }>;
  };
  /** Mnemosyne writes back into Obsidian (doc 174 §18). */
  obsidian: {
    /** The vaults Obsidian lists in its own `obsidian.json` (none when Obsidian never ran). */
    vaults(): Promise<{ success: boolean; error?: string; data?: { vaults: Array<{ path: string; name: string }> } }>;
    /**
     * Writes the answer as a NEW note in `<vault>/_mnemosyne-notes/`, never over a
     * note. NOT_AN_OBSIDIAN_VAULT, NOTES_DIR_IS_LINK, CORE_TOO_OLD, TOO_LARGE.
     */
    exportNote(req: { vault: string; answer: string; question?: string; sourcePaths?: string[]; sourcesHeading?: string }): Promise<{ success: boolean; error?: string; data?: { path: string; name: string } }>;
    /** Opens in Obsidian a note this door wrote. NOT_AN_EXPORTED_NOTE otherwise. */
    openNote(req: { path: string }): Promise<{ success: boolean; error?: string }>;
    /**
     * A note's topic as one `mnemo-spine:` line of its header (doc 174 §19).
     * `preview` says the line; `write` writes it, naming the preview's mtime.
     * NOT_IN_AN_OBSIDIAN_VAULT, NOT_A_NOTE, TOPIC_UNKNOWN, BAD_FRONTMATTER,
     * NOTE_DECLARES_SPINE, CHANGED_ON_DISK, NOT_UTF8, TOO_LARGE.
     */
    noteTopic(req: { op: 'preview' | 'write'; path: string; topic: string; mtimeMs?: number }): Promise<{
      success: boolean; error?: string;
      data?: { line: string; previous: string | null; changed: boolean; mtimeMs: number };
    }>;
    /**
     * The saved conversation summarised by ONE model call into a new note of
     * `<vault>/_mnemosyne-notes/` (doc 174 §20). `cutNotice` holds `{{n}}`, said
     * when older messages were left out. NOT_AN_OBSIDIAN_VAULT,
     * CONVERSATION_NOT_FOUND, CONVERSATION_EMPTY, SUMMARY_EMPTY, and the router's
     * refusal when the scope holds a protected vault and only the cloud answers.
     */
    exportConversation(req: { vault: string; conversationId: string; cutNotice?: string }): Promise<{ success: boolean; error?: string; data?: { path: string; name: string } }>;
  };
  theia: {
    status(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        config: { enabled: boolean; ocrImages: boolean; rmbgModel: 'lite' | 'hq'; extractDocImages: boolean };
        engineReady: boolean;
        modelReady: boolean;
        warm: boolean;
        device: string;
        /** GPU picture: detection, venv torch flavor, shared-wheel presence. */
        gpu: {
          gpuDetected: boolean;
          gpuName: string | null;
          vramMb: number | null;
          venvOnGpu: boolean;
          wheelsPresent: boolean;
        };
        modelId: string;
        indexRunning: boolean;
        /** A debounced auto pass is armed and will fire shortly. */
        indexScheduled: boolean;
        /** Last pass this session (auto or manual); null = none yet.
         *  `error` is present when the pass DIED partway (theiaIndexer records
         *  the counters it reached alongside the reason). Without it the screen
         *  reads a crashed pass as a normal, quieter success. */
        lastPass: {
          at: string; vaults: number; derived: number; failed: number;
          skippedMissingFile: number; auxRefreshed: number; spinesAssigned: number;
          error?: string;
        } | null;
        activeJob: { kind: string; pct: number; stage?: string } | null;
        /** Per-quality matting readiness (doc 86 §17). */
        rmbgReady: { lite: boolean; hq: boolean };
        upscalerReady: boolean;
        /** The depth model (doc 163) is on disk and verified. */
        depthReady: boolean;
      };
    }>;
    setEnabled(enabled: boolean): Promise<{ success: boolean; error?: string; data?: { config: { enabled: boolean } } }>;
    /** [GAPS] Read the words printed on ingested images. Armed live, not at boot. */
    setOcrImages(enabled: boolean): Promise<{ success: boolean; error?: string; data?: { config: { ocrImages: boolean } } }>;
    /** [DOC-IMAGES] Pull the pictures out of .docx files (doc 86 §19). */
    setDocImages(enabled: boolean): Promise<{ success: boolean; error?: string; data?: { config: { extractDocImages: boolean } } }>;
    install(): Promise<{ success: boolean; error?: string }>;
    downloadModel(): Promise<{ success: boolean; error?: string }>;
    /** The upscaler's weights (doc 88), from Settings > Images. UPSCALER_CHECKSUM · THEIA_ENGINE_REQUIRED · ALREADY_RUNNING */
    downloadUpscaler(): Promise<{ success: boolean; error?: string }>;
    /** The depth model (doc 163), from Settings > Images. DEPTH_CHECKSUM · THEIA_ENGINE_REQUIRED · ALREADY_RUNNING */
    downloadDepth(): Promise<{ success: boolean; error?: string }>;
    /** Swap the venv's CPU torch for the pinned CUDA build; resolves only
     *  after a VALIDATED cuda boot (a green install still on CPU is an error). */
    upgradeGpu(): Promise<{ success: boolean; error?: string; data?: { device: string } }>;
    /** "Don't offer again" on the intensive-import GPU prompt. */
    dismissGpuHint(): Promise<{ success: boolean; error?: string }>;
    /** Background removal (doc 86 §17): writes a full-resolution RGBA PNG into
     *  stickersDir() and returns its path — the source file is never touched.
     *  Uses the quality picked in Settings (rmbgModel); first use pays a
     *  one-time engine preparation (progress on theia:progress).
     *  Errors: THEIA_ENGINE_REQUIRED, UNSUPPORTED_FILE, FILE_TOO_LARGE, ALREADY_RUNNING,
     *  and `SPAWN_BLOCKED: <detail>` when the engine is installed but the OS
     *  refused to launch its interpreter (main/models/spawnFailure.ts). */
    removeBackground(path: string): Promise<{ success: boolean; error?: string; data?: { path: string } }>;
    /** Reframes on the subject. `margin` is a SHARE of the subject's size (0..1). */
    cropSubject(path: string, margin?: number): Promise<{ success: boolean; error?: string; data?: { path: string } }>;
    /**
     * The brand kits agents pushed (doc 244 §9): the app's own copies of their
     * pictures. `at` says when, so a push is merged once.
     */
    pushedKits(): Promise<{ success: boolean; error?: string; data?: Array<{
      id: string; name: string; by: string; at: number; picks: Array<{ filePath: string; name: string }>;
    }> }>;
    /** Each new push; returns the unsubscribe. */
    onKitsPushed(cb: () => void): () => void;
    /** Which doors can draw right now. An unavailable route carries its reason. */
    imageRoutes(): Promise<{
      success: boolean; error?: string;
      data?: {
        routes: Array<{
          route: 'gemini' | 'openai' | 'xai' | 'minimax' | 'qwen' | 'openrouter' | 'vertex' | 'mnemo' | 'local';
          available: boolean;
          reason?: string;
          needsModelName?: boolean;
          /** This route can split a design into layers (OpenRouter). */
          layers?: boolean;
          models: Array<{
            id: string; label?: string; method: 'generateContent' | 'predict';
            route: string; supportsMask: boolean;
            /** How many brand-kit references this model may be shown. 0 = none. */
            refsMax?: number;
            /** Who made it, on a route serving many makers (OpenRouter). */
            vendor?: string;
          }>;
        }>;
      };
    }>;
    /** Generates into the staging vault. `workspaceId` also keeps a copy in that vault.
     *  `edit` is a zone: the picture, and the mask on the routes that take one.
     *  `refs` is the brand kit: pictures the model is SHOWN, never changed. */
    generateImage(req: {
      prompt: string;
      model?: { id: string; method: string };
      workspaceId?: string;
      aspectRatio?: string;
      route?: 'gemini' | 'openai' | 'xai' | 'minimax' | 'qwen' | 'openrouter' | 'vertex' | 'mnemo' | 'local';
      edit?: { image: string; mask?: string; mimeType?: string };
      refs?: Array<{ data: string; mimeType: string }>;
      /** Echoed on this drawing's `theia:progress` events, so two drawings in one window each read their own. */
      jobId?: string;
      /** Ask the local route for a small JPEG of the picture at each step. */
      preview?: boolean;
    }):
      Promise<{
        success: boolean; error?: string;
        data?: {
          path: string; model: string; savedTo: string | null; ratioApplied?: boolean | null;
          /** Why the picture was made but not kept in the chosen vault. */
          keepError?: string;
          /** Whether the references reached the model. `false` = a billed
           *  picture drawn without the charter; the studio must say so. */
          refsApplied?: boolean | null;
          /** Where a LOCAL run drew it. Absent on a cloud route. */
          device?: string;
          /** What the provider billed for this picture, in USD, when it
           *  reports it (OpenRouter). Absent = not reported, never free. */
          costUsd?: number;
        };
      }>;
    /** Splits a design into RGBA layers on OpenRouter, one staged file per
     *  layer, in the model's order. The picture travels as bytes, never a path. */
    decomposeLayers(req: { image: string; mimeType: string }): Promise<{
      success: boolean; error?: string;
      data?: {
        paths: string[]; model: string;
        /** The bill for the WHOLE call, when OpenRouter reported one. */
        costUsd?: number;
      };
    }>;
    /** Every line of text in a staging picture, with its quadrilateral in the picture's pixels (doc 92 §20). */
    textLines(imagePath: string): Promise<{
      success: boolean; error?: string;
      data?: { lines: Array<{ text: string; score: number; box: Array<[number, number]> }>; w: number; h: number };
    }>;
    /** Erases the letters inside these boxes, locally, into a new staging file. */
    textErase(imagePath: string, boxes: Array<Array<[number, number]>>): Promise<{
      success: boolean; error?: string; data?: { path: string };
    }>;
    /** The machine's font families, for the studio's text planes (doc 92 §22). Cached for the session. */
    systemFonts(): Promise<{ success: boolean; error?: string; data?: { families: string[] } }>;
    /** Writes a PNG the renderer produced (the manual crop) into staging. */
    generationWrite(dataUrl: string, suffix?: string): Promise<{ success: boolean; error?: string; data?: { path: string } }>;
    /** What is waiting in the staging vault, newest first. */
    generationList(): Promise<{ success: boolean; error?: string; data?: { items: Array<{ path: string; name: string; at: number; bytes: number }> } }>;
    /** The human gate: promote one generation into a chosen vault. */
    generationSave(path: string, workspaceId: string): Promise<{ success: boolean; error?: string; data?: { path: string } }>;
    generationDiscard(path: string): Promise<{ success: boolean; error?: string }>;
    /** Keeps the subject sharp, blurs what is behind. `radius` is a share of the smaller side. */
    blurBackground(path: string, radius?: number): Promise<{ success: boolean; error?: string; data?: { path: string } }>;
    /** Cuts the subject out onto a solid outline of its own shape. `width` is a share too. */
    outlineSticker(path: string, width?: number): Promise<{ success: boolean; error?: string; data?: { path: string } }>;
    /** Persist the matting quality — the chosen model downloads at first use. */
    setRmbgModel(model: 'lite' | 'hq'): Promise<{ success: boolean; error?: string; data?: { config: { enabled: boolean; rmbgModel: 'lite' | 'hq' } } }>;
    runIndex(): Promise<{
      success: boolean;
      error?: string;
      data?: { outcome: string; vaults: number; derived: number; failed: number; skippedMissingFile: number; auxRefreshed?: number; spinesAssigned?: number };
    }>;
    /** [DOC-86 §13] Gallery: vaults that HOLD images, with counts. */
    galleryVaults(): Promise<{
      success: boolean;
      error?: string;
      /** `pending`: images ingested but not yet derived by Theia — G28. Optional
       *  on the wire; null = the selector failed on that vault (unknown, not 0). */
      data?: { vaults: Array<{ workspaceId: string; name: string; count: number; pending?: number | null }> };
    }>;
    /** One page of a vault's images — stored WebP thumbs, newest first.
     *  `total` rides the FIRST page only (offset 0); later pages return null
     *  and the caller keeps its stored total (the count cannot change mid-scroll).
     *  Filters (spine pill, pinned, min rating) narrow page AND total server-side;
     *  `categories` (the vault's, never the filter's) rides every first page. Rows carry the
     *  human layer's cell state (rating/pinned) for the hover icons. */
    galleryImages(req: {
      workspaceId: string; offset?: number; limit?: number;
      spine?: string; pinnedOnly?: boolean; minRating?: number;
    }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        images: Array<{
          chronicleId: number; filePath: string | null; fileName: string;
          thumbDataUrl: string | null; createdAt: string | null;
          rating: number | null; pinned: boolean;
        }>;
        total: number | null;
        categories?: Array<{ spine: string; count: number }> | null;
      };
    }>;
    /** « Montre-moi » for the local explorer (doc 174 §8): images found by
     *  what they show, in every active vault or the ones named. A score never
     *  says « nothing found »: `absent` and `transient` say WHY no search ran,
     *  `searched` ranks what came back (`allPaths` is the pool, rank order). */
    explorerSearch(req: { query: string; workspaceIds?: string[] }): Promise<{
      success: boolean;
      error?: string;
      data?:
        | {
            state: 'searched';
            results: Array<{
              workspaceId: string; vault: string; chronicleId: number;
              fileName: string; filePath: string | null; score: number;
              width: number; height: number; thumbDataUrl: string | null; spine: string | null;
            }>;
            allPaths: string[];
            pendingVaults: number | null;
            vaults: number;
            ms: number;
          }
        | { state: 'transient'; reason: 'warming' | 'indexing'; vaults: number; ms: number }
        | { state: 'absent'; reason: 'disabled' | 'not-installed' | 'no-vault' | 'unavailable'; vaults: number; ms: number };
    }>;
    /** Stored WebP thumbs by (workspaceId, chronicleId) — the chat panel's
     *  post-reload rehydration. Missing entries stay honest name chips. */
    thumbs(req: { items: Array<{ workspaceId: string; chronicleId: number }> }): Promise<{
      success: boolean; error?: string;
      data?: { thumbs: Record<string, string> };
    }>;
    /** One image's HUMAN layer + facts: spine, description, rating, pin,
     *  dims (from the stored vector payload), size (disk truth, null if gone). */
    imageMeta(req: { workspaceId: string; chronicleId: number }): Promise<{
      success: boolean; error?: string;
      data?: {
        chronicleId: number; spine: string; spineAsserted: boolean;
        description: string | null; rating: number | null; pinned: boolean;
        createdAt: string | null; filePath: string | null;
        width: number | null; height: number | null; sizeBytes: number | null;
      };
    }>;
    /** Applies one human patch to N images. A spineLabel is normalised to
     *  DYNAMIC_IMG_*, journaled (undoable), and ASSERTED — the zero-shot pass
     *  never overwrites the human's word. */
    imageMetaSet(req: {
      workspaceId: string;
      chronicleIds: number[];
      patch: { spineLabel?: string; description?: string | null; rating?: number | null; pinned?: boolean };
    }): Promise<{
      success: boolean; error?: string;
      data?: { updated: number; spineMoves: number; spineId: string | null };
    }>;
    /** Re-labels EVERY member of a category — a new name renames, an existing
     *  category's name merges. Journaled + human-asserted (undoable, and the
     *  zero-shot pass keeps off; the new word joins the taught vocabulary). */
    spineRename(req: { workspaceId: string; fromSpine: string; toLabel: string }): Promise<{
      success: boolean; error?: string;
      data?: { moved: number; spineId: string | null };
    }>;
    /** Trash the files (never a permanent unlink) + forget their chronicles. */
    galleryDelete(req: { workspaceId: string; filePaths: string[] }): Promise<{
      success: boolean; error?: string;
      data?: { deleted: number; failed: Array<{ path: string; error: string }> };
    }>;
    /** Pick photos (multi, main-side dialog) and copy them into the vault's watched folder. */
    galleryImport(req: { workspaceId: string }): Promise<{
      success: boolean; error?: string;
      data?: { imported: number; failed: Array<{ path: string; error: string }> };
    }>;
    /** Move photos to another vault's watched folder; the source vault forgets them. */
    galleryMove(req: { fromWorkspaceId: string; toWorkspaceId: string; filePaths: string[] }): Promise<{
      success: boolean; error?: string;
      data?: { moved: number; failed: Array<{ path: string; error: string }> };
    }>;
    /** `src`/`path` ride the rmbg done event only: the finished cut is PUSHED
     *  as a belt over the invoke's reply (proved lossy in a dev-worn window).
     *  `model` rides the rmbg matte events — the quality actually serving,
     *  which the ≤768 px routing may have picked over the Settings choice.
     *  `bytes`/`total`/`bps` ride the two DOWNLOAD events (weights, matting
     *  model). `bps: null` means not measured yet and must render as nothing:
     *  a rate of zero claims the transfer has stopped. */
    onProgress(cb: (p: { kind: string; pct: number; stage?: string; done?: boolean; src?: string; path?: string; model?: string; bytes?: number; total?: number; bps?: number | null; jobId?: string; preview?: string }) => void): () => void;
    /** [DOC-IMAGES] The catch-up pass over documents already in memory (doc 86 §19). */
    onDocImageProgress(cb: (p: { done: number; total: number; ingested: number; vault?: string; document?: string; finished?: true; cancelled?: true }) => void): () => void;
    cancelDocImages(): Promise<{ success: boolean; error?: string; data?: { running: boolean } }>;
    onIndexProgress(cb: (p: { vaultName: string; derived: number; failed: number; done: number; total: number; /** Set once when the pass stops, on every exit. The work card drops the row on it. */ finished?: true }) => void): () => void;
    /** Fires when an index pass PRODUCED something (new derivations or new
     *  categories) — the gallery refreshes so new images appear on their own. */
    onIndexed(cb: (p: { derived: number; spinesAssigned: number; at: string }) => void): () => void;
    /** « Tu es pressé ? » — a big pass just started on CPU with a CUDA GPU idle. */
    onGpuHint(cb: (p: { pendingCount: number; gpuName: string | null; wheelsPresent: boolean }) => void): () => void;
  };

  metrics: {
    get(): Promise<SystemMetricsView>;
  };

  agent: {
    startScout(query: string, source: string): Promise<{ success: boolean; error?: string }>;
    stopScout(): Promise<{ success: boolean; error?: string }>;
    onScoutLog(cb: (msg: string) => void): () => void;
  };

  model: {
    getConfig(): Promise<unknown>;
    reloadConfig(): Promise<void>;
    /**
     * The config is written either way; `success: false` means a cloud API key in
     * this save did NOT reach the encrypted store and works for this session only.
     * `error` names which of the three refusals, each with its own next step (B4).
     * `windowRefused`: the self-hosted context window typed was not a window in
     * tokens and was NOT saved (the previous one is kept); the rest was.
     */
    saveConfig(cfg: unknown): Promise<
      | { success: true; windowRefused?: true }
      | { success: false; error: 'KEYSTORE_UNAVAILABLE' | 'KEYSTORE_REFUSED' | 'DISK_WRITE_FAILED'; detail?: string; windowRefused?: true }
    >;
    /**
     * The model config changed OUTSIDE this window — the capture browser's Ask
     * panel switches the route from main, through the same door this
     * `saveConfig` goes through. A notification, not a request: already applied
     * and persisted on arrival, so a listener REFRESHES and never writes back.
     * ⚠ Mirrors `main/ipc/modelConfigHandlers.ts`; the two are hand-copied.
     */
    onConfigChanged(cb: (c: { llmModel?: string }) => void): () => void;
    /** `unreadable` is present ONLY when a keys.enc that exists refused to open —
     *  the one thing that tells an empty `providers` apart from a fresh install. */
    getCloudKeyStatus(): Promise<{ providers: string[]; serviceAccountJsonPath: string | null; secure: boolean; seal?: 'sealed' | 'plaintext' | 'unknown' | 'unavailable'; unreadable?: string }>;
    /**
     * Models the provider will actually serve for this key. `apiKey` lets the
     * Settings panel probe a key the user has typed but not yet saved.
     * `code` distinguishes "this provider has no list" from "your key was refused"
     * from "we never reached them" — the UI has to say which.
     */
    /**
     * `baseUrl` is read by the `selfhosted` provider only, and only so the Settings
     * card can check an address BEFORE it is saved — the same reason `apiKey` is
     * accepted here. Omitted, the main process falls back to the saved one.
     */
    listCloudModels(provider: string, apiKey?: string, baseUrl?: string): Promise<
      | { success: true; models: { id: string; label?: string; priceInPerM?: number; priceOutPerM?: number; contextTokens?: number; textOut?: boolean }[]; cached: boolean }
      | { success: false; error: string; code: 'UNSUPPORTED' | 'NO_KEY' | 'AUTH' | 'HTTP' | 'NETWORK' | 'NO_BASE_URL' }
    >;
    /**
     * What each model call spent. `costUsd` is null wherever it cannot honestly be
     * said — a sponsored call (the gate holds that figure), no rate entered, or a
     * provider that reported no tokens. Render the absence; `Number(null)` is 0 and
     * a zero here claims the call was free.
     */
    getCallLog(limit?: number): Promise<{
      success: boolean;
      error?: string;
      data?: {
        entries: Array<{
          ts: number; provider: string; model: string; route: 'byok' | 'sponsored' | 'local' | 'selfhosted';
          ms: number; tokensIn?: number; tokensOut?: number; ok: boolean; error?: string;
          /** [DOC-129] 'verify' = the verified-answer mode's second pass; absent = an ordinary call. */
          purpose?: 'verify';
          /** LOCAL estimate. Null on the sponsored route by design. */
          costUsd: number | null;
          /** What the gate actually debited, micro-USD. Sponsored route only,
           *  and absent when the call carried no debit — absent is UNKNOWN. */
          billedUsdMicro?: number;
        }>;
        summary: { calls: number; tokensIn: number; tokensOut: number; knownCostUsd: number; unpricedCalls: number };
        /**
         * Today's sponsored spend from real gate debits, over the whole journal.
         * `pricedCalls < sponsoredCalls` ⇒ the sum omits calls whose cost is
         * unknown, so it must be shown as a floor ("≥"), never as a total.
         */
        sponsoredToday: { spentUsdMicro: number; pricedCalls: number; sponsoredCalls: number };
        keyToday?: { spentUsdMicro: number; pricedCalls: number; calls: number };
        rates: Record<string, { inputPerMTokUsd: number; outputPerMTokUsd: number }>;
      };
    }>;
    clearCallLog(): Promise<{ success: boolean; error?: string; data?: number }>;
    setCallRates(rates: Record<string, { inputPerMTokUsd: number; outputPerMTokUsd: number }>): Promise<{
      success: boolean; error?: string;
      data?: Record<string, { inputPerMTokUsd: number; outputPerMTokUsd: number }>;
    }>;
    getStatus(): Promise<unknown>;
    getGpu(): Promise<unknown>;
    getRegistry(): Promise<unknown[]>;
    getInstalled(): Promise<unknown[]>;
    isReady(id: string): Promise<boolean>;
    /** Physical RAM in GB, read from os.totalmem — never a fabricated fallback. */
    getSystemRam(): Promise<{ totalGb: number; freeGb: number }>;
    warmLocal(id?: string): Promise<{ success: boolean; loaded?: boolean; modelId?: string; contextSize?: number; error?: string }>;
    /** Deletes a downloaded model's weights; `error` is an ERR_MODEL_* code. */
    delete(id: string): Promise<{ success: boolean; error?: string; data?: { freedBytes: number } }>;
    listCustom(): Promise<unknown[]>;
    addCustom(spec: { label?: string; source?: string; hfRepo?: string; hfFile?: string; filePath?: string }): Promise<{ success: boolean; model?: unknown; error?: string }>;
    /**
     * Unloads it if the chat has it loaded, deletes its downloaded file, then forgets it.
     * `error`: ERR_MODEL_IN_USE, ERR_MODEL_FILE_LOCKED, ERR_MODEL_DELETE_FAILED (the entry stays).
     */
    removeCustom(id: string): Promise<{ success: boolean; error?: string; data?: { unloaded: boolean; file: 'deleted' | 'kept' | 'none'; freedBytes: number } }>;
    /**
     * Fetch a model's weights.
     *
     * Declared `Promise<void>` until 2026-09-04, while `model:download` has
     * always answered `{ success, error? }`. No renderer caller COULD read the
     * verdict, so none did: `VoiceAssistantSection` marked the model present on
     * a refusal, and `ApiSettings` dropped the reason entirely. Progress still
     * arrives through `onDownloadProgress`; this is the outcome.
     */
    download(modelId: string): Promise<{ success: boolean; error?: string }>;
    cancelDownload(modelId: string): void;
    onDownloadProgress(cb: (progress: {
      modelId: string;
      status: string;
      bytesReceived: number;
      bytesTotal: number;
      speedBps: number;
      etaSeconds?: number;
      error?: string;
    }) => void): () => void;
    infer(req: unknown): Promise<unknown>;
    /**
     * [DOC-129 lot 3] Checks an answer against what it read. `token` is the
     * `verifyToken` that came back with a turn sent with `verify: true`.
     */
    verifyAnswer(token: string, answer: string): Promise<
      | { success: true; data: import('../../../shared/types/retrieval/answerVerifier').VerificationResult; sourceLabels: Record<string, string>; sourceKinds: Record<string, 'memory' | 'manual' | 'web'> }
      | { success: false; error: 'BAD_REQUEST' | 'VERIFY_TURN_UNKNOWN' | 'VERIFY_TIMEOUT' | 'VERIFY_FAILED'; detail?: string }
    >;
    abort(): Promise<void>;
    /** `cut`/`finishReason` ride the final chunk only, when the provider stopped the model early (G21). */
    onChunk(cb: (chunk: { text: string; done: boolean; cut?: 'length' | 'safety' | 'other'; finishReason?: string; readProtectedVaults?: string[]; manualPages?: string[] }) => void): () => void;
    /** `freed`: on a `model_load` step, the engines that left the card for the local model (doc 178 §10). */
    onStage(cb: (stage: { stage: string; detail?: string; freed?: Array<{ id: string; kind: string; detail: string | null }> }) => void): () => void;
    embed(texts: string[]): Promise<{ success: boolean; vectors?: number[][]; error?: string }>;
    /** Whether a vectorisation is in flight, whether new ones are held, and the pause the person set (models/embedPause, models/embedHold). */
    embedState(): Promise<{ success: true; data: { busy: boolean; paused: boolean; hold?: { kind: 'timed'; until: number } | { kind: 'restart' } | null; carried?: boolean; holders?: string[] } } | { success: false; error: string }>;
    /** Holds (renews) the arcade's vectorisation pause for 90 s, or lets it go. */
    setEmbedPause(on: boolean): Promise<{ success: true; data: { busy: boolean; paused: boolean; hold?: { kind: 'timed'; until: number } | { kind: 'restart' } | null; carried?: boolean; holders?: string[] } } | { success: false; error: string }>;
    /** The person's pause: for N minutes, until the next restart, or null to end it (the owed vectors are then caught up). */
    setEmbedHold(req: { minutes: number } | { untilRestart: true } | null): Promise<{ success: true; data: { busy: boolean; paused: boolean; hold?: { kind: 'timed'; until: number } | { kind: 'restart' } | null; carried?: boolean; holders?: string[] } } | { success: false; error: string }>;
    /** How many chronicles still have no vector; `owed: null` = no vault could be read. */
    embedDebt(): Promise<{ success: true; data: { owed: number | null } } | { success: false; error: string }>;
    onEmbedState(cb: (state: { busy: boolean; paused: boolean; hold?: { kind: 'timed'; until: number } | { kind: 'restart' } | null; carried?: boolean; holders?: string[] }) => void): () => void;
  };

  activity: {
    on(cb: (event: ActivityEvent) => void): () => void;
  };

  network: {
    onEvent(cb: (event: { type?: string; provider?: string; fallbackTo?: string; reason?: string }) => void): () => void;
  };

  vault: {
    hasWorkspace(): Promise<boolean>;
    getConfig(): Promise<{ rootPath?: string; [key: string]: unknown } | null>;
    selectRootFolder(opts?: { title?: string; startIn?: string }): Promise<string | null>;
    /** Workspace path proposed by onboarding before the human changes it. */
    suggestedWorkspace(): Promise<string>;
    /** Whether a folder already holds a workspace (its name and how many vaults). */
    probeWorkspace(rootPath: string): Promise<{ success: boolean; data?: { exists: boolean; name?: string; vaults?: number }; error?: string }>;
    initialize(opts: {
      rootPath: string;
      workspaceName: string;
      profiles: string[];
      locale?: string;
      docWatchFolders?: string[];
      gitRepos?: string[];
    }): Promise<{ success: boolean; error?: string; config?: unknown; vaults?: unknown[] }>;
    /** `withKnowledge` adds the Memory Packs (doc 135 §6.6). Only for screens that
     *  file them in their own family: other readers offer vaults as a place to write. */
    scanTree(opts?: { withKnowledge?: boolean }): Promise<{ success: boolean; nodes: unknown[]; error?: string }>;
    create(opts: {
      parentDir: string;
      displayName: string;
      type: string;
      color: string;
      icon: string;
      description?: string;
      parentId: string | null;
      /** [PROVISIONAL] Create it as an emptiable scratch vault, walled until promoted. */
      provisional?: boolean;
      /** [MOTORS] Motors instead of the type's defaults, new vault only (doc 204). */
      spineMotors?: string[];
      /** [LEXICAL-ONLY] Born words-only, new vault only (doc 204 §7). */
      lexicalOnly?: boolean;
    }): Promise<{
      success: boolean;
      /**
       * The created (or reused) vault. Typed because the caller needs its path
       * right away: the post-creation step attaches a watched folder to it.
       */
      manifest?: { id: string; displayName: string; absolutePath: string; type: string; createdAt?: string };
      error?: string;
    }>;
    getManifest(vaultDir: string): Promise<{ success: boolean; manifest?: unknown; error?: string }>;
    updateManifest(vaultDir: string, patch: {
      displayName?: string;
      color?: string;
      icon?: string;
      description?: string;
      permissions?: unknown;
      /** [LEXICAL-ONLY] Indexed by words alone, no vectors (doc 84 §17). */
      lexicalOnly?: boolean;
      /** [DREAM-OPT-OUT] Out of the dream layer (doc 193 §6). */
      dreamExcluded?: boolean;
    }): Promise<{ success: boolean; manifest?: unknown; error?: string }>;
    delete(opts: { path: string; deleteDocs: boolean }): Promise<{ success: boolean; removed?: number; error?: string }>;
    setDocWatch(vaultDir: string, target: {
      path: string;
      extensions: string[];
      ignore?: string[];
      depth: number;
      enabled: boolean;
      lastSyncAt: string | null;
      description?: string;
      customSpine?: string;
      /** [POLICY] Standing auto-approve rule (globs relative to `path`). */
      autoApprove?: { patterns: string[]; quarantineHours?: number };
      /** [GIT-ONLY] Feeds the git motor, no file watched (doc 204 §3.4). */
      gitOnly?: boolean;
    }): Promise<{ success: boolean; manifest?: unknown; error?: string; watched?: boolean; watchError?: string }>;
    /** [REPO-TRIAGE] What a git repo folder holds, read only (doc 204 §3.2). */
    analyzeRepoFolder(folderPath: string): Promise<{ success: boolean; error?: string; data?: RepoFolderAnalysis }>;
    /** [REPO-TRIAGE] The vaults that ingested a repo whole (doc 204 §11). Reads only. */
    mixedRepoVaults(): Promise<{
      success: boolean; error?: string; partial?: boolean;
      vaults?: Array<{
        vault: { id: string; displayName: string; absolutePath: string };
        targetPath: string; targetExtensions: string[]; analysis: RepoFolderAnalysis;
      }>;
    }>;
    /** [RECLASSIFY] Keep the docs, let the code and commits go (doc 204 §8). */
    reclassifyRepo(args: {
      vaultDir: string; targetPath: string; keepExtensions: string[]; forgetExtensions: string[];
      removeGit: boolean; dryRun?: boolean;
    }): Promise<{
      success: boolean; error?: string;
      data?: { codeSources?: number; deletedKept?: number; gitCommits?: number; background?: boolean; watched?: boolean; watchError?: string };
    }>;
    /** [RECLASSIFY] The background half of a sort (doc 204 §12). */
    reclassifyJob(args: { action: 'list' | 'pause' | 'resume'; vaultId?: string }): Promise<{
      success: boolean; error?: string; data?: ReclassifyJobStatus[];
    }>;
    /** [RECLASSIFY] Progress of a background sort, pushed by main. Returns the unsubscribe. */
    onReclassifyProgress(cb: (status: ReclassifyJobStatus) => void): () => void;
    previewDocWatch(vaultDir: string, target: {
      path: string;
      extensions: string[];
      depth: number;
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
    }>;
    removeDocWatch(vaultDir: string, watchPath: string): Promise<{ success: boolean; error?: string; watched?: boolean; watchError?: string }>;
    unlockSandbox(vaultDir: string): Promise<{ success: boolean; manifest?: unknown; error?: string }>;
    /** [PROVISIONAL] Human promotion of a scratch vault to permanent memory. */
    promoteProvisional(vaultDir: string): Promise<{ success: boolean; manifest?: unknown; error?: string }>;
    /** [PROVISIONAL] Empties a provisional vault (chronicles + source registry). */
    purgeMemory(vaultId: string): Promise<{
      /** `purgedSources` is null when no DocWatch engine was there to purge — nobody counted (D10). */
      success: boolean; purged?: number; purgedSources?: number | null; error?: string;
    }>;
    ensureAppSandbox(appId: string): Promise<{ success: boolean; vault?: string; created?: boolean; unlocked?: boolean; error?: string }>;
    /**
     * Save one picture into an app's OWN sandbox vault (doc 94). The caller
     * supplies a NAME, never a path: the destination is derived from appId, and
     * main sniffs the bytes against the extension before writing.
     * error: BAD_NAME · EXTENSION_NOT_ALLOWED · NOT_AN_IMAGE · EMPTY · TOO_LARGE · BAD_BASE64 · WRITE_FAILED
     */
    saveSandboxImage(req: { appId: string; name: string; base64: string }): Promise<{ success: boolean; data?: { path: string; absolutePath?: string; bytes: number; vault?: string }; error?: string }>;
    forgetAppSandbox(appId: string, ids: number[]): Promise<{ success: boolean; forgotten?: number; error?: string }>;
    describeSandboxTile(appId: string, tile: unknown): Promise<{ success: boolean; tile?: unknown; error?: string }>;
    /** What an app holds in memory — `chronicles: -1` means "unknown, not zero". */
    appSandboxInfo(appId: string): Promise<{
      success: boolean; exists?: boolean; vault?: string; chronicles?: number;
      /** Pictures in the app's images/ that a purge sends to the trash; -1 = unreadable. */
      images?: number; unlocked?: boolean; error?: string;
    }>;
    /** IRREVERSIBLE: destroys an app's own sandbox vault. Human-gated, renderer-only. */
    purgeAppSandbox(appId: string): Promise<{ success: boolean; removed?: number; trashedImages?: number; error?: string }>;
    /** Its own files only: `shared` says another watched folder nested with it kept part (doc 169 §11.7). */
    purgeFolderMemory(vaultId: string, folderPath: string, opts?: { dryRun?: boolean }): Promise<{
      success: boolean; error?: string; data?: { count?: number; purged?: number; shared?: boolean };
    }>;
    setWeights(weights: Record<string, number>): Promise<{ success: boolean; error?: string }>;
    /**
     * An attention set OUTSIDE this window (the capture browser's Ask panel
     * runs from main). Already applied and persisted on arrival: a listener
     * REPORTS it, never writes it back. Read only through
     * `lib/vaultAttention.startAttentionBridge` — the one module allowed to
     * dispatch the attention (vaultAttentionDrift.test.ts).
     */
    onWeightsChanged(cb: (a: { byId: Record<string, number>; byName: Record<string, number> }) => void): () => void;
    memoryStats(): Promise<{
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
    }>;
    getScannedPapers(): Promise<{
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
    }>;
    sourceStats(vaultId: string): Promise<{
      success: boolean;
      stats?: { total: number; active: number; deleted: number; totalBytes: number };
      error?: string;
    }>;
    orphanedSources(vaultId: string): Promise<{ success: boolean; sources?: unknown[]; error?: string }>;
    /** The files a vault took in. `total` is the size of the match BEFORE the
     *  page was cut, so a list of 80 can say how many it stands for. */
    listSources(vaultId: string, query?: IngestedSourceQuery): Promise<{
      success: boolean;
      sources?: IngestedSource[];
      total?: number;
      error?: string;
    }>;
    rescan(workspaceId: string): Promise<{
      success: boolean;
      purgedSources?: number;
      purgedChronicles?: number;
      /** Memories with no source file queued for an in-place re-embed; null = could not be asked (doc 84 §22). */
      reembedQueued?: number | null;
      error?: string;
    }>;
    spineStats(workspaceId: string): Promise<{
      success: boolean;
      stats?: Array<{ spine_type: string; total: number; vectorized: number }>;
      error?: string;
    }>;
    /** [ATTENTION] The remembered per-vault RAG attention (vaultId → 0-100). */
    getWeights(): Promise<{ success: boolean; weights?: Record<string, number>; error?: string }>;

    // ── [SPINE-ASSIGN] Vector-native spine assignment (no re-ingestion) ──────
    /** Spines this vault can assign into, with their descriptions and counts. */
    spineCatalog(vaultId: string): Promise<{
      success: boolean;
      spines?: Array<{ id: string; label: string; description: string | null; count: number }>;
      error?: string;
    }>;
    /** Writes what a spine is FOR — the text becomes its prototype vector. */
    spineDescribe(vaultId: string, spineId: string, description: string): Promise<{ success: boolean; error?: string }>;
    /** Pins (or unpins) a chronicle as an example of a spine. */
    spineExample(vaultId: string, spineId: string, chronicleId: number, pin: boolean): Promise<{ success: boolean; error?: string }>;
    /** Runs the assignment pass; `dryRun` previews without writing. */
    spineAssign(vaultId: string, opts?: {
      candidates?: string[]; scope?: string[]; dryRun?: boolean; floor?: number;
    }): Promise<{
      success: boolean;
      runId?: string; dim?: number; prototypeCount?: number; descriptionsSkipped?: number;
      moved?: number; uncertain?: number; alreadyBest?: number; otherSpace?: number; declared?: number; examined?: number;
      byTarget?: Record<string, number>;
      sample?: Array<{ chronicleId: number; from: string; to: string; score: number; margin: number }>;
      error?: string;
    }>;
    /** Undoes a whole pass by its run id. */
    spineAssignUndo(vaultId: string, runId: string): Promise<{ success: boolean; restored?: number; error?: string }>;
    /** Passes that can still be undone, newest first. */
    spineAssignRuns(vaultId: string): Promise<{
      success: boolean; runs?: Array<{ runId: string; moves: number; at: string }>; error?: string;
    }>;

    reclassify(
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
    }>;
    /** Mirrors one vault's typed folder rules for the DocWatch ingest doors (doc 57 §11.3). */
    setDirRules(
      vaultId: string,
      rules: Record<string, string>,
    ): Promise<{ success: boolean; error?: string; data?: Record<string, string> }>;
    rescanGit(vaultId?: string): Promise<{ success: boolean; error?: string }>;
    /** Fires when the boot mount stream settles (and again when the lazy app
     *  sandboxes warm) — surfaces that read the vault SET at mount re-read. */
    onAllMounted(cb: (p: { at: string }) => void): () => void;
  };

  docwatch: {
    onEvent(callback: (event: DocWatchEvent) => void): () => void;
    getStats(vaultId?: string): Promise<{
      success: boolean;
      stats: Record<string, {
        ingested: number;
        errors: number;
        skipped: number;
        lastFile: string;
      }> | null;
    }>;
    isActive(): Promise<{ active: boolean }>;
    getRecentEvents(limit?: number): Promise<{ events: Array<{ type: string; message: string; timestamp?: string; vaultId?: string; vaultName?: string; fileName?: string; filePath?: string }> }>;
    /** [F11] Watched-folders observability: live per-target watch state */
    getWatchState(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        engineLive: boolean;
        engineError: string | null;
        vaults: Array<{
          vaultId: string;
          vaultName: string;
          watcherLive: boolean;
          wave: IngestWaveState | null;
          targets: Array<{
            path: string;
            enabled: boolean;
            exists: boolean;
            watchedNow: boolean;
            depth: number;
            extensions: string[];
            lastEvent: { type: string; fileName: string; at: string } | null;
            deferred: { fileCount: number; totalBytes: number; deferredAt: string } | null;
            /** [POLICY] Standing auto-approve rule of this target, if any. */
            autoApprove: { patterns: string[]; quarantineHours?: number } | null;
          }>;
        }>;
      };
    }>;
    /** [WAVE] Rescan-wave lifecycle events (governance prompt + pass-2 progress) */
    onWave(callback: (event: IngestWaveEvent) => void): () => void;
    /** [WAVE] Live rescan-wave snapshots — rebuilds prompt/panel state on mount */
    getWaves(): Promise<{
      success: boolean;
      error?: string;
      data?: { waves: IngestWaveState[] };
    }>;
    /** [QUEUE] Sequential per-folder ingest line — every event is a full snapshot */
    onQueue(callback: (event: IngestQueueEvent) => void): () => void;
    /** [QUEUE] Snapshot of the ingest line — rebuilds panel/title-bar state on mount */
    getQueue(): Promise<{
      success: boolean;
      error?: string;
      data?: { entries: IngestQueueEntry[] };
    }>;
    /** [WAVE] The human's governance decision on a pending wave */
    resolveWave(vaultId: string, decision: 'start' | 'throttled' | 'defer'): Promise<{
      success: boolean;
      error?: string;
      resolved?: boolean;
    }>;
    /** [WAVE] Switches a slowed-down wave to full speed while it runs */
    accelerateWave(vaultId: string): Promise<{
      success: boolean;
      error?: string;
      accelerated?: boolean;
    }>;
    /** [POLICY] Revokes a target's standing auto-approve rule (manifest + hot-wire) */
    revokeAutoApprove(vaultId: string, targetPath: string): Promise<{
      success: boolean;
      error?: string;
      watched?: boolean;
      watchError?: string;
    }>;
    /** [GAPS] What did NOT enter memory — omit vaultId to fold every vault. */
    getIngestGaps(vaultId?: string): Promise<{
      success: boolean;
      error?: string;
      data?: IngestGapReport;
    }>;
    /** [GAPS] Re-queue everything parked waiting for an embedder or an OCR engine. */
    retryPending(vaultId?: string): Promise<{
      success: boolean;
      error?: string;
      data?: { queued: number; vanished: number; embeds: number; ocr: number };
    }>;
  };

  // ── Notes — spine manager actions (human-triggered) ────────────────────────
  notesSpines: {
    reclassify(folderPath: string): Promise<{
      success: boolean;
      error?: string;
      data?: { scanned: number; changed: number };
    }>;
    stripDefaults(folderPath: string): Promise<{
      success: boolean;
      error?: string;
      data?: { scanned: number; stripped: number };
    }>;
    findConnections(filePath: string): Promise<{
      success: boolean;
      error?: string;
      data?: { indexed: boolean; neighbors: Array<{ path: string; score: number }> };
    }>;
  };

  // ── Governance Layer — duplicate detection + arbitration ───────────────────
  sdkApps: {
    list(): Promise<{
      success: boolean;
      error?: string;
      data?: Array<{
        id: string;
        name: string;
        version: string;
        scopes: string[];
        /** Live connections right now. Zero is a real state. */
        connections: number;
        /** Pre-approved at registration — why revoking must reach consent too. */
        firstParty: boolean;
      }>;
    }>;
    revoke(appId: string): Promise<{
      success: boolean;
      error?: string;
      data?: {
        revoked: boolean;
        connections: number;
        closed: number;
        /** False = the connections are closed and the app will register again. */
        consentWithdrawn: boolean;
      };
    }>;
    /**
     * One SDK memory method run for a cartridge, from the bridge (doc 288 §10).
     * `data` is what the method answers on :7799.
     */
    cartridgeCall(req: { cartridgeId: string; method: string; params?: Record<string, unknown> }): Promise<{
      success: boolean;
      error?: string;
      data?: unknown;
    }>;
  };

  governance: {
    getDuplicateClusters(opts?: { force?: boolean; cachedOnly?: boolean }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        clusters: Array<{
          key: string;
          signal: 'structural' | 'semantic' | 'mixed';
          members: Array<{
            id: number;
            filePath?: string;
            fingerprint?: string | null;
            vault?: string;
            vaultId?: string;
            displayName?: string;
            spineType?: string;
            bornAt?: string;
            updatedAt?: string;
            simInCluster: number;
          }>;
        }>;
      };
    }>;
    onEvent(callback: (event: { type: string; clusterCount: number; ts: string }) => void): () => void;
    setRelation(vaultId: string, input: {
      filePath: string;
      clusterKey: string;
      relationType: 'canonical' | 'translation' | 'variant' | 'stale' | 'backup';
      canonicalPath?: string | null;
      lang?: string | null;
      decidedBy?: 'human' | 'auto';
      reason?: string | null;
    }): Promise<{ success: boolean; error?: string }>;
    getRelations(vaultId: string, clusterKey?: string): Promise<{
      success: boolean;
      error?: string;
      data?: Array<{
        file_path: string;
        cluster_key: string;
        relation_type: string;
        canonical_path: string | null;
        lang: string | null;
        decided_by: string;
        decided_at: string;
        reason: string | null;
      }>;
    }>;
    clearRelation(vaultId: string, filePath: string): Promise<{ success: boolean; error?: string }>;
    /** [VERSION-FAMILY] doc 261 lot 2: version families of every active vault. */
    getVersionFamilies(): Promise<{ success: boolean; error?: string; data?: { families: Array<{ vaultId: string; vaultName: string; newest: string; older: string[]; broken: string[] }> } }>;
    /** [VERSION-FAMILY] Break (`linked: false`) or restore (`linked: true`) one older file's version link. */
    setVersionLink(vaultId: string, filePath: string, linked: boolean): Promise<{ success: boolean; error?: string; data?: { changed: boolean } }>;
    analyzeCluster(clusterKey: string, members: Array<{ filePath: string; id: number }>): Promise<{
      success: boolean;
      error?: string;
      data?: {
        notDuplicate: boolean;
        canonicalPath: string | null;
        summary: string;
        members: Array<{ filePath: string; relation: string; confidence: number; reason: string }>;
      };
    }>;
    getConfig(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        config: { ignoredBasenames: string[]; structuralExtensions: string[] };
        defaults: { ignoredBasenames: string[]; structuralExtensions: string[] };
      };
    }>;
    setConfig(config: { ignoredBasenames: string[]; structuralExtensions: string[] }): Promise<{
      success: boolean;
      error?: string;
      data?: { config: { ignoredBasenames: string[]; structuralExtensions: string[] } };
    }>;
  };

  vaultEncryption: {
    status(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        armed: boolean;
        envelope: 'os-keystore' | null;
        createdAt: string | null;
        osKeystoreAvailable: boolean;
        /**
         * What the seal is actually worth. `plaintext` = Linux with no keyring:
         * safeStorage will seal, with a key that is public. `unknown` = Linux
         * and the backend could not be read at all, which is neither a promise
         * nor an accusation and must be worded as neither. Never merge any of
         * these into `osKeystoreAvailable` — see main/security/keystoreBackend.
         */
        osKeystoreSeal?: 'sealed' | 'plaintext' | 'unknown' | 'unavailable';
        /** Chromium's Linux backend name, when there is one to read. */
        osKeystoreBackend?: string | null;
        activationPending: boolean;
        portableEnvelopeAvailable?: boolean;
        portableArmingPossible?: boolean;
        /**
         * Stores still in cleartext while the key is armed. The boot sweep
         * migrates them at the next start (the button only arms): until then
         * the panel must not say the vaults are encrypted.
         */
        cleartextStores?: number;
      };
    }>;
    begin(): Promise<{
      success: boolean;
      error?: string;
      data?: { phrase: string; words: string[]; confirmPositions: number[] };
    }>;
    confirm(answers: Record<number, string>): Promise<{
      success: boolean;
      error?: string;
      data?: { armed: boolean; migrated: number; failures: Array<{ path: string; error?: string }>; restartRecommended: boolean };
    }>;
    verifyPhrase(phrase: string): Promise<{
      success: boolean;
      error?: string;
      data?: { matches: boolean };
    }>;
    restore(phrase: string): Promise<{
      success: boolean;
      error?: string;
      data?: { restored: boolean; migrated: number };
    }>;
    cancel(): Promise<{ success: boolean; error?: string }>;
  };

  /**
   * The portable cartridge (doc 66): a memory written to a drive, and read back.
   *
   * `plan` and `inspect` only look; `export` and `import` move bytes and both
   * take the slugs the human chose — an empty selection is refused by name
   * (NOTHING_SELECTED) rather than helpfully carrying everything.
   *
   * ⚠️ `signature` is what the manifest CLAIMS and `signatureChecked` says
   * whether anything verified it. This build writes signatures and cannot
   * recover one, so a caller that reads only the first field would show an
   * assurance nobody earned.
   */
  cartridge: {
    plan(): Promise<{
      success: boolean;
      error?: string;
      data?: CartridgePlanDTO;
    }>;
    export(destPath: string, slugs: string[]): Promise<{
      success: boolean;
      error?: string;
      data?: { manifestPath?: string; vaults: number };
    }>;
    inspect(path: string): Promise<{
      success: boolean;
      error?: string;
      data?: CartridgeInspectionDTO;
    }>;
    import(path: string, slugs: string[]): Promise<{
      success: boolean;
      error?: string;
      data?: {
        stagedVaults?: number; configFiles?: number; verdict?: CartridgeVerdictDTO;
        /**
         * Config entries the import declined, each with its reason.
         *
         * 🚨 On a drive that carried a sealed envelope this is the only sign
         * anything unusual arrived: the guard refuses it silently otherwise,
         * and a hostile stick produces the same screen as an ordinary one.
         */
        refusedConfig?: CartridgeConfigRefusal[];
      };
    }>;
  };

  /**
   * Carrier passphrase envelope (doc 65 §5.3). The carrier key never crosses the
   * bridge — a passphrase goes in, a verdict comes back. `error` is a stable
   * code (WRONG_PASSPHRASE, ALREADY_SET, PASSPHRASE_TOO_SHORT, NOT_SET,
   * CORRUPT, OS_KEYSTORE_UNAVAILABLE, OS_KEYSTORE_PLAINTEXT when the OS keyring stores
   * in clear, doc 255 §5.3), translated through t() by the caller.
   */
  carrier: {
    status(): Promise<{
      success: boolean;
      error?: string;
      data?: CarrierStatus;
    }>;
    setPassphrase(passphrase: string): Promise<{
      success: boolean;
      error?: string;
      data?: CarrierStatus;
    }>;
    unlock(passphrase: string, trustMachine?: boolean): Promise<{
      success: boolean;
      error?: string;
      data?: CarrierStatus;
    }>;
    changePassphrase(oldPassphrase: string, newPassphrase: string): Promise<{
      success: boolean;
      error?: string;
      data?: CarrierStatus & { resealed: string[]; machineRetrusted: boolean };
    }>;
    lock(): Promise<{ success: boolean; error?: string; data?: CarrierStatus }>;
    forgetThisMachine(): Promise<{
      success: boolean;
      error?: string;
      data?: CarrierStatus & { removed: boolean };
    }>;
  };

  /**
   * [DOC-65-F1] Vault database slugs — DRY RUN ONLY. There is no executor:
   * lot 4 touches irreplaceable data, so the plan ships first and the human
   * reads it before anything moves.
   */
  vaultSlug: {
    plan(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        plan: VaultSlugPlan; report: string; staged: boolean; labels?: Record<string, string>;
        census?: Record<string, VaultSlugCollisionCensus>;
      };
    }>;
    stage(): Promise<{
      success: boolean;
      error?: string;
      data?: { staged: number; restartRequired: boolean; blockers?: string[] };
    }>;
  };

  overlap: {
    scan(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        plan: {
          actions: Array<{
            winnerVaultId: string;
            winnerDisplayName: string;
            loserVaultId: string;
            loserDisplayName: string;
            ancestorPath: string;
            excludedPath: string;
            ignoreGlobs: string[];
            /** null: the count could not be measured (never 0 for unknown). */
            duplicateCount: number | null;
          }>;
          totalDuplicates: number | null;
        };
      };
    }>;
    /**
     * Runs only the pairs confirmed ({ vault: loser vault id, folder: excluded
     * path, expected: the count shown }), or every action with `all: true`.
     * Errors: NOTHING_CHOSEN, PLAN_CHANGED, COUNT_UNKNOWN, BAD_REQUEST.
     */
    resolve(args: {
      mode?: 'auto' | 'manual';
      pairs?: Array<{ vault: string; folder: string; expected: number }>;
      all?: true;
    }): Promise<{
      success: boolean;
      error?: string;
      detail?: string;
      data?: {
        report: {
          actions: Array<{
            loserVaultId: string;
            winnerVaultId: string;
            excludedPath: string;
            targetFound: boolean;
            globsAdded: string[];
            ruledFiles: number;
            purged: number;
          }>;
          totalPurged: number;
          totalRuled: number;
        };
      };
    }>;
  };

  /**
   * Memory health scan (`health:scan`, read-only — it repairs nothing).
   *
   * ⚠️ `data` is deliberately `unknown` rather than a hand-copied mirror of the
   * report: `shared/health/healthModel.ts` has NO imports precisely so the renderer
   * can import `HealthReport` from it directly, which HealthSection.tsx does. One
   * home for the shape, so there is no second copy to drift — the defect this very
   * feature already paid for once, with its `foreignCode` sentence written twice.
   */
  health: {
    scan(args?: { deep?: boolean }): Promise<{
      success: boolean;
      error?: string;
      data?: unknown;
    }>;
  };

  dream: {
    getConfig(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        config: {
          enabled: boolean;
          dreamLayer: number;
          autoSeal: boolean;
          maxTopicsPerRun: number;
          autoDream: { enabled: boolean; everyHours: number; idleMinutes: number };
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
        /** Whether the engine runs now (null: the boot still mounting); `config.enabled` is what the next start does (doc 169 §11.7). */
        engineRunning?: boolean | null;
      };
    }>;
    /** Errors: CONFIG_WRITE_FAILED (nothing applied). `requiresRestart`: what runs differs from what the next start does. */
    setConfig(config: {
      enabled?: boolean;
      dreamLayer?: number;
      autoSeal?: boolean;
      maxTopicsPerRun?: number;
      autoDream?: { enabled?: boolean; everyHours?: number; idleMinutes?: number };
      categories: Record<string, boolean>;
      interpret?: {
        enabled?: boolean;
        model?: 'local' | 'cloud';
        kinds?: Record<string, boolean>;
        offer?: 'surprising' | 'balanced' | 'all';
        dailyCap?: number;
      };
    }): Promise<{ success: boolean; error?: string; data?: { config: unknown; requiresRestart?: boolean; engineRunning?: boolean | null } }>;
    forceScan(): Promise<{ success: boolean; error?: string; data?: { ran: boolean; newBridges: number } }>;
    interpretLead(pair: { aVault: string; aId: number; bVault: string; bId: number }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        verdict?: { actionable: boolean; kind: string; summary: string; confidence: number; model: string; at: string };
        cached?: boolean;
        skipped?: string;
        cap?: number;
        used?: number;
      };
    }>;
    getDashboard(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        enabled: boolean;
        /** True while the engine is still mounting at boot (config ON, vaults not ready) */
        initializing?: boolean;
        /**
         * Why the engine has no handles — only meaningful when `enabled` is false.
         * 'mounting' is the only one worth waiting on; see main/dream/dreamIdleReason.
         */
        idle?: 'disabled' | 'no-memory' | 'mounting' | 'unavailable';
        deepDream: {
          running: boolean; phase: string; startedAt: string | null; finishedAt: string | null;
          error: string | null;
          spineSort: { scanned: number; total: number; updated: number; createdSubspines: string[]; failedBatches: number; declared?: number } | null;
          consolidation: {
            topicsEligible: number; consolidated: number; sealed: number; drafts: number;
            skippedFresh: number; skippedRevoked: number; failed: number; durationMs: number; currentTopic?: string;
          } | null;
          bridges: { newBridges: number; primeIndex: number } | null;
          routes: { spineSort: string; consolidate: string } | null;
          /** Phases this pass skipped, as codes (see DeepDreamSkip in main). */
          skips?: string[];
        } | null;
        /** A run a previous process died under; pauses the automatic dream while present. */
        interruptedRun?: { startedAt: string; phase: string; lastStep: string } | null;
        lastRun: {
          running: boolean; phase: string; startedAt: string | null; finishedAt: string | null;
          error: string | null;
          spineSort: { scanned: number; total: number; updated: number; createdSubspines: string[]; failedBatches: number; declared?: number } | null;
          consolidation: {
            topicsEligible: number; consolidated: number; sealed: number; drafts: number;
            skippedFresh: number; skippedRevoked: number; failed: number; durationMs: number; currentTopic?: string;
          } | null;
          bridges: { newBridges: number; primeIndex: number } | null;
          routes: { spineSort: string; consolidate: string } | null;
          /** Phases this pass skipped, as codes (see DeepDreamSkip in main). */
          skips?: string[];
        } | null;
        consolidations: Array<{
          id: number; spine: string; status: 'draft' | 'sealed' | 'revoked';
          ledgerChars: number; sourceCount: number; sourceVaults: string[];
          model: string; route: string; gate: string; durationMs: number; updatedAt: string;
        }>;
        counts: { draft: number; sealed: number; revoked: number };
        scanner: {
          cycle: unknown;
          latestPrimeIndex: { primeIndex: number; scannedAt: string } | null;
          sessions: unknown[];
          totalBridges: number;
        } | null;
        dreamChronicles: { consolidations: number; drafts: number; leads: number };
        routing: Array<{ id: string; pref: 'auto' | 'local' | 'cloud'; localModelId: string; cloudModelId: string; resolved: string; mode: 'local' | 'cloud' }>;
        localModels: Array<{ id: string; label: string; ready: boolean }>;
        dreamLayer: number;
      };
    }>;
    runDeepDream(): Promise<{ success: boolean; error?: string; data?: { started: boolean } }>;
    stopDeepDream(): Promise<{ success: boolean; error?: string; data?: { stopped: boolean } }>;
    reviewConsolidation(args: { id: number; action: 'approve' | 'revoke' | 'reset' }): Promise<{
      success: boolean; error?: string; data?: { done: boolean };
    }>;
    getConsolidation(id: number): Promise<{
      success: boolean; error?: string;
      data?: {
        id: number; spine: string; status: string; gate: string | null;
        model: string | null; route: string | null; durationMs: number | null;
        updatedAt: string; ledger: string;
        sources: Array<{ vault: string; count: number }>;
      };
    }>;
    /** Dream bridge explorer (doc 193): every pair, resolved, counted. */
    listBridges(): Promise<{
      success: boolean; error?: string;
      data?: {
        bridges: DreamBridgeEntryView[]; counts: DreamBridgeCountsView;
        ledgers: Array<{ name: string; rows: number; truncated: boolean }>; unreadable: string[]; explain: DreamBridgeExplainRouteView;
      };
    }>;
    getBridge(args: { key: string }): Promise<{
      success: boolean; error?: string;
      data?: {
        bridge: DreamBridgeEntryView; a: { text: string | null }; b: { text: string | null };
        explanation: DreamBridgeExplanationView | null; explain: DreamBridgeExplainRouteView;
      };
    }>;
    setBridgeStatus(args: { keys: string[]; status: DreamBridgeStatus }): Promise<{
      success: boolean; error?: string; data?: { changed: number; counts: DreamBridgeCountsView };
    }>;
    explainBridge(args: { key: string; regenerate?: boolean; lang?: string }): Promise<{
      success: boolean; error?: string;
      data?: { explanation?: DreamBridgeExplanationView; cached?: boolean; used?: number; cap?: number; skipped?: 'disabled' | 'cap' };
    }>;
  };

  tasks: {
    getRouting(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        tasks: Record<string, { route: 'auto' | 'local' | 'cloud'; localModelId?: string; cloudModelId?: string }>;
        resolved: Array<{ id: string; pref: 'auto' | 'local' | 'cloud'; localModelId: string; cloudModelId: string; resolved: string; mode: 'local' | 'cloud' }>;
        localModels: Array<{ id: string; label: string; ready: boolean }>;
      };
    }>;
    setRouting(args: {
      tasks: Record<string, { route: 'auto' | 'local' | 'cloud'; localModelId?: string; cloudModelId?: string } | 'auto' | 'local' | 'cloud'>;
    }): Promise<{
      success: boolean;
      error?: string;
      data?: {
        tasks: Record<string, { route: 'auto' | 'local' | 'cloud'; localModelId?: string; cloudModelId?: string }>;
        resolved: Array<{ id: string; pref: 'auto' | 'local' | 'cloud'; localModelId: string; cloudModelId: string; resolved: string; mode: 'local' | 'cloud' }>;
        localModels: Array<{ id: string; label: string; ready: boolean }>;
      };
    }>;
  };

  web: {
    search(query: string, preparedQuery?: string): Promise<{
      success: boolean;
      error?: string;
      data?: {
        query: string;
        originalQuery: string;
        provider: 'jina' | 'searxng' | 'hermes';
        results: Array<{ title: string; url: string; snippet: string; content?: string; engine?: string }>;
        dropped: number;
      };
    }>;
    triage(question: string): Promise<{
      success: boolean;
      error?: string;
      data?: { needsWeb: boolean; query: string } | null;
    }>;
    /** [DOC-214 §7] One whole https page read on this machine. `error` is a code: HTTPS_ONLY, FETCH_TIMEOUT, HTTP <n>, NOT_TEXT, EMPTY.
     *  `appId`: the cartridge that asked, from the bridge. Strict mode on, the page must be a host its manifest lists (doc 284 §12.6). */
    readPage(url: string, appId?: string): Promise<{
      success: boolean;
      error?: string;
      data?: { url: string; title: string | null; published: string | null; text: string; truncated: boolean };
    }>;
    test(): Promise<{
      success: boolean;
      error?: string;
      data?: { ok: boolean; ms: number; count: number; relevant: boolean; sample?: string; error?: string };
    }>;
    searxngStatus(): Promise<{
      success: boolean;
      error?: string;
      data?: { docker: 'no-cli' | 'no-daemon' | 'ready'; container: 'absent' | 'stopped' | 'running'; url: string };
    }>;
    searxngStart(): Promise<{
      success: boolean;
      error?: string;
      data?: { ok: boolean; url: string; error?: string; docker: 'no-cli' | 'no-daemon' | 'ready' };
    }>;
    searxngStop(): Promise<{ success: boolean; error?: string; data?: { ok: boolean; error?: string } }>;
    onSearxngProgress(cb: (p: { phase: string }) => void): () => void;
    onProgress(cb: (p: { stage: string }) => void): () => void;
    onConfigChanged(cb: (cfg: { enabled: boolean; provider: 'jina' | 'searxng' | 'hermes'; searxngUrl: string; triggerWords: string[]; jinaApiKey?: string; hermesConsentAt?: string | null; pageReader?: 'jina' | 'local' }) => void): () => void;
    getConfig(): Promise<{
      success: boolean;
      error?: string;
      data?: { enabled: boolean; provider: 'jina' | 'searxng' | 'hermes'; searxngUrl: string; maxResults: number; reformulate: boolean; depth: 'fast' | 'deep'; strictRelevance: boolean; triggerWords: string[]; jinaApiKey?: string; hermesConsentAt?: string | null; pageReader?: 'jina' | 'local' };
    }>;
    setConfig(patch: {
      enabled?: boolean;
      provider?: 'jina' | 'searxng' | 'hermes';
      searxngUrl?: string;
      maxResults?: number;
      reformulate?: boolean;
      depth?: 'fast' | 'deep';
      strictRelevance?: boolean;
      triggerWords?: string[];
      jinaApiKey?: string;
      /** Hermes provider consent: true stamps it in main, false withdraws it. */
      hermesConsent?: boolean;
      /** Who reads full pages: Jina Reader, or this machine. */
      pageReader?: 'jina' | 'local';
    }): Promise<{ success: boolean; error?: string; data?: unknown }>;
  };

  soul: {
    get(): Promise<{ success: boolean; error?: string; data?: SoulConfig }>;
    import(rawJson: string): Promise<{ success: boolean; error?: string; data?: SoulConfig }>;
    setEnabled(enabled: boolean): Promise<{ success: boolean; error?: string; data?: SoulConfig }>;
    clear(): Promise<{ success: boolean; error?: string; data?: SoulConfig }>;
    onChanged(cb: (cfg: SoulConfig) => void): () => void;
  };

  capability: {
    list(): Promise<{
      success: boolean;
      error?: string;
      data?: Array<{
        id: string;
        title: string;
        description: string;
        args: Record<string, { type: 'string' | 'number' | 'boolean'; required?: boolean; description: string }>;
      }>;
    }>;
    run(id: string, args: Record<string, unknown>): Promise<{ success: boolean; error?: string; data?: unknown }>;
    listDeclarative(): Promise<{ success: boolean; error?: string; data?: DeclarativeSkill[] }>;
    saveDeclarative(skill: DeclarativeSkill): Promise<{ success: boolean; error?: string; data?: DeclarativeSkill[] }>;
    deleteDeclarative(id: string): Promise<{ success: boolean; error?: string; data?: DeclarativeSkill[] }>;
    runDeclarative(id: string, inputs: Record<string, string>): Promise<{
      success: boolean; error?: string;
      data?: {
        ok: boolean;
        steps: Array<{ type: string; ok: boolean; summary: string; error?: string }>;
        outputs: Record<string, unknown>;
        notePath?: string;
        finalText?: string;
        error?: string;
      };
    }>;
  };

  memory: {
    probe(req: { query: string; vaultId?: string; queryMode?: 'HYBRID' | 'UNIFIED' }): Promise<{
      success: boolean; error?: string; data?: { topScore: number; count: number; weakBelow: number };
    }>;
    /** What the memory holds about a person or a subject (doc 154 lot 1): local retrieval, sourced lines, never MAXIMUM. */
    recallLocal(req: LocalRecallRequestDTO): Promise<{
      success: boolean; error?: string; data?: { lines: RecallLineDTO[]; withheld: number };
    }>;
    /** The keys of the `candidates` the question names (the chat's AUTO router); main holds the rule. */
    vaultsNamedIn(req: { question: string; candidates: Array<{ key: string; name: string }> }): Promise<{
      success: boolean; error?: string; data?: string[];
    }>;
  };

  /** The assistant's day (doc 154 lots 3-4). */
  daily: {
    /** The morning briefing's text to Hermes' Telegram home channel; refused unless the gateway already runs. */
    briefingTelegram(req: { text: string }): Promise<{ success: boolean; error?: string }>;
    /** Until when main keeps its own sound quiet (doc 154 lot 4); null lifts it. */
    setQuiet(req: { until: number | null }): Promise<{ success: boolean; error?: string }>;
    /** The quiet window in force (a window opened mid-meeting missed the push). */
    getQuiet(): Promise<{ success: boolean; error?: string; data?: { until: number | null } }>;
    /** Every change of the quiet window, pushed by main to every window. */
    onQuietChanged(cb: (state: { until: number | null }) => void): () => void;
    /** A routine's playlist step (doc 154 lot 5): MnemoPlayer's declared `playPlaylist`, the person's own (never metered). */
    playPlaylist(req: { name: string }): Promise<{ success: boolean; error?: string; detail?: string }>;
    /** An app action step of an adopted routine file (doc 154 §5.2): any declared action, never a spend. */
    runAction(req: { cartridgeId: string; action: string; args?: Record<string, unknown> }): Promise<{ success: boolean; error?: string; detail?: string }>;
    /** The routine files of `~/.mnemosyne/routines` (doc 154 §5.2), each read as a routine or with its error. */
    routineFiles(): Promise<{ success: boolean; error?: string; data?: { files: RoutineFileEntry[]; skipped: number; dir: string; max: number } }>;
  };

  /** The My Day screen (doc 282): modules, frozen days, likes and favourites, the person's feeds. */
  myDay: {
    get(): Promise<{ success: boolean; error?: string; data?: MyDayStateT }>;
    setModules(modules: MyDayModuleT[]): Promise<{ success: boolean; error?: string; data?: MyDayModuleT[] }>;
    setSettings(patch: Partial<MyDaySettingsT>): Promise<{ success: boolean; error?: string; data?: MyDaySettingsT }>;
    like(req: { item: unknown; on: boolean }): Promise<{ success: boolean; error?: string; data?: number }>;
    favorite(req: { on: true; item: unknown; vaultId: string; fileName: string } | { on: false; key: string }): Promise<{ success: boolean; error?: string; data?: number }>;
    writeDay(req: { day: string; snapshot: unknown }): Promise<{ success: boolean; error?: string; data?: { cut: string[] } }>;
    readDay(day: string): Promise<{ success: boolean; error?: string; data?: FrozenDayT | null }>;
    listDays(): Promise<{ success: boolean; error?: string; data?: string[] }>;
    feeds(): Promise<{ success: boolean; error?: string; data?: FeedsViewT }>;
    feedAdd(req: { url?: string; format?: FeedFormatT; label?: string; hfAuthor?: string }): Promise<{ success: boolean; error?: string; data?: FeedSourceT }>;
    feedRemove(id: string): Promise<{ success: boolean; error?: string }>;
    feedImportOpml(text: string): Promise<{ success: boolean; error?: string; data?: { added: number; refused: Array<{ url: string; error: string }> } }>;
    feedRefresh(ids?: string[]): Promise<{ success: boolean; error?: string; data?: FeedsViewT }>;
    feedInterval(min: number): Promise<{ success: boolean; error?: string; data?: number }>;
    /** The first articles of a feed, read once and kept nowhere (doc 282 §19). */
    feedPreview(url: string): Promise<{ success: boolean; error?: string; data?: { items: import('../../../shared/types/feeds/feedTypes').FeedPreviewItem[]; stored: boolean } }>;
    /** Article pictures as data URLs; only addresses main parsed itself are fetched. */
    feedImages(urls: string[]): Promise<{ success: boolean; error?: string; data?: { images: Record<string, string>; failed: number } }>;
    onFeedsChanged(cb: () => void): () => void;
  };

  /** The Films window (doc 200): every registered film folder, and where each piece stands. */
  filmProject: {
    list(): Promise<{ success: boolean; error?: string; data?: FilmProjectListRow[] }>;
    get(req: { id: string }): Promise<{ success: boolean; error?: string; data?: { project: FilmProjectRecord; status: FilmStatusView; unlinked: UnlinkedFilmReview[] } }>;
    /** Attaches a review (and its version chain) opened before it named its film; answers the ids attached. */
    linkReview(req: { id: string; reviewId: string }): Promise<{ success: boolean; error?: string; data?: string[] }>;
    /** Opens the folder picker in main; `CANCELLED` when the person closes it, `NOT_A_FILM` without film.json or script.*.json. */
    add(): Promise<{ success: boolean; error?: string; data?: { project: FilmProjectRecord; added: boolean } }>;
    /** Where a picture comes from, written in the film's project.json; `source: null` takes it back. */
    setSource(req: { id: string; rel: string; source: 'own' | 'licensed' | null; note?: string }): Promise<{ success: boolean; error?: string; data?: FilmStatusView }>;
    /** The planned publication day of a film, `YYYY-MM-DD`, or null to clear it (doc 282 §12.2). */
    setPublishAt(req: { id: string; day: string | null }): Promise<{ success: boolean; error?: string; data?: { id: string; publishAt?: string } }>;
    /** Whisper on every take (GPU), on the person's press; `BUSY` while one runs, `NO_MODEL` without a model. */
    checkVoice(req: { id: string }): Promise<{ success: boolean; error?: string; data?: { status: FilmStatusView; failed: string[] } }>;
  };

  /** Slide series (doc 211): visuals an agent pushed, each slide with its versions. */
  series: {
    list(): Promise<{ success: boolean; error?: string; data?: SeriesSummaryRecord[] }>;
    get(req: { id: string }): Promise<{ success: boolean; error?: string; data?: SeriesRecord }>;
    /** Keeps one version of a slide; `version: null` follows the latest again. */
    setCurrent(req: { id: string; slideId: string; version: number | null }): Promise<{ success: boolean; error?: string; data?: SeriesRecord }>;
    /** Save dialog in main, then the PDF; `canceled: true` when the person closes the dialog. */
    exportPdf(req: { id: string }): Promise<{ success: boolean; error?: string; data?: { canceled: true } | { canceled: false; path: string; pages: number; bytes: number } }>;
    /** Fires after an agent push or a kept version. Returns the unsubscribe. */
    onChanged(cb: (e: { id: string }) => void): () => void;
  };

  /** Annotated screen captures for coding agents (doc 220). */
  captures: {
    /** Photographs the screen under the cursor and opens the veil. */
    begin(): Promise<{ success: boolean; error?: string; data?: true }>;
    /** The veil reads its frozen picture, the folders, the agents, the last choice. */
    snapshot(req: { token: string }): Promise<{ success: boolean; error?: string; data?: CaptureSnapshotRecord }>;
    /** Saves; `again: true` opens the next capture right after. */
    finish(req: CaptureFinishRequest): Promise<{ success: boolean; error?: string; data?: { id: string; folder: string } }>;
    cancel(req: { token: string }): Promise<{ success: boolean; error?: string; data?: true }>;
    /** Creates a folder from a typed label; answers its slug. */
    newFolder(req: { label: string }): Promise<{ success: boolean; error?: string; data?: string }>;
    folders(): Promise<{ success: boolean; error?: string; data?: CaptureFolderRecord[] }>;
    list(req?: { folder?: string }): Promise<{ success: boolean; error?: string; data?: Array<CaptureItemRecord & { dir: string }> }>;
    agents(): Promise<{ success: boolean; error?: string; data?: CaptureAgentOffer[] }>;
    update(req: { id: string; patch: CapturePatchRequest }): Promise<{ success: boolean; error?: string; data?: CaptureItemRecord }>;
    move(req: { id: string; folder: string }): Promise<{ success: boolean; error?: string; data?: CaptureItemRecord }>;
    /** Moves the files to `captures/.trash/` (never a hard delete). */
    trash(req: { id: string }): Promise<{ success: boolean; error?: string; data?: true }>;
    shortcut(): Promise<{ success: boolean; error?: string; data?: { accelerator: string; registered: boolean } }>;
    /** Puts the marked picture on the clipboard (a saved capture by id, or the veil's bytes). */
    copy(req: { id: string } | { png: Uint8Array }): Promise<{ success: boolean; error?: string; data?: true }>;
    /** One frame of the rewind for the veil (JPEG bytes). */
    frame(req: { token: string; index: number }): Promise<{ success: boolean; error?: string; data?: Uint8Array }>;
    /** Switches the rewind (doc 220 §9); answers its state. */
    rewind(req: { on: boolean }): Promise<{ success: boolean; error?: string; data?: CaptureRewindState }>;
    rewindState(): Promise<{ success: boolean; error?: string; data?: CaptureRewindState }>;
    onRewindChanged(cb: (state: CaptureRewindState) => void): () => void;
    /** The hidden recorder page's wire to main; main ignores it from any other window. */
    rewindRecorder: {
      onAsk(cb: (msg: { id: number; kind: 'freeze' | 'frame' | 'resume'; index?: number }) => void): () => void;
      reply(id: number, data: unknown): void;
      stats(s: unknown): void;
    };
    onChanged(cb: (e: { id: string | null }) => void): () => void;
  };

  /** Video dubbing (doc 215): one video, its lines, their voice, the final file. */
  dub: {
    status(): Promise<{ success: boolean; error?: string; data?: DubStatusRecord }>;
    /** The open dialog runs in main; the path it returns is the only one `start` accepts. */
    pickVideo(): Promise<{ success: boolean; error?: string; data?: string | null }>;
    list(): Promise<{ success: boolean; error?: string; data?: DubSummaryRecord[] }>;
    get(req: { id: string }): Promise<{ success: boolean; error?: string; data?: DubJobRecord }>;
    start(req: { request: DubRequestRecord }): Promise<{ success: boolean; error?: string; data?: DubJobRecord }>;
    render(req: { id: string; allowOverflow?: boolean }): Promise<{ success: boolean; error?: string; data?: DubJobRecord }>;
    editLine(req: { id: string; index: number; text: string }): Promise<{ success: boolean; error?: string; data?: DubJobRecord }>;
    respeak(req: { id: string; index: number }): Promise<{ success: boolean; error?: string; data?: DubJobRecord }>;
    cancel(req: { id: string }): Promise<{ success: boolean; error?: string; data?: boolean }>;
    reveal(req: { id: string }): Promise<{ success: boolean; error?: string; data?: boolean }>;
    /** Every change of a dub, as a full copy. Returns the unsubscribe. */
    onJob(cb: (s: DubJobRecord) => void): () => void;
  };

  /** The review door (doc 196): videos an agent asked about, and the answers. */
  review: {
    list(): Promise<{ success: boolean; error?: string; data?: ReviewRecord[] }>;
    get(req: { id: string }): Promise<{ success: boolean; error?: string; data?: ReviewRecord }>;
    answer(req: { id: string; verdict: ReviewVerdict | null; text?: string; atSecond?: number; notes?: { atSecond: number; atFrame: number; text: string }[]; fps?: number }): Promise<{ success: boolean; error?: string; data?: ReviewRecord }>;
    /** Records the draft as a comment and leaves it as cockpit mail for the session that opened the review. `mail` is 'SENT' or why not. */
    wakeAgent(req: { id: string; text?: string; atSecond?: number; notes?: { atSecond: number; atFrame: number; text: string }[]; fps?: number }): Promise<{ success: boolean; error?: string; data?: { review: ReviewRecord; mail: string } }>;
    answerVoice(req: { id: string; bytes: Uint8Array; mime: string; verdict?: ReviewVerdict | null; atSecond?: number }): Promise<{ success: boolean; error?: string; data?: ReviewRecord }>;
    /** The packet of frame notes: hold it to keep pinning, or wake the agent now. */
    wake(req: { id: string; action: 'hold' | 'now' }): Promise<{ success: boolean; error?: string }>;
    /** Marks a video (or several, `ids`): favourite, pin, category, language, film key, platforms, aside. Main writes them on each first version (doc 196 §18, doc 244 §11). */
    flags(req: ({ id: string } | { ids: string[] }) & { favourite?: boolean; pinned?: boolean; category?: string | null; lang?: string | null; film?: string | null; platforms?: string[]; aside?: boolean; caption?: string | null; postTitle?: string | null }): Promise<{ success: boolean; error?: string; data?: ReviewRecord }>;
    /** Opens the folder of a review's file (or of one of its copies), the file selected. */
    showFile(req: { id: string; copy?: string; thumb?: boolean }): Promise<{ success: boolean; error?: string }>;
    /** The category list (doc 196 §19): list, add, rename, move, remove. Answers the list. */
    categories(req: { action: 'list' } | { action: 'add'; name: string } | { action: 'rename'; id: string; name: string } | { action: 'move'; id: string; to: number } | { action: 'remove'; id: string }): Promise<{ success: boolean; error?: string; data?: { id: string; name: string }[] }>;
    /** The file (or a copy) on the system clipboard; `data` says if the file went or only its path. */
    copyFile(req: { id: string; copy?: string; thumb?: boolean }): Promise<{ success: boolean; error?: string; data?: 'file' | 'path' }>;
    /** Starts the system drag of the file (or a copy) out of the window; call it on dragstart. */
    dragOut(req: { id: string; copy?: string; thumb?: boolean }): Promise<{ success: boolean; error?: string }>;
    /** A video's thumbnail (doc 244 §9): a PNG composed here, a generated picture (staging only), an agent's proposal, or clear. Main writes it on the video's root. */
    thumb(req: { id: string } & ({ bytes: Uint8Array; template?: true; over?: string } | { generated: string; model?: string; prompt?: string; kit?: string; png?: Uint8Array } | { fromReview: string } | { fromVersion: string } | { clear: true })): Promise<{ success: boolean; error?: string; data?: ReviewRecord }>;
    /** One earlier thumbnail of a video to the system trash (doc 244 §9). */
    thumbForget(req: { id: string; file: string }): Promise<{ success: boolean; error?: string; data?: ReviewRecord }>;
    /** Per model: the thumbnails kept, set aside and deleted (doc 244 §9). */
    thumbStats(): Promise<{ success: boolean; error?: string; data?: Array<{ model: string; kept: number; setAside: number; deleted: number }> }>;
    /** The person's writing rules for the proposals: a .md or .txt they import, kept as a copy (doc 244 §16.8). */
    writingRules(req: { kind?: 'thumb'; action: 'get' | 'import' | 'clear' | 'edit'; path?: string; seed?: string }): Promise<{ success: boolean; error?: string; data?: { rules: { name: string; from: string; text: string; at: number } | null; cut?: boolean; tooBig?: boolean } }>;
    /** A version's transcript and the title, description and thumbnail proposals made from it (doc 244 §16). */
    transcript(req: { id: string; action: 'get' | 'run' | 'cancel' | 'assist'; lang?: string | null; assist?: { titles: string[]; description: string; thumbs?: string[]; ideas?: { picture: string; words: string; template: string; accent: string }[]; model: string } }): Promise<{ success: boolean; error?: string; data?: ReviewTranscriptAnswer }>;
    /** The review bot, never its token. */
    botState(): Promise<{ success: boolean; error?: string; data?: ReviewBotView }>;
    botSave(req: { token: string }): Promise<{ success: boolean; error?: string; data?: ReviewBotView }>;
    botForget(): Promise<{ success: boolean; error?: string; data?: ReviewBotView }>;
    /** Publishing: the person's two gestures, host then queue. */
    host(req: { id: string }): Promise<{ success: boolean; error?: string; detail?: string; data?: ReviewRecord }>;
    queue(req: { id: string; channels: { id: string; service: string }[]; text?: string; draft?: boolean; again?: string[]; youtubePrivacy?: 'private' | 'unlisted' | 'public' }): Promise<{ success: boolean; error?: string; detail?: string; data?: ReviewRecord }>;
    bufferChannels(): Promise<{ success: boolean; error?: string; data?: { id: string; name: string; service: string; organization: string }[] }>;
    publishKeys(): Promise<{ success: boolean; error?: string; data?: PublishKeysView }>;
    cloudinarySave(req: { cloudName: string; apiKey: string; apiSecret: string }): Promise<{ success: boolean; error?: string; detail?: string; data?: PublishKeysView }>;
    cloudinaryForget(): Promise<{ success: boolean; error?: string; data?: PublishKeysView }>;
    bufferSave(req: { apiKey: string }): Promise<{ success: boolean; error?: string; data?: PublishKeysView }>;
    bufferForget(): Promise<{ success: boolean; error?: string; data?: PublishKeysView }>;
    /** Moves the picked reviews to the system trash; their videos too when asked. */
    delete(req: { ids: string[]; withVideos: boolean }): Promise<{ success: boolean; error?: string; data?: { removed: string[]; failed: string[]; trashedVideos: string[]; keptVideos: { file: string; reason: 'IN_USE' | 'OUTSIDE_SEND_FOLDERS' | 'MISSING' | 'FAILED' }[] } }>;
    /** Every opened / answered / deleted review; returns the unsubscribe. */
    onChanged(cb: (e: { kind: 'opened' | 'answered' | 'updated'; review: ReviewRecord } | { kind: 'deleted'; ids: string[] }) => void): () => void;
  };

  /** The encoding queue (doc 196 §20): "smaller than N MB", one job after another, followed across restarts. */
  encodeQueue: {
    list(): Promise<{ success: boolean; error?: string; data?: { jobs: EncodeJobRecord[]; ffmpeg: 'ready' | 'missing' | 'unsupported' } }>;
    /** What a size gives for a review's film, before it is queued. `minMB` comes with TOO_SMALL. */
    plan(req: { reviewId: string; targetMB: number; maxHeight?: number | null }): Promise<{ success: boolean; error?: string; minMB?: number; data?: { seconds: number; width: number; height: number; sourceBytes: number | null; plan: { videoKbps: number; audioKbps: number; height: number | null } } }>;
    add(req: { reviewId: string; targetMB: number; maxHeight?: number | null }): Promise<{ success: boolean; error?: string; data?: { job: EncodeJobRecord; reused: boolean } }>;
    cancel(req: { id: string }): Promise<{ success: boolean; error?: string; data?: EncodeJobRecord }>;
    /** Removes the finished jobs from the list; their copies stay. */
    clear(): Promise<{ success: boolean; error?: string; data?: { removed: number } }>;
    /** Every change of the queue; returns the unsubscribe. */
    onChanged(cb: (e: { jobs: EncodeJobRecord[]; ffmpeg: 'ready' | 'missing' | 'unsupported' }) => void): () => void;
  };

  /** VideoNote (doc 245): a note, a folder or a tag becomes a video. */
  videoNote: {
    /** What this machine can do: film tools, local model, cloud model, platform. */
    env(): Promise<{ success: boolean; error?: string; data?: VideoNoteEnv }>;
    /** The notes of a source, their size, and what each route may read. */
    read(req: { source: VideoNoteSource }): Promise<{ success: boolean; error?: string; data?: VideoNoteSourceView }>;
    /** A model writes the script (one retry on a refusal); the person reads it next. */
    write(req: { source: VideoNoteSource; route: 'local' | 'cloud' }): Promise<{ success: boolean; error?: string; data?: { script: VideoNoteScript; linksDropped: string[]; attempts: number; route: 'local' | 'cloud' } }>;
    /** Starts the film from the script the person kept; answers once its first voice take started. */
    render(req: {
      source: VideoNoteSource; script: VideoNoteScript; design: 'avatar' | 'velvet'; aspect: '16:9' | '9:16';
      subtitles: boolean; music: boolean; face?: string; voice?: { engine?: string; clone?: string; language?: string };
    }): Promise<{ success: boolean; error?: string; data?: { job: VideoNoteJob } }>;
    status(req: { jobId: string }): Promise<{ success: boolean; error?: string; data?: { job: VideoNoteJob } }>;
  };

  /**
   * Hermes Telegram home channel. Recipient is always `TELEGRAM_HOME_CHANNEL`
   * from the assistant `.env` — never taken from the caller.
   */
  telegram: {
    /** One absolute local file to the home chat (Bot API; no gateway / no model). */
    sendHomeFile(req: { path: string; caption?: string }): Promise<{
      success: boolean;
      error?: string;
      data?: { method: string; bytes: number; filename: string };
    }>;
  };

  /** Guided paths written beside the manual (doc 182). */
  doors: {
    /** Runs the app action a shipped path holds at this place; main reads the gesture from the compiled tree. */
    run(req: { locale: string; page: string; node: string; branch: string }): Promise<{ success: boolean; error?: string; detail?: string }>;
  };

  /** What surrounds the model, seen and set by the person (doc 207). */
  harness: {
    /** The last turn of each surface (`chat`, `orb`, …), block by block: labels and sizes, never the text. `{}` before the first turn. */
    lastTurn(): Promise<{ success: boolean; error?: string; data?: Record<string, HarnessTurnReceipt> }>;
    /** The person's own guided paths (~/.mnemosyne/harness/<locale>/*.doors.json), checked like the shipped ones; refused files with their reason. */
    userPaths(): Promise<{ success: boolean; error?: string; data?: HarnessUserPaths }>;
    /** Asks the person, in main's own native box, to let one of their paths run app actions (doc 207 §11.3). `approved: false` = no, or no window. */
    approvePath(req: { locale: string; guide: string }): Promise<{ success: boolean; error?: string; data?: { approved: boolean } }>;
    /** Mirrors the resolved Harness settings to main, so an agent can read them (doc 207 §12.2). */
    mirrorPrefs(prefs: { chatManual: string; orbManual: string; chatCommands: string; orbCommands: string; pathsOff: string[] }): Promise<{ success: boolean; error?: string }>;
    /** An agent's Harness change (`harness.set`), to apply through the page's own functions; returns the unsubscribe. */
    onApplyPrefs(cb: (change: { chatManual?: string; orbManual?: string; chatCommands?: string; orbCommands?: string; paths?: Record<string, boolean> }) => void): () => void;
    /** Writes the harness report's HTML page, opens it, answers its path; `opened: false` = written but not opened. */
    report(): Promise<{ success: boolean; error?: string; data?: { file: string; opened: boolean } }>;
    /** Withdraws a path's approval: it is pending again. */
    revokePath(req: { locale: string; guide: string }): Promise<{ success: boolean; error?: string; data?: { revoked: boolean } }>;
  };

  /** « Qu'est-ce que je regarde ? » (doc 154 lot 7): one still picture of a screen, on a gesture. */
  screenLook: {
    /** The screens there are (no pixels). */
    sources(): Promise<{ success: boolean; error?: string; data?: { sources: Array<{ id: string; name: string; width?: number; height?: number; primary?: boolean }> } }>;
    /** One JPEG of the chosen screen; nothing kept on disk. */
    capture(req: { sourceId?: string }): Promise<{ success: boolean; error?: string; detail?: string; data?: { jpegBase64: string; width: number; height: number; sourceName: string; selfExcluded: boolean } }>;
  };

  /** The mail door (doc 154 lot 8). The password goes in, never out. */
  mail: {
    status(): Promise<{ success: boolean; error?: string; data?: { state: 'none' | 'unreadable' | 'ok'; account?: { preset: 'gmail' | 'outlook' | 'icloud' | 'proton' | 'custom'; imap: { host: string; port: number; security: 'tls' | 'starttls' }; smtp: { host: string; port: number; security: 'tls' | 'starttls' }; user: string; fromName?: string; inBriefing: boolean }; hasPassword: boolean } }>;
    save(req: { account?: { preset: 'gmail' | 'outlook' | 'icloud' | 'proton' | 'custom'; imap: { host: string; port: number; security: 'tls' | 'starttls' }; smtp: { host: string; port: number; security: 'tls' | 'starttls' }; user: string; fromName?: string; inBriefing: boolean }; password?: string; forget?: true }): Promise<{ success: boolean; error?: string }>;
    verify(req?: { account?: { preset: 'gmail' | 'outlook' | 'icloud' | 'proton' | 'custom'; imap: { host: string; port: number; security: 'tls' | 'starttls' }; smtp: { host: string; port: number; security: 'tls' | 'starttls' }; user: string; fromName?: string; inBriefing: boolean }; password?: string }): Promise<{ success: boolean; error?: string; data?: { imap: string; smtp: string } }>;
    send(req: { to: string[]; cc?: string[]; bcc?: string[]; subject: string; text: string; inReplyTo?: string; references?: string[] }): Promise<{ success: boolean; error?: string; data?: { sent: number; refused: number; copy?: 'server' | 'appended' | 'no-folder' | 'failed'; messageId?: string } }>;
    saveDraft(req: { to: string[]; cc?: string[]; bcc?: string[]; subject: string; text: string; inReplyTo?: string; references?: string[] }): Promise<{ success: boolean; error?: string; data?: { mailbox: string; draft?: { uidValidity: string; uid: number } } }>;
    inboxPeek(): Promise<{ success: boolean; error?: string; data?: { unread: number | null; recent: Array<{ fromName: string | null; subject: string; date: string | null }>; readAt?: string } }>;
    /** The newest letters of one sender, envelopes only (doc 282 §5.4, the newsletter module). */
    newsletterPeek(req: { from: string }): Promise<{ success: boolean; error?: string; data?: Array<{ uid: number; subject: string; date: string | null }> }>;
    /** The Mail window (doc 157). */
    folders(): Promise<{ success: boolean; error?: string; data?: { roles: Array<'inbox' | 'sent' | 'drafts' | 'archive' | 'trash'> } }>;
    list(req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; beforeUid?: number }): Promise<{ success: boolean; error?: string; data?: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; items: Array<{ uid: number; from: { name?: string; address?: string } | null; to: { name?: string; address?: string } | null; subject: string; date: string | null; unread: boolean | null; hasAttachment: boolean | null }>; hasMore: boolean; unread: number | null } }>;
    search(req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; query: string; beforeUid?: number }): Promise<{ success: boolean; error?: string; data?: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; items: Array<{ uid: number; from: { name?: string; address?: string } | null; to: { name?: string; address?: string } | null; subject: string; date: string | null; unread: boolean | null; hasAttachment: boolean | null }>; hasMore: boolean; unread: number | null } }>;
    get(req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; uid: number; markSeen?: boolean }): Promise<{ success: boolean; error?: string; data?: { uid: number; from: { name?: string; address?: string } | null; to: Array<{ name?: string; address?: string }>; cc: Array<{ name?: string; address?: string }>; bcc: Array<{ name?: string; address?: string }>; replyTo: { name?: string; address?: string } | null; subject: string; date: string | null; messageId?: string; inReplyTo?: string; bodyKind: 'text' | 'html' | 'none'; body: string; truncated: boolean; html: string | null; htmlTruncated: boolean; inline: Array<{ cid: string; part: string; type: string }>; attachments: Array<{ part: string; filename: string | null; type: string; size: number | null; approx: boolean }>; seen: 'marked' | 'already' | 'failed' | 'not-asked' } }>;
    setSeen(req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; uid: number; seen: boolean }): Promise<{ success: boolean; error?: string; data?: { seen: boolean } }>;
    move(req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; uid: number; to: 'archive' | 'trash' }): Promise<{ success: boolean; error?: string; data?: { folder: string } }>;
    saveAttachment(req: { role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; uid: number; part: string; suggestedName?: string }): Promise<{ success: boolean; error?: string; data?: { canceled: true } | { canceled: false; path: string; bytes: number } }>;
    /** The images of an HTML mail as data URLs (doc 157); `remote` only after the person's click. */
    images(req: { kind: 'inline'; role: 'inbox' | 'sent' | 'drafts' | 'archive'; uidValidity: string; uid: number; cids: string[] } | { kind: 'remote'; urls: string[] }): Promise<{ success: boolean; error?: string; data?: { images: Record<string, string>; failed: number } }>;
  };

  social: {
    ingest(req: { vault?: string; content: string; spineType?: string; checksum?: string; sourceRef?: string; appId?: string }): Promise<{
      success: boolean; error?: string; data?: { chronicleId?: string };
    }>;
    query(req?: { vault?: string; limit?: number; appId?: string }): Promise<{
      success: boolean; error?: string; data?: { chronicles: unknown[] };
    }>;
    /** `encoding` says how to read `body`: an image/audio/video body comes
     *  back base64, because decoding it as UTF-8 destroys it. */
    /** `fresh`: a person's explicit refresh; a timer leaves it out and may be served the watch's copy.
     *  `appId`: the cartridge that asked, from the bridge (doc 284 §12.6). */
    fetch(req: { url: string; fresh?: boolean; appId?: string }): Promise<{
      success: boolean; error?: string;
      data?: {
        status: number; body: string; encoding?: 'utf8' | 'base64';
        truncated?: boolean; contentType?: string;
        /** When the network read behind this body happened (ISO). Older than now when shared. */
        readAt?: string;
        /** Served from a read the background watch (or another caller) made: doc 284 §10 line 4. */
        shared?: boolean;
        /** The host is throttled until then (ISO): it will not be asked before. */
        retryAt?: string;
      };
    }>;
  };

  neural: {
    getTopologyMap(opts?: {
      vaultIds?: string[];
      limit?: number;
      threshold?: number;
      pathRoots?: string[];
      /**
       * Who is asking. A new request from the same requester supersedes its
       * previous build's link phase; different requesters run side by side.
       * Name your surface, or share the anonymous bucket with the cartridges.
       */
      requester?: string;
      /** Bypass the main-process cache for this call (a forced resync); the new build is still cached. */
      fresh?: boolean;
    }): Promise<{
      success: boolean;
      nodes?: TopologyNode[];
      links?: TopologyLink[];
      meta?: { totalNodes: number; totalLinks: number; vaults: string[] };
      error?: string;
    }>;
    getEpiphanies(): Promise<{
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
    }>;
    onLinksProgress(cb: (data: { links: TopologyLink[]; progress: number; isDone: boolean }) => void): () => void;
    getNodeContent(req: { vaultId: string; id: number }): Promise<{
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
    }>;
  };

  catalog: {
    get(opts?: { fresh?: boolean }): Promise<{
      success: boolean;
      data?: {
        apps: Array<{
          id: string;
          name: string;
          displayName: string;
          developer: string;
          version: string;
          description: string;
          category: string;
          target: 'widget' | 'standalone' | 'both';
          tier: 'free' | 'premium';
          gitUrl?: string;
          iconUrl?: string;
          bannerUrl?: string;
          screenshots?: string[];
          widgets?: Array<{ id: string; name: string; defaultWidth?: number; defaultHeight?: number }>;
          rating?: number;
          ratingCount?: number;
          founders?: boolean;
        }>;
        version: string;
        verified: boolean;
        source: 'network' | 'cache' | 'empty';
      };
      error?: string;
    }>;
    /**
     * The website's app pages (main/hub/sitePages): prose per locale and
     * screenshot URLs, for MnemoHub's app detail view. A locale with no prose
     * is ABSENT. `body` may carry inline <strong> — never render it as HTML.
     */
    sitePages(): Promise<{
      success: boolean;
      data?: {
        pages: Array<{
          slug: string;
          ids: string[];
          repo?: string;
          shots: Array<{ src: string; alt: Partial<Record<'en' | 'fr' | 'es', string>> }>;
          copy: Partial<Record<'en' | 'fr' | 'es', { tag: string; body: string[] }>>;
          /** The app's video per language, YouTube ids only; absent when the site names none. */
          video?: Partial<Record<'en' | 'fr' | 'es', string>>;
        }>;
        hubUrl: string;
        fetchedAt: number;
      };
      error?: string;
    }>;
    /** One website screenshot as a data: URI; refuses any URL off the site. */
    siteShot(url: string): Promise<{ success: boolean; data?: string; error?: string }>;
  };

  plugins: {
    launchWindow(pluginId: string, opts?: { instance?: string }): Promise<{ success: boolean; error?: string }>;
    /** Cartridge ids currently open in their own window. */
    running(): Promise<{ success: boolean; data?: { windows: string[] }; error?: string }>;
    discover(): Promise<{ success: boolean; plugins?: Array<{ id: string; name?: string; version?: string; manifest?: Record<string, unknown> }>; error?: string }>;
    /** `premium`: on the host's PREMIUM_CARTRIDGE_IDS, i.e. locked without a license. */
    getInstalled(): Promise<{ success: boolean; plugins?: Array<{ id: string; name?: string; version?: string; dev?: boolean; linked?: boolean; manifest?: Record<string, unknown>; iconUrl?: string; premium?: boolean }>; error?: string }>;
    grantAccess(pluginId: string, vaultId: string): Promise<{ success: boolean; error?: string }>;
    revokeAccess(pluginId: string, vaultId: string): Promise<{ success: boolean; error?: string }>;
    /** A store app's own server (doc 201): read, allow (native question) or withdraw `server:run`. */
    serverGrant(pluginId: string, op: 'get' | 'allow' | 'withdraw'): Promise<{ success: boolean; data?: { declared: boolean; granted: boolean }; error?: string }>;
    getAuthorizedVaults(pluginId: string): Promise<{ success: boolean; vaults?: string[]; error?: string }>;
    verifyAccess(pluginId: string, vaultId: string, level: 'OPEN'|'NORMAL'|'MAXIMUM'): Promise<{ success: boolean; isAuthorized?: boolean; error?: string }>;
    verifyPermission(pluginId: string, permission: string): Promise<{ success: boolean; isAuthorized?: boolean; error?: string }>;
    /** `url`: a store install's own server answered there (cartridgeHubServer); load it instead of the static files. */
    startDevServer(pluginId: string): Promise<{ success: boolean; portReady: boolean; error?: string; url?: string }>;
    stopDevServer(pluginId: string): Promise<{ success: boolean; error?: string }>;
    install(pluginId: string, gitUrl: string): Promise<{ success: boolean; error?: string }>;
    update(pluginId: string, gitUrl: string): Promise<{ success: boolean; error?: string }>;
    uninstall(pluginId: string): Promise<{ success: boolean; error?: string }>;
    linkDev(dirPath: string): Promise<{ success: boolean; id?: string; error?: string }>;
    unlinkDev(dirPath: string): Promise<{ success: boolean; error?: string }>;
    getLinkedDev(): Promise<{ success: boolean; data?: Array<{ path: string; id?: string; displayName?: string; version?: string; repository?: string; valid: boolean; error?: string }>; error?: string }>;
    /** Last commit of each linked dev cartridge, keyed by its path. `none` = not a repo or nothing committed; `error` = the read failed. */
    devGitActivity(): Promise<{ success: boolean; data?: Record<string, { state: 'ok'; at: string; subject: string } | { state: 'none' } | { state: 'error'; error: string }>; error?: string }>;
    listOrphans(): Promise<{ success: boolean; data?: Array<{ name: string; absolutePath: string; sizeBytes: number }>; error?: string }>;
    purgeOrphans(names?: string[]): Promise<{ success: boolean; data?: { success: boolean; purged: string[]; errors: Array<{ name: string; error: string }> }; error?: string }>;
    /** Externally-sourced cartridges present, and whether one more is allowed. */
    externalStatus(): Promise<{ success: boolean; data?: { count: number; allowed: boolean }; error?: string }>;
    checkRepo(gitUrl: string): Promise<{ success: boolean; data?: { id: string; displayName?: string; version: string }; error?: string }>;
    /** Cartridges installed from a repository: is a newer version published? */
    checkUpdates(opts?: { force?: boolean }): Promise<{ success: boolean; data?: { checkedAt: string; results: CartridgeUpdateCheck[] }; error?: string }>;
    /** Phase 1 of an update: download + check next to the installed copy. */
    stageUpdate(pluginId: string): Promise<{ success: boolean; data?: StagedCartridgeUpdate; error?: string }>;
    /** Phase 2: swap the staged copy in. */
    commitUpdate(token: string): Promise<{ success: boolean; error?: string }>;
    discardUpdate(token: string): Promise<{ success: boolean; error?: string }>;
    /** A cartridge was updated or uninstalled. Returns the unsubscribe. */
    onChanged(cb: (event: { pluginId: string; kind: 'updated' | 'uninstalled' }) => void): () => void;
  };
  wallet: {
    get(): Promise<{ address: string | null }>;
    /** `noWallet` is true when no sovereign wallet exists yet: the zeros are not a balance (D10). */
    getBalance(): Promise<{ ethBalance: string; usdcBalance: string; offline?: boolean; noWallet?: boolean }>;
    verifyLicense(contractAddress?: string): Promise<{ success: boolean; verified?: boolean; source?: string; expiresAt?: string | null }>;
    exportPrivateKey(): Promise<{ privateKey: string }>;
    generate(): Promise<{ address: string }>;
    licenseSupply(): Promise<{ success: boolean; data?: { total: number; maxSupply: number | null }; error?: string }>;
    /** A renamed Mac: tries the machine's former name on the sealed keys (license/hostnameRecovery). `error` is NO_MATCH, NO_KEY or BAD_NAME. */
    recoverWithHostname(oldName: string): Promise<{ success: boolean; data?: { recovered: string[] }; error?: string }>;
    /** An app's document fingerprint signed by the sovereign wallet (doc 177 §27.3). NO_WALLET / NO_KEY / KEY_UNREADABLE when there is no signer. */
    signAppDocument(req: { pluginId: string; sha256: string }): Promise<{ success: boolean; error?: string; data?: { wallet: string; signature: string } }>;
    /** Whether that wallet signed that fingerprint for that app; `mine` = this install's wallet. */
    verifyAppDocument(req: { pluginId: string; sha256: string; wallet: string; signature: string }): Promise<{ success: boolean; error?: string; data?: { valid: boolean; mine: boolean } }>;
  };
  license: {
    getStatus(force?: boolean): Promise<{ success: boolean; data?: { licensed: boolean; source: string; expiresAt?: string; isFounder?: boolean; unverified?: true }; error?: string }>;
  };
  /** User path: ask the founder for a gifted Engramm license (offline-durable). */
  licenseRequest: {
    /**
     * `cooldown` = one ask per 24 h, already spent. `retryAfterMs` is what is
     * left to wait; the gate enforces the same cap server-side.
     */
    request(input?: { note?: string }): Promise<{ success: boolean; data?: { status: 'sent' | 'queued' | 'cooldown'; created?: boolean; retryAfterMs?: number }; error?: string }>;
    requestStatus(): Promise<{ success: boolean; data?: { status: 'idle' | 'queued' | 'cooldown'; queuedAt?: string; retryAfterMs?: number }; error?: string }>;
    /** "Not interested" on the early-tester offer: an empty ping, nothing identifying travels. */
    offerDeclined(): Promise<{ success: boolean; error?: string }>;
  };
  submissions: {
    submit(form: { appId: string; name: string; category: string; icon: string; description: string; repoUrl: string; tier: 'free' | 'premium' }): Promise<{ success: boolean; data?: { id: string; status: string }; error?: string }>;
    myList(): Promise<{ success: boolean; data?: { submissions: SubmissionReviewRecord[] }; error?: string }>;
    resubmit(id: string): Promise<{ success: boolean; data?: { id: string; status: string }; error?: string }>;
    reviewList(status?: string): Promise<{ success: boolean; data?: { submissions: SubmissionReviewRecord[] }; error?: string }>;
    /** Founder-only: sign + publish an approved submission to the live catalog. */
    publish(id: string): Promise<{ success: boolean; data?: { version: string }; error?: string }>;
    /** Founder-only: re-sign the catalog with the versions the repos serve at HEAD (version fields only). */
    syncCatalogVersions(): Promise<{ success: boolean; data?: { changed: Array<{ id: string; from: string; to: string }>; version?: string }; error?: string }>;
  };
  hubProfile: {
    check(alias: string): Promise<{ success: boolean; data?: { alias: string; valid: boolean; available: boolean }; error?: string }>;
    claim(alias: string): Promise<{ success: boolean; data?: { profile: HubProfileRecord }; error?: string }>;
    me(): Promise<{ success: boolean; data?: { profile: HubProfileRecord | null }; error?: string }>;
  };
  /**
   * What people say about the app, and what breaks in it (doc 101).
   *
   * ⚠️ `submit` carries no context object. Main builds the machine context
   * itself, from the same source `diagnostics` reads, which is what makes the
   * preview in the modal a promise rather than a description.
   */
  feedback: {
    diagnostics(input?: { surface?: string; language?: string }): Promise<{
      success: boolean;
      data?: {
        /** Flat scalars. A field nobody could read is ABSENT, never 0 or 'unknown'. */
        context: Record<string, string | number | boolean>;
        /**
         * The failures the journal holds, verbatim, at the moment of THIS call.
         *
         * Main keeps this exact list and sends it on submit, so the preview is a
         * promise rather than a description of a value that keeps moving. An
         * empty array means nothing was recorded — the modal says so out loud.
         */
        errors: string[];
        /** The pseudonym the message travels under. Absent when no wallet exists. */
        wallet?: string;
      };
      error?: string;
    }>;
    /**
     * `queued` = kept on disk because the gate was unreachable, and a background
     * loop will send it. `cooldown` = the per-wallet pace, with what is left to wait.
     */
    submit(input: {
      kind: 'praise' | 'bug' | 'request' | 'message'; message: string; stars?: number; subject?: string;
      consentPublic?: boolean; replyOk?: boolean; surface?: string; language?: string;
    }): Promise<{ success: boolean; data?: {
      status: 'sent' | 'queued' | 'cooldown'; retryAfterMs?: number;
      /** `queued` only: why it was kept. NO_WALLET / NO_KEY / KEY_UNREADABLE / WALLET never clear on their own. */
      reason?: 'NO_WALLET' | 'NO_KEY' | 'KEY_UNREADABLE' | 'WALLET' | 'OFFLINE' | 'PACED' | 'GATE_DOWN';
    }; error?: string }>;
    pending(): Promise<{ success: boolean; data?: { waiting: number }; error?: string }>;
    /** Store ratings (doc 70). An app absent from `ratings` has no vote yet. */
    appRatings(): Promise<{ success: boolean; data?: { ratings: Record<string, { avg: number; count: number }> }; error?: string }>;
    appReviews(app: string): Promise<{
      success: boolean;
      data?: { reviews: Array<{ id: string; author: string; alias?: string; stars: number; text: string; updatedAt: string }> };
      error?: string;
    }>;
    rateApp(input: { app: string; stars: number; text?: string }): Promise<{
      success: boolean;
      /** `rating` is the app's average right after this vote, null when the gate did not say. */
      /** `reviewBlocked`: the text was dropped because this wallet was moderated on this app. */
      data?: { created: boolean; vote: { stars: number; text?: string; updatedAt: string }; rating: { avg: number; count: number } | null; reviewBlocked: boolean };
      error?: string;
    }>;
    /** The person's switch: founder messages off (`true`) or back on. The gate first. */
    founderMute(muted: boolean): Promise<{ success: boolean; data?: FounderThreadsView; error?: string }>;
    /** A Messages window opened (`true`) or closed. Main decides whether to look (doc 101 §18.10). */
    messagesOpen(open: boolean): Promise<{ success: boolean; error?: string }>;
    /** The author's conversations, from disk. No network. */
    threads(): Promise<{ success: boolean; data?: FounderThreadsView; error?: string }>;
    /** Ask the gate now (signed). */
    threadsRefresh(): Promise<{ success: boolean; data?: FounderThreadsView; error?: string }>;
    threadReply(input: { id: string; text: string }): Promise<{ success: boolean; data?: FounderThreadsView; error?: string }>;
    /** The author erases their own conversation, on the gate too (the founder's copy goes). */
    threadDelete(id: string): Promise<{ success: boolean; data?: FounderThreadsView; error?: string }>;
    /** The author opened this thread: its founder entries are read. */
    threadSeen(id: string): Promise<{ success: boolean; data?: FounderThreadsView; error?: string }>;
    /** Pushed by main whenever something a screen shows has changed. */
    onThreadsChanged(cb: (view: FounderThreadsView) => void): () => void;
    /** The founder's announcements, verified, from disk (doc 101 §15). */
    broadcasts(): Promise<{ success: boolean; data?: FounderBroadcastsView; error?: string }>;
    /** `fresh` asks past the edge cache: the founder's Console only. */
    broadcastsRefresh(opts?: { fresh?: boolean }): Promise<{ success: boolean; data?: FounderBroadcastsView; error?: string }>;
    broadcastsSeen(ids: string[]): Promise<{ success: boolean; data?: FounderBroadcastsView; error?: string }>;
    /** Delete some on this machine (`hide`), or turn announcements off / on (`muted`). */
    broadcastsPrefs(input: { hide?: string[]; muted?: boolean }): Promise<{ success: boolean; data?: FounderBroadcastsView; error?: string }>;
    onBroadcastsChanged(cb: (view: FounderBroadcastsView) => void): () => void;
  };
  /**
   * One origin per installed cartridge (doc 287, pentest 2026-12 C-01): the
   * one-time copy of a cartridge's storage from the old shared origin
   * `mnemo-plugin://app`. `needed: true` hands the two token-gated pages.
   */
  cartridgeOrigin: {
    prepareCopy(req: { pluginId: string }): Promise<{
      success: boolean;
      data?: { needed: false } | { needed: 'busy' } | { needed: true; exportUrl: string; importUrl: string; origin: string };
      error?: string;
    }>;
    finishCopy(req: { pluginId: string; ok: boolean; report?: Record<string, unknown>; error?: string }): Promise<{ success: boolean; error?: string }>;
  };
  /**
   * Durable per-cartridge settings (doc 73). A cartridge's localStorage is
   * keyed by the iframe's ORIGIN, which is not stable — a dev port, a
   * packaged copy, an incomplete manifest — and a changed origin looks
   * exactly like erased settings. This survives all three.
   */
  cartridgeState: {
    get(req: { cartridgeId: string }): Promise<{
      success: boolean;
      data?: { state: Record<string, unknown> | null; updatedAt: string | null };
      error?: string;
    }>;
    set(req: { cartridgeId: string; state: Record<string, unknown> }): Promise<{
      success: boolean;
      data?: { bytes?: number; updatedAt?: string };
      error?: string;
    }>;
    clear(req: { cartridgeId: string }): Promise<{ success: boolean; data?: { cleared: boolean }; error?: string }>;
    /** Main changed a cartridge's mirror (an agent door). A nudge: the cartridge re-reads it. */
    onChanged(cb: (data: { cartridgeId: string }) => void): () => void;
  };
  /**
   * Background watching for cartridges (doc 72). A cartridge is an iframe:
   * it dies with its window and cannot notice what arrived while closed.
   * The host keeps looking — but only while Mnemosyne OS itself runs.
   */
  /**
   * The organisation's headless server (doc 271). The token is set by `connect`
   * and never comes back: `status` says `tokenSet` and nothing more.
   */
  orgServer: {
    status(req?: { refresh?: boolean }): Promise<OrgServerResult<OrgServerStatusView>>;
    connect(req: { url: string; token: string }): Promise<OrgServerResult<OrgServerStatusView>>;
    disconnect(): Promise<OrgServerResult<OrgServerStatusView>>;
    query(req: { space: string; text: string; limit?: number }): Promise<OrgServerResult<OrgServerSourceView[]>>;
    ask(req: { space: string; question: string; topK?: number }): Promise<OrgServerResult<{ answer: string; sources: OrgServerSourceView[]; model: string | null; vault: string }>>;
  };
  /**
   * The person's own interface (open interface prep, lot 6): a page served on
   * `http://localhost:<port>/` that an INSTALLED app loads in place of its own,
   * after a native question at each launch. Off by default; Settings ›
   * Developer only (main refuses a cartridge frame). `set` errors are codes:
   * URL_INVALID, NOT_LOCALHOST, NO_PORT, or a write failure.
   */
  customInterface: {
    get(): Promise<{ success: boolean; data?: CustomInterfaceViewT; error?: string }>;
    set(req: { enabled: boolean; url?: string }): Promise<{ success: boolean; data?: CustomInterfaceViewT; error?: string }>;
  };
  /**
   * The diagnostic port (doc 284 lot 5): whether the agents of the person's
   * IDE may read the network journal through the MCP server. Off by default;
   * only the shell's Settings page changes it (main refuses a cartridge frame).
   */
  egress: {
    portStatus(): Promise<{ success: boolean; data?: { enabled: boolean; changedAt: string | null }; error?: string }>;
    portSet(req: { enabled: boolean }): Promise<{ success: boolean; data?: { enabled: boolean; changedAt: string | null }; error?: string }>;
    /** Every change of the switch, pushed by main. Returns the unsubscribe. */
    onPortChanged(cb: (state: { enabled: boolean; changedAt: string | null }) => void): () => void;
    /**
     * The journal over a window, for the person's own screen (doc 284 §12.4):
     * findings, addresses the person chose, refusals, the most recent lines,
     * the ports the app listens on, and who read through the port. Does not
     * depend on the switch above, which governs what AGENTS read.
     */
    read(req: { minutes?: number }): Promise<{ success: boolean; data?: EgressScreenReadT; error?: string }>;
    /** The strict mode (doc 284 lot 7), the internet cut (title-bar switch) and the content-inspection mode (§3.2). */
    modes(): Promise<{ success: boolean; data?: EgressModesT; error?: string }>;
    /**
     * The person changes a mode. `inspect` starts the inspection for a
     * duration with the agreement given on the screen (`consent: true`, or
     * main answers `CONSENT_REQUIRED`); `inspect: null` stops it and erases
     * the bodies. `cut: true` cuts Mnemosyne OS off the internet (only this
     * machine and the local network stay reachable), `cut: false` reconnects it.
     */
    setModes(req: { strict?: boolean; cut?: boolean; inspect?: { minutes: number; consent: true } | null }): Promise<{ success: boolean; data?: EgressModesT; error?: string }>;
    /** One body the inspection mode holds (`NOT_KEPT` when it is not, or no longer). */
    body(req: { sha256: string }): Promise<{ success: boolean; data?: EgressKeptBodyT; error?: string }>;
    /** Every change of a mode, pushed by main (the inspection also ends by itself). Returns the unsubscribe. */
    onModesChanged(cb: (modes: EgressModesT) => void): () => void;
  };
  /**
   * Reading a device on the user's OWN network (doc 94 §11).
   *
   * Consent is per cartridge AND per `host:port`, asked by the main process at
   * first use. `revoke` is deliberately absent from the cartridge bridge: it is
   * the human's, and an app able to call it could tidy away the record of what
   * it had been granted.
   */
  lan: {
    fetch(req: {
      cartridgeId: string;
      cartridgeName?: string;
      url: string;
      authorization?: string;
      accept?: string;
    }): Promise<{
      success: boolean;
      data?: {
        status: number;
        /** In the encoding named below — a camera snapshot arrives as base64, a JSON as text. */
        body: string;
        encoding: 'utf8' | 'base64';
        /** A prefix, not the whole. Fatal for an image: half a JPEG is corrupt, not small. */
        truncated: boolean;
        contentType: string;
      };
      /** HOST_NOT_GRANTED · INVALID_URL · NOT_A_PRIVATE_ADDRESS · DNS_FAILED · BAD_HEADER · REDIRECT_REFUSED · LAN_TIMEOUT · NETWORK_ERROR */
      error?: string;
    }>;
    /** Every approved door, by cartridge id — what the review panel renders. */
    grants(): Promise<{ success: boolean; data?: Record<string, string[]>; error?: string }>;
    revoke(req: { cartridgeId: string; hostKey: string }): Promise<{ success: boolean; data?: Record<string, string[]>; error?: string }>;
  };
  /**
   * A public HTTPS server the person named (doc 288 §9, permission net:servers):
   * the LAN door's twin, same grant store and review page.
   */
  server: {
    fetch(req: {
      cartridgeId: string;
      cartridgeName?: string;
      url: string;
      authorization?: string;
      accept?: string;
    }): Promise<{
      success: boolean;
      data?: { status: number; body: string; encoding: 'utf8' | 'base64'; truncated: boolean; contentType: string };
      /** SCHEME_NOT_ALLOWED · HOST_NOT_GRANTED · INVALID_URL · NOT_A_PUBLIC_ADDRESS · DNS_FAILED · BAD_HEADER · REDIRECT_REFUSED · SERVER_TIMEOUT · NETWORK_ERROR */
      error?: string;
    }>;
  };
  /**
   * The person's EcoFlow batteries, through EcoFlow's official cloud API
   * (doc 219). The keys live in main, sealed; this bridge only ever learns
   * THAT they exist. App window only: no cartridge action reaches it.
   */
  ecoflow: {
    state(): Promise<{ success: boolean; data?: EcoflowKeyState; error?: string }>;
    /** EMPTY · HAS_WHITESPACE · TOO_LONG · BAD_REGION · SEAL_REFUSED */
    setKeys(req: { accessKey: string; secretKey: string; region: EcoflowRegion }): Promise<{ success: boolean; data?: EcoflowKeyState; error?: string }>;
    removeKeys(): Promise<{ success: boolean; data?: EcoflowKeyState; error?: string }>;
    /** NO_KEYS · TIMEOUT · NETWORK_ERROR · BAD_JSON · REDIRECT_REFUSED · HTTP_<n> · API_<code> (with EcoFlow's `message`) */
    devices(): Promise<{ success: boolean; data?: EcoflowDeviceInfo[]; error?: string; message?: string }>;
    read(req: { sn: string }): Promise<{ success: boolean; data?: EcoflowReading; error?: string; message?: string }>;
    /** Also UNKNOWN_DEVICE · UNKNOWN_MODEL · UNSUPPORTED_COMMAND · BAD_VALUE · BAD_SN · STATE_UNKNOWN */
    command(req: { sn: string; command: EcoflowCommandId; value: number | boolean }): Promise<{ success: boolean; data?: EcoflowCommandOutcome; error?: string; message?: string }>;
  };
  /**
   * Photographing with the phone (doc 176). One series at a time, on one of
   * the machine's private adapters; a closed series waits in the app's working
   * folder until it is delivered (a vault, a folder) or discarded.
   */
  phoneCapture: {
    status(): Promise<{
      success: boolean;
      data?: PhoneCaptureStatus & {
        /** The adapters a phone on the same network can reach. More than one: ask. */
        addresses: Array<{ name: string; address: string }>;
        /** Closed series not placed yet, oldest first. */
        series: PhoneCaptureSeries[];
      };
      error?: string;
    }>;
    /** `continueSeries`: a waiting series' id, its photos go on (« Add photos »). NOT_A_LAN_ADDRESS · LISTEN_FAILED · MISSING_ADDRESS · SERIES_ALREADY_OPEN · NO_SUCH_SERIES */
    start(req: { address: string; continueSeries?: string; redo?: string[] }): Promise<{ success: boolean; data?: PhoneCaptureStatus; error?: string }>;
    stop(): Promise<{ success: boolean; data?: PhoneCaptureSeries | null; error?: string }>;
    /** MISSING_SERIES · NO_SUCH_SERIES · SERIES_STILL_OPEN · VAULT_TAKES_NO_PHOTOS · VAULT_TARGETS_UNKNOWN · NO_SUCH_FOLDER · MISSING_DESTINATION */
    deliver(req: { seriesId: string; workspaceId?: string; folder?: string }): Promise<{ success: boolean; data?: { dir: string; photos: number }; error?: string }>;
    discard(req: { seriesId: string }): Promise<{ success: boolean; data?: null; error?: string }>;
    /** Some photos of a closed series to the bin, the others renumbered; answers how many are left. */
    removePhotos(req: { seriesId: string; names: string[]; seen: number }): Promise<{ success: boolean; data?: { photos: number }; error?: string }>;
    /** Can a phone reach this PC on `address` (Windows' firewall), and the VPNs up. */
    firewall(req: { address: string }): Promise<{ success: boolean; data?: { state: 'open' | 'closed' | 'unknown'; network: string | null; vpn: string[] }; error?: string }>;
    /** Lets phones in, after Windows' administrator prompt; ELEVATION_REFUSED when the person says no. */
    allowFirewall(): Promise<{ success: boolean; data?: null; error?: string }>;
  };

  /** Doc 145 §10.2: credits for a cartridge, keyed by the bridge's trusted pluginId. */
  cartridgeStudio: {
    /** `billedUsdMicro`: what the gate debited; null when it did not say. */
    imageGenerate(req: { appId: string; params: Record<string, unknown> }): Promise<{ success: boolean; data?: { path: string; model: string; ratioApplied: boolean | null; billedUsdMicro: number | null }; error?: string }>;
    videoGenerate(req: { appId: string; params: Record<string, unknown> }): Promise<{ success: boolean; data?: VideoJobDTO; error?: string }>;
    /** UNKNOWN_JOB for a clip another app started. */
    videoStatus(req: { appId: string; jobId: string }): Promise<{ success: boolean; data?: VideoJobDTO; error?: string }>;
    /** Local enlargement (doc 88): engine installed, weights on disk, download size. */
    upscaleStatus(): Promise<{ success: boolean; data?: { engine: boolean; weights: boolean; downloadBytes: number }; error?: string }>;
    /** NO_PATH · BAD_SCALE · UNSUPPORTED_FILE · PATH_OUTSIDE_HOME · NOT_A_FILE · THEIA_ENGINE_REQUIRED · UPSCALER_NOT_INSTALLED · IMAGE_TOO_LARGE */
    upscale(req: { path: string; scale: number }): Promise<{ success: boolean; data?: { path: string; width?: number; height?: number; device?: string; seconds?: number | null; reused?: boolean; alreadyWide?: boolean }; error?: string }>;
    /** Local depth (doc 163): engine installed, depth model on disk, download size. */
    depthStatus(): Promise<{ success: boolean; data?: { engine: boolean; weights: boolean; downloadBytes: number }; error?: string }>;
    /** NO_PATH · UNSUPPORTED_FILE · ALREADY_A_DEPTH · PATH_OUTSIDE_HOME · NOT_A_FILE · THEIA_ENGINE_REQUIRED · DEPTH_NOT_INSTALLED · DEPTH_FLAT · IMAGE_TOO_LARGE */
    depth(req: { path: string }): Promise<{ success: boolean; data?: { path: string; width?: number | null; height?: number | null; device?: string; seconds?: number | null; reused?: boolean }; error?: string }>;
    /**
     * A cartridge's cut-out (doc 145): Theia's matte on a picture inside the home, a new PNG. PATH_OUTSIDE_HOME · THEIA_ENGINE_REQUIRED · ALREADY_RUNNING
     * [DOC-189] With `phrases`, the phrase matte when it is on; `by` says which matte answered, `phraseRefused`
     * why it was not the phrase one (PHRASE_MATTE_OFF · PHRASE_MATTE_NOT_INSTALLED · BAD_PHRASES · GPU_BUSY · NOTHING_MATCHED · …).
     */
    removeBackground(req: { path: string; phrases?: string[] }): Promise<{ success: boolean; data?: { path: string; by?: 'phrase' | 'salient'; found?: number | null; phraseRefused?: string }; error?: string }>;
    /** ffmpeg (doc 89): what a cartridge may know — supported here, installed, download size. */
    videoToolsStatus(): Promise<{ success: boolean; data?: { supported: boolean; installed: boolean; downloadBytes: number | null }; error?: string }>;
    /** The film's parts joined into `outBase` + .mp4 (.webm without an H.264 encoder). NO_PARTS · TOO_MANY_PARTS · NOT_A_VIDEO · PATH_OUTSIDE_HOME · BAD_CUT · BAD_OUTPUT · NOT_A_FILE · FFMPEG_NOT_INSTALLED · FFMPEG_FAILED · FFMPEG_TIMEOUT */
    /** `web`: a copy for a website, at most 1920 wide, `webLevel` light (0.9 Mbit/s, the default), balanced (1.8) or sharp (3.5); the answer then carries `web: true` and the level made. */
    filmJoin(req: { parts: Array<{ path: string; in?: number; out?: number }>; outBase: string; web?: boolean; webLevel?: 'light' | 'balanced' | 'sharp' }): Promise<{ success: boolean; data?: { path: string; encoder: string; seconds: number; web?: boolean; webLevel?: 'light' | 'balanced' | 'sharp' }; error?: string }>;
  };
  /** Doc 145 §10.2: site folders picked in main, binary assets, the sealed hosting token, the deploy. */
  site: {
    declareFolder(req: { pluginId: string }): Promise<{ success: boolean; data?: SiteFolderDTO; error?: string }>;
    folders(req: { pluginId: string }): Promise<{ success: boolean; data?: SiteFolderDTO[]; error?: string }>;
    forgetFolder(req: { pluginId: string; siteId: string }): Promise<{ success: boolean; data?: { forgotten: string }; error?: string }>;
    saveAsset(req: { pluginId: string; siteId: string; name: string; base64: string }): Promise<{ success: boolean; data?: { name: string; bytes: number; kind: string }; error?: string }>;
    tokenState(): Promise<{ success: boolean; data?: SiteTokenStateDTO; error?: string }>;
    /** EMPTY · HAS_WHITESPACE · LOOKS_LIKE_URL · TOO_LONG · SEAL_REFUSED */
    setToken(req: { token: string }): Promise<{ success: boolean; data?: SiteTokenStateDTO; error?: string }>;
    removeToken(): Promise<{ success: boolean; data?: SiteTokenStateDTO; error?: string }>;
    /** NO_TOKEN · TOKEN_REFUSED · RATE_LIMITED · PLAN_LIMIT · NO_INDEX_HTML · TIMEOUT · NETWORK · … */
    deploy(req: { pluginId: string; siteId: string; projectName: string }): Promise<{
      success: boolean;
      data?: { id: string; url: string; aliases: string[]; readyState: string; uploaded: number; reused: number; files: number; skipped: number };
      error?: string;
    }>;
    /** Doc 145 §10.14. NO_TOKEN · NO_PROJECT_YET · TOKEN_REFUSED · RATE_LIMITED · TIMEOUT · NETWORK · … */
    hosting(req: { projectName: string }): Promise<{
      success: boolean;
      data?: { project: string; analytics: boolean | null; analyticsUrl: string; domains: Array<{ name: string; verified: boolean; configured: boolean | null; records: Array<{ type: 'A' | 'CNAME' | 'TXT'; host: string; value: string }>; error?: string }> };
      error?: string;
    }>;
    /** BAD_DOMAIN · VERCEL_ADDRESS · DOMAIN_TAKEN · DOMAIN_REFUSED · NO_PROJECT_YET · … */
    addDomain(req: { projectName: string; domain: string }): Promise<{ success: boolean; data?: { name: string; verified: boolean }; error?: string }>;
    removeDomain(req: { projectName: string; domain: string }): Promise<{ success: boolean; data?: { removed: string }; error?: string }>;
    /** ANALYTICS_OFF · NO_PROJECT_YET · TOKEN_REFUSED · … A part not read is null. */
    traffic(req: { projectName: string; days: number }): Promise<{
      success: boolean;
      data?: { days: number; since: string; until: string; daily: Array<{ day: string; visitors: number; pageviews: number }> | null; referrers: Array<{ name: string; visitors: number; pageviews: number }> | null; countries: Array<{ name: string; visitors: number; pageviews: number }> | null; errors: string[] };
      error?: string;
    }>;
  };
  /** A6 reopened 2026-10-13 (doc 151 §5): the Google connector. `status` carries email + scopes, never a token or the secret. */
  google: {
    /** BAD_CLIENT · ENCRYPTION_UNAVAILABLE · CLIENT_NOT_PERSISTED */
    setClient(req: { id: string; secret: string }): Promise<{ success: boolean; data?: GoogleConnectionStatusDTO; error?: string }>;
    /** GOOGLE_NO_CLIENT · GOOGLE_CONSENT_<ERROR> · GOOGLE_CONSENT_TIMEOUT · GOOGLE_STATE_MISMATCH · NETWORK_OFFLINE · … */
    connect(req: { services: string[]; loginHint?: string }): Promise<{ success: boolean; data?: GoogleConnectionStatusDTO; error?: string }>;
    /** One connection, named by its services (`['youtube']` or `['calendar']`). SERVICE_REQUIRED */
    status(req: { services: string[] }): Promise<{ success: boolean; data?: GoogleConnectionStatusDTO; error?: string }>;
    /** Signs ONE connection out, named by its services; the other stays connected. SERVICE_REQUIRED */
    disconnect(req: { services: string[] }): Promise<{ success: boolean; data?: GoogleConnectionStatusDTO; error?: string }>;
    /** RESET_FAILED */
    reset(): Promise<{ success: boolean; data?: GoogleConnectionStatusDTO; error?: string }>;
  };
  /**
   * Doc 153: the Agenda's Google Calendar door. Refusals: NO_CLIENT · NOT_CONNECTED ·
   * TOKEN_EXPIRED · SCOPE_MISSING · API_NOT_ENABLED · QUOTA_EXCEEDED · RATE_LIMITED ·
   * FORBIDDEN · NOT_FOUND · BAD_REQUEST · TIMEOUT · NETWORK_OFFLINE · NETWORK ·
   * BAD_RESPONSE · SERVER_ERROR.
   */
  calendar: {
    /** STATE_UNREADABLE */
    accountState(): Promise<{ success: boolean; data?: CalendarAccountStateDTO; error?: string }>;
    /** Opens the consent screen (Calendar only since 2026-12-02). GOOGLE_NO_CLIENT · GOOGLE_CONSENT_<ERROR> · GOOGLE_CONSENT_TIMEOUT · … */
    connect(): Promise<{ success: boolean; data?: CalendarAccountStateDTO; error?: string }>;
    /** Signs the Agenda's Google connection out; YouTube's stays. GOOGLE_TOKENS_NOT_PERSISTED · … */
    disconnect(): Promise<{ success: boolean; data?: CalendarAccountStateDTO; error?: string }>;
    /** BAD_WINDOW · WINDOW_TOO_WIDE · … `truncated` = more pages existed than were read. */
    listEvents(req: { from: number; to: number; calendarId?: string }): Promise<{ success: boolean; data?: { events: CalendarEventDTO[]; from: number; to: number; truncated: boolean }; error?: string }>;
    /** Only ever on a human click. NO_TITLE · BAD_START · END_BEFORE_START · … */
    createEvent(req: { title: string; startAt: number; endAt?: number; allDay?: boolean; location?: string; description?: string }): Promise<{ success: boolean; data?: CalendarEventDTO; error?: string }>;
    /** Doc 168 lot 3: every calendar the person can read, primary first. */
    listCalendars(): Promise<{ success: boolean; data?: CalendarListEntryDTO[]; error?: string }>;
    /** An edit made in the app, sent back. BAD_EVENT · NO_TITLE · BAD_START · END_BEFORE_START · NOT_FOUND · … */
    updateEvent(req: { calendarId: string; eventId: string; title: string; startAt: number; endAt?: number; allDay?: boolean; location?: string; description?: string }): Promise<{ success: boolean; data?: CalendarEventDTO; error?: string }>;
    /** Only from « Supprimer aussi dans Google ». An event already gone counts as deleted. BAD_EVENT · … */
    deleteEvent(req: { calendarId: string; eventId: string }): Promise<{ success: boolean; data?: { deleted: true }; error?: string }>;
  };
  /**
   * Doc 168 lot 4: ICS subscriptions and CalDAV accounts. Refusals: HTTPS_REQUIRED · BAD_URL ·
   * AUTH_FAILED · FORBIDDEN · NOT_FOUND · CONFLICT · NOT_A_CALENDAR · NO_CALENDARS · TOO_LARGE ·
   * TIMEOUT · NETWORK_OFFLINE · NETWORK · BAD_RESPONSE · SERVER_ERROR · RECURRING_EDIT ·
   * ENCRYPTION_UNAVAILABLE · SECRET_UNREADABLE · UNKNOWN_SOURCE · READ_ONLY · BAD_WINDOW ·
   * TOO_MANY_REDIRECTS · WRITE_FAILED · NO_ETAG.
   */
  calendarSources: {
    list(): Promise<{ success: boolean; data?: CalendarSourceDTO[]; error?: string }>;
    add(req: { kind: 'ics' | 'caldav'; url: string; username?: string; password?: string; name?: string; color?: string }): Promise<{ success: boolean; data?: CalendarSourceDTO; error?: string }>;
    update(req: { id: string; name?: string; color?: string; enabled?: boolean; calendars?: Array<{ url: string; enabled: boolean }> }): Promise<{ success: boolean; data?: CalendarSourceDTO; error?: string }>;
    remove(req: { id: string }): Promise<{ success: boolean; data?: { removed: true }; error?: string }>;
    /** `failedCalendars`: CalDAV calendars that refused on their own; the others were read. */
    fetch(req: { id: string; from: number; to: number }): Promise<{ success: boolean; data?: { events: ExternalEventDTO[]; from: number; to: number; skipped: number; calendars: string[]; failedCalendars?: Array<{ url: string; error: string }> }; error?: string }>;
    updateEvent(req: { id: string; resource: string; uid: string; title: string; startAt: number; endAt?: number; allDay?: boolean; location?: string; description?: string }): Promise<{ success: boolean; data?: { updated: true }; error?: string }>;
    deleteEvent(req: { id: string; resource: string }): Promise<{ success: boolean; data?: { deleted: true }; error?: string }>;
  };
  /**
   * Doc 151: a cartridge's YouTube door. Every refusal is a code: KEY_MISSING · KEY_REFUSED ·
   * KEY_RESTRICTED · NO_CLIENT · NOT_CONNECTED · TOKEN_EXPIRED · SCOPE_MISSING · NO_CHANNEL ·
   * QUOTA_EXCEEDED · RATE_LIMITED · COMMENTS_DISABLED · FORBIDDEN · NOT_FOUND · BAD_REQUEST ·
   * TIMEOUT · NETWORK_OFFLINE · NETWORK · BAD_RESPONSE · SERVER_ERROR.
   */
  youtube: {
    keyState(): Promise<{ success: boolean; data?: SiteTokenStateDTO; error?: string }>;
    /** EMPTY · HAS_WHITESPACE · LOOKS_LIKE_URL · TOO_LONG · SEAL_REFUSED */
    setKey(req: { key: string }): Promise<{ success: boolean; data?: SiteTokenStateDTO & { warning?: 'UNEXPECTED_SHAPE' }; error?: string }>;
    removeKey(): Promise<{ success: boolean; data?: SiteTokenStateDTO; error?: string }>;
    /** EMPTY_QUERY · KEY_MISSING · … Embeddable videos only. */
    search(req: { query: string; live?: boolean; maxResults?: number }): Promise<{ success: boolean; data?: YoutubeSearchHitDTO[]; error?: string }>;
    accountState(): Promise<{ success: boolean; data?: { hasClient: boolean; clientSource?: 'own' | 'builtin' | null; connected: boolean; canRead: boolean; canReply: boolean; canUpload: boolean }; error?: string }>;
    channel(): Promise<{ success: boolean; data?: { id: string; title: string; thumbnail: string | null; subscribers: number | null; views: number | null; videos: number | null; uploadsPlaylistId: string | null }; error?: string }>;
    videos(): Promise<{ success: boolean; data?: Array<{ id: string; title: string; publishedAt: string | null; thumbnail: string | null; privacy: string | null; views: number | null; likes: number | null; comments: number | null }>; error?: string }>;
    playlists(): Promise<{ success: boolean; data?: Array<{ id: string; title: string; count: number | null; thumbnail: string | null }>; error?: string }>;
    comments(): Promise<{ success: boolean; data?: { channelId: string; threads: YoutubeCommentThreadDTO[] }; error?: string }>;
    /** MISSING_THREAD · EMPTY_REPLY · SCOPE_MISSING · COMMENTS_DISABLED · … */
    reply(req: { threadId: string; text: string }): Promise<{ success: boolean; data?: { id: string }; error?: string }>;
    /** CANCELED · NOT_A_FILE · NOT_A_VIDEO · EMPTY_FILE · TOO_LARGE. The path stays in main. */
    pickVideo(req: { pluginId: string }): Promise<{ success: boolean; data?: { id: string; name: string; size: number }; error?: string }>;
    /** UNKNOWN_FILE · NO_TITLE · MADE_FOR_KIDS_UNSET · ALREADY_UPLOADING. Always sent private. */
    upload(req: { pluginId: string; fileId: string; title: string; description?: string; tags?: string[]; madeForKids: boolean }): Promise<{ success: boolean; data?: { jobId: string }; error?: string }>;
    uploadStatus(req: { pluginId: string; jobId: string }): Promise<{ success: boolean; data?: YoutubeUploadStatusDTO; error?: string }>;
    uploadCancel(req: { pluginId: string; jobId: string }): Promise<{ success: boolean; data?: { cancelled: true }; error?: string }>;
  };
  /** Doc 145 §10.13: a folder the person picks (a USB key) to carry a cartridge's work away and bring it back. */
  takeaway: {
    /** CANCELED · MKDIR_FAILED. An export gets its own subfolder named by `subfolder`. */
    pickFolder(req: { pluginId: string; purpose: 'export' | 'import'; subfolder?: string }): Promise<{ success: boolean; data?: { id: string; name: string; purpose: 'export' | 'import' }; error?: string }>;
    /** UNKNOWN_FOLDER · BAD_NAME · EXTENSION_NOT_ALLOWED · OUTSIDE_FOLDER · TOO_LARGE · WRITE_FAILED */
    write(req: { pluginId: string; folderId: string; rel: string; base64?: string; text?: string }): Promise<{ success: boolean; data?: { rel: string; bytes: number }; error?: string }>;
    /** … · SOURCE_OUTSIDE_HOME · SOURCE_MISSING · COPY_FAILED (an existing file is never replaced) */
    copyFrom(req: { pluginId: string; folderId: string; rel: string; from: string }): Promise<{ success: boolean; data?: { rel: string; bytes: number }; error?: string }>;
    list(req: { pluginId: string; folderId: string; rel?: string }): Promise<{ success: boolean; data?: Array<{ name: string; dir: boolean }>; error?: string }>;
    read(req: { pluginId: string; folderId: string; rel: string }): Promise<{ success: boolean; data?: { text: string }; error?: string }>;
    /** … · DESTINATION_OUTSIDE_HOME · DESTINATION_EXISTS · EXTENSION_CHANGED */
    copyTo(req: { pluginId: string; folderId: string; rel: string; to: string }): Promise<{ success: boolean; data?: { to: string; bytes: number }; error?: string }>;
  };
  /**
   * MnemoBreach's account door (doc 141 §4). The HIBP key is the person's own,
   * sealed in main and never returned; `lookup` refuses any email the calling
   * cartridge did not declare (NOT_DECLARED) before a packet leaves.
   */
  breach: {
    keyState(): Promise<{ success: boolean; data?: HibpKeyStateDTO; error?: string }>;
    /** EMPTY · HAS_WHITESPACE · LOOKS_LIKE_URL · SEAL_REFUSED */
    setKey(req: { key: string }): Promise<{ success: boolean; data?: HibpKeyStateDTO & { warning?: 'UNEXPECTED_SHAPE' }; error?: string }>;
    removeKey(): Promise<{ success: boolean; data?: HibpKeyStateDTO; error?: string }>;
    /** MISSING_ACCOUNT · NOT_DECLARED · NO_KEY · KEY_REFUSED · USER_AGENT_REFUSED · RATE_LIMITED · TIMEOUT · NETWORK · BAD_RESPONSE */
    lookup(req: { cartridgeId: string; account: string }): Promise<{
      success: boolean;
      data?:
        | { kind: 'found'; breaches: unknown[]; checkedAt: string }
        | { kind: 'absent'; checkedAt: string }
        | { retryAfterSec?: number };
      error?: string;
    }>;
  };
  /**
   * ProspectionCRM's places door (doc 198 §16). The Apify key is the person's
   * own, sealed in main and never returned; `lookup` asks for ONE place, the
   * actor input built in main whatever the payload says.
   */
  places: {
    keyState(): Promise<{ success: boolean; data?: ApifyKeyStateDTO; error?: string }>;
    /** EMPTY · HAS_WHITESPACE · LOOKS_LIKE_URL · SEAL_REFUSED */
    setKey(req: { key: string }): Promise<{ success: boolean; data?: ApifyKeyStateDTO & { warning?: 'UNEXPECTED_SHAPE' }; error?: string }>;
    removeKey(): Promise<{ success: boolean; data?: ApifyKeyStateDTO; error?: string }>;
    /** MISSING_CARTRIDGE_ID · BAD_QUERY · BUSY · NO_KEY · KEY_REFUSED · NO_CREDIT · RATE_LIMITED · TIMEOUT · NETWORK · BAD_RESPONSE · HTTP_<n> */
    lookup(req: { cartridgeId: string; query: string; location: string; language: string }): Promise<{
      success: boolean;
      data?: { kind: 'found'; place: PlaceFoundDTO; lookedUpAt: string } | { kind: 'none'; lookedUpAt: string };
      error?: string;
    }>;
  };
  /**
   * Public Tenders' TED door (doc 254 lot 1). Keys are ISO 3 countries (buyer
   * country) or NUTS prefixes (place of performance); a count that failed is null.
   */
  tenders: {
    /** BAD_REQUEST · COUNT_FAILED */
    tedCounts(req: { keys: string[]; filters?: unknown }): Promise<{ success: boolean; data?: { counts: Record<string, number | null>; checkedAt: string }; error?: string }>;
    /** BAD_REQUEST · TIMEOUT · NETWORK · RATE_LIMITED · TED_TIMED_OUT · BAD_RESPONSE · HTTP_<n> · SEARCH_FAILED */
    tedSearch(req: { country?: string; region?: string; filters?: unknown; page?: number; lang?: string }): Promise<{ success: boolean; data?: { total: number; notices: TedNoticeDTO[] }; error?: string }>;
  };
  /**
   * What follows a batch an app handed the host to send (doc 198 §18.2). The
   * shell's top document only: an app reaches these through the plugin bridge.
   */
  mailOutbox: {
    /** The host's dialog just sent to `address` for `app`, with the Message-ID the mail went with. NOT_A_SHELL_WINDOW · BAD_REQUEST · BAD_RECIPIENTS · STORE_FAILED */
    record(req: { app: string; address: string; messageId?: string }): Promise<{ success: boolean; error?: string }>;
    /**
     * Whether one of these addresses wrote since the host wrote to it. Bounded
     * in main by what was recorded for `app`: `unknown` counts the addresses
     * that were not, and they are not asked of the server. An address and a
     * time come back, never a subject or a body. 25 addresses at most.
     */
    inbound(req: { app: string; addresses: string[] }): Promise<{
      success: boolean;
      data?: { checked: number; unknown: number; received: Array<{ address: string; at: string }> };
      error?: string;
    }>;
  };
  /**
   * The `kicad:run` door (doc 218 §5): kicad-cli on KiCad projects the human
   * picked in a native file dialog, per cartridge, named by id. Jobs from an
   * enum only; outputs in main's work folder; never a path to the cartridge.
   */
  kicad: {
    status(): Promise<{ success: boolean; data?: { found: boolean; version: string | null; supported: boolean; minMajor: number }; error?: string }>;
    /** MISSING_PLUGIN_ID · CANCELED · NOT_A_KICAD_FILE · TOO_MANY_PROJECTS · STORE_UNREADABLE · STORE_WRITE_FAILED */
    declareProject(req: { pluginId: string }): Promise<{ success: boolean; data?: KicadProjectDTO; error?: string }>;
    projects(req: { pluginId: string }): Promise<{ success: boolean; data?: { projects: KicadProjectDTO[] }; error?: string }>;
    forgetProject(req: { pluginId: string; projectId: string }): Promise<{ success: boolean; data?: { projectId: string }; error?: string }>;
    /** UNKNOWN_PROJECT · PROJECT_GONE · SOURCES_TOO_LARGE */
    readSources(req: { pluginId: string; projectId: string }): Promise<{
      success: boolean;
      data?: { sources: Array<{ name: string; text: string }>; rootSchematic: string | null } | { bytes: number; max: number };
      error?: string;
    }>;
    /** MISSING_PLUGIN_ID · STORE_UNREADABLE · KICAD_OUTPUT_TOO_LARGE · UNKNOWN_JOB · BUSY · UNKNOWN_PROJECT · KICAD_NOT_FOUND · KICAD_TOO_OLD · NO_BOARD · NO_SCHEMATIC · KICAD_TIMEOUT · KICAD_FILE_UNREADABLE · KICAD_FAILED · REPORT_UNREADABLE · POSITIONS_UNREADABLE · NOTHING_PLOTTED · NOTHING_WRITTEN */
    run(req: { pluginId: string; projectId: string; job: string; fabricator?: string; side?: string }): Promise<{
      success: boolean;
      data?: unknown;
      error?: string;
    }>;
    /** NOTHING_TO_SHOW */
    reveal(req: { pluginId: string; projectId: string; job: string }): Promise<{ success: boolean; data?: { shown: string }; error?: string }>;
  };
  /**
   * The `git:read` door (doc 140 §7): the history of repositories the human
   * declared in a native folder dialog, per cartridge, named by id. Never a
   * path, never file contents.
   */
  git: {
    /** CANCELED · NOT_A_REPO · GIT_NOT_FOUND · GIT_TIMEOUT · TOO_MANY_REPOS · STORE_UNREADABLE · STORE_WRITE_FAILED */
    declareRepo(req: { pluginId: string }): Promise<{
      success: boolean;
      data?: { id: string; name: string; addedAt: string; missing: boolean };
      error?: string;
    }>;
    repos(req: { pluginId: string }): Promise<{
      success: boolean;
      data?: { repos: Array<{ id: string; name: string; addedAt: string; missing: boolean }> };
      error?: string;
    }>;
    forgetRepo(req: { pluginId: string; repoId: string }): Promise<{ success: boolean; data?: { repoId: string }; error?: string }>;
    /** UNKNOWN_REPO · REPO_GONE · GIT_NOT_FOUND · GIT_TIMEOUT · GIT_OUTPUT_TOO_LARGE · GIT_FAILED · STORE_UNREADABLE */
    log(req: { pluginId: string; repoId: string; limit?: number; skip?: number; allBranches?: boolean }): Promise<{
      success: boolean;
      data?: {
        commits: Array<{
          sha: string; at: number; author: string; parents: number; subject: string;
          type: string | null; scope: string | null; files: string[];
        }>;
        /** Null when git could not count them — never the length of this page. */
        total: number | null;
        skip: number;
        hasMore: boolean;
      };
      error?: string;
    }>;
  };
  /** Dev desktop preview door (doc 131 lot 0b): an agent's open/reload request, answered by the board. */
  devPreview: {
    onRequest(callback: (req: unknown) => void): () => void;
    done(answer: unknown): void;
  };
  /** Data widgets (doc 130): main reads the declared folder a spec names. */
  dataWidget: {
    read(spec: unknown): Promise<import('../../../shared/types/widgets/dataWidget/dataWidgetRead').DataWidgetReadResult>;
    inspect(req: { root?: string; sub?: string }): Promise<import('../../../shared/types/widgets/dataWidget/dataWidgetRead').DataWidgetInspectResult>;
    placeSpecs(specs: unknown[]): Promise<{ success: true; data: { specs: unknown[] } } | { success: false; error: string; allowed?: string[] }>;
    /** Pushed after the human pressed « Place » on a proposal card. Returns the unsubscribe. */
    onPlace(callback: (specs: unknown[]) => void): () => void;
  };
  /** GitHub Watch (doc 193). Founders only: anyone else gets FOUNDERS_REQUIRED. Rows are computed in main. */
  githubWatch: {
    snapshot(): Promise<{ success: boolean; data?: GithubWatchSnapshot; error?: string }>;
    /** Run the readers now (all when `volets` is absent). */
    checkNow(opts?: { volets?: Array<'participation' | 'inbound' | 'repos' | 'follow'> }): Promise<{
      success: boolean;
      data?: { ran: string[]; skipped: string | null; snapshot: GithubWatchSnapshot };
      error?: string;
    }>;
    /** One PR or issue in full (text, last voices, added lines), read on a click and cached 10 min. */
    detail(ref: { repo: string; number: number }): Promise<{ success: boolean; data?: GithubWatchDetail; error?: string }>;
    /** Replace the follow list; what is neither a login nor `owner/repo` comes back in `refused`. */
    setFollows(input: { creators?: string[]; projects?: string[] }): Promise<{
      success: boolean;
      data?: { follows: { creators: string[]; projects: string[] }; refused: string[] };
      error?: string;
    }>;
  };
  watch: {
    register(req: {
      cartridgeId: string;
      targets: WatchTargetSpec[];
      intervalMin?: number;
      notify?: boolean;
    }): Promise<{ success: boolean; data?: { targets: number; intervalMin: number }; error?: string }>;
    unregister(req: { cartridgeId: string }): Promise<{ success: boolean; data?: { registered: false }; error?: string }>;
    status(req: { cartridgeId: string }): Promise<{ success: boolean; data?: WatchStatus; error?: string }>;
    inbox(req: { cartridgeId: string }): Promise<{ success: boolean; data?: { items: WatchInboxItem[] }; error?: string }>;
    clearInbox(req: { cartridgeId: string; ids?: string[] }): Promise<{ success: boolean; data?: { remaining: number }; error?: string }>;
    /** Run a pass now instead of waiting for the cadence. */
    checkNow(req: { cartridgeId: string }): Promise<{ success: boolean; data?: { found: number; error: string | null }; error?: string }>;
    /** Fires when the user clicks a watch notification. Returns an unsubscribe. */
    onActivate(cb: (payload: { cartridgeId: string }) => void): () => void;
  };
  /** herdr, the agent multiplexer (doc 133 lot 1b): a pinned copy the app installs. */
  /** Local OSV mirrors for MnemoVulns (doc 135), one per ecosystem (npm when absent). Download and update return at once; poll the status. */
  vulns: {
    mirrorStatus(ecosystem?: string): Promise<{ success: boolean; data?: OsvMirrorState; error?: string }>;
    /** Read from the server before the gesture; `bytes: null` when it does not say. */
    mirrorDumpSize(ecosystem?: string): Promise<{ success: boolean; data?: { bytes: number | null; lastModified: string | null }; error?: string }>;
    mirrorDownload(ecosystem?: string): Promise<{ success: boolean; data?: OsvMirrorState; error?: string }>;
    mirrorUpdate(ecosystem?: string): Promise<{ success: boolean; data?: OsvMirrorState; error?: string }>;
    mirrorCancel(ecosystem?: string): Promise<{ success: boolean; data?: { cancelled: boolean }; error?: string }>;
    /** The records naming any of `names`, and the date the mirror is true for. */
    mirrorQuery(names: string[], ecosystem?: string): Promise<{ success: boolean; data?: { asOf: string; records: unknown[] }; error?: string }>;
  };
  /** Trademark registries for MnemoMarks (doc 135 §7). The key is sealed in main and never comes back. */
  marks: {
    keyState(registry: string): Promise<{ success: boolean; data?: MarksKeyState; error?: string }>;
    keySet(registry: string, key: string): Promise<{ success: boolean; data?: MarksKeyState; error?: string }>;
    keyClear(registry: string): Promise<{ success: boolean; data?: MarksKeyState; error?: string }>;
    /** One authenticated call: the key's verdict and the registry's listing of its bulk files. */
    verify(registry: string): Promise<{ success: boolean; data?: MarksVerifyResult; error?: string }>;
    /** An office's register on this computer (IP Australia first). Download returns at once; poll the status. */
    mirrorStatus(registry: string): Promise<{ success: boolean; data?: MarksRegisterState; error?: string }>;
    /** Read from the archive BEFORE the gesture: the bytes a download would fetch. */
    mirrorPlan(registry: string): Promise<{ success: boolean; data?: { bytes: number; bytesPartial: boolean; archiveBytes: number | null; lastModified: string | null; dataDate: string | null }; error?: string }>;
    mirrorDownload(registry: string): Promise<{ success: boolean; data?: MarksRegisterState; error?: string }>;
    mirrorCancel(registry: string): Promise<{ success: boolean; data?: { cancelled: boolean }; error?: string }>;
    /** Deletes one office's register from the disk; refused while it downloads or a search reads it. */
    mirrorRemove(registry: string): Promise<{ success: boolean; data?: MarksRegisterState; error?: string }>;
    /** A list of names against every register on this computer; `missing` names the ones not installed. */
    search(names: string[]): Promise<{ success: boolean; data?: { registers: { registry: string; asOf: string; dataDate: string | null; results: unknown[] }[]; missing: string[]; failed: { registry: string; error: string }[] }; error?: string }>;
  };
  /** The local model served to external agents (Nod) through the brain proxy (doc 266). Mirrors `LocalAgentsStatus`. */
  localAgents: {
    /** Never carries the key. `cannotAct`: why a model cannot run agent tools, null when it can. */
    status(): Promise<{ success: boolean; data?: LocalAgentsStatusView; error?: string }>;
    /** The local-agents key, on an explicit click. DISABLED while the section is off. */
    revealKey(): Promise<{ success: boolean; data?: { key: string }; error?: string }>;
    /** INVALID_MODEL for a malformed id. Starts or stops the proxy server as needed. */
    setConfig(req: { enabled?: boolean; model?: string | null }): Promise<{ success: boolean; data?: LocalAgentsStatusView; error?: string }>;
  };
  /** The person's corrections to the local brain (ipc/correctionHandlers). Every call answers with the whole journal, newest first. */
  corrections: {
    list(): Promise<{ success: boolean; data?: CorrectionsStateView; error?: string }>;
    /** INVALID_RULE / INVALID_EXAMPLE for malformed input, EMPTY_RULE when nothing is left of the rule, RULE_TOO_LONG past maxRuleChars. */
    add(req: { rule: string; rejected?: string; corrected?: string }): Promise<{ success: boolean; data?: CorrectionsStateView; error?: string }>;
    /** NOT_FOUND for an unknown id. */
    setActive(req: { id: string; active: boolean }): Promise<{ success: boolean; data?: CorrectionsStateView; error?: string }>;
    /** NOT_FOUND for an unknown id. */
    remove(req: { id: string }): Promise<{ success: boolean; data?: CorrectionsStateView; error?: string }>;
  };
  /** The remote agents door (doc 167): an agent that runs elsewhere reaches the memory through OAuth. Mirrors `RemoteAgentsStatus`. */
  remoteAgents: {
    status(): Promise<{ success: boolean; data?: RemoteAgentsStatusView; error?: string }>;
    /** Opens the tunnel, then the door. Fails with a TUNNEL_* code the page explains,
     *  or WRITE_VAULT_PROTECTED / ALREADY_STARTING / DOOR_BUNDLE_MISSING / MEMORY_SERVER_MISSING. */
    enable(): Promise<{ success: boolean; data?: RemoteAgentsStatusView; error?: string }>;
    disable(): Promise<{ success: boolean; data?: RemoteAgentsStatusView; error?: string }>;
    /** Drops a connected agent and every token it holds. */
    revokeClient(clientId: string): Promise<{ success: boolean; error?: string }>;
    /** The vaults this machine can hand to the door. A MAXIMUM vault is never in it. */
    vaults(): Promise<{ success: boolean; data?: { vaults: Array<{ token: string; name: string }> }; error?: string }>;
    /** Saves a new choice; a running door gets it at once. Refused with VAULT_NOT_OFFERED:<token> / UNKNOWN_GROUP:<g>. */
    setConfig(patch: {
      writeVault?: string;
      readVaults?: string[];
      groups?: string[];
      consentMode?: 'global' | 'perAgent';
      /** One agent's own setting (doc 167 §12), or `reset: true` to follow the default again. */
      agent?: { clientId: string; groups: string[]; readVaults: string[] } | { clientId: string; reset: true };
      /** Reopen the door (and connect Tailscale) when the app starts (doc 167 §14). */
      openAtStart?: boolean;
      /** Who reaches the door (doc 167 §17): saved at once, applied at the next opening. Refused with UNKNOWN_REACH:<r>. */
      reach?: 'public' | 'tailnet';
    }): Promise<{ success: boolean; data?: RemoteAgentsStatusView; error?: string }>;
    /** Every change of state. Returns an unsubscribe. */
    onChanged(cb: (status: RemoteAgentsStatusView) => void): () => void;
  };
  herdr: {
    /** Fire: returns the initial state; poll `managedInstallStatus`.
     *  Refused at once with ALREADY_RUNNING or UNSUPPORTED_PLATFORM. */
    managedInstall(): Promise<{ success: boolean; data?: HerdrManagedInstallState; error?: string }>;
    managedInstallStatus(): Promise<{ success: boolean; data?: HerdrManagedInstallState; error?: string }>;
    /** Stop the running install. `cancelled: false` = nothing was running. */
    managedInstallCancel(): Promise<{ success: boolean; data?: { cancelled: boolean }; error?: string }>;
    /** What the watcher of the local herdr sees (doc 133 lot 2). Mirrors `WatchStatus`. */
    watchStatus(): Promise<{ success: boolean; error?: string; data?: {
      phase: 'off' | 'no-herdr' | 'server-down' | 'connecting' | 'watching';
      endpoint: string | null;
      agents: number;
      cards: number;
      lastError: string | null;
      since: string | null;
    } }>;
    /** Open herdr in a terminal window. NOT_INSTALLED, BAD_PATH, OPEN_FAILED:<code>. */
    openTerminal(): Promise<{ success: boolean; error?: string }>;
    /** Start an agent (doc 133 lot 3d). UNKNOWN_KIND, NOT_A_FOLDER, HERDR_NOT_RUNNING, or herdr's own code. */
    launch(req: { kind: string; cwd: string }): Promise<{ success: boolean; error?: string; message?: string; data?: { name: string; paneId: string } }>;
  };
  /**
   * Hermes Agent cockpit (doc 80). Mnemosyne OBSERVES the local Hermes
   * Agent install (Nous Research) — status only for now; chat/skills/inbox
   * follow. The inbound arrow (a Hermes agent reading our memory) goes
   * through @mnemosyne_os/mcp, never through these channels.
   */
  hermes: {
    status(): Promise<{
      success: boolean;
      data?: {
        installed: boolean;
        home: string | null;
        /** The install the APP put there (doc 123) — re-installable from the cockpit. */
        managed: boolean;
        apiServer: { enabled: boolean; keyPresent: boolean };
        /** null = not probed (no install, or api_server off). */
        gatewayRunning: boolean | null;
        /** The gateway process the COCKPIT manages (an externally started
         *  gateway shows in gatewayRunning, not here). */
        gatewayProcess: {
          managed: boolean; pid: number | null; startedAt: string | null; lastLine: string | null;
        };
      };
      error?: string;
    }>;
    /** One non-streaming turn against the agent's local api_server.
     *  Errors worth branching on: GATEWAY_NOT_RUNNING, API_SERVER_DISABLED,
     *  NOT_INSTALLED, AUTH_FAILED, TIMEOUT. */
    chat(req: { messages: Array<{ role: string; content: string }>; port?: number }): Promise<{
      success: boolean;
      data?: { reply: string };
      error?: string;
    }>;
    /**
     * Streaming twin of chat(): resolves with the FULL reply once the turn ends,
     * while deltas arrive live on onChatChunk (correlated by `streamId`). Same
     * error taxonomy as chat(), plus ABORTED / STREAM_INTERRUPTED — a mid-stream
     * failure is always an error, never a truncated reply.
     */
    chatStream(req: { messages: Array<{ role: string; content: string }>; port?: number; streamId: string }): Promise<{
      success: boolean;
      data?: { reply: string };
      error?: string;
    }>;
    /** Tear down an in-flight streaming turn (tab closed, Stop). Unknown id = no-op. */
    chatStreamCancel(req: { streamId: string }): Promise<{
      success: boolean; data?: { cancelled: boolean }; error?: string;
    }>;
    /** Subscribe to streaming chat deltas. Filter by `streamId`. Returns an
     *  unsubscribe — call it (useEffect cleanup) to avoid a listener leak. */
    onChatChunk(cb: (p: { streamId: string; delta: string }) => void): () => void;
    /** Read-only shelf of the agent's skills + tap subscriptions. */
    skills(): Promise<{
      success: boolean;
      data?: {
        skills: Array<{
          id: string; category: string | null; name: string | null; description: string | null;
          /** Bundled with Hermes, installed from the hub, or imported by the person. */
          origin: 'bundled' | 'hub' | 'custom';
          /** False when `skills.disabled` names it. */
          enabled: boolean;
          /** Hermes refuses to disable it. */
          essential: boolean;
        }>;
        taps: string[];
        mnemosyneMemoryInstalled: boolean;
        /** The `skills.disabled` list; null when the config carries one the reader cannot read. */
        disabled: string[] | null;
      };
      error?: string;
    }>;
    /** Install a skill through Hermes' own installer: the covenant skill when
     *  no identifier is given, else that identifier (shape-checked; Hermes keeps
     *  quarantine, scan and trust level). Refused with NOT_INSTALLED,
     *  INVALID_IDENTIFIER, ALREADY_INSTALLED, ALREADY_RUNNING, CLI_NOT_FOUND,
     *  NOT_ON_SHELF, INSTALL_FAILED; `lines` = installer output. */
    skillInstall(req?: { identifier?: string }): Promise<{ success: boolean; data?: { lines: string[]; installed?: string | null }; error?: string }>;
    /** Remove a hub-installed or imported skill (a bundled one is BUNDLED: disable it instead). */
    skillUninstall(req: { name: string }): Promise<{ success: boolean; data?: { lines: string[] }; error?: string }>;
    /** Write `skills.disabled` whole; a dated backup sits beside the config. */
    skillsSetDisabled(req: { disabled: string[] }): Promise<{ success: boolean; data?: { backupFile: string }; error?: string }>;
    /** Open the skills folder in the OS file manager. */
    skillsOpenFolder(): Promise<{ success: boolean; data?: { path: string }; error?: string }>;
    /** OS folder picker, then a copy under skills/custom/<name>. */
    skillImport(): Promise<{ success: boolean; data?: { cancelled: boolean; name?: string; dest?: string }; error?: string }>;
    /** The install in flight or the last settled one: clock and live lines for the card. */
    skillInstallStatus(): Promise<{
      success: boolean;
      data?: {
        running: boolean;
        job: { kind: 'install' | 'uninstall'; target: string } | null;
        startedAt: string | null; finishedAt: string | null; lines: string[]; error: string | null; ok: boolean | null;
      };
      error?: string;
    }>;
    /**
     * Provenance inbox (doc 58 semantics): every chronicle the agent wrote
     * through the MCP, across active non-MAXIMUM vaults, plus the legal
     * move targets. Verdicts: reject = forget; move = re-ingest then forget;
     * keep = recorded host-side, the item leaves every screen (doc 203).
     */
    inbox(): Promise<{
      success: boolean;
      data?: {
        items: Array<{
          key: string;
          vaultId: string; vaultName: string; chronicleId: number;
          spineType: string; excerpt: string; createdAt: string; multiPart: boolean;
        }>;
        targets: Array<{ vaultId: string; displayName: string }>;
      };
      error?: string;
    }>;
    inboxReject(req: { vaultId: string; chronicleId: number }): Promise<{
      success: boolean; data?: { forgotten: boolean }; error?: string;
    }>;
    inboxKeep(req: { vaultId: string; chronicleId: number }): Promise<{
      success: boolean; data?: { kept: boolean }; error?: string;
    }>;
    inboxMove(req: { vaultId: string; chronicleId: number; targetVaultId: string }): Promise<{
      success: boolean; data?: { moved: boolean }; error?: string;
    }>;
    /**
     * Brain proxy (doc 81): the loopback OpenAI-compatible endpoint serving
     * Mnemosyne's inference to the local agent. `key` is non-null only when
     * enabled — it exists solely for the cockpit's paste block.
     */
    proxyStatus(): Promise<{
      success: boolean;
      data?: {
        enabled: boolean; port: number; dailyCallCap: number;
        /** Measured tokens (in + out) per UTC day; 0 = paused. Doc 81 guardrail 2b. */
        dailyTokenCap: number;
        /** A local brain's own daily call cap (free calls; 0 = paused). 2026-11-06. */
        dailyLocalCallCap: number;
        running: boolean; callsToday: number;
        /** Tokens the providers reported for today's proxy calls. */
        tokensToday: number;
        /** Today's proxy calls with NO reported usage — not counted, not free. */
        unmeteredCallsToday: number;
        /** Calls a local brain made today, on its own cap. */
        localCallsToday: number;
        /** Whether the configured route executes agent tools natively (doc 81). */
        nativeTools: boolean;
        /** Real credits-route spend TODAY, micro-USD (gate debits). Doctrine:
         *  a floor, not a total — `pricedCalls < sponsoredCalls` ⇒ some calls
         *  had no known cost and are omitted, never counted as 0. */
        spentTodayUsdMicro: number;
        pricedCalls: number;
        sponsoredCalls: number;
        key: string | null;
      };
      error?: string;
    }>;
    /** `brain` (2026-09-23): which engine answers the agent — cheapest (default) / app / cloud:<model> / local:<model>. */
    proxySetConfig(req: { enabled?: boolean; dailyCallCap?: number; dailyTokenCap?: number; dailyLocalCallCap?: number; brain?: { kind: 'cheapest' | 'app' | 'cloud' | 'local'; model?: string } }): Promise<{
      success: boolean;
      data?: {
        enabled: boolean; port: number; dailyCallCap: number; dailyTokenCap: number; dailyLocalCallCap: number;
        running: boolean; callsToday: number; tokensToday: number; unmeteredCallsToday: number; localCallsToday: number;
        /** Whether the configured route executes agent tools natively (doc 81). */
        nativeTools: boolean;
        spentTodayUsdMicro: number;
        pricedCalls: number;
        sponsoredCalls: number;
        key: string | null;
      };
      error?: string;
    }>;
    /** Write the brain block into the local Hermes install's config.yaml
     *  (human's explicit click; timestamped backup written first). */
    proxyApplyConfig(): Promise<{
      success: boolean; data?: { backupFile: string }; error?: string;
    }>;
    /** Route Hermes' auxiliary tasks (vision, web summaries, compression,
     *  titles, session search) to the brain proxy (`provider: "main"`). */
    proxyApplyAux(): Promise<{
      success: boolean; data?: { backupFile: string }; error?: string;
    }>;
    /** Local SearXNG liveness + whether Hermes' .env already routes to it. */
    searchStatus(): Promise<{
      success: boolean; data?: { answering: boolean; routed: boolean }; error?: string;
    }>;
    /** Route Hermes' web search to Mnemosyne's SearXNG (.env, backup first).
     *  Errors name the exact obstacle: DOCKER_NOT_INSTALLED /
     *  DOCKER_NOT_RUNNING / SEARXNG_NOT_SET_UP / ENGINE_STARTING. */
    searchApply(): Promise<{
      success: boolean; data?: { backupFile: string }; error?: string;
    }>;
    /** The agent's USER.md profile (memories/USER.md). charLimit is Hermes'
     *  own injection budget — the write clamps to it. */
    profileGet(): Promise<{
      success: boolean; data?: { content: string | null; charLimit: number }; error?: string;
    }>;
    profileSet(req: { content: string }): Promise<{
      success: boolean; data?: { backupFile: string | null }; error?: string;
    }>;
    /** Spawn a gateway as a child of Mnemosyne (dies with the app).
     *  profile '' / omitted = the default agent. Refuses when the default
     *  api_server already answers (ALREADY_RUNNING). */
    /** `locale` = the cockpit's language, for the voice of spoken replies (doc 123). */
    gatewayStart(req?: { profile?: string; locale?: string }): Promise<{ success: boolean; data?: { pid: number }; error?: string }>;
    gatewayStop(req?: { profile?: string }): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }>;
    /** The standing « start the gateway when Mnemosyne OS launches » choice. Off unless set. */
    autoStartGet(): Promise<{ success: boolean; data?: { enabled: boolean }; error?: string }>;
    /** Store the choice; `locale` is kept for the voice a managed install writes at boot. */
    autoStartSet(req: { enabled: boolean; locale?: string }): Promise<{ success: boolean; data?: { enabled: boolean }; error?: string }>;
    /** The profile's gateway log ring (oldest first) — survives the process. */
    gatewayLogs(req?: { profile?: string }): Promise<{ success: boolean; data?: { lines: string[] }; error?: string }>;
    /** The agent army: default agent + every Hermes profile, each with its
     *  own env facts and whether the cockpit manages its gateway. */
    agentProfiles(): Promise<{
      success: boolean;
      data?: {
        profiles: Array<{
          name: string; telegramTokenPresent: boolean; apiServerPort: number | null;
          gatewayManaged: boolean; lastLine: string | null;
        }>;
      };
      error?: string;
    }>;
    /** Shell out to `hermes profile create <name>` (their managed layer). */
    agentProfileCreate(req: { name: string }): Promise<{
      success: boolean; data?: { created: string }; error?: string;
    }>;
    /** Per-profile Telegram keys — one bot token per profile, by Telegram law. */
    agentProfileTelegram(req: { profile: string; token?: string; allowedUsers?: string }): Promise<{
      success: boolean; data?: { backupFile: string | null }; error?: string;
    }>;
    /** Messaging-platform census (prefix heuristic on .env; telegram exact). */
    channels(): Promise<{
      success: boolean;
      data?: {
        channels: Array<{ id: string; configured: boolean; tokenPresent?: boolean; allowedUsers?: string }>;
      };
      error?: string;
    }>;
    /** Write the Telegram bot token / allowed user ids into .env (backup first). */
    channelSetTelegram(req: { token?: string; allowedUsers?: string }): Promise<{
      success: boolean; data?: { backupFile: string | null }; error?: string;
    }>;
    /** Data connectors of the install (Apify, Moli OS): linked or not, never a key. */
    connectors(): Promise<{
      success: boolean;
      data?: {
        apify: { tokenPresent: boolean; serverPresent: boolean; serverHosted: boolean; skillPresent: boolean };
        /** `address` is read back from `mcp_servers.moli.url`; null when absent or hand-written. */
        moli: { present: boolean; address: string | null };
      };
      error?: string;
    }>;
    /** Link Apify with the person's key, or unlink it with `null` (backup first). */
    connectorSetApify(req: { token: string | null }): Promise<{
      success: boolean; data?: { backupFiles: string[] }; error?: string;
    }>;
    /** What answers at a Moli OS address (GET /api/health). Errors are malformed
     *  addresses only (MOLI_ADDRESS_*); "refused" is a verdict, not an error. */
    connectorMoliProbe(req: { address: string }): Promise<{
      success: boolean;
      data?: {
        address: string;
        probe:
          | { verdict: 'moli'; version?: string; devices?: number; protectedRooms?: string[]; protectUnassigned?: boolean }
          | { verdict: 'refused' }
          | { verdict: 'noAnswer' }
          | { verdict: 'unreachable'; code: string }
          | { verdict: 'hostRefused' }
          | { verdict: 'notMoli'; status?: number };
      };
      error?: string;
    }>;
    /** Write `mcp_servers.moli` for an IP address, or drop it with `null` (backup first). */
    connectorSetMoli(req: { address: string | null }): Promise<{
      success: boolean; data?: { address: string | null; backupFiles: string[] }; error?: string;
    }>;
    /** Per-platform toolsets of the install (config.yaml platform_toolsets). */
    toolsets(): Promise<{
      success: boolean;
      data?: { platforms: Record<string, string[]>; available: string[] };
      error?: string;
    }>;
    toolsetsSet(req: { platforms: Record<string, string[]> }): Promise<{
      success: boolean; data?: { backupFile: string }; error?: string;
    }>;
    /** Current security posture of the install (approvals mode, tirith,
     *  toolsets shape) matched against the three one-click presets. */
    securityPosture(): Promise<{
      success: boolean;
      data?: {
        preset: 'fortress' | 'balanced' | 'yolo' | 'custom';
        approvalsMode: 'manual' | 'smart' | 'off';
        tirithFailOpen: boolean;
        terminalOnMessaging: boolean;
        dailyCallCap: number;
        dailyTokenCap: number;
      };
      error?: string;
    }>;
    /** Write a security preset on BOTH sides of the bridge: Hermes'
     *  config.yaml (toolsets, approvals.mode, security.tirith_*) and the
     *  brain proxy's daily call AND token caps. Human's explicit click; backup first. */
    applyPreset(req: { preset: 'fortress' | 'balanced' | 'yolo' }): Promise<{
      success: boolean; data?: { backupFile: string; proxyCap: number; proxyTokenCap: number }; error?: string;
    }>;
    /** Run `hermes update` as a child of Infinity (repairs the embedded
     *  runtime — e.g. the vulnerable SQLite the gateway warns about). Fire:
     *  returns the initial state; poll `updateStatus`. Human's click.
     *  exitCode: 0 = success, null while running, negative = spawn/timeout. */
    update(): Promise<{
      success: boolean;
      data?: { running: boolean; startedAt: string | null; exitCode: number | null; output: string[] };
      error?: string;
    }>;
    /** Poll the running/last update: running flag, exit code, captured output. */
    updateStatus(): Promise<{
      success: boolean;
      data?: { running: boolean; startedAt: string | null; exitCode: number | null; output: string[] };
      error?: string;
    }>;
    /** Install the PINNED Hermes release under the app's own runtime dir
     *  (doc 123 §4 lot 0): managed Python, verified tarball, venv, config.
     *  Fire: returns the initial state; poll `managedInstallStatus`.
     *  Refused with ALREADY_INSTALLED (unless `force`), ALREADY_RUNNING,
     *  GATEWAY_RUNNING. `pct` is null when nothing measured it. */
    managedInstall(req?: { force?: boolean; locale?: string }): Promise<{
      success: boolean; data?: HermesManagedInstallState; error?: string;
    }>;
    /** Which voice answers on a messaging channel, and whether the voice chosen in
     *  Settings › Voice can (doc 123, 2026-09-23). `route` is what config.yaml says. */
    voiceRoute(): Promise<{ success: boolean; error?: string; data?: {
      route: 'edge' | 'app' | 'other' | null;
      ours: boolean;
      appAvailable: boolean;
      reason: string | null;
      chosen: string | null;
      /** The cloud service the reply text is sent to on the app route, or null (stays on this machine). */
      cloud?: 'elevenlabs' | null;
    } }>;
    voiceRouteSet(req: { route: 'edge' | 'app'; locale?: string }): Promise<{ success: boolean; error?: string; data?: unknown }>;
    managedInstallStatus(): Promise<{ success: boolean; data?: HermesManagedInstallState; error?: string }>;
    /** Stop the running install. `cancelled: false` = nothing was running. */
    managedInstallCancel(): Promise<{ success: boolean; data?: { cancelled: boolean }; error?: string }>;
    /** Tasks with approval (doc 123 lot 1): `POST /v1/runs`, followed in main.
     *  Refused with NOT_INSTALLED, GATEWAY_NOT_RUNNING, AUTH_FAILED, EMPTY_INPUT.
     *  `memory: true` (orb + chat): the run starts with what memory returns for `input`. */
    runStart(req: { input: string; memory?: boolean }): Promise<{ success: boolean; data?: HermesRunView; error?: string }>;
    runList(): Promise<{ success: boolean; data?: { runs: HermesRunView[] }; error?: string }>;
    /** Answer the pending approval with one of the choices the gateway offered.
     *  NOT_PENDING / CHOICE_NOT_OFFERED / approval_not_pending (the gateway's word). */
    runApprove(req: { runId: string; choice: 'once' | 'session' | 'always' | 'deny' }): Promise<{
      success: boolean; data?: HermesRunView; error?: string;
    }>;
    runStop(req: { runId: string }): Promise<{ success: boolean; data?: HermesRunView; error?: string }>;
    /** Nightly watches (Hermes cron jobs) with their runs priced, the search
     *  engine, whether Telegram can carry a report, and the keep-awake state. */
    watchesList(): Promise<{ success: boolean; error?: string; data?: {
      watches: HermesWatchView[];
      search: HermesSearchEngineStatus;
      telegram: boolean;
      gatewayRunning: boolean;
      keepAwake: { enabled: boolean; holding: boolean };
    } }>;
    /** INVALID_INPUT / INVALID_ID / NOT_FOUND / TELEGRAM_NOT_READY / VENV_NOT_FOUND / BRIDGE_FAILED. */
    watchesAct(req: HermesWatchAct): Promise<{ success: boolean; error?: string; data?: { holding: boolean } }>;
    /** One report's text, the latest by default. NO_REPORT when none yet. */
    watchReport(req: { id: string; file?: string }): Promise<{ success: boolean; error?: string; data?: {
      file: string; at: string; text: string; truncated: boolean;
    } }>;
    /** Put the free engine (ddgs) in the venv. VENV_NOT_FOUND / UV_NOT_FOUND / INSTALL_FAILED. */
    searchFreeInstall(): Promise<{ success: boolean; error?: string; data?: { search: HermesSearchEngineStatus } }>;
    /** Write (or with null, remove) the Brave Search key. INVALID_BRAVE_KEY. */
    searchSetBrave(req: { key: string | null }): Promise<{ success: boolean; error?: string; data?: { search: HermesSearchEngineStatus } }>;
  };
  credits: {
    /** Cached 30 s in main per (gate, wallet); `fresh` asks the gate now. */
    status(opts?: { fresh?: boolean }): Promise<{ success: boolean; data?: CreditBalanceInfo; error?: string }>;
    /**
     * Every balance main read from the gate, failures included. Main owns the
     * cadence (one read per 5 min, after a spend, on focus): screens subscribe
     * here instead of polling `status`. Returns the unsubscribe.
     */
    onBalanceChanged(cb: (answer: { success: boolean; data?: CreditBalanceInfo; error?: string }) => void): () => void;
    /**
     * This wallet's own metered trail, as the GATE recorded it. These are the only
     * authoritative amounts for sponsored calls — the gate meters and debits, the
     * desktop journal only knows the shape of the call.
     *
     * `capped: true` because the trail is a bounded readout: the rows can total
     * less than `usedUsdMicro`, and saying so is what keeps the gap from reading
     * as an accounting error.
     */
    usage(): Promise<{
      success: boolean;
      error?: string;
      data?: {
        entries: Array<{ at: string; model: string; inputTokens: number; outputTokens: number; costUsdMicro: number }>;
        usedUsdMicro: number;
        capped: boolean;
      };
    }>;
    /**
     * Credit packs the gate will sell right now. `enabled: false` means the rail
     * is off (not configured, offline, or no wallet) — the UI keeps its tile in
     * the "soon" state. Each URL is built in main and opened as-is.
     */
    purchaseOptions(): Promise<{ success: boolean; data?: CreditPurchaseOptions; error?: string }>;
    /**
     * The gate's public price list: per-million-token prices AS BILLED, per
     * provider with its company and country. Cached 5 min in main; an error
     * means "prices unavailable", never a stale figure shown as current.
     */
    prices(opts?: { fresh?: boolean }): Promise<{ success: boolean; data?: CreditPriceList; error?: string }>;
    /** The person's choice of providers. `accepted: null` = never chose (the founder's default applies). */
    doorsGet(): Promise<{ success: boolean; data?: { accepted: string[] | null }; error?: string }>;
    doorsSet(accepted: string[] | null): Promise<{ success: boolean; data?: { accepted: string[] | null }; error?: string }>;
    /**
     * `cooldown` = one ask per 24 h, already spent. `retryAfterMs` is what is
     * left to wait; the gate enforces the same cap server-side.
     */
    request(input?: { note?: string }): Promise<{ success: boolean; data?: { status: 'sent' | 'queued' | 'cooldown'; created?: boolean; retryAfterMs?: number }; error?: string }>;
    requestStatus(): Promise<{ success: boolean; data?: { status: 'idle' | 'queued' | 'cooldown'; queuedAt?: string; retryAfterMs?: number }; error?: string }>;
  };
  /** Spine Studio — governed taxonomy (natures → sub-spines) + acronym lens. */
  spineStudio: {
    tree(): Promise<{ success: boolean; data?: SpineTreeNode[]; error?: string }>;
    addSubspine(input: { id: string; parentId: string; label: string; color?: string; icon?: string; origin?: 'user' | 'llm' }): Promise<{ success: boolean; data?: SpineTreeNode[]; error?: string }>;
    setColor(id: string, color: string): Promise<{ success: boolean; error?: string }>;
    /** Errors: NAME_INVALID, NAME_TAKEN (`detail`: the label of the taxon that holds the name). */
    setLabel(id: string, label: string): Promise<{ success: boolean; error?: string; detail?: string }>;
    removeSubspine(id: string): Promise<{ success: boolean; data?: SpineTreeNode[]; error?: string }>;
    /** The glossary kept up to date in main; `progress` says how many vaults are fully read. */
    acronyms(): Promise<{ success: boolean; data?: SpineAcronymScreen; error?: string }>;
    /** Rejects (true) or restores (false) one exact definition. */
    setAcronymRejected(acronym: string, expansion: string, rejected: boolean): Promise<{ success: boolean; error?: string }>;
    proposals(): Promise<{ success: boolean; data?: SpineProposal[]; error?: string }>;
    approveProposal(id: string): Promise<{ success: boolean; data?: { tree: SpineTreeNode[]; pending: SpineProposal[] }; error?: string }>;
    dismissProposal(id: string): Promise<{ success: boolean; data?: { pending: SpineProposal[] }; error?: string }>;
    /** LLM spine classifier job (Spine Sense) — batched, preemptible, resumable. */
    llmScanStart(opts: { vault: string; batchSize?: number; limit?: number }): Promise<{ success: boolean; error?: string }>;
    llmScanStatus(): Promise<{ success: boolean; data?: SpineLlmScanSnapshot | null; error?: string }>;
    llmScanStop(): Promise<{ success: boolean; error?: string }>;
  };
  /** Topic studio (doc 161) — what a note is ABOUT: preview, correct, apply, undo. */
  spineTopics: {
    preview(opts: { vaultId: string; filter?: 'unsorted' | 'all'; limit?: number; offset?: number; draft?: Record<string, string> }): Promise<{ success: boolean; data?: SpineTopicPreview; error?: string }>;
    create(input: { label: string }): Promise<{ success: boolean; data?: SpineTopicDTO & { existed?: boolean }; error?: string }>;
    apply(opts: { vaultId: string; assignments?: Array<{ filePath: string; topic: string }>; rules?: Array<{ kind: 'tag' | 'folder' | 'property'; match: string; topic: string }>; dryRun?: boolean }): Promise<{ success: boolean; data?: { runId: string; moved: number; files: number }; error?: string }>;
    undo(opts: { vaultId: string; runId?: string; op?: 'list' | 'undo' }): Promise<{ success: boolean; data?: { restored?: number; rules?: number; pins?: number; reapplied?: number; reread?: number; pendingReread?: number; runs?: SpineTopicRunDTO[] }; error?: string }>;
    rules(opts: { vaultId: string; op: 'list' | 'count' | 'remove' | 'signals' | 'offer' | 'answer'; kind?: 'tag' | 'folder' | 'property'; match?: string; key?: string; answer?: 'dismissed' }): Promise<{ success: boolean; data?: { rules?: SpineTopicRuleDTO[]; files?: number; match?: string; reapplied?: number; reread?: number; pendingReread?: number; key?: string } & Partial<SpineTopicSignals>; error?: string }>;
    askModel(opts: { vaultId: string; op: 'estimate' | 'run' | 'stop'; filePaths?: string[] }): Promise<{ success: boolean; data?: { calls?: number; notes?: number; topics?: number; verdicts?: Record<string, string | null>; failedCalls?: number; unanswered?: number; stopped?: boolean; stopping?: boolean; lastError?: string }; error?: string }>;
    /** What agents proposed (doc 161 §14): `list` (pruned and counted) or `dismiss` by id. Never applies one. */
    proposals(opts: { vaultId: string; op: 'list' | 'dismiss'; ids?: number[] }): Promise<{ success: boolean; data?: Partial<SpineTopicAgentState> & { dismissed?: number }; error?: string }>;
    /** An agent's proposals changed in some vault: an open studio reloads. Returns the unsubscribe. */
    onProposalsChanged(cb: (info: { vaultId: string }) => void): () => void;
    /** Every mounted vault counted (doc 161 §15): notes / sorted per vault, use per topic, the archive offer. */
    census(opts?: { fresh?: boolean }): Promise<{ success: boolean; data?: SpineTopicCensus; error?: string }>;
    /** Archive the model's empty topics (re-checked on a fresh count), or restore a batch / some ids. Never deletes. */
    archive(opts: { op: 'archive' | 'restore'; ids?: string[]; batch?: string }): Promise<{ success: boolean; data?: { batch?: string; archived?: number; skipped?: number; unread?: number; restored?: number }; error?: string }>;
  };
  /** Night translation (doc 195): a local model fills the proposals queue, a human applies it. */
  i18nNight: {
    getState(): Promise<{ success: boolean; data?: I18nNightState; error?: string }>;
    setConfig(patch: Partial<I18nNightConfig>): Promise<{ success: boolean; data?: I18nNightConfig; error?: string }>;
    /** `trial` defaults to true: one language, `trialSize` strings. A refusal comes back as `error` (a gate reason). */
    run(opts?: { trial?: boolean }): Promise<{ success: boolean; data?: { started: boolean }; error?: string }>;
    stop(): Promise<{ success: boolean; data?: { stopping: boolean }; error?: string }>;
    proposals(q?: { lang?: string; check?: 'pass' | 'flag'; decision?: I18nNightDecision; offset?: number; limit?: number }): Promise<{ success: boolean; data?: { total: number; items: I18nNightProposal[] }; error?: string }>;
    spotCheck(q?: { n?: number; seed?: number; lang?: string }): Promise<{ success: boolean; data?: { seed: number; items: I18nNightProposal[] }; error?: string }>;
    decide(decisions: Array<{ lang: string; key: string; decision: Exclude<I18nNightDecision, 'pending'>; fixedText?: string }>): Promise<{ success: boolean; data?: { done: string[]; refused: Array<{ id: string; why: string }> }; error?: string }>;
    apply(): Promise<{ success: boolean; data?: { files: string[]; applied: number; kept: number; refused: string[] }; error?: string }>;
  };
  /** Nocturnal spine sorter — preemptible night LLM that proposes emergent sub-spines. */
  nocturnal: {
    getConfig(): Promise<{ success: boolean; data?: NocturnalConfig; error?: string }>;
    setConfig(patch: Partial<NocturnalConfig>): Promise<{ success: boolean; data?: NocturnalConfig; error?: string }>;
    /**
     * `pending` is null when no proposals store exists yet — nobody counted (D10).
     * `chatRoute` is where the chat answers from now (null = config unreadable);
     * `progress` is the naming loop of the pass in flight, null when none.
     */
    status(): Promise<{ success: boolean; data?: {
      enabled: boolean; lastRunAt: string | null; busy: boolean; pending: number | null;
      progress: { asked: number; total: number } | null; stopping: boolean; chatRoute: NocturnalChatRoute | null;
    }; error?: string }>;
    /**
     * A manual pass. On a paid chat road the first call sends NOTHING and answers
     * `reason: 'confirm'` with the call count; passing that `confirm.id` back sends
     * exactly those calls. `cost` is set on a paid road once calls have left.
     */
    runNow(opts?: { confirm?: string }): Promise<{ success: boolean; data?: {
      added: number; reason: string; pending: number | null;
      clusters?: number; named?: number;
      confirm?: { id: string; calls: number; protectedKept: number; route: NocturnalChatRoute };
      /** `usd: null` = nothing could be priced (draw `—`, never 0); `floor` = some calls unpriced (`≥`). */
      cost?: { calls: number; usd: number | null; floor: boolean };
    }; error?: string }>;
    /** Stops the pass in flight; the groups named before it keep their names. */
    stop(): Promise<{ success: boolean; data?: { stopped: boolean }; error?: string }>;
  };
  /**
   * The retrieval journal and the retrieval-only probe (main/ipc/retrievalHandlers).
   * Declared here since E24 (2026-09-05): the preload had exposed it for months
   * while two settings pages each retyped it locally.
   */
  /** The voice chosen in Settings › Voice, mirrored for the assistant (doc 123). Write-only. */
  voicePrefs: {
    set(prefs: {
      family?: 'system' | 'elevenlabs' | 'local';
      localEngine?: string;
      localVoice?: string;
      companionVoice?: boolean;
      language?: string;
      speed?: number;
      lexicon?: Record<string, string>;
      /** The ElevenLabs voice id picked in Settings › Voice (never the key). */
      elevenVoiceId?: string;
      elevenModel?: 'eleven_multilingual_v2' | 'eleven_flash_v2_5';
    }): Promise<{ success: boolean; error?: string; data?: unknown }>;
  };
  /** The consent journal (doc 184 §8): the dated proof of each « I accept », in ~/.mnemosyne/consents.json. Append-only. */
  consent: {
    /** Appends one acceptance. `INVALID_CONSENT`: out of shape; `JOURNAL_UNREADABLE`: the journal on disk is kept, nothing written. */
    record(entry: {
      kind: 'orb';
      version: number;
      /** ISO 8601, the moment « I accept » was pressed. */
      acceptedAt: string;
      lang: string;
      /** The text exactly as shown. */
      text: string;
    }): Promise<{ success: boolean; error?: string; data?: { count: number } }>;
    /** Every acceptance on record, oldest first. */
    list(): Promise<{ success: boolean; error?: string; data?: { entries: Array<{
      kind: 'orb'; version: number; acceptedAt: string; lang: string; text: string; recordedAt: string;
    }> } }>;
  };
  retrieval: {
    /** Recent retrieval entries, newest first (optional limit). */
    getLog(limit?: number): Promise<{ success: boolean; error?: string; data?: { entries: RetrievalLogEntry[] } }>;
    /** Clear the journal (explicit, user-initiated). Returns how many were removed. */
    clearLog(): Promise<{ success: boolean; error?: string; data?: { removed: number } }>;
    /** Retrieval with full sources and no generation — powers the tuning comparator. */
    query(req: {
      query: string;
      vaultId?: string;
      topK?: number;
      queryMode?: 'HYBRID' | 'UNIFIED';
      rerank?: { lambda?: number };
      recencyBias?: boolean;
    }): Promise<{ success: boolean; error?: string; data?: RetrievalQueryResult }>;
    /**
     * Mirror the human's retrieval settings where MAIN can read them.
     *
     * One direction only, and on purpose: localStorage stays the source, this
     * is the copy the surfaces main drives (the capture browser's Ask panel)
     * read. `data` is what was WRITTEN after main's guard, which may be less
     * than what was sent.
     * ⚠ Mirrors `main/ipc/retrievalPrefsHandlers.ts`; the two are hand-copied.
     */
    setPrefs(prefs: MirroredRetrievalPrefs): Promise<{ success: boolean; error?: string; data?: MirroredRetrievalPrefs }>;
  };
  /** Hands a web/mail link to the OS browser. Answers whether it went: the
   *  protocol allowlist (urlGuard) can refuse it, and the OS can have no
   *  browser to give it to — a caller with a button needs to know which. */
  openExternal(url: string): Promise<{ success: boolean; error?: string }>;
  getGlobalConfig(): Promise<Record<string, unknown>>;
}

declare global {
  /** Snapshot of the LLM spine classifier job (spine:llmScan:status). */
  interface SpineLlmScanSnapshot {
    running: boolean;
    vault: string;
    stats: {
      scanned: number;
      total: number;
      updated: number;
      createdSubspines: string[];
      failedBatches: number;
      /**
       * Rows this run left in the unsorted bucket. Counted over the BATCH, so
       * it covers both an unusable verdict AND a row the model never answered
       * for — `updated + refused + declared` equals `scanned`.
       */
      refused: number;
      /** The first few refusal reasons, verbatim — never a silent count. */
      refusedExamples: string[];
      /** Left in the bucket unread by the model: their file's topic is declared (doc 161 §13). */
      declared: number;
    };
    error: string | null;
    startedAt: string;
    finishedAt: string | null;
  }

  /** Night translation (doc 195) — mirrors main/i18nNight (nightGate, nightPass, proposals). */
  interface I18nNightConfig {
    enabled: boolean; localesDir: string; langs: string[]; localModelId: string;
    startHour: number; endHour: number; minIdleMinutes: number; trialSize: number; selfCheck: boolean;
  }
  type I18nNightDecision = 'pending' | 'accepted' | 'rejected' | 'fixed' | 'keep';
  interface I18nNightProposal {
    lang: string; key: string; source: string; sourceHash: string; text: string;
    reason: 'missing' | 'copy' | 'stale'; check: 'pass' | 'flag'; rules: string[];
    selfCheck?: { same: boolean; why?: string }; decision: I18nNightDecision; decidedBy?: 'human' | 'agent';
    fixedText?: string; at: string; appliedAt?: string;
  }
  interface I18nNightLangReport {
    work: number; asked: number; proposed: number; flagged: number; failed: number; batches: number;
    unreadableBatches: number; selfCheckDisagree: number; selfCheckUnread: number; producedChars?: number; error?: string;
  }
  interface I18nNightReport {
    startedAt: string; finishedAt: string; trial: boolean; manual: boolean; bedtime?: true; model: string; route: 'local';
    contextSize: number | null; stoppedBy: string | null; firstPass: boolean;
    langs: Record<string, I18nNightLangReport>;
    failures: Array<{ lang: string; key: string; why: string }>; failuresDropped: number;
  }
  interface I18nNightTally {
    lang: string; pass: number; flag: number; pending: number; accepted: number; fixed: number;
    rejected: number; keep: number; applied: number;
  }
  interface I18nNightState {
    config: I18nNightConfig; running: boolean;
    progress: { lang: string; batch: number; batches: number; proposed: number; failed: number } | null;
    report: I18nNightReport | null; tally: I18nNightTally[]; interrupted: boolean; model: string | null;
    /** Estimated tokens the last pass spared the agents (doc 195 §6.3); null = not counted. */
    savedTokens: number | null;
  }

  /** A pending sub-spine proposal from the nocturnal sorter. */
  interface SpineProposal {
    id: string;
    suggestedId: string;
    label: string;
    parentNature: string;
    memberRefs: string[];
    size: number;
    status: 'pending' | 'approved' | 'dismissed';
    model: string;
    createdAt: string;
  }

  /** Nocturnal sorter configuration. */
  /** Where the chat answers from (main's `AskRoute`): who would pay for a call. */
  type NocturnalChatRoute =
    | { kind: 'local' }
    | { kind: 'sponsored'; model: string; tier: 'lite' | 'deep'; hybrid: boolean }
    | { kind: 'byok'; provider: string; model: string; hybrid: boolean }
    | { kind: 'selfhosted'; hybrid: boolean };

  interface NocturnalConfig {
    enabled: boolean;
    model: string;
    /** Which model names the groups on "Run now". The automatic night pass is always local. */
    runNowRoute?: 'night' | 'chat';
    startHour: number;
    endHour: number;
    minIdleMinutes: number;
    maxMemUsedRatio: number;
    maxProposalsPerRun: number;
    outlierThreshold: number;
    minClusterSize: number;
  }
}

declare global {
  /** A spine taxon (nature or sub-spine) as returned by the Spine Studio. */
  interface SpineTaxonDTO {
    id: string;
    parentId: string | null;
    label: string;
    pack: 'core' | 'dev' | 'research' | 'social' | string;
    kind: 'nature' | 'subspine';
    color: string;
    icon: string;
    origin: 'system' | 'user' | 'llm';
  }

  /** A nature with its sub-spines nested — the Spine Studio tree shape. */
  interface SpineTreeNode extends SpineTaxonDTO {
    subspines: SpineTaxonDTO[];
  }

  /** A place the studio files a note (doc 161): one of the person's topics, or a
   *  built-in sub-spine (`origin: 'system'`, offered since 2026-10-21). */
  interface SpineTopicDTO {
    id: string;
    label: string;
    color: string;
    origin: string;
  }

  /** One vault's line on the topic dashboard: note files, and how many carry a topic. */
  interface SpineTopicVaultLine { vaultId: string; name: string; isApp: boolean; notes: number; sorted: number; unsorted: number }

  /** `spine:topics:census` — counted in every vault read; an unread vault is listed, never a zero. */
  interface SpineTopicCensus {
    vaults: SpineTopicVaultLine[];
    unread: Array<{ vaultId: string; name: string; reason: string }>;
    /** The model's topics nothing refers to in any vault read. */
    candidates: Array<{ id: string; label: string }>;
    archived: Array<{ id: string; label: string; origin: string; archivedAt: string }>;
    at: string;
  }

  /** Where a declared topic came from. */
  type SpineTopicSource = 'pin' | 'frontmatter' | 'property' | 'tag' | 'folder';

  /** One note of the topic studio. */
  interface SpineTopicCard {
    fileKey: string;
    filePath: string;
    title: string;
    excerpt: string;
    chronicleIds: number[];
    current: string;
    tags: string[];
    folders: string[];
    declared: { spine: string; source: SpineTopicSource; match?: string } | null;
    draft: string | null;
    /** `strong` needs a clear margin AND >= 10 examples on both the winner and the runner-up (doc 161 §15.2). */
    proposal: { topic: string; strength: 'strong' | 'weak'; score: number; examples: number } | null;
    /** A document memory holds only through its pictures (doc 161 §16.2): how many. Its excerpt is empty. */
    pictures?: number;
  }

  /** One pending proposal an agent left in the studio (doc 161 §14). */
  interface SpineTopicAgentProposal {
    id: number;
    kind: 'file' | 'rule' | 'topic';
    fileKey: string | null;
    filePath: string | null;
    ruleKind: 'tag' | 'folder' | 'property' | null;
    match: string | null;
    /** A topic id: an existing topic, or the one `topicLabel` would create. */
    topic: string;
    /** Set while the topic does not exist yet. */
    topicLabel: string | null;
    /** The name the agent gave itself — self-declared. */
    agent: string | null;
    /** The app it came through, as the host registered it. */
    source: string | null;
    why: string | null;
    createdAt: string;
  }

  interface SpineTopicAgentState {
    proposals: SpineTopicAgentProposal[];
    /** Pruned by this read: file gone, topic deleted, or the person decided meanwhile. */
    pruned: { missingFile: number; unknownTopic: number; settled: number };
  }

  interface SpineTopicPreview {
    cards: SpineTopicCard[];
    totalFiles: number;
    matchingFiles: number;
    examplesByTopic: Record<string, number>;
    dim: number | null;
    topics: SpineTopicDTO[];
    /** Absent from a host older than doc 161 §14. */
    agent?: SpineTopicAgentState;
  }

  /** One studio act that can still be undone. */
  interface SpineTopicRunDTO {
    runId: string;
    at: string;
    moves: number;
    pins: number;
    rules: number;
    ruleList: Array<{ kind: 'tag' | 'folder' | 'property'; match: string; spineId: string }>;
  }

  interface SpineTopicRuleDTO {
    kind: 'tag' | 'folder' | 'property';
    match: string;
    spineId: string;
    runId: string | null;
    createdAt: string;
  }

  interface SpineTopicSignals {
    tags: Array<{ value: string; files: number }>;
    folders: Array<{ value: string; files: number }>;
    /** Named properties that could sort the notes (doc 213). Absent from a main built before it. */
    properties?: SpinePropertySignal[];
    /** Keys of `properties` the person has not answered yet. */
    pendingProperties?: string[];
    filesRead: number;
    unreadable: number;
  }

  /** A recurring property of a vault: `key`/`value` folded (what a rule matches), `label` as written. */
  interface SpinePropertySignal {
    key: string;
    label: string;
    files: number;
    values: Array<{ value: string; label: string; files: number }>;
  }

  /** One acronym→expansion entry from the acronym lens. */
  interface SpineAcronymEntry {
    acronym: string;
    expansion: string;
    variants: string[];
    /** Chronicles that define the shown expansion. */
    occurrences: number;
    /** Names of the vaults those chronicles live in. */
    vaults: string[];
  }

  /** The acronym glossary as the Spine Studio reads it. */
  interface SpineAcronymScreen {
    entries: SpineAcronymEntry[];
    rejected: Array<{ acronym: string; expansion: string }>;
    progress: { vaults: number; complete: number };
  }
}

// ── Global augmentations ─────────────────────────────────────────────────────

declare global {
  /** Vectorization mode for chat conversations */
  type VectorizationMode = 'live' | 'on-demand' | 'disabled';

  /** Lightweight conversation metadata (returned by conversation:list) */
  interface ConversationMeta {
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    messageCount: number;
    vectorizationMode: VectorizationMode;
    /** Vault target for vectorization (persisted per conversation) */
    targetVaultId?: string;
    /** Optional accent color (CSS color string) for the history list */
    color?: string;
    /** Pinned conversations are sorted to the top of the history list */
    pinned?: boolean;
    /** Mirrors ConversationData.protectedLock so the history list can badge it. */
    protectedLock?: { vaults: string[]; since: string };
    /**
     * Written list, voice timeline or command history — main derives it from
     * the messages at every list (`conversationKind`). Absent means a main
     * older than this renderer, which never split anything: it reads as written.
     */
    kind?: 'text' | 'voice' | 'commands';
  }

  /** Single persisted chat message */
  interface ConversationMessage {
    role: 'user' | 'mnemosyne';
    content: string;
    timestamp: string;
    ragScope?: {
      vaultId?: string;
      /** The full read scope when it was a subset of several vaults. */
      vaultIds?: string[];
      activeVaultIds?: string[];
      /** Scope AUTO: the vaults were picked by the model, not by the human. */
      auto?: boolean;
    };
    altContent?: string;
    /** Said aloud in the canvas voice session, not typed (the chat's voice pill). */
    spoken?: boolean;
    /** A voice-session answer that was an action (an app opened, a window closed…), not a reply of the model. */
    command?: boolean;
    /** A voice-session line said only to keep the talk going (an apology for no answer): left out of memory. */
    aside?: boolean;
    /** [DOC-129] The verified-answer mode's verdict on `content`, kept so it survives a reload. */
    verification?: import('../components/widgets/chat/chatTypes').MessageVerification;
    /** The memory the current tab's answer read. Absent on conversations saved before 2026-10-31. */
    ragSources?: { vault: string; text: string; score?: number; spineType?: string; filePath?: string; sourceRef?: string }[];
    /** Mirrors the renderer's RagSource shape (RagSourcesPanel). */
    altRagSources?: { vault: string; text: string; score?: number; spineType?: string; filePath?: string; sourceRef?: string }[];
    /** [THEIA] Recalled images, METADATA ONLY (thumbDataUrl always null on disk). */
    imageResults?: {
      vault: string; workspaceId: string; chronicleId: number;
      fileName: string; filePath: string | null;
      score: number; width: number; height: number; thumbDataUrl: string | null;
      /** G27: the human layer (category label, user description) — absent on older records. */
      spine?: string | null; spineByHuman?: boolean; description?: string | null;
    }[];
    /** [THEIA] Every above-floor match's source path — the "view all" filmstrip. */
    imageAllPaths?: string[];
    /** A picture the forge drew for this line: path and model, never the bytes. */
    generatedImage?: { path: string; model: string };
    activeTab?: 'current' | 'alt';
    focusedNode?: {
      label: string;
      vaultId: string;
      vaultName: string;
      spineType: string;
      vectorDim: string;
      degree: number;
    };
  }

  /** Full conversation data (returned by conversation:get) */
  /** The assistant's personality — see main/soul/soulProfile.ts. */
  interface SoulConfig {
    enabled: boolean;
    source: 'none' | 'builtin' | 'psyche';
    name: string;
    archetype?: string;
    /** Compiled persona text spliced into the system prompt. */
    personaPrompt: string;
    /** Ready-to-splice persona block, framed main-side. '' when disabled. */
    personaBlock: string;
    importedAt?: string;
    ocean?: { openness: number; conscientiousness: number; extraversion: number; agreeableness: number; neuroticism: number };
  }

  interface ConversationData {
    id: string;
    title: string;
    messages: ConversationMessage[];
    /**
     * Optional on SAVE: the creation date belongs to the file on disk, and the main
     * process keeps whatever is already there. Always present on READ.
     */
    createdAt?: string;
    updatedAt: string;
    vectorizationMode: VectorizationMode;
    /** Vault target for vectorization / memorization (WRITE — persisted per conversation) */
    targetVaultId?: string;
    /** RAG read scope (READ): '' = all active, 'disabled' = off, or a vault id = focus. */
    ragScopeVaultId?: string;
    /**
     * The read scope when it holds SEVERAL vaults. Written alongside
     * `ragScopeVaultId` (which carries the first id), never instead of it.
     */
    ragScopeVaultIds?: string[];
    /** Optional accent color (CSS color string) for the history list */
    color?: string;
    /** Pinned conversations are sorted to the top of the history list */
    pinned?: boolean;
    /**
     * [VAULT-GOV] Protected vaults this conversation has been grounded in.
     *
     * Set the first time an answer here reads a MAXIMUM vault, on ANY route — the
     * local route is precisely the case it exists for, since that is where protected
     * memory legitimately enters a history a later cloud turn will re-read. It does
     * not expire: a cloud turn in a locked conversation is refused, with the same
     * "send anyway" the per-turn guard offers. Cleared only by a human gesture.
     */
    protectedLock?: { vaults: string[]; since: string };
  }

  /** One space of the organisation server (doc 271 §4). `name` is what every surface takes: `ORG:RH`. */
  interface OrgServerSpaceView {
    name: string;
    id: string;
    label: string;
    protection: string;
    chronicles: number | null;
    writable: boolean;
  }

  /** The connection, as `orgServer:status` answers it. Never the token. */
  interface OrgServerStatusView {
    state: 'not-configured' | 'unreadable' | 'unchecked' | 'connected' | 'unreachable' | 'refused' | 'throttled';
    origin: string | null;
    tokenSet: boolean;
    account: { id: string; role: string; mayIngest: boolean } | null;
    spaces: OrgServerSpaceView[];
    checkedAt: number | null;
    error: { code: string; message: string; retryAfterSec: number | null } | null;
  }

  /** One passage returned by the server. */
  interface OrgServerSourceView {
    vault: string;
    file: string | null;
    excerpt: string;
    score: number | null;
  }

  type OrgServerResult<T> =
    | { success: true; data: T }
    | { success: false; error: string; message: string; retryAfterSec: number | null };

  /**
   * The person's own interface as Settings shows it (main/ipc/customInterfaceHandlers).
   * Written out here rather than imported from main: the public interface types
   * must not reach into main (open interface prep, lot 3).
   */
  interface CustomInterfaceViewT {
    enabled: boolean;
    /** `http://localhost:<port>/`, or '' when none was ever given. */
    url: string;
    changedAt: string | null;
    /** False in a dev build, where the Vite server is always the interface. */
    honoured: boolean;
    /** True when the person's interface is the one loaded right now. */
    active: boolean;
  }

  interface Window {
    /** Mnemosyne OS API exposed by the Electron preload (contextBridge) */
    mnemo: MnemoAPI;
  }

  // ── CSS properties Electron ───────────────────────────────────────────────
  namespace React {
    interface CSSProperties {
      /** Draggable region of the Electron window (frameless) */
      WebkitAppRegion?: 'drag' | 'no-drag';
    }
  }
}

export {};
