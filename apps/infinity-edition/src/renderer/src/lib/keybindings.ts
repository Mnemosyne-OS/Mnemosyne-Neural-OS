// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * keybindings.ts — Keyboard shortcuts catalogue, defaults and persistence
 *
 * Two entry points use this module:
 *   - The command palette (Ctrl+K) and the global shortcut hook, to launch actions.
 *   - The Settings → Shortcuts page, to remap bindings.
 *
 * A binding maps a stable action id (e.g. 'chat', 'cmd.palette') to a canonical
 * key-combo string (e.g. 'Ctrl+1', 'Ctrl+Shift+N'). Combos are produced from
 * KeyboardEvents by {@link eventToCombo} so authored defaults and recorded
 * bindings share the exact same format.
 *
 * Persisted in localStorage under 'mnemo:keybindings' as a full effective map
 * (defaults overlaid with user overrides). An empty string means "unbound".
 *
 * @module lib/keybindings
 */
import { ALL_BUILTIN_ITEMS } from './dockConfig';

// ── Types ────────────────────────────────────────────────────────────────────

/** An action that can be bound to a keyboard shortcut. */
export interface BindableAction {
  /** Stable id — widget actions use the widget id; system actions use a 'cmd.*' id */
  id: string;
  /** Emoji or unicode glyph */
  icon: string;
  /** Literal label (widget actions reuse the dock label) */
  label?: string;
  /** i18n key (system actions) — resolved by the consumer */
  labelKey?: string;
  /** Grouping for display */
  group: 'system' | 'widget';
}

/** Effective binding map: action id → canonical combo ('' = unbound). */
export type Keybindings = Record<string, string>;

// ── Action catalogue ─────────────────────────────────────────────────────────

/** System / canvas-level actions (not tied to a single widget). */
export const SYSTEM_ACTIONS: BindableAction[] = [
  { id: 'cmd.palette',    icon: '⌘', labelKey: 'shortcuts.action.palette',    group: 'system' },
  /*
   * [DOC-159] The orb, called onto the board: what the rail's leftmost button
   * does since 2026-10-15. No default key, like the two entries below.
   */
  { id: 'cmd.orb',        icon: '◎', labelKey: 'shortcuts.action.orb',        group: 'system' },
  /*
   * The blank-desktop line (doc 113 §11). The rail's leftmost button opened it
   * until 2026-10-15; it now calls the orb (doc 159), and this entry is the
   * line's only door left (the palette, or a key someone binds) until Tony has
   * seen the orb replace it.
   */
  { id: 'cmd.ask',        icon: '⊞', labelKey: 'shortcuts.action.ask',        group: 'system' },
  /*
   * 🚨 That rail button was the voice assistant's ONLY door. Handing the button
   * to the ask line without giving the assistant a new one would have deleted a
   * shipped feature in silence — nothing else in the app opens it, and
   * Settings › Voice carries only its toggles. It keeps the ∞, which is what it
   * has always been called here.
   */
  { id: 'cmd.voice',      icon: '∞', labelKey: 'shortcuts.action.voice',      group: 'system' },
  { id: 'cmd.newChat',    icon: '✦', labelKey: 'shortcuts.action.newChat',    group: 'system' },
  // The Création screen (doc 270 §5): an app written and checked section by
  // section, watched live. No default key; the palette and the ask line open it.
  { id: 'cmd.create',     icon: '✨', labelKey: 'shortcuts.action.create',     group: 'system' },
  // The front window, closed from the keyboard (2026-10-26): the same
  // target a spoken « ferme » reaches through requestWindowOp.
  { id: 'cmd.closeWindow', icon: '✕', labelKey: 'shortcuts.action.closeWindow', group: 'system' },
  { id: 'cmd.grid',       icon: '⛶', labelKey: 'shortcuts.action.grid',       group: 'system' },
  { id: 'cmd.governance', icon: '🛡', labelKey: 'shortcuts.action.governance', group: 'system' },
  // Sentinel (doc 152). No default key: inventing one would collide with someone's own.
  { id: 'cmd.guardArm',    icon: '◉', labelKey: 'shortcuts.action.guardArm',    group: 'system' },
  { id: 'cmd.guardDisarm', icon: '○', labelKey: 'shortcuts.action.guardDisarm', group: 'system' },
  { id: 'cmd.settings',   icon: '⚙', labelKey: 'shortcuts.action.settings',   group: 'system' },
  // Every idle local engine leaves memory (lib/freeMemory): the sweep of
  // Diagnostics › Loaded models, reachable without opening that panel.
  { id: 'cmd.freeMemory', icon: '⏏', labelKey: 'shortcuts.action.freeMemory', group: 'system' },
  // Canvas view. They live here rather than in a private keydown listener so
  // the palette lists them, Settings shows them, and the user can remap them —
  // the point of having a catalogue at all.
  { id: 'cmd.zoomIn',     icon: '+', labelKey: 'shortcuts.action.zoomIn',     group: 'system' },
  { id: 'cmd.zoomOut',    icon: '−', labelKey: 'shortcuts.action.zoomOut', group: 'system' },
  { id: 'cmd.viewHome',   icon: '⌖', labelKey: 'shortcuts.action.viewHome', group: 'system' },
  { id: 'cmd.fitAll',     icon: '⊡', labelKey: 'shortcuts.action.fitAll',  group: 'system' },
  { id: 'cmd.viewBack',   icon: '↩', labelKey: 'shortcuts.action.viewBack', group: 'system' },
  // Desktops. The pager keys belong in the catalogue for the same reason the
  // view ones do: the palette lists them, Settings shows them, and a user whose
  // muscle memory says something else can say so.
  { id: 'cmd.desktopNext', icon: '▸', labelKey: 'shortcuts.action.desktopNext', group: 'system' },
  { id: 'cmd.desktopPrev', icon: '◂', labelKey: 'shortcuts.action.desktopPrev', group: 'system' },
  { id: 'cmd.desktopNew',  icon: '▫', labelKey: 'shortcuts.action.desktopNew',  group: 'system' },
  // Interactive tours (doc 247). No default key; the palette is their door.
  { id: 'cmd.tourMenu',       icon: '?', labelKey: 'shortcuts.action.tourMenu',       group: 'system' },
  { id: 'cmd.tourRightClick', icon: '?', labelKey: 'shortcuts.action.tourRightClick', group: 'system' },
];

