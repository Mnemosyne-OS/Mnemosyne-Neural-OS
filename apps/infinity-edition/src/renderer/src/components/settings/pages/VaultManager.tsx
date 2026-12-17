// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultManager — Settings page for Vault v2 management
 * [VAULT-V2][SETTINGS]
 *
 * Features:
 *   - Tree view of all vaults (root + sub-vaults)
 *   - Create vault / sub-vault modal
 *   - Edit permissions inline (MAXIMUM/NORMAL/OPEN)
 *   - DocWatch targets management (add/remove paths)
 *   - Vault stats (chronicle count placeholder)
 *
 * Sub-components live in ./vault/ : types, modal, tree node, detail panel,
 * spine manager, and DocWatch widgets.
 *
 * 2026-10-22, the shape of the other settings pages: three tabs.
 *   ✦ Vaults      — the tiles and the selected vault's panel (shared with the Pad)
 *   ✦ Import      — every way content comes in, one card each (2026-10-23:
 *                   Obsidian folder, conversation export, notes, AFFiNE)
 *   ✦ Maintenance — rebuild every vault, and the database names
 * The community engine bench left for its own page, Settings › Benchmarks
 * (2026-12-04, doc 291).
 * The first is always mounted, with the card encoder under the tiles when
 * the machine has an NVIDIA card (doc 160 §10.4). The AFFiNE card and Maintenance read the disk
 * (an AFFiNE scan, the rename plan) on their first visit only, then stay
 * mounted; the other Import cards only open a window or a dialog on a press.
 * « Rebuild all » left the header for Maintenance: a red button beside « New
 * vault » was the first thing on the page and the last one to press.
 *
 * 2026-11-14, the Pad's model (field report: the panel opened below the list,
 * and deleting a vault took far too long to find). The Vaults tab is either the LIST, every
 * vault at full width with the Pad's search by name, or ONE vault's page,
 * which replaces the list and has a way back. A tile used to open its panel in
 * a column beside a 300 px list that ran over a thousand pixels: clicked from
 * the bottom of the list, the panel was out of sight above, and in a narrow
 * block it went below everything. The list stays mounted while a vault is
 * open (folds, search and the reveal of the tile on the way back keep their
 * state); the page opens scrolled to its top.
 */
import { useState, useEffect, useCallback, useMemo, useRef, Suspense, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { Database, Radio, CheckCircle2, XCircle, Download, Wrench, Search, X } from 'lucide-react';
import InfinityLoader from '../../shell/InfinityLoader';
import VaultManagerGroups from './vault/VaultManagerGroups';
import { useVaultReveal } from '../../widgets/vault/useVaultReveal';
import { useVaultWeights } from '../../widgets/vault/useVaultWeights';
import VaultNoWorkspace from '../../widgets/vault/VaultNoWorkspace';
import { filterVaultNodes } from '../../widgets/vault/filterVaultNodes';
import { scrollParentOf } from '../../../lib/scrollToElement';
import { descendantsOf } from '../../vault/vaultPanelTypes';
import { btn, card, type VaultManifest, type VaultTreeNode as VaultTreeNodeData } from './vault/vaultTypes';
import { CreateVaultModal } from './vault/CreateVaultModal';
import { VaultDetail } from './vault/VaultDetail';
import { WatchedFoldersPanel } from './vault/WatchedFoldersPanel';
import VaultEncryptionPointer from './vault/VaultEncryptionPointer';
import ImportDoorCards from './ImportDoorCards';
import { SettingsLoader } from '../SettingsLoader';
import { SettingsCard } from '../SettingsCard';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { readSettingsTab, writeSettingsTab } from '../settingsLayout';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { OPEN_SETTINGS_EVENT, peekSettingsDeepLink, consumeSettingsDeepLink, openSettingsAt } from '../../../lib/settingsDeepLink';
import { onVaultTreeChanged } from '../../../lib/vaultEvents';
// The Pad's tiles, reused verbatim (Tony: "réutilise les tuiles") — the settings
// list used to show raw folder slugs; the tile brings product names, metrics,
// walled/unlocked state and the themed tooltips for free.
import {
  resolveTileMetrics, chronicleTotal, vaultLabel,
  type SpineStatRow, type VaultManifest as PadVaultManifest, type VaultNode as PadVaultNode,
} from '../../widgets/vaultTypes';
import type { KnowledgeFolderState } from '../../widgets/vault/AddKnowledgeButton';

// Read the disk on their first visit (an AFFiNE scan, the rename plan): lazy.
const VaultSlugSection = lazyWithRetry(() => import('./VaultSlugSection'), { name: 'VaultSlugSection' });
// The card encoder (doc 160 §10.4): where a person looks for their memory. It
// draws nothing until nvidia-smi names a card, so a Mac sees the page as before.
const EmbedSpaceSection = lazyWithRetry(() => import('./EmbedSpaceSection'), { name: 'EmbedSpaceSection' });

const VAULT_TABS = ['vaults', 'import', 'maintenance'] as const;
type VaultTab = (typeof VAULT_TABS)[number];
const VAULT_TAB_KEY = 'mnemo:vaults_settings_tab';
const VAULT_TAB_ICON: Record<VaultTab, typeof Database> = { vaults: Database, import: Download, maintenance: Wrench };

/** Persisted set of folded group keys on the Settings Vaults page. */
const FOLDED_GROUPS_KEY = 'mnemo:settings-vaults-folded';

/** Stable display order for the per-type vault groups. */

/** Flattens the vault tree into a flat list of { id, name } for bulk operations. */
function flattenVaults(nodes: VaultTreeNodeData[]): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  const walk = (list: VaultTreeNodeData[]) => {
    for (const n of list) {
      out.push({ id: n.manifest.id, name: n.manifest.displayName });
      walk(n.children ?? []);
    }
  };
  walk(nodes);
  return out;
}

