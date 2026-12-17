// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dockConfig.ts — Types and defaults for the NavBar dock launcher
 *
 * The dock is organized as an ordered list of entries:
 *   - Pinned items: shown directly in the bar
 *   - Folders: collapsed into a 2×2 icon grid, expand on click
 *
 * Persisted in localStorage under key 'mnemo:dock-config'.
 *
 * @module lib/dockConfig
 */

// ── Types ────────────────────────────────────────────────────────────────────

/** A single launchable item (widget or plugin widget) */
export interface DockItem {
  id: string;            // widget ID (e.g. 'chat', 'dev-mcp', 'plugin-xxx-yyy')
  icon: string;          // emoji or unicode glyph (fallback when iconUrl is unset)
  iconUrl?: string;      // embedded cartridge icon (data-URI); rendered as <img>, wins over `icon`
  label: string;         // display name
  type: 'builtin' | 'plugin';
  pluginId?: string;     // for plugin items: the original MnemoHub ID (e.g. '@mnemosyne-plugins/translator')
  launchMode?: 'widget' | 'standalone' | 'both';  // how the USER chose to launch (builtin items always use 'widget')
  appTarget?: 'widget' | 'standalone' | 'both';   // what the app SUPPORTS (from its manifest at pin time) — 'both' unlocks the launch-mode switcher
  iconKey?: string;      // optional user override (a FOLDER_ICON key) — wins over the pack mapping
  iconColor?: string;    // optional user colour override (hex) — tints the rendered icon
}

/** A folder that groups multiple items (Android-style) */
export interface DockFolder {
  id: string;            // folder slug (e.g. 'dev', 'cartridges')
  name: string;          // display name
  icon?: string;         // custom emoji/glyph for the folder button
  iconColor?: string;    // optional user colour override (hex) for the folder icon
  items: DockItem[];     // widgets in this folder
}

/** A single entry in the dock — either a pinned item or a folder */
export type DockEntry =
  | { kind: 'item'; item: DockItem }
  | { kind: 'folder'; folder: DockFolder };

/** Complete dock configuration */
export interface DockConfig {
  entries: DockEntry[];
  version: number;       // schema version for future migrations
  /**
   * Builtin ids that have ever been auto-seeded into this config. A seeded id
   * that is absent from `entries` means the USER removed it — never re-insert
   * it. (The old per-widget "ensure present" migrations ran on every load and
   * resurrected removed icons.) New builtins ship by adding a SEEDED_BUILTINS
   * row: configs whose ledger lacks the id get it inserted exactly once.
   */
  seededIds?: string[];
}

// ── Catalogue of all known built-in widgets ─────────────────────────────────

/**
 * Everything the dock can offer. The right-click "add a widget" menu is exactly
 * this list minus what is already docked, so an id removed here disappears from
 * the app's reachable surface.
 *
 * Five entries were retired on 2026-08-14, after an audit of what they actually
 * rendered:
 *   - `dev-mcp` ("MCP Monitor") claimed to show the MCP server and rendered
 *     vault.memoryStats() — no server state anywhere. It sized vaults with
 *     `chronicleCount * 768 * 4` when the real byte count was missing (a guess
 *     shown as a measurement, and wrong for any embedder that is not 768-dim),
 *     and printed an unknown state as a green "ACTIVE".
 *   - `dev-vaults` rendered the SAME call with a hardcoded "ACTIVE" badge — the
 *     fourth rendering of a list the Vault widget and Settings › Vaults already
 *     show.
 *   - `dev-visiox` ("Visiox SDK") listed installed cartridges, which is
 *     MnemoHub's job, with a fabricated `v1.0.0` for any plugin without a
 *     version and a hardcoded "Type: React Widget".
 *   - `infinity-dev` ("Dashboard"/"DEV CONSOLE") was a launcher for those
 *     widgets — a job the dock itself already does — with a permanently green
 *     status LED and `CPU: 0% | MEM: 0%` whenever the metrics read failed.
 *   - `dev-docs` was de-listed on the same pass: real content, but carrying its
 *     own FR/EN table instead of useI18n (2 languages out of 7) and hardcoded
 *     package names and ports that drift from the docs in the repo.
 *
 * The pruning in loadDockConfig is what makes this safe for docks that had one
 * pinned — see the note there.
 */
