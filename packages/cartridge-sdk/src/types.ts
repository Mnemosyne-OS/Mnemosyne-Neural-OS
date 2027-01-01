/**
 * Public TypeScript interfaces and types for `@mnemosyne_os/cartridge-sdk`.
 */

export interface ModelInferPayload {
  prompt: string;
  systemPrompt?: string;
  model?: string;
  temperature?: number;
  stream?: boolean;
  /** Skip the host's RAG context injection for this call. */
  disableRAG?: boolean;
  /** Scope the host's RAG context to one vault. */
  vaultId?: string;
  /**
   * Scope the RAG context to SEVERAL vaults (a mix). The host runs one query
   * per vault and merges them; capped at 12. Takes precedence over `vaultId`.
   * Omit both to search every ACTIVE vault (federated).
   */
  vaultIds?: string[];
  /**
   * Dedicated text for the retrieval embedding. Pass the user's INTENT here
   * when `prompt` also carries long instructions — embedding the whole prompt
   * drowns the topic and the memory search misses.
   */
  ragQuery?: string;
  /** Cap the generated length. Host defaults are 4096 (cloud) / 2048 (local),
   *  which is short for a full document — raise it deliberately. */
  maxTokens?: number;
  /** Pin this ONE call to a route, whatever the global mode is. */
  forceMode?: 'local' | 'cloud';
  /** Inject a specific Mnemosyne skill ("Compétence") by id or slug (e.g. "pheme-signal-brief"). */
  skillId?: string;
  /** Let the host pick the best enabled skill for this cartridge matching this task description. */
  skillTask?: string;
}

/** Read-only summary of one installed Mnemosyne skill ("Compétence"). */
export interface CartridgeSkillSummary {
  id: string;
  slug: string;
  title: string;
  whenToUse: string;
  scope: 'chat' | 'cartridge' | 'both';
  cartridges: string[];
  category: string;
  enabled: boolean;
  origin: 'builtin' | 'hub' | 'cartridge' | 'user';
  customized?: boolean;
}

/** A dev-linked cartridge folder (`getLinkedDev`). */
export interface LinkedDevCartridge {
  path: string;
  id?: string;
  displayName?: string;
  version?: string;
  valid: boolean;
  error?: string;
}

/** The user's own credit balance, in USD micro-units (1_000_000 = $1). */
export interface CreditBalanceView {
  wallet: string;
  status: 'active' | 'suspended';
  grantedUsdMicro: number;
  usedUsdMicro: number;
}

export interface ModelInferResult {
  success?: boolean;
  /** The generated text — the host may use `text`, `response`, `content` or `answer` depending on engine/path. */
  text?: string;
  response?: string;
  content?: string;
  answer?: string;
  error?: string;
}

/** Declarative vault tile descriptor (doc 58 §4) — the HOST computes the numbers. */
export interface VaultTileDescriptor {
  /** Emoji shown on the tile instead of the generic flask. */
  icon?: string;
  /** Up to 3 metrics; { label, spine } counts that spine's chronicles, { label } counts all. */
  metrics?: { label: string; spine?: string }[];
}

// ── Streaming primitive (request-scoped, correlated by messageId) ───────────────

/**
 * One incremental output channel for {@link MnemoCartridgeSDK.stream}. The host
 * pushes, correlated by the request's `messageId`:
 *   - MNEMO_PLUGIN_CHUNK  → onChunk(text), zero or more, in order
 *   - MNEMO_PLUGIN_DONE   → resolves with the accumulated text (+ terminal data)
 *   - MNEMO_PLUGIN_ERROR  → rejects (an upstream failure NEVER arrives as a
 *                           silent short answer — it is always an error)
 * On abort the SDK posts MNEMO_PLUGIN_CANCEL back so the host stops the upstream
 * work, then rejects. Every path removes the listener and clears the timer.
 */
export interface StreamOptions {
  /** Called for each text chunk, in arrival order. Throwing here is swallowed
   *  so one bad consumer callback cannot break the stream. */
  onChunk?: (text: string) => void;
  /** Cancel from the caller side — tab closed, user pressed Stop. */
  signal?: AbortSignal;
  /** Inactivity bound in ms: reset on every chunk, so a long tool-running turn
   *  that keeps streaming stays alive while a dead bridge still settles. 0 =
   *  no timeout. Defaults to the invoke timeout. */
  timeoutMs?: number;
}

/** Terminal value of a completed stream. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose legacy contract
export interface StreamResult<T = any> {
  /** The concatenation of every chunk delivered. */
  text: string;
  /** Whatever the host attached to MNEMO_PLUGIN_DONE (e.g. `{ reply }`). */
  data?: T;
}

// ── Design bridge — inherit the host shell's look ──────────────────────────────

/**
 * One MNEMO_CONFIG_UPDATE from the host shell. Sent on load and again on every
 * host-side change (theme flip, language change, the user picking a custom
 * accent or panel color in Settings → Appearance).
 */