/** One action per built-in widget, reusing the dock catalogue's icon/label. */
export const WIDGET_ACTIONS: BindableAction[] = ALL_BUILTIN_ITEMS.map(item => ({
  id: item.id,
  icon: item.icon,
  label: item.label,
  group: 'widget' as const,
}));

/** Every bindable action, in display order (system first, then widgets). */
export const ALL_ACTIONS: BindableAction[] = [...SYSTEM_ACTIONS, ...WIDGET_ACTIONS];

/**
 * "Open the notes", said out loud, from a voice session that does NOT live in
 * the canvas component.
 *
 * The fullscreen assistant is mounted by SpatialCanvas and calls its
 * dispatchAction directly. The one the chat window runs at a distance is
 * mounted three components away, and a spoken command that silently does
 * nothing is worse than a feature that is missing — so it rides this event and
 * the canvas answers it exactly as it answers a keyboard shortcut.
 */
export const VOICE_ACTION_EVENT = 'mnemo:voice-action';

/** What rides `VOICE_ACTION_EVENT`. */
export interface VoiceActionDetail {
  actionId: string;
  /**
   * `true` = the widget must be OPEN afterwards, never toggled. A widget id
   * through the canvas's `dispatchAction` is a TOGGLE (it is what a keyboard
   * shortcut means), so "ouvre mon agenda" typed while the agenda was on
   * screen would have closed it under a line saying "Opened". The typed chat
   * asks to open; a shortcut and the spoken assistant keep their toggle.
   */
  open?: boolean;
  /**
   * `true` = an orb asked: the window lands and is framed BESIDE her, never
   * under her (canvasPan, doc 159 §7). Only an orb drawn over the board
   * publishes where she is; everywhere else it changes nothing.
   */
  besideOrb?: boolean;
}

