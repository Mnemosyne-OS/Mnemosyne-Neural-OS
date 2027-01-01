/**
 * Wire-contract types, RPC parameter builders, and error classes for MnemoWsClient.
 *
 * Extracted from ws-client.ts so the transport class and the protocol types stay
 * small and focused. All symbols are re-exported from ws-client.ts.
 */

export interface AppManifest {
  id:            string;
  name:          string;
  version:       string;
  mnemosyne_sdk: string;
  scopes:        string[];
  vaults:        string[];
  intents:       string[];
  description?:  string;
  author?:       string;
  [key: string]: unknown;
}

export interface MnemoChronicle {
  id:            string;
  spineType:     string;
  content?:      string;
  timestamp:     number | string;
  /**
   * The weighted ranking score. Absent on a row nobody scored, such as a hit of
   * the keyword channel alone (apps built after 2026-10-25; older apps sent 1).
   */
  score?:        number;
  source_app_id: string;
  /**
   * The raw pre-weight cosine (apps built after 2026-10-18). Absent from older apps
   * and from rows the vector channel never scored. Read by the grounding measure.
   */
  cosine?:       number;
  /**
   * Whether the source file still holds what was read (apps built after 2026-09-28). Absent
   * from older apps and from rows with no source file. Read by
   * `freshnessLine`, which validates it: never trust its shape here.
   */
  freshness?:    unknown;
}

export interface QueryResult {
  success:    boolean;
  chronicles: MnemoChronicle[];
  error?:     string;
  _semantic?: {
    wanted: boolean; used: boolean; error?: string; vectorDim?: number; vaultSize?: number;
    /** The embedder was busy: the rows were ranked by their words alone (doc 178 §14.9). */
    embedStall?: boolean;
    /**
     * On a words-only vault: how many served rows the engine would admit into a
     * chat answer, and the verdict per row in rank order. Read untrusted.
     */
    lexicalCoverage?: unknown;
  };
}

export interface AskResult {
  success: boolean;
  answer:  string;
  sources: MnemoChronicle[];
  /** The model that wrote `answer`, when the app says (2026-12-07); absent on older apps. */
  model?:  string;
  error?:  string;
}

export interface QueryOptions {
  limit?:           number;
  vault?:           string;
  semantic?:        boolean;
  spineTypeFilter?: string[];
}

/** `sdk.ask` runs a model after the retrieval: it gets a longer wait than the 30 s default. */
export const ASK_TIMEOUT_MS = 60_000;

/**
 * The params of `sdk.query`, shared by the client and the `mnemo` CLI
 * (packages/cli), so the two never send a different search.
 */
export function queryParams(appId: string, text: string, opts: QueryOptions): Record<string, unknown> {
  const params: Record<string, unknown> = {
    appId,
    text,
    vault:    opts.vault    ?? 'DEV',
    limit:    opts.limit    ?? 10,
    semantic: opts.semantic ?? true,
  };
  // Only send when set — server treats absence as "no filter".
  if (opts.spineTypeFilter && opts.spineTypeFilter.length > 0) {
    params['spineTypeFilter'] = opts.spineTypeFilter;
  }
  return params;
}

/** The params of `sdk.ask`: the question travels as `text`, like a query's. */
export function askParams(appId: string, question: string, opts: { vault?: string } = {}): Record<string, unknown> {
  return { appId, text: question, vault: opts.vault ?? 'DEV' };
}

export interface VaultInfo {
  id:              string;
  name?:           string;
  state?:          string;
  chronicleCount?: number;
  // Governance metadata (present when the OS could read the vault manifest).
  type?:               string;
  description?:        string;
  protection?:         string;   // 'NORMAL' | 'MAXIMUM'
  mixableWith?:        string[]; // ['*'] = open, [] = isolated
  visibleInNeuralMap?: boolean;
}

export interface VaultsListResult {
  success: boolean;
  vaults?: VaultInfo[];
  error?:  string;
}

export interface IngestPayload {
  content:   string;
  spineType: string;
  vault:     string;
}

export interface IngestResult {
  success:      boolean;
  chronicleId?: string;
  error?:       string;
}

export interface ForgetResult {
  success:    boolean;
  deletedId?: string;
  error?:     string;
}

export interface GitCommit {
  hash:    string;
  author:  string;
  ts:      number;
  message: string;
  type:    string;
}

export interface GitLogResult {
  success: boolean;
  commits: GitCommit[];
  error?:  string;
}

// ── Read-only introspection (SDK v1.4) ────────────────────────────────────────

export interface DreamBridgeEndpoint {
  chronicleId: number;
  spineType:   string;
  vault:       string;
  excerpt?:    string;
  /** How the side was found (app 2.0.x+, doc 193); absent on an older app. */
  state?:      'resolved' | 'inferred' | 'ambiguous' | 'missing';
  vaultLabel?: string | null;
  candidates?: number;
}

