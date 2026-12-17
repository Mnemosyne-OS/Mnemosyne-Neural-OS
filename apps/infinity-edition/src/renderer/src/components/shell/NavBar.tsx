// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { Fragment, useState, useRef, useEffect, useCallback, useSyncExternalStore, type CSSProperties, type Dispatch, type MutableRefObject, type PointerEvent as ReactPointerEvent, type SetStateAction } from 'react';
import { MY_DAY_DOCK_ID, readMyDayBadge, subscribeMyDayBadge } from '../../lib/plannerDeepLink';
import type { WidgetId } from '../canvas/SpatialCanvas';
import DisplayPicker from './DisplayPicker';
import { useI18n } from '../../i18n/useI18n';
import { useNavSide, isVerticalNav, type NavSide } from '../../theme/useNavSide';
import { useIconPack, renderIcon, renderItemIcon } from '../../theme/iconPacks';
import { useDockConfig } from '../../hooks/useDockConfig';
import { type DockEntry, type DockItem, type DockFolder } from '../../lib/dockConfig';
import { DOCK_ADD_ID, dockHasRoomForAdd, isEmptyDockSpot } from './nav/dockAddRoom';
import { openHub } from '../../lib/hubDeepLink';
import { PlusCircle } from 'lucide-react';
import { NavButton } from './nav/NavButton';
import { preloadWidget } from '../widgets/preloadWidget';
import { useFounderThreads } from '../../hooks/useFounderThreads';
import { useBroadcasts } from '../../hooks/useBroadcasts';
import { MESSAGES_WIDGET_ID } from '../../lib/founderMessages';
import { launchAppById, recordLaunch } from '../widgets/launchApp';
import { NavFolderButton } from './nav/NavFolderButton';
import { DockDropZone } from './nav/DockDropZone';
import { DockContextMenu } from './nav/DockContextMenu';
import { PresetMenu } from './nav/PresetMenu';
import { DesktopSwitcher, type DesktopChip } from './nav/DesktopSwitcher';
import { FoldChevron } from './nav/FoldChevron';
import { railFoldDirection, railCollapseDirection, railEdgeAngle } from './nav/railFoldDirection';
import { CANVAS_LAUNCH_EVENT } from '../canvas/canvasPan';
import { isChatWidgetId } from '../canvas/dockTarget';
import { dockItemIsActive, FOLDER_DRAG_PREFIX } from './nav/dockActiveState';
import {
  toolsFoldStyle, foldInnerStyle, isFoldTransitionEnd, FOLD_OPEN_MS, type FoldAxis,
} from './nav/navToolsFold';
import { useRailTooltip, railTooltipSide } from './nav/Tooltip';
import { useDockLens } from './nav/useDockLens';
import { useDockLensPrefs, useReducedMotion } from './nav/dockLensPrefs';
import { dockSpacerStyles, useDockCenterOffset } from './nav/dockAlign';
import { JUST_ADDED_MS } from './nav/justAdded';

/** Everything the desktop pager needs, in one prop rather than seven. */
export interface NavDesktops {
  list: DesktopChip[];
  activeId: string;
  canAdd: boolean;
  /** The + opens the license wall instead of a new desktop (free cap reached). */
  addLocked?: boolean;
  onSwitch: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  /** Absent = this shell has never held an agent card, so no such row is drawn. */
  onToggleUnrouted?: (id: string, show: boolean) => void;
}

interface NavBarProps {
  activeWidgets: WidgetId[];
  /**
   * `pluginId` of every cartridge widget open on the plane. Separate from
   * `activeWidgets` because a cartridge's widget id (`plugin-<app>-<widget>`)
   * is never its dock id (`plugin-<app>`) — see dockActiveState.
   *
   * Optional: a shell with no canvas behind it (tests, a standalone host) has
   * no cartridges, and an absent list means none rather than an error.
   */
  activePluginIds?: string[];
  onToggleWidget: (id: WidgetId) => void;
  onOpenSettings: () => void;
  onOpenGovernance: () => void;
  onOrganizeGrid: () => void;
  /**
   * Solo: the window in front, alone on an empty plane.
   *
   * 🪤 The Z shortcut was the only way in, and z is a character: with the cursor
   * in any text box the key typed a letter and the mode looked broken (field
   * 2026-08-29). A control that does not depend on where the focus is.
   */
  onToggleSolo: () => void;
  soloActive: boolean;
  onSavePreset?: (name: string) => Promise<boolean>;
  onLoadPreset?: (id: string) => Promise<boolean>;
  onListPresets?: () => Promise<{ id: string; name: string; createdAt: string }[]>;
  onDeletePreset?: (id: string) => Promise<boolean>;
  onSaveNow?: () => void;
  forceCollapse?: boolean;
  /**
   * Calls the orb onto the board (doc 159, 2026-10-15).
   *
   * 🚨 This slot has changed hands twice. It toggled the full-screen voice
   * assistant, then opened the "ask for a window" line (doc 113); each time the
   * previous owner kept a door in the action catalogue (`cmd.voice`, `cmd.ask`),
   * which puts it in the palette and makes it bindable. Deleting a door without
   * cutting a new one would remove a shipped feature in silence.
   */
  onAskClick?: () => void;
  /** True while the called orb is talking (animates the button). */
  askActive?: boolean;
  /**
   * The desktops pager. Absent = a shell with no canvas behind it (tests,
   * a standalone host): the rail then simply has no pager, rather than an
   * empty one claiming there is one world.
   */
  desktops?: NavDesktops;
}