export default function VaultManager() {
  const { t } = useI18n();
  const [nodes,       setNodes]     = useState<VaultTreeNodeData[]>([]);
  // What main said about the knowledge folder, for the Knowledge family's empty line.
  const [knowledgeState, setKnowledgeState] = useState<KnowledgeFolderState | undefined>(undefined);
  const [selected,    setSelected]  = useState<VaultManifest | null>(null);
  const [loading,     setLoading]   = useState(true);
  /** Why the tree could not be read. Null when it could. */
  const [loadError,   setLoadError] = useState<string | null>(null);
  const [hasWorkspace,setHasWs]     = useState(false);
  const [creating,    setCreating]  = useState(false);
  const [rootPath,    setRootPath]  = useState<string | null>(null);

  // [F11] Watched-folders observability modal.
  const [watchPanelOpen, setWatchPanelOpen] = useState(false);

  const [tab, setTab] = useState<VaultTab>(() => readSettingsTab(VAULT_TAB_KEY, VAULT_TABS));
  /** The tabs that read the disk, once visited: mounted from then on. */
  const [visited, setVisited] = useState<Set<VaultTab>>(() => new Set([tab]));
  const showTab = (next: VaultTab) => {
    setTab(next);
    setVisited(prev => (prev.has(next) ? prev : new Set([...prev, next])));
  };
  const pickTab = (next: VaultTab) => { showTab(next); writeSettingsTab(VAULT_TAB_KEY, next); };

  // ── Tile-grid data (mirrors the Pad, one-shot instead of its pollers) ──────
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [memBytesById, setMemBytesById] = useState<Record<string, number>>({});
  const [spineStatsByVault, setSpineStatsByVault] = useState<Record<string, SpineStatRow[]>>({});
  const [appNames, setAppNames] = useState<Record<string, string>>({});
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  // Foldable groups (apps + one per vault type) — lets the user hide whole
  // families of vaults they are not working on. Persisted across sessions.
  const [foldedGroups, setFoldedGroups] = useState<Set<string>>(() => readFoldedGroups());
  const toggleGroup = useCallback((key: string) => {
    setFoldedGroups(prev => toggledFolds(prev, key));
  }, []);

  // ── Reveal a freshly created vault ────────────────────────────────────────
  // The same behaviour as the Pad, from the same hook: a vault created here
  // landed in one of seven families with nothing pointing at it either.
  /** The tile grid — where the reveal looks for the tile to point at. */
  const tileGridRef = useRef<HTMLDivElement | null>(null);
  const unfoldGroup = useCallback((key: string) => {
    setFoldedGroups(prev => unfoldedFolds(prev, key));
  }, []);
  const expandAncestors = useCallback((ids: string[]) => {
    setExpandedIds(prev => new Set([...prev, ...ids]));
  }, []);

  /** One-shot tile data: sizes, spine metrics, app product names. */
  const loadTileData = useCallback(
    (tree: VaultTreeNodeData[]) => readTileData(tree, { setMemBytesById, setAppNames, setSpineStatsByVault }),
    [],
  );

  // New vaults default to weight 100; mutes made in the Pad reach us live.
  useEffect(() => listenWeights(setWeights), []);

  /**
   * The attention: the Pad's own hook, so this page writes it the Pad's way.
   *
   * This page is the THIRD editor of the attention (the Pad and the chat's scope
   * pill are the other two). It used to keep a map of its own that started EMPTY
   * and was never read from disk (2026-11-14, audit VLT-06): every tile said
   * 100 % whatever was stored, and muting one vault wrote a map naming that
   * vault alone. `vault:setWeights` REPLACES the stored file, so every other
   * vault's attention was dropped and came back at 100 on the next start.
   * The hook reads the stored weights once, seeds every vault, and always
   * writes the whole map (through `publishAttention`).
   */
  const { handleWeightChange } = useVaultWeights({
    nodes: nodes as unknown as PadVaultNode[],
    weights,
    setWeights,
  });

  const toggleMute = useCallback((id: string) => {
    handleWeightChange(id, (weights[id] ?? 100) === 0 ? 100 : 0);
  }, [weights, handleWeightChange]);

  /** Attention slider inside the shared panel — the Pad had it, Settings did not. */
  const setWeight = handleWeightChange;

  const metricsFor = useCallback((m: VaultManifest) => tileMetricsOf(m, spineStatsByVault, t), [spineStatsByVault, t]);

  // Purge & rebuild-all state machine (full re-vectorization of every vault).
  const [rebuildPhase, setRebuildPhase] = useState<'idle' | 'confirm' | 'running' | 'done' | 'error'>('idle');
  const [rebuildStep,  setRebuildStep]  = useState({ current: 0, total: 0, vaultName: '', purged: 0 });
  /**
   * Memories with no source file queued for an in-place re-embed (doc 84 §22),
   * and whether a vault could not be asked: a missing count is not « none ».
   */
  const [reembed, setReembed] = useState({ queued: 0, unknown: false });
  const [rebuildError, setRebuildError] = useState<string | null>(null);

  /**
   * Reads the workspace, its config and the vault tree.
   *
   * The whole body used to sit outside any try/catch, and `setLoading(false)`
   * was the last statement of the happy path: one rejected call — a config file
   * that will not parse, a tree scan that hits a locked vault — and this page
   * span the ∞ loader for as long as it stayed open, with nothing said and no
   * way to retry. Rule 11: the error state is a state, not an accident.
   */
  const load = useCallback(
    () => readWorkspace({ setLoading, setLoadError, setHasWs, setRootPath, setNodes, setKnowledgeState }, loadTileData),
    [loadTileData],
  );

  const { revealVault, flashId } = useVaultReveal({
    nodes,
    containerRef: tileGridRef,
    foldedGroups,
    onUnfoldGroup: unfoldGroup,
    expandedIds,
    onExpandAncestors: expandAncestors,
  });

  // ── The list, or one vault's page (the Pad's model, 2026-11-14) ───────────
  /** The Pad's search by name, on the Pad's own matcher. */
  const [search, setSearch] = useState('');
  const searching = search.trim().length > 0;
  const filtered = useMemo(
    () => filterVaultNodes(nodes as unknown as PadVaultNode[], search, appNames),
    [nodes, search, appNames],
  );
  // While searching every family is open and the parents of a match are
  // unfolded; clearing the field gives back the person's own folds (as the Pad).
  const listExpandedIds = useMemo(
    () => (searching ? new Set([...expandedIds, ...filtered.expandIds]) : expandedIds),
    [searching, expandedIds, filtered],
  );
  const listFoldedGroups = useMemo(
    () => (searching ? new Set<string>() : foldedGroups),
    [searching, foldedGroups],
  );

  /** The open vault's page: it opens scrolled to its own top. */
  const vaultPageRef = useRef<HTMLDivElement | null>(null);
  /** The vault opened last: its tile is pointed at on the way back to the list. */
  const lastOpenedRef = useRef<string | null>(null);
  const selectedId = selected?.id ?? null;
  useEffect(() => { scrollPageTop(selectedId, lastOpenedRef, vaultPageRef); }, [selectedId]);

  /** Back to the list, on the tile of the vault just left. */
  const closeVault = useCallback(() => {
    setSelected(null);
    const last = lastOpenedRef.current;
    if (last) revealVault(last);
  }, [revealVault]);

  useEffect(() => { load(); }, [load]);

  // A vault deleted elsewhere (the Pad, an agent) while its page is open here:
  // the page would go on showing a vault that no longer exists.
  useEffect(() => { dropIfGone(selectedId, loading, nodes, setSelected); }, [nodes, loading, selectedId]);

  // A vault created or deleted in the Pad while this page is open.
  useEffect(() => onVaultTreeChanged(() => { load(); }), [load]);

  // Deep link from the Vaults widget's "manage this vault" signpost — once the
  // tree is loaded (and again if the event fires while we're already mounted),
  // consume the stashed vaultPath and open that vault's detail.
  useEffect(() => {
    const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const openLinked = () => {
      const link = peekSettingsDeepLink();
      // A tile of Settings › Connectors asks for the Import tab: served for
      // this visit, whatever tab was remembered (verification 2026-11-03: the
      // tile landed on Maintenance, the last tab visited).
      if (link?.page === 'vaults' && link.tab && !link.vaultPath && !link.rebuildAll) {
        consumeSettingsDeepLink();
        const wantedTab = VAULT_TABS.find(x => x === link.tab);
        if (wantedTab) showTab(wantedTab);
        return;
      }
      // The embedding-change warning, after a save: the rebuild's CONFIRMATION,
      // never the rebuild itself (it re-reads every vault, that click is the
      // person's). Consumed once the tree is read, even an empty one, so a
      // stale link does not reopen this dialog at every later visit.
      if (link?.page === 'vaults' && link.rebuildAll && !loading) {
        consumeSettingsDeepLink();
        if (nodes.length > 0) setRebuildPhase(p => (p === 'running' ? p : 'confirm'));
        return;
      }
      if (!link?.vaultPath || nodes.length === 0) return;
      const wanted = norm(link.vaultPath);
      let found: VaultManifest | null = null;
      (function walk(list: VaultTreeNodeData[]) {
        for (const n of list) {
          if (norm(n.manifest.absolutePath) === wanted) { found = n.manifest; return; }
          walk(n.children ?? []);
          if (found) return;
        }
      })(nodes);
      // Consume even when the vault is gone (deleted/renamed between the
      // signpost click and the tree load) — a stale link left pending would
      // hijack every later Settings open onto this page.
      consumeSettingsDeepLink();
      // The vault's panel lives on the Vaults tab: a link to it opens that tab.
      if (found) { setSelected(found); showTab('vaults'); }
    };
    openLinked();
    window.addEventListener(OPEN_SETTINGS_EVENT, openLinked);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, openLinked);
    // showTab only calls state setters.
  }, [nodes, loading]);

  // Refresh selected manifest after mutation
  async function refreshSelected(absolutePath: string) {
    const res = await window.mnemo.vault.getManifest(absolutePath) as { manifest: VaultManifest };
    if (res?.manifest) setSelected(res.manifest);
    await load();
  }

  /**
   * Purges and re-vectorizes EVERY declared vault from scratch, sequentially.
   * Each vault.rescan purges its chronicles and re-ingests all watched files,
   * re-classifying spine types — so a single embedding model drives the whole
   * index. Drives a stepper so the UI shows progress per vault.
   */
  async function rebuildAllMemory() {
    const vaults = flattenVaults(nodes);
    if (vaults.length === 0) { setRebuildPhase('idle'); return; }
    setRebuildError(null);
    setRebuildPhase('running');
    /*
      * A muted vault (attention 0) used to be SUSPENDED, and suspension refuses
      * ingestion — so this used to force every weight back to 100 before
      * rebuilding, or the re-vectorization failed silently.
      *
      * ⚠️ That workaround was a destructive one: "rebuild memory" quietly wiped
      * the attention the human had set, a solo included. The core stopped
      * suspending on weight 0 (vault-manager.setVaultWeights, 2026-08-29): a
      * muted vault stays mounted and keeps recording, so a rebuild reaches it
      * without touching the dial. Nothing to do here any more.
      */
    let purged = 0;
    let queued = 0;
    let unknown = false;
    setReembed({ queued: 0, unknown: false });
    try {
      for (let i = 0; i < vaults.length; i++) {
        const v = vaults[i];
        if (!v) continue;
        setRebuildStep({ current: i + 1, total: vaults.length, vaultName: v.name, purged });
        const res = await window.mnemo.vault.rescan(v.id);
        if (!res?.success) throw new Error(res?.error ?? v.name);
        purged += res.purgedChronicles ?? 0;
        if (typeof res.reembedQueued === 'number') queued += res.reembedQueued;
        else unknown = true;
        setReembed({ queued, unknown });
        setRebuildStep({ current: i + 1, total: vaults.length, vaultName: v.name, purged });
      }
      setRebuildPhase('done');
      await load();
    } catch (e) {
      setRebuildError(e instanceof Error ? e.message : String(e));
      setRebuildPhase('error');
    }
  }

  // The loader replaces the page on the FIRST read only. Every later reload (a
  // vault created, a folder linked, a tree event from the Pad) keeps the page
  // mounted: replacing it unmounted every open dialog, so the create dialog
  // lost its « attach a folder » step and came back as a blank form (seen
  // 2026-10-23). `rootPath` is set by the first read of a workspace and never
  // cleared, so it marks « read once ». No new hook: this page is often mounted.
  if (loading && rootPath === null) return <SettingsLoader />;

  if (loadError) return loadErrorView(t, loadError, load);

  // No workspace: the Pad's door that creates one, rather than a sentence that
  // said to restart the app (audit VLT-20). It reloads this page once done.
  if (!hasWorkspace) return (
    <div style={{ maxWidth: 520, margin: '40px auto', padding: '0 24px' }}>
      <VaultNoWorkspace onReady={() => { void load(); }} />
    </div>
  );

  const view: VaultsView = {
    t, selected, setSelected, nodes, search, setSearch, searching, filtered, tileGridRef, knowledgeState, weights,
    listExpandedIds, listFoldedGroups, memBytesById, metricsFor, appNames, toggleGroup, setExpandedIds, toggleMute, flashId,
    vaultPageRef, spineStatsByVault, closeVault, refreshSelected, load, setWeight, rebuildPhase, setRebuildPhase,
    rebuildAllMemory, rebuildStep, reembed, rebuildError,
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader
        title={t('vaultManager.title')}
        subtitle={<>
          {/* Every vault the list holds, sub-vaults included: it counted the
              top level only, under the word « roots » (audit VLT-04). */}
          {t('vaultManager.vaultRoots').replace('{count}', String(flattenVaults(nodes).length))}
          {rootPath && <span style={{ marginLeft: '8px', opacity: 0.5 }}>· {rootPath}</span>}
        </>}
        actions={<>
          <button
            onClick={() => setWatchPanelOpen(true)}
            title={t('watchedFolders.openTooltip')}
            style={{
              padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px',
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Radio size={12} /> {t('watchedFolders.open')}
          </button>
          <button style={btn(true)} onClick={() => setCreating(true)}>
            {t('vaultManager.addVault')}
          </button>
        </>}
      />

      <SettingsTabs
        tabs={VAULT_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="vaults"
        label={t('vaultManager.tab.label')}
        tabLabel={id => t(`vaultManager.tab.${id}`)}
        icons={VAULT_TAB_ICON}
      />

      <SettingsTabPanel idPrefix="vaults" id="vaults" active={tab === 'vaults'}>
      {/* Every block here spans the whole row of the tab's card grid. As a plain
          cell, the graphics-card card (EmbedSpaceSection, a machine with an
          NVIDIA card) made the grid open a second column and the vault block
          shrank to one cell: 441 px maximized (measured 2026-11-14). */}

      {/* The LIST. Kept mounted while a vault's page is open: its folds, its
          search and the tile pointed at on the way back keep their state. */}
      {vaultList(view)}

      {/* ONE vault's page, in place of the list, with its way back. */}
      {selected && vaultPage(view, selected)}
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="vaults" id="import" active={tab === 'import'}>
        <ImportDoorCards nodes={nodes} onLinked={() => { void load(); }} />
        {/* Notion and AFFiNE are set up in Settings › Connectors (2026-11-03),
            with every other notes system. A pointer stays HERE because this tab
            is where they were found first. */}
        <SettingsCard wide title={t('connectors.title')}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }} data-testid="vaults-notion-pointer">
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('connectors.pointer')}</span>
            <button type="button" onClick={() => openSettingsAt({ page: 'connectors' })}>{t('connectors.openPage')}</button>
          </div>
        </SettingsCard>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="vaults" id="maintenance" active={tab === 'maintenance'}>
        {/* Purge & rebuild every vault. The confirmation dialog says what it
            costs; this card only offers it, away from « New vault ». */}
        <SettingsCard title={t('vaultManager.rebuildAll')}>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>{t('vaultManager.rebuildAllTooltip')}</div>
          <button
            onClick={() => setRebuildPhase('confirm')}
            style={{
              alignSelf: 'flex-start',
              padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px',
              background: 'var(--accent-danger-bg)',
              border: '1px solid var(--accent-danger-border)',
              color: 'var(--accent-danger-text)',
            }}
          >
            ⟲ {t('vaultManager.rebuildAll')}
          </button>
        </SettingsCard>
        {/* Encryption at rest is armed in Backup › Security; this card says
            the state and the way there (audit SH-12). */}
        <SettingsCard title={t('vaultEncryption.title')}>
          {visited.has('maintenance') && <VaultEncryptionPointer />}
        </SettingsCard>
        <SettingsCard title={t('vaultSlug.title')}>
          {visited.has('maintenance') && (
            <ErrorBoundary fallbackLabel="VaultSlugSection" surface="settings:vaults:maintenance">
              <Suspense fallback={<SettingsLoader />}><VaultSlugSection /></Suspense>
            </ErrorBoundary>
          )}
        </SettingsCard>
      </SettingsTabPanel>

      {/* [F11] Watched-folders observability panel */}
      {watchPanelOpen && <WatchedFoldersPanel onClose={() => setWatchPanelOpen(false)} />}

      {/* Purge & rebuild-all memory — confirm → running (stepper) → done/error.
          PORTALED to body: on the canvas plane, a transformed ancestor turns
          `position: fixed` into plane-relative placement (see CreateVaultModal).
          AnimatePresence rides INSIDE the portal so exit animations survive. */}
      {rebuildOverlay(view)}

      {/* Create root vault modal */}
      {creating && rootPath && (
        <CreateVaultModal
          parentDir={rootPath}
          parentId={null}
          onCreated={(vaultId) => {
            setCreating(false);
            load();
            // Seven families and a long list here too — point at the new one.
            if (vaultId) revealVault(vaultId);
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** Everything the list, the page and the rebuild dialog read. */
interface VaultsView {
  t: Translate;
  selected: VaultManifest | null; setSelected: (v: VaultManifest | null) => void;
  nodes: VaultTreeNodeData[]; search: string; setSearch: (v: string) => void; searching: boolean;
  filtered: ReturnType<typeof filterVaultNodes>; tileGridRef: MutableRefObject<HTMLDivElement | null>;
  knowledgeState: KnowledgeFolderState | undefined; weights: Record<string, number>;
  listExpandedIds: Set<string>; listFoldedGroups: Set<string>; memBytesById: Record<string, number>;
  metricsFor: (m: VaultManifest) => ReturnType<typeof tileMetricsOf>; appNames: Record<string, string>;
  toggleGroup: (key: string) => void; setExpandedIds: Dispatch<SetStateAction<Set<string>>>;
  toggleMute: (id: string) => void; flashId: ReturnType<typeof useVaultReveal>['flashId'];
  vaultPageRef: MutableRefObject<HTMLDivElement | null>; spineStatsByVault: Record<string, SpineStatRow[]>;
  closeVault: () => void; refreshSelected: (absolutePath: string) => Promise<void>; load: () => Promise<void>;
  setWeight: ReturnType<typeof useVaultWeights>['handleWeightChange'];
  rebuildPhase: 'idle' | 'confirm' | 'running' | 'done' | 'error';
  setRebuildPhase: Dispatch<SetStateAction<'idle' | 'confirm' | 'running' | 'done' | 'error'>>;
  rebuildAllMemory: () => Promise<void>;
  rebuildStep: { current: number; total: number; vaultName: string; purged: number };
  reembed: { queued: number; unknown: boolean }; rebuildError: string | null;
}

/** The folds stored across sessions; an unreadable value is no fold. */
function readFoldedGroups(): Set<string> {
  try {
    const raw = localStorage.getItem(FOLDED_GROUPS_KEY);
    return new Set(raw ? JSON.parse(raw) as string[] : []);
  } catch { return new Set(); }
}

/** One group folded or unfolded, the set stored. */
function toggledFolds(prev: Set<string>, key: string): Set<string> {
  const next = new Set(prev);
  if (next.has(key)) next.delete(key); else next.add(key);
  try { localStorage.setItem(FOLDED_GROUPS_KEY, JSON.stringify([...next])); } catch { /* ignore */ }
  return next;
}

/** One group unfolded (the reveal), the set stored; unchanged when it was open. */
function unfoldedFolds(prev: Set<string>, key: string): Set<string> {
  if (!prev.has(key)) return prev;
  const next = new Set(prev);
  next.delete(key);
  try { localStorage.setItem(FOLDED_GROUPS_KEY, JSON.stringify([...next])); } catch { /* ignore */ }
  return next;
}

/** What the tile data sets. */
interface TileSink {
  setMemBytesById: (v: Record<string, number>) => void;
  setAppNames: (v: Record<string, string>) => void;
  setSpineStatsByVault: (v: Record<string, SpineStatRow[]>) => void;
}

/** One-shot tile data: sizes, spine metrics, app product names. */
async function readTileData(tree: VaultTreeNodeData[], d: TileSink): Promise<void> {
  const { setMemBytesById, setAppNames, setSpineStatsByVault } = d;
  const manifests: VaultManifest[] = [];
  (function walk(list: VaultTreeNodeData[]) {
    for (const n of list) { manifests.push(n.manifest); walk(n.children ?? []); }
  })(tree);

  window.mnemo.vault.memoryStats().then(res => {
    if (!res?.success || !res.stats) return;
    const byId: Record<string, number> = {};
    for (const s of res.stats) byId[s.vaultId] = s.estimatedBytes;
    setMemBytesById(byId);
  }).catch(err => console.warn('[VaultManager] memoryStats failed:', err));

  if (manifests.some(m => m.appSandbox || m.knowledgePack)) {
    window.mnemo.plugins.getInstalled().then(res => {
      if (!res?.success || !res.plugins) return;
      const names: Record<string, string> = {};
      for (const p of res.plugins) {
        const declared = p.manifest?.displayName;
        if (typeof declared === 'string' && declared.trim()) names[p.id] = declared.trim();
      }
      setAppNames(names);
    }).catch(err => console.warn('[VaultManager] plugin names failed:', err));
  }

  // Failures leave the entry ABSENT → the tile shows "…", never a fake 0.
  Promise.all(manifests.map(async m => {
    try {
      const res = await window.mnemo.vault.spineStats(m.absolutePath);
      return res?.success ? ([m.id, res.stats ?? []] as const) : null;
    } catch { return null; }
  })).then(entries => {
    const ok = entries.filter((e): e is NonNullable<typeof e> => e !== null);
    if (ok.length > 0) setSpineStatsByVault(Object.fromEntries(ok));
  });
}

/** New vaults default to weight 100; mutes made in the Pad reach us live. Returns the cleanup. */
function listenWeights(setWeights: Dispatch<SetStateAction<Record<string, number>>>): () => void {
  const onWeightsChanged = (e: Event) => {
    const detail = (e as CustomEvent).detail as { byId?: Record<string, number> } | undefined;
    if (detail?.byId) setWeights(prev => ({ ...prev, ...detail.byId }));
  };
  window.addEventListener('mnemo:vaultWeightsChanged', onWeightsChanged);
  return () => window.removeEventListener('mnemo:vaultWeightsChanged', onWeightsChanged);
}

/** A tile's metrics: the app's declared ones, or the chronicle count. */
function tileMetricsOf(m: VaultManifest, spineStatsByVault: Record<string, SpineStatRow[]>, t: Translate) {
  const stats = spineStatsByVault[m.id];
  const pad = m as unknown as PadVaultManifest;
  if (pad.appSandbox?.tile?.metrics?.length) return resolveTileMetrics(pad, stats);
  return [{ label: t('vaultWidget.chronicles'), value: chronicleTotal(stats) }];
}

/** What one read of the workspace sets. */
interface WorkspaceSink {
  setLoading: (v: boolean) => void;
  setLoadError: (v: string | null) => void;
  setHasWs: (v: boolean) => void;
  setRootPath: (v: string | null) => void;
  setNodes: (v: VaultTreeNodeData[]) => void;
  setKnowledgeState: (v: KnowledgeFolderState | undefined) => void;
}

/** Reads the workspace, its config and the vault tree; a failure is a state. */
async function readWorkspace(d: WorkspaceSink, loadTileData: (tree: VaultTreeNodeData[]) => Promise<void>): Promise<void> {
  const { setLoading, setLoadError, setHasWs, setRootPath, setNodes, setKnowledgeState } = d;
  setLoading(true);
  setLoadError(null);
  try {
    const [wsRes, cfgRes] = await Promise.all([
      window.mnemo.vault.hasWorkspace() as Promise<boolean>,
      window.mnemo.vault.getConfig() as Promise<{ rootPath?: string; [key: string]: unknown } | null>,
    ]);
    setHasWs(!!wsRes);
    if (cfgRes?.rootPath) setRootPath(cfgRes.rootPath);

    if (wsRes) {
      // Memory Packs too: Settings lists them in their own family.
      const tree = await window.mnemo.vault.scanTree({ withKnowledge: true }) as { nodes: VaultTreeNodeData[]; knowledge?: KnowledgeFolderState };
      setNodes(tree?.nodes ?? []);
      setKnowledgeState(tree?.knowledge);
      loadTileData(tree?.nodes ?? []);
    }
  } catch (err) {
    console.error('[VaultManager] could not read the vault tree:', err);
    setLoadError(err instanceof Error ? err.message : String(err));
  } finally {
    setLoading(false);
  }
}

/** The vault just opened is remembered, and its page opens at its own top. */
function scrollPageTop(
  selectedId: string | null,
  lastOpenedRef: MutableRefObject<string | null>,
  vaultPageRef: MutableRefObject<HTMLDivElement | null>,
): void {
  if (!selectedId) return;
  lastOpenedRef.current = selectedId;
  // The list may have been scrolled far down when the tile was clicked: the
  // page replaces it and must show its header, not the middle of a section.
  const page = vaultPageRef.current;
  const scroller = page ? scrollParentOf(page) : null;
  scroller?.scrollTo({ top: 0 });
}

/** A vault deleted elsewhere while its page is open: back to the list. */
function dropIfGone(
  selectedId: string | null,
  loading: boolean,
  nodes: VaultTreeNodeData[],
  setSelected: (v: VaultManifest | null) => void,
): void {
  if (!selectedId || loading) return;
  const has = (list: VaultTreeNodeData[]): boolean =>
    list.some(n => n.manifest.id === selectedId || has(n.children ?? []));
  if (!has(nodes)) setSelected(null);
}

/** The tree could not be read: said, with a retry. */
function loadErrorView(t: Translate, loadError: string, load: () => Promise<void>): JSX.Element {
  return (
    <div data-testid="vaults-load-error" style={{ textAlign: 'center', padding: '60px 24px' }}>
      <div style={{ marginBottom: '16px', color: 'var(--text-muted)' }}><Database size={34} strokeWidth={1} /></div>
      <p style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '4px' }}>
        {t('common.loadFailed')}
      </p>
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '16px' }}>{loadError}</p>
      <button
        onClick={() => { void load(); }}
        style={{
          padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
        }}
      >
        {t('common.retry')}
      </button>
    </div>
  );
}

/** The LIST: the search and the tile pad. Kept mounted while a vault's page is open. */
function vaultList(view: VaultsView): JSX.Element {
  const { t, selected, setSelected, nodes, search, setSearch, searching, filtered, tileGridRef, knowledgeState, weights, listExpandedIds, listFoldedGroups, memBytesById, metricsFor, appNames, toggleGroup, setExpandedIds, toggleMute, flashId } = view;
  return (
    <div
      data-testid="vaults-list"
      style={{ gridColumn: '1 / -1', display: selected ? 'none' : 'flex', flexDirection: 'column', gap: 16 }}
    >
      {nodes.length > 0 && (
        <div style={{ position: 'relative' }}>
          <Search size={14} aria-hidden style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            // Text + searchbox role: type="search" adds Chromium's own clear
            // button over the one drawn here.
            type="text"
            role="searchbox"
            enterKeyHint="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') setSearch(''); }}
            placeholder={t('vaultWidget.searchPlaceholder')}
            aria-label={t('vaultWidget.searchPlaceholder')}
            style={{
              width: '100%', boxSizing: 'border-box', padding: '9px 34px 9px 32px',
              borderRadius: 8, fontSize: 13, outline: 'none',
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          {searching && (
            <button
              type="button"
              onClick={() => setSearch('')}
              title={t('vaultWidget.searchClear')}
              aria-label={t('vaultWidget.searchClear')}
              style={{
                position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)',
                width: 24, height: 24, padding: 0, borderRadius: 6, border: 'none',
                background: 'transparent', cursor: 'pointer', color: 'var(--text-secondary)',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }}
            ><X size={14} aria-hidden /></button>
          )}
        </div>
      )}

      {/* Tile pad, full width: the Pad's tiles; a click opens that vault's page */}
      <div ref={tileGridRef} style={{ ...card, padding: '12px' }}>
        {nodes.length === 0 ? (
          <div style={{ padding: '20px', textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)' }}>
            {t('vaultManager.noVaultFound')}
          </div>
        ) : searching && filtered.matchCount === 0 ? (
          <div data-testid="vaults-search-empty" style={{ padding: '14px 4px', fontSize: '13px', color: 'var(--text-muted)' }}>
            {t('vaultWidget.searchNoMatch', { query: search.trim() })}
          </div>
        ) : (
          <VaultManagerGroups
            knowledgeState={knowledgeState}
            nodes={filtered.nodes as unknown as VaultTreeNodeData[]}
            weights={weights}
            expandedIds={listExpandedIds}
            foldedGroups={listFoldedGroups}
            hideEmptyGroups={searching}
            selected={selected}
            memBytesById={memBytesById}
            metricsFor={metricsFor}
            appNames={appNames}
            onToggleGroup={toggleGroup}
            onToggleExpand={(id) => setExpandedIds(prev => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id); else next.add(id);
              return next;
            })}
            onToggleMute={toggleMute}
            onSelect={setSelected}
            flashId={flashId}
            t={t}
          />
        )}
      </div>

      <ErrorBoundary fallbackLabel="EmbedSpaceSection" surface="settings:vaults:embed-space">
        <Suspense fallback={null}><EmbedSpaceSection hideWithoutCard /></Suspense>
      </ErrorBoundary>
    </div>
  );
}

/** ONE vault's page, in place of the list, with its way back. */
function vaultPage(view: VaultsView, selected: VaultManifest): JSX.Element {
  const { setSelected, nodes, weights, memBytesById, metricsFor, appNames, vaultPageRef, spineStatsByVault, closeVault, refreshSelected, load, setWeight } = view;
  return (
    <motion.div
      key={selected.id}
      ref={vaultPageRef}
      data-testid="vault-page"
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}
      style={{ gridColumn: '1 / -1', minWidth: 0 }}
    >
      <VaultDetail
        vault={selected}
        weight={weights[selected.id] ?? 100}
        memBytes={memBytesById[selected.id]}
        tileMetrics={metricsFor(selected)}
        spineStats={spineStatsByVault[selected.id]}
        appNames={appNames}
        onBack={closeVault}
        descendants={descendantsOf(nodes, selected.id, m => vaultLabel(m as unknown as PadVaultManifest, appNames))}
        onUpdate={() => refreshSelected(selected.absolutePath)}
        onDeleted={() => { setSelected(null); load(); }}
        onWeightChange={setWeight}
      />
    </motion.div>
  );
}

