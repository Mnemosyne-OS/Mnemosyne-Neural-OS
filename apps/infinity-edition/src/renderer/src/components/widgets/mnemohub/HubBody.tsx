// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The MnemoHub store's body (doc 38): the panels over it, its banner, its
 * sections, the strips, the filter row and rail, each tab's grid and an app's
 * page. Drawn by MnemohubWidget, which owns every state and every handler and
 * hands them over as one `ctx`.
 */
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { appCategories, type AppItem } from './appCatalog';
import { AppDetailPage } from './AppDetailPage';
import { BuiltinWidgetsGrid } from './BuiltinWidgetsGrid';
import { BUILTIN_CATEGORY, matchBuiltin } from './builtinStore';
import { DevCartridgesSection } from './DevCartridgesSection';
import { DevDashboard } from './DevDashboard';
import { DevSpaceTab } from './DevSpaceTab';
import { ExternalCartridgeModal } from './ExternalCartridgeModal';
import { HelpPanel } from './HelpPanel';
import { HomeBanners, type HomeBanner } from './HomeBanners';
import { MostLaunchedRow } from './MostLaunchedRow';
import { MyAppDetail } from './MyAppDetail';
import { MySubmissionsSection } from './MySubmissionsSection';
import { OffCatalogNotice } from './OffCatalogNotice';
import { slotLineKey, slotVerdict, type ExternalSlotStatus, type SlotVerdict } from './offCatalog';
import { OthersPublishTab } from './OthersPublishTab';
import { PacksHero, PacksTab } from './PacksTab';
import { RateAppDialog } from './RateAppDialog';
import { RemoveConfirmModal } from './RemoveConfirmModal';
import { RepoUpdateDialog } from './RepoUpdateDialog';
import { SlotConfirmDialog } from './SlotConfirmDialog';
import { StoreCategoryRail } from './StoreCategoryRail';
import { StoreToolbar } from './StoreToolbar';
import { passesStoreFilters, type StoreFilters } from './storeFilters';
import { SubmitAppForm, type SubmissionInput, type SubmitPath } from './SubmitAppForm';
import { removeSubmissionGroup } from './submissionsStore';
import type { DevMetrics, Submission } from './submissionShared';
import type { useCartridgeActions } from './useCartridgeActions';
import type { useStoreRatings } from './useStoreRatings';
import { PlayIcon, TutorialVideoOverlay } from '../CartridgeTutorialVideo';
import type { TutorialVideo } from '../../../../../shared/plugins/cartridgeTutorialVideo';
import type { useI18n } from '../../../i18n/useI18n';
import { HUB_SECTION_TITLE, hubGridStyle } from './hubStyles';

type T = ReturnType<typeof useI18n>['t'];
type Actions = ReturnType<typeof useCartridgeActions>;
type Ratings = ReturnType<typeof useStoreRatings>;
export type HubTab = 'apps' | 'packs' | 'myapps' | 'others';