export default function NavBar({
  activeWidgets, activePluginIds = [], onToggleWidget, onOpenSettings, onOpenGovernance, onOrganizeGrid,
  onToggleSolo, soloActive,
  onSavePreset, onLoadPreset, onListPresets, onDeletePreset, onSaveNow,
  forceCollapse = false, onAskClick, askActive = false, desktops,
}: NavBarProps) {
  const { t } = useI18n();
  // Which edge the rail is docked to. Everything below reads from `vertical`
  // rather than assuming a left column — the rail is the same list of buttons
  // either way, only its axis and its hiding direction change.
  const { side } = useNavSide();
  const vertical = isVerticalNav(side);
  /** The offset that hides the rail: away from its own edge. */
  const hiddenOffset = '-56px';
  const { pack } = useIconPack();
  const dock = useDockConfig();
  // The ⊕ that opens the Hub on its widgets: it shows while the pointer
  // hovers an EMPTY spot of the dock and the dock has room for one more
  // button (dockAddRoom), and goes on an icon or out of the dock.
  const [addShown, setAddShown] = useState(false);
  /** The ask button is the one rail control that is not a NavButton; it had the
   *  OS tooltip while every icon beside it had the themed one. */
  const askTip = useRailTooltip(railTooltipSide());

  // [GOVERNANCE] Duplicate-cluster count badge — fed by initial fetch + dynamic governance:event.
  const [dupCount, setDupCount] = useState(0);
  useEffect(() => followDuplicateCount(setDupCount), []);
  // The ring holds while anything is pending; it pulses only when the number
  // GROWS — a rail button blinking forever is noise, not a signal. (Growing from
  // zero on the first fetch counts: that IS news when you open the app.)
  const [dupPulsing, setDupPulsing] = useState(false);
  const prevDupCount = useRef(0);
  useEffect(() => {
    const grew = dupCount > prevDupCount.current;
    prevDupCount.current = dupCount;
    if (!grew) return;
    setDupPulsing(true);
    const timer = setTimeout(() => setDupPulsing(false), 2800);   // 3 × 900ms
    return () => clearTimeout(timer);
  }, [dupCount]);
  /** Memory health docked at the top level carries the duplicates ring itself. */
  const governanceDocked = dockHoldsItem(dock.config.entries, 'governance');
  /** Otherwise the shield shows in the system tools, and only while it has news. */
  const governanceShieldShown = !governanceDocked && dupCount > 0;
  /**
   * Messages (doc 101 §14): a system button, always there, since writing to the
   * founder must be possible before anything was ever sent. It rings while an
   * answer waits unread; the count goes in the tooltip, like the duplicates.
   * 🎭 Not read yet is not "nothing unread": no ring until main has answered.
   */
  const { view: threads } = useFounderThreads();
  const { view: broadcasts } = useBroadcasts();
  const messagesUnread = (threads?.unread ?? 0) + (broadcasts?.unread ?? 0);
  /** What the ring is about — the count lives here now, not in a badge. */
  const dupLabel = (base: string) =>
    dupCount > 0 ? `${base} — ${t('nav.pendingDuplicates', { n: dupCount })}` : base;
  const [contextMenu, setContextMenu] = useState<{
    x: number; y: number;
    kind: 'item' | 'folder' | 'dock';
    itemId?: string; folderId?: string;
  } | null>(null);

  /**
   * An interactive tour holds the rail out and may open or close its
   * right-click menu (doc 247 §3). Nothing it asks writes the dock config.
   *
   * 'mnemo:tour-rail' mirrors TOUR_RAIL_EVENT in lib/tours/tourEvents (a
   * literal on purpose: importing it would add a file to the boot graph;
   * menuTours.test.ts keeps the two equal).
   */
  const [tourHold, setTourHold] = useState(false);
  useEffect(() => listenTourRail(setTourHold, setContextMenu), []);

  /**
   * The app just added from the dock's right-click menu. It lands at the END
   * of the dock and its icon wears a ring for JUST_ADDED_MS, so the person
   * sees where it went (field 2026-11-18: it came back mid-dock, unseen).
   */
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const justAddedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (justAddedTimer.current) clearTimeout(justAddedTimer.current); }, []);

  // Highlight the rail while an item is dragged over it (e.g. pulling one back out
  // of a folder). Cleared on any drag end/drop so the outline never lingers.
  const [rootDragOver, setRootDragOver] = useState(false);
  // Drag-reorder state: railDragging arms the in-between drop zones (they stay
  // pointer-events:none otherwise), dropIndex drives the insertion indicator.
  const [railDragging, setRailDragging] = useState(false);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  useEffect(() => {
    const onDragStart = (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-testid="nav"]')) setRailDragging(true);
    };
    const clear = () => { setRootDragOver(false); setRailDragging(false); setDropIndex(null); };
    // 🚨 CAPTURE phase. A drop on a folder stops its propagation (so the rail
    // does not pull the item back to the top level), and a bubbling listener
    // here never heard it. The `dragend` that would have cleared it fires on
    // the dragged button, which the move into the folder has just taken out
    // of the DOM, so it never reaches the window either: the dashed outline
    // stayed on the rail (field 2026-11-17).
    window.addEventListener('dragstart', onDragStart);
    window.addEventListener('dragend', clear, true);
    window.addEventListener('drop', clear, true);
    return () => {
      window.removeEventListener('dragstart', onDragStart);
      window.removeEventListener('dragend', clear, true);
      window.removeEventListener('drop', clear, true);
    };
  }, []);

  // Drop on an in-between zone → reorder. Payload is the item id, or the folder id
  // prefixed with FOLDER_DRAG_PREFIX (set by NavFolderButton's dragstart).
  const { moveEntryToIndex } = dock;
  const handleReorderDrop = useCallback((e: React.DragEvent, index: number) => reorderDrop(e, index, { setDropIndex, setRootDragOver, moveEntryToIndex }), [moveEntryToIndex]);
  const handleZoneLeave = useCallback((index: number) => {
    setDropIndex(prev => (prev === index ? null : prev));
  }, []);

  // Manual collapse state, saved in localStorage
  const [isCollapsed, setIsCollapsed] = useState(() => localStorage.getItem('mnemo:nav-collapsed') === 'true');

  // Bottom system tools (presets/display/grid/governance/settings) collapse into a
  // single toggle to free vertical room for more dock items. Persisted; default open.
  const [systemOpen, setSystemOpen] = useState(() => localStorage.getItem('mnemo:nav-system-open') !== 'false');
  // overflow must be hidden while sliding (to clip), but visible once open so the
  // presets/display popups (position:absolute) aren't clipped.
  const [toolsAnimating, setToolsAnimating] = useState(false);
  const toolsSettleRef = useRef<NodeJS.Timeout | null>(null);
  const toggleSystem = () => {
    setToolsAnimating(true);
    // 🪤 `transitionend` is the normal way out, and it never fires when there is
    // no transition (prefers-reduced-motion) or when the group is already at the
    // size it is asked for. Without this the flag sticks and the group stays
    // clipped — which is exactly where the presets and display popups live.
    if (toolsSettleRef.current) clearTimeout(toolsSettleRef.current);
    toolsSettleRef.current = setTimeout(() => setToolsAnimating(false), FOLD_OPEN_MS + 120);
    setSystemOpen(prev => {
      const next = !prev;
      localStorage.setItem('mnemo:nav-system-open', String(next));
      return next;
    });
  };
  useEffect(() => () => { if (toolsSettleRef.current) clearTimeout(toolsSettleRef.current); }, []);

  /** Which way the fold travels: a column gives back height, a row gives back width. */
  const foldAxis: FoldAxis = vertical ? 'height' : 'width';

  /**
   * The group's own extent, measured on the wrapper that keeps its natural size
   * inside the clipped box. 🎭 `null` until something measures it — an open
   * group then falls back to a constant instead of folding itself shut on a
   * number nobody read.
   */
  const toolsInnerRef = useRef<HTMLDivElement | null>(null);
  const [toolsExtent, setToolsExtent] = useState<number | null>(null);
  useEffect(() => measureToolsExtent(toolsInnerRef.current, foldAxis, setToolsExtent), [foldAxis]);

  const reducedMotion = useReducedMotion();

  /**
   * The dock's icons swell under the pointer, like a macOS dock (doc 59 §8.1),
   * as chosen in Settings › Appearance › Style, Icons card (motion, blur, halo).
   * Off under reduced motion, and off while a dock entry is dragged: the drop
   * zones sit at the rest layout, so a swollen dock would draw the insertion
   * line beside the icons it falls between.
   */
  const lensPrefs = useDockLensPrefs();
  const lens = useDockLens(railLensOptions(vertical, lensPrefs, reducedMotion, railDragging));

  /**
   * Where the icons sit along the rail (same card, doc 59 §8.3): two spacers
   * around them, centred on the middle of the WHOLE bar rather than of the
   * scroller (dockAlign). The two boxes are kept in state so the measure
   * starts once they are mounted.
   */
  const [navEl, setNavEl] = useState<HTMLElement | null>(null);
  const [dockEl, setDockEl] = useState<HTMLDivElement | null>(null);
  const lensRef = lens.ref;
  const dockRef = useCallback((el: HTMLDivElement | null) => { lensRef(el); setDockEl(el); }, [lensRef]);
  const centerOffset = useDockCenterOffset(dockEl, navEl, vertical, lensPrefs.align === 'center');
  const spacers = dockSpacerStyles(lensPrefs.align, centerOffset);

  // Combine manual collapse and forced collapse (e.g. when a widget is maximized)
  const activeCollapsed = isCollapsed || forceCollapse;

  // Hover states for sliding out as overlay when collapsed
  const [menuHovered, setMenuHovered] = useState(false);
  const hoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const leaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleMouseEnterTrigger = () => {
    if (leaveTimeoutRef.current) clearTimeout(leaveTimeoutRef.current);
    if (!activeCollapsed) return;
    hoverTimeoutRef.current = setTimeout(() => {
      setMenuHovered(true);
    }, 250); // 250ms hover delay to prevent accidental activations
  };

  const handleMouseLeaveTrigger = () => {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    if (!activeCollapsed) return;
    leaveTimeoutRef.current = setTimeout(() => {
      setMenuHovered(false);
    }, 150); // 150ms leave delay to prevent flickering
  };

  const handleMenuMouseEnter = () => {
    if (leaveTimeoutRef.current) clearTimeout(leaveTimeoutRef.current);
    if (activeCollapsed) {
      setMenuHovered(true);
    }
  };

  /**
   * A collapsed rail stays out while one of its own menus is open.
   *
   * 🚨 The menu is `position:fixed`, so it sits OUTSIDE the rail's box: moving
   * the pointer onto it fires the rail's `mouseleave`, and 150ms later the rail
   * that the menu belongs to slid away underneath it. Derived rather than a
   * second piece of state, so closing the menu with the pointer elsewhere lets
   * the rail retract on its own — a flag set by hand would have needed a
   * mouseleave that is never coming.
   */
  // ... and while a just-added icon is being shown: the menu that added it has
  // closed, and a folded rail would slide away with the icon nobody saw yet.
  const railOut = railHeldOut(menuHovered, contextMenu, tourHold, justAddedId);

  /**
   * The rail's own fold switch.
   *
   * 🪤 Under a fullscreen window the rail is folded by `forceCollapse` while the
   * saved choice still says "open". The button used to read the saved choice,
   * so it offered "collapse" on a rail that was already folded: one press wrote
   * `true`, nothing moved, and the rail stayed folded after the window left
   * (field 2026-11-03). While forced, a press can only ever ask for OPEN.
   */
  const toggleCollapse = () => {
    setIsCollapsed(prev => {
      const next = forceCollapse ? false : !prev;
      localStorage.setItem('mnemo:nav-collapsed', String(next));
      return next;
    });
  };

  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
      if (leaveTimeoutRef.current) clearTimeout(leaveTimeoutRef.current);
    };
  }, []);

  // The same family rule the click uses (dockTarget.ts): the dot and the
  // click must agree on what "a chat is open" means, or the dot lights up
  // over an icon that then spawns a second window. Cartridges answer through
  // their pluginId, which is the only field the two id shapes share.
  const isActive = (id: string) =>
    dockItemIsActive(id, { widgetIds: activeWidgets, pluginIds: activePluginIds }, isChatWidgetId);

  /**
   * Launch a plugin item in an explicit mode — canvas cartridge or external window.
   *
   * The canvas path goes through `launchAppById`, which reads the INSTALLED
   * manifest. This used to dispatch a manifest invented from the dock label —
   * no `entrypoints`, so the canvas fell back to `index.html`, which is not an
   * http URL, so it loaded the cartridge over `mnemo-plugin://` instead of its
   * dev server. A different ORIGIN means a different localStorage: the same
   * cartridge, pinned instead of opened from the hub, booted with an empty
   * profile and sent the user back through onboarding — while serving a stale
   * built copy on top.
   */
  const launchPlugin = (item: DockItem, mode: 'widget' | 'standalone') => {
    const pluginId = item.pluginId || item.id;
    if (mode === 'standalone') {
      window.mnemo.plugins.launchWindow(pluginId)
        .then(res => { if (res?.success) recordLaunch(pluginId); })
        .catch(console.error);
      return;
    }
    void launchAppById(pluginId).then(res => {
      if (!res.success) console.error('[NavBar] canvas launch failed:', pluginId, res.error, res.detail ?? '');
    });
  };

  // Doc 282 §9: the number on the My Day button, published by MyDayHost.
  const myDayBadge = useSyncExternalStore(subscribeMyDayBadge, readMyDayBadge, readMyDayBadge);

  const handleItemClick = (item: DockItem) => {
    if (item.type === 'builtin') {
      // The capture browser is a NATIVE window, not a canvas widget (doc 87
      // lot 3) — its dock button opens the window instead of toggling.
      if (item.id === 'webcapture') { void window.mnemo.capture.browserOpen(); return; }
      // The chat icon used to spawn a SECOND chat when one was already open,
      // which is not what pressing the icon of an open window means anywhere
      // else on this dock — it now takes you to the one you have. Spawning a
      // new conversation lives where it is deliberate: the + in the chat's own
      // rail, the new-chat shortcut, and "open a chat about this node".
      onToggleWidget(item.id);
      return;
    }
    // 'both' (legacy pins) behaves as standalone; only 'widget' targets the canvas.
    launchPlugin(item, item.launchMode === 'widget' ? 'widget' : 'standalone');
  };

  /**
   * "Add a widget" in the dock's right-click menu: pin at the end, open it,
   * and mark the new icon. `item` is passed straight to the click handler,
   * since the pin has not been committed to `dock.config` yet.
   */
  const addAndLaunch = (item: DockItem) => {
    dock.pinItem(item);
    handleItemClick(item);
    if (justAddedTimer.current) clearTimeout(justAddedTimer.current);
    setJustAddedId(item.id);
    justAddedTimer.current = setTimeout(() => setJustAddedId(null), JUST_ADDED_MS);
  };
  // The end of a long dock is outside its scroller: scroll the dock, and only
  // the dock, to its end. Not scrollIntoView: it also scrolls every clipped
  // ancestor, and a folded rail is still off screen when this runs.
  useEffect(() => { scrollDockToEnd(justAddedId, dockEl, vertical); }, [justAddedId, dockEl, vertical]);

  /** Find a dock item wherever it lives (top level or inside a folder). */
  const findDockItem = (itemId: string): DockItem | null => {
    for (const e of dock.config.entries) {
      if (e.kind === 'item' && e.item.id === itemId) return e.item;
      if (e.kind === 'folder') {
        const found = e.folder.items.find(i => i.id === itemId);
        if (found) return found;
      }
    }
    return null;
  };

  /**
   * The gesture cursor's "click" (doc 106 §11): an id read off a
   * `data-nav-item` attribute by `GestureEngine`'s dock hit-test, never a
   * synthetic pointer event — it goes through the SAME `handleItemClick` a
   * real press already calls, so a plugin item launches exactly the way a
   * plugin item always launches (including the `webcapture` special case).
   *
   * 🎭 An id that is not in the CURRENT dock (a system-rail button, a folder
   * that was just unpinned, a stale id) resolves to `null` and does nothing —
   * silently, like `requestWidgetFocus` does for a window that isn't there.
   *
   * Through a ref, like `IngestGapCard`'s `onEmptyRef`: `handleItemClick` and
   * `findDockItem` are plain consts, new on every render, and the listener
   * has no business re-subscribing on every one of this component's renders
   * to stay pointed at the latest closure.
   */
  const findDockItemRef = useRef(findDockItem);
  findDockItemRef.current = findDockItem;
  const handleItemClickRef = useRef(handleItemClick);
  handleItemClickRef.current = handleItemClick;
  useEffect(() => {
    const onLaunch = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      const item = findDockItemRef.current(id);
      if (item) handleItemClickRef.current(item);
    };
    window.addEventListener(CANVAS_LAUNCH_EVENT, onLaunch);
    return () => window.removeEventListener(CANVAS_LAUNCH_EVENT, onLaunch);
  }, []);

  const folderActiveCount = (folder: DockFolder) =>
    folder.items.filter(i => isActive(i.id)).length;

  // Close context menu on any click outside, focus loss, or Escape.
  useEffect(() => {
    if (!contextMenu) return;
    const close = (e: PointerEvent) => {
      // A tour's bubble and veil (doc 247 §3): pressing « Next » beside the
      // menu it explains must not close that menu.
      if ((e.target as HTMLElement).closest('[data-dock-ctx], [data-tour-ui]')) return;
      setContextMenu(null);
    };
    const closeNow = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setContextMenu(null); };
    // 🪤 pointerdown, NEVER mousedown: the canvas pan calls preventDefault() on
    // its pointerdown, which suppresses the compatibility mouse events, so a
    // click on the plane produced no mousedown at all and this menu stayed open
    // (the rule useDismissOnOutside carries; this one keeps its own listener for
    // the data-attribute test and the blur arm below).
    // Capture phase: canvas/widget handlers stopPropagation, which would swallow
    // the outside press in the bubble phase. window blur covers clicks landing
    // inside plugin iframes / other windows.
    document.addEventListener('pointerdown', close, true);
    window.addEventListener('blur', closeNow);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      window.removeEventListener('blur', closeNow);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  const handleItemCtx = (e: React.MouseEvent, itemId: string) => {
    e.preventDefault(); e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, kind: 'item', itemId });
  };

  const handleFolderCtx = (e: React.MouseEvent, folderId: string) => {
    e.preventDefault(); e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, kind: 'folder', folderId });
  };

  // Right-click on empty dock area → create folder
  const handleDockCtx = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, kind: 'dock' });
  };

  const entryCtx: DockEntryCtx = {
    vertical, dropIndex, railDragging, setDropIndex, handleZoneLeave, handleReorderDrop, pack, dupLabel, isActive,
    handleItemClick, handleItemCtx, myDayBadge, dupCount, dupPulsing, justAddedId, folderActiveCount, handleFolderCtx, dock,
  };
  const toolsProps: SystemToolsProps = {
    vertical, systemOpen, t, governanceShieldShown, dupLabel, messagesUnread, toggleSystem, dupPulsing, setToolsAnimating,
    foldAxis, toolsExtent, toolsAnimating, reducedMotion, toolsInnerRef, onListPresets, onSavePreset, onLoadPreset,
    onDeletePreset, onSaveNow, pack, onOrganizeGrid, soloActive, onToggleSolo, onOpenGovernance, isActive, onToggleWidget,
    onOpenSettings, side, activeCollapsed, toggleCollapse,
  };

  return (
    <div
      style={slotStyle(vertical, activeCollapsed)}
    >
      {/* Invisible hover strip on the docked edge — where the rail comes back. */}
      {activeCollapsed && (
        <HoverStrip vertical={vertical} side={side} handleMouseEnterTrigger={handleMouseEnterTrigger} handleMouseLeaveTrigger={handleMouseLeaveTrigger} />
      )}

      <nav 
        ref={setNavEl}
        data-testid="nav"
        // Retracted, the rail is off screen but its buttons were still reached
        // by Tab and read by a screen reader. `inert` takes them out until it
        // slides back (React 18 has no typed prop: the attribute is passed as is).
        {...(activeCollapsed && !railOut ? { inert: '' } : {})}
        onMouseEnter={handleMenuMouseEnter}
        onMouseLeave={handleMouseLeaveTrigger}
        style={navStyle({ vertical, side, activeCollapsed, railOut, hiddenOffset })}
      >
        {/* Call the orb onto the board (doc 159): talk, and windows open. */}
        <AskButton onAskClick={onAskClick} askActive={askActive} askTip={askTip} vertical={vertical} pack={pack} t={t} />

        {/* Which world — above the dock, and never inside the collapsible
            tools group: it is asked far too often to be two clicks deep. */}
        {desktops && (
          <DesktopSwitcher
            desktops={desktops.list}
            activeId={desktops.activeId}
            canAdd={desktops.canAdd}
            addLocked={desktops.addLocked}
            vertical={vertical}
            onSwitch={desktops.onSwitch}
            onCreate={desktops.onCreate}
            onRename={desktops.onRename}
            onRemove={desktops.onRemove}
            onToggleUnrouted={desktops.onToggleUnrouted}
          />
        )}

        {/* The 8 px after this line used to be its margin. It is the dock's own
            leading padding now (same rest layout): a swollen first icon slides
            outwards, and the scroller clips whatever crosses its own edge. */}
        <div style={railSeparatorStyle(vertical)} />

        {/* Dock entries */}
        <div
          ref={dockRef}
          data-tour="rail-dock"
          data-dock-align={lensPrefs.align}
          onPointerMove={e => dockPointerMove(e, lens, vertical, addShown, setAddShown)}
          onPointerLeave={() => { lens.onPointerLeave(); setAddShown(false); }}
          onScroll={lens.onScroll}
          onContextMenu={handleDockCtx}
          onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setRootDragOver(true); }}
          onDragLeave={e => dockDragLeave(e, setRootDragOver)}
          onDrop={e => dockDrop(e, setRootDragOver, dock.moveToRoot)}
          style={dockStyle(vertical, rootDragOver)}
        >
          {spacers.lead && <div aria-hidden data-dock-spacer="lead" style={spacers.lead} />}
          {dock.config.entries.map((entry, i) => (
            <DockEntryView key={dockEntryKey(entry)} entry={entry} i={i} {...entryCtx} />
          ))}
          {/* Trailing zone → drop at the very end of the dock */}
          <DockDropZone
            index={dock.config.entries.length}
            orientation={vertical ? 'vertical' : 'horizontal'}
            active={dropIndex === dock.config.entries.length}
            enabled={railDragging}
            onHover={setDropIndex}
            onLeave={handleZoneLeave}
            onDropAt={handleReorderDrop}
          />
          {addShown && (
            <NavButton
              icon={<PlusCircle size={20} strokeWidth={1.8} />}
              label={t('nav.addWidgets')}
              itemId={DOCK_ADD_ID}
              isActive={false}
              onClick={() => openHub('widgets')}
              // Right-click: the quick list (the empty-dock menu), right here.
              onContextMenu={e => {
                e.preventDefault(); e.stopPropagation();
                setContextMenu({ x: e.clientX, y: e.clientY, kind: 'dock' });
              }}
            />
          )}
          {spacers.trail && <div aria-hidden data-dock-spacer="trail" style={spacers.trail} />}
        </div>

        {/* Context menu */}
        {contextMenu && (
          <DockContextMenu
            menu={contextMenu}
            dockConfig={dock.config}
            onUnpin={dock.unpinItem}
            onAddItem={addAndLaunch}
            onCreateFolder={dock.createFolder}
            onDeleteFolder={dock.deleteFolder}
            onRenameFolder={dock.renameFolder}
            onSetFolderIcon={dock.setFolderIcon}
            onSetFolderColor={dock.setFolderColor}
            onSetItemIcon={dock.setItemIcon}
            onSetItemColor={dock.setItemColor}
            onSetItemLaunchMode={dock.setItemLaunchMode}
            onLaunchItem={(itemId, mode) => launchFromMenu(itemId, mode, findDockItem, launchPlugin)}
            onResetDock={dock.resetConfig}
            onClose={() => setContextMenu(null)}
          />
        )}

        <SystemTools {...toolsProps} />
      </nav>
    </div>
  );
}

