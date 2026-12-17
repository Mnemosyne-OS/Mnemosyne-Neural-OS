// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * preload/captureBrowser.ts — the capture browser's CHROME bridge (doc 87
 * lot 3). Loaded ONLY by the capture window's own pages — the window's page
 * (« Ask » panel, engine card) and the sidebar view (doc 172) — never by a
 * site view (remote content gets no preload, no bridge, ever).
 *
 * Unlike the main barrel, the `on*` subscriptions return no unsubscriber:
 * each of the two pages subscribes once and lives exactly as long as its
 * window (each has its own ipcRenderer, so nothing stacks). Give one back the
 * day a page subscribes twice.
 *
 * « Ask <name> » (doc 87 §10): `ask` runs one question about the page
 * through the chat's pipeline; the answer streams back on the SAME channels
 * the chat's renderer listens to (`model:inferChunk` / `model:inferStage`)
 * because this window is the sender of that turn.
 */
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('captureBridge', {
  navigate: (url: string) => ipcRenderer.send('captureBrowser:navigate', url),
  back: () => ipcRenderer.send('captureBrowser:back'),
  forward: () => ipcRenderer.send('captureBrowser:forward'),
  reload: () => ipcRenderer.send('captureBrowser:reload'),
  /** The plural gesture (doc 87 §4): every image of the page, one batch. */
  captureAllImages: () => ipcRenderer.send('captureBrowser:captureAllImages'),
  /** One capture of the page, from its icon — no menu to open first. */
  capture: (kind: 'screenshot' | 'pageText' | 'pagePdf' | 'table') => ipcRenderer.send('captureBrowser:capture', kind),
  setEngine: (id: string) => ipcRenderer.send('captureBrowser:setEngine', id),
  /** Which vaults answer — the chat pill's selector, drawn in the panel
   *  (doc 172 §9). A vault gesture writes the app-wide attention, the same file
   *  the Vaults pad and the chat's scope pill write (doc 77 §8); « off » is this
   *  panel's own and writes nothing. Resolves with the selector as it now stands. */
  scope: (req: { op: 'open' | 'view' | 'all' | 'off' } | { op: 'toggle' | 'group'; id: string }) =>
    ipcRenderer.invoke('captureBrowser:scope', req) as Promise<{ success: boolean; error?: string; data?: unknown }>,
  /** Which route answers — the routes this machine can run right now. A choice
   *  switches the APP's route, through the same door the chat's pill uses. */
  routeMenu: (x: number, y: number) => ipcRenderer.send('captureBrowser:routeMenu', { x, y }),
  toggleFav: () => ipcRenderer.send('captureBrowser:toggleFav'),

  // ── Tabs, spaces and the sidebar (doc 172) — sent by the sidebar view ──
  newTab: () => ipcRenderer.send('captureBrowser:newTab'),
  activateTab: (id: number) => ipcRenderer.send('captureBrowser:activateTab', id),
  closeTab: (id: number) => ipcRenderer.send('captureBrowser:closeTab', id),
  /** A favorite opens in the tab when it shows the speed dial, else in a new tab. */
  openFavorite: (url: string) => ipcRenderer.send('captureBrowser:openFavorite', url),
  switchSpace: (id: string) => ipcRenderer.send('captureBrowser:switchSpace', id),
  /** One swipe = one space; it stops at the ends, never wraps. */
  switchSpaceBy: (dir: 1 | -1) => ipcRenderer.send('captureBrowser:switchSpaceBy', dir),
  newSpace: () => ipcRenderer.send('captureBrowser:newSpace'),
  saveSpace: (id: string, name: string, color: string) => ipcRenderer.send('captureBrowser:saveSpace', id, name, color),
  /** Main asks first: the space's logins are erased with it. */
  deleteSpace: (id: string) => ipcRenderer.send('captureBrowser:deleteSpace', id),
  toggleSidebar: () => ipcRenderer.send('captureBrowser:toggleSidebar'),
  /** Full-screen mode: true while the sidebar must stay out (mouse on it, an
   *  address being typed, its editor open); false lets it go back in. 'edge' is
   *  the window page's edge line: one reveal, never a hold. */
  sidebarHold: (held: boolean | 'edge') => ipcRenderer.send('captureBrowser:sidebarHold', held),
  /** The lone notice of full-screen mode was clicked away. */
  toastDone: () => ipcRenderer.send('captureBrowser:toastDone'),
  copyUrl: () => ipcRenderer.send('captureBrowser:copyUrl'),
  /** The « ⋯ » menu: search engine, history, import, new space. */
  browserMenu: (x: number, y: number) => ipcRenderer.send('captureBrowser:browserMenu', { x, y }),
  /** Which of its four looks the sidebar page draws (the sidebar, the capture
   *  pill of full-screen mode, a lone notice, nothing) — main sets its bounds to match. */
  onSideMode: (cb: (mode: 'full' | 'dock' | 'toast' | 'none') => void): void => {
    ipcRenderer.on('captureBrowser:sideMode', (_e, m) => cb(m));
  },
  /** Ctrl+L / Ctrl+T: the caret goes into the address. */
  onFocusUrl: (cb: () => void): void => {
    ipcRenderer.on('captureBrowser:focusUrl', () => cb());
  },
  /** A space just made: its name and colour are asked for at once. */
  onEditSpace: (cb: (id: string) => void): void => {
    ipcRenderer.on('captureBrowser:editSpace', (_e, id) => cb(id));
  },

  onState: (cb: (st: {
    url: string; canGoBack: boolean; canGoForward: boolean;
    isFav: boolean; canFav: boolean; favorites: Array<{ url: string; title: string; favicon?: string }>;
    panelOpen: boolean; aiName: string; route: string;
    /** The scope bar while the panel is open; null before main has said anything. */
    scope: { kind: 'state'; text: string }
      | { kind: 'bar'; mode: 'all' | 'focus' | 'off'; all: string; allTitle: string; focus: string; focusTitle: string; off: string; offTitle: string }
      | null;
    sidebar: 'pinned' | 'hidden';
    /** The table the panel extracted, while one is held. */
    table: { rows: number; pages: number } | null;
    activeSpace: { id: string; label: string; hex: string };
    spaces: Array<{ id: string; name: string; label: string; color: string; hex: string; active: boolean; deletable: boolean }>;
    tabs: Array<{ id: number; title: string; url: string; favicon?: string; active: boolean; sleeping: boolean }>;
  }) => void): void => {
    ipcRenderer.on('captureBrowser:state', (_e, st) => cb(st));
  },
  /** A short line in the sidebar: what a gesture did (or could not do). */
  onNotice: (cb: (n: { text: string; kind: 'ok' | 'warn' }) => void): void => {
    ipcRenderer.on('captureBrowser:notice', (_e, n) => cb(n));
  },

  // ── « Ask <name> » ──
  /** Opens or closes the panel; main relayouts the site view and pushes state. */
  togglePanel: (open: boolean) => ipcRenderer.send('captureBrowser:togglePanel', open),
  /** One question about the page. Resolves with the final text and the meta
   *  lines (scope, memory, cost); the text also streamed through onChunk.
   *  `mode: 'table'` extracts the page as rows instead of answering (memory
   *  off); absent or anything else is an ordinary question. `append` adds
   *  the rows to the table main holds instead of replacing it. */
  ask: (payload: { question: string; selection: string; history: Array<{ q: string; a: string }>; mode?: 'answer' | 'table'; append?: boolean }) =>
    ipcRenderer.invoke('captureBrowser:ask', payload) as Promise<{
      success: boolean; text?: string;
      /** The answer as drawable blocks — parsed on main, so the chrome page
       *  never builds markup out of model text (it carries this bridge). */
      blocks?: unknown[];
      /** Table mode: the rows to draw, and the same rows as CSV for the copy button. */
      table?: { columns: string[]; rows: Array<Array<string | number | boolean | null>>; csv: string; pages: number };
      lines: string[]; error?: string;
      /** Refused for want of Mnemosyne credit: the panel draws the packs under it. */
      credit?: 'no_account' | 'exhausted';
    }>,
  /** The credit packs on sale: id and amount only, never the checkout link (main keeps it). */
  creditPacks: () => ipcRenderer.invoke('captureBrowser:creditPacks') as Promise<Array<{ id: string; label: string }>>,
  /** « Continue » on a pack: main opens the link it issued for this id, in the system browser. */
  buyPack: (id: string) => ipcRenderer.invoke('captureBrowser:buyPack', id) as Promise<{ success: boolean; error?: string }>,
  /**
   * What the NEXT question would carry from the page — the source line over
   * the question box. The chrome asks, because it owns the pinned chip; main
   * answers, because it owns the page. `thin` is a fact travelling with the
   * words, never re-derived from them. `mode: 'table'` describes the parts
   * (= model calls) instead of the page cut.
   */
  askSource: (pinned: string, mode?: 'answer' | 'table') =>
    ipcRenderer.invoke('captureBrowser:askSource', pinned, mode) as Promise<{ lines: string[]; thin: boolean }>,
  /** Main saying the page moved under the panel — re-ask, do not guess. */
  onSourceStale: (cb: () => void): void => {
    ipcRenderer.on('captureBrowser:askSourceStale', () => cb());
  },
  /** Cuts the answer being written (this surface's own turns only). */
  askStop: () => ipcRenderer.send('captureBrowser:askStop'),
  onChunk: (cb: (c: { text: string; done: boolean }) => void): void => {
    ipcRenderer.on('model:inferChunk', (_e, c) => cb(c));
  },
  onStage: (cb: (s: { stage: string; detail?: string }) => void): void => {
    ipcRenderer.on('model:inferStage', (_e, s) => cb(s));
  },
  /** The context menu's route in: a selection to ask about, as the focus chip. */
  onAskFocus: (cb: (f: { selection: string }) => void): void => {
    ipcRenderer.on('captureBrowser:askFocus', (_e, f) => cb(f));
  },
});