/** Everything the store's body shows or does, owned by MnemohubWidget. */
export interface HubCtx {
  detailGroup: Submission[] | null;
  devDashOpen: boolean;
  devMetrics: DevMetrics;
  explainer: TutorialVideo | null;
  explainerOpen: boolean;
  externalOpen: boolean;
  externalPrefill: string | null;
  externalStatus: ExternalSlotStatus | null;
  handleResumeDraft: (group: Submission[]) => void;
  handleSendUpdate: (live: Submission) => void;
  helpOpen: boolean;
  isFounder: boolean;
  licensed: boolean | null;
  openExternalDoor: (url: string) => void;
  pendingRemove: Submission[] | null;
  rateApp: AppItem | null;
  rateStars: number;
  refreshExternalStatus: () => Promise<void>;
  refreshSubmissionStatuses: () => Promise<void>;
  refreshingStatuses: boolean;
  repoChecksRef: Actions['repoChecksRef'];
  repoUpdateApp: AppItem | null;
  resubmitCard: (sub: Submission) => Promise<void>;
  retryCard: (failed: Submission) => Promise<void>;
  saveSubmission: (input: SubmissionInput, status: 'draft' | 'submitted') => void;
  saveSubmissionAsync: (input: SubmissionInput) => Promise<{ ok: boolean; error?: string }>;
  setDetailGroup: Dispatch<SetStateAction<Submission[] | null>>;
  setDevDashOpen: Dispatch<SetStateAction<boolean>>;
  setExplainerOpen: Dispatch<SetStateAction<boolean>>;
  setExternalOpen: Dispatch<SetStateAction<boolean>>;
  setExternalPrefill: Dispatch<SetStateAction<string | null>>;
  setHelpOpen: Dispatch<SetStateAction<boolean>>;
  setInstalledNonce: Actions['setInstalledNonce'];
  setPendingRemove: Dispatch<SetStateAction<Submission[] | null>>;
  setRateApp: Dispatch<SetStateAction<AppItem | null>>;
  setRating: Ratings['setRating'];
  setRepoUpdateApp: Dispatch<SetStateAction<AppItem | null>>;
  setResumeDraftId: Dispatch<SetStateAction<string | null>>;
  setSlotPending: Dispatch<SetStateAction<{ app: AppItem | null; verdict: SlotVerdict } | null>>;
  setSubmitOpen: Dispatch<SetStateAction<boolean>>;
  setSubmitPath: Dispatch<SetStateAction<SubmitPath | undefined>>;
  setSubmitPrefill: Dispatch<SetStateAction<SubmissionInput | null>>;
  setSubmitSeed: Dispatch<SetStateAction<SubmissionInput | null>>;
  slotPending: { app: AppItem | null; verdict: SlotVerdict } | null;
  submissionGroups: Submission[][];
  submitOpen: boolean;
  submitPath: SubmitPath | undefined;
  submitPrefill: SubmissionInput | null;
  submitSeed: SubmissionInput | null;
  t: T;
  activeTab: HubTab;
  compact: boolean;
  searchTools: ReactNode;
  addCartridge: () => void;
  setActiveTab: Dispatch<SetStateAction<HubTab>>;
  submissions: Submission[];
  errorMessage: Actions['errorMessage'];
  notice: Actions['notice'];
  setErrorMessage: Actions['setErrorMessage'];
  setNotice: Actions['setNotice'];
  activeCategory: string;
  activeStatus: string;
  activeType: string;
  catalogLoading: boolean;
  checkProgress: Actions['checkProgress'];
  checking: Actions['checking'];
  handleCheckUpdates: Actions['handleCheckUpdates'];
  ideOnly: boolean;
  officialOnly: boolean;
  packsUnder: (cat: string) => AppItem[];
  passesFilters: (app: AppItem, ignoreStatus?: boolean) => boolean;
  pickCategory: (category: string) => void;
  railCategory: string;
  setActiveStatus: Dispatch<SetStateAction<string>>;
  setActiveType: Dispatch<SetStateAction<string>>;
  setIdeOnly: Dispatch<SetStateAction<boolean>>;
  setOfficialOnly: Dispatch<SetStateAction<boolean>>;
  setShowFavoritesOnly: Dispatch<SetStateAction<boolean>>;
  shelfApps: AppItem[];
  showBuiltin: boolean;
  showFavoritesOnly: boolean;
  showOsWindows: boolean;
  favorites: Set<string>;
  lang: string;
  searchQuery: string;
  storeFilters: StoreFilters;
  apps: AppItem[];
  banners: HomeBanner[];
  buildHero: ReactNode;
  catalogOffline: boolean;
  filteredApps: AppItem[];
  handleQuickOpen: (app: AppItem) => void;
  localShelfApps: AppItem[];
  paintedOffCatalogCount: number;
  renderAppCard: (app: AppItem) => ReactNode;
  renderCatalogLoading: (short: boolean, onShelf: boolean) => ReactNode;
  renderUpdateBar: (shelf: AppItem[]) => ReactNode;
  runningIds: Actions['runningIds'];
  showPromos: boolean;
  widgetsView: boolean;
  packApps: AppItem[];
  searchedPacks: AppItem[];
  resubmittingId: string | null;
  detailApp: AppItem | null;
  detailOnReviews: boolean;
  handleGet: (app: AppItem) => void;
  handleLaunchWindow: Actions['handleLaunchWindow'];
  handleLocked: () => void;
  handleRunWidget: Actions['handleRunWidget'];
  openRate: (app: AppItem, stars?: number) => void;
  requestUpdate: (app: AppItem) => Promise<boolean>;
  setDetailId: Dispatch<SetStateAction<string | null>>;
  withRating: Ratings['withRating'];
}

