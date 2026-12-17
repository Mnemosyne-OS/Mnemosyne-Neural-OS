// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasWidgets — the "view" half of the spatial canvas.
 *
 * Owns the widget catalogue (types, initial layout, lazy-loaded widget chunks)
 * and renders the visible widgets, mapping each widget id to its component. All
 * state and behaviour live in the SpatialCanvas controller, which drives this
 * component purely through props — keeping the controller lean and this file
 * focused on widget composition.
 */
import { memo, Suspense, type ReactNode, useMemo } from 'react';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { AGENDA_DAY_WIDGET_PREFIX, dayKeyOfAgendaDayWidget } from '../../lib/plannerDeepLink';
import { DATA_WIDGET_PREFIX } from '../../lib/dataWidgetDeepLink';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { widgetReportSurface } from './widgetCrashSurface';
import { drawnZ, fullscreenDrawnZ } from './canvasZOrder';
import { AnimatePresence } from 'framer-motion';
import InfinityLoader from '../shell/InfinityLoader';
import TodoWidget from '../widgets/TodoWidget'; // eager — the only widget visible at boot
import type { WidgetRect } from '../../utils/snapUtils';
import { WidgetHostProvider } from '../widgets/widgetHost';
import type { FocusedNode } from '../widgets/chat/chatTypes';

