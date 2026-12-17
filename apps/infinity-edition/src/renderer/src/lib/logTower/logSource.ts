// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * logSource — which part of Mnemosyne wrote a journal line.
 *
 * The journal is one stream of strings (217 000 lines over 2026-11-13..18), and
 * the viewer showed it in arrival order. The 650 duplicate-key warnings of that
 * week read as "the canvas is broken", because the last frame of every stack is
 * SpatialCanvas — when 456 came from the Review window and 194 from the
 * Explorer. This module answers "who", from what the line itself carries.
 *
 * Evidence, most reliable first:
 *
 *   1. the first frame of a stack that sits in a window's own code
 *      (`/components/widgets/review/FilmPage.tsx`). NOT the `XxxWidget` frame:
 *      an entry is cut at 2 000 characters and the outer frames are what goes;
 *   2. an error boundary's label, `[ErrorBoundary] <label> crashed:`, when the
 *      stack names no window — the widget id (CanvasWidgets) or a cartridge's
 *      name. It comes SECOND: a boundary is labelled with whatever its owner
 *      had at hand, a Settings page id (`mail`, `p2p`) or a note's title
 *      (`todo`), and read first it gave those crashes to the wrong window;
 *   3. the `LazyRetry(XxxWidget)` display name, when the cut left it;
 *   4. the leading `[TAG]`: an engine family (`[DOCWATCH]`), the main-side half
 *      of a window (`[EXPLORER-THUMB]`), or a cartridge (`[CARTRIDGE-@a/b]`);
 *   5. the ONE cartridge id a cartridge-host line names.
 *
 * ⛔ What it cannot see, and must never be read as: a cartridge runs in an
 * iframe and its own console reaches nothing (PluginWidget relays no error), so
 * a cartridge with no line here is not a healthy cartridge. And a stack path is
 * a dev-build fact (`localhost:5175/src/…`): a packaged build keeps rules 2, 4
 * and 5. Rule 3 should hold there too (the display name is a string literal),
 * but that was never measured on a packaged build.
 *
 * Pure: no React, no window. The viewer attributes each line ONCE, on arrival.
 *
 * @module lib/logTower/logSource
 */

export type LogSourceKind = 'window' | 'cartridge' | 'engine' | 'tag' | 'unknown';

/** A part of Mnemosyne that writes to the journal and has no window of its own. */
export const ENGINE_FAMILIES = [
  'vault', 'docwatch', 'theia', 'voice', 'models', 'retrieval',
  'cartridges', 'agents', 'system', 'network', 'board', 'shell',
] as const;
export type EngineFamily = (typeof ENGINE_FAMILIES)[number];

export interface LogSource {
  /** Stable key: `window:review`, `cartridge:@scope/name`, `engine:vault`, `tag:LAW`, `unknown`. */
  id: string;
  kind: LogSourceKind;
  /** The widget id, the cartridge id, the family or the raw tag. Empty for `unknown`. */
  ref: string;
}

/** Which side of the bridge produced the line. */
export type LogSide = 'main' | 'renderer';

export interface LogAttribution {
  source: LogSource;
  side: LogSide;
  /** The line without its `[renderer]` marker. */
  body: string;
}

/** What the caller knows about the installed cartridges, when it knows it. */
export interface AttributionContext {
  /** Installed cartridge ids. Without it, only the two house scopes are trusted. */
  cartridgeIds?: ReadonlySet<string>;
  /** Lower-cased display or widget name → cartridge id (an error boundary's label). */
  cartridgeNames?: ReadonlyMap<string, string>;
}

export const UNKNOWN_SOURCE: LogSource = { id: 'unknown', kind: 'unknown', ref: '' };

function windowSource(id: string): LogSource {
  return { id: `window:${id}`, kind: 'window', ref: id };
}
function cartridgeSource(id: string): LogSource {
  return { id: `cartridge:${id}`, kind: 'cartridge', ref: id };
}
function engineSource(family: EngineFamily): LogSource {
  return { id: `engine:${family}`, kind: 'engine', ref: family };
}
function tagSource(tag: string): LogSource {
  return { id: `tag:${tag}`, kind: 'tag', ref: tag };
}