/** Purge & rebuild-all memory — confirm → running (stepper) → done/error, portaled to body. */
function rebuildOverlay(view: VaultsView): JSX.Element {
  const { t, nodes, rebuildPhase, setRebuildPhase, rebuildAllMemory, rebuildStep, reembed, rebuildError } = view;
  return createPortal(<AnimatePresence>
    {rebuildPhase !== 'idle' && (
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={() => { if (rebuildPhase !== 'running') setRebuildPhase('idle'); }}
        style={{
          position: 'fixed', inset: 0, zIndex: 10000, display: 'flex',
          alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)',
        }}
      >
        <motion.div
          initial={{ scale: 0.94, y: 8 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.94, y: 8 }}
          onClick={e => e.stopPropagation()}
          role="alertdialog" aria-modal="true"
          style={{
            width: 'min(460px, 92vw)', padding: '24px', borderRadius: '14px',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
            boxShadow: '0 12px 48px rgba(0,0,0,0.45)', display: 'flex', flexDirection: 'column', gap: '16px',
          }}
        >
          {rebuildPhase === 'confirm' && (
            <>
              <h3 style={{ margin: 0, fontSize: '15px', color: 'var(--text-primary)' }}>
                ⟲ {t('vaultManager.rebuildAllTitle')}
              </h3>
              <p style={{ margin: 0, fontSize: '12.5px', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
                {t('vaultManager.rebuildAllWarn').replace('{count}', String(flattenVaults(nodes).length))}
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button onClick={() => setRebuildPhase('idle')} style={{
                  padding: '8px 16px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
                  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
                }}>{t('vaultManager.rebuildCancel')}</button>
                <button onClick={rebuildAllMemory} style={{
                  padding: '8px 16px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer', fontWeight: 600,
                  background: 'var(--accent-danger-bg, rgba(220,80,80,0.12))',
                  border: '1px solid var(--accent-danger-border, rgba(220,80,80,0.4))',
                  color: 'var(--accent-danger-text, hsla(0,70%,68%,1))',
                }}>{t('vaultManager.rebuildAllConfirm')}</button>
              </div>
            </>
          )}

          {rebuildPhase === 'running' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <InfinityLoader size={44} />
                <h3 style={{ margin: 0, fontSize: '15px', color: 'var(--text-primary)' }}>
                  {t('vaultManager.rebuildRunning')}
                </h3>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                {t('vaultManager.rebuildStep')
                  .replace('{current}', String(rebuildStep.current))
                  .replace('{total}', String(rebuildStep.total))
                  .replace('{name}', rebuildStep.vaultName)}
              </div>
              {/* Progress bar */}
              <div style={{ height: '6px', borderRadius: '3px', background: 'var(--bg-void, rgba(0,0,0,0.25))', overflow: 'hidden' }}>
                <motion.div
                  animate={{ width: `${rebuildStep.total ? (rebuildStep.current / rebuildStep.total) * 100 : 0}%` }}
                  transition={{ duration: 0.3 }}
                  style={{ height: '100%', background: 'var(--accent)' }}
                />
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                {t('vaultManager.rebuildPurged').replace('{count}', String(rebuildStep.purged))}
              </div>
            </>
          )}

          {rebuildPhase === 'done' && (
            <>
              <h3 style={{ margin: 0, fontSize: '15px', color: 'var(--accent-success-text, #10b981)', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <CheckCircle2 size={15} /> {t('vaultManager.rebuildDone')
                  .replace('{count}', String(rebuildStep.purged))
                  .replace('{vaults}', String(rebuildStep.total))}
              </h3>
              {reembed.queued > 0 && (
                <p data-testid="rebuild-reembedding" style={{ margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                  {t('vaultManager.rebuildReembedding').replace('{count}', String(reembed.queued))}
                </p>
              )}
              {reembed.unknown && (
                <p data-testid="rebuild-reembed-unknown" style={{ margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--accent-warning-text)' }}>
                  {t('vaultManager.rebuildReembedUnknown')}
                </p>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button onClick={() => setRebuildPhase('idle')} style={{
                  padding: '8px 16px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
                  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
                }}>{t('vaultManager.rebuildClose')}</button>
              </div>
            </>
          )}

          {rebuildPhase === 'error' && (
            <>
              <h3 style={{ margin: 0, fontSize: '15px', color: 'var(--accent-danger-text, hsla(0,70%,68%,1))', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <XCircle size={15} style={{ flexShrink: 0 }} /> {t('vaultManager.rebuildErr').replace('{error}', rebuildError ?? '')}
              </h3>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button onClick={() => setRebuildPhase('idle')} style={{
                  padding: '8px 16px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
                  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
                }}>{t('vaultManager.rebuildClose')}</button>
              </div>
            </>
          )}
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>, document.body);
}