/** Help and search: in the header, or at the end of the Apps tab's filter row. */
export function HubSearchTools({ t, compact, searchQuery, setSearchQuery, setHelpOpen }: {
  t: T; compact: boolean; searchQuery: string; setSearchQuery: (q: string) => void; setHelpOpen: (open: boolean) => void;
}) {
  return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: compact ? 1 : 'none', minWidth: 0 }}>
          <button
            onClick={() => setHelpOpen(true)}
            title={t('hub.help.title')}
            aria-label={t('hub.help.title')}
            className="hub-action-btn"
            style={{ width: '30px', height: '30px', borderRadius: '50%', border: '1px solid var(--border-subtle)', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer', outline: 'none', fontSize: '0.85rem', fontWeight: 500, flexShrink: 0 }}
          >
            ?
          </button>
          <div style={{ position: 'relative', width: compact ? 'auto' : '220px', flex: compact ? 1 : 'none', minWidth: compact ? '110px' : undefined }}>
            <span style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', fontSize: '12px', color: 'var(--text-muted)' }}>🔍</span>
            <input
              type="text"
              placeholder={t('hub.searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px 8px 30px',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '6px',
                color: 'var(--text-primary)',
                fontSize: '0.8rem',
                outline: 'none',
                fontFamily: 'inherit',
                transition: 'border-color 150ms ease',
              }}
              onFocus={(e) => e.target.style.borderColor = 'var(--border-focus)'}
              onBlur={(e) => e.target.style.borderColor = 'var(--border-subtle)'}
            />
          </div>
          </div>
  );
}

/** The panels and questions that open over the store, in their stacking order. */
export function HubDialogs({ ctx }: { ctx: HubCtx }) {
  const { detailGroup, devDashOpen, devMetrics, explainer, explainerOpen, externalOpen, externalPrefill, externalStatus, handleResumeDraft, handleSendUpdate, helpOpen, isFounder, licensed, openExternalDoor, pendingRemove, rateApp, rateStars, refreshExternalStatus, refreshSubmissionStatuses, refreshingStatuses, repoChecksRef, repoUpdateApp, resubmitCard, retryCard, saveSubmission, saveSubmissionAsync, setDetailGroup, setDevDashOpen, setExplainerOpen, setExternalOpen, setExternalPrefill, setHelpOpen, setInstalledNonce, setPendingRemove, setRateApp, setRating, setRepoUpdateApp, setResumeDraftId, setSlotPending, setSubmitOpen, setSubmitPath, setSubmitPrefill, setSubmitSeed, slotPending, submissionGroups, submitOpen, submitPath, submitPrefill, submitSeed, t } = ctx;
  return (
    <>
      {/* Rendered BEFORE the submit form so that opening "Add app"/"Send update"
          from the dashboard stacks the form ON TOP (equal z-index → DOM order);
          closing the form drops back onto the dashboard. */}
      {/* The question, in front of the press that spends the slot. Rendered
          BEFORE the door so that confirming replaces it rather than stacking
          two panels. */}
      {repoUpdateApp && (
        <RepoUpdateDialog
          t={t}
          app={repoUpdateApp}
          onClose={() => setRepoUpdateApp(null)}
          onUpdated={() => {
            // The installed sync rebuilds the card from disk; the check row is
            // stale now (main forgot it too), so drop it here.
            repoChecksRef.current.delete(repoUpdateApp.id);
            setInstalledNonce(n => n + 1);
          }}
        />
      )}

      {rateApp && (
        <RateAppDialog
          app={rateApp}
          initialStars={rateStars}
          onClose={() => setRateApp(null)}
          onRated={(rating) => {
            const id = rateApp.id;
            if (rating) setRating(id, rating);
          }}
        />
      )}

      {slotPending && (
        <SlotConfirmDialog
          t={t}
          app={slotPending.app}
          verdict={slotPending.verdict}
          onCancel={() => setSlotPending(null)}
          count={externalStatus?.count ?? null}
          onConfirm={() => {
            if (slotPending.app) { openExternalDoor(slotPending.app.gitUrl); return; }
            setSlotPending(null); setExternalPrefill(null); setExternalOpen(true);
          }}
        />
      )}

      {externalOpen && (
        <ExternalCartridgeModal
          initialUrl={externalPrefill ?? undefined}
          slot={slotVerdict(externalStatus)}
          onClose={() => { setExternalOpen(false); setExternalPrefill(null); }}
          // Both halves are pushed: the quota, which nothing else would tell
          // the hero about, AND the installed list — waiting for its own 4 s
          // tick leaves an Add button on a cartridge that is already here.
          onInstalled={() => { void refreshExternalStatus(); setInstalledNonce(n => n + 1); }}
        />
      )}

      {devDashOpen && (
        <DevDashboard
          groups={submissionGroups}
          metrics={devMetrics}
          refreshing={refreshingStatuses}
          licensed={licensed}
          onClose={() => setDevDashOpen(false)}
          onRefresh={() => { void refreshSubmissionStatuses(); }}
          onAddApp={() => { setSubmitPrefill(null); setResumeDraftId(null); setSubmitSeed(null); setSubmitOpen(true); }}
        />
      )}
      {submitOpen && (
        <SubmitAppForm
          onCancel={() => { setSubmitOpen(false); setSubmitPrefill(null); setResumeDraftId(null); setSubmitSeed(null); setSubmitPath(undefined); }}
          onSubmit={saveSubmission}
          onSubmitAsync={saveSubmissionAsync}
          prefill={submitPrefill ?? undefined}
          seed={submitSeed ?? undefined}
          initialPath={submitPath}
        />
      )}
      {helpOpen && (
        <HelpPanel onClose={() => setHelpOpen(false)} />
      )}
      {detailGroup && (
        <MyAppDetail
          group={detailGroup}
          canPublish={isFounder}
          onClose={() => setDetailGroup(null)}
          onSendUpdate={handleSendUpdate}
          onResubmit={(sub) => { void resubmitCard(sub); }}
          onResumeDraft={handleResumeDraft}
          onRetry={(failed) => { void retryCard(failed); }}
          onRemove={(group) => setPendingRemove(group)}
          onPublished={() => { void refreshSubmissionStatuses(); }}
        />
      )}
      {pendingRemove && (
        <RemoveConfirmModal
          group={pendingRemove}
          t={t}
          onCancel={() => setPendingRemove(null)}
          onConfirm={(grp) => { removeSubmissionGroup(grp); setPendingRemove(null); }}
        />
      )}

      {explainer && explainerOpen && (
        <TutorialVideoOverlay video={explainer} onClose={() => setExplainerOpen(false)} zIndex={60} />
      )}
    </>
  );
}