// Lazy-loaded widgets: their code (three.js for the Neural Map, KaTeX, the Notes
// WYSIWYG editor, the dev tooling, every Settings page) is split into separate
// chunks and only fetched the first time each widget is opened — keeping the boot
// bundle lean so first paint is fast.
const ChatWidget = lazyWithRetry(() => import('../widgets/ChatWidget'), { name: 'ChatWidget' });
const VaultWidget = lazyWithRetry(() => import('../widgets/VaultWidget'), { name: 'VaultWidget' });
const NeuralMapWidget = lazyWithRetry(() => import('../widgets/NeuralMapWidget'), { name: 'NeuralMapWidget' });
const EpiphanyWidget = lazyWithRetry(() => import('../widgets/EpiphanyWidget'), { name: 'EpiphanyWidget' });
const DreamWidget = lazyWithRetry(() => import('../widgets/DreamWidget'), { name: 'DreamWidget' });
const PluginWidget = lazyWithRetry(() => import('../widgets/PluginWidget').then(m => ({ default: m.PluginWidget })), { name: 'PluginWidget' });
const ImageStudioWidget = lazyWithRetry(() => import('../widgets/ImageStudioWidget'), { name: 'ImageStudioWidget' });
const MnemohubWidget = lazyWithRetry(() => import('../widgets/MnemohubWidget'), { name: 'MnemohubWidget' });
const WalletWidget = lazyWithRetry(() => import('../widgets/WalletWidget'), { name: 'WalletWidget' });
const NotesWidget = lazyWithRetry(() => import('../widgets/NotesWidget'), { name: 'NotesWidget' });
const SkillsWidget = lazyWithRetry(() => import('../widgets/SkillsWidget'), { name: 'SkillsWidget' });
const DevLogsWidget = lazyWithRetry(() => import('../widgets/dev/DevLogsWidget'), { name: 'DevLogsWidget' });
const DevDiagnosticsWidget = lazyWithRetry(() => import('../widgets/dev/DevDiagnosticsWidget'), { name: 'DevDiagnosticsWidget' });
const SettingsWidget = lazyWithRetry(() => import('../widgets/SettingsWidget'), { name: 'SettingsWidget' });
const GovernanceWidget = lazyWithRetry(() => import('../widgets/GovernanceWidget'), { name: 'GovernanceWidget' });
const ImageViewerWidget = lazyWithRetry(() => import('../widgets/ImageViewerWidget'), { name: 'ImageViewerWidget' });
const ImageGalleryWidget = lazyWithRetry(() => import('../widgets/ImageGalleryWidget'), { name: 'ImageGalleryWidget' });
const ExplorerWidget = lazyWithRetry(() => import('../widgets/ExplorerWidget'), { name: 'ExplorerWidget' });
const AvatarStudioWidget = lazyWithRetry(() => import('../widgets/AvatarStudioWidget'), { name: 'AvatarStudioWidget' });
const ReviewWidget = lazyWithRetry(() => import('../widgets/ReviewWidget'), { name: 'ReviewWidget' });
const FilmProjectsWidget = lazyWithRetry(() => import('../widgets/FilmProjectsWidget'), { name: 'FilmProjectsWidget' });
const EncodeQueueWidget = lazyWithRetry(() => import('../widgets/EncodeQueueWidget'), { name: 'EncodeQueueWidget' });
const VideoNoteWidget = lazyWithRetry(() => import('../widgets/videoNote/VideoNoteWidget'), { name: 'VideoNoteWidget' });
const DubWidget = lazyWithRetry(() => import('../widgets/DubWidget'), { name: 'DubWidget' });
const EnergyWidget = lazyWithRetry(() => import('../widgets/EnergyWidget'), { name: 'EnergyWidget' });
const ScamCheckWidget = lazyWithRetry(() => import('../widgets/ScamCheckWidget'), { name: 'ScamCheckWidget' });
const PhoneBoxWidget = lazyWithRetry(() => import('../widgets/PhoneBoxWidget'), { name: 'PhoneBoxWidget' });
const OrbNotebookWidget = lazyWithRetry(() => import('../widgets/OrbNotebookWidget'), { name: 'OrbNotebookWidget' });
const SeriesWidget = lazyWithRetry(() => import('../widgets/SeriesWidget'), { name: 'SeriesWidget' });
const CapturesWidget = lazyWithRetry(() => import('../widgets/CapturesWidget'), { name: 'CapturesWidget' });
const CodeGraphWidget = lazyWithRetry(() => import('../widgets/CodeGraphWidget'), { name: 'CodeGraphWidget' });
const ImageEditWidget = lazyWithRetry(() => import('../widgets/ImageEditWidget'), { name: 'ImageEditWidget' });
const DetachedNoteWidget = lazyWithRetry(() => import('../widgets/DetachedNoteWidget'), { name: 'DetachedNoteWidget' });
const ExplorerNoteWidget = lazyWithRetry(() => import('../widgets/ExplorerNoteWidget'), { name: 'ExplorerNoteWidget' });
const NoteReaderWidget = lazyWithRetry(() => import('../widgets/NoteReaderWidget'), { name: 'NoteReaderWidget' });
const MediaViewerWidget = lazyWithRetry(() => import('../widgets/MediaViewerWidget'), { name: 'MediaViewerWidget' });
const AgendaWidget = lazyWithRetry(() => import('../widgets/AgendaWidget'), { name: 'AgendaWidget' });
const AgendaDayWidget = lazyWithRetry(() => import('../widgets/AgendaDayWidget'), { name: 'AgendaDayWidget' });
const RecorderWidget = lazyWithRetry(() => import('../widgets/RecorderWidget'), { name: 'RecorderWidget' });
const MailWidget = lazyWithRetry(() => import('../widgets/MailWidget'), { name: 'MailWidget' });
const ChantierWidget = lazyWithRetry(() => import('../widgets/ChantierWidget'), { name: 'ChantierWidget' });
const NightTranslateWidget = lazyWithRetry(() => import('../widgets/NightTranslateWidget'), { name: 'NightTranslateWidget' });
const ChatImportWidget = lazyWithRetry(() => import('../widgets/ChatImportWidget'), { name: 'ChatImportWidget' });
// Reached ONLY through this lazy boundary: the widget imports a settings page
// component, and `components/settings/pages/` is a denied prefix for the boot
// graph (bootImportsDrift.test.ts).
const DevStationWidget = lazyWithRetry(() => import('../widgets/dev/DevStationWidget'), { name: 'DevStationWidget' });
const DevStatsWidget = lazyWithRetry(() => import('../widgets/dev/DevDeskWidgets').then((m) => ({ default: m.DevStatsWidget })), { name: 'DevStatsWidget' });
const DevPublishedAppsWidget = lazyWithRetry(() => import('../widgets/dev/DevDeskWidgets').then((m) => ({ default: m.DevPublishedAppsWidget })), { name: 'DevPublishedAppsWidget' });
const DevWorkAppsWidget = lazyWithRetry(() => import('../widgets/dev/DevDeskWidgets').then((m) => ({ default: m.DevWorkAppsWidget })), { name: 'DevWorkAppsWidget' });
const DevKanbanWidget = lazyWithRetry(() => import('../widgets/dev/DevDeskWidgets').then((m) => ({ default: m.DevKanbanWidget })), { name: 'DevKanbanWidget' });
const DataWidget = lazyWithRetry(() => import('../widgets/DataWidget'), { name: 'DataWidget' });
const P2PWidget = lazyWithRetry(() => import('../widgets/P2PWidget'), { name: 'P2PWidget' });
const FounderMessagesWidget = lazyWithRetry(() => import('../widgets/FounderMessagesWidget'), { name: 'FounderMessagesWidget' });

/** Widget ID — string-based to support dynamic instances (e.g. chat-1, chat-2) */
export type WidgetId = string;

export interface WidgetState {
  id: WidgetId;
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  zIndex: number;

