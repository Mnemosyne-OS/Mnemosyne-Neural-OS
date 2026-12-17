// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsContent — The settings sidebar + page switcher.
 *
 * Layout-only shell shared between entry points. It fills its parent (flex),
 * so it works both as a floating widget (SettingsWidget) and, with `onClose`,
 * as a full-screen panel that shows a back button.
 */
import { useState, useEffect, useCallback, useMemo, useRef, Suspense, type CSSProperties, type Dispatch, type MutableRefObject, type ReactElement, type RefObject, type SetStateAction, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { motion, AnimatePresence } from 'framer-motion';
import { useI18n } from '../../i18n/useI18n';
import {
  OPEN_SETTINGS_EVENT, peekSettingsDeepLink, consumeSettingsDeepLink, linkHasPayload, openSettingsAt,
  type SettingsDeepLink,
} from '../../lib/settingsDeepLink';
import { searchSettings, SEARCH_TABS, type SettingsSearchHit } from './settingsSearch';
import { writeSettingsTab } from './settingsLayout';
import { useSetupTodo } from '../../hooks/useSetupTodo';
import { useDevMode } from '../../lib/devMode';
import { useIconPack, renderIcon } from '../../theme/iconPacks';
import { useRailTooltip } from '../shell/nav/Tooltip';
import { layoutZoom, useDockLens } from '../shell/nav/useDockLens';
import { useDockLensPrefs, useReducedMotion } from '../shell/nav/dockLensPrefs';
import { NAV_BUTTON_TRANSITION, isLensFar } from '../shell/nav/dockLens';
import { CANVAS_VIEW_EVENT } from '../canvas/canvasPan';
import { SettingsLoader } from './SettingsLoader';
import { SettingsLeaveGuardContext, createLeaveGuardRegistry } from './settingsLeaveGuard';
import { withIpcTimeout } from '../../lib/ipcTimeout';

// Settings pages are lazy-loaded — only the active page's code is fetched, and a
// page stays out of the bundle until you open it. The ∞ loader covers the brief
// fetch (most pages load before it can even paint).
const ProfilePage = lazyWithRetry(() => import('./pages/ProfilePage'), { name: 'ProfilePage' });
const ApiSettings = lazyWithRetry(() => import('./pages/ApiSettings'), { name: 'ApiSettings' });
const AppearanceSettings = lazyWithRetry(() => import('./pages/AppearanceSettings'), { name: 'AppearanceSettings' });
const ShortcutsSettings = lazyWithRetry(() => import('./pages/ShortcutsSettings'), { name: 'ShortcutsSettings' });
const GovernanceSettings = lazyWithRetry(() => import('./pages/GovernanceSettings'), { name: 'GovernanceSettings' });
const RetrievalSettings = lazyWithRetry(() => import('./pages/RetrievalSettings'), { name: 'RetrievalSettings' });
const HarnessSettings = lazyWithRetry(() => import('./pages/harness/HarnessSettings'), { name: 'HarnessSettings' });
const DreamSettings = lazyWithRetry(() => import('./pages/DreamSettings'), { name: 'DreamSettings' });
const WebSettings = lazyWithRetry(() => import('./pages/WebSettings'), { name: 'WebSettings' });
const SoulSettings = lazyWithRetry(() => import('./pages/SoulSettings'), { name: 'SoulSettings' });
const VoiceSettings = lazyWithRetry(() => import('./pages/VoiceSettings'), { name: 'VoiceSettings' });
const CommandsSettings = lazyWithRetry(() => import('./pages/CommandsSettings'), { name: 'CommandsSettings' });
const OcrSettings = lazyWithRetry(() => import('./pages/OcrSettings'), { name: 'OcrSettings' });
const TheiaSettings = lazyWithRetry(() => import('./pages/TheiaSettings'), { name: 'TheiaSettings' });
const VideoSettings = lazyWithRetry(() => import('./pages/VideoSettings'), { name: 'VideoSettings' });
const GestureSettings = lazyWithRetry(() => import('./pages/GestureSettings'), { name: 'GestureSettings' });
const GuardSettings = lazyWithRetry(() => import('./pages/GuardSettings'), { name: 'GuardSettings' });
const P2PSettings = lazyWithRetry(() => import('./pages/P2PSettings'), { name: 'P2PSettings' });
const AgentsSettings = lazyWithRetry(() => import('./pages/AgentsSettings'), { name: 'AgentsSettings' });
const MailSettings = lazyWithRetry(() => import('./pages/MailSettings'), { name: 'MailSettings' });
const NotificationSettings = lazyWithRetry(() => import('./pages/NotificationSettings'), { name: 'NotificationSettings' });
const AboutPage = lazyWithRetry(() => import('./pages/AboutPage'), { name: 'AboutPage' });
const DevelopersPage = lazyWithRetry(() => import('./pages/DevelopersPage'), { name: 'DevelopersPage' });
const DeveloperPage = lazyWithRetry(() => import('./pages/DeveloperPage'), { name: 'DeveloperPage' });
const VaultManager = lazyWithRetry(() => import('./pages/VaultManager'), { name: 'VaultManager' });
const ConnectorsPage = lazyWithRetry(() => import('./pages/ConnectorsPage'), { name: 'ConnectorsPage' });
const OrgServerPage = lazyWithRetry(() => import('./pages/OrgServerPage'), { name: 'OrgServerPage' });
const BenchmarksPage = lazyWithRetry(() => import('./pages/BenchmarksPage'), { name: 'BenchmarksPage' });
const SpineStudio = lazyWithRetry(() => import('./pages/SpineStudio'), { name: 'SpineStudio' });
const SetupTodoPage = lazyWithRetry(() => import('./pages/SetupTodoPage'), { name: 'SetupTodoPage' });
const ResetSettings = lazyWithRetry(() => import('./pages/ResetSettings'), { name: 'ResetSettings' });
const BackupSettings = lazyWithRetry(() => import('./pages/BackupSettings'), { name: 'BackupSettings' });
const CartridgeSettings = lazyWithRetry(() => import('./pages/CartridgeSettings'), { name: 'CartridgeSettings' });
const UnsavedChangesDialog = lazyWithRetry(() => import('./UnsavedChangesDialog'), { name: 'UnsavedChangesDialog' });

type SettingsPage = 'profile' | 'api' | 'appearance' | 'shortcuts' | 'notifications' | 'governance' | 'retrieval' | 'harness' | 'benchmarks' | 'dream' | 'web' | 'soul' | 'voice' | 'commands' | 'gestures' | 'guard' | 'p2p' | 'agents' | 'mail' | 'ocr' | 'theia' | 'video' | 'about' | 'vaults' | 'orgServer' | 'connectors' | 'spineStudio' | 'setup' | 'reset' | 'backup' | 'cartridge' | 'developers' | 'developer';
interface NavItem { id: SettingsPage; icon: string; labelKey: string; badge?: boolean }

// Icons are the GEOMETRIC pack fallbacks (doc 59 §1.3 — no emoji in chrome);
// the lucide/emoji packs override them per id in theme/iconPacks.
/**
 * Rail order — who you are, then how it looks, then what it runs on, then the
 * engine, then the rules. Set by hand, not by feature age: the previous order
 * was the sequence these pages happened to be written in.
 *
 * `setup` (the quick-links checklist) and `developer` are injected around this
 * list below, since both are conditional.
 */
const NAV_BASE: NavItem[] = [
  { id: 'profile',    icon: '◉', labelKey: 'nav.profile' },
  { id: 'appearance', icon: '◑', labelKey: 'nav.appearance' },
  { id: 'api',        icon: '⌗', labelKey: 'nav.api' },
  { id: 'vaults',     icon: '⬡', labelKey: 'nav.vaults' },
  // Right after Vaults: the organisation's server and its spaces (doc 271), a
  // page of its own since 2026-11-30 (Tony: not a tab under Vaults).
  { id: 'orgServer',  icon: '⧈', labelKey: 'nav.orgServer' },
  // Right after Vaults: the notes systems memory reads from, one tile each.
  { id: 'connectors', icon: '⇲', labelKey: 'nav.connectors' },
  { id: 'ocr',        icon: '¶', labelKey: 'nav.ocr' },
  { id: 'theia',      icon: '◎', labelKey: 'nav.theia' },
  // Right after Images: ffmpeg, downloaded at the moment an app needs it (doc 89).
  // NVIDIA is a tab of this page since 2026-10-23, no longer a rail entry.
  { id: 'video',      icon: '▷', labelKey: 'nav.video' },
  { id: 'voice',      icon: '∿', labelKey: 'nav.voice' },
  // Right after Voice: the phrases that act, spoken OR typed (field 2026-09-18:
  // at the bottom of the Voice page nobody found them).
  { id: 'commands',   icon: '❝', labelKey: 'nav.commands' },
  { id: 'gestures',   icon: '⋔', labelKey: 'nav.gestures' },
  // Right after Gestures: the other page that opens a sensor while you are away (doc 152).
  { id: 'guard',      icon: '⛉', labelKey: 'nav.guard' },
  { id: 'spineStudio', icon: '⌇', labelKey: 'spineStudio.title' },
  { id: 'dream',      icon: '☾', labelKey: 'nav.dream' },
  { id: 'retrieval',  icon: '⌖', labelKey: 'nav.retrieval' },
  // Right after Retrieval: what surrounds the model, seen and set (doc 207).
  { id: 'harness',    icon: '⊞', labelKey: 'nav.harness' },
  // Right after Harness: measures of this machine, sent only by choice (doc 291).
  // A page of its own since 2026-12-04: benches of local models will join it.
  { id: 'benchmarks', icon: '◔', labelKey: 'nav.benchmarks' },
  { id: 'governance', icon: '⛨', labelKey: 'nav.governance' },
  // Right after governance: who may reach this install's PUBLISHED memory,
  // machine to machine (doc 107). Its own page because it is set up WITH
  // another person, who has to be told where to click (field 2026-09-15).
  { id: 'p2p',        icon: '⇄', labelKey: 'nav.p2p' },
  // Right after P2P: the agents that run on this machine and the others
  // (doc 133). Its own page for the same reason as P2P.
  { id: 'agents',     icon: '⌬', labelKey: 'nav.agents' },
  // Right after Agents: the account the recap mail goes out from (doc 154 lot 8).
  { id: 'mail',       icon: '✉', labelKey: 'nav.mail' },
  { id: 'shortcuts',  icon: '⌘', labelKey: 'nav.shortcuts' },
  { id: 'notifications', icon: '◔', labelKey: 'nav.notifications' },
  // The rest, after.
  { id: 'web',        icon: '◍', labelKey: 'nav.web' },
  { id: 'soul',       icon: '❋', labelKey: 'nav.soul' },
  { id: 'backup',     icon: '⬚', labelKey: 'nav.backup' },
  // Next to the backup, because both answer "what survives moving?" — but its
  // own page: a backup is a copy you hope never to need, a cartridge is a
  // memory you take somewhere (doc 66 §1).
  { id: 'cartridge',  icon: '⏏', labelKey: 'nav.cartridge' },
  { id: 'developers', icon: '⟨⟩', labelKey: 'nav.developers' },
  { id: 'about',      icon: '∞', labelKey: 'nav.about' },
];

/** Asks before running `proceed` when the open page holds unsaved changes. */
export type SettingsLeaveRequest = (proceed: () => void) => void;

/**
 * How far the list reaches over the page while the board is zoomed out, in
 * px: a 159 px row at the peak of the boosted lens is about 418 px, 259 of
 * them left of the column (doc 59 §8.2). The elastic aims lower
 * (lensElasticMax) so that its 37 % bounce peaks near the magnify's ×2.4, not
 * past this budget (§8.6).
 */
const RAIL_LENS_OUT_PX = 260;

/**
 * A rail row's tint, as a CSS variable the row paints as its background. A
 * variable and not the background itself: a row swollen out over the page
 * lays it over an opaque ground (`.settings-rail-far` in globals.css).
 */
function railRowTint(isActive: boolean, hovered: boolean): string {
  if (isActive) return 'var(--bg-surface-hover)';
  return hovered ? 'var(--bg-surface)' : 'transparent';
}

interface SettingsContentProps {
  onClose?: () => void;
  onReset?: () => void;
  /**
   * Filled with this panel's leave request, for a host whose own close control
   * lives outside the panel (the widget's ✕ is drawn by WidgetShell).
   */
  leaveRequestRef?: MutableRefObject<SettingsLeaveRequest | null>;
}

/**
 * A save that never answers must not hold the dialog forever (rule 9). Above
 * the longest save a page runs behind its guard: Spine Studio's « apply the
 * corrections » is allowed 120 s (TOPIC_LONG_MS); at 60 s the container gave
 * up on a run still going (review of the UX pass, 2026-11-14).
 */
const LEAVE_SAVE_DEADLINE_MS = 130_000;

export default function SettingsContent({ onClose, onReset, leaveRequestRef }: SettingsContentProps) {
  const { t } = useI18n();
  const { pack } = useIconPack(); // section-rail icons follow the chosen icon pack
  const tip = useRailTooltip('left'); // themed tooltips (bubble opens left of the right-edge rail)
  const [page, setPage] = useState<SettingsPage>('profile');
  const { count: todoCount } = useSetupTodo();
  const devMode = useDevMode();

  // A failed automatic backup said so on its own page only (audit
  // backup-status-tiny-and-invisible): the rail marks « Backup » too. Read
  // again at each page change, so a backup run from that page clears it.
  const [backupFailed, setBackupFailed] = useState(false);
  useEffect(() => readBackupMark(setBackupFailed), [page]);

  // ── Leave guard (doc 154 §8.1) ──────────────────────────────────────────
  // The open page may declare unsaved changes; every way out of it goes
  // through `requestLeave`, which asks only when the page says it is dirty.
  // The guard is read at the moment of leaving, never copied into state.
  const guards = useMemo(() => createLeaveGuardRegistry(), []);
  const [pendingLeave, setPendingLeave] = useState<{ proceed: () => void; cancel?: () => void } | null>(null);
  const [leaveSaving, setLeaveSaving] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const requestLeave = useCallback((proceed: () => void, cancel?: () => void) => askLeave(guards, setPendingLeave, proceed, cancel), [guards]);

  useEffect(() => lendLeaveRequest(leaveRequestRef, requestLeave), [leaveRequestRef, requestLeave]);

  const goTo = useCallback((next: SettingsPage) => goToPage(next, page, requestLeave, setPage), [page, requestLeave]);

  const leaveSave = async () => {
    const pending = pendingLeave;
    const guard = guards.current();
    if (!pending) return;
    if (!guard) { setPendingLeave(null); pending.proceed(); return; }
    setLeaveSaving(true);
    let ok = false;
    try {
      ok = await withIpcTimeout(guard.save(), 'settings.leave.save', LEAVE_SAVE_DEADLINE_MS);
    } catch (err) {
      // The page shows its own error line; this one only says the save did not answer.
      console.error('[SettingsContent] saving before leaving failed:', err instanceof Error ? err.message : err);
      ok = false;
    }
    if (!alive.current) return;
    setLeaveSaving(false);
    setPendingLeave(null);
    // A failed save keeps the person on the page, where the error is.
    if (ok) pending.proceed();
  };
  const leaveDiscard = () => {
    const pending = pendingLeave;
    setPendingLeave(null);
    pending?.proceed();
  };
  const leaveCancel = () => {
    const pending = pendingLeave;
    setPendingLeave(null);
    pending?.cancel?.();
  };

  // If dev mode is turned off while its page is open, fall back to About (the nav
  // item vanishes, so the page would otherwise render nothing).
  useEffect(() => { leaveDeveloperPage(devMode, page, setPage); }, [devMode, page]);

  // Deep link (lib/settingsDeepLink) — jump to the requested section whether we
  // were just mounted by the event or already open when it fired. The payload
  // is only PEEKED here; the target page consumes it.
  const pageRef = useRef(page);
  useEffect(() => { pageRef.current = page; }, [page]);
  useEffect(() => {
    const jump = () => {
      const link = peekSettingsDeepLink();
      if (!link) return;
      // A link to the page already open leaves nothing: the page serves its
      // own tab or vault from the same event. Asking « save before leaving? »
      // there offered to discard edits that stay on screen (audit 2026-11-14,
      // the chat's key door with Intelligence modified).
      if (link.page === pageRef.current) {
        if (!linkHasPayload(link)) consumeSettingsDeepLink();
        return;
      }
      requestLeave(() => {
        setPage(link.page);
        // Page-only links are fully served here; links carrying a payload
        // (vaultPath, rebuildAll) stay pending for the target page to consume.
        if (!linkHasPayload(link)) consumeSettingsDeepLink();
      }, () => {
        // Staying on the modified page drops the link: a payload left
        // pending would be served by some later, unrelated visit.
        consumeSettingsDeepLink();
      });
    };
    jump();
    window.addEventListener(OPEN_SETTINGS_EVENT, jump);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, jump);
  }, [requestLeave]);

  // Mini / folded sidebar — collapses the right rail to icons only, for as
  // long as Settings stays open. Every opening starts with the list open
  // (2026-11-17): a fold that was remembered under `mnemo:settings-nav-collapsed`
  // came back on every opening, and the list of pages is what Settings opens on.
  const [collapsed, setCollapsed] = useState(false);
  const toggleCollapsed = () => { setCollapsed(prev => !prev); };

  // Inject the 'setup' nav item only when there are pending steps, and the hidden
  // 'developer' item only once dev mode is unlocked (About → tap version 8×).
  //
  // 'setup' sits just BELOW profile rather than above it: it is a list of links
  // into the other pages, so it reads as a shortcut off the top of the rail — and
  // it comes and goes with the pending count, which should not be able to shift
  // the first item people aim for.
  // slice(0, 1) rather than a destructured head: NAV_BASE is a literal that is
  // never empty, but spreading a slice keeps the types honest without asserting.
  const nav: NavItem[] = navOf(todoCount, devMode);

  // ── Search (2026-11-14, audit SH-01) ────────────────────────────────────
  // About thirty pages and forty-five tabs, and nothing to look one up by
  // name. The field lists « Page › Tab » lines found by their label or by the
  // words written for them in each language (settingsSearch.kw*).
  const [query, setQuery] = useState('');
  const [activeHit, setActiveHit] = useState(0);
  /** Bumped to remount the page when the search lands on another tab of it. */
  const [pageNonce, setPageNonce] = useState(0);
  const searchRef = useRef<HTMLInputElement | null>(null);
  /** Set when the folded rail's search button unfolds it: focus once it is drawn. */
  const [focusSearch, setFocusSearch] = useState(false);
  const hits = useMemo<SettingsSearchHit[]>(
    () => searchSettings(query, k => t(k as Parameters<typeof t>[0]), p => nav.some(n => n.id === p) || p === 'reset'),
    // `nav` is rebuilt every render from two inputs: depend on those.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, t, devMode, todoCount],
  );
  useEffect(() => { setActiveHit(0); }, [query]);
  useEffect(() => { focusSearchOnce(focusSearch, collapsed, searchRef, setFocusSearch); }, [focusSearch, collapsed]);

  /**
   * Opens what a result names. A page that reads tab links gets one: the tab
   * is served for this visit and the remembered tab stays the person's. The
   * others open on the tab found by writing it as their remembered tab, which
   * is what picking it there would have done; the page is remounted, so a hit
   * on another tab of the page already open lands too.
   */
  const openHit = useCallback((hit: SettingsSearchHit) => openSearchHit(hit, { setQuery, requestLeave, setPage, setPageNonce }), [requestLeave]);

  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveHit(i => Math.min(i + 1, Math.max(hits.length - 1, 0))); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActiveHit(i => Math.max(i - 1, 0)); return; }
    if (e.key === 'Enter') {
      const hit = hits[activeHit] ?? hits[0];
      if (hit) { e.preventDefault(); openHit(hit); }
      return;
    }
    if (e.key === 'Escape') {
      if (query) { e.preventDefault(); e.stopPropagation(); setQuery(''); }
    }
  };

  /** Whether the rail's list goes on below what is shown (the fade). */
  const railListRef = useRef<HTMLDivElement | null>(null);

  /**
   * The menu's lens on this list too (doc 59 §8.2): the same setting as the
   * rail's (motion, off, reduced motion), and it swells more the farther the
   * board is zoomed out, since Settings is a window on the board. No blur, no
   * halo here: blurred labels are the opposite of what a reading list needs.
   */
  const lensPrefs = useDockLensPrefs();
  const reducedMotion = useReducedMotion();
  const listLens = useDockLens(listLensOptions(lensPrefs, reducedMotion, collapsed));
  const listLensRef = listLens.ref;
  const setRailList = useCallback((el: HTMLDivElement | null) => {
    railListRef.current = el;
    listLensRef(el);
  }, [listLensRef]);

  /**
   * Board zoomed out, list open: the rows swell out over the page instead of
   * being cut by the column (doc 59 §8.2). Read from the list's own painted
   * size, at mount, on every pan or zoom of the board, and when the pointer
   * comes in (the rows are at rest then). Tied to the zoom, never to the
   * pointer: a column that closed again on leave would cut the rows while
   * they relax.
   */
  const [lensFar, setLensFar] = useState(false);
  const syncLensFar = useCallback(() => {
    const el = railListRef.current;
    setLensFar(!collapsed && el !== null && isLensFar(layoutZoom(el, true)));
  }, [collapsed]);
  useEffect(() => {
    syncLensFar();
    window.addEventListener(CANVAS_VIEW_EVENT, syncLensFar);
    return () => window.removeEventListener(CANVAS_VIEW_EVENT, syncLensFar);
  }, [syncLensFar]);
  const [railMore, setRailMore] = useState(false);
  const updateRailMore = useCallback(() => {
    const el = railListRef.current;
    if (!el) return;
    setRailMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);
  useEffect(() => watchRailMore(railListRef, updateRailMore), [updateRailMore, collapsed, query, nav.length]);

  return (
    <SettingsLeaveGuardContext.Provider value={guards.registry}>
    <div style={{ display: 'flex', flex: 1, minHeight: 0, width: '100%', background: 'var(--bg-panel)' }}>
      {/* Content — scrollable (left) */}
      <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', display: 'flex', justifyContent: 'center', padding: '28px 32px' }}>
        <div style={{ width: '100%', maxWidth: '1400px' }}>
          <AnimatePresence mode="wait">
            <motion.div
              key={`${page}:${pageNonce}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              <Suspense fallback={<SettingsLoader />}>
                {/* One page failing is one page failing. Every page here is a
                    lazy chunk, and without this the nearest boundary was the
                    one around the whole window: a Profile chunk that did not
                    arrive took the sidebar, the other twenty-three pages and
                    the window with it (field 2026-09-12, through the widget
                    door). The boundary sits INSIDE the keyed motion.div, so
                    picking another page in the sidebar mounts a fresh one and
                    clears the card without a reload. */}
                <ErrorBoundary fallbackLabel={page} surface={`settings:${page}`}>
                {PAGE_VIEWS[page]?.({ goTo, onReset })}
                </ErrorBoundary>
              </Suspense>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* Sidebar — right side, collapsible to a mini icon rail. Three parts
          (2026-11-14, audit SH-02): the header and the search stay at the top,
          the list scrolls, and « Reset » stays at the foot. At the default size
          about eight entries sat under the fold, Reset and Backup among them,
          with nothing saying the list went on. */}
      <div style={{
        width: collapsed ? '56px' : '180px', flexShrink: 0,
        borderLeft: '1px solid var(--border-subtle)',
        display: 'flex', flexDirection: 'column', minHeight: 0,
        // Far, a swollen row reaches over the page: no clip, and a stacking
        // context of its own so a positioned card of the page does not paint
        // over it.
        ...(lensFar ? { overflow: 'visible', position: 'relative', zIndex: 1 } : { overflow: 'hidden' }),
        transition: 'width 200ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}>
        <div style={{ padding: '16px 10px 0', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
        {/* Header — collapse toggle + (label/back when expanded) */}
        <RailHeader collapsed={collapsed} onClose={onClose} requestLeave={requestLeave} toggleCollapsed={toggleCollapsed} tip={tip} t={t} />

        {/* Search: a field when the rail is open, a button that opens it when folded. */}
        <RailSearch
          collapsed={collapsed} toggleCollapsed={toggleCollapsed} setFocusSearch={setFocusSearch} searchRef={searchRef}
          query={query} setQuery={setQuery} onSearchKey={onSearchKey} tip={tip} t={t}
        />

        </div>

        <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div
          ref={setRailList}
          onScroll={() => { updateRailMore(); listLens.onScroll(); }}
          onPointerMove={listLens.onPointerMove}
          onPointerLeave={listLens.onPointerLeave}
          data-testid="settings-rail-list"
          className={lensFar ? 'settings-rail-far' : undefined}
          style={{
            flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden',
            // Far, the box (and its clip) reaches RAIL_LENS_OUT_PX over the
            // page, and lets the pointer through to the page there: only the
            // column below (and a row swollen over the page) takes it.
            ...(lensFar ? { marginLeft: -RAIL_LENS_OUT_PX, paddingLeft: RAIL_LENS_OUT_PX, pointerEvents: 'none' } : null),
          }}
        >
        <div
          onPointerEnter={syncLensFar}
          style={{ display: 'flex', flexDirection: 'column', gap: '2px', padding: '0 10px 6px', pointerEvents: 'auto' }}
        >
        {/* While searching, the results take the place of the rail's list. */}
        {!collapsed && query.trim() !== '' && (
          <SearchResults hits={hits} activeHit={activeHit} setActiveHit={setActiveHit} openHit={openHit} query={query} t={t} />
        )}

        {(collapsed || query.trim() === '') && nav.map(item => (
          <RailRow
            key={item.id} item={item} page={page} goTo={goTo} collapsed={collapsed} lensFar={lensFar}
            backupFailed={backupFailed} todoCount={todoCount} pack={pack} tip={tip} t={t}
          />
        ))}

        </div>
        </div>
        {/* The list goes on below: a fade says so, and goes once at its end. */}
        {railMore && (
          <div aria-hidden data-testid="settings-rail-more" style={{
            position: 'absolute', left: 0, right: 0, bottom: 0, height: '28px', pointerEvents: 'none',
            background: 'linear-gradient(to bottom, transparent, var(--bg-panel))',
          }} />
        )}
        </div>

        {/* Reset — pinned at the foot, out of the list that scrolls (danger action) */}
        <div style={{ padding: '6px 10px 14px', flexShrink: 0, display: 'flex', flexDirection: 'column' }}>
        <RailReset collapsed={collapsed} page={page} goTo={goTo} pack={pack} tip={tip} t={t} />
        </div>
      </div>
      {tip.node}
      {pendingLeave && (
        <Suspense fallback={null}>
          <UnsavedChangesDialog saving={leaveSaving} onSave={() => void leaveSave()} onDiscard={leaveDiscard} onCancel={leaveCancel} />
        </Suspense>
      )}
    </div>
    </SettingsLeaveGuardContext.Provider>
  );
}

// ── What the container does (called from its hooks, which stay in order above) ──

type T = ReturnType<typeof useI18n>['t'];
type Setter<S> = Dispatch<SetStateAction<S>>;
type Tip = ReturnType<typeof useRailTooltip>;
type Pack = ReturnType<typeof useIconPack>['pack'];
type PendingLeave = { proceed: () => void; cancel?: () => void } | null;

const railIconBtn: CSSProperties = {
  width: '24px', height: '24px', borderRadius: '6px', fontSize: '12px',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-muted)', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  transition: 'all 150ms ease-out', flexShrink: 0,
};

/** What the page area shows for each page of the rail. */
const PAGE_VIEWS: Record<SettingsPage, (p: { goTo(next: SettingsPage): void; onReset?: () => void }) => ReactElement> = {
  setup: ({ goTo }) => <SetupTodoPage onNavigate={p => goTo(p as SettingsPage)} />,
  profile: () => <ProfilePage />,
  api: () => <ApiSettings />,
  vaults: () => <VaultManager />,
  orgServer: () => <OrgServerPage />,
  connectors: () => <ConnectorsPage />,
  spineStudio: () => <SpineStudio />,
  backup: () => <BackupSettings />,
  cartridge: () => <CartridgeSettings />,
  appearance: () => <AppearanceSettings />,
  shortcuts: () => <ShortcutsSettings />,
  governance: () => <GovernanceSettings />,
  retrieval: () => <RetrievalSettings />,
  harness: () => <HarnessSettings />,
  benchmarks: () => <BenchmarksPage />,
  dream: () => <DreamSettings />,
  web: () => <WebSettings />,
  soul: () => <SoulSettings />,
  voice: () => <VoiceSettings />,
  commands: () => <CommandsSettings />,
  gestures: () => <GestureSettings />,
  guard: () => <GuardSettings />,
  p2p: () => <P2PSettings />,
  agents: () => <AgentsSettings />,
  mail: () => <MailSettings />,
  ocr: () => <OcrSettings />,
  theia: () => <TheiaSettings />,
  video: () => <VideoSettings />,
  notifications: () => <NotificationSettings />,
  about: () => <AboutPage />,
  developers: () => <DevelopersPage />,
  developer: () => <DeveloperPage />,
  reset: ({ onReset }) => <ResetSettings onReset={onReset} />,
};

/** Whether the last automatic backup failed, for the rail's mark; returns the effect's cleanup. */
function readBackupMark(setBackupFailed: Setter<boolean>): (() => void) | undefined {
  const bridge = window.mnemo?.backup;
  if (!bridge?.status) return undefined;
  let alive = true;
  withIpcTimeout(bridge.status(), 'backup.status')
    .then(res => {
      if (!alive) return;
      if (!res?.success) {
        // No mark rather than a guessed one: the page says the state itself.
        console.error('[SettingsContent] backup state unreadable for the rail:', res?.error);
        return;
      }
      const last = res.data?.lastRun;
      setBackupFailed(Boolean(res.data?.configured && last && !last.ok));
    })
    .catch((err: unknown) => {
      if (alive) console.error('[SettingsContent] backup state did not answer for the rail:', err instanceof Error ? err.message : err);
    });
  return () => { alive = false; };
}

/** Asks only when the open page says it is dirty. */
function askLeave(
  guards: ReturnType<typeof createLeaveGuardRegistry>, setPendingLeave: Setter<PendingLeave>, proceed: () => void, cancel?: () => void,
): void {
  if (guards.current()?.dirty) { setPendingLeave({ proceed, cancel }); return; }
  proceed();
}

/** Lends the leave request to a host whose close control lives outside the panel; returns the effect's cleanup. */
function lendLeaveRequest(
  leaveRequestRef: MutableRefObject<SettingsLeaveRequest | null> | undefined,
  requestLeave: (proceed: () => void, cancel?: () => void) => void,
): (() => void) | undefined {
  if (!leaveRequestRef) return undefined;
  leaveRequestRef.current = (proceed) => requestLeave(proceed);
  return () => { leaveRequestRef.current = null; };
}

function goToPage(next: SettingsPage, page: SettingsPage, requestLeave: (proceed: () => void) => void, setPage: Setter<SettingsPage>): void {
  if (next === page) return;
  requestLeave(() => setPage(next));
}

function leaveDeveloperPage(devMode: boolean, page: SettingsPage, setPage: Setter<SettingsPage>): void {
  if (!devMode && page === 'developer') setPage('about');
}

function navOf(todoCount: number, devMode: boolean): NavItem[] {
  return [
    ...NAV_BASE.slice(0, 1),
    ...(todoCount > 0 ? [{ id: 'setup' as const, icon: '◎', labelKey: 'nav.setup', badge: true }] : []),
    ...NAV_BASE.slice(1),
    ...(devMode ? [{ id: 'developer' as const, icon: '⎔', labelKey: 'nav.developer' }] : []),
  ];
}

function focusSearchOnce(focusSearch: boolean, collapsed: boolean, searchRef: RefObject<HTMLInputElement | null>, setFocusSearch: Setter<boolean>): void {
  if (!focusSearch || collapsed) return;
  searchRef.current?.focus();
  setFocusSearch(false);
}

/** Opens what a search result names (see `openHit`). */
function openSearchHit(hit: SettingsSearchHit, d: {
  setQuery: Setter<string>; requestLeave(proceed: () => void): void; setPage: Setter<SettingsPage>; setPageNonce: Setter<number>;
}): void {
  d.setQuery('');
  if (hit.tab) {
    const link = { page: hit.page, tab: hit.tab } as SettingsDeepLink;
    if (linkHasPayload(link)) { openSettingsAt(link); return; }
  }
  d.requestLeave(() => {
    const tabs = SEARCH_TABS[hit.page];
    if (hit.tab && tabs) writeSettingsTab(tabs.storageKey, hit.tab);
    d.setPage(hit.page as SettingsPage);
    d.setPageNonce(n => n + 1);
  });
}

function listLensOptions(lensPrefs: ReturnType<typeof useDockLensPrefs>, reducedMotion: boolean, collapsed: boolean): Parameters<typeof useDockLens>[0] {
  return {
    vertical: true,
    enabled: lensPrefs.motion !== 'off' && !reducedMotion,
    motion: lensPrefs.motion === 'elastic' ? 'elastic' : 'smooth',
    // Folded, the icons sit in a 55 px column with nowhere to swell out to.
    farBoost: !collapsed,
  };
}

/** Says again whether the list goes on whenever it is resized; returns the effect's cleanup. */
function watchRailMore(railListRef: RefObject<HTMLDivElement | null>, updateRailMore: () => void): (() => void) | undefined {
  updateRailMore();
  const el = railListRef.current;
  if (!el || typeof ResizeObserver === 'undefined') return undefined;
  const ro = new ResizeObserver(() => updateRailMore());
  ro.observe(el);
  return () => ro.disconnect();
}

// ── What the rail draws ─────────────────────────────────────────────────────

/** The close arrow and the title when open, the fold toggle. */
function RailHeader({ collapsed, onClose, requestLeave, toggleCollapsed, tip, t }: {
  collapsed: boolean; onClose?: () => void; requestLeave(proceed: () => void): void; toggleCollapsed(): void; tip: Tip; t: T;
}) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '8px',
      flexDirection: collapsed ? 'column' : 'row',
      justifyContent: collapsed ? 'center' : 'space-between',
      padding: collapsed ? 0 : '0 4px', marginBottom: '16px',
    }}>
      {!collapsed && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          {onClose && (
            <button onClick={() => requestLeave(onClose)} aria-label={t('settings.close')} style={railIconBtn}
              onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; tip.show(e, t('settings.close')); }}
              onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; tip.hide(); }}
            >←</button>
          )}
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', letterSpacing: '0.1em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
            {t('settings.title')}
          </span>
        </div>
      )}
      {collapsed && onClose && (
        <button onClick={() => requestLeave(onClose)} aria-label={t('settings.close')} style={railIconBtn}
          onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; tip.show(e, t('settings.close')); }}
          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; tip.hide(); }}
        >←</button>
      )}
      {/* Collapsed, the « was a grey 24px square nobody read as a door: it now
          wears the accent and its chevron nudges outward, so the rail says it
          opens. Colours live in the `.settings-rail-expand` class (an inline
          colour would beat the stylesheet's :hover). */}
      {collapsed ? (
        <button
          onClick={toggleCollapsed}
          aria-label={t('settings.expand')}
          className="settings-rail-expand"
          style={{
            width: '32px', height: '28px', borderRadius: '8px', fontSize: '15px',
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
            flexShrink: 0, padding: 0,
          }}
          onMouseEnter={e => tip.show(e, t('settings.expand'))}
          onMouseLeave={() => tip.hide()}
        ><span className="settings-rail-expand-chevron" aria-hidden="true">«</span></button>
      ) : (
        <button
          onClick={toggleCollapsed}
          aria-label={t('settings.collapse')}
          style={railIconBtn}
          onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; tip.show(e, t('settings.collapse')); }}
          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; tip.hide(); }}
        >»</button>
      )}
    </div>
  );
}

/** A field when the rail is open, a button that opens it when folded. */
function RailSearch({ collapsed, toggleCollapsed, setFocusSearch, searchRef, query, setQuery, onSearchKey, tip, t }: {
  collapsed: boolean; toggleCollapsed(): void; setFocusSearch: Setter<boolean>; searchRef: MutableRefObject<HTMLInputElement | null>;
  query: string; setQuery: Setter<string>; onSearchKey(e: ReactKeyboardEvent<HTMLInputElement>): void; tip: Tip; t: T;
}) {
  return collapsed ? (
    <button
      onClick={() => { toggleCollapsed(); setFocusSearch(true); }}
      aria-label={t('settingsSearch.placeholder')}
      data-testid="settings-search-open"
      style={{ ...railIconBtn, width: '32px', height: '28px', alignSelf: 'center', marginBottom: '10px' }}
      onMouseEnter={e => tip.show(e, t('settingsSearch.placeholder'))}
      onMouseLeave={() => tip.hide()}
    ><Search size={14} aria-hidden /></button>
  ) : (
    <div style={{ position: 'relative', marginBottom: '10px' }}>
      <Search size={13} aria-hidden style={{
        position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)',
        color: 'var(--text-muted)', pointerEvents: 'none',
      }} />
      <input
        ref={searchRef}
        // A text field with the searchbox role: type="search" adds
        // Chromium's own clear button over the one drawn here.
        type="text"
        role="searchbox"
        enterKeyHint="search"
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={onSearchKey}
        placeholder={t('settingsSearch.placeholder')}
        aria-label={t('settingsSearch.placeholder')}
        aria-controls="settings-search-results"
        style={{
          // The clear button's room only while there is something to
          // clear; an empty field gives it to the hint, which ends in an
          // ellipsis like the rail's labels (« Rechercher un rég » was cut).
          width: '100%', boxSizing: 'border-box', padding: query ? '7px 26px 7px 28px' : '7px 8px 7px 28px',
          textOverflow: 'ellipsis',
          borderRadius: '8px', fontSize: '12.5px', outline: 'none',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      />
      {query && (
        <button
          onClick={() => { setQuery(''); searchRef.current?.focus(); }}
          aria-label={t('settingsSearch.clear')}
          style={{
            position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)',
            width: 22, height: 22, padding: 0, border: 'none', borderRadius: 6,
            background: 'transparent', cursor: 'pointer', color: 'var(--text-secondary)',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          }}
        ><X size={12} aria-hidden /></button>
      )}
    </div>
  );
}

/** While searching, the results take the place of the rail's list. */
function SearchResults({ hits, activeHit, setActiveHit, openHit, query, t }: {
  hits: SettingsSearchHit[]; activeHit: number; setActiveHit: Setter<number>; openHit(hit: SettingsSearchHit): void; query: string; t: T;
}) {
  return (
    <div id="settings-search-results" role="listbox" aria-label={t('settingsSearch.results')}
      style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
      {hits.length === 0 ? (
        <div data-testid="settings-search-empty" style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '6px 4px', lineHeight: 1.45 }}>
          {t('settingsSearch.noMatch', { query: query.trim() })}
        </div>
      ) : hits.map((hit, i) => {
        const on = i === activeHit;
        return (
          <button
            key={`${hit.page}|${hit.tab ?? ''}`}
            role="option"
            aria-selected={on}
            onClick={() => openHit(hit)}
            onMouseEnter={() => setActiveHit(i)}
            style={{
              display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '1px',
              width: '100%', textAlign: 'left', padding: '7px 10px', borderRadius: '8px', cursor: 'pointer',
              background: on ? 'var(--bg-surface-hover)' : 'transparent',
              border: `1px solid ${on ? 'var(--border-focus)' : 'transparent'}`,
              color: 'var(--text-primary)',
            }}
          >
            <span style={{ fontSize: '13px', lineHeight: 1.3 }}>{hit.tabLabel ?? hit.pageLabel}</span>
            {hit.tabLabel && (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.3 }}>{hit.pageLabel}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function RailRow({ item, page, goTo, collapsed, lensFar, backupFailed, todoCount, pack, tip, t }: {
  item: NavItem; page: SettingsPage; goTo(next: SettingsPage): void; collapsed: boolean; lensFar: boolean;
  backupFailed: boolean; todoCount: number; pack: Pack; tip: Tip; t: T;
}) {
  const isActive = page === item.id;
  const label = t(item.labelKey as Parameters<typeof t>[0]);
  const failedMark = item.id === 'backup' && backupFailed;
  const spoken = failedMark ? `${label} · ${t('backup.autoChipFailed')}` : label;
  return (
    <button onClick={() => goTo(item.id)} aria-label={spoken} data-dock-lens="" className="settings-rail-row" style={{
      display: 'flex', alignItems: 'center', gap: collapsed ? 0 : '10px',
      justifyContent: collapsed ? 'center' : 'flex-start',
      padding: collapsed ? '9px 0' : '8px 10px', borderRadius: '8px',
      ['--rail-row-tint' as string]: railRowTint(isActive, false),
      background: 'var(--rail-row-tint)',
      border: `1px solid ${isActive ? 'var(--border-focus)' : 'transparent'}`,
      color: isActive ? 'var(--text-primary)' : 'var(--text-muted)',
      cursor: 'pointer', fontSize: '13px', textAlign: 'left',
      // Colours only: the lens writes `transform` every frame and reads
      // the rest position back from the painted box (doc 59 §8.1).
      transition: NAV_BUTTON_TRANSITION, position: 'relative',
      // Open, the icon and the start of the label stay where they are
      // and the row grows towards the end of its label; far, the row
      // grows out over the page, its end against the window's edge.
      transformOrigin: lensFar ? 'right center' : collapsed ? undefined : 'left center',
    }}
      onMouseEnter={e => {
        e.currentTarget.style.setProperty('--rail-row-tint', railRowTint(isActive, true));
        // Folded, every label is a tip; open, only a label cut short,
        // or one that carries the failed-backup mark.
        const span = e.currentTarget.querySelector<HTMLElement>('[data-rail-label]');
        if (collapsed || failedMark || (span && span.scrollWidth > span.clientWidth)) tip.show(e, spoken);
      }}
      onMouseLeave={e => { e.currentTarget.style.setProperty('--rail-row-tint', railRowTint(isActive, false)); tip.hide(); }}
    >
      {/* No `opacity` here. It MULTIPLIES with whatever colour is
          underneath, so the coloured pack lost 40% of its strength
          before it ever reached the screen — and the active/inactive
          distinction is already carried by the button's background,
          border and text colour, which the geometric pack inherits. */}
      <span style={{ fontSize: '15px', display: 'inline-flex', alignItems: 'center' }}>{renderIcon(item.id, item.icon, pack, 16)}</span>
      {/* An ellipsis, not a cut: « Sauvegarde & Restauration » was sliced
          mid-word by the rail's edge (audit SH-03). */}
      {!collapsed && (
        <span data-rail-label style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {label}
        </span>
      )}
      {/* Pending-steps notification badge — count when open, dot when collapsed */}
      {item.badge && todoCount > 0 && (
        collapsed ? (
          <span style={{
            position: 'absolute', top: '6px', right: '8px',
            width: '7px', height: '7px', borderRadius: '50%',
            background: 'var(--accent-orange, #f59e0b)',
          }} />
        ) : (
          <span style={{
            flexShrink: 0,
            fontSize: '10px', fontWeight: 700, lineHeight: 1,
            background: 'var(--accent-orange, #f59e0b)', color: '#fff',
            borderRadius: '10px', padding: '2px 6px', minWidth: '16px', textAlign: 'center',
          }}>
            {todoCount}
          </span>
        )
      )}
      {/* The last automatic backup failed: said here too, not only on
          its own page (audit backup-status-tiny-and-invisible). */}
      {failedMark && (
        <span aria-hidden data-testid="settings-rail-backup-failed" style={{
          ...(collapsed ? { position: 'absolute', top: '6px', right: '8px' } : { flexShrink: 0 }),
          width: '7px', height: '7px', borderRadius: '50%', background: 'var(--accent-warning-text)',
        }} />
      )}
    </button>
  );
}

/** Reset — pinned at the foot, out of the list that scrolls (danger action). */
function RailReset({ collapsed, page, goTo, pack, tip, t }: {
  collapsed: boolean; page: SettingsPage; goTo(next: SettingsPage): void; pack: Pack; tip: Tip; t: T;
}) {
  return (
    <button
      onClick={() => goTo('reset')}
      aria-label={t('nav.reset')}
      data-testid="settings-rail-reset"
      style={{
        display: 'flex', alignItems: 'center', gap: collapsed ? 0 : '10px',
        justifyContent: collapsed ? 'center' : 'flex-start',
        padding: collapsed ? '9px 0' : '8px 10px', borderRadius: '8px',
        background: page === 'reset' ? 'var(--bg-surface-hover)' : 'transparent',
        // Use directional longhands only — mixing `border` with `borderTop` triggers
        // React's shorthand/longhand collision warning on rerender (page changes).
        borderTop: '1px solid var(--border-subtle)',
        borderRight: `1px solid ${page === 'reset' ? 'var(--accent-danger-border, rgba(255,68,68,0.25))' : 'transparent'}`,
        borderBottom: `1px solid ${page === 'reset' ? 'var(--accent-danger-border, rgba(255,68,68,0.25))' : 'transparent'}`,
        borderLeft: `1px solid ${page === 'reset' ? 'var(--accent-danger-border, rgba(255,68,68,0.25))' : 'transparent'}`,
        color: page === 'reset' ? 'var(--accent-danger-text, #ff5555)' : 'var(--text-muted)',
        cursor: 'pointer', fontSize: '13px', textAlign: 'left',
        transition: 'all 150ms ease-out',
      }}
      onMouseEnter={e => { e.currentTarget.style.color = 'var(--accent-danger-text, #ff5555)'; if (collapsed) tip.show(e, t('nav.reset')); }}
      onMouseLeave={e => { if (page !== 'reset') e.currentTarget.style.color = 'var(--text-muted)'; tip.hide(); }}
    >
      {/* Same as above — and a destructive action is the last thing that
          should be drawn faint. */}
      <span style={{ fontSize: '15px', display: 'inline-flex', alignItems: 'center' }}>{renderIcon('reset', '↺', pack, 16)}</span>
      {!collapsed && <span style={{ flex: 1, whiteSpace: 'nowrap' }}>{t('nav.reset')}</span>}
    </button>
  );
}