// ── What the rail does (called from its hooks, which stay in order above) ──

type T = ReturnType<typeof useI18n>['t'];
type Pack = ReturnType<typeof useIconPack>['pack'];
type Setter<S> = Dispatch<SetStateAction<S>>;
type RailMenu = { x: number; y: number; kind: 'item' | 'folder' | 'dock'; itemId?: string; folderId?: string } | null;

/** The duplicate-cluster count: an initial fetch, then every governance event; returns the effect's cleanup. */
function followDuplicateCount(setDupCount: Setter<number>): () => void {
  let cancelled = false;
  window.mnemo.governance.getDuplicateClusters({ cachedOnly: true })
    .then(r => { if (!cancelled && r.success) setDupCount(r.data?.clusters.length ?? 0); })
    // Rule 7: never a silent swallow. The ring then just stays at whatever it
    // last knew (0 on first boot) — `governance.onEvent` below is still live
    // and will correct it on the next real change, so this is a missed
    // refresh, not a missing feature; still worth a line when it happens.
    .catch(err => console.warn('[NavBar] duplicate-cluster count unavailable:', err));
  const stop = window.mnemo.governance.onEvent(e => { if (!cancelled) setDupCount(e.clusterCount); });
  return () => { cancelled = true; stop(); };
}

/** A tour's commands to the rail (doc 247 §3); returns the effect's cleanup. */
function listenTourRail(setTourHold: Setter<boolean>, setContextMenu: Setter<RailMenu>): () => void {
  const onTourRail = (e: Event) => {
    const cmd = (e as CustomEvent<
      | { type: 'hold'; on: boolean }
      | { type: 'open-menu'; kind: 'item' | 'dock'; itemId?: string; x: number; y: number }
      | { type: 'close-menu' }
    >).detail;
    if (!cmd) return;
    if (cmd.type === 'hold') setTourHold(cmd.on);
    else if (cmd.type === 'close-menu') setContextMenu(null);
    else if (cmd.type === 'open-menu') {
      if (cmd.kind === 'item' && !cmd.itemId) return;
      setContextMenu({ x: cmd.x, y: cmd.y, kind: cmd.kind, itemId: cmd.itemId });
    }
  };
  window.addEventListener('mnemo:tour-rail', onTourRail);
  return () => window.removeEventListener('mnemo:tour-rail', onTourRail);
}

