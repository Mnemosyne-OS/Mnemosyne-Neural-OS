// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCanvasOpenEvents — every "open this on the canvas" request that arrives as
 * a DOM EVENT rather than a click: launch a cartridge, open a note, spawn a
 * chat, open the skills panel, settings, or the wallet.
 *
 * They are events because the sender is somewhere else entirely — the nav rail,
 * a cartridge inside its iframe, a voice command, the main process. A callback
 * would mean every one of those knowing the canvas; an event means none of them
 * does.
 *
 * Each listener places a widget and returns its own cleanup, which is the part
 * that matters: a canvas remount would otherwise stack a second listener and
 * open two of everything.
 */
import { useEffect, useRef } from 'react';
import { namesFromManifest } from '../../lib/cartridgeNames';
import type { WidgetState, CustomPluginDetail, CustomPluginWidget } from './CanvasWidgets';
import type { PersistedWidget } from '../../hooks/useLayoutPersistence';
import type { FocusedNode } from '../widgets/chat/chatTypes';
import { cartridgeEntrypointUrl } from '../../lib/cartridgeUrl';
import { widgetsOpenedOnLaunch } from '../../lib/cartridgeBoard';
import { nextZ, currentZ, setZCounter } from './canvasZOrder';
import { centeredOpenRect, ensureVisiblePosition, fitInCurrentView, requestWidgetFocus, landBesideOrb, OPEN_VAULT_EVENT, getFullscreenWidgetId, isCanvasNeutralized } from './canvasPan';
import { requestWidgetMode } from '../../lib/keybindings';
import { OPEN_HUB_EVENT } from '../../lib/hubDeepLink';
import { OPEN_CHAT_IMPORT_EVENT } from '../widgets/chatimport/exportHandoff';
import { modelLinkSettings, openSettingsAt, startAgentSettingsBridge } from '../../lib/settingsDeepLink';
import { OPEN_FILE_NOTE_EVENT, PREVIEW_NOTE_EVENT, VIEW_MEDIA_EVENT, requestFileNoteWindow, sameNotePath } from '../../lib/noteDeepLink';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { loadWidgetGeometry, saveWidgetGeometry } from '../widgets/widgetGeometryStore';
import { ATTACH_DOCUMENT_EVENT, type AttachDocumentDetail } from '../../lib/chatDocumentDoor';
import { isCanvasBootSettled, subscribePlaneLookable } from './canvasPan';
import { OPEN_AGENDA_DAY_EVENT, agendaDayFromEvent, agendaDayWidgetId } from '../../lib/plannerDeepLink';
import { DATA_WIDGET_PREFIX, DATA_WIDGET_SPEC_EVENT, OPEN_DATA_WIDGET_EVENT, batchGrid, type DataWidgetSpecDetail, dataWidgetDefaultSize, dataWidgetSpecsFromEvent, openDataWidgets } from '../../lib/dataWidgetDeepLink';

/**
 * [doc 207 §11.6] Written here, not imported from lib/orbNotebookDeepLink: this
 * hook is on the boot graph and that module would be one file more at startup
 * (bootImportsDrift). useCanvasOpenEvents.orbNotebook.test fires the lib's
 * sender, so the two names cannot drift apart.
 */
const OPEN_ORB_NOTEBOOK_EVENT = 'mnemo:open-orb-notebook';
/** [doc 245] Same reason: lib/videoNoteDeepLink's name, held by useCanvasOpenEvents.videoNote.test. */
const OPEN_VIDEONOTE_EVENT = 'mnemo:open-videonote';

export interface UseCanvasOpenEventsParams {
  setWidgets: React.Dispatch<React.SetStateAction<WidgetState[]>>;
  spawnChat: (focusedNode?: FocusedNode) => void;
  /** Tells the layout file a row changed that no move/resize will report (an edited spec). */
  markDirty?: () => void;
  /**
   * A launch means « here, where I am »: closes the cartridge's windows open on
   * the OTHER desktops and returns their records, so the window opens on this
   * desktop with the size it had (useDesktops.takeCartridge). Absent = one
   * desktop, nothing to take.
   */
  takeFromOtherDesktops?: (pluginId: string) => PersistedWidget[];
}