/** The store's banner: its name, the Hub's video, and the search off the Apps tab. */
export function HubHeader({ ctx }: { ctx: HubCtx }) {
  const { activeTab, compact, explainer, searchTools, setExplainerOpen, t } = ctx;
  return (
    <>
      {/* Store Header Banner — compact drops the tagline and lets the search bar
          flex, so the widget can be dragged down to its new minimum width. */}
      <div style={{
        padding: compact ? '12px 14px' : '24px 28px',
        borderBottom: '1px solid var(--border-subtle)',
        background: 'linear-gradient(135deg, rgba(255, 255, 255, 0.02) 0%, transparent 100%)',
        display: 'flex',
        flexWrap: 'wrap',
        gap: '10px',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexShrink: 0,
      }}>
        <div>
          <h1 style={{
            margin: compact ? 0 : '0 0 4px 0',
            fontSize: compact ? '1rem' : '1.45rem',
            fontWeight: 500,
            letterSpacing: '-0.02em',
            color: 'var(--text-primary)',
          }}>MnemoHub</h1>
          {!compact && (
            <p style={{
              margin: 0,
              fontSize: '0.8rem',
              color: 'var(--text-secondary)',
              lineHeight: 1.4
            }}>{t('hub.tagline')}</p>
          )}
        </div>

        {/* The Hub's video, on its first screen and every tab (Tony: « qu'il soit visible »). */}
        {explainer && (
          <button
            type="button"
            className="hub-action-btn"
            data-hub-explainer=""
            title={t('hub.explainer.watch')}
            onClick={() => setExplainerOpen(true)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '8px',
              height: '32px', padding: '0 14px', borderRadius: '999px', cursor: 'pointer',
              fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap',
              color: 'var(--hub-accent)',
              background: 'color-mix(in srgb, var(--hub-accent) 12%, transparent)',
              border: '1px solid color-mix(in srgb, var(--hub-accent) 45%, transparent)',
              marginLeft: compact ? undefined : 'auto',
            }}
          >
            <PlayIcon size={12} />
            {t('hub.explainer.watch')}
          </button>
        )}

        {/* On the Apps tab they sit at the end of the filter row (StoreToolbar). */}
        {activeTab !== 'apps' && searchTools}
      </div>
    </>
  );
}