  // Custom Cartridge properties
  isPlugin?: boolean;
  pluginId?: string;
  pluginName?: string;
  widgetName?: string;
  /** The cartridge widget's declared glyph — see CustomPluginWidget.icon. */
  pluginIcon?: string;
  entrypointUrl?: string;
  /**
   * A window of a cartridge's board (lib/cartridgeBoard): the cartridge id. Carried by the window
   * and saved with the layout, so « close one, the board closes » survives a reload (an in-memory
   * list did not: field, 08/10, « ça marche pas »).
   */
  boardOf?: string;
  /** A window a board opened HERE closed while it is open: the cartridge id. It comes back with the board's close. */
  boardHid?: string;

  /** For chat widgets spawned focused on a graph node (Neural Map → "open a chat here"). */
  initialFocusedNode?: FocusedNode;

  /** [THEIA lot 2.7] For images-* viewer instances: paths only, never pixels
   *  (the layout file persists these — a data URL here would bloat it). */
  imagePaths?: string[];
  imageIndex?: number;

  /** [THEIA §13] For imgedit-* instances: ids + names only, thumbnails are
   *  re-fetched by the widget (the imagePaths bloat lesson, verbatim). */
  editWorkspaceId?: string;
  editImages?: Array<{ chronicleId: number; fileName: string; filePath: string | null }>;

  /**
   * For note-* instances: the ONE note this window holds, pulled out of the
   * Notes app to be written on its own (notes/detachedNotes).
   *
   * A path and a name, never the text: the layout file persists this row, and
   * the note's content belongs on disk — where it already is.
   */
  notePath?: string;
  noteTitle?: string;

  /**
   * For dataw-* instances (doc 130): the SPEC this window draws, as data. The
   * rows are never stored here: main reads them from the declared folder at
   * every open, so the layout file holds a description, not a copy.
   */
  dataSpec?: unknown;

  /**
   * Kept above every other window of the board (doc 156 lot 2). Saved with the
   * layout; the DRAWN z comes from canvasZOrder.drawnZ, the stored zIndex is
   * never raised for it.
   */
  onTop?: boolean;
}

export interface CustomPluginWidget {
  id: string;
  name: string;
  defaultWidth?: number;
  defaultHeight?: number;
  /**
   * The window's glyph, from `widgets[].icon` in mnemo-plugin.json. One emoji
   * or symbol. Without it a cartridge window wears the shell's default diamond,
   * which every other cartridge wears too — so from across the canvas they are
   * all the same rectangle (field 2026-08-26).
   */
  icon?: string;
  /**
   * `false`: a plain launch does not open this window; only a board request
   * (`canvas.openBoard`, lib/cartridgeBoard) does. MnemoClio's exploded view
   * declares its map, timeline and panel this way beside its single window.
   */
  openOnLaunch?: boolean;
}

export interface CustomPluginDetail {
  id: string;
  /** Opened as part of a board being set up: an already-open window is NOT flown to. */
  quiet?: boolean;
  /**
   * A board request: open exactly these declared widgets, a new one at its
   * rect (world units), instead of the widgets a plain launch opens. A window
   * already open keeps the place the person gave it.
   */
  board?: ReadonlyArray<{ id: string; x: number; y: number; w: number; h: number }>;
  /** A layout asked as shares of the view: an open window goes to its rect too (the press IS « arrange »). */
  boardArrange?: boolean;
  /** An orb asked: the window lands and is framed beside her, never under her (doc 159 §7). */
  besideOrb?: boolean;
  manifest: {
    name: string;
    displayName?: string;
    widgets?: CustomPluginWidget[];
    entrypoints?: {
      renderer?: string;
    };
  };
}