function railLensOptions(
  vertical: boolean, lensPrefs: ReturnType<typeof useDockLensPrefs>, reducedMotion: boolean, railDragging: boolean,
): Parameters<typeof useDockLens>[0] {
  return {
    vertical,
    enabled: lensPrefs.motion !== 'off' && !reducedMotion && !railDragging,
    motion: lensPrefs.motion === 'elastic' ? 'elastic' : 'smooth',
    blur: lensPrefs.blur,
    halo: lensPrefs.halo,
  };
}

/** The slot the rail occupies in the shell. */
function slotStyle(vertical: boolean, activeCollapsed: boolean): CSSProperties {
  return {
    // The slot the rail occupies in the shell: a 52px column on the sides,
    // a 52px row on the top/bottom. Collapsed, it gives its space back.
    width: vertical ? (activeCollapsed ? '0px' : '52px') : '100%',
    height: vertical ? '100%' : (activeCollapsed ? '0px' : '52px'),
    flexShrink: 0,
    position: 'relative',
    transition: 'width 250ms cubic-bezier(0.16, 1, 0.3, 1), height 250ms cubic-bezier(0.16, 1, 0.3, 1)',
    zIndex: 11000,
  };
}

/** Invisible hover strip on the docked edge — where the rail comes back. */
function HoverStrip({ vertical, side, handleMouseEnterTrigger, handleMouseLeaveTrigger }: {
  vertical: boolean; side: NavSide; handleMouseEnterTrigger(): void; handleMouseLeaveTrigger(): void;
}) {
  return (
    <div 
      onMouseEnter={handleMouseEnterTrigger}
      onMouseLeave={handleMouseLeaveTrigger}
      style={{
        position: 'absolute',
        zIndex: 10999,
        background: 'transparent',
        cursor: 'pointer',
        ...(vertical
          ? { top: 0, bottom: 0, width: '12px', ...(side === 'right' ? { right: 0 } : { left: 0 }) }
          : { left: 0, right: 0, height: '12px', ...(side === 'bottom' ? { bottom: 0 } : { top: 0 }) }),
      }}
    />
  );
}