/** A source id back into the source it names (`window:review` → the Review window). */
export function sourceFromId(id: string): LogSource {
  const cut = id.indexOf(':');
  if (cut === -1) return UNKNOWN_SOURCE;
  const kind = id.slice(0, cut);
  const ref = id.slice(cut + 1);
  if (kind === 'window') return windowSource(ref);
  if (kind === 'cartridge') return cartridgeSource(ref);
  if (kind === 'tag') return tagSource(ref);
  if (kind === 'engine' && (ENGINE_FAMILIES as readonly string[]).includes(ref)) return engineSource(ref as EngineFamily);
  return UNKNOWN_SOURCE;
}

const RENDERER_MARK = '[renderer] ';

/** The mark errorCapture and errorSnapshot put on an entry they shortened. */
export const CUT_MARK = '[cut here, the entry was longer]';

/**
 * The entry without the line its cut fell in.
 *
 * An entry is cut at 2 000 characters, wherever that lands: the last line is
 * half a path. `…/widgets/DevDia` would be read as the Dev station by its
 * prefix, and half a path names nobody.
 */
function withoutCutLine(body: string): string {
  const mark = body.indexOf(CUT_MARK);
  if (mark === -1) return body;
  const markLine = body.lastIndexOf('\n', mark);
  if (markLine <= 0) return body;
  const cutLine = body.lastIndexOf('\n', markLine - 1);
  return cutLine === -1 ? '' : body.slice(0, cutLine);
}

// ── Rule 2: who owns a file of components/widgets ────────────────────────────

/**
 * A folder of `components/widgets/` → the window it belongs to.
 * `logSource.drift.test.ts` holds this to the folders on disk: a new folder
 * must be given an owner here (or listed in SHARED_WIDGET_FOLDERS).
 */
export const WIDGET_FOLDER_OWNER: Readonly<Record<string, string>> = {
  agenda: 'agenda',
  avatarStudio: 'avatar-studio',
  captures: 'captures',
  chantier: 'chantier',
  chat: 'chat',
  chatimport: 'chat-import',
  codeGraph: 'code-graph',
  dataWidget: 'data-widget',
  dream: 'dream-state',
  dub: 'video-dub',
  energy: 'energy',
  epiphany: 'epiphany-viewer',
  explorer: 'explorer',
  films: 'film-projects',
  mail: 'mail',
  mnemohub: 'mnemohub',
  notes: 'notes',
  orbNotebook: 'orb-notebook',
  p2p: 'p2p',
  recorder: 'recorder',
  review: 'review',
  scamCheck: 'scam-check',
  phonebox: 'phonebox',
  series: 'series',
  studio: 'image-studio',
  todo: 'todo',
  vault: 'vault',
  videoNote: 'videonote',
  wallet: 'wallet',
};

/**
 * Folders whose files belong to no single window: `dev` holds three windows
 * (resolved by file name below); `hermes` and `translator` are the distant
 * views PluginWidget draws for those two cartridges.
 */
export const SHARED_WIDGET_FOLDERS: ReadonlySet<string> = new Set(['dev', 'hermes', 'translator']);

/**
 * A window component → its widget id. Keyed by the name `lazyWithRetry` is
 * given in CanvasWidgets, which is also the file name; the drift test holds
 * every lazy name of that registry to this table.
 */
export const WIDGET_COMPONENT_OWNER: Readonly<Record<string, string>> = {
  ChatWidget: 'chat',
  VaultWidget: 'vault',
  NeuralMapWidget: 'neural',
  EpiphanyWidget: 'epiphany-viewer',
  DreamWidget: 'dream-state',
  ImageStudioWidget: 'image-studio',
  MnemohubWidget: 'mnemohub',
  WalletWidget: 'wallet',
  NotesWidget: 'notes',
  SkillsWidget: 'skills',
  DevLogsWidget: 'dev-logs',
  DevDiagnosticsWidget: 'dev-diagnostics',
  SettingsWidget: 'settings',
  GovernanceWidget: 'governance',
  ImageViewerWidget: 'gallery',
  ImageGalleryWidget: 'gallery',
  ImageEditWidget: 'gallery',
  ExplorerWidget: 'explorer',
  ExplorerNoteWidget: 'explorer',
  MediaViewerWidget: 'explorer',
  AvatarStudioWidget: 'avatar-studio',
  ReviewWidget: 'review',
  FilmProjectsWidget: 'film-projects',
  EncodeQueueWidget: 'encode-queue',
  VideoNoteWidget: 'videonote',
  DubWidget: 'video-dub',
  EnergyWidget: 'energy',
  ScamCheckWidget: 'scam-check',
  PhoneBoxWidget: 'phonebox',
  OrbNotebookWidget: 'orb-notebook',
  SeriesWidget: 'series',
  CapturesWidget: 'captures',
  CodeGraphWidget: 'code-graph',
  DetachedNoteWidget: 'notes',
  NoteReaderWidget: 'notes',
  AgendaWidget: 'agenda',
  AgendaDayWidget: 'agenda',
  RecorderWidget: 'recorder',
  MailWidget: 'mail',
  ChantierWidget: 'chantier',
  NightTranslateWidget: 'night-translate',
  ChatImportWidget: 'chat-import',
  DevStationWidget: 'dev-station',
  DevStatsWidget: 'dev-station',
  DevPublishedAppsWidget: 'dev-station',
  DevWorkAppsWidget: 'dev-station',
  DevKanbanWidget: 'dev-station',
  DataWidget: 'data-widget',
  P2PWidget: 'p2p',
  FounderMessagesWidget: 'founder-messages',
  TodoWidget: 'todo',
};