/** The three sections (four for a founder) and the « Add a cartridge » button. */
export function HubSections({ ctx }: { ctx: HubCtx }) {
  const { activeTab, addCartridge, compact, externalStatus, isFounder, refreshSubmissionStatuses, setActiveTab, submissions, t } = ctx;
  return (
    <>
      {/* The three sections, each in its own colour: what you open, what you
          pour into memory, what you build. A thin underline under small grey
          text read as decoration, not as the Hub's main navigation. The
          aria-label keeps the accessible name to the section name alone. */}
      <div style={{
        display: 'grid',
        // the « Add a cartridge » button sits between the store's two sections and Dev
        // + the founder's « To publish » (other developers' apps, doc 62 §15)
        gridTemplateColumns: isFounder
          ? 'minmax(0, 1fr) minmax(0, 1fr) auto minmax(0, 1fr) minmax(0, 1fr)'
          : 'minmax(0, 1fr) minmax(0, 1fr) auto minmax(0, 1fr)',
        gap: compact ? '6px' : '10px',
        padding: compact ? '10px 14px' : '14px 28px',
        borderBottom: '1px solid var(--border-subtle)',
        flexShrink: 0,
      }}>
        {([
          { id: 'apps', labelKey: 'hub.tab.apps', hintKey: 'hub.tabHint.apps', icon: '🧩', accent: 'var(--hub-accent)' },
          { id: 'packs', labelKey: 'hub.tab.packs', hintKey: 'hub.tabHint.packs', icon: '🧠', accent: 'var(--hub-orchid)' },
          { id: 'myapps', labelKey: 'hub.tab.dev', hintKey: 'hub.tabHint.dev', icon: '🛠️', accent: 'var(--hub-amber)' },
          ...(isFounder ? [{ id: 'others', labelKey: 'hub.tab.others', hintKey: 'hub.tabHint.others', icon: '📬', accent: 'var(--hub-orchid)' }] as const : []),
        ] as const).map(tab => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              className="hub-action-btn"
              aria-label={t(tab.labelKey)}
              aria-pressed={isActive}
              title={t(tab.hintKey)}
              onClick={() => {
                setActiveTab(tab.id);
                // Opening the dashboard refreshes gate statuses (only if
                // something was actually submitted — a refresh costs a challenge).
                if (tab.id === 'myapps' && submissions.some(s => s.serverId)) void refreshSubmissionStatuses();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: compact ? '6px' : '10px',
                minWidth: 0,
                // Dev after the « Add a cartridge » button (rendered after the tabs, order 1)
                order: tab.id === 'others' ? 3 : tab.id === 'myapps' ? 2 : 0,
                textAlign: 'left',
                background: isActive
                  ? `color-mix(in srgb, ${tab.accent} 14%, transparent)`
                  : 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
                border: `1px solid ${isActive
                  ? `color-mix(in srgb, ${tab.accent} 55%, transparent)`
                  : 'var(--border-subtle)'}`,
                borderLeft: `3px solid ${isActive ? tab.accent : `color-mix(in srgb, ${tab.accent} 45%, transparent)`}`,
                borderRadius: '10px',
                color: 'var(--text-primary)',
                padding: compact ? '7px 9px' : '10px 14px',
                cursor: 'pointer',
                outline: 'none',
                transition: 'background 150ms ease, border-color 150ms ease',
              }}
            >
              <span aria-hidden style={{ fontSize: compact ? '1rem' : '1.35rem', flexShrink: 0, opacity: isActive ? 1 : 0.75 }}>{tab.icon}</span>
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span style={{
                  fontSize: compact ? '0.8rem' : '0.95rem',
                  fontWeight: 600,
                  color: isActive ? tab.accent : 'var(--text-primary)',
                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                }}>{t(tab.labelKey)}</span>
                {!compact && (
                  <span style={{
                    fontSize: '0.72rem',
                    color: 'var(--text-secondary)',
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  }}>{t(tab.hintKey)}</span>
                )}
              </span>
            </button>
          );
        })}
        {/* « Add a cartridge » (field, 07/10), between the store's sections and Dev (CSS order) */}
          <button
            key="add-cartridge"
            type="button"
            className="hub-action-btn"
            onClick={addCartridge}
            aria-label={t('hub.slotConfirm.addLabel')}
            title={`${t('hub.slotConfirm.addHint')} · ${t(slotLineKey(slotVerdict(externalStatus)), { n: externalStatus?.count ?? 0 })}`}
            style={{
              order: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
              padding: compact ? '7px 10px' : '10px 16px', borderRadius: '10px', cursor: 'pointer', outline: 'none',
              border: '1px dashed color-mix(in srgb, var(--hub-accent) 55%, transparent)',
              background: 'color-mix(in srgb, var(--hub-accent) 6%, transparent)',
              color: 'var(--hub-accent)', fontSize: compact ? '0.78rem' : '0.86rem', fontWeight: 600, whiteSpace: 'nowrap',
            }}
          >
            <span aria-hidden>＋</span>{!compact && t('hub.slotConfirm.addLabel')}
          </button>
      </div>
    </>
  );
}