function navStyle({ vertical, side, activeCollapsed, railOut, hiddenOffset }: {
  vertical: boolean; side: NavSide; activeCollapsed: boolean; railOut: boolean; hiddenOffset: string;
}): CSSProperties {
  return {
    width: vertical ? '52px' : '100%',
    height: vertical ? '100%' : '52px',
    background: 'var(--nav-bg)',
    // The hairline always separates the rail from the canvas, so it moves
    // to whichever side faces inwards.
    border: 'none',
    ...(side === 'left' ? { borderRight: '1px solid var(--border-subtle)' } : null),
    ...(side === 'right' ? { borderLeft: '1px solid var(--border-subtle)' } : null),
    ...(side === 'top' ? { borderBottom: '1px solid var(--border-subtle)' } : null),
    ...(side === 'bottom' ? { borderTop: '1px solid var(--border-subtle)' } : null),
    display: 'flex',
    flexDirection: vertical ? 'column' : 'row',
    alignItems: 'center',
    padding: vertical ? '12px 0' : '0 12px',
    gap: '4px',
    // 🚨 No `-webkit-app-region` here. Docked on top and collapsed, the rail
    // hides at -56px, right over the title bar: clipped on screen, but
    // Chromium does not clip app regions, so a `no-drag` on it erased the
    // whole title bar and the window could not be moved. The rail is
    // outside the drag region, so it never needs `no-drag` (see globals.css).
    position: activeCollapsed ? 'absolute' : 'relative',
    // Collapsed, it slides out through its OWN edge and comes back on hover.
    ...(vertical
      ? {
        top: 0, bottom: 0,
        ...(side === 'right'
          ? { right: activeCollapsed ? (railOut ? '0px' : hiddenOffset) : '0px' }
          : { left: activeCollapsed ? (railOut ? '0px' : hiddenOffset) : '0px' }),
      }
      : {
        left: 0, right: 0,
        ...(side === 'bottom'
          ? { bottom: activeCollapsed ? (railOut ? '0px' : hiddenOffset) : '0px' }
          : { top: activeCollapsed ? (railOut ? '0px' : hiddenOffset) : '0px' }),
      }),
    zIndex: 11000,
    boxShadow: activeCollapsed && railOut ? '0 0 24px rgba(0,0,0,0.5)' : 'none',
    transition: 'left 250ms cubic-bezier(0.16, 1, 0.3, 1), right 250ms cubic-bezier(0.16, 1, 0.3, 1), top 250ms cubic-bezier(0.16, 1, 0.3, 1), bottom 250ms cubic-bezier(0.16, 1, 0.3, 1), position 250ms ease, box-shadow 250ms ease',
  };
}