export function useCanvasOpenEvents({ setWidgets, spawnChat, markDirty, takeFromOtherDesktops }: UseCanvasOpenEventsParams) {
  // « Open with Mnemosyne »: a file handed over by the OS becomes a file window
  // through OPEN_FILE_NOTE_EVENT, which this hook listens for below.
  useOpenWithFiles();
  // Read at launch time through a ref: the canvas passes a fresh arrow each
  // render, and the mount-once listener below must not be torn down for it.
  const takeRef = useRef(takeFromOtherDesktops);
  takeRef.current = takeFromOtherDesktops;
  // setWidgets is the canvas's raw useState setter — React guarantees it stable,
  // so listing it in the deps below costs nothing and keeps the rule honest.
  useEffect(() => {
    /** The frame a deferred launch is waiting on, cancelled with the listener. */
    let waitFrame: number | null = null;

    const handleLaunchCartridge = (e: CustomEvent<CustomPluginDetail>) => {
      const plugin = e.detail;
      /**
       * 🚨 A launch from a FULLSCREEN window (the Hub, field 2026-10-10: « tout
       * est bloqué ») gives the screen back first. While a window is maximized
       * the plane is neutralized and the camera refuses every trip, so the app
       * landed behind the Hub and nothing on screen changed. The fullscreen
       * window returns to its normal size through the same road as its own
       * button, and the launch waits until the plane is the real view again —
       * placing it earlier would compute its spot in the neutralized `0 / 1`
       * view. A cartridge whose own window is the fullscreen one is left alone.
       */
      const fullscreen = getFullscreenWidgetId();
      if (fullscreen && !fullscreen.startsWith(`plugin-${plugin.id}-`)) {
        requestWidgetMode(fullscreen, 'normal');
        let frames = 0;
        const wait = () => {
          // Bounded: a window that never leaves fullscreen must not hold the launch forever.
          if (isCanvasNeutralized() && frames++ < 30) { waitFrame = requestAnimationFrame(wait); return; }
          waitFrame = null;
          launch(plugin);
        };
        waitFrame = requestAnimationFrame(wait);
        return;
      }
      launch(plugin);
    };

    const launch = (plugin: CustomPluginDetail) => {
      const { manifest } = plugin;
      // A board request names its windows; a plain launch opens the primary
      // ones (a widget declared `openOnLaunch: false` waits for a board).
      const board = plugin.board;
      const rectOf = (id: string) => board?.find(b => b.id === id);
      const pluginWidgets = board
        ? (manifest.widgets || []).filter(pw => rectOf(pw.id))
        : widgetsOpenedOnLaunch(manifest.widgets || []);
      /**
       * Field, 2026-10-26: relaunched from the Hub on desktop 5, MnemoBudget
       * reopened on the desktop that held its record — not rendered, so the
       * button read as dead and the agent door said « closed ». A person's (or
       * an agent's) launch means the desktop on screen: the windows open
       * elsewhere close there, and the one here takes the size they had. A
       * board places its own windows (doc 143) and a quiet launch (a board
       * opening its apps) is not a request to move anything: both leave the
       * other desktops alone.
       */
      const taken = board || plugin.quiet ? [] : (takeRef.current?.(plugin.id) ?? []);
      if (taken.length) console.info(`[CANVAS] ${plugin.id}: ${taken.length} window(s) brought here from another desktop`);
      const sizeTaken = (wId: string) => taken.find(t => t.id === wId);

      setWidgets(prev => placeLaunch(prev, { plugin, manifest, board, rectOf, pluginWidgets, sizeTaken }));
    };

    window.addEventListener('mnemo:launch-cartridge', handleLaunchCartridge as EventListener);
    return () => {
      window.removeEventListener('mnemo:launch-cartridge', handleLaunchCartridge as EventListener);
      if (waitFrame !== null) cancelAnimationFrame(waitFrame);
    };
    // Mount-once listener: the handler calls the stable toggleWidget via closure.
  }, [setWidgets]);

  useEffect(() => {
    const handleOpenNote = () => {
      setWidgets(prev => {
        const hasNotes = prev.some(w => w.id === 'notes');
        const z = nextZ();
        if (hasNotes) {
          return prev.map(w => w.id === 'notes' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
        } else {
          const pos = ensureVisiblePosition({ x: 180, y: 80, w: 750, h: 550 });
          return [...prev, { id: 'notes', x: pos.x, y: pos.y, w: 750, h: 550, visible: true, zIndex: z }];
        }
      });
    };
    window.addEventListener('mnemo:open-note', handleOpenNote);
    return () => window.removeEventListener('mnemo:open-note', handleOpenNote);
  }, [setWidgets]);

  useEffect(() => {
    // Spawn a fresh chat on request (e.g. the Neural Map right-click → "open a
    // chat here"). If a node is supplied, the chat opens focused on its memory.
    const handleSpawnChat = (e: Event) => {
      const node = (e as CustomEvent).detail?.node as FocusedNode | undefined;
      spawnChat(node ?? undefined);
    };
    window.addEventListener('mnemo:spawn-chat', handleSpawnChat as EventListener);
    return () => window.removeEventListener('mnemo:spawn-chat', handleSpawnChat as EventListener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setWidgets]);

  /**
   * "Pull this note out of the Notes app" (notes/detachedNotes).
   *
   * 🚨 ONE window per note, never two. A second window on the same file would
   * be a second autosaving editor over it, and the one that saved last would
   * write over the other's paragraph with no merge and no warning. So a request
   * for a note that already has a window FRONTS that window and flies to it,
   * exactly as the dock does for a widget that is already open.
   *
   * Centred and sized against the zoom (`centeredOpenRect`): a window asked for
   * by a button has one job, and 620 world px seen at 22% cannot do it.
   */
  /**
   * "Show me this note" — read-only, one window per path, nothing else opened.
   *
   * Same shape as the detached editor above and deliberately NOT the same
   * window: `note-*` is an editor that saves, `noteview-*` never writes. A
   * reader that could quietly become an editor is the reason this is a second
   * id rather than a flag on the first.
   */
  useEffect(() => {
    const handlePreviewNote = (e: Event) => {
      const detail = (e as CustomEvent).detail as { path?: string; title?: string } | undefined;
      const path = typeof detail?.path === 'string' ? detail.path : '';
      if (!path) return;
      const title = typeof detail?.title === 'string' ? detail.title : undefined;
      setWidgets(prev => {
        setZCounter(Math.max(currentZ(), ...prev.map(w => w.zIndex)));
        const z = nextZ();
        const already = prev.find(w => w.notePath === path && w.id.startsWith('noteview-'));
        if (already) {
          requestWidgetFocus(already.id);
          return prev.map(w => w.id === already.id
            ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z }
            : w);
        }
        const id = `noteview-${Date.now()}`;
        const rect = centeredOpenRect(560, 480);
        requestWidgetFocus(id);
        return [...prev, {
          id, x: rect.x, y: rect.y, w: rect.w, h: rect.h, visible: true, zIndex: z,
          notePath: path, noteTitle: title,
        }];
      });
    };
    window.addEventListener(PREVIEW_NOTE_EVENT, handlePreviewNote as EventListener);
    return () => window.removeEventListener(PREVIEW_NOTE_EVENT, handlePreviewNote as EventListener);
  }, [setWidgets]);

  // A picture or a video the board was asked to show (showMedia): one viewer per file.
  useEffect(() => {
    const handleViewMedia = (e: Event) => {
      const detail = (e as CustomEvent).detail as { path?: string; title?: string } | undefined;
      const path = typeof detail?.path === 'string' ? detail.path : '';
      if (!path) return;
      const title = typeof detail?.title === 'string' ? detail.title : undefined;
      setWidgets(prev => {
        setZCounter(Math.max(currentZ(), ...prev.map(w => w.zIndex)));
        const z = nextZ();
        const already = prev.find(w => w.notePath === path && w.id.startsWith('mediaview-'));
        if (already) {
          requestWidgetFocus(already.id);
          return prev.map(w => w.id === already.id ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
        }
        const id = `mediaview-${Date.now()}`;
        const rect = centeredOpenRect(640, 460);
        requestWidgetFocus(id);
        return [...prev, { id, x: rect.x, y: rect.y, w: rect.w, h: rect.h, visible: true, zIndex: z, notePath: path, noteTitle: title }];
      });
    };
    window.addEventListener(VIEW_MEDIA_EVENT, handleViewMedia as EventListener);
    return () => window.removeEventListener(VIEW_MEDIA_EVENT, handleViewMedia as EventListener);
  }, [setWidgets]);

  useEffect(() => {
    const handleDetachNote = (e: Event) => {
      const detail = (e as CustomEvent).detail as { path?: string; title?: string } | undefined;
      const path = typeof detail?.path === 'string' ? detail.path : '';
      if (!path) return;
      const title = typeof detail?.title === 'string' ? detail.title : undefined;
      setWidgets(prev => {
        // The list is the truth; the counter follows it (the viewer's lesson:
        // a bump computed from a stale counter opens the window BEHIND the one
        // that asked for it).
        setZCounter(Math.max(currentZ(), ...prev.map(w => w.zIndex)));
        const z = nextZ();
        const already = prev.find(w => w.notePath === path && w.id.startsWith('note-'));
        if (already) {
          requestWidgetFocus(already.id);
          return prev.map(w => w.id === already.id
            ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z }
            : w);
        }
        const id = `note-${Date.now()}`;
        const rect = centeredOpenRect(620, 520);
        requestWidgetFocus(id);
        return [...prev, {
          id, x: rect.x, y: rect.y, w: rect.w, h: rect.h, visible: true, zIndex: z,
          notePath: path, noteTitle: title,
        }];
      });
    };
    window.addEventListener('mnemo:detach-note', handleDetachNote as EventListener);
    return () => window.removeEventListener('mnemo:detach-note', handleDetachNote as EventListener);
  }, [setWidgets]);

  /**
   * "Open this file of a place in a window of its own" — the explorer's note
   * editor, one window per file (`explorernote-*`). A second click on the same
   * file fronts the window that has it: two editors over one file would each
   * save over the other's paragraph.
   */
  useEffect(() => {
    const handleFileNote = (e: Event) => {
      const detail = (e as CustomEvent).detail as { path?: string; name?: string } | undefined;
      const path = typeof detail?.path === 'string' ? detail.path : '';
      if (!path) return;
      const name = typeof detail?.name === 'string' && detail.name ? detail.name : (path.split(/[\\/]/).pop() ?? path);
      setWidgets(prev => {
        setZCounter(Math.max(currentZ(), ...prev.map(w => w.zIndex)));
        const z = nextZ();
        const already = prev.find(w => w.id.startsWith('explorernote-') && !!w.notePath && sameNotePath(w.notePath, path));
        if (already) {
          requestWidgetFocus(already.id);
          return prev.map(w => w.id === already.id
            ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z }
            : w);
        }
        const id = `explorernote-${Date.now()}`;
        const rect = centeredOpenRect(720, 620);
        requestWidgetFocus(id);
        return [...prev, {
          id, x: rect.x, y: rect.y, w: rect.w, h: rect.h, visible: true, zIndex: z,
          notePath: path, noteTitle: name,
        }];
      });
    };
    window.addEventListener(OPEN_FILE_NOTE_EVENT, handleFileNote as EventListener);
    return () => window.removeEventListener(OPEN_FILE_NOTE_EVENT, handleFileNote as EventListener);
  }, [setWidgets]);

  /**
   * "Show me this day" — one day of the calendar in a window of its own
   * (lib/plannerDeepLink, AgendaDayWidget).
   *
   * 🚨 ONE window per day, and the id IS the day (`agendaday-YYYY-MM-DD`), so
   * "already open" is an id lookup and a layout row survives a boot as the
   * same window. A request for a day that has one FRONTS it and flies to it,
   * exactly as the dock does for a widget that is already open.
   */
  useEffect(() => {
    const handleOpenAgendaDay = (e: Event) => {
      const key = agendaDayFromEvent(e);
      if (!key) return;
      const id = agendaDayWidgetId(key);
      setWidgets(prev => {
        setZCounter(Math.max(currentZ(), ...prev.map(w => w.zIndex)));
        const z = nextZ();
        const already = prev.find(w => w.id === id);
        if (already) {
          requestWidgetFocus(id);
          return prev.map(w => w.id === id
            ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z }
            : w);
        }
        const rect = centeredOpenRect(340, 420);
        requestWidgetFocus(id);
        return [...prev, { id, x: rect.x, y: rect.y, w: rect.w, h: rect.h, visible: true, zIndex: z }];
      });
    };
    window.addEventListener(OPEN_AGENDA_DAY_EVENT, handleOpenAgendaDay);
    return () => window.removeEventListener(OPEN_AGENDA_DAY_EVENT, handleOpenAgendaDay);
  }, [setWidgets]);

  /**
   * A data widget (doc 130): a window drawn from a SPEC, read by main from a
   * declared folder. One window per distinct spec — the same spec asked twice
   * (a double click, an agent that repeats itself) fronts the window already
   * there instead of stacking a copy.
   *
   * A BATCH (several specs from one « Place ») lays its NEW windows out in a
   * grid centred in the view. 🚨 Only its own windows: arranging every window
   * on the board would move the ones the human placed by hand, a movement
   * nobody asked for (doc 59 §6.10).
   */
  useEffect(() => {
    const handleOpenDataWidget = (e: Event) => {
      const specs = dataWidgetSpecsFromEvent(e);
      if (specs.length === 0) return;
      // One window per distinct spec, in the order asked.
      const members: unknown[] = [];
      for (const spec of specs) {
        const key = JSON.stringify(spec);
        if (!members.some(m => JSON.stringify(m) === key)) members.push(spec);
      }
      setWidgets(prev => {
        setZCounter(Math.max(currentZ(), ...prev.map(w => w.zIndex)));
        const sameAs = (w: WidgetState, spec: unknown) => w.id.startsWith(DATA_WIDGET_PREFIX) && JSON.stringify(w.dataSpec) === JSON.stringify(spec);

        if (members.length === 1) {
          const spec = members[0];
          const already = prev.find(w => sameAs(w, spec));
          const z = nextZ();
          if (already) {
            requestWidgetFocus(already.id);
            return prev.map(w => w.id === already.id ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
          }
          const size = dataWidgetDefaultSize(spec);
          const r = centeredOpenRect(size.w, size.h);
          const id = `${DATA_WIDGET_PREFIX}${Date.now()}-0`;
          requestWidgetFocus(id);
          return [...prev, { id, x: r.x, y: r.y, w: r.w, h: r.h, visible: true, zIndex: z, dataSpec: spec }];
        }

        /**
         * 🚨 A batch is laid out WHOLE where the human is looking, the windows it
         * already had included (field, 27/09: « tout s'est décalé, j'ai dû
         * recentrer » — twelve closed windows reopened where the camera was the
         * first time). The press is the human's, so this movement is asked for.
         * The old rows are REPLACED by fresh ids, not moved: the shell remembers
         * a size per id and would reopen a tile at its old, bigger size.
         */
        const kept = prev.filter(w => !members.some(m => sameAs(w, m)));
        const cols = Math.min(members.length, Math.ceil(Math.sqrt(members.length)));
        const rows = Math.ceil(members.length / cols);
        const GAP = 16;
        const area = centeredOpenRect(cols * 460 + GAP * (cols - 1), rows * 360 + GAP * (rows - 1));
        const slots = batchGrid(members.length, area, GAP);
        const stamp = Date.now();
        const added = members.map((spec, i) => {
          const r = slots[i] as { x: number; y: number; w: number; h: number };
          // A tile never fills a big cell: the window takes its own size, bounded by the cell.
          const pref = dataWidgetDefaultSize(spec);
          return {
            id: `${DATA_WIDGET_PREFIX}${stamp}-${i}`, x: r.x, y: r.y,
            w: Math.min(r.w, pref.w), h: Math.min(r.h, pref.h), visible: true, zIndex: nextZ(), dataSpec: spec,
          };
        });
        // ⛔ No camera trip: the grid is ALREADY centred on the view, and flying
        // to its first window centres that one — the whole batch then sat
        // down-right of where the human was looking (field, 27/09, twice).
        return [...kept, ...added];
      });
    };
    window.addEventListener(OPEN_DATA_WIDGET_EVENT, handleOpenDataWidget);
    return () => window.removeEventListener(OPEN_DATA_WIDGET_EVENT, handleOpenDataWidget);
  }, [setWidgets]);

  // The Atelier applied a new spec to a data window (doc 131 lot 1): the ROW
  // carries it, so it survives a restart. Only a data window, only by its id.
  useEffect(() => {
    const onSpec = (e: Event) => {
      const d = (e as CustomEvent<DataWidgetSpecDetail>).detail;
      if (!d || typeof d.id !== 'string' || !d.id.startsWith(DATA_WIDGET_PREFIX) || !d.spec || typeof d.spec !== 'object') return;
      setWidgets(prev => prev.map(w => (w.id === d.id ? { ...w, dataSpec: d.spec } : w)));
      // Marked from here, not from inside the updater: React may run that later.
      markDirty?.();
    };
    window.addEventListener(DATA_WIDGET_SPEC_EVENT, onSpec);
    return () => window.removeEventListener(DATA_WIDGET_SPEC_EVENT, onSpec);
  }, [setWidgets, markDirty]);

  // The human pressed « Place » on an agent's proposal card (doc 130 lot 2):
  // main pushes the spec, and it takes the same road as any other opening.
  useEffect(() => {
    const off = window.mnemo?.dataWidget?.onPlace?.((specs) => openDataWidgets(specs));
    return () => { off?.(); };
  }, []);

  useEffect(() => {
    const handleOpenSkills = () => {
      setWidgets(prev => {
        const z = nextZ();
        const has = prev.some(w => w.id === 'skills');
        if (has) return prev.map(w => w.id === 'skills' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
        const pos = ensureVisiblePosition({ x: 240, y: 90, w: 460, h: 600 });
        return [...prev, { id: 'skills', x: pos.x, y: pos.y, w: 460, h: 600, visible: true, zIndex: z }];
      });
    };
    window.addEventListener('mnemo:open-skills', handleOpenSkills);
    return () => window.removeEventListener('mnemo:open-skills', handleOpenSkills);
  }, [setWidgets]);

  // [THEIA §13] The image gallery — a singleton like Skills: reopening fronts
  // the existing instance instead of stacking a second grid.
  useEffect(() => {
    const handleOpenGallery = () => {
      setWidgets(prev => {
        const z = nextZ();
        const has = prev.some(w => w.id === 'gallery');
        if (has) return prev.map(w => w.id === 'gallery' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
        const pos = ensureVisiblePosition({ x: 220, y: 80, w: 760, h: 600 });
        return [...prev, { id: 'gallery', x: pos.x, y: pos.y, w: 760, h: 600, visible: true, zIndex: z }];
      });
    };
    window.addEventListener('mnemo:open-gallery', handleOpenGallery);
    return () => window.removeEventListener('mnemo:open-gallery', handleOpenGallery);
  }, [setWidgets]);

  // [doc 181] The Avatar Studio — one at a time, opened from Settings › Profile (or the dock).
  useEffect(() => {
    const handleOpenAvatarStudio = () => {
      setWidgets(prev => {
        const z = nextZ();
        const has = prev.some(w => w.id === 'avatar-studio');
        if (has) return prev.map(w => w.id === 'avatar-studio' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
        const pos = ensureVisiblePosition({ x: 120, y: 60, w: 1180, h: 760 });
        return [...prev, { id: 'avatar-studio', x: pos.x, y: pos.y, w: 1180, h: 760, visible: true, zIndex: z }];
      });
    };
    window.addEventListener('mnemo:open-avatar-studio', handleOpenAvatarStudio);
    return () => window.removeEventListener('mnemo:open-avatar-studio', handleOpenAvatarStudio);
  }, [setWidgets]);

  // 2026-11-14 (GOV-1): « Memory health », opened from Settings ›
  // Governance › Duplicates. The duplicate groups are ruled on in that window
  // only, and it left the default dock on 2026-10-12: the settings tab that
  // carries the detection rules is now its door. One at a time, like the
  // studio above; raised from Settings, so the camera comes too (doc 59 §6.7).
  useEffect(() => {
    const handleOpenGovernance = () => {
      setWidgets(prev => {
        const z = nextZ();
        const has = prev.some(w => w.id === 'governance');
        if (has) return prev.map(w => w.id === 'governance' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
        const pos = ensureVisiblePosition({ x: 160, y: 70, w: 780, h: 600 });
        return [...prev, { id: 'governance', x: pos.x, y: pos.y, w: 780, h: 600, visible: true, zIndex: z }];
      });
      requestWidgetFocus('governance');
    };
    window.addEventListener('mnemo:open-governance', handleOpenGovernance);
    return () => window.removeEventListener('mnemo:open-governance', handleOpenGovernance);
  }, [setWidgets]);

  // [doc 118 §16] Conversations — a provider export dropped on the board opens
  // it, already read (the window takes the path from exportHandoff at mount).
  // One at a time, like the windows above.
  useEffect(() => {
    const handleOpenChatImport = () => {
      setWidgets(prev => {
        const z = nextZ();
        const has = prev.some(w => w.id === 'chat-import');
        if (has) return prev.map(w => w.id === 'chat-import' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
        const pos = ensureVisiblePosition({ x: 200, y: 90, w: 940, h: 720 });
        return [...prev, { id: 'chat-import', x: pos.x, y: pos.y, w: 940, h: 720, visible: true, zIndex: z }];
      });
      requestWidgetFocus('chat-import');
    };
    window.addEventListener(OPEN_CHAT_IMPORT_EVENT, handleOpenChatImport);
    return () => window.removeEventListener(OPEN_CHAT_IMPORT_EVENT, handleOpenChatImport);
  }, [setWidgets]);

  // [doc 207 §11.6] The orb notebook — one at a time, opened from Settings › Voice › Orb (or the dock).
  useEffect(() => {
    const handleOpenOrbNotebook = () => {
      setWidgets(prev => {
        const z = nextZ();
        requestWidgetFocus('orb-notebook');
        const has = prev.some(w => w.id === 'orb-notebook');
        if (has) return prev.map(w => w.id === 'orb-notebook' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
        const pos = ensureVisiblePosition({ x: 140, y: 70, w: 1180, h: 780 });
        return [...prev, { id: 'orb-notebook', x: pos.x, y: pos.y, w: 1180, h: 780, visible: true, zIndex: z }];
      });
    };
    window.addEventListener(OPEN_ORB_NOTEBOOK_EVENT, handleOpenOrbNotebook);
    return () => window.removeEventListener(OPEN_ORB_NOTEBOOK_EVENT, handleOpenOrbNotebook);
  }, [setWidgets]);

  // [doc 245 §11.1] VideoNote — one at a time, opened from the explorer's
  // right-click on a note (or the dock). The note itself travels in
  // lib/videoNoteDeepLink's stash: the window takes it when it mounts.
  useEffect(() => {
    const handleOpenVideoNote = () => {
      setWidgets(prev => {
        const z = nextZ();
        requestWidgetFocus('videonote');
        const has = prev.some(w => w.id === 'videonote');
        if (has) return prev.map(w => w.id === 'videonote' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
        const pos = ensureVisiblePosition({ x: 120, y: 60, w: 1100, h: 800 });
        return [...prev, { id: 'videonote', x: pos.x, y: pos.y, w: 1100, h: 800, visible: true, zIndex: z }];
      });
    };
    window.addEventListener(OPEN_VIDEONOTE_EVENT, handleOpenVideoNote);
    return () => window.removeEventListener(OPEN_VIDEONOTE_EVENT, handleOpenVideoNote);
  }, [setWidgets]);

  // [THEIA lot 2.7] Open the in-app image viewer on a set of paths — raised by
  // the chat's recalled-thumbnails strip. A FRESH instance per open (the
  // chat-* convention): two recalls side by side must not fight over one
  // viewer. Paths only in the payload — pixels are read by the widget itself.
  useEffect(() => {
    const handleOpenImages = (e: Event) => {
      const detail = (e as CustomEvent).detail as { paths?: string[]; startIndex?: number } | undefined;
      const paths = (detail?.paths ?? []).filter((p): p is string => typeof p === 'string' && p.length > 0);
      if (paths.length === 0) return;
      setWidgets(prev => {
        // ABOVE the actual top of the LIST, not just the counter: a focus
        // bump computed from a stale closure can reset the shared counter
        // below a live widget's z (a maximized gallery), and the viewer then
        // opened BEHIND the very widget that asked for it (field 2026-08-24).
        // The list is the truth; the counter follows it.
        setZCounter(Math.max(currentZ(), ...prev.map(w => w.zIndex)));
        const z = nextZ();
        // Centred and sized against the zoom: a viewer asked for by a
        // double-click has one job, and a 158px window (720 world px seen at
        // 22%) does not do it. See centeredOpenRect.
        const rect = centeredOpenRect(720, 560);
        return [...prev, {
          id: `images-${Date.now()}`,
          x: rect.x, y: rect.y, w: rect.w, h: rect.h, visible: true, zIndex: z,
          imagePaths: paths, imageIndex: detail?.startIndex ?? 0,
        }];
      });
    };
    // [doc 68] The image studio, opened from the gallery's toolbar. Sized and
    // centred against the zoom like the viewer: a window you asked for has one
    // job, and 520 world px at 22% is not it.
    const handleOpenStudio = () => {
      setWidgets(prev => {
        const open = prev.find(w => w.id === 'image-studio');
        setZCounter(Math.max(currentZ(), ...prev.map(w => w.zIndex)));
        const z = nextZ();
        if (open) {
          return prev.map(w => w.id === 'image-studio'
            ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z }
            : w);
        }
        const rect = centeredOpenRect(520, 620);
        return [...prev, {
          id: 'image-studio',
          x: rect.x, y: rect.y, w: rect.w, h: rect.h, visible: true, zIndex: z,
        }];
      });
    };
    window.addEventListener('mnemo:open-image-studio', handleOpenStudio);

    window.addEventListener('mnemo:open-images', handleOpenImages as EventListener);
    return () => {
      window.removeEventListener('mnemo:open-images', handleOpenImages as EventListener);
      window.removeEventListener('mnemo:open-image-studio', handleOpenStudio);
    };
  }, [setWidgets]);

  // [THEIA §13] The gallery's « Modifier… » → the edit room. Fresh instance
  // per open (viewer convention); ids + names only in the payload — thumbs
  // are re-fetched by the widget itself.
  useEffect(() => {
    const handleEditImages = (e: Event) => {
      const detail = (e as CustomEvent).detail as {
        workspaceId?: string;
        items?: Array<{ chronicleId: number; fileName: string; filePath: string | null }>;
      } | undefined;
      const workspaceId = detail?.workspaceId;
      const items = (detail?.items ?? []).filter(i => Number.isInteger(i?.chronicleId));
      if (!workspaceId || items.length === 0) return;
      setWidgets(prev => {
        // The list is the truth; the counter follows it (the viewer's lesson).
        setZCounter(Math.max(currentZ(), ...prev.map(w => w.zIndex)));
        const z = nextZ();
        const pos = ensureVisiblePosition({ x: 230, y: 100, w: 620, h: 560 });
        return [...prev, {
          id: `imgedit-${Date.now()}`,
          x: pos.x, y: pos.y, w: 620, h: 560, visible: true, zIndex: z,
          editWorkspaceId: workspaceId, editImages: items,
        }];
      });
    };
    window.addEventListener('mnemo:edit-images', handleEditImages as EventListener);
    return () => window.removeEventListener('mnemo:edit-images', handleEditImages as EventListener);
  }, [setWidgets]);

  // [THEIA §13] The gallery's « send to chat » — ROUTED here so exactly ONE
  // chat receives the images. Every ChatWidget instance listens for its own
  // id; the unrouted broadcast is the router's to claim (review 2026-08-24:
  // with N chats open, an unrouted broadcast attached the collection — and
  // ran the full-res reads — N times). No chat open → spawn one, then route.
  //
  // [DOC-214 D9] A document (the Translator's reports) takes the same road:
  // ATTACH_DOCUMENT_EVENT, routed to the same ONE chat.
  useEffect(() => {
    /**
     * Picks the top visible chat (fronted) or opens one, then re-dispatches to
     * it. The new chat's id and the dispatch live OUTSIDE the state updater:
     * React may run an updater twice (StrictMode), and a second run must
     * neither dispatch again nor name a different chat than the one it creates.
     */
    const routeToChat = (redispatch: (targetId: string) => void) => {
      const spawnId = `chat-${Date.now()}`;
      let sent = false;
      const send = (id: string, delayMs: number) => {
        if (sent) return;
        sent = true;
        setTimeout(() => redispatch(id), delayMs);
      };
      setWidgets(prev => {
        // Same list-truth discipline as handleOpenImages: land ABOVE the real top.
        setZCounter(Math.max(currentZ(), ...prev.map(w => w.zIndex)));
        const chats = prev
          .filter(w => (w.id === 'chat' || w.id.startsWith('chat-')) && w.visible)
          .sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0));
        const target = chats[0];
        if (target) {
          const z = nextZ();
          send(target.id, 0);
          // Front the receiving chat — the user must SEE where it landed.
          return prev.map(w => w.id === target.id ? { ...w, zIndex: z } : w);
        }
        // No chat on the canvas: spawn one (the images-* placement pattern),
        // route once its listener is mounted.
        const z = nextZ();
        const pos = ensureVisiblePosition({ x: 160, y: 70, w: 340, h: 440 });
        send(spawnId, 400);
        return [...prev, { id: spawnId, x: pos.x, y: pos.y, w: 340, h: 440, visible: true, zIndex: z }];
      });
    };
    const handleAttachImages = (e: Event) => {
      const detail = (e as CustomEvent).detail as { images?: unknown[]; targetId?: string } | undefined;
      if (!detail || detail.targetId) return; // already routed — the target chat handles it
      const images = Array.isArray(detail.images) ? detail.images : [];
      if (images.length === 0) return;
      routeToChat(id => window.dispatchEvent(new CustomEvent('mnemo:attach-images', { detail: { images, targetId: id } })));
    };
    const handleAttachDocument = (e: Event) => {
      const detail = (e as CustomEvent<AttachDocumentDetail>).detail;
      if (!detail || detail.targetId) return; // already routed
      if (!detail.document?.text?.trim()) return;
      // Said back to the door synchronously: a board took it.
      detail.heard = true;
      const { heard: _heard, ...rest } = detail;
      routeToChat(id => window.dispatchEvent(new CustomEvent<AttachDocumentDetail>(ATTACH_DOCUMENT_EVENT, { detail: { ...rest, targetId: id } })));
    };
    window.addEventListener('mnemo:attach-images', handleAttachImages);
    window.addEventListener(ATTACH_DOCUMENT_EVENT, handleAttachDocument);
    return () => {
      window.removeEventListener('mnemo:attach-images', handleAttachImages);
      window.removeEventListener(ATTACH_DOCUMENT_EVENT, handleAttachDocument);
    };
  }, [setWidgets]);

  /**
   * 🚨 Revealing a window is not the same as LOOKING at it, and the difference
   * is invisible in code and total on screen.
   *
   * Field report, Tony, 2026-09-11, on the arrival card's "Open the backlog":
   * « ça fonctionne pas » — it did, on a window that was already open and
   * already in view, so every step succeeded and nothing moved.
   * `ensureVisiblePosition` is documented to leave a remembered position alone,
   * which is right; it just means the reveal can be a complete no-op. Doc 59
   * §6.7 has carried the rule since the far view shipped: a control that acts
   * far from what it acts on brings the camera, « sinon la fenêtre a l'air de
   * n'avoir rien fait ».
   *
   * The cartridge and note-view paths in this same file already did it. The
   * three deep links below did not, and they are the ones raised from the
   * SHELL — the surfaces furthest from what they open, so the ones where the
   * camera matters most.
   *
   * The trip is safe here: the focus listener defers two frames because the
   * window it aims at may be the one React has just mounted, and it keeps its
   * own guards there (locked canvas, fullscreen).
   */

  // Settings deep link (lib/settingsDeepLink) — e.g. the Vaults widget's
  // "manage this vault" signpost. Open/front the widget; SettingsContent
  // reads the stashed destination itself.
  useEffect(() => {
    const handleOpenSettings = () => {
      setWidgets(prev => {
        const z = nextZ();
        requestWidgetFocus('settings');
        const has = prev.some(w => w.id === 'settings');
        if (has) return prev.map(w => w.id === 'settings' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
        const pos = ensureVisiblePosition({ x: 220, y: 80, w: 780, h: 580 });
        return [...prev, { id: 'settings', x: pos.x, y: pos.y, w: 780, h: 580, visible: true, zIndex: z }];
      });
    };
    window.addEventListener('mnemo:open-settings', handleOpenSettings);
    return () => window.removeEventListener('mnemo:open-settings', handleOpenSettings);
  }, [setWidgets]);

  // The agent's setup door (doc 155): main asks this window to open Settings
  // on a page an agent named (lib/settingsDeepLink).
  useEffect(() => startAgentSettingsBridge(window.mnemo?.setup), []);

  // Vaults deep link (lib/vaultDeepLink) — a sentence that names the door
  // (« débloque sa permanence dans Coffres ») also opens it, on the vault it
  // is about. Same shape as open-settings: open/front the widget, VaultWidget
  // consumes the stashed path once its tree is loaded.
  useEffect(() => {
    const handleOpenVault = () => {
      setWidgets(prev => {
        const z = nextZ();
        requestWidgetFocus('vault');
        const has = prev.some(w => w.id === 'vault');
        if (has) return prev.map(w => w.id === 'vault' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: z } : w);
        const pos = ensureVisiblePosition({ x: 160, y: 60, w: 560, h: 640 });
        return [...prev, { id: 'vault', x: pos.x, y: pos.y, w: 560, h: 640, visible: true, zIndex: z }];
      });
    };
    window.addEventListener(OPEN_VAULT_EVENT, handleOpenVault);
    return () => window.removeEventListener(OPEN_VAULT_EVENT, handleOpenVault);
  }, [setWidgets]);

  // Wallet deep link — same shape as open-skills / open-settings. Raised from
  // anywhere that has to send someone to their wallet, today the MnemoHub dev
  // dashboard telling a creator a license is what unlocks publishing.
  //
  // The wallet is a permanent widget, so unlike the others this only ever has to
  // reveal and front it; there is no entry to append.
  useEffect(() => {
    const handleOpenWallet = () => {
      setWidgets(prev => {
        const top = Math.max(...prev.map(x => x.zIndex), 0) + 1;
        setZCounter(top);
        requestWidgetFocus('wallet');
        return prev.map(w => (w.id === 'wallet' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: top } : w));
      });
    };
    window.addEventListener('mnemo:open-wallet', handleOpenWallet);
    return () => window.removeEventListener('mnemo:open-wallet', handleOpenWallet);
  }, [setWidgets]);

  // MnemoHub deep link — same shape as the wallet's, and for the same reason:
  // the sender (today the security advisory card, which lives in the shell and
  // knows nothing about the plateau) cannot know where the window is parked,
  // or whether it is open. MnemoHub is a permanent widget, so this only ever
  // has to reveal and front it; there is no entry to append.
  useEffect(() => {
    const handleOpenHub = (e: Event) => {
      // Said back to the sender (openHubAt): a Hub heard it.
      const detail = (e as CustomEvent<{ outcome?: string } | null>).detail;
      if (detail && typeof detail === 'object') detail.outcome = 'opened';
      setWidgets(prev => {
        const top = Math.max(...prev.map(x => x.zIndex), 0) + 1;
        setZCounter(top);
        requestWidgetFocus('mnemohub');
        return prev.map(w => (w.id === 'mnemohub' ? { ...w, ...ensureVisiblePosition(w), visible: true, zIndex: top } : w));
      });
    };
    window.addEventListener(OPEN_HUB_EVENT, handleOpenHub);
    return () => window.removeEventListener(OPEN_HUB_EVENT, handleOpenHub);
  }, [setWidgets]);

  // ── Open wallet widget automatically at launch if wallet is not generated ──
  useEffect(() => {
    async function checkWalletOnLaunch() {
      try {
        if (window.mnemo) {
          const w = await window.mnemo.wallet.get();
          if (!w || !w.address) {
            setWidgets(prev => {
              const maxZ = Math.max(...prev.map(x => x.zIndex), 0);
              const top = maxZ + 1;
              setZCounter(top);
              return prev.map(item => {
                if (item.id === 'wallet') {
                  return { ...item, visible: true, zIndex: top };
                }
                return item;
              });
            });
          }
        }
      } catch (err) {
        console.error('[SpatialCanvas] Error checking wallet on launch:', err);
      }
    }
    // Delay slightly to let layout restoration finish first
    const timer = setTimeout(checkWalletOnLaunch, 1500);
    return () => clearTimeout(timer);
  }, [setWidgets]);
}

// ── Steps of a cartridge launch ──────────────────────────────────────────────

/** What one launch carries into its placement (computed before the update). */
interface LaunchCtx {
  plugin: CustomPluginDetail;
  manifest: CustomPluginDetail['manifest'];
  board: CustomPluginDetail['board'];
  rectOf: (id: string) => NonNullable<CustomPluginDetail['board']>[number] | undefined;
  pluginWidgets: CustomPluginWidget[];
  sizeTaken: (wId: string) => PersistedWidget | undefined;
}

/** The running facts of one launch's update, shared by its two passes. */
interface LaunchAcc {
  newZ: number;
  listChanged: boolean;
  flyTo: string | null;
  firstShown: string | null;
}

type LandBeside = (size: { w: number; h: number }) => { x: number; y: number } | null;
type LandInView = (wId: string, rect: { x: number; y: number; w: number; h: number }) => { x: number; y: number; w: number; h: number };

/** A launch's update of the window list: open windows refreshed, missing ones landed, the camera sent. */
function placeLaunch(prev: WidgetState[], ctx: LaunchCtx): WidgetState[] {
  const { plugin, board, pluginWidgets } = ctx;
  const acc: LaunchAcc = {
    newZ: currentZ(),
    listChanged: false,
    // The first window of this cartridge that was ALREADY on the board.
    // Launching an open app must take the camera to it, exactly as the
    // dock does for a built-in window: ensureVisiblePosition leaves a
    // window that grazes the view where it is, so from the far view or
    // after panning away the launch changed nothing on screen and read
    // as a dead button (field report, 2026-09-26).
    flyTo: null,
    // Field report 2026-10-01: a window that was hidden, or brand new,
    // landed in the view without the camera coming to it, so from the far
    // view the launch still read as nothing. Any launched window is a
    // destination now; an open one still wins.
    firstShown: null,
  };
  // An orb asked (doc 159 §7): a window that lands lands beside her, in
  // the emptier half. A board places its own windows and is left alone.
  const others = prev.filter(o => o.visible && !o.id.startsWith(`plugin-${plugin.id}-`));
  const beside = (size: { w: number; h: number }) => (plugin.besideOrb && !board ? landBesideOrb(size, others) : null);
  /**
   * A launched window opens WHOLE in the view (canvasPan.fitRectInView).
   * The shell opens at the size it remembers rather than the one in
   * this list, so the size that is fitted is the remembered one, and a
   * cut is written back before the shell reads it.
   */
  const landInView = (wId: string, rect: { x: number; y: number; w: number; h: number }) => {
    const kept = loadWidgetGeometry(wId);
    const fit = fitInCurrentView(kept ? { ...rect, w: kept.w, h: kept.h } : rect);
    if (kept && (fit.w !== kept.w || fit.h !== kept.h)) saveWidgetGeometry(wId, { w: fit.w, h: fit.h, mini: kept.mini });
    return fit;
  };

  const updatedList = prev.map(w => relaunched(w, ctx, acc, beside, landInView));

  const newWidgets = pluginWidgets.map((pw: CustomPluginWidget, i: number) => landedNew(pw, i, prev, ctx, acc, beside, landInView)).filter(Boolean) as WidgetState[];

  if (acc.firstShown === null) acc.firstShown = newWidgets[0]?.id ?? null;
  acc.flyTo = acc.flyTo ?? acc.firstShown;

  setZCounter(acc.newZ);
  // The focus listener defers two frames, so the trip lands after this
  // update is laid out (same pattern as the note handlers below).
  // A quiet launch (a board opening its own apps) never moves the camera:
  // the person asked for the whole board, not for this one window.
  if (acc.flyTo && !plugin.quiet) requestWidgetFocus(acc.flyTo, { besideOrb: plugin.besideOrb });
  return acc.listChanged ? [...updatedList, ...newWidgets] : prev;
}

/** A window of this cartridge already in the list: shown, refreshed, landed when hidden. */
function relaunched(w: WidgetState, ctx: LaunchCtx, acc: LaunchAcc, beside: LandBeside, landInView: LandInView): WidgetState {
  const { plugin, manifest, board, rectOf, pluginWidgets } = ctx;
  const matchingWidget = pluginWidgets.find(pw => `plugin-${plugin.id}-${pw.id}` === w.id);
  if (matchingWidget) {
    acc.newZ++;
    acc.listChanged = true;
    if (w.visible && acc.flyTo === null) acc.flyTo = w.id;
    if (acc.firstShown === null) acc.firstShown = w.id;
    return {
      ...w,
      // An open window keeps its place (the camera goes to it); a
      // hidden one lands in the current view (pan-aware) — see canvasPan.
      // A board places a hidden one where the layout wants it.
      ...(w.visible && !plugin.boardArrange ? {} : (() => {
        const r = rectOf(matchingWidget.id);
        if (r) return { x: r.x, y: r.y, w: r.w, h: r.h };
        const p = beside(w) ?? ensureVisiblePosition(w);
        return landInView(w.id, { x: p.x, y: p.y, w: w.w, h: w.h });
      })()),
      // Recomputed, never carried over. `entrypointUrl` is DERIVED from
      // the manifest but PERSISTED with the window, so a stored one
      // outlives the manifest that produced it. Closing a window only
      // sets visible:false, and relaunching lands here rather than in
      // the newWidgets branch — so without this line there is no
      // gesture in the whole app that can refresh the URL, and a
      // cartridge that moves off its dev server (every cartridge, the
      // day it is published) loads a dead port forever. Measured on
      // Atlas: a window kept pointing at localhost:5218 across app
      // restarts while the manifest on disk said `index.html`.
      entrypointUrl: cartridgeEntrypointUrl(plugin.id, manifest, `?widget=${matchingWidget.id}`),
      // Same for its name: a renamed cartridge's window kept the old title (lib/cartridgeNames).
      ...namesFromManifest(manifest as unknown as Record<string, unknown>, matchingWidget.id),
      visible: true,
      zIndex: acc.newZ,
      // a board marks its windows; a plain launch shows a window a board had closed, unmarked
      ...(board ? { boardOf: plugin.id } : {}),
      ...(w.boardHid ? { boardHid: undefined } : {}),
    };
  }
  return w;
}

/** A window of this cartridge not in the list yet: at its board rect, or landed in view. */
function landedNew(
  pw: CustomPluginWidget, i: number, prev: WidgetState[], ctx: LaunchCtx, acc: LaunchAcc, beside: LandBeside, landInView: LandInView,
) {
  const { plugin, manifest, rectOf, sizeTaken } = ctx;
  const wId = `plugin-${plugin.id}-${pw.id}`;
  if (prev.some(w => w.id === wId)) return null;

  acc.newZ++;
  acc.listChanged = true;
  const rect = rectOf(pw.id);
  if (rect) {
    return {
      id: wId, x: rect.x, y: rect.y, w: rect.w, h: rect.h,
      visible: true, zIndex: acc.newZ, isPlugin: true, pluginId: plugin.id,
      pluginName: manifest.displayName || manifest.name, widgetName: pw.name, pluginIcon: pw.icon,
      entrypointUrl: cartridgeEntrypointUrl(plugin.id, manifest, `?widget=${pw.id}`),
      boardOf: plugin.id,
    };
  }
  // The size it had on the desktop it was taken from, else the manifest's.
  const had = sizeTaken(wId);
  const w = had?.w || pw.defaultWidth || 800;
  const h = had?.h || pw.defaultHeight || 600;
  // Pan-aware landing; re-apply the stagger only when relocated (the
  // landing spot is a single point, and stacked widgets read as one).
  const want = { x: 200 + i * 40, y: 100 + i * 40, w, h };
  const pos = beside({ w, h }) ?? ensureVisiblePosition(want);
  const stagger = pos.x !== want.x || pos.y !== want.y ? i * 40 : 0;
  const landed = landInView(wId, { x: pos.x + stagger, y: pos.y + stagger, w, h });
  return {
    id: wId,
    x: landed.x,
    y: landed.y,
    w: landed.w,
    h: landed.h,
    visible: true,
    zIndex: acc.newZ,
    isPlugin: true,
    pluginId: plugin.id,
    pluginName: manifest.displayName || manifest.name,
    widgetName: pw.name,
    pluginIcon: pw.icon,
    entrypointUrl: cartridgeEntrypointUrl(plugin.id, manifest, `?widget=${pw.id}`)
  };
}

// ── « Open with Mnemosyne » ─────────────────────────────────────────────────

type OpenedFile = { path: string; name: string };

/** A Hugging Face model page handed over: Settings › Intelligence, form prefilled. */
const openModelLink = (link: OpenWithModelLink) => {
  openSettingsAt(modelLinkSettings(link));
};

const openHandedOver = (f: OpenedFile) => {
  if (typeof f?.path !== 'string' || !f.path) return;
  requestFileNoteWindow(f.path, f.name || (f.path.split(/[\\/]/).pop() ?? f.path));
};

/**
 * useOpenWithFiles — the board's ear for « Open with Mnemosyne ». Mounted once,
 * by useCanvasOpenEvents above.
 *
 * A file the OS hands over (a Markdown note, a PDF) becomes a file window on
 * the board, through the same request the explorer uses
 * (`requestFileNoteWindow`): one window per file, a second hand-over of the
 * same file fronts the window that has it.
 *
 * 🚨 Nothing is asked before the board's boot has SETTLED (layout file read,
 * or found missing). The layout loader installs the saved windows wholesale:
 * a file window placed before it would be replaced by the saved list and
 * vanish, and main hands each file over only once.
 *
 * Then it takes the files that arrived before the board listened (the first
 * launch) and listens for the next ones. Asking is what tells main the board
 * listens, so no push can arrive before the boot settled either.
 */
export function useOpenWithFiles(): void {
  useEffect(() => {
    const api = window.mnemo?.openWith;
    if (!api) return;
    let off: (() => void) | null = null;
    let offLink: (() => void) | null = null;
    let unsubscribe: (() => void) | null = null;

    const start = () => {
      if (off) return;
      // Subscribed BEFORE asking: main starts pushing the moment it answers.
      off = api.onFile(openHandedOver);
      // A Hugging Face « Use this model » link opens Settings › Intelligence
      // with the add-a-model form filled; nothing is added until the person presses Add.
      offLink = api.onModelLink?.(openModelLink) ?? null;
      // 🚨 The answer is opened even if this effect was torn down meanwhile:
      // main has already handed the files over and will not give them twice.
      // A StrictMode remount (mount, unmount, mount) would otherwise lose them.
      // The open is a window event the board's listener picks up, not state of
      // this hook, so nothing stale is touched.
      withIpcTimeout(api.pending(), 'openWith.pending').then((res) => {
        if (!res?.success) { console.warn('[OpenWith] pending files unreadable:', res?.error); return; }
        for (const f of res.data?.files ?? []) openHandedOver(f);
        // One form, one prefill: main keeps only the last link waiting.
        const link = res.data?.modelLinks?.at(-1);
        if (link) openModelLink(link);
      }).catch((err) => {
        console.warn('[OpenWith] pending files unreadable:', err instanceof Error ? err.message : err);
      });
    };

    if (isCanvasBootSettled()) {
      start();
    } else {
      unsubscribe = subscribePlaneLookable(() => {
        if (!isCanvasBootSettled()) return;
        unsubscribe?.();
        unsubscribe = null;
        start();
      });
    }
    return () => {
      unsubscribe?.();
      off?.();
      offLink?.();
    };
  }, []);
}