/** Asks the canvas to run one bindable action id. */
export function requestVoiceAction(actionId: string, opts?: { open?: boolean; besideOrb?: boolean }): void {
  const detail: VoiceActionDetail = { actionId, open: opts?.open === true, ...(opts?.besideOrb ? { besideOrb: true } : {}) };
  window.dispatchEvent(new CustomEvent(VOICE_ACTION_EVENT, { detail }));
}

/**
 * A cartridge asks for the orb (`orb.summon`, after a click in its frame): the
 * canvas brings her onto the board, listening, exactly as the rail's orb button.
 * It is an OPEN, never the rail's toggle: a second click must not put her away.
 * The canvas writes `outcome` while dispatching, so the cartridge learns that
 * someone heard it (no canvas mounted = nothing written = 'unheard').
 */
export const ORB_SUMMON_EVENT = 'mnemo:orb-summon';

/** What rides `ORB_SUMMON_EVENT`. */
export interface OrbSummonDetail {
  pluginId: string;
  outcome?: 'summoned';
}

/** The detail of a `VOICE_ACTION_EVENT`, or null when it carries no action. */
export function voiceActionFromEvent(e: Event): VoiceActionDetail | null {
  const d = (e as CustomEvent<Partial<VoiceActionDetail> | null>).detail;
  if (typeof d?.actionId !== 'string') return null;
  return { actionId: d.actionId, open: d.open === true, ...(d.besideOrb === true ? { besideOrb: true } : {}) };
}

// ── Window operations asked from a command (2026-09-18) ─────────────────────
//
// "ferme", "mets en plein écran", "taille normale" — on a window the person
// NAMES, or on the one they used last (the front-most visible one, which only
// the canvas knows). The request is ANSWERED in the event's own detail, and
// `dispatchEvent` is synchronous, so the sender reads the answer on return:
// it says "Fermé" only when something was closed, "not open" otherwise. A
// control that reports success it cannot see is the failure doc 87 §6 names.

export type WindowOp = 'close' | 'fullscreen' | 'restore';
export const WINDOW_OP_EVENT = 'mnemo:window-op';

export interface WindowOpResult {
  done: boolean;
  /** The window acted on, as the dock names it. */
  label?: string;
  /** `no-target` = nothing was in front; `not-open` = the named window is not
   *  on this board; `no-listener` = no canvas is mounted to answer. */
  reason?: 'no-target' | 'not-open' | 'no-listener';
}

export interface WindowOpDetail {
  op: WindowOp;
  /** A widget id, a `cartridge:<appId>` catalogue id, or null = the front window. */
  actionId: string | null;
  /** Written by the canvas, read by the sender after dispatch. */
  result: WindowOpResult | null;
}

export function requestWindowOp(op: WindowOp, actionId?: string | null): WindowOpResult {
  const detail: WindowOpDetail = { op, actionId: actionId ?? null, result: null };
  window.dispatchEvent(new CustomEvent(WINDOW_OP_EVENT, { detail }));
  return detail.result ?? { done: false, reason: 'no-listener' };
}

/**
 * The sentence for a refused window op, one per reason. The chat and the orb
 * both say it. 🎭 « Aucune fenêtre ouverte à ce nom » said for « ferme ça » on
 * an empty board names a name nobody said, and for a board that never
 * answered it blames a window (verifier pass, 2026-09-25, doc 121).
 */
export function windowOpRefusalKey(reason: WindowOpResult['reason']): string {
  if (reason === 'no-target') return 'chat.windowNoTarget';
  if (reason === 'no-listener' || reason === undefined) return 'chat.windowNoAnswer';
  return 'chat.windowNotOpen';
}

/** The SAME detail object (never a copy): the listener writes its answer into it. */
export function windowOpFromEvent(e: Event): WindowOpDetail | null {
  const d = (e as CustomEvent<Partial<WindowOpDetail> | null>).detail;
  if (!d || (d.op !== 'close' && d.op !== 'fullscreen' && d.op !== 'restore')) return null;
  if (d.actionId !== null && typeof d.actionId !== 'string') return null;
  return d as WindowOpDetail;
}