/** Call the orb onto the board (doc 159): talk, and windows open. */
function AskButton({ onAskClick, askActive, askTip, vertical, pack, t }: {
  onAskClick?: () => void; askActive: boolean; askTip: ReturnType<typeof useRailTooltip>; vertical: boolean; pack: Pack; t: T;
}) {
  return (
    <>
      <button
        data-tour="rail-orb"
        onClick={onAskClick}
        aria-label={onAskClick ? t('shortcuts.action.orb') : undefined}
        aria-pressed={onAskClick ? askActive : undefined}
        onMouseEnter={e => { if (onAskClick) askTip.show(e, t('shortcuts.action.orb')); }}
        onMouseLeave={askTip.hide}
        style={{
          width: '28px', height: '28px', borderRadius: '50%', padding: 0,
          border: `1px solid ${askActive ? 'var(--accent-violet, #7c4dff)' : 'var(--nav-logo-border)'}`,
          background: askActive ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 12%, transparent)' : 'transparent',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '10px', color: askActive ? 'var(--accent-violet, #7c4dff)' : 'var(--text-secondary)',
          ...(vertical ? { marginBottom: '12px' } : { marginRight: '12px' }),
          flexShrink: 0,
          cursor: onAskClick ? 'pointer' : 'default',
          animation: askActive ? 'navLogoActive 1.6s ease-in-out infinite' : undefined,
          transition: 'color 200ms, border-color 200ms, background 200ms',
        }}
      >{renderIcon('logo', '∞', pack, 15)}</button>
      {askTip.node}
    </>
  );
}

/** The ⊕ shows on empty room only, gone again as soon as the pointer is on an icon. */
function dockPointerMove(
  e: ReactPointerEvent<HTMLDivElement>, lens: ReturnType<typeof useDockLens>, vertical: boolean, addShown: boolean, setAddShown: Setter<boolean>,
): void {
  lens.onPointerMove(e);
  // Shown on empty room only, gone again as soon as the pointer is on an icon.
  const want = isEmptyDockSpot(e.target, { x: e.clientX, y: e.clientY }, e.currentTarget, vertical) && (addShown || dockHasRoomForAdd(e.currentTarget, vertical));
  if (want !== addShown) setAddShown(want);
}

function dockStyle(vertical: boolean, rootDragOver: boolean): CSSProperties {
  return {
    // No flex gap here: the DockDropZones interleaved below provide the 4px
    // visual gap (with a taller drag hit-area via negative margins).
    display: 'flex',
    flexDirection: vertical ? 'column' : 'row',
    alignItems: 'center',
    ...(vertical
      ? { overflowY: 'auto', overflowX: 'hidden', width: '100%', paddingTop: '8px', paddingBottom: '4px' }
      : { overflowX: 'auto', overflowY: 'hidden', height: '100%', paddingLeft: '8px', paddingRight: '4px' }),
    flex: 1,
    minWidth: 0, minHeight: 0,
    borderRadius: 8, outlineOffset: '-2px',
    outline: rootDragOver ? '1px dashed var(--accent)' : '1px dashed transparent',
    transition: 'outline-color 150ms ease',
  };
}