/** The cartridge frame of the host: the window is ours, what it shows is not. */
const CARTRIDGE_HOST_COMPONENT = 'PluginWidget';

/**
 * File-name prefixes of `components/widgets/` (top level and `dev/`) that are
 * not window components but belong to one. First match wins, so a prefix that
 * contains another (`DevDiagnostics`, `DevLogs`) sits above it (`Dev`).
 */
const WIDGET_STEM_PREFIX_OWNER: ReadonlyArray<readonly [string, LogSource]> = [
  ['DevDiagnostics', windowSource('dev-diagnostics')],
  ['RacingGauge', windowSource('dev-diagnostics')],
  ['LiveChart', windowSource('dev-diagnostics')],
  ['FounderMessages', windowSource('founder-messages')],
  ['ImageGallery', windowSource('gallery')],
  ['ImageStudio', windowSource('image-studio')],
  ['TheiaImages', windowSource('gallery')],
  ['NotesApp', windowSource('notes')],
  ['Cartridge', engineSource('cartridges')],
  ['DevLogs', windowSource('dev-logs')],
  ['Mnemohub', windowSource('mnemohub')],
  ['Recorder', windowSource('recorder')],
  ['Chantier', windowSource('chantier')],
  ['Plugin', engineSource('cartridges')],
  ['Agenda', windowSource('agenda')],
  ['Skill', windowSource('skills')],
  ['Vault', windowSource('vault')],
  ['Chat', windowSource('chat')],
  ['Dev', windowSource('dev-station')],
];

/**
 * A folder of `components/` → who it is. `null` is shared code (a button, a
 * modal frame): the walk goes on to the next frame instead of blaming it.
 */
const COMPONENT_AREA_OWNER: Readonly<Record<string, LogSource | null>> = {
  canvas: engineSource('board'),
  shell: engineSource('shell'),
  settings: windowSource('settings'),
  chat: windowSource('chat'),
  vault: windowSource('vault'),
  neural: windowSource('neural'),
  mail: windowSource('mail'),
  governance: windowSource('governance'),
  captures: windowSource('captures'),
  ui: null,
  feedback: null,
};

/** Multi-instance windows: `chat-1731…` is a chat. */
const WINDOW_ID_PREFIX: ReadonlyArray<readonly [string, string]> = [
  ['explorernote-', 'explorer'],
  ['mediaview-', 'explorer'],
  ['agendaday-', 'agenda'],
  ['noteview-', 'notes'],
  ['imgedit-', 'gallery'],
  ['images-', 'gallery'],
  ['dataw-', 'data-widget'],
  ['chat-', 'chat'],
  ['note-', 'notes'],
];

const KNOWN_WINDOW_IDS: ReadonlySet<string> = new Set([
  ...Object.values(WIDGET_FOLDER_OWNER),
  ...Object.values(WIDGET_COMPONENT_OWNER),
  'webcapture',
  // A full view above the board (doc 282), opened by its dock icon, not a widget component.
  'my-day',
]);

/** A widget id as a layout row carries it → the window it is an instance of, or null. */
export function windowOfWidgetId(id: string): string | null {
  // An id has no space in it. A note's title has (`chat-gpt vs claude` is not
  // an instance of the chat).
  if (/\s/.test(id)) return null;
  if (KNOWN_WINDOW_IDS.has(id)) return id;
  for (const [prefix, base] of WINDOW_ID_PREFIX) if (id.startsWith(prefix)) return base;
  return null;
}