export const ALL_BUILTIN_ITEMS: DockItem[] = [
  { id: 'chat',            icon: '◎', label: 'Chat',         type: 'builtin' },
  { id: 'vault',           icon: '⬡', label: 'Vault',        type: 'builtin' },
  { id: 'p2p',             icon: '⇄', label: 'Synaptic P2P', type: 'builtin' },
  { id: 'notes',           icon: '✎', label: 'Notes',        type: 'builtin', launchMode: 'both' },
  // [doc 282] The briefing in full, as a view above the board (it opens on its own once a day).
  // ⛔ Not « My Day » in two words: a label word weighs three keywords, and « my » is in
  // half the sentences said to the orb (« open my notes »). One word, like VideoNote.
  { id: 'my-day',          icon: '🌅', label: 'MyDay',        type: 'builtin' },
  { id: 'todo',            icon: '📋', label: 'Todo Backlog', type: 'builtin' },
  { id: 'agenda',          icon: '📅', label: 'Agenda',       type: 'builtin' },
  { id: 'mail',            icon: '✉', label: 'Mail',          type: 'builtin' },
  { id: 'recorder',        icon: '🎙️', label: 'Recorder',     type: 'builtin' },
  { id: 'neural',          icon: '◈', label: 'Neural Map',   type: 'builtin' },
  { id: 'gallery',         icon: '▣', label: 'Gallery',      type: 'builtin' },
  { id: 'explorer',        icon: '🗂', label: 'Explorer',     type: 'builtin' },
  { id: 'avatar-studio',   icon: '◉', label: 'Avatar Studio', type: 'builtin' },
  { id: 'review',          icon: '▶', label: 'Review',        type: 'builtin' },
  { id: 'film-projects',   icon: '🎞', label: 'Scenario',      type: 'builtin' },
  { id: 'encode-queue',    icon: '⏳', label: 'Encoding',      type: 'builtin' },
  // [doc 245 §14.1] The same name in the seven languages, like a product name.
  { id: 'videonote',       icon: '🎬', label: 'VideoNote',     type: 'builtin' },
  { id: 'video-dub',       icon: '🗣', label: 'Dubbing',       type: 'builtin' },
  { id: 'energy',          icon: '🔋', label: 'Energy',        type: 'builtin' },
  // ⛔ Not « check » in the label: a label word weighs three keywords, and « check » is an
  // everyday verb (« check it », « check this ») that other windows must keep.
  { id: 'scam-check',      icon: '⚠', label: 'Anti-scam',     type: 'builtin' },
  { id: 'phonebox',        icon: '📱', label: 'PhoneBox',      type: 'builtin' },
  // ⛔ Not « notebook » in the label: a label word weighs three keywords, and « Open the
  // notebook » opened this window instead of Notes (doc 207 cold review, 2026-11-07).
  // Nor « orb »: « Open the orb » opened it.
  { id: 'orb-notebook',    icon: '🎯', label: 'Crosscheck labels', type: 'builtin' },
  { id: 'series',          icon: '🖼', label: 'Slides',        type: 'builtin' },
  { id: 'captures',        icon: '📸', label: 'Captures',      type: 'builtin' },
  { id: 'image-studio',    icon: '✦', label: 'Image Studio', type: 'builtin' },
  { id: 'webcapture',      icon: '⊛', label: 'Web Capture',  type: 'builtin' },
  { id: 'chat-import',     icon: '💬', label: 'Conversations', type: 'builtin' },
  { id: 'epiphany-viewer', icon: '⏣', label: 'Synapse Viewer', type: 'builtin' },
  { id: 'dream-state',     icon: '☾', label: 'Dream State',  type: 'builtin' },
  { id: 'mnemohub',        icon: '㗊', label: 'MnemoHub',     type: 'builtin' },
  { id: 'wallet',          icon: '⟠', label: 'Wallet',       type: 'builtin' },
  { id: 'dev-logs',        icon: '>/', label: 'Logs',         type: 'builtin' },
  { id: 'dev-diagnostics', icon: '◇', label: 'Diagnostics',  type: 'builtin' },
  // [DOC-158] The last day of development on one frise. Offered from the
  // catalogue only: a day-one rail is a claim about what matters to everyone.
  { id: 'chantier',        icon: '⚒', label: 'IDE Timeline', type: 'builtin' },
  { id: 'governance',      icon: '⛨', label: 'Memory health', type: 'builtin' },
  // [doc 208 §5.12] A graphify project's graph, a slice at a time. Catalogue only, like the IDE timeline.
  { id: 'code-graph',      icon: '⌬', label: 'Code graph', type: 'builtin' },
];