export interface DreamBridge {
  id:        number;
  sessionId: string | null;
  scannedAt: string;
  /** Composite Dream Bridge Score (prime-aware) — higher = stronger connection. */
  dbs:       number;
  cosine:    number;
  from:      DreamBridgeEndpoint;
  to:        DreamBridgeEndpoint;
  // One entry per pair since app 2.0.x (doc 193); all absent on an older app.
  key?:        string;
  resolution?: 'resolved' | 'inferred' | 'unresolved';
  sightings?:  number;
  firstSeen?:  string;
  status?:     'new' | 'seen' | 'kept' | 'pinned' | 'dismissed';
  nearCopy?:   boolean;
  crossVault?: boolean;
  ledgers?:    string[];
}

export interface DreamBridgesResult {
  success: boolean;
  bridges: DreamBridge[];
  error?:  string;
  total?:  number;
  unresolvedHidden?: number;
}

export interface SpineAssignmentEntry {
  chronicleId: number;
  spineType:   string;
  createdAt:   string;
  excerpt?:    string;
}

export interface SpineTaxonNode {
  id:        string;
  label:     string;
  kind:      string;
  pack:      string;
  color?:    string;
  icon?:     string;
  origin:    string;
  children?: SpineTaxonNode[];
}

export interface SpineAssignmentsResult {
  success:     boolean;
  vault:       string;
  assignments: SpineAssignmentEntry[];
  counts:      Array<{ spineType: string; count: number }>;
  total:       number;
  /** Chronicles with no embedding yet (invisible to semantic retrieval). */
  unvectorized?: number;
  taxonomy?:   SpineTaxonNode[];
  error?:      string;
}

/**
 * A backend WAS there, on the socket, and it refused us.
 *
 * This is not a nicety, it is the difference between two opposite actions.
 * `connect()` used to throw the same shape whether nothing was listening on
 * 7799 or the Mnemosyne OS app answered and denied the registration (the human
 * clicked Deny on the consent dialog, or revoked this app in Settings). The MCP
 * treats "connect failed" as "no backend" and spawns the headless daemon —
 * which grants a token to any manifest, prompts nobody, and then HOLDS 7799 for
 * the rest of the session, so the app sitting right there can no longer serve
 * agents at all. A refusal answered by starting a process with no gate is the
 * revocation undoing itself.
 *
 * Carries the server's own message so the agent reads the real cause.
 */
export class BackendRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackendRefusedError';
  }
}

// ── Voice rendering (SDK v1.6) ────────────────────────────────────────────────

export interface VoiceCloneInfo {
  name:      string;
  /** Playing time of the reference clip. Null when the WAV could not be read —
   *  which is NOT the same fact as a zero-second clip. */
  seconds:   number | null;
  isDefault: boolean;
  /** 'REFERENCE_TOO_SHORT' | 'NOT_MONO' | 'UNREADABLE_WAV', or null. */
  warning:   string | null;
}

export interface VoiceEnginesResult {
  success:  boolean;
  engines?: Array<{ id: string; installed: boolean; clones: boolean }>;
  clones?:  VoiceCloneInfo[];
  piperVoices?:    string[];
  outputDir?:      string;
  maxScriptChars?: number;
  error?:   string;
}

export interface VoiceJob {
  id:    string;
  state: 'rendering' | 'done' | 'failed' | 'cancelled';
  engine: string;
  language: string;
  clone: string | null;
  cloneWarning: string | null;
  segments: number;
  segmentsDone: number;
  /** Absolute path — present only once the file is written. */
  path: string | null;
  seconds: number | null;
  bytes: number | null;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  realtimeFactor: number | null;
  etaSeconds: number | null;
}

export interface VoiceJobResult {
  success: boolean;
  job?:    VoiceJob;
  jobs?:   VoiceJob[];
  stopped?: boolean;
  error?:  string;
}

/** One line of a scene (doc 262), as the host reports it. */
export interface VoiceSceneLine {
  index:      number;
  speaker:    number;
  text:       string;
  /** Stage directions removed from this line, never spoken. */
  directions: string[];
  clone:      string;
  path:       string | null;
  seconds:    number | null;
  takes:      number;
}

export interface VoiceScene {
  id:     string;
  state:  'rendering' | 'done' | 'failed' | 'cancelled';
  engine: string;
  language: string;
  /** Folder holding the line files, scene.json and scene.wav. */
  dir:    string;
  lines:  VoiceSceneLine[];
  linesDone: number;
  path:   string | null;
  seconds: number | null;
  directionsRemoved: number;
  startedAt:  string;
  finishedAt: string | null;
  error:  string | null;
}

export interface VoiceSceneResult {
  success: boolean;
  scene?:  VoiceScene;
  scenes?: VoiceScene[];
  stopped?: boolean;
  error?:  string;
}