function dockEntryKey(entry: DockEntry): string {
  return entry.kind === 'item' ? entry.item.id : `folder-${entry.folder.id}`;
}

/** What every dock entry reads from the rail. */
interface DockEntryCtx {
  vertical: boolean;
  dropIndex: number | null;
  railDragging: boolean;
  setDropIndex: Setter<number | null>;
  handleZoneLeave(index: number): void;
  handleReorderDrop(e: React.DragEvent, index: number): void;
  pack: Pack;
  dupLabel(base: string): string;
  isActive(id: string): boolean;
  handleItemClick(item: DockItem): void;
  handleItemCtx(e: React.MouseEvent, itemId: string): void;
  myDayBadge: number;
  dupCount: number;
  dupPulsing: boolean;
  justAddedId: string | null;
  folderActiveCount(folder: DockFolder): number;
  handleFolderCtx(e: React.MouseEvent, folderId: string): void;
  dock: ReturnType<typeof useDockConfig>;
}

/** One dock entry and the drop zone before it. */
function DockEntryView({
  entry, i, vertical, dropIndex, railDragging, setDropIndex, handleZoneLeave, handleReorderDrop, pack, dupLabel, isActive,
  handleItemClick, handleItemCtx, myDayBadge, dupCount, dupPulsing, justAddedId, folderActiveCount, handleFolderCtx, dock,
}: DockEntryCtx & { entry: DockEntry; i: number }) {
  return (
    <Fragment>
      <DockDropZone
        index={i}
        orientation={vertical ? 'vertical' : 'horizontal'}
        active={dropIndex === i}
        enabled={railDragging}
        onHover={setDropIndex}
        onLeave={handleZoneLeave}
        onDropAt={handleReorderDrop}
      />
      {entry.kind === 'item' ? (
        <NavButton
          icon={renderItemIcon(entry.item, pack)}
          label={entry.item.id === 'governance' ? dupLabel(entry.item.label) : entry.item.label}
          itemId={entry.item.id}
          isActive={isActive(entry.item.id)}
          onClick={() => handleItemClick(entry.item)}
          onContextMenu={(e) => handleItemCtx(e, entry.item.id)}
          onHover={() => preloadWidget(entry.item.id)}
          badge={entry.item.id === MY_DAY_DOCK_ID ? myDayBadge : undefined}
          attention={entry.item.id === 'governance' && dupCount > 0}
          attentionPulsing={entry.item.id === 'governance' && dupPulsing}
          justAdded={entry.item.id === justAddedId}
          draggable
          lens
        />
      ) : (
        <NavFolderButton
          folder={entry.folder}
          activeCount={folderActiveCount(entry.folder)}
          onItemClick={handleItemClick}
          isItemActive={isActive}
          onItemCtx={handleItemCtx}
          onFolderCtx={(e) => handleFolderCtx(e, entry.folder.id)}
          onDropItem={(itemId) => dock.moveToFolder(itemId, entry.folder.id)}
          onReorderItem={(itemId, index) => dock.moveToFolder(itemId, entry.folder.id, index)}
        />
      )}
    </Fragment>
  );
}

interface SystemToolsProps extends Pick<NavBarProps,
  'onListPresets' | 'onSavePreset' | 'onLoadPreset' | 'onDeletePreset' | 'onSaveNow' | 'onOrganizeGrid' | 'soloActive'
  | 'onToggleSolo' | 'onOpenGovernance' | 'onToggleWidget' | 'onOpenSettings'> {
  vertical: boolean;
  systemOpen: boolean;
  t: T;
  governanceShieldShown: boolean;
  dupLabel(base: string): string;
  messagesUnread: number;
  toggleSystem(): void;
  dupPulsing: boolean;
  setToolsAnimating: Setter<boolean>;
  foldAxis: FoldAxis;
  toolsExtent: number | null;
  toolsAnimating: boolean;
  reducedMotion: boolean;
  toolsInnerRef: MutableRefObject<HTMLDivElement | null>;
  pack: Pack;
  isActive(id: string): boolean;
  side: NavSide;
  activeCollapsed: boolean;
  toggleCollapse(): void;
}