/**
 * Builtin ids that no longer exist. A stored dock may still carry them.
 *
 * Kept as an explicit list rather than "anything not in ALL_BUILTIN_ITEMS":
 * pruning by absence would also delete an entry whose id simply has not been
 * added to the catalogue yet, and silently eating a user's icon on a typo is a
 * worse failure than leaving a stale one.
 */
const RETIRED_BUILTIN_IDS = new Set([
  'infinity-dev', 'dev-mcp', 'dev-visiox', 'dev-vaults', 'dev-docs',
  // Messages (doc 101 §14) is a SYSTEM button since 2026-10-12, beside the
  // settings: the window still exists, it is just not a dock item any more,
  // and a dock that received it for one afternoon must not show it twice.
  'founder-messages',
]);

// ── Default dock config ─────────────────────────────────────────────────────

/**
 * The first-install dock.
 *
 * Note what is NOT here: `epiphany-viewer` (Synapse Viewer). It stays in
 * ALL_BUILTIN_ITEMS, so a right-click on the dock still offers it — de-listed,
 * not removed. It reads as a peer of the Neural Map and of Dream State while
 * being neither: a read-only cosine lens over the 120 most recent chronicles per
 * sub-vault, recomputed on each refresh, writing nothing. The DBS engine whose
 * name it borrows is not even wired in Infinity Edition. A default dock is a
 * claim about what matters on day one; it did not earn that slot.
 *
 * Its seededIds entry is deliberately KEPT: the ledger's job is to guarantee an
 * id is auto-inserted at most once, and dropping it there would re-seed the
 * widget into docks that had already retired it.
 *
 * Same treatment since 2026-09-18 (field ask on the 1.5.0 first launch) for
 * `recorder` and `chat-import` (Conversations): out of the day-one rail, still
 * in the right-click catalogue, seededIds kept so no dock that retired them
 * gets them back. Their SEEDED_BUILTINS rows stay: a dock written before the
 * widget existed still receives it once, as the Synapse Viewer does. Synaptic
 * P2P was asked to STAY on day one, next to the vault it shares.
 *
 * Same for `governance` (Memory health) since 2026-10-12: it was a hardcoded
 * shield in the rail's system tools, and the field asked for it to live with
 * the catalogue widgets instead — off by default, a right-click away. It has
 * no SEEDED_BUILTINS row, so no existing dock receives it either. The rail
 * shows the shield again only while duplicates wait and it is not docked
 * (NavBar `governanceShieldShown`).
 *
 * `dev-diagnostics` is the reverse move — promoted from catalogue-only into the
 * default. It gets NO seed row: a fresh install and an explicit dock reset show
 * it, existing docks are left alone. Shipping a diagnostics icon into every
 * tester's rail unannounced is not what "add it to the default" asked for.
 *
 * `gallery` gave its day-one slot to `explorer` on 2026-10-23 (doc 174): the
 * explorer's Images tab IS the gallery, so a fresh rail loses nothing, and two
 * icons for one set of pictures is one too many on day one. The gallery stays
 * in the catalogue, and in every dock that already has it.
 *
 * 2026-12-04 (Tony, 2.4.5, « c'est trop »): Synaptic P2P, Mail, Agenda, Todo
 * Backlog, Image Studio and Dream State leave the day-one rail too, 17 icons
 * down to 11. Same contract as above: in the right-click catalogue and the
 * MnemoHub's Built-in category, seededIds kept, existing docks untouched.
 * `captures` joins seededIds: it had a seed row and no ledger entry, so a
 * fresh install received it at its second launch.
 *
 * The order is the user's, not alphabetical or historical: wallet first (what
 * you can spend gates what you can do), then the daily surfaces, then memory,
 * then the two dev tools last.
 */
