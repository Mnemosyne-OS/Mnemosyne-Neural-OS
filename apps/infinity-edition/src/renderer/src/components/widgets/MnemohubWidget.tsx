// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState, useEffect, useCallback, useMemo, useRef, type RefObject } from 'react';
import WidgetShell from './WidgetShell';
import InfinityLoader from '../shell/InfinityLoader';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import { isMemoryPack, appCategories, type AppItem } from './mnemohub/appCatalog';
import { AppCard } from './mnemohub/AppCard';
import type { SubmissionInput, SubmitPath } from './mnemohub/SubmitAppForm';
import { HUB_STYLES, HUB_CTA } from './mnemohub/hubStyles';
import {
  HubAppPage, HubAppsShelf, HubCreatorTabs, HubDialogs, HubHeader, HubPacksShelf, HubRail, HubSearchTools, HubSections,
  HubStrips, HubToolbar, type HubCtx,
} from './mnemohub/HubBody';
import {
  findDetailApp, homeBannersFor, isInstalledFromStore, isLaunchableDev, isShownLocal, isShownTo, paintedOffCatalogOf, storeViewOf,
} from './mnemohub/hubView';
import { BuildHero } from './mnemohub/BuildHero';
import { announcementsFor, slotVerdict, type ExternalSlotStatus, type SlotVerdict } from './mnemohub/offCatalog';
import { UninstallMemoryDialog } from './mnemohub/UninstallMemoryDialog';
import { KnowledgeRootDialog } from './mnemohub/KnowledgeRootDialog';
import { useKnowledgeRootGate } from './mnemohub/useKnowledgeRootGate';
import { OPEN_HUB_EVENT, takePendingHubTab, takePendingHubApp } from '../../lib/hubDeepLink';
import { useHubLicense } from './mnemohub/useHubLicense';
import { useFavorites } from './mnemohub/useFavorites';
import { useStoreRatings } from './mnemohub/useStoreRatings';
import { useStoreCatalog } from './mnemohub/useStoreCatalog';
import { useCartridgeActions } from './mnemohub/useCartridgeActions';
import { passesStoreFilters, type StoreFilters } from './mnemohub/storeFilters';
import { BUILTIN_CATEGORY } from './mnemohub/builtinStore';
import { hubExplainerVideo } from './mnemohub/hubExplainerVideo';

import {
  type Submission,
  computeDevMetrics,
  localRecordsOf,
  draftInput,
  groupRoles,
} from './mnemohub/submissionShared';
import { useSubmissions, groupSubmissions, saveDraft, sendSubmission, refreshSubmissions, resubmitSubmission, retrySubmission } from './mnemohub/submissionsStore';
import { useI18n } from '../../i18n/useI18n';
import MnemohubFar from './mnemohub/MnemohubFar';
import { useCanvasZoom } from '../../hooks/useCanvasZoom';
import { useFarView } from '../../hooks/useFarView';

/**
 * Widget width under which the 320px card grid can no longer fit two columns:
 * one card per row, three quarters of the space spent on card chrome. Below it the
 * store switches to compact rows (icon + name + state).
 */
const COMPACT_WIDTH = 640;

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
}