/** Labels the shell-level boundaries carry, which are not widget ids. */
const BOUNDARY_LABEL_OWNER: Readonly<Record<string, LogSource>> = {
  'spatial canvas': engineSource('board'),
  'sovereign notes': windowSource('notes'),
  // The boundary around the whole app (main.tsx): what it catches crashed
  // outside every window, and the app itself is all there is to name.
  mnemosyne: engineSource('system'),
};

/** This viewer's own files, under the shared `dev/` folder. */
const LOG_VIEWER_FOLDER = 'logTower';

function ownerOfWidgetPath(rest: string): LogSource | null {
  const parts = rest.split('/');
  const file = parts[parts.length - 1] ?? '';
  const stem = file.replace(/\.[a-z]+$/i, '');
  if (parts.length > 1) {
    const folder = parts[0] ?? '';
    if (folder === 'dev' && parts[1] === LOG_VIEWER_FOLDER) return windowSource('dev-logs');
    const owner = WIDGET_FOLDER_OWNER[folder];
    if (owner) return windowSource(owner);
    if (!SHARED_WIDGET_FOLDERS.has(folder)) return null;
    // A shared folder: only the file name can say.
  }
  if (stem === CARTRIDGE_HOST_COMPONENT) return engineSource('cartridges');
  const exact = WIDGET_COMPONENT_OWNER[stem];
  if (exact) return windowSource(exact);
  for (const [prefix, owner] of WIDGET_STEM_PREFIX_OWNER) if (stem.startsWith(prefix)) return owner;
  return null;
}

/**
 * A frame's path under the renderer's `components/`. Vite serves the renderer
 * from its own root, so a dev URL reads `/src/components/…`; a main-side or
 * tool path reads `/src/renderer/src/components/…`.
 */
const COMPONENT_FRAME = /\/src\/(?:renderer\/src\/)?components\/([A-Za-z0-9_-]+)\/([^\s?:)]+)/g;

function ownerFromStack(entry: string): LogSource | null {
  const body = withoutCutLine(entry);
  COMPONENT_FRAME.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = COMPONENT_FRAME.exec(body)) !== null) {
    const area = m[1] ?? '';
    const rest = m[2] ?? '';
    if (area === 'widgets') {
      const owner = ownerOfWidgetPath(rest);
      if (owner) return owner;
      continue;
    }
    const owner = COMPONENT_AREA_OWNER[area];
    if (owner) return owner;
    // `null` (shared) and an area nobody listed: the next frame may know.
  }
  const lazy = /LazyRetry\(([A-Za-z0-9_]+)\)/.exec(body);
  if (lazy) {
    const name = lazy[1] ?? '';
    if (name === CARTRIDGE_HOST_COMPONENT) return engineSource('cartridges');
    const owner = WIDGET_COMPONENT_OWNER[name];
    if (owner) return windowSource(owner);
  }
  return null;
}

// ── Rule 4: the leading tag ──────────────────────────────────────────────────

/**
 * Tags as they were counted in six days of this machine's journal. Keys are
 * UPPER-CASED: the codebase writes `[DOCWATCH]` and `[DocWatch]` for one engine.
 * A tag that is not here is not lost — it becomes its own `tag:` source.
 */