export const DEFAULT_DOCK_CONFIG: DockConfig = {
  version: 7,
  seededIds: ['my-day', 'notes', 'wallet', 'epiphany-viewer', 'dream-state', 'todo', 'agenda', 'recorder', 'dev-logs', 'gallery', 'webcapture', 'image-studio', 'p2p', 'chat-import', 'governance', 'mail', 'explorer', 'captures'],
  entries: [
    { kind: 'item', item: { id: 'wallet',   icon: '⟠', label: 'Wallet',     type: 'builtin' } },
    { kind: 'item', item: { id: 'chat',     icon: '◎', label: 'Chat',       type: 'builtin' } },
    { kind: 'item', item: { id: 'vault',    icon: '⬡', label: 'Vault',      type: 'builtin' } },
    { kind: 'item', item: { id: 'mnemohub', icon: '㗊', label: 'MnemoHub',   type: 'builtin' } },
    { kind: 'item', item: { id: 'notes',    icon: '✎', label: 'Notes',      type: 'builtin', launchMode: 'both' } },
    { kind: 'item', item: { id: 'my-day', icon: '🌅', label: 'MyDay', type: 'builtin' } },
    { kind: 'item', item: { id: 'neural',   icon: '◈', label: 'Neural Map', type: 'builtin' } },
    { kind: 'item', item: { id: 'explorer', icon: '🗂', label: 'Explorer',   type: 'builtin' } },
    { kind: 'item', item: { id: 'webcapture', icon: '⊛', label: 'Web Capture', type: 'builtin' } },
    { kind: 'item', item: { id: 'dev-logs', icon: '>/', label: 'Logs',       type: 'builtin' } },
    { kind: 'item', item: { id: 'dev-diagnostics', icon: '◇', label: 'Diagnostics', type: 'builtin' } },
  ],
};

const CURRENT_VERSION = 7;