/**
 * A window's mode (normal / maximized) is owned by its OWN shell (WidgetShell),
 * not by the canvas: the canvas resolves the target and answers, then asks the
 * shell to change mode through this event, exactly as a click on its button.
 */
export const WIDGET_MODE_EVENT = 'mnemo:widget-mode';
export interface WidgetModeDetail { id: string; mode: 'normal' | 'max' }

export function requestWidgetMode(id: string, mode: 'normal' | 'max'): void {
  window.dispatchEvent(new CustomEvent(WIDGET_MODE_EVENT, { detail: { id, mode } }));
}

export function widgetModeFromEvent(e: Event): WidgetModeDetail | null {
  const d = (e as CustomEvent<Partial<WidgetModeDetail> | null>).detail;
  if (typeof d?.id !== 'string' || (d.mode !== 'normal' && d.mode !== 'max')) return null;
  return { id: d.id, mode: d.mode };
}

// ── Defaults ─────────────────────────────────────────────────────────────────

/** Factory-default bindings. Actions absent here start unbound. */
export const DEFAULT_KEYBINDINGS: Keybindings = {
  'cmd.palette':     'Ctrl+K',
  'cmd.newChat':     'Ctrl+Shift+N',
  // The combo every browser and editor closes a tab by. Nothing in the app
  // sets an application menu, so Electron's default one stands (File, Edit,
  // View, Window) with its own Close Window on Ctrl+W. Measured 2026-10-26
  // (Electron 43, Windows, frameless window): a Ctrl+W the page leaves
  // unconsumed CLOSES THE WHOLE SHELL WINDOW; one the page preventDefaults
  // leaves it open. The hook preventDefaults a bound combo, so this binding
  // is also what keeps the key on the board's window. Inside a cartridge
  // frame the host hook never sees the key; what the menu then does was
  // not measured.
  'cmd.closeWindow': 'Ctrl+W',
  'cmd.grid':        'Ctrl+G',
  'cmd.settings':    'Ctrl+,',
  // Three modifiers: a sweep must not fire from a slip of the hand. Written in
  // eventToCombo's order (Ctrl, Alt, Shift), the only one a key press matches.
  'cmd.freeMemory':  'Ctrl+Alt+Shift+R',
  // The browser's own zoom combos, taken over: the hook preventDefaults a bound
  // combo, so Ctrl+= no longer scales the whole app UI — it zooms the plane,
  // which is what the keys mean here. Ctrl+9 was free (see below).
  'cmd.zoomIn':      'Ctrl+=',
  'cmd.zoomOut':     'Ctrl+-',
  'cmd.viewHome':    'Ctrl+0',
  'cmd.fitAll':      'Ctrl+9',
  // The combo every application already means "back" by. The canvas now moves
  // the view on its own (a window unfolded, opened, rolled up or closed), and a
  // view you can be taken to needs a way back that is not a hunt for the zoom
  // you had.
  'cmd.viewBack':    'Alt+ArrowLeft',
  // The virtual-desktop combos every desktop OS already uses, minus the Windows
  // key (the compositor eats it before the renderer sees it). Ctrl+Alt+arrows
  // do not collide with cmd.viewBack's Alt+ArrowLeft — the Ctrl is part of the
  // canonical combo, so the two resolve to different actions.
  'cmd.desktopNext': 'Ctrl+Alt+ArrowRight',
  'cmd.desktopPrev': 'Ctrl+Alt+ArrowLeft',
  'cmd.desktopNew':  'Ctrl+Alt+D',
  // Ctrl+1..8 on the primary widgets. These are STABLE assignments, deliberately
  // not re-derived from the dock: the dock is arrangeable per user and its default
  // order has already changed once, and a shortcut that moves when you drag an icon
  // is worse than one that never matches the rail. (The old comment claimed "in
  // dock order" and stopped being true the day the default was rearranged.)
  // Ctrl+9 was 'infinity-dev', a widget that no longer exists; it now frames the
  // whole plane — a VIEW action, so no muscle memory opens an unexpected widget.
  'chat':            'Ctrl+1',
  'vault':           'Ctrl+2',
  'notes':           'Ctrl+3',
  'todo':            'Ctrl+4',
  'neural':          'Ctrl+5',
  'epiphany-viewer': 'Ctrl+6',
  'mnemohub':        'Ctrl+7',
  'wallet':          'Ctrl+8',
};