const TAG_OWNER: ReadonlyMap<string, LogSource> = new Map<string, LogSource>([
  // The memory engine
  ...['DEV-VAULT', 'SUB-VAULT', 'LAZY-VAULT', 'PHASE58MIGRATION', 'PHASE-70', 'NEAR-DEDUP',
    'ACRONYMS', 'SOURCE-REG', 'DEFERRED-INDEX', 'SPACE-GUARD', 'DIR-RULES', 'SPINE-STUDIO',
    'SPINE-TOPICS'].map(t => [t, engineSource('vault')] as const),
  ['WATCH', engineSource('docwatch')],
  ['NOCTURNAL', windowSource('dream-state')],
  // Images
  ...['IMG', 'IMAGECREDITS', 'STUDIO', 'STUDIO-EXPORT', 'IMAGE-CARD']
    .map(t => [t, windowSource('image-studio')] as const),
  // Voice
  ...['VOICE', 'VOICE-PREFS', 'VOICE-COMMANDS', 'TTS', 'STT', 'WAKE', 'LISTEN']
    .map(t => [t, engineSource('voice')] as const),
  ...['DUB', 'LIVE-DUB', 'LIVE-END'].map(t => [t, windowSource('video-dub')] as const),
  // Models and inference
  ...['MODELMANAGER', 'NEURAL', 'NEURAL-ENGINE', 'ORCHESTRATOR', 'AGENTORCHESTRATOR',
    'LLAMAENGINE', 'LLAMA-SERVER', 'LOCALGPU', 'INFER-DEBUG', 'TASK-ROUTING', 'ARBITER',
    'CROSS-RERANK', 'ENGINE-UPDATES'].map(t => [t, engineSource('models')] as const),
  // Retrieval
  ...['COGNITION-TRACE', 'JEDI-COUNCIL', 'SITH', 'REBEL-BASE']
    .map(t => [t, engineSource('retrieval')] as const),
  // The cartridge host
  ...['PLUGIN-MANAGER', 'PLUGIN-BRIDGE', 'APP-SANDBOX', 'CARTRIDGE-UPDATES', 'CART-STATE',
    'DEV-LINK', 'SECURITY-GATEWAY'].map(t => [t, engineSource('cartridges')] as const),
  ...['HUB-SECURITY', 'CATALOGCLIENT', 'CATALOG-PUBLISH']
    .map(t => [t, windowSource('mnemohub')] as const),
  // Agents
  ...['REMOTE-AGENTS', 'REST-GW', 'COCKPIT-BRIDGE', 'AGENT-ACTIONS']
    .map(t => [t, engineSource('agents')] as const),
  // The app itself
  ...['BOOT-PROF', 'ADMIN-SESSION', 'FREEZE-WATCHDOG', 'PULSE', 'SYSTEM-IPC', 'MAIN',
    'INFINITY', 'SHUTDOWN', 'WINDOW', 'METRICS', 'SYSTEM-SLEEP', 'HOST-FETCH', 'LOGBUS',
    'AUTO-UPDATE', 'WHATS-NEW'].map(t => [t, engineSource('system')] as const),
  ...['NETWORK', 'TRAFFICSAMPLER'].map(t => [t, engineSource('network')] as const),
  ...['BRAIN', 'CANVAS'].map(t => [t, engineSource('board')] as const),
  // The main-side half of a window
  ...['P2P', 'P2PBRIDGE'].map(t => [t, windowSource('p2p')] as const),
  ...['CALENDAR-IPC', 'CALSRC-IPC', 'AGENDA-GRID'].map(t => [t, windowSource('agenda')] as const),
  ...['MNEMOCREDITS', 'CREDITS'].map(t => [t, windowSource('wallet')] as const),
  ['MAIL', windowSource('mail')],
  ['CAPTURES', windowSource('captures')],
  ['CAPTURE-BROWSER', windowSource('webcapture')],
  ['MY-DAY', windowSource('my-day')],
  ['VIDEONOTE', windowSource('videonote')],
  ['REVIEW-TRANSCRIPT', windowSource('review')],
  ['CROSSCHECK', windowSource('orb-notebook')],
  ['CHAT-OPS', windowSource('chat')],
  // What this viewer says about itself (`[DevLogs] getRecent failed`).
  ['DEVLOGS', windowSource('dev-logs')],
]);

/** Tag FAMILIES, matched by prefix after the exact table. Upper-cased. */
const TAG_PREFIX_OWNER: ReadonlyArray<readonly [string, LogSource]> = [
  ['DOCWATCH', engineSource('docwatch')],
  ['VAULT-', engineSource('vault')],
  ['CONV-', engineSource('vault')],
  ['SEMANTIC DREAM', windowSource('dream-state')],
  ['DEEP-DREAM', windowSource('dream-state')],
  ['DREAM', windowSource('dream-state')],
  ['THEIA', engineSource('theia')],
  ['QWEN3', engineSource('voice')],
  ['XTTS', engineSource('voice')],
  ['WHISPER', engineSource('voice')],
  ['EMBED', engineSource('models')],
  ['RETRIEVAL', engineSource('retrieval')],
  ['RAG', engineSource('retrieval')],
  ['SDK-', engineSource('cartridges')],
  ['HERMES', engineSource('agents')],
  ['EXPLORER-', windowSource('explorer')],
  ['PHONE-CAPTURE', windowSource('captures')],
];