// ── Seed registry ───────────────────────────────────────────────────────────
// Builtins introduced AFTER a user's config was first written get inserted
// exactly once (then remembered in config.seededIds). To ship a new builtin
// to existing docks, add a row here — NEVER an unconditional "ensure present"
// block: those run on every load and resurrect icons the user removed.
const SEEDED_BUILTINS: Array<{ item: DockItem; afterId?: string }> = [
  { item: { id: 'notes', icon: '✎', label: 'Notes', type: 'builtin', launchMode: 'both' }, afterId: 'vault' },
  { item: { id: 'wallet', icon: '⟠', label: 'Wallet', type: 'builtin' } },
  { item: { id: 'epiphany-viewer', icon: '⏣', label: 'Synapse Viewer', type: 'builtin' }, afterId: 'neural' },
  { item: { id: 'dream-state', icon: '☾', label: 'Dream State', type: 'builtin' }, afterId: 'epiphany-viewer' },
  { item: { id: 'todo', icon: '📋', label: 'Todo Backlog', type: 'builtin' } },
  // [DOC-220] Screens annotated for coding agents — seeded ONCE right after
  // the To-do: what the person prepares while an agent works.
  { item: { id: 'captures', icon: '📸', label: 'Captures', type: 'builtin' }, afterId: 'todo' },
  // [Agenda widget] Appointments linked to the Todo backlog — seeded ONCE
  // right after Todo, the surface it reads due dates from.
  { item: { id: 'agenda', icon: '📅', label: 'Agenda', type: 'builtin' }, afterId: 'todo' },
  // [DOC-112 lot 0] Recording a conversation held on this machine — seeded
  // ONCE next to the agenda, the surface its appointments will end up in.
  { item: { id: 'recorder', icon: '🎙️', label: 'Recorder', type: 'builtin' }, afterId: 'agenda' },
  // [DOC-157] The mailbox on the board — seeded ONCE right after the agenda,
  // next to the other daily surfaces (To-do, Agenda).
  { item: { id: 'mail', icon: '✉', label: 'Mail', type: 'builtin' }, afterId: 'agenda' },
  { item: { id: 'dev-logs', icon: '>/', label: 'Logs', type: 'builtin' } },
  // [THEIA §13] The gallery graduates from the chat quick rail to the dock
  // (field ask 2026-08-24) — seeded ONCE into existing docks, next to the
  // other memory surfaces.
  { item: { id: 'gallery', icon: '▣', label: 'Gallery', type: 'builtin' }, afterId: 'neural' },
  // [DOC-87 lot 3] The capture browser launches from the CANVAS dock (field
  // 2026-08-25) — seeded once, right after the gallery it feeds.
  { item: { id: 'webcapture', icon: '⊛', label: 'Web Capture', type: 'builtin' }, afterId: 'gallery' },
  // [DOC-92 §14] The studio was reachable only from inside the gallery, which
  // is a room you have to already be in to find the room next door (field
  // 2026-08-29). It gets its own icon, seeded ONCE next to the gallery.
  { item: { id: 'image-studio', icon: '✦', label: 'Image Studio', type: 'builtin' }, afterId: 'gallery' },
  // [DOC-118 §11] Importing an exported conversation — seeded ONCE next to
  // the web capture, the other surface that brings outside material in.
  { item: { id: 'chat-import', icon: '💬', label: 'Conversations', type: 'builtin' }, afterId: 'webcapture' },
  // [DOC-107 lot 2] The Synaptic P2P bridge becomes a WINDOW (field 2026-09-15:
  // a feature you set up WITH someone needs a door you can name on the phone,
  // and a settings page is a room you leave). Seeded ONCE right after the
  // vault: what it gives a peer is a vault, so the icon sits next to the thing
  // it shares.
  { item: { id: 'p2p', icon: '⇄', label: 'Synaptic P2P', type: 'builtin' }, afterId: 'vault' },
  // [DOC-174] The local explorer, whose Images tab IS the gallery — seeded
  // ONCE right after the gallery. The gallery icon of an existing dock is
  // left where it is: it was the person's, and it still opens a window that works.
  { item: { id: 'explorer', icon: '🗂', label: 'Explorer', type: 'builtin' }, afterId: 'gallery' },
  // [DOC-282] My Day, the briefing in full — seeded ONCE right after the notes,
  // before the To-do and the Agenda it reads. Tony, 2026-12-01: the small
  // briefing card is gone, so the screen needs a door after its morning opening.
  { item: { id: 'my-day', icon: '🌅', label: 'MyDay', type: 'builtin' }, afterId: 'notes' },
];

// ── Persistence ─────────────────────────────────────────────────────────────

const STORAGE_KEY = 'mnemo:dock-config';