export default function MnemohubWidget(props: Props) {
  const { t, lang } = useI18n();
  // Engramm license status (UI only; gate enforced main-side) + local favorites.
  const { licensed, isFounder } = useHubLicense();
  const { favorites, toggleFavorite } = useFavorites();
  // The store list is SERVER-DRIVEN: fetched (signed + main-verified) from the gate's
  // /api/catalog. Starts empty → shows the "Build on Mnemosyne" empty state until the
  // catalog loads. Apps are added/removed server-side, no app repackage needed.
  const { apps, setApps, catalogLoading, catalogOffline, catalogSeconds } = useStoreCatalog();
  // Install / update / uninstall / launch, the 4 s sync with the machine, and
  // the error and notice banners those actions speak through.
  const {
    installingIds, errorMessage, setErrorMessage, notice, setNotice,
    checking, checkProgress, repoChecksRef, setInstalledNonce,
    pendingUninstall, setPendingUninstall, machineIds, runningIds,
    handleInstall: installNow, handleUpdate, handleCheckUpdates, handleUpdateAll,
    handleUninstall, doUninstall, handleLaunchWindow, handleRunWidget,
  } = useCartridgeActions(apps, setApps, !catalogLoading);
  // The first Memory Pack asks where knowledge goes (doc 135 §6.6). Wrapped
  // here, at the one install entry point, so the Get button, the featured
  // banner and the app page all pass through it.
  const knowledgeGate = useKnowledgeRootGate(installNow);
  const handleInstall = (app: AppItem) =>
    isMemoryPack(app) ? knowledgeGate.beforeInstall(app) : installNow(app);
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [activeType, setActiveType] = useState<string>('All');
  const [activeStatus, setActiveStatus] = useState<string>('All');
  /**
   * Show only what the signed catalog vouches for. OFF by default: the store's
   * answer to "what can I install" is everything it knows about, and a person
   * who wants the reviewed list asks for it.
   */
  const [officialOnly, setOfficialOnly] = useState<boolean>(false);
  // Density follows the widget's own width (it is resizable), not the viewport.
  const [compact, setCompact] = useState<boolean>(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showFavoritesOnly, setShowFavoritesOnly] = useState<boolean>(false);
  // « Driven by IDE »: only the OS windows a coding agent can fill.
  const [ideOnly, setIdeOnly] = useState<boolean>(false);
  /** The app whose page is open, by id: the page reads the LIVE item, so an install finishing under it shows. */
  const [detailId, setDetailId] = useState<string | null>(null);
  /** The card's rating was pressed: the page opens on its reviews. */
  const [detailOnReviews, setDetailOnReviews] = useState(false);
  /** The local card whose update is being reviewed (RepoUpdateDialog). */
  const [repoUpdateApp, setRepoUpdateApp] = useState<AppItem | null>(null);
  /** The Hub's « how it works » video (make a cartridge from a GitHub project), over the whole Hub. */
  const explainer = hubExplainerVideo(lang);
  const [explainerOpen, setExplainerOpen] = useState(false);

  // ── Store ratings (doc 70) ── see useStoreRatings.
  const { withRating, setRating } = useStoreRatings();
  const [rateApp, setRateApp] = useState<AppItem | null>(null);
  /** Stars chosen before the dialog opened (0 = none yet). */
  const [rateStars, setRateStars] = useState(0);
  const openRate = (app: AppItem, stars = 0) => { setRateStars(stars); setRateApp(app); };
  const [activeTab, setActiveTab] = useState<'apps' | 'packs' | 'myapps' | 'others'>('apps');
  // Opening Memory Packs asks where knowledge goes first, over the shelf
  // (doc 135 §6.6.1). Every opening asks again until a folder is chosen.
  const askKnowledgeRoot = knowledgeGate.askOnTab;
  useEffect(function askOnPacksTab() {
    if (activeTab === 'packs') void askKnowledgeRoot();
  }, [activeTab, askKnowledgeRoot]);
  // « Add knowledge » elsewhere in the app (the vault pad) opens the Hub on
  // Memory Packs. Read on mount (the Hub may be revealed by that very event)
  // and on the event (already open).
  useEffect(() => {
    const takeTab = () => {
      const tab = takePendingHubTab();
      if (tab === 'packs') setActiveTab('packs');
      // The dock's ⊕: the Apps tab on « Widgets ».
      if (tab === 'widgets') { setActiveTab('apps'); setActiveCategory('All'); setActiveType('widget'); }
      // A cartridge's « open the Hub » on its update line: its own page,
      // where the update is offered (doc 142 §4.2).
      const app = takePendingHubApp();
      if (app) { setDetailOnReviews(false); setDetailId(app); }
    };
    takeTab();
    window.addEventListener(OPEN_HUB_EVENT, takeTab);
    return () => window.removeEventListener(OPEN_HUB_EVENT, takeTab);
  }, []);
  const [submitOpen, setSubmitOpen] = useState<boolean>(false);
  // Creator cockpit overlay (metrics + CRM + workbench), opened from the animated
  // "Dev Dashboard" tile on the My apps tab.
  const [devDashOpen, setDevDashOpen] = useState<boolean>(false);
  const [externalOpen, setExternalOpen] = useState<boolean>(false);
  /** Repository URL an announced tile handed to the external door (null = the chooser). */
  const [externalPrefill, setExternalPrefill] = useState<string | null>(null);
  /**
   * The announced cartridge whose press is waiting on a confirmation, because
   * installing it spends the one free external slot. Null = nothing pending.
   *
   * 🚨 It carries the VERDICT read at the press, rather than the dialog asking
   * again while it is open. An install landing behind it (the door pushes a
   * refresh) would move the answer under the question, and the dialog would go
   * on wording a free slot to someone who no longer has one.
   */
  /** The slot question; `app` null = the « Add a cartridge » button, before any cartridge is named. */
  const [slotPending, setSlotPending] = useState<{ app: AppItem | null; verdict: SlotVerdict } | null>(null);
  /**
   * The tabs share ONE scrolling container, so switching tabs keeps whatever
   * scroll the previous one had: you leave Apps halfway down, open My apps, and
   * land mid-list with the first card sliced by the tab bar. Nothing is broken —
   * it just looks like it is.
   */
  const gridRef = useRef<HTMLDivElement | null>(null);
  /**
   * Authoritative quota answer from main — the UI mirrors it, never re-derives it.
   *
   * `null` is "we have not read it", which is a third thing: the off-catalog rail
   * words that state rather than picking one of the two it is not.
   */
  const [externalStatus, setExternalStatus] = useState<ExternalSlotStatus | null>(null);

  /**
   * A press that changes WHAT is listed puts you back at the top of it.
   *
   * This only watched the tab, so picking a category kept the scroll of the
   * list you left: the grid re-renders under you and lands mid-way down a
   * shorter list, with the first row sliced by the filter bar. Field,
   * 2026-09-17: « clic entre cat forcé le top ».
   */
  useEffect(() => {
    gridRef.current?.scrollTo({ top: 0 });
  }, [activeTab, activeCategory, activeType, activeStatus, officialOnly, showFavoritesOnly]);

  const refreshExternalStatus = async () => {
    try {
      const res = await window.mnemo.plugins.externalStatus();
      if (res?.success && res.data) setExternalStatus({ count: res.data.count, allowed: res.data.allowed });
    } catch (err) {
      // A quota we cannot read stays UNREAD (`externalStatus` keeps its null):
      // the doors enforce the rule themselves, so the cost of not knowing is a
      // refusal the modal explains — while claiming either answer here would
      // put a sentence on screen about a machine nobody measured.
      console.error('[MnemoHub] external cartridge status failed:', err);
    }
  };

  useEffect(() => { void refreshExternalStatus(); }, []);
  // Version-update mode: prefill carried into SubmitAppForm from a LISTED card
  // (appId locked there). Null = blank "add my app" form.
  const [submitPrefill, setSubmitPrefill] = useState<SubmissionInput | null>(null);
  /** The segment the creator flow opens on; reset to « publish » when it closes. */
  const [submitPath, setSubmitPath] = useState<SubmitPath | undefined>(undefined);
  // Fresh-publish seed from a linked cartridge (prefills fields, appId editable).
  const [submitSeed, setSubmitSeed] = useState<SubmissionInput | null>(null);
  // The draft the open form was resumed from: replaced when the form saves or sends.
  const [resumeDraftId, setResumeDraftId] = useState<string | null>(null);
  // The "My apps" card the user clicked to inspect (null = no detail open).
  const [detailGroup, setDetailGroup] = useState<Submission[] | null>(null);
  // A card the user asked to remove — held for confirmation (null = none pending).
  // Removing only drops the LOCAL tracking record; a card known to the gate
  // reappears on refresh, but a draft-only group is lost for good.
  const [pendingRemove, setPendingRemove] = useState<Submission[] | null>(null);
  const [helpOpen, setHelpOpen] = useState<boolean>(false);
  // Creator submissions: the local mirror of the gate, shared with the Dev
  // desktop's dashboard window (one list, see submissionsStore).
  const submissions = useSubmissions();

  // Density follows the widget's own width, observed rather than derived from the
  // viewport: the store is a resizable canvas widget, so it gets narrow while the
  // window never moves. The threshold is where the card grid collapses to a single
  // column — past that, cards waste the space and rows read better.
  //
  // We observe the ROOT, whose geometry does not depend on the density. Observing
  // the padded scroll container instead would feed the density back into the
  // measurement (compact shrinks the padding → wider content → not compact → …).
  useEffect(function watchDensity() {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width ?? 0;
      if (width > 0) setCompact(width < COMPACT_WIDTH);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handleLocked = useCallback(() => {
    setErrorMessage(t('hub.err.licenseOpenWallet'));
  }, [t, setErrorMessage]);

  const saveSubmission = useCallback(function saveSubmissionImpl(input: SubmissionInput, status: 'draft' | 'submitted') {
    setSubmitOpen(false);
    setSubmitPath(undefined);
    setSubmitPrefill(null); setResumeDraftId(null);
    setSubmitSeed(null);
    setActiveTab('myapps');
    // The id read here is the render's: clearing the state above does not change it.
    const replacesId = resumeDraftId ?? undefined;
    if (status !== 'submitted') {
      saveDraft(input, replacesId);
      setNotice(t('hub.submit.draftNotice'));
      return;
    }
    // Real pipeline (doc 39 §6): main signs the payload with the sovereign wallet
    // and POSTs it to the gate; the card reflects the server's verdict.
    setNotice(t('hub.submit.submittedNotice'));
    void sendSubmission(input, { replacesId }).then((r) => {
      if (r.ok) setNotice(t('hub.submit.sentNotice'));
      else setNotice(r.error === 'WALLET_LOCKED' ? t('hub.submit.walletLockedNotice') : `${t('hub.submit.failedNotice')} (${r.error})`);
    });
  }, [t, setNotice, resumeDraftId]);

  // Awaitable submit for the form's staged animation: RETURNS the verdict so the
  // form can celebrate only on a real success. The form owns the overlay + close.
  const saveSubmissionAsync = useCallback(async function saveSubmissionAsyncImpl(input: SubmissionInput): Promise<{ ok: boolean; error?: string }> {
    setActiveTab('myapps');
    return sendSubmission(input, { replacesId: resumeDraftId ?? undefined });
  }, [resumeDraftId]);

  const submissionGroups = useMemo(() => groupSubmissions(submissions), [submissions]);

  // Headline counters for the Dev Dashboard tile + overlay (real data only).
  const devMetrics = useMemo(() => computeDevMetrics(submissionGroups), [submissionGroups]);

  // Reopen the submit form prefilled from a LIVE app for a version update; the
  // appId stays locked there. Shared by the My apps card and the Dev Dashboard.
  const handleSendUpdate = useCallback((live: Submission) => {
    setSubmitPrefill({
      path: live.path, name: live.name, appId: live.appId,
      category: live.category, icon: live.icon,
      description: live.description, repoUrl: live.repoUrl,
    });
    setResumeDraftId(null);
    setSubmitOpen(true);
  }, []);

  // Reopen the form on the group's newest local record, a draft or a failed
  // send: the update form (appId locked) when the app is live, the editable one
  // for a new app. Saving or sending it replaces that record (submissionsStore).
  const handleResumeDraft = useCallback(function handleResumeDraftImpl(group: Submission[]) {
    const local = localRecordsOf(group)[0];
    if (!local) return;
    const fields = draftInput(local);
    if (groupRoles(group).live) { setSubmitPrefill(fields); setSubmitSeed(null); }
    else { setSubmitPrefill(null); setSubmitSeed(fields); }
    setResumeDraftId(local.id);
    setSubmitOpen(true);
  }, []);

  const [refreshingStatuses, setRefreshingStatuses] = useState<boolean>(false);

  // Creator dashboard refresh (gate self-read, see submissionsStore). Triggered
  // on tab open and by the manual button; never in an effect (submissions state
  // churn would re-fire it).
  const refreshSubmissionStatuses = useCallback(async function refreshSubmissionStatusesImpl() {
    setRefreshingStatuses(true);
    try {
      // A catalog still loading has no verdict on « listed » (submissionsStore).
      const r = await refreshSubmissions(catalogLoading ? null : new Set(apps.filter(a => !a.local).map(a => a.id)));
      if (!r.ok) {
        setNotice(r.error === 'WALLET_LOCKED'
          ? t('hub.submit.walletLockedNotice')
          : `${t('hub.submit.statusRefreshFailed')} (${r.error ?? 'UNKNOWN'})`);
      }
    } finally {
      setRefreshingStatuses(false);
    }
  }, [apps, catalogLoading, t, setNotice]);

  const [resubmittingId, setResubmittingId] = useState<string | null>(null);

  // Dev resubmit: after pushing the asked fixes, walk the changes_requested
  // record back into the review queue (the gate verifies the wallet OWNS it).
  const resubmitCard = useCallback(async function resubmitCardImpl(sub: Submission) {
    if (!sub.serverId) return;
    setResubmittingId(sub.id);
    try {
      const r = await resubmitSubmission(sub);
      setNotice(r.ok ? t('hub.submit.resubmitNotice') : `${t('hub.submit.resubmitFailed')} (${r.error ?? 'UNKNOWN'})`);
    } finally {
      setResubmittingId(null);
    }
  }, [t, setNotice]);

  // A failed send goes again as it was; the new attempt takes its place on the list.
  const retryCard = useCallback(async function retryCardImpl(failed: Submission) {
    setResubmittingId(failed.id);
    setNotice(t('hub.submit.submittedNotice'));
    try {
      const r = await retrySubmission(failed);
      if (r.ok) setNotice(t('hub.submit.sentNotice'));
      else setNotice(r.error === 'WALLET_LOCKED' ? t('hub.submit.walletLockedNotice') : `${t('hub.submit.failedNotice')} (${r.error})`);
    } finally {
      setResubmittingId(null);
    }
  }, [t, setNotice]);

  /**
   * Cartridges that exist on this machine — installed from the store, or
   * hand-linked by a creator. They arrive from `plugins.getInstalled` (disk,
   * milliseconds) and are the only cards that can honestly be shown before the
   * catalog answers.
   */
  // A house cartridge not yet published is « Widgets »' alone (installedSync).
  const localApps = useMemo(() => apps.filter(isShownLocal), [apps]);

  /**
   * The announced cartridges the signed catalog does not carry, as store cards
   * in the same grid as everything else.
   *
   * They are DERIVED, never pushed into `apps`: the installed sync rebuilds
   * that list every 4 s, and an announcement that survived it would sit next to
   * the real card of the same cartridge. Deriving against the ids already
   * present means an announcement disappears the moment its cartridge is
   * installed — or the moment the catalog starts carrying it.
   */
  const offCatalogApps = useMemo(
    () => announcementsFor(new Set([...apps.map(a => a.id), ...machineIds]), t),
    [apps, machineIds, t],
  );

  /**
   * An update press. A store card updates in one press (the catalog vouches
   * for it); a card installed from a repository opens the review first — its
   * changelog and any NEW permission are shown before anything is replaced.
   */
  const requestUpdate = async (app: AppItem): Promise<boolean> => {
    if (app.local) {
      setRepoUpdateApp(app);
      return false;
    }
    return handleUpdate(app);
  };

  /**
   * What a "Get" press does, which is not the same act for both kinds of card.
   *
   * A catalog card downloads. An ANNOUNCED one opens the external door with its
   * URL: its manifest has never been read here, so there is a name and a
   * version to confirm, and it spends the free slot — two things the store's
   * one-press install neither shows nor says. It also has no row in `apps`, so
   * the install path's own `setApps` spinner would have nothing to spin.
   */
  const handleGet = (app: AppItem) => {
    if (app.offCatalog) {
      // 🚨 Ask before the only free slot on this machine goes — but only when
      // something is actually being spent. With a license the limit is lifted
      // and there is nothing to confirm; asking anyway would put "your one free
      // slot" in front of someone it is not true of, and that is how a
      // confirmation turns into a thing people click through.
      const verdict = slotVerdict(externalStatus);
      if (verdict === 'free' || verdict === 'unknown') {
        setSlotPending({ app, verdict });
        return;
      }
      openExternalDoor(app.gitUrl);
      return;
    }
    void handleInstall(app);
  };

  /**
   * « Add a cartridge » (field, 07/10): the external door, behind the slot question
   * whenever something would be spent or main could not say (free / unknown), and the
   * TAKEN slot said before the door instead of after the folder was picked. With the
   * limit lifted there is nothing to ask: the door opens.
   */
  const addCartridge = () => {
    const verdict = slotVerdict(externalStatus);
    if (verdict === 'lifted') { setExternalPrefill(null); setExternalOpen(true); return; }
    setSlotPending({ app: null, verdict });
  };

  /** Hand a repository URL to the external door, prefilled. */
  const openExternalDoor = (url: string) => {
    setSlotPending(null);
    setExternalPrefill(url);
    setExternalOpen(true);
  };

  /**
   * Distance turns the store into a launcher. Past the threshold, browsing is
   * pointless (nothing is legible) and the only useful thing the Hub holds is
   * the set of cartridges you can already run — see MnemohubFar.
   */
  const zoom = useCanvasZoom();
  const far = useFarView(props.id);

  // Founders-only cartridges are hidden from the public store unless the user is a founder.
  // The announcements ride at the end: they are cards like any other from here
  // on — same filters, same pills, same grid — and only the badge and the press
  // tell them apart.
  const visibleApps = [...apps.filter(app => isShownTo(app, isFounder)), ...offCatalogApps];

  // The two shelves. A Memory Pack (doc 135) is listed in its own tab, and
  // in Apps only under its subject (`packsUnder`); everything else, unknown
  // categories included, is an app.
  const shelfApps = visibleApps.filter(app => !isMemoryPack(app));
  // Every card opens its page, including one painted from disk before the catalog filters it.
  const detailApp = findDetailApp(detailId, visibleApps, apps);
  const packApps = visibleApps.filter(isMemoryPack);
  const localShelfApps = localApps.filter(app => !isMemoryPack(app));

  /** One store card, the same in every tab: Apps, Memory Packs and My Apps. */
  const renderAppCard = (app: AppItem) => (
    <AppCard
      key={app.id}
      app={withRating(app)}
      onRate={app.local ? undefined : openRate}
      compact={compact}
      licensed={licensed}
      isFavorite={favorites.has(app.id)}
      running={runningIds.has(app.id)}
      onInstall={handleGet}
      onUpdate={requestUpdate}
      onUninstall={handleUninstall}
      onLaunchWindow={handleLaunchWindow}
      onRunWidget={handleRunWidget}
      onLocked={handleLocked}
      onToggleFavorite={toggleFavorite}
      onOpenDetail={(a, section) => { setDetailOnReviews(section === 'reviews'); setDetailId(a.id); }}
    />
  );

  // Filter apps (Apps tab) — one rule for the grid and the status pills.
  const storeFilters: StoreFilters = {
    officialOnly, category: activeCategory, type: activeType, status: activeStatus,
    query: searchQuery, favoritesOnly: showFavoritesOnly,
  };
  const passesFilters = (app: AppItem, ignoreStatus = false) =>
    passesStoreFilters(app, storeFilters, { lang, favorites }, ignoreStatus);
  /**
   * Under a category, the Memory Packs that are ALSO filed there join the
   * Apps grid, each wearing its « Memory Pack » badge: a health pack belongs
   * under Health. « All » stays the apps alone; the packs keep their own tab.
   */
  const packsUnder = (cat: string) => cat === 'All'
    ? []
    : packApps.filter(p => appCategories(p).includes(cat as AppItem['category']));
  const filteredApps = [...shelfApps, ...packsUnder(activeCategory)].filter(app => passesFilters(app));
  /**
   * The header search is on screen on every tab, so it filters the packs too.
   * Only the search: the category, type and status pills are the Apps tab's
   * and are not drawn here, so applying them would hide packs behind a filter
   * the person cannot see.
   */
  const searchedPacks = packApps.filter(app => passesStoreFilters(app, {
    officialOnly: false, category: 'All', type: 'All', status: 'All',
    query: searchQuery, favoritesOnly: false,
  }, { lang, favorites }));

  /**
   * The catalog wait, shared by Apps and Memory Packs. No percentage —
   * `catalog:get` is one opaque call (fetch + signature verify), so a bar
   * would be animating a number nobody measured. The elapsed seconds are real,
   * and the 15 s ceiling is the handler's actual safety timeout. `onShelf`
   * says the installed cards are drawn above it — only the Apps tab does.
   */
  const renderCatalogLoading = (short: boolean, onShelf: boolean) => (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      height: short ? '120px' : '240px',
      color: 'var(--text-muted)', gap: '8px',
    }}>
      <InfinityLoader size={64} variant="flow" speed={0.9} />
      <p style={{ margin: 0, fontSize: '0.8rem' }}>{t('hub.loading')}</p>
      {catalogSeconds >= 3 && (
        <p style={{ margin: 0, fontSize: '0.72rem', opacity: 0.7, fontVariantNumeric: 'tabular-nums' }}>
          {onShelf ? t('hub.loadingSlow').replace('{s}', String(catalogSeconds)) : `${catalogSeconds} s`}
        </p>
      )}
    </div>
  );

  /**
   * The batch-update bar of ONE shelf. It counts that shelf's cards only (a
   * pack waiting for an update is announced on the Apps tab only where its
   * card shows, under its subject), and « Update all » updates exactly what it counted minus the
   * repository installs, each reviewed in its own dialog — a button that would
   * update none of the pending ones reads as broken.
   */
  const renderUpdateBar = (shelf: AppItem[]) => {
    const pending = shelf.filter(a => a.updateAvailable);
    if (pending.length === 0) return null;
    const batch = pending.filter(a => !a.local);
    return (
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
        marginBottom: '16px', padding: '10px 14px', borderRadius: '10px',
        background: 'color-mix(in srgb, var(--hub-accent) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent) 22%, transparent)',
      }}>
        <span style={{ fontSize: '0.82rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '1rem' }}>↑</span>
          {pending.length} {t('hub.update.pendingLabel')}
        </span>
        {batch.length > 0 && <button
          className="hub-action-btn"
          onClick={() => { void handleUpdateAll(batch); }}
          style={{ flexShrink: 0, ...HUB_CTA, border: 'none', fontWeight: 600, borderRadius: '999px', padding: '7px 16px', fontSize: '0.8rem', cursor: 'pointer', outline: 'none' }}
        >
          {t('hub.update.all')}
        </button>}
      </div>
    );
  };

  /**
   * The announced tiles the grid is actually PAINTING.
   *
   * 🚨 Not `filteredApps`: the notice speaks ABOUT tiles, so it has to count
   * the ones on screen. While the catalog is loading, and when it came back
   * empty or unreachable, the grid shows a band or the creator hero instead of
   * the list — and the sign was standing over nothing, saying "4 cartridges the
   * catalog does not carry" with not one of them in sight. Its own unit refuses
   * to render on a count of zero; the wiring was handing it a count of four.
   */
  const paintedOffCatalogCount = paintedOffCatalogOf(catalogLoading, apps, filteredApps);

  // Promotion (the rotating banners, and the off-catalog rail under them) only
  // on the Apps tab when browsing the full store (no search / filters) — and
  // never in compact mode, where the whole point is to fit the app list in a
  // small widget rather than spend its height on promotion.
  const featuredApp = visibleApps.find(a => a.featured) ?? null;
  // « Built-in » is the OS's own windows alone. « Widgets » shows them too,
  // then the house cartridges installed here (storeFilters).
  // A category picked while « Widgets » is on leaves Widgets: the person asked
  // for that category, and the house-only view would hide most of it.
  const pickCategory = (category: string) => {
    // The rail's « Widgets » entry is the Widgets view: the OS's windows, then
    // the house cartridges installed here, like the pill in the filter row.
    if (category === BUILTIN_CATEGORY) { setActiveCategory('All'); setActiveType('widget'); return; }
    setActiveCategory(category);
    if (activeType === 'widget') setActiveType('All');
  };
  const { showBuiltin, railCategory, widgetsView, showOsWindows, showPromos } = storeViewOf({
    activeTab, compact, searchQuery, showFavoritesOnly, activeCategory, activeType, activeStatus,
  });
  // Help and search: in the header, or at the end of the Apps tab's filter row.
  const searchTools = <HubSearchTools t={t} compact={compact} searchQuery={searchQuery} setSearchQuery={setSearchQuery} setHelpOpen={setHelpOpen} />;

  // Rotating marketing banners for the home.
  const banners = homeBannersFor(t, featuredApp, licensed, { handleLocked, handleRunWidget, handleInstall, setDevDashOpen, setHelpOpen, setActiveTab });

  // The "Build on Mnemosyne OS" hero — shown centered as the empty-state, and as a
  // permanent footer of the Apps tab (the store's standing invitation to creators).
  const buildHero = (
    <BuildHero
      t={t}
      // Creator → the dashboard, not the submit form: a creator needs to see
      // whether they can publish at all before filling anything in.
      onCreate={() => setDevDashOpen(true)}
      onLearn={() => setHelpOpen(true)}
      // No prefill: this is the chooser, and a URL left over from an earlier
      // press on the rail would send it straight past the folder door.
      // the same door as the tab row's button, so the slot question is asked from both
      onAddExternal={addCartridge}
      slot={slotVerdict(externalStatus)}
      externalCount={externalStatus?.count ?? null}
    />
  );

  /**
   * What the launcher shows, in order: the cartridges you linked yourself, then
   * the ones you installed. Only what can actually be RUN — an icon in a
   * launcher that opens a store page instead of an app is a decoy.
   */
  const devApps = visibleApps.filter(isLaunchableDev);
  const installedApps = visibleApps.filter(isInstalledFromStore);

  /**
   * One click, one route. A cartridge that can be a canvas widget opens ON the
   * canvas (that is where the click came from); a standalone-only one gets its
   * window. The distance view never offers the choice — the whole point is that
   * it is one gesture.
   */
  const handleQuickOpen = (app: AppItem) => {
    if (app.type === 'standalone') void handleLaunchWindow(app);
    else void handleRunWidget(app);
  };

  const ctx: HubCtx = {
    detailGroup, devDashOpen, devMetrics, explainer, explainerOpen, externalOpen, externalPrefill, externalStatus,
    handleResumeDraft, handleSendUpdate, helpOpen, isFounder, licensed, openExternalDoor, pendingRemove, rateApp,
    rateStars, refreshExternalStatus, refreshSubmissionStatuses, refreshingStatuses, repoChecksRef, repoUpdateApp,
    resubmitCard, retryCard, saveSubmission, saveSubmissionAsync, setDetailGroup, setDevDashOpen, setExplainerOpen,
    setExternalOpen, setExternalPrefill, setHelpOpen, setInstalledNonce, setPendingRemove, setRateApp, setRating,
    setRepoUpdateApp, setResumeDraftId, setSlotPending, setSubmitOpen, setSubmitPath, setSubmitPrefill, setSubmitSeed,
    slotPending, submissionGroups, submitOpen, submitPath, submitPrefill, submitSeed, t, activeTab, compact,
    searchTools, addCartridge, setActiveTab, submissions, errorMessage, notice, setErrorMessage, setNotice,
    activeCategory, activeStatus, activeType, catalogLoading, checkProgress, checking, handleCheckUpdates, ideOnly,
    officialOnly, packsUnder, passesFilters, pickCategory, railCategory, setActiveStatus, setActiveType, setIdeOnly,
    setOfficialOnly, setShowFavoritesOnly, shelfApps, showBuiltin, showFavoritesOnly, showOsWindows, favorites, lang,
    searchQuery, storeFilters, apps, banners, buildHero, catalogOffline, filteredApps, handleQuickOpen,
    localShelfApps, paintedOffCatalogCount, renderAppCard, renderCatalogLoading, renderUpdateBar, runningIds,
    showPromos, widgetsView, packApps, searchedPacks, resubmittingId, detailApp, detailOnReviews, handleGet,
    handleLaunchWindow, handleLocked, handleRunWidget, openRate, requestUpdate, setDetailId, withRating,
  };

  return (
    <WidgetShell
      {...props}
      icon="㗊"
      title={t('hub.widgetTitle')}
      initW={800}
      initH={600}
      // Shrinks well past the old 500×400 floor: below COMPACT_WIDTH the store is
      // rows + wrapped filter pills, with no banner or hero holding space open.
      minW={360}
      minH={300}
      canMaximize={true}
      canResize={true}
      // The frame says what the Hub is doing, for the same reason the far view
      // exists: an install takes minutes, and you go and do something else
      // while it runs. A failed one stays red until you act on it.
      activity={errorMessage ? 'error' : installingIds.size > 0 ? 'working' : 'idle'}
      // Far away this becomes the launcher; a glyph over those icons would
      // cover the one thing worth seeing from there.
      hasFarView
    >
      {far ? (
        /* Far view: the launcher. The store tree is swapped out rather than
           overlaid, so nothing heavy keeps painting behind a view that covers
           it — every bit of store state lives in this component, so the tab,
           the search and the filters are all exactly as you left them when you
           zoom back in. */
        <MnemohubFar
          devApps={devApps}
          installedApps={installedApps}
          runningIds={runningIds}
          favorites={favorites}
          loading={catalogLoading}
          zoom={zoom}
          onOpen={handleQuickOpen}
          t={t}
        />
      ) : (
      <div ref={rootRef} style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-family, "Inter", sans-serif)',
        background: 'var(--bg-panel)',
        boxSizing: 'border-box',
        overflow: 'hidden',
        position: 'relative',
      }}>
        <HubDialogs ctx={ctx} />

        {/* CSS styles for micro-animations (see mnemohub/hubStyles) */}
        <style>{HUB_STYLES}</style>

        <HubHeader ctx={ctx} />

        <HubSections ctx={ctx} />

        <HubStrips ctx={ctx} />

        <HubToolbar ctx={ctx} />

        {/* The grid, with the category rail on its left (Apps tab, wide
            store only). The root's width, which `compact` is measured on,
            does not depend on the rail. */}
        <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <HubRail ctx={ctx} />
        {/* Apps Grid */}
        <div ref={gridRef} style={{
          flex: 1,
          minWidth: 0,
          overflowY: 'auto',
          padding: compact ? '14px' : '24px 28px',
        }}>
          <HubAppsShelf ctx={ctx} />

          <HubPacksShelf ctx={ctx} />

          <HubCreatorTabs ctx={ctx} />
        </div>
        </div>

        <HubAppPage ctx={ctx} />
      </div>
      )}

      {knowledgeGate.pending && (
        <KnowledgeRootDialog
          t={t}
          pending={knowledgeGate.pending}
          onProceed={knowledgeGate.proceed}
          onCancel={knowledgeGate.cancel}
        />
      )}

      {/* Uninstalling an app that still holds memory: the human decides. */}
      {pendingUninstall && (
        <UninstallMemoryDialog
          t={t}
          name={pendingUninstall.app.name}
          chronicles={pendingUninstall.chronicles}
          images={pendingUninstall.images}
          onKeep={() => doUninstall(pendingUninstall.app, false)}
          onPurge={() => doUninstall(pendingUninstall.app, true)}
          onCancel={() => setPendingUninstall(null)}
        />
      )}
    </WidgetShell>
  );
}