export const INITIAL_WIDGETS: WidgetState[] = [
  // Never visible on boot; this row exists so the DOCK opens the studio at a
  // size it can be worked in. Without it a new widget lands at 340×440, under
  // its own minimum width, and opens already fighting its shell.
  { id: 'image-studio', x: 140, y: 80, w: 900, h: 660, visible: false, zIndex: 1 },
  // A wall of pictures beside its places and its preview: three columns that
  // need the room, or the dock opens it at 340×440 showing one tile.
  { id: 'explorer', x: 120, y: 60, w: 1180, h: 760, visible: false, zIndex: 1 },
  // A stage between a list and its controls (doc 181): three columns that need the room.
  { id: 'avatar-studio', x: 120, y: 60, w: 1180, h: 760, visible: false, zIndex: 1 },
  // The videos agents asked about, side by side with the answer (doc 196): a stage and a list.
  { id: 'review', x: 120, y: 60, w: 1180, h: 760, visible: false, zIndex: 1 },
  // [doc 200] Where each piece of a film stands: a list beside a wide board.
  { id: 'film-projects', x: 100, y: 50, w: 1240, h: 800, visible: false, zIndex: 1 },
  // [doc 196 §20] The encoding queue on its own: the copy being made, the time left.
  { id: 'encode-queue', x: 160, y: 80, w: 560, h: 620, visible: false, zIndex: 1 },
  // [doc 245] VideoNote: a note, a folder or a tag becomes a video; the script review needs the width.
  { id: 'videonote', x: 120, y: 60, w: 1100, h: 800, visible: false, zIndex: 1 },
  { id: 'video-dub', x: 120, y: 60, w: 1280, h: 820, visible: false, zIndex: 1 },
  { id: 'energy', x: 160, y: 80, w: 760, h: 640, visible: false, zIndex: 1 },
  // [doc 243] Check a suspicious message: paste it, get a level and its reasons.
  { id: 'scam-check', x: 180, y: 90, w: 640, h: 680, visible: false, zIndex: 1 },
  { id: 'phonebox', x: 200, y: 100, w: 560, h: 640, visible: false, zIndex: 1 },
  // [doc 207] The orb's notebook: what the decision model flagged, the labels, the share.
  { id: 'orb-notebook', x: 140, y: 70, w: 1180, h: 780, visible: false, zIndex: 1 },
  { id: 'series', x: 90, y: 40, w: 1280, h: 820, visible: false, zIndex: 1 },
  { id: 'captures', x: 110, y: 60, w: 1180, h: 760, visible: false, zIndex: 1 },
  // [doc 208 §5.12] A graphify project's graph beside what code.impact says of the node clicked.
  { id: 'code-graph', x: 110, y: 50, w: 1180, h: 760, visible: false, zIndex: 1 },
  { id: 'chat',   x: 120, y: 60,  w: 340, h: 440, visible: false, zIndex: 1 },
  { id: 'neural', x: 480, y: 60,  w: 820, h: 600, visible: false, zIndex: 2 },
  { id: 'mnemohub', x: 200, y: 100, w: 800, h: 600, visible: false, zIndex: 3 },
  // Tall by default, and anchored high enough to actually be tall: the panel is
  // a vertical stack and the old 240px frame showed about one card of it.
  { id: 'dev-diagnostics', x: 500, y: 40, w: 520, h: 820, visible: false, zIndex: 7 },
  // Two panels side by side on a first open (problems and stream): the size
  // DevLogsWidget gives its shell, which CONVENTIONS §15.4 holds this row to.
  { id: 'dev-logs', x: 280, y: 110, w: 820, h: 540, visible: false, zIndex: 10 },
  // The Dev desktop's station (doc 131): opened by « Open the Dev desktop », never from the dock.
  { id: 'dev-station', x: 60, y: 60, w: 420, h: 560, visible: false, zIndex: 24 },
  // The Hub's creator dashboard split into four windows around the station.
  { id: 'dev-stats', x: 500, y: 60, w: 1100, h: 170, visible: false, zIndex: 25 },
  { id: 'dev-apps-published', x: 500, y: 250, w: 540, h: 560, visible: false, zIndex: 26 },
  { id: 'dev-apps-work', x: 1060, y: 250, w: 540, h: 560, visible: false, zIndex: 27 },
  { id: 'dev-kanban', x: 60, y: 830, w: 1540, h: 380, visible: false, zIndex: 28 },
  { id: 'wallet', x: 200, y: 150, w: 320, h: 240, visible: false, zIndex: 12 },
  { id: 'epiphany-viewer', x: 800, y: 120, w: 420, h: 520, visible: false, zIndex: 13 },
  { id: 'dream-state', x: 260, y: 80, w: 560, h: 620, visible: false, zIndex: 19 },
  { id: 'notes',  x: 180, y: 80,  w: 750, h: 550, visible: false, zIndex: 14 },
  { id: 'governance', x: 160, y: 70, w: 780, h: 600, visible: false, zIndex: 15 },
  // Closed on boot like every other row: a first board that opens an empty
  // to-do list shows a window with nothing in it before anything was asked.
  { id: 'todo', x: 150, y: 120, w: 350, h: 460, visible: false, zIndex: 16 },
  { id: 'agenda', x: 550, y: 120, w: 360, h: 480, visible: false, zIndex: 20 },
  { id: 'recorder', x: 620, y: 160, w: 380, h: 520, visible: false, zIndex: 21 },
  { id: 'mail', x: 580, y: 100, w: 400, h: 560, visible: false, zIndex: 30 },
  { id: 'chantier', x: 160, y: 120, w: 780, h: 520, visible: false, zIndex: 30 },
  { id: 'night-translate', x: 200, y: 140, w: 720, h: 560, visible: false, zIndex: 30 },
  // A reading window before it is an importing one: the counts, the skips
  // and the conversation itself have to fit above the fold (doc 118 §11).
  { id: 'chat-import', x: 200, y: 90, w: 940, h: 720, visible: false, zIndex: 23 },
  // A tall stack (status, four steps, the vault list, the peers): at the
  // 340×440 fallback it opens showing the first step and a scrollbar.
  { id: 'p2p', x: 520, y: 100, w: 440, h: 640, visible: false, zIndex: 22 },
  // The conversations with the founder (doc 101 §14): a list beside a thread.
  { id: 'founder-messages', x: 260, y: 90, w: 720, h: 540, visible: false, zIndex: 29 },
  { id: 'settings', x: 220, y: 80, w: 780, h: 580, visible: false, zIndex: 17 },
  { id: 'skills', x: 240, y: 90, w: 460, h: 600, visible: false, zIndex: 18 },
];