export function loadDockConfig(): DockConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DockConfig;
      if (Array.isArray(parsed.entries)) {
        let changed = false;

        // Dynamic migration of stored emojis to clean symbols
        const migrateItem = (item: DockItem): boolean => {
          let itemChanged = false;
          if (item.icon === '📝') { item.icon = '✎'; itemChanged = true; }
          if (item.icon === '🧠') { item.icon = '⏣'; itemChanged = true; }
          if (item.icon === '💳') { item.icon = '⟠'; itemChanged = true; }
          if (item.icon === '📁') { item.icon = '⧉'; itemChanged = true; }
          // Plugin items pinned before appTarget existed: assume the app supports
          // exactly what was pinned ('both' unlocks the launch-mode switcher).
          if (item.type === 'plugin' && !item.appTarget) {
            item.appTarget = item.launchMode || 'standalone';
            itemChanged = true;
          }
          return itemChanged;
        };

        for (const entry of parsed.entries) {
          if (entry.kind === 'item') {
            if (migrateItem(entry.item)) changed = true;
          } else if (entry.kind === 'folder') {
            if (entry.folder.icon === '📁') { entry.folder.icon = '⧉'; changed = true; }
            for (const item of entry.folder.items) {
              if (migrateItem(item)) changed = true;
            }
          }
        }

        // Drop icons for builtins that no longer exist. Without this they stay
        // on the rail and do NOTHING when clicked — CanvasWidgets resolves an
        // unknown id to `body = null` and renders nothing, with no error. A dead
        // icon that fails silently is worse than a missing one: the user tries
        // it again, and again, and concludes the app is broken.
        // Only `builtin` ids are pruned. A plugin id absent today may be a
        // cartridge that is merely uninstalled or not yet loaded.
        const isRetired = (item: DockItem) => item.type === 'builtin' && RETIRED_BUILTIN_IDS.has(item.id);
        const keptEntries = parsed.entries.filter(e => !(e.kind === 'item' && isRetired(e.item)));
        if (keptEntries.length !== parsed.entries.length) { parsed.entries = keptEntries; changed = true; }
        for (const entry of parsed.entries) {
          if (entry.kind !== 'folder') continue;
          const keptItems = entry.folder.items.filter(i => !isRetired(i));
          if (keptItems.length !== entry.folder.items.length) { entry.folder.items = keptItems; changed = true; }
        }

        // One-shot seeding of later-shipped builtins. The ledger decides:
        // a seed id already in seededIds is NEVER re-inserted — its absence
        // from the entries means the user removed it, and removals persist.
        // Legacy configs (no seededIds) predate the ledger but were loaded by
        // the old always-on ensure blocks, so every seed they lack was
        // deliberately removed → mark all as seeded without inserting.
        const docked = getAllDockedIds(parsed);
        if (!Array.isArray(parsed.seededIds)) {
          parsed.seededIds = SEEDED_BUILTINS.map(s => s.item.id);
          changed = true;
        } else {
          for (const seed of SEEDED_BUILTINS) {
            if (parsed.seededIds.includes(seed.item.id)) continue;
            parsed.seededIds.push(seed.item.id);
            changed = true;
            if (docked.has(seed.item.id)) continue;
            const entry: DockEntry = { kind: 'item', item: { ...seed.item } };
            const anchorIdx = seed.afterId
              ? parsed.entries.findIndex(e => e.kind === 'item' && e.item.id === seed.afterId)
              : -1;
            if (anchorIdx !== -1) parsed.entries.splice(anchorIdx + 1, 0, entry);
            else parsed.entries.push(entry);
          }
        }

        if (parsed.version !== CURRENT_VERSION) {
          parsed.version = CURRENT_VERSION;
          changed = true;
        }

        if (changed) {
          saveDockConfig(parsed);
        }
        return parsed;
      }
      // Old version or corrupted → clear and use default
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch (err) {
    console.warn('[dockConfig] failed to read stored dock config, falling back to default:', err);
  }
  // Deep-clone: callers mutate the returned config in place (usePinToDock pushes
  // entries) — handing out the module constant would pollute every later
  // "default" for the session, including resetConfig().
  return structuredClone(DEFAULT_DOCK_CONFIG);
}

export const DOCK_CHANGED_EVENT = 'mnemo:dock-changed';

/**
 * Set once the person has put something in the dock themself. Until then the
 * dock shows a ⊕ that opens the Hub on its widgets (NavBar): the way to add
 * one, said where the dock is. A seed migration also adds icons, but it
 * changes `seededIds`; an addition that leaves them as they were is the
 * person's.
 */
export const DOCK_FIRST_ADD_KEY = 'mnemo:dock-first-add';