export interface MnemoHostConfig {
  theme?: 'dark' | 'light';
  lang?: string;
  /**
   * The shell's LIVE design tokens: every CSS custom property of the host
   * theme, COMPUTED — theme values and the user's Appearance overrides already
   * resolved. Keys are the shell's own variable names (`--accent`,
   * `--accent-violet`, `--bg-panel`, `--text-primary`, `--border-subtle`, …),
   * so a cartridge styled with `var(--accent)` renders in the user's accent.
   */
  tokens?: Record<string, string>;
  /**
   * The canvas zoom this cartridge is being painted at, quantised to steps of
   * 0.05. A cartridge cannot measure this on its own: the plane is CSS-scaled
   * around the iframe, so `innerWidth` keeps reporting the full size while the
   * pixels shrink. Use it to render a legible summary when the shell is zoomed
   * out and the normal layout would be unreadable. Absent means "unknown" —
   * render the normal view, never a degraded one on a guess.
   */
  zoom?: number;
  /**
   * The version of this cartridge the host has INSTALLED, read from the
   * installed manifest (doc 142). Show it in a badge. Absent on an older host:
   * fall back to the version your bundle was built with.
   */
  version?: string;
  /**
   * What the host knows about a newer version of THIS cartridge (doc 142). The
   * host asks at most once a day, with the same rules as the Hub: the version
   * is read where an install would take it, from the source recorded at
   * install. Absent = not asked (a dev or linked copy, an older host).
   *
   * 🎭 `unknown` is never « up to date »: draw nothing extra for it.
   */
  update?: MnemoUpdateState;
  /**
   * The name the person gave their assistant at onboarding (« Mnemosyne » by
   * default). Call her by it on a button that summons her (`orb.summon`).
   * Absent on an older host: say « the orb ».
   */
  assistantName?: string;
}

/** The host's answer about a newer version of the cartridge (doc 142 §4.1). */
export type MnemoUpdateState =
  | { state: 'newer'; latestVersion: string; checkedAt: string; critical?: boolean }
  | { state: 'current'; checkedAt: string }
  | { state: 'unknown'; reason: string };

// ── The orb and the room's sound ───────────────────────────────────────────

/** What the host says about the voice assistant (the orb). */
export interface MnemoOrbState {
  /**
   * `true` from the moment the orb's microphone opens until its spoken answer
   * is over (or the orb closes). A cartridge that plays sound should lower it
   * while this is true: the microphone hears the room, and music turns into
   * words nobody said.
   */
  active: boolean;
}

// ── Gestures (doc 106 §32) ─────────────────────────────────────────────────

/** The standard gestures a cartridge may take, declared in its manifest's
 *  `gestures.takes`. The OS gestures (move by the corner, full screen,
 *  close, the pad) are never in this list: a cartridge cannot take them. */
export type MnemoGestureName = 'orbit' | 'pan' | 'depth' | 'zoom' | 'recenter' | 'point' | 'select' | 'next' | 'prev';

/** One gesture step, as the host sends it. Distances are px of the cartridge. */
export type MnemoGesture =
  | { kind: 'orbit'; dx: number; dy: number }
  | { kind: 'pan'; dx: number; dy: number }
  | { kind: 'depth'; factor: number }
  | { kind: 'zoom'; factor: number }
  | { kind: 'recenter' }
  /** Where the index aims in your page, in its px; null when the aim left it. */
  | { kind: 'point'; x: number | null; y: number | null }
  | { kind: 'select'; x: number; y: number }
  | { kind: 'next' }
  | { kind: 'prev' }
  /** A pose the person taught for one of your `gestures.actions`, held. */
  | { kind: 'action'; id: string };

/** One handler per gesture you take. A gesture you did not declare never arrives. */
export type MnemoGestureHandlers = {
  [K in MnemoGesture['kind']]?: (g: Extract<MnemoGesture, { kind: K }>) => void;
};

/**
 * What your cartridge does when an agent calls one of its declared actions
 * (doc 149). The arguments are already checked by the host against the
 * action's schema in `mnemo-plugin.json`. Return the answer (any JSON); throw
 * to refuse — the message goes back to the agent.
 */
export type MnemoAgentHandlers = Record<string, (args: Record<string, unknown>) => unknown>;

export interface MnemoAgentSubscription {
  /** Resolves with the actions the host serves for you; rejects with the reason it refused. */
  ready: Promise<{ actions: string[] }>;
  /** Stop taking calls. Safe to call more than once. */
  off: () => void;
}

export interface MnemoGestureSubscription {
  /** Resolves with the gestures the host will send once it granted them;
   *  rejects with the reason it refused (permission denied, a manifest
   *  without `gestures.takes`, no host). */
  ready: Promise<{ takes: MnemoGestureName[]; actions: string[] }>;
  /** Stop receiving. Safe to call more than once. */
  off: () => void;
}

/** One hand-to-mouth contact (doc 139 §5): when it began (epoch ms) and how
 *  long the hand stayed at the mouth (ms). Nothing else leaves the host. */
export interface MnemoMouthContact {
  at: number;
  ms: number;
}

export interface MnemoMouthSubscription {
  /** Resolves once the host granted it, with whether the camera is on now;
   *  rejects with the reason it refused (no `camera:observe`, denied, no host). */
  ready: Promise<{ camera: boolean }>;
  /** Stop receiving. Safe to call more than once. */
  off: () => void;
}