/** Placeholder shown while a lazily-loaded widget chunk is fetched — branded ∞
 *  loader, only actually visible for the heavier chunks (e.g. the Neural Map's
 *  three.js bundle); tiny widgets load before it can paint. */
function WidgetLoadingFallback({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <div style={{
      position: 'absolute', left: x, top: y, width: w, height: h,
      border: '1px solid var(--border-subtle)', borderRadius: 12,
      background: 'var(--bg-panel, rgba(10,12,20,0.55))',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      pointerEvents: 'none',
    }}>
      <InfinityLoader size={72} />
    </div>
  );
}

/**
 * The box a crashed window is shown in — the window's own rectangle, so the
 * rest of the board is untouched.
 *
 * Field 2026-09-12: opening Notes in dev threw `Failed to fetch dynamically
 * imported module` from the lazy chunk, and with no boundary between here and
 * App's the WHOLE canvas was replaced by one crash screen — every window, the
 * plane, the dock, gone because one chunk did not arrive. Twice, three minutes
 * apart. The report Tony filed named `<LazyRetry(NotesWidget)>` at the top of
 * the stack and `ErrorBoundary` around `SpatialCanvas` at the bottom, with
 * nothing in between.
 *
 * Same geometry as WidgetLoadingFallback on purpose — the card appears exactly
 * where the loader was, so the failure is legible as "this window", not as
 * something that happened to the desktop. It keeps the window's own zIndex and
 * takes pointer events (the loader wants neither: it has no controls, and it
 * must not eat a click meant for the board underneath).
 */
function WidgetCrashFrame(
  { x, y, w, h, zIndex, children }:
  { x: number; y: number; w: number; h: number; zIndex: number; children: ReactNode },
) {
  return (
    <div
      data-widget-crash
      style={{
        position: 'absolute', left: x, top: y, width: w, height: h, zIndex,
        border: '1px solid var(--border-subtle)', borderRadius: 12,
        background: 'var(--bg-panel, rgba(10,12,20,0.85))',
        overflow: 'auto',
      }}
    >
      {children}
    </div>
  );
}

interface CanvasWidgetsProps {
  widgets: WidgetState[];
  /**
   * Which desktop these windows belong to — part of every window's React key.
   *
   * 🚨 Two desktops may each own a `notes`, and React reconciles by key: with
   * the bare widget id, that one component INSTANCE would survive the switch
   * and the perso desktop would open on the note the pro one was reading. The
   * position and the size resync on their own (WidgetShell listens), but the
   * content inside does not — and a world that keeps the other world's state is
   * not a separate world.
   */
  worldKey: string;
  /** Boot mount cascade (SpatialCanvas): visible widgets held back from the
   *  render tree until the stagger timer releases them, so a restored layout
   *  doesn't fetch+mount every widget chunk in the same beat. */
  deferredMounts: ReadonlySet<WidgetId>;
  activeWidgetId: WidgetId | null;
  /**
   * Solo mode: the one window on screen, everything else out of the way.
   *
   * The others are UNMOUNTED rather than hidden, which is the point: a solo
   * that only lowered their opacity would keep forty widgets rendering behind
   * a transparent sheet.
   */
  soloWidgetId: WidgetId | null;
  /**
   * The window on fullscreen, or null. Its drawn z goes to every shell through
   * the host, and the windows below it hide their panel (widgetHost).
   */
  maximizedWidgetId?: WidgetId | null;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  onReset: () => void;
  spawnChat: () => void;
  bringToFront: (id: WidgetId) => void;
  closeWidget: (id: WidgetId) => void;
  /** The ✕ on a chat's focused-node badge — writes to the ROW (focusedNodeRow.ts). */
  clearFocusedNode: (id: WidgetId) => void;
  updatePosition: (id: WidgetId, x: number, y: number) => void;
  updateSize: (id: WidgetId, w: number, h: number) => void;
  showGuides: (gx: number | null, gy: number | null) => void;
  onWidgetModeChange: (id: WidgetId, mode: 'normal' | 'mini' | 'max') => void;
  getOthers: (id: WidgetId) => WidgetRect[];
}