/** True once the person has added an app or a widget to the dock. */
export function hasAddedToDock(): boolean {
  try { return localStorage.getItem(DOCK_FIRST_ADD_KEY) === '1'; }
  catch (err) { console.warn('[dockConfig] first-add flag unreadable:', err); return true; }
}

function noteFirstAddition(next: DockConfig): void {
  if (hasAddedToDock()) return;
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return;
  const prev = JSON.parse(raw) as DockConfig;
  if (!Array.isArray(prev.entries)) return;
  if ((prev.seededIds ?? []).length !== (next.seededIds ?? []).length) return;
  const before = getAllDockedIds(prev);
  for (const id of getAllDockedIds(next)) {
    if (!before.has(id)) { localStorage.setItem(DOCK_FIRST_ADD_KEY, '1'); return; }
  }
}

export function saveDockConfig(config: DockConfig): void {
  try { noteFirstAddition(config); }
  catch (err) { console.warn('[dockConfig] first-add check failed:', err); }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    // Notify all listeners (NavBar hook, etc.)
    window.dispatchEvent(new CustomEvent(DOCK_CHANGED_EVENT, { detail: config }));
  } catch (err) {
    console.warn('[dockConfig] failed to save dock config:', err);
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** The cartridge id a plugin dock item points at (`pluginId`, else its `plugin-<id>` dock id). */
function cartridgeIdOf(item: DockItem): string | undefined {
  if (item.type !== 'plugin') return undefined;
  if (item.pluginId) return item.pluginId;
  return item.id.startsWith('plugin-') ? item.id.slice('plugin-'.length) : undefined;
}

/**
 * The config with each cartridge item's `iconUrl` taken from what is installed
 * now, or `null` when nothing changes.
 *
 * A dock item is a snapshot written at pin time. A cartridge pinned before its
 * icon resolved (no icon declared yet, or a surface that pinned without it)
 * kept the 🧩 glyph forever, next to cartridges pinned later that showed their
 * drawing (field, 2026-11-16: Molecule, Ariadne, Atlas). The installed list is
 * the truth for the picture; the pin keeps only what the person chose.
 *
 * A cartridge absent from `iconByCartridgeId` (uninstalled, not loaded yet, no
 * drawable icon) keeps the iconUrl it has: an absence is not news.
 */
export function withInstalledCartridgeIcons(
  config: DockConfig,
  iconByCartridgeId: ReadonlyMap<string, string>,
): DockConfig | null {
  let changed = false;
  const refresh = (item: DockItem): DockItem => {
    const cid = cartridgeIdOf(item);
    const url = cid ? iconByCartridgeId.get(cid) : undefined;
    if (!url || url === item.iconUrl) return item;
    changed = true;
    return { ...item, iconUrl: url };
  };
  const entries = config.entries.map((e): DockEntry => (
    e.kind === 'item'
      ? { ...e, item: refresh(e.item) }
      : { ...e, folder: { ...e.folder, items: e.folder.items.map(refresh) } }
  ));
  return changed ? { ...config, entries } : null;
}

/** Collect all item IDs present in the dock (both pinned and in folders) */
export function getAllDockedIds(config: DockConfig): Set<string> {
  const ids = new Set<string>();
  for (const entry of config.entries) {
    if (entry.kind === 'item') ids.add(entry.item.id);
    else entry.folder.items.forEach(i => ids.add(i.id));
  }
  return ids;
}

/** `config` with `item` added at the end, unless an item of that id is already docked. */
export function withDockItem(config: DockConfig, item: DockItem): DockConfig {
  if (getAllDockedIds(config).has(item.id)) return config;
  return { ...config, entries: [...config.entries, { kind: 'item', item }] };
}

/** `config` without the item `dockId`, at the top level and inside every folder. */
export function withoutDockItem(config: DockConfig, dockId: string): DockConfig {
  return {
    ...config,
    entries: config.entries
      .filter((e) => !(e.kind === 'item' && e.item.id === dockId))
      .map((e) => (e.kind === 'folder' ? { ...e, folder: { ...e.folder, items: e.folder.items.filter((i) => i.id !== dockId) } } : e)),
  };
}