/** Main prints a cartridge's dev-server output under `[CARTRIDGE-<id>]`. */
const CARTRIDGE_TAG = 'CARTRIDGE-@';

/**
 * The first `[TAG]` of a line, or null.
 *
 * Bounded, and it must start with a letter (or the `@` of a cartridge scope):
 * a line that opens on a printed array (`[1,2,3]`) or a clock (`[21:31:33]`)
 * would otherwise mint a new source per line.
 */
export function leadingTag(body: string): string | null {
  const m = /^\[([A-Za-z@][^\]\n]{0,59})\]/.exec(body);
  return m ? (m[1] ?? null) : null;
}

function ownerOfTag(tag: string): LogSource {
  const upper = tag.toUpperCase();
  if (upper.startsWith(CARTRIDGE_TAG)) return cartridgeSource(tag.slice('CARTRIDGE-'.length));
  const exact = TAG_OWNER.get(upper);
  if (exact) return exact;
  for (const [prefix, owner] of TAG_PREFIX_OWNER) if (upper.startsWith(prefix)) return owner;
  return tagSource(tag);
}

// ── Rule 5: the one cartridge a host line names ──────────────────────────────

const PACKAGE_ID = /@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*/gi;
/** Without the installed list, only ids of the two scopes cartridges ship under. */
const HOUSE_SCOPES = ['@mnemosyne-plugins/', '@local/'];

function soleCartridgeIn(body: string, ctx: AttributionContext): string | null {
  const found = new Set<string>();
  for (const id of body.match(PACKAGE_ID) ?? []) {
    const known = ctx.cartridgeIds
      ? ctx.cartridgeIds.has(id)
      : HOUSE_SCOPES.some(scope => id.toLowerCase().startsWith(scope));
    if (known) found.add(id);
  }
  // Two ids is a LIST of cartridges (the voice-command census prints them all),
  // and a list is nobody's line.
  return found.size === 1 ? ([...found][0] ?? null) : null;
}

// ── The attribution ──────────────────────────────────────────────────────────

/**
 * Who wrote this line.
 *
 * Never throws and never returns a guess dressed as a fact: a line that carries
 * no evidence comes back as `unknown`, and a tag nobody mapped as itself.
 */
export function attributeLogText(text: string, ctx: AttributionContext = {}): LogAttribution {
  const fromRenderer = text.startsWith(RENDERER_MARK);
  const side: LogSide = fromRenderer ? 'renderer' : 'main';
  const body = fromRenderer ? text.slice(RENDERER_MARK.length) : text;

  if (fromRenderer) {
    // Only the renderer's stacks name a window's file: a main-side stack is
    // read by its tag, which is why this sits under the side check.
    const fromStack = ownerFromStack(body);
    const crashed = /^\[ErrorBoundary\] (.+?) crashed:/.exec(body);
    if (crashed) {
      // A stack that names a WINDOW speaks before the label. Only a window:
      // a cartridge's frames stop at the host's PluginWidget, which names the
      // cartridge engine, and its label is then the one thing that says which.
      if (fromStack?.kind === 'window') return { source: fromStack, side, body };
      const label = (crashed[1] ?? '').trim();
      const asWindow = windowOfWidgetId(label);
      if (asWindow) return { source: windowSource(asWindow), side, body };
      const lower = label.toLowerCase();
      const cartridge = ctx.cartridgeNames?.get(lower);
      if (cartridge) return { source: cartridgeSource(cartridge), side, body };
      // An engine the stack names (the board, the dock) is still more precise
      // than a boundary that wraps half the app.
      if (fromStack) return { source: fromStack, side, body };
      const named = BOUNDARY_LABEL_OWNER[lower];
      if (named) return { source: named, side, body };
    }
    if (fromStack) return { source: fromStack, side, body };
  }

  const tag = leadingTag(body);
  if (tag === null) return { source: UNKNOWN_SOURCE, side, body };
  // The boundary writes its own tag; past the rules above it names nobody.
  if (tag === 'ErrorBoundary') return { source: UNKNOWN_SOURCE, side, body };

  const owner = ownerOfTag(tag);
  if (owner.kind === 'engine' && owner.ref === 'cartridges') {
    const one = soleCartridgeIn(body, ctx);
    if (one) return { source: cartridgeSource(one), side, body };
  }
  return { source: owner, side, body };
}