// ── Combo helpers ────────────────────────────────────────────────────────────

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

/**
 * Builds a canonical combo string from a keyboard event.
 *
 * Order is fixed: Ctrl, Alt, Shift, Meta, then the key. Single-character keys
 * are upper-cased so 'k' and 'K' normalize to the same combo.
 *
 * @returns The combo (e.g. 'Ctrl+Shift+K'), or null for a pure-modifier press.
 */
export function eventToCombo(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Meta');
  let key = e.key;
  if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();
  parts.push(key);
  return parts.join('+');
}

/** Whether a combo carries at least one modifier (Ctrl/Alt/Meta). */
export function comboHasModifier(combo: string): boolean {
  return /\b(Ctrl|Alt|Meta)\b/.test(combo);
}

/**
 * Formats a combo for display. On macOS, renders modifier glyphs (⌘⌥⌃⇧).
 *
 * @param combo - Canonical combo string, or '' for unbound
 * @param isMac - True to use macOS glyphs
 */
export function formatCombo(combo: string, isMac = false): string {
  if (!combo) return '';
  if (!isMac) return combo.split('+').join(' + ');
  return combo
    .split('+')
    .map(p => {
      switch (p) {
        case 'Ctrl': return '⌃';
        case 'Alt': return '⌥';
        case 'Shift': return '⇧';
        case 'Meta': return '⌘';
        default: return p;
      }
    })
    .join('');
}

// ── Conflict detection ───────────────────────────────────────────────────────

/**
 * Finds action ids that share the same (non-empty) combo.
 *
 * @returns Map of combo → list of action ids, only for combos used more than once.
 */
export function findConflicts(bindings: Keybindings): Map<string, string[]> {
  const byCombo = new Map<string, string[]>();
  for (const [actionId, combo] of Object.entries(bindings)) {
    if (!combo) continue;
    const list = byCombo.get(combo) ?? [];
    list.push(actionId);
    byCombo.set(combo, list);
  }
  const conflicts = new Map<string, string[]>();
  for (const [combo, ids] of byCombo) {
    if (ids.length > 1) conflicts.set(combo, ids);
  }
  return conflicts;
}

/**
 * Resolves which action a combo triggers under the given bindings.
 *
 * @returns The first action id bound to the combo, or null if none.
 */
export function actionForCombo(bindings: Keybindings, combo: string): string | null {
  if (!combo) return null;
  for (const action of ALL_ACTIONS) {
    if (bindings[action.id] === combo) return action.id;
  }
  return null;
}

// ── Persistence ──────────────────────────────────────────────────────────────

const STORAGE_KEY = 'mnemo:keybindings';

/** Fired (window event) whenever bindings are saved, so listeners can reload. */
export const KEYBINDINGS_CHANGED_EVENT = 'mnemo:keybindings-changed';

/**
 * Loads the effective bindings: factory defaults overlaid with user overrides.
 * New default actions added in later versions therefore appear automatically.
 */
export function loadKeybindings(): Keybindings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Keybindings;
      if (parsed && typeof parsed === 'object') {
        return { ...DEFAULT_KEYBINDINGS, ...parsed };
      }
    }
  } catch (err) {
    console.warn('[keybindings] failed to read stored bindings, falling back to defaults:', err);
  }
  return { ...DEFAULT_KEYBINDINGS };
}

/** Persists the full effective binding map and notifies listeners. */
export function saveKeybindings(bindings: Keybindings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings));
    window.dispatchEvent(new CustomEvent(KEYBINDINGS_CHANGED_EVENT, { detail: bindings }));
  } catch (err) {
    console.warn('[keybindings] failed to save bindings:', err);
  }
}

/** Resets all bindings to factory defaults and notifies listeners. */
export function resetKeybindings(): Keybindings {
  const next = { ...DEFAULT_KEYBINDINGS };
  saveKeybindings(next);
  return next;
}