/**
 * 🚨 Memoised on purpose. Every prop below is stable by construction in
 * SpatialCanvas (`useCallback`, or state that only moves on a real layout
 * change), so a re-render of the controller for something this layer cannot see
 * — the guides, the assistant, a keybinding reload — no longer walks through
 * every open window. Adding a prop here means giving it a stable identity up
 * there, or this memo quietly stops doing anything.
 */
/**
 * Widget ids already reported as unrenderable, so the warning below is said
 * ONCE per id per session rather than on every painted frame.
 *
 * Module-level rather than a ref: the point is one line per id for the whole
 * run, and this component is remounted by every desktop switch.
 */
const unrenderable = new Set<string>();

function CanvasWidgets({
  widgets, worldKey, deferredMounts, activeWidgetId, soloWidgetId, maximizedWidgetId, canvasRef, onReset, spawnChat,
  bringToFront, closeWidget, clearFocusedNode, updatePosition, updateSize, showGuides,
  onWidgetModeChange, getOthers,
}: CanvasWidgetsProps) {
  // Published once for every shell below, instead of threaded through each
  // widget component: fifteen of the sixteen used to drop it (widgetHost).
  const fullscreenZ = fullscreenDrawnZ(widgets, maximizedWidgetId);
  const hostValue = useMemo(
    () => ({ onModeChange: onWidgetModeChange, fullscreenZ }),
    [onWidgetModeChange, fullscreenZ],
  );

  return (
    <WidgetHostProvider value={hostValue}>
      <AnimatePresence>
        {widgets.map(widget => {
          if (!widget.visible || deferredMounts.has(widget.id)) return null;
          if (soloWidgetId && widget.id !== soloWidgetId) return null;
          const sharedProps = {
            id:          widget.id,
            isActive:    widget.id === activeWidgetId,
            initialX:    widget.x,
            initialY:    widget.y,
            zIndex:      drawnZ(widget, widgets),
            canvasRef,
            others:      getOthers(widget.id),
            onFocus:     () => bringToFront(widget.id),
            onClose:     () => closeWidget(widget.id),
            onDragEnd:   (x: number, y: number) => updatePosition(widget.id, x, y),
            onResizeEnd: (w: number, h: number) => updateSize(widget.id, w, h),
            onGuide:     showGuides,
            onModeChange: (mode: 'normal' | 'mini' | 'max') => onWidgetModeChange(widget.id, mode),
          };

          let body: ReactNode = null;
          if (widget.id === 'vault') body = <VaultWidget {...sharedProps} />;
          else if (widget.id === 'neural') body = <NeuralMapWidget {...sharedProps} />;
          else if (widget.id === 'mnemohub') body = <MnemohubWidget {...sharedProps} />;
          else if (widget.id === 'wallet') body = <WalletWidget {...sharedProps} />;
          else if (widget.id === 'notes') body = <NotesWidget {...sharedProps} />;
          else if (widget.id === 'todo') body = <TodoWidget {...sharedProps} />;
          else if (widget.id === 'agenda') body = <AgendaWidget {...sharedProps} />;
          else if (widget.id === 'recorder') body = <RecorderWidget {...sharedProps} />;
          else if (widget.id === 'mail') body = <MailWidget {...sharedProps} />;
          else if (widget.id === 'chantier') body = <ChantierWidget {...sharedProps} />;
          else if (widget.id === 'night-translate') body = <NightTranslateWidget {...sharedProps} />;
          else if (widget.id === 'chat-import') body = <ChatImportWidget {...sharedProps} />;
          else if (widget.id === 'p2p') body = <P2PWidget {...sharedProps} />;
          else if (widget.id === 'founder-messages') body = <FounderMessagesWidget {...sharedProps} />;
          else if (widget.id === 'skills') body = <SkillsWidget {...sharedProps} />;
          else if (widget.id === 'governance') body = <GovernanceWidget {...sharedProps} />;
          else if (widget.id === 'settings') body = <SettingsWidget {...sharedProps} onReset={onReset} />;
          else if (widget.id === 'epiphany-viewer') body = <EpiphanyWidget {...sharedProps} />;
          else if (widget.id === 'dream-state') body = <DreamWidget {...sharedProps} />;
          else if (widget.id === 'dev-diagnostics') body = <DevDiagnosticsWidget {...sharedProps} />;
          else if (widget.id === 'dev-logs') body = <DevLogsWidget {...sharedProps} />;
          else if (widget.id === 'dev-station') body = <DevStationWidget {...sharedProps} />;
          else if (widget.id === 'dev-stats') body = <DevStatsWidget {...sharedProps} />;
          else if (widget.id === 'dev-apps-published') body = <DevPublishedAppsWidget {...sharedProps} />;
          else if (widget.id === 'dev-apps-work') body = <DevWorkAppsWidget {...sharedProps} />;
          else if (widget.id === 'dev-kanban') body = <DevKanbanWidget {...sharedProps} />;
          else if (widget.isPlugin && widget.pluginId && widget.pluginName && widget.widgetName && widget.entrypointUrl) {
            body = (
              <PluginWidget
                pluginId={widget.pluginId}
                pluginName={widget.pluginName}
                widgetName={widget.widgetName}
                icon={widget.pluginIcon}
                entrypointUrl={widget.entrypointUrl}
                {...sharedProps}
                initW={widget.w}
                initH={widget.h}
              />
            );
          }
          // All chat-* IDs and the original 'chat' render as ChatWidget
          else if (widget.id === 'chat' || widget.id.startsWith('chat-'))
            body = (
              <ChatWidget
                {...sharedProps}
                onSpawnChat={spawnChat}
                initialFocusedNode={widget.initialFocusedNode}
                onClearFocusedNode={() => clearFocusedNode(widget.id)}
              />
            );
          // [THEIA lot 2.7] images-* → the in-app viewer (multi-instance, chat convention)
          else if (widget.id.startsWith('images-') && widget.imagePaths?.length)
            body = <ImageViewerWidget {...sharedProps} paths={widget.imagePaths} startIndex={widget.imageIndex ?? 0} />;
          // [THEIA §13] imgedit-* → the edit room (multi-instance, viewer convention)
          else if (widget.id.startsWith('imgedit-') && widget.editImages?.length && widget.editWorkspaceId)
            body = <ImageEditWidget {...sharedProps} workspaceId={widget.editWorkspaceId} items={widget.editImages} />;
          // [THEIA §13] The gallery — pure image browsing, singleton
          else if (widget.id === 'gallery')
            body = <ImageGalleryWidget {...sharedProps} />;
          // [doc 174] The local explorer — folders, films, sounds, memory on top
          else if (widget.id === 'explorer')
            body = <ExplorerWidget {...sharedProps} />;
          // [doc 181] The Avatar Studio — the assistant's faces, voices, desktops
          else if (widget.id === 'avatar-studio')
            body = <AvatarStudioWidget {...sharedProps} />;
          // [doc 196] The review panel — an agent's video, the answer, the publishing
          else if (widget.id === 'review')
            body = <ReviewWidget {...sharedProps} />;
          // [doc 200] The Films window — each film's pieces, their state and their checks.
          else if (widget.id === 'film-projects')
            body = <FilmProjectsWidget {...sharedProps} />;
          // [doc 196 §20] The encoding queue — "under N MB" copies, the time left.
          else if (widget.id === 'encode-queue')
            body = <EncodeQueueWidget {...sharedProps} />;
          // [doc 245] VideoNote — the source, the design, the script review, the film.
          else if (widget.id === 'videonote')
            body = <VideoNoteWidget {...sharedProps} />;
          else if (widget.id === 'video-dub')
            body = <DubWidget {...sharedProps} />;
          else if (widget.id === 'energy')
            body = <EnergyWidget {...sharedProps} />;
          else if (widget.id === 'scam-check')
            body = <ScamCheckWidget {...sharedProps} />;
          else if (widget.id === 'phonebox')
            body = <PhoneBoxWidget {...sharedProps} />;
          // [doc 207] The orb's notebook — label what d1 flagged, see the numbers, share chosen lines.
          else if (widget.id === 'orb-notebook')
            body = <OrbNotebookWidget {...sharedProps} />;
          // [doc 211] Slide series an agent pushed, each slide with its versions.
          else if (widget.id === 'series')
            body = <SeriesWidget {...sharedProps} />;
          else if (widget.id === 'captures')
            body = <CapturesWidget {...sharedProps} />;
          // [doc 208 §5.12] The Code graph: a graphify graph read a slice at a time, code.impact beside it.
          else if (widget.id === 'code-graph')
            body = <CodeGraphWidget {...sharedProps} />;
          // [doc 68] The room where images are MADE — its own window, so a
          // conversation with her about a picture can sit next to the gallery
          // that will receive it.
          else if (widget.id === 'image-studio')
            body = <ImageStudioWidget {...sharedProps} />;
          // note-* → one note pulled out of the Notes app, edited in isolation.
          // A row with no `notePath` renders NOTHING rather than an empty
          // editor: a window that opened on no file would autosave its own
          // emptiness over whatever it was supposed to be holding.
          else if (widget.id.startsWith('note-') && widget.notePath)
            body = <DetachedNoteWidget {...sharedProps} path={widget.notePath} initialTitle={widget.noteTitle} />;
          // noteview-* → the same one note, READ-ONLY. A separate id rather than
          // a flag on note-*: a reader that can quietly become an editor is
          // exactly the thing this window exists not to be.
          else if (widget.id.startsWith('noteview-') && widget.notePath)
            body = <NoteReaderWidget {...sharedProps} path={widget.notePath} initialTitle={widget.noteTitle} />;
          // mediaview-* → a picture or a video an agent asked the board to show (showMedia), read-only.
          else if (widget.id.startsWith('mediaview-') && widget.notePath)
            body = <MediaViewerWidget {...sharedProps} path={widget.notePath} initialTitle={widget.noteTitle} />;
          // explorernote-* → a file of a place (note, text, PDF) in its own
          // window, edited with the explorer's editor. Same rule as note-*: no
          // path, no window.
          else if (widget.id.startsWith('explorernote-') && widget.notePath)
            body = <ExplorerNoteWidget {...sharedProps} path={widget.notePath} name={widget.noteTitle} />;
          // agendaday-YYYY-MM-DD → one day of the calendar in its own window. The
          // id IS the day; an id that is not a day renders nothing and is
          // reported below like any other unrenderable row.
          else if (widget.id.startsWith(AGENDA_DAY_WIDGET_PREFIX) && dayKeyOfAgendaDayWidget(widget.id))
            body = <AgendaDayWidget {...sharedProps} dayKey={dayKeyOfAgendaDayWidget(widget.id) as string} />;
          // dataw-* → a window drawn from a spec (doc 130). A row without a spec
          // is reported below like any other unrenderable row.
          else if (widget.id.startsWith(DATA_WIDGET_PREFIX) && widget.dataSpec !== undefined)
            body = <DataWidget {...sharedProps} spec={widget.dataSpec} initW={widget.w} initH={widget.h} />;

          if (!body) {
            // 🚨 Rule 7 forbids a silent catch, and a silent SKIP is the same
            // thing with better manners: a row that matches no branch here
            // disappears from the plane while staying in the saved layout, so
            // it disappears again at every boot, and the only report anyone can
            // make is « ma fenêtre a disparu ».
            //
            // ⚠️ Once per id per session, not per render — this sits inside a
            // map that runs on every frame the canvas paints.
            //
            // ⚖️ The `note-*` row with no path just above is the one DELIBERATE
            // exception and carries its own reason, so it is not reported here.
            const deliberate = (widget.id.startsWith('note-') || widget.id.startsWith('noteview-') || widget.id.startsWith('explorernote-')) && !widget.notePath;
            if (!deliberate && !unrenderable.has(widget.id)) {
              unrenderable.add(widget.id);
              console.warn(
                `[CANVAS] no renderer for widget "${widget.id}" — it is in the saved layout and will not be drawn`,
              );
            }
            return null;
          }
          // One window's failure is one window's failure. The boundary sits
          // INSIDE the Suspense: React routes a thrown thenable past error
          // boundaries to the nearest Suspense, and the rejection that comes
          // after it to the nearest boundary above the throw — which is now
          // this one, and no longer App's around the whole canvas.
          //
          // The label is what is actually KNOWN about a window whose code
          // never arrived: its id, or the name a cartridge's manifest already
          // gave us. Every widget's human title lives inside the chunk that
          // failed to load, so naming it here would be inventing it.
          return (
            <Suspense key={`${worldKey}:${widget.id}`} fallback={<WidgetLoadingFallback x={widget.x} y={widget.y} w={widget.w} h={widget.h} />}>
              <ErrorBoundary
                fallbackLabel={widget.widgetName ?? widget.pluginName ?? widget.id}
                surface={widgetReportSurface(widget)}
                wrapFallback={(fallback) => (
                  <WidgetCrashFrame x={widget.x} y={widget.y} w={widget.w} h={widget.h} zIndex={drawnZ(widget, widgets)}>
                    {fallback}
                  </WidgetCrashFrame>
                )}
              >
                {body}
              </ErrorBoundary>
            </Suspense>
          );
        })}
      </AnimatePresence>
    </WidgetHostProvider>
  );
}

export default memo(CanvasWidgets);