/** The error and notice strips under the sections. */
export function HubStrips({ ctx }: { ctx: HubCtx }) {
  const { errorMessage, notice, setErrorMessage, setNotice } = ctx;
  return (
    <>
      {/* Error strip */}
      {errorMessage && (
        <div style={{
          padding: '10px 28px',
          background: 'color-mix(in srgb, var(--hub-red) 10%, transparent)',
          borderBottom: '1px solid color-mix(in srgb, var(--hub-red) 20%, transparent)',
          color: 'var(--hub-red)',
          fontSize: '0.8rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexShrink: 0
        }}>
          <span>⚠️ {errorMessage}</span>
          <button 
            onClick={() => setErrorMessage(null)}
            style={{ background: 'transparent', border: 'none', color: 'var(--hub-red)', cursor: 'pointer', fontSize: '1rem', padding: '0 4px' }}
          >
            ×
          </button>
        </div>
      )}

      {notice && (
        <div style={{
          padding: '10px 28px',
          background: 'color-mix(in srgb, var(--hub-accent) 6%, transparent)',
          borderBottom: '1px solid color-mix(in srgb, var(--hub-accent) 18%, transparent)',
          color: 'var(--text-secondary)',
          fontSize: '0.8rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexShrink: 0,
        }}>
          <span>ℹ️ {notice}</span>
          <button
            onClick={() => setNotice(null)}
            style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '1rem', padding: '0 4px' }}
          >
            ×
          </button>
        </div>
      )}
    </>
  );
}

/** The Apps tab's filter row. */
export function HubToolbar({ ctx }: { ctx: HubCtx }) {
  const { activeCategory, activeStatus, activeTab, activeType, catalogLoading, checkProgress, checking, compact, handleCheckUpdates, ideOnly, officialOnly, packsUnder, passesFilters, pickCategory, railCategory, searchTools, setActiveStatus, setActiveType, setIdeOnly, setOfficialOnly, setShowFavoritesOnly, shelfApps, showBuiltin, showFavoritesOnly, showOsWindows, t } = ctx;
  return (
    <>
      {activeTab === 'apps' && (<>
      <StoreToolbar
        t={t}
        compact={compact}
        category={railCategory}
        onCategory={pickCategory}
        statusFilter={activeStatus}
        onStatus={setActiveStatus}
        // No count while the catalog loads: a figure over the local cards
        // alone would read as the store's.
        statusCount={(id) => id === 'All' || catalogLoading
          ? undefined
          : [...shelfApps, ...packsUnder(activeCategory)].filter(a => passesFilters(a, true)
            && (id === 'installed' ? a.status !== 'available' : a.status === 'available')).length}
        officialOnly={officialOnly}
        onToggleOfficial={() => setOfficialOnly(v => !v)}
        typeFilter={activeType}
        onType={setActiveType}
        checking={checking}
        checkProgress={checkProgress}
        onCheckUpdates={() => { void handleCheckUpdates(); }}
        favoritesOnly={showFavoritesOnly}
        onToggleFavorites={() => setShowFavoritesOnly(v => !v)}
        trailing={searchTools}
        osWindowsOnly={showBuiltin}
        ideOnly={ideOnly}
        onToggleIde={showOsWindows ? () => setIdeOnly(v => !v) : undefined}
      />
      </>)}
    </>
  );
}

/** The category rail, left of the grid on a wide Apps tab. */
export function HubRail({ ctx }: { ctx: HubCtx }) {
  const { activeTab, catalogLoading, compact, favorites, ideOnly, lang, packsUnder, pickCategory, railCategory, searchQuery, shelfApps, storeFilters, t } = ctx;
  return (
    <>
      {activeTab === 'apps' && !compact && (
        <StoreCategoryRail
          t={t}
          category={railCategory}
          onCategory={pickCategory}
          // No count while the catalog loads, same as the status pills.
          countFor={(cat) => cat === BUILTIN_CATEGORY
            // Shipped with the app: known before the catalog answers.
            ? matchBuiltin(t, searchQuery, ideOnly).length + (ideOnly ? 0 : shelfApps.filter(a => a.house && a.status !== 'available').length)
            : catalogLoading
            ? undefined
            : [...shelfApps, ...packsUnder(cat)].filter(a => passesStoreFilters(a, storeFilters, { lang, favorites }, false, true)
              && (cat === 'All' || appCategories(a).includes(cat as AppItem['category']))).length}
        />
      )}
    </>
  );
}