/** System tools — collapsible group + always-visible toggle & rail collapse. */
function SystemTools({
  vertical, systemOpen, t, governanceShieldShown, dupLabel, messagesUnread, toggleSystem, dupPulsing, setToolsAnimating,
  foldAxis, toolsExtent, toolsAnimating, reducedMotion, toolsInnerRef, onListPresets, onSavePreset, onLoadPreset,
  onDeletePreset, onSaveNow, pack, onOrganizeGrid, soloActive, onToggleSolo, onOpenGovernance, isActive, onToggleWidget,
  onOpenSettings, side, activeCollapsed, toggleCollapse,
}: SystemToolsProps) {
  return (
    <div style={vertical
      ? { display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'center', paddingTop: '4px', borderTop: '1px solid var(--border-subtle)', marginTop: '4px', width: '100%' }
      : { display: 'flex', flexDirection: 'row', gap: '4px', alignItems: 'center', paddingLeft: '4px', borderLeft: '1px solid var(--border-subtle)', marginLeft: '4px', height: '100%' }}>
      {/* Toggle: show/hide the system tools to free room for more dock items.
          It carries the governance signal while the tools are hidden — the
          button that holds it is behind this one. */}
      {/* The same arrow as the desktop pager's switch (FoldChevron), by the
          same rule: it points the way the tools will move. They sit at the
          rail's END (the dock takes the free room), so they unfold toward
          the start, into the dock, and fold back toward the end. */}
      <NavButton
        icon={<FoldChevron dir={railFoldDirection({ vertical, anchor: 'end', open: systemOpen })} />}
        label={systemOpen
          ? t('nav.hide_tools')
          : governanceShieldShown ? dupLabel(t('nav.show_tools'))
            : messagesUnread > 0 ? `${t('nav.show_tools')} — ${t('founderMessages.unread', { n: messagesUnread })}`
              : t('nav.show_tools')}
        itemId="sys-tools"
        isActive={false}
        onClick={toggleSystem}
        attention={!systemOpen && (governanceShieldShown || messagesUnread > 0)}
        attentionPulsing={dupPulsing}
      />

      {/* Collapsible group (slides open/closed).
          The fold travels along the RAIL's axis — on a row it gives back
          width, which is the whole point of folding (navToolsFold). */}
      <div
        onTransitionEnd={(e) => { if (isFoldTransitionEnd(e.propertyName, foldAxis)) setToolsAnimating(false); }}
        style={toolsFoldStyle({
          open: systemOpen,
          axis: foldAxis,
          measured: toolsExtent,
          animating: toolsAnimating,
          reducedMotion,
        })}
      >
      <div ref={toolsInnerRef} style={foldInnerStyle(foldAxis)}>
        {onListPresets && onSavePreset && onLoadPreset && onDeletePreset && (
          <PresetMenu
            onSavePreset={onSavePreset}
            onLoadPreset={onLoadPreset}
            onListPresets={onListPresets}
            onDeletePreset={onDeletePreset}
            onSaveNow={onSaveNow}
          />
        )}
        <DisplayPicker />
        <NavButton icon={renderIcon('sys-grid', '⛶', pack)} label={t('nav.organizeGrid')} isActive={false} onClick={onOrganizeGrid} />
        <NavButton
          icon={renderIcon('sys-solo', '◱', pack)}
          label={soloActive ? t('nav.soloOff') : t('nav.solo')}
          isActive={soloActive}
          onClick={onToggleSolo}
        />
        {/* Memory health left the rail on 2026-10-12: it is a catalogue
            widget now, offered on a right-click of the dock. The shield
            comes back here ONLY while duplicates wait and the widget is
            not docked at the top level: a signal with no button to press
            is a dead end, and the tools toggle's ring would open a group that does not
            hold the answer. */}
        {governanceShieldShown && (
          <NavButton
            icon={renderIcon('sys-governance', '⛨', pack)}
            label={dupLabel(t('governance.title'))}
            itemId="governance"
            isActive={false}
            onClick={onOpenGovernance}
            onHover={() => preloadWidget('governance')}
            attention
            attentionPulsing={dupPulsing}
          />
        )}
        <NavButton
          icon={renderIcon('sys-messages', '✉', pack)}
          label={messagesUnread > 0
            ? `${t('founderMessages.title')} — ${t('founderMessages.unread', { n: messagesUnread })}`
            : t('founderMessages.title')}
          itemId={MESSAGES_WIDGET_ID}
          isActive={isActive(MESSAGES_WIDGET_ID)}
          onClick={() => onToggleWidget(MESSAGES_WIDGET_ID)}
          onHover={() => preloadWidget(MESSAGES_WIDGET_ID)}
          attention={messagesUnread > 0}
        />
        <NavButton icon={renderIcon('sys-settings', '⚙', pack)} label={t('nav.settings')} itemId="settings" isActive={false} onClick={onOpenSettings} onHover={() => preloadWidget('settings')} />
      </div>
      </div>

      {/* Rail collapse — always visible. Every pack draws it for a LEFT
          rail; it turns with the edge so the panel bar sits on the rail's
          edge and the arrow points at it to hide, away from it to expand
          (railCollapseDirection). */}
      <NavButton
        icon={
          <span
            data-fold-dir={railCollapseDirection(side, activeCollapsed)}
            style={{ display: 'inline-flex', transform: `rotate(${railEdgeAngle(side)}deg)` }}
          >
            {renderIcon(activeCollapsed ? 'sys-expand' : 'sys-collapse', activeCollapsed ? '»' : '«', pack)}
          </span>
        }
        label={activeCollapsed ? t('nav.expand') : t('nav.collapse')}
        itemId="sys-collapse"
        isActive={false}
        onClick={toggleCollapse}
      />
    </div>
  );
}

function dockHoldsItem(entries: DockEntry[], id: string): boolean {
  return entries.some(e => e.kind === 'item' && e.item.id === id);
}

/** Drop on an in-between zone → reorder (see `handleReorderDrop`). */
function reorderDrop(e: React.DragEvent, index: number, d: {
  setDropIndex: Setter<number | null>; setRootDragOver: Setter<boolean>; moveEntryToIndex: ReturnType<typeof useDockConfig>['moveEntryToIndex'];
}): void {
  d.setDropIndex(null);
  d.setRootDragOver(false);
  const raw = e.dataTransfer.getData('text/plain');
  if (!raw) return;
  if (raw.startsWith(FOLDER_DRAG_PREFIX)) d.moveEntryToIndex('folder', raw.slice(FOLDER_DRAG_PREFIX.length), index);
  else d.moveEntryToIndex('item', raw, index);
}

/** Measures the tools group's own extent, again on every resize; returns the effect's cleanup. */
function measureToolsExtent(el: HTMLDivElement | null, foldAxis: FoldAxis, setToolsExtent: Setter<number | null>): (() => void) | undefined {
  if (!el) return;
  const read = () => {
    const box = el.getBoundingClientRect();
    const px = Math.ceil(foldAxis === 'width' ? box.width : box.height);
    setToolsExtent(prev => (px > 0 && px !== prev ? px : prev));
  };
  read();
  if (typeof ResizeObserver === 'undefined') return;   // jsdom, old runtimes: the constant stands
  const ro = new ResizeObserver(read);
  ro.observe(el);
  return () => ro.disconnect();
}

/** A collapsed rail stays out while one of its menus, a tour or a just-added icon holds it. */
function railHeldOut(menuHovered: boolean, contextMenu: RailMenu, tourHold: boolean, justAddedId: string | null): boolean {
  return menuHovered || contextMenu !== null || tourHold || justAddedId !== null;
}

function scrollDockToEnd(justAddedId: string | null, dockEl: HTMLDivElement | null, vertical: boolean): void {
  if (!justAddedId || !dockEl) return;
  if (vertical) dockEl.scrollTop = dockEl.scrollHeight;
  else dockEl.scrollLeft = dockEl.scrollWidth;
}

function railSeparatorStyle(vertical: boolean): CSSProperties {
  return vertical
    ? { width: '20px', height: '1px', background: 'var(--border-subtle)', flexShrink: 0 }
    : { width: '1px', height: '20px', background: 'var(--border-subtle)', flexShrink: 0 };
}

function dockDragLeave(e: React.DragEvent<HTMLDivElement>, setRootDragOver: Setter<boolean>): void {
  if (!e.currentTarget.contains(e.relatedTarget as Node)) setRootDragOver(false);
}

function dockDrop(e: React.DragEvent<HTMLDivElement>, setRootDragOver: Setter<boolean>, moveToRoot: (itemId: string) => void): void {
  // A drop on a folder stops propagation (moveToFolder); anything reaching here
  // landed on the rail itself → pull the item back out to the top level.
  e.preventDefault();
  setRootDragOver(false);
  const itemId = e.dataTransfer.getData('text/plain');
  if (itemId) moveToRoot(itemId);
}

function launchFromMenu(
  itemId: string, mode: 'widget' | 'standalone', findDockItem: (id: string) => DockItem | null,
  launchPlugin: (item: DockItem, mode: 'widget' | 'standalone') => void,
): void {
  const item = findDockItem(itemId);
  if (item && item.type === 'plugin') launchPlugin(item, mode);
}