/** The Apps tab's grid: built-in windows, house widgets, or the store with its bands. */
export function HubAppsShelf({ ctx }: { ctx: HubCtx }) {
  const { activeCategory, activeTab, apps, banners, buildHero, catalogLoading, catalogOffline, compact, externalStatus, filteredApps, handleQuickOpen, ideOnly, localShelfApps, packsUnder, paintedOffCatalogCount, renderAppCard, renderCatalogLoading, renderUpdateBar, runningIds, searchQuery, shelfApps, showBuiltin, showOsWindows, showPromos, t, widgetsView } = ctx;
  return (
    <>
      {/* « Built-in »: the OS's own windows, nothing to install, so none
          of the store's bands (updates, catalog wait, announcements). */}
      {activeTab === 'apps' && showOsWindows && (<>
        {widgetsView && <h3 style={HUB_SECTION_TITLE}>{t('hub.builtin.osTitle')}</h3>}
        <BuiltinWidgetsGrid t={t} compact={compact} query={searchQuery} ideOnly={ideOnly} />
      </>)}
      {/* « Widgets »: then the house cartridges installed here, the cards
          alone, none of the store's bands. A section with no card says
          nothing at all, unless it is the only one on screen. */}
      {activeTab === 'apps' && widgetsView && !(ideOnly && showOsWindows) && (filteredApps.length > 0 ? (<>
        <h3 style={{ ...HUB_SECTION_TITLE, marginTop: showOsWindows ? '28px' : 0 }}>{t('hub.builtin.houseTitle')}</h3>
        <div style={hubGridStyle(compact)} data-testid="hub-house-grid">{filteredApps.map(renderAppCard)}</div>
      </>) : !showOsWindows && (
        <p style={{ margin: '24px 0', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('hub.empty')}</p>
      ))}
      {activeTab === 'apps' && !showBuiltin && !widgetsView && (<>
      {/* What this person actually opens comes before what the store promotes. */}
      {showPromos && <MostLaunchedRow apps={shelfApps} runningIds={runningIds} onLaunch={handleQuickOpen} />}
      {showPromos && <HomeBanners banners={banners} />}

      {/* What pressing on an announced tile costs, said once above the grid.
          Deliberately NOT behind `showPromos`: the sign must follow its
          tiles, and its tiles survive every filter the person sets. */}
      <OffCatalogNotice
        t={t}
        status={externalStatus}
        count={paintedOffCatalogCount}
        onGetLicense={() => window.dispatchEvent(new CustomEvent('mnemo:open-wallet'))}
      />

      {/* Batch-update bar: this shelf's pending updates only. */}
      {renderUpdateBar([...shelfApps, ...packsUnder(activeCategory)])}

      {/* Cartridges already ON THIS MACHINE do not wait for the network.
          The two sources were never coupled in FETCHING — `catalog:get` and
          `plugins.getInstalled` are independent effects — but the render put
          everything behind `catalogLoading`, so locally installed and
          hand-linked cartridges sat hidden behind a gate round-trip that has
          nothing to say about them. They come from disk in milliseconds; now
          they paint immediately and the catalog fills in around them. */}
      {catalogLoading && localShelfApps.length > 0 && (
        <div style={{ ...hubGridStyle(compact), marginBottom: '16px' }}>
          {localShelfApps.map(renderAppCard)}
        </div>
      )}

      {catalogLoading ? (
        /* A band, not a full-screen takeover: whatever is already on disk
           stays visible and usable above it. No percentage — `catalog:get`
           is one opaque call (fetch + signature verify), so a bar would be
           animating a number nobody measured. The elapsed seconds are real,
           and the 15 s ceiling is the handler's actual safety timeout. */
        renderCatalogLoading(localShelfApps.length > 0, true)
      ) : apps.length === 0 ? (
        catalogOffline ? (
          // Couldn't reach the catalog and no cached copy — say so explicitly
          // instead of showing the empty "Build on Mnemosyne" hero as if the store
          // were genuinely empty.
          <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            height: '240px', color: 'var(--text-muted)', gap: '10px', textAlign: 'center', padding: '0 24px',
          }}>
            <span style={{ fontSize: '2rem', opacity: 0.6 }}>⚡</span>
            <p style={{ margin: 0, fontSize: '0.85rem', maxWidth: '360px' }}>{t('hub.err.offlineCatalog')}</p>
          </div>
        ) : (
          // Catalog is genuinely empty (server-driven) → the "Build on Mnemosyne" hero.
          buildHero
        )
      ) : filteredApps.length === 0 ? (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '240px',
          color: 'var(--text-muted)',
        }}>
          <span style={{ fontSize: '2rem', marginBottom: '8px' }}>📦</span>
          <p style={{ margin: 0, fontSize: '0.8rem' }}>{t('hub.empty')}</p>
        </div>
      ) : (
        <div style={hubGridStyle(compact)}>
          {filteredApps.map(renderAppCard)}
        </div>
      )}

      {/* Footer: the "Build on Mnemosyne OS" hero as a standing creator invitation.
          Skipped when the catalog is empty (the empty-state already shows it),
          and in compact mode — same reason as the banners. */}
      {apps.length > 0 && !compact && (
        <div style={{ marginTop: '24px' }}>{buildHero}</div>
      )}
      </>)}
    </>
  );
}

/** The Memory Packs tab: the listed packs, or what a pack is. */
export function HubPacksShelf({ ctx }: { ctx: HubCtx }) {
  const { activeTab, catalogLoading, catalogOffline, compact, packApps, renderAppCard, renderCatalogLoading, renderUpdateBar, searchedPacks, t } = ctx;
  return (
    <>
      {/* Memory Packs (doc 135): the catalog's Memory cartridges, on the
          same card as Apps. Until one is listed, the panel that explains
          what a pack is stays. */}
      {activeTab === 'packs' && renderUpdateBar(packApps)}
      {activeTab === 'packs' && (packApps.length > 0 ? (
        <PacksHero t={t} compact={compact}>
          {searchedPacks.length > 0 ? (
            <div style={hubGridStyle(compact)}>
              {searchedPacks.map(renderAppCard)}
            </div>
          ) : (
            <p style={{ margin: '24px 0', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('hub.empty')}</p>
          )}
        </PacksHero>
      ) : catalogLoading ? (
        renderCatalogLoading(false, false)
      ) : catalogOffline ? (
        <p style={{ margin: '40px auto', maxWidth: '360px', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('hub.err.offlineCatalog')}</p>
      ) : <PacksTab t={t} />)}
    </>
  );
}

/** The founder's « To publish » tab and the Dev tab. */
export function HubCreatorTabs({ ctx }: { ctx: HubCtx }) {
  const { activeTab, compact, devMetrics, isFounder, openExternalDoor, refreshSubmissionStatuses, refreshingStatuses, resubmitCard, resubmittingId, setDetailGroup, setDevDashOpen, setResumeDraftId, setSubmitOpen, setSubmitPath, setSubmitPrefill, setSubmitSeed, submissionGroups, submissions, t } = ctx;
  return (
    <>
      {activeTab === 'others' && isFounder && (
        <OthersPublishTab t={t} onInstallFromRepo={openExternalDoor} />
      )}

      {activeTab === 'myapps' && (
        <DevSpaceTab
          t={t}
          compact={compact}
          onOpenDashboard={() => setDevDashOpen(true)}
          onOpenCreatorFlow={(p) => { setSubmitPrefill(null); setResumeDraftId(null); setSubmitSeed(null); setSubmitPath(p); setSubmitOpen(true); }}
        >
          <MySubmissionsSection
            t={t}
            hasServerRecords={submissions.some(sub => !!sub.serverId)}
            metrics={devMetrics}
            refreshing={refreshingStatuses}
            onRefresh={() => { void refreshSubmissionStatuses(); }}
            onOpenDashboard={() => setDevDashOpen(true)}
          />
          <DevCartridgesSection
            onAdd={() => { setSubmitPrefill(null); setResumeDraftId(null); setSubmitOpen(true); }}
            onPublish={(s) => { setSubmitPrefill(null); setResumeDraftId(null); setSubmitSeed(s); setSubmitPath('publish'); setSubmitOpen(true); }}
            groups={submissionGroups}
            onOpenDetail={setDetailGroup}
            onResubmit={(sub) => { void resubmitCard(sub); }}
            resubmittingId={resubmittingId}
          />

        </DevSpaceTab>
      )}
    </>
  );
}

/** An app's own page, over the store. */
export function HubAppPage({ ctx }: { ctx: HubCtx }) {
  const { detailApp, detailOnReviews, handleGet, handleLaunchWindow, handleLocked, handleRunWidget, licensed, openRate, requestUpdate, runningIds, setDetailId, withRating } = ctx;
  return (
    <>
      {/* An app's own page, over the store. Looked up LIVE by id: an install
          or update finishing while it is open changes its button. */}
      {detailApp && (
        <AppDetailPage
          app={withRating(detailApp)}
          licensed={licensed}
          running={runningIds.has(detailApp.id)}
          onBack={() => setDetailId(null)}
          onInstall={handleGet}
          onUpdate={requestUpdate}
          onLaunchWindow={handleLaunchWindow}
          onRunWidget={handleRunWidget}
          onLocked={handleLocked}
          // The gate rates signed-catalog apps only, and refuses any other id.
          onRate={detailApp.local || detailApp.offCatalog ? undefined : openRate}
          focusReviews={detailOnReviews}
        />
      )}
    </>
  );
}
