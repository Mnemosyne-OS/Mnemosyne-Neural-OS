// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultWidget — Canvas widget displaying the vaults as a pad of square
 * tiles. Click a tile → slide-over settings panel; tiles with sub-vaults
 * carry a count chip that unfolds a tinted children band in place.
 * [VAULT-V3][CANVAS]
 */
import { motion, AnimatePresence } from 'framer-motion';
import { useState, useEffect, useCallback, useMemo, useRef, type ComponentProps, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from 'react';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import { useDocWatch } from '../../hooks/useDocWatch';
import { useVaultPadTelemetry, normalizePath } from '../../hooks/useVaultPadTelemetry';
import { useI18n } from '../../i18n/useI18n';
import { vaultRootErrorKey } from '../settings/pages/notionToMemory';
import { onVaultTreeChanged } from '../../lib/vaultEvents';
import { OPEN_VAULT_EVENT, peekVaultDeepLink, consumeVaultDeepLink, sameVaultPath } from '../../lib/vaultDeepLink';
import WidgetShell from './WidgetShell';
import InfinityLoader from '../shell/InfinityLoader';
import VaultRamFooter from './vault/VaultRamFooter';
import { useVaultWeights } from './vault/useVaultWeights';
import VaultPadGroups from './vault/VaultPadGroups';
import { useVaultReveal } from './vault/useVaultReveal';
import VaultNoWorkspace from './vault/VaultNoWorkspace';
import CreateVaultMini from './CreateVaultMini';
import VaultFar from './vault/VaultFar';
import { filterVaultNodes } from './vault/filterVaultNodes';
import VaultSearchField from './vault/VaultSearchField';
import type { VaultFarItem } from './vault/vaultFarModel';
import { useFarView } from '../../hooks/useFarView';
import { APP_SANDBOX_TINT, vaultAccent } from './vaultTileUtils';
// ONE panel, two hosts (components/vault/VaultPanel): the Pad mounts it as a
// slide-over, Settings › Vaults in its right column. It used to be two components
// with two different feature sets — see that module's header.
import VaultPanel from '../vault/VaultPanel';
import { descendantsOf, type PanelVaultManifest } from '../vault/vaultPanelTypes';
import { launchAppById } from './launchApp';
import { explainPluginError, LAUNCH_ACTION_KEYS } from './mnemohub/pluginErrors';
import {
  resolveTileMetrics,
  chronicleTotal,
  vaultLabel,
  isKnowledgePack,
  type VaultNode,
  type VaultManifest,
} from './vaultTypes';
import type { KnowledgeFolderState } from './vault/AddKnowledgeButton';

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

/** Persisted Pad density preference — '1' = mini tiles. */
const MINI_PAD_KEY = 'mnemo:vaultpad_mini';

/** Persisted set of folded family groups on the Pad. */
const PAD_FOLDED_KEY = 'mnemo:vaultpad_folded';

/** Stable display order for the per-type groups (mirrors Settings → Vaults). */

/**
 * One header action of the Pad.
 *
 * The header used to be five bare glyphs painted `--text-muted` on a dark bar —
 * legible only once you knew they were there, and with a hit target the size of
 * the glyph itself. Reported as "make the buttons easier to see, and the + more
 * visible".
 *
 * So: a real 24px target, a resting colour that is actually readable
 * (`--text-secondary`), a hover wash that says "this is a control", and one
 * `primary` variant carrying the accent wash + inset ring the panel already uses
 * for its principal action (doc 59). Exactly one action per surface earns that —
 * here, adding a vault.
 */
function HeaderAction({
  onClick, title, children, primary = false, active = false,
}: {
  onClick: () => void;
  title: string;
  children: ReactNode;
  /** The one action this header exists for — accent wash + ring. */
  primary?: boolean;
  /** A toggle currently ON — accent colour, no wash. */
  active?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const accent = 'var(--accent-violet, #7c4dff)';

  const background = primary
    ? `color-mix(in srgb, ${accent} ${hovered ? '26%' : '16%'}, transparent)`
    : hovered ? 'var(--bg-surface-hover)' : 'transparent';

  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        width: 24, height: 24, padding: 0, borderRadius: 7,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer', border: 'none', background,
        boxShadow: primary
          ? `inset 0 0 0 1px color-mix(in srgb, ${accent} ${hovered ? '70%' : '45%'}, transparent)`
          : 'none',
        color: primary || active
          ? accent
          : hovered ? 'var(--text-primary)' : 'var(--text-secondary)',
        transition: 'background 140ms, box-shadow 140ms, color 140ms',
      }}
    >
      {children}
    </button>
  );
}

export default function VaultWidget(props: Props) {
  const { t } = useI18n();
  const [nodes,    setNodes]    = useState<VaultNode[]>([]);
  // What main said about the knowledge folder, for the Knowledge family's empty line.
  const [knowledgeState, setKnowledgeState] = useState<KnowledgeFolderState | undefined>(undefined);
  const [selected, setSelected] = useState<VaultManifest | null>(null);
  const [loading,  setLoading]  = useState(true);
  /**
   * The workspace could not be READ — the third state the Pad never had.
   *
   * 🚨 `vault:scanTree` answers `{ success:false, error, nodes: [] }` when
   * `readdirSync` throws on the vault root (a permission change, a network or
   * cloud-synced folder that went away). The Pad only ever read `nodes`, so
   * that failure arrived as an empty list and the widget drew its FIRST-RUN
   * screen: "you have no vaults yet, here is what one is". Someone whose
   * memory is merely unreachable was told it does not exist, and invited to
   * start over. Nothing threw, nothing logged, nothing to retry.
   */
  const [scanError, setScanError] = useState<string | null>(null);
  const [hasWs,    setHasWs]    = useState(false);
  const [rootPath, setRootPath] = useState<string | null>(null);
  // vaultId → weight (0–100). 0 = muted, 100 = full attention.
  const [weights,  setWeights]  = useState<Record<string, number>>({});
  /** appId → the name the app declares in its manifest (what MnemoHub shows). */
  const [appNames, setAppNames] = useState<Record<string, string>>({});
  /** Pad density: mini shrinks the tiles to icon+name+count rows. */
  const [miniPad, setMiniPad] = useState<boolean>(() => {
    try { return localStorage.getItem(MINI_PAD_KEY) === '1'; } catch { return false; }
  });
  /** Folded family groups (apps / per vault type) — persisted. */
  const [foldedGroups, setFoldedGroups] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(PAD_FOLDED_KEY);
      return new Set(raw ? JSON.parse(raw) as string[] : []);
    } catch { return new Set(); }
  });
  const toggleGroup = useCallback(function toggleGroupImpl(key: string) {
    setFoldedGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      try { localStorage.setItem(PAD_FOLDED_KEY, JSON.stringify([...next])); } catch { /* ignore */ }
      return next;
    });
  }, []);
  /** Transient banner for a failed app launch — the double-click has no other voice. */
  const [launchError, setLaunchError] = useState<string | null>(null);

  /** Global DocWatch (all vaults) for the footer status */
  const { lastEvent: dwLast, isActive: dwActive } = useDocWatch({ maxEvents: 12 });

  // { parentDir, parentId } when modal is open
  const [creating, setCreating] = useState<{ parentDir: string; parentId: string | null } | null>(null);

  /** Vault ids whose children band is unfolded in the pad */
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  /** Search by name. Not persisted: a filter left on next session hides vaults. */
  const [search, setSearch] = useState('');

  /** The pad's tile area — where a reveal looks for the tile it must point at. */
  const bodyRef = useRef<HTMLDivElement | null>(null);

  // ── Load ─────────────────────────────────────────────────────────────────────
  const load = useCallback(async function loadImpl() {
    setLoading(true);
    setScanError(null);
    let has: unknown;
    try {
      has = await window.mnemo.vault.hasWorkspace();
    } catch (err) {
      // Without this the whole function rejected: `setLoading(false)` never
      // ran and the Pad span its loader for the rest of the session.
      console.error('[VaultPad] could not ask for the workspace:', err);
      setScanError(err instanceof Error ? err.message : String(err));
      setLoading(false);
      return;
    }
    setHasWs(!!has);
    if (has) {
      const cfg  = await window.mnemo.vault.getConfig().catch((err: unknown) => {
        // The root path only feeds the "+ vault" buttons; losing it must not
        // cost the tree below.
        console.warn('[VaultPad] vault config unreadable:', err);
        return null;
      });
      if (cfg?.rootPath) setRootPath(cfg.rootPath);
      let tree: { success?: boolean; error?: string; nodes?: unknown[]; knowledge?: KnowledgeFolderState } | null = null;
      try {
        // Memory Packs too: this pad shows them in their own family.
        tree = await window.mnemo.vault.scanTree({ withKnowledge: true });
      } catch (err) {
        console.error('[VaultPad] scanTree threw:', err);
        setScanError(err instanceof Error ? err.message : String(err));
        setLoading(false);
        return;
      }
      // 🚨 `success:false` rides WITH `nodes: []`. Reading the list and
      // ignoring the verdict is what turned an unreadable vault root into the
      // first-run screen.
      if (tree?.success === false) {
        console.error('[VaultPad] scanTree refused:', tree.error);
        setScanError(tree.error ?? 'scanTree failed');
        setLoading(false);
        return;
      }
      const freshNodes = (tree?.nodes ?? []) as VaultNode[];
      setNodes(freshNodes);
      setKnowledgeState(tree?.knowledge);

      // Collect the app-sandbox vaults, to resolve their product names below.
      const appManifests: VaultManifest[] = [];
      (function collect(list: VaultNode[]) {
        for (const n of list) {
          // A pack is labelled with its app's name too (« MnemoLaw · CO »).
          if (n.manifest.appSandbox || isKnowledgePack(n.manifest)) appManifests.push(n.manifest);
          collect(n.children);
        }
      })(freshNodes);
      if (appManifests.length > 0) {
        // Real product names for the app tiles: what each app declares in its
        // mnemo-plugin.json, i.e. the name already shown in MnemoHub. Best-effort
        // — a tile falls back to the title-cased appId slug when the app is
        // uninstalled, because the tile must outlive the app (doc 58 §4).
        try {
          const res = await window.mnemo.plugins.getInstalled();
          if (res?.success && res.plugins) {
            const names: Record<string, string> = {};
            for (const p of res.plugins) {
              const declared = p.manifest?.displayName;
              if (typeof declared === 'string' && declared.trim()) names[p.id] = declared.trim();
            }
            setAppNames(names);
          }
        } catch (err) {
          console.warn('[VaultPad] could not read plugin display names:', err);
        }
      }

      // Re-sync selected with fresh data
      setSelected(prev => {
        if (!prev) return null;
        const prevId = prev.id; // capture for TS narrowing in nested fn
        function findManifest(list: VaultNode[]): VaultManifest | null {
          for (const n of list) {
            if (n.manifest.id === prevId) return n.manifest;
            const found = findManifest(n.children);
            if (found) return found;
          }
          return null;
        }
        return findManifest(freshNodes) ?? prev;
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Listen to weight changes from other widgets (like ChatWidget toggling vaults)
  useEffect(() => {
    const handleWeightsChanged = (e: Event) => {
      const detail = (e as CustomEvent).detail as { byId?: Record<string, number> } | undefined;
      if (detail?.byId) {
        const byId = detail.byId;
        setWeights(prev => {
          let changed = false;
          for (const [k, v] of Object.entries(byId)) {
            if (prev[k] !== v) {
              changed = true;
              break;
            }
          }
          if (!changed) return prev;
          return { ...prev, ...byId };
        });
      }
    };
    window.addEventListener('mnemo:vaultWeightsChanged', handleWeightsChanged);
    return () => window.removeEventListener('mnemo:vaultWeightsChanged', handleWeightsChanged);
  }, []);

  // A vault created or deleted from another surface (Settings manager) — reload
  // the tree rather than wait for the Pad to be reopened.
  useEffect(() => onVaultTreeChanged(() => { load(); }), [load]);

  // Deep link (lib/vaultDeepLink): open the panel on the vault the sender
  // named — once the tree is loaded, and again if the event fires while we are
  // mounted. Consumed found or not: a stale link must not hijack a later open.
  useEffect(() => {
    const openLinked = () => {
      const link = peekVaultDeepLink();
      if (!link || nodes.length === 0) return;
      let found: VaultManifest | null = null;
      (function walk(list: VaultNode[]) {
        for (const n of list) {
          if (sameVaultPath(n.manifest.absolutePath, link.vaultPath)) { found = n.manifest; return; }
          walk(n.children);
          if (found) return;
        }
      })(nodes);
      consumeVaultDeepLink();
      if (found) setSelected(found);
    };
    openLinked();
    window.addEventListener(OPEN_VAULT_EVENT, openLinked);
    return () => window.removeEventListener(OPEN_VAULT_EVENT, openLinked);
  }, [nodes]);

  const allManifests = useMemo(() => {
    const out: VaultManifest[] = [];
    (function collect(list: VaultNode[]) {
      for (const n of list) { out.push(n.manifest); collect(n.children); }
    })(nodes);
    return out;
  }, [nodes]);

  // The Pad's live numbers — RAM, per-vault footprint, spine stats. Three polls
  // on three different cadences, none of which the Pad's interaction state has
  // any business sharing a file with (hooks/useVaultPadTelemetry.ts).
  const { ram, vaultMemStats, spineStatsByVault } = useVaultPadTelemetry(allManifests, dwActive);



  // ── New-vault watcher ────────────────────────────────────────────────────
  // The vault LIST only comes from scanTree(), which load() runs at mount. So a
  // vault created while the Pad is open — launching an app provisions its
  // sandbox (doc 58 §5) — stayed invisible until a manual refresh. Poll for a
  // change in the id set and re-load only then: the common path costs one
  // scanTree and no re-render.
  useEffect(function watchForNewVaults() {
    const idsOf = (list: VaultNode[]): string[] =>
      list.flatMap(n => [n.manifest.id, ...idsOf(n.children)]);
    const known = idsOf(nodes).sort().join('|');

    let cancelled = false;
    const id = setInterval(async () => {
      try {
        const tree = await window.mnemo.vault.scanTree({ withKnowledge: true });
        if (cancelled) return;
        const fresh = idsOf((tree?.nodes ?? []) as VaultNode[]).sort().join('|');
        if (fresh !== known) load();
      } catch (err) {
        console.warn('[VaultPad] vault-set poll failed:', err);
      }
    }, 8000);
    return () => { cancelled = true; clearInterval(id); };
  }, [nodes, load]);

  // The attention the human gave each vault, and the broadcast that keeps every
  // surface reading the same numbers (useVaultWeights).
  const { handleWeightChange, soloVault, muteAll, resetAll, activeCount, totalCount } =
    useVaultWeights({ nodes, weights, setWeights });

  // ── Pad rendering ─────────────────────────────────────────────────────────────
  const toggleExpand = useCallback((id: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  // Both hosts point at a freshly created vault the same way (useVaultReveal):
  // unfold its family, scroll it to the middle, and blink it only when the
  // scroll would move nothing.
  const unfoldGroup = useCallback(function unfoldGroupImpl(key: string) {
    setFoldedGroups(prev => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      try { localStorage.setItem(PAD_FOLDED_KEY, JSON.stringify([...next])); } catch { /* ignore */ }
      return next;
    });
  }, []);
  const expandAncestors = useCallback((ids: string[]) => {
    setExpandedIds(prev => new Set([...prev, ...ids]));
  }, []);
  const { revealVault, flashId } = useVaultReveal({
    nodes,
    containerRef: bodyRef,
    foldedGroups,
    onUnfoldGroup: unfoldGroup,
    expandedIds,
    onExpandAncestors: expandAncestors,
  });

  // While searching, the Pad shows the matches with every family open and the
  // parents leading to a match unfolded; clearing the field gives back the
  // folds the human had set, untouched.
  const searching = search.trim().length > 0;
  const filtered = useMemo(() => filterVaultNodes(nodes, search, appNames), [nodes, search, appNames]);
  const padExpandedIds = useMemo(
    () => (searching ? new Set([...expandedIds, ...filtered.expandIds]) : expandedIds),
    [searching, expandedIds, filtered],
  );
  const padFoldedGroups = useMemo(() => (searching ? new Set<string>() : foldedGroups), [searching, foldedGroups]);

  const toggleMute = useCallback(function toggleMuteImpl(id: string) {
    handleWeightChange(id, (weights[id] ?? 100) === 0 ? 100 : 0);
  }, [weights, handleWeightChange]);

  /**
   * Metrics shown on a tile/panel: an app's declared ones when it ships a tile
   * descriptor, else the vault's total chronicle count. Human vaults get that
   * count too — a vault whose only readout was a byte size said nothing about
   * how much memory it actually holds, which is the number you open the Pad for.
   */
  const metricsFor = useCallback((m: VaultManifest) => {
    const stats = spineStatsByVault[m.id];
    if (m.appSandbox?.tile?.metrics?.length) return resolveTileMetrics(m, stats);
    return [{ label: t('vaultWidget.chronicles'), value: chronicleTotal(stats) }];
  }, [spineStatsByVault, t]);

  // A launch error must not sit on screen forever — the tile stays usable and the
  // human will try again. Cleared on unmount so the timer can't outlive the pad.
  useEffect(() => {
    if (!launchError) return;
    const id = setTimeout(() => setLaunchError(null), 6000);
    return () => clearTimeout(id);
  }, [launchError]);

  /**
   * Double-click on an app tile → launch the app that owns the sandbox, on the
   * canvas by default (see launchApp.ts). The tile holds the open while it waits
   * for the second click, so no panel is showing by the time we get here.
   */
  const launchApp = useCallback(async function launchAppImpl(m: VaultManifest) {
    const appId = m.appSandbox?.appId;
    if (!appId) return;
    setLaunchError(null);
    const res = await launchAppById(appId);
    if (res.success) return;
    if (res.detail) console.error('[VaultPad] launch failed:', appId, res.detail);
    // Same table the Hub reads: this is the hub's launch, reached from a vault.
    // NOT_INSTALLED is launchApp's own code, so it is named here.
    setLaunchError(explainPluginError(
      res.error, t, () => t('hub.err.launchFailed'),
      { ...LAUNCH_ACTION_KEYS, NOT_INSTALLED: 'vaultWidget.launchNotInstalled' },
    ));
  }, [t]);

  /**
   * The Pad read from across the board (VaultFar).
   *
   * Same numbers as the tiles, through the same `metricsFor` — a second count
   * computed a second way is a second answer, and the two would disagree the
   * day one of them is fixed. `null` travels: not measured yet is not zero.
   */
  const far = useFarView(props.id);
  const farItems = useMemo<VaultFarItem[]>(() => allManifests.map(m => ({
    id: m.id,
    name: vaultLabel(m, appNames),
    count: chronicleTotal(spineStatsByVault[m.id]),
    isApp: !!m.appSandbox,
    // The colour its tile and its panel already wear — one rule, one place.
    accent: vaultAccent(m as { color?: string; type?: string; appSandbox?: unknown }),
  })), [allManifests, appNames, spineStatsByVault]);

  /**
   * Opening the create dialog, as a stable callback.
   *
   * VaultFar is memoised and the Pad re-renders on three different telemetry
   * polls; an inline arrow here would be a new prop on every one of them and
   * the memo would never hold.
   */
  const createFromFar = useCallback(() => {
    if (rootPath) setCreating({ parentDir: rootPath, parentId: null });
  }, [rootPath]);

  /** RAM footprint of a vault — see normalizePath for why the key is not the UUID. */
  const memBytesFor = useCallback((m: VaultManifest): number | undefined =>
    vaultMemStats[normalizePath(m.absolutePath)] ?? vaultMemStats[normalizePath(m.id)],
  [vaultMemStats]);


  const headerActions = <VaultHeaderActions activeCount={activeCount} hasWs={hasWs} load={load} miniPad={miniPad} muteAll={muteAll} resetAll={resetAll} rootPath={rootPath} setCreating={setCreating} setMiniPad={setMiniPad} t={t} totalCount={totalCount} />;

  return (
    <>
      <WidgetShell
        {...props}
        icon="⬡"
        title={t('vaultWidget.title')}
        headerActions={headerActions}
        initW={320}
        initH={480}
        minW={260}
        minH={300}
        canMaximize={false}
        canResize={true}
        // Opaque: the Pad is a grid of 9px counts, hairline gauges and 2.5px
        // weight bars, and the canvas texture read straight through them.
        opaque
        // From across the board the Pad becomes one big "new vault" and the
        // list with the open one marked — see VaultFar.
        hasFarView
        // And it drops its frame with them: the button and the list each carry
        // their own surface, so nothing is left lying on the plane.
        bareFarView
      >
        {far ? (
          <VaultFar
            items={farItems}
            loading={loading}
            // No workspace means there is nowhere to put a vault: the button is
            // not rendered rather than rendered and dead.
            canCreate={!!rootPath}
            onCreate={createFromFar}
            // Picking a vault sets the ATTENTION, it does not open the panel:
            // the panel is where one vault is configured, this is the switch
            // that says where the next answer comes from.
            onSolo={soloVault}
            onAll={resetAll}
            weights={weights}
            t={t}
          />
        ) : (
        <>
        <div style={{ flex: 1, position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div ref={bodyRef} style={{ flex: 1, overflow: 'auto', padding: '10px' }}>

            <VaultPadNotices hasWs={hasWs} launchError={launchError} load={load} loading={loading} nodes={nodes} rootPath={rootPath} scanError={scanError} setCreating={setCreating} t={t} />

            <VaultPadList appNames={appNames} filtered={filtered} flashId={flashId} knowledgeState={knowledgeState} launchApp={launchApp} loading={loading} memBytesFor={memBytesFor} metricsFor={metricsFor} miniPad={miniPad} nodes={nodes} padExpandedIds={padExpandedIds} padFoldedGroups={padFoldedGroups} scanError={scanError} search={search} searching={searching} selected={selected} setSearch={setSearch} setSelected={setSelected} spineStatsByVault={spineStatsByVault} t={t} toggleExpand={toggleExpand} toggleGroup={toggleGroup} toggleMute={toggleMute} weights={weights} />
          </div>

          {/* Slide-over settings panel for the selected vault */}
          <VaultSlideOver appNames={appNames} handleWeightChange={handleWeightChange} load={load} memBytesFor={memBytesFor} metricsFor={metricsFor} nodes={nodes} selected={selected} setCreating={setCreating} setSelected={setSelected} spineStatsByVault={spineStatsByVault} weights={weights} />
        </div>

        {/* ── RAM footer bar ─────────────────────────────────────────── */}
        <VaultRamFooter dwActive={dwActive} dwLast={dwLast} ram={ram} t={t} />
        </>
        )}
      </WidgetShell>

      {/* ── Create vault mini-modal (portal-style, outside the widget) ──── */}
      {creating && (
        <CreateVaultMini
          parentDir={creating.parentDir}
          parentId={creating.parentId}
          onCreated={(vaultId) => {
            setCreating(null);
            load();
            // 27 tiles in seven families: without this you go looking for the
            // one you just made. Reveal waits for load() to bring it in.
            if (vaultId) revealVault(vaultId);
          }}
          onClose={() => setCreating(null)}
        />
      )}
    </>
  );
}

type Creating = { parentDir: string; parentId: string | null };

/** The Pad's header: density, the active count, mute or enable all, add a vault, refresh. */
function VaultHeaderActions({ activeCount, hasWs, load, miniPad, muteAll, resetAll, rootPath, setCreating, setMiniPad, t, totalCount }: {
  activeCount: ReturnType<typeof useVaultWeights>['activeCount'];
  hasWs: boolean;
  load: () => Promise<void>;
  miniPad: boolean;
  muteAll: ReturnType<typeof useVaultWeights>['muteAll'];
  resetAll: ReturnType<typeof useVaultWeights>['resetAll'];
  rootPath: string | null;
  setCreating: Dispatch<SetStateAction<Creating | null>>;
  setMiniPad: Dispatch<SetStateAction<boolean>>;
  t: ReturnType<typeof useI18n>['t'];
  totalCount: ReturnType<typeof useVaultWeights>['totalCount'];
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
      {/* Density: normal tiles ↔ mini pad (persisted) */}
      <HeaderAction
        onClick={() => setMiniPad(v => {
          const next = !v;
          try { localStorage.setItem(MINI_PAD_KEY, next ? '1' : '0'); } catch { /* ignore */ }
          return next;
        })}
        title={miniPad ? t('vaultWidget.densityNormal') : t('vaultWidget.densityMini')}
        active={miniPad}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          {miniPad ? (
            // Back to normal: 2×2 large squares
            <g stroke="currentColor" strokeWidth="1.2">
              <rect x="1.2" y="1.2" width="4" height="4" rx="1" />
              <rect x="6.8" y="1.2" width="4" height="4" rx="1" />
              <rect x="1.2" y="6.8" width="4" height="4" rx="1" />
              <rect x="6.8" y="6.8" width="4" height="4" rx="1" />
            </g>
          ) : (
            // Go mini: 3×3 dense dots
            <g fill="currentColor">
              {[1.7, 6, 10.3].flatMap(x => [1.7, 6, 10.3].map(y => (
                <circle key={`${x}-${y}`} cx={x} cy={y} r="1.05" />
              )))}
            </g>
          )}
        </svg>
      </HeaderAction>

      {/* Active vaults counter */}
      {totalCount > 0 && (
        <span style={{
          fontSize: '9.5px',
          color: 'var(--text-secondary)',
          padding: '2px 6px',
          borderRadius: '8px',
          border: '1px solid var(--border-subtle)',
          fontVariantNumeric: 'tabular-nums',
        }}>
          {activeCount}/{totalCount}
        </span>
      )}

      {/* Mute all / Reset all */}
      {totalCount > 0 && (
        <HeaderAction
          onClick={activeCount === 0 ? resetAll : muteAll}
          title={activeCount === 0 ? t('vaultWidget.enableAll') : t('vaultWidget.muteAll')}
        >
          <span style={{ fontSize: '13px', lineHeight: 1 }}>{activeCount === 0 ? '◉' : '◎'}</span>
        </HeaderAction>
      )}

      {/* Add a vault — THE action of this header, so it carries the accent wash
          and ring the panel's primary buttons use (doc 59). It used to be a bare
          muted "+" glyph, indistinguishable from the chrome around it. */}
      {hasWs && rootPath && (
        <HeaderAction
          onClick={() => setCreating({ parentDir: rootPath, parentId: null })}
          title={t('vaultWidget.addVault')}
          primary
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M6 1.6v8.8M1.6 6h8.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </HeaderAction>
      )}

      {/* Refresh */}
      <HeaderAction onClick={load} title={t('vaultWidget.refresh')}>
        <span style={{ fontSize: '14px', lineHeight: 1 }}>↻</span>
      </HeaderAction>
    </div>
  );
}

/** What the Pad says before its tiles: a failed launch, loading, an unreadable folder, no workspace, no vault yet. */
function VaultPadNotices({ hasWs, launchError, load, loading, nodes, rootPath, scanError, setCreating, t }: {
  hasWs: boolean;
  launchError: string | null;
  load: () => Promise<void>;
  loading: boolean;
  nodes: VaultNode[];
  rootPath: string | null;
  scanError: string | null;
  setCreating: Dispatch<SetStateAction<Creating | null>>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <>
      {/* A launch that went nowhere must say so: the double-click is invisible,
          so silence would read as "the tile is just dead". */}
      {launchError && (
        <div
          onPointerDown={e => e.stopPropagation()}
          style={{
            marginBottom: '8px', padding: '6px 8px', borderRadius: '8px',
            fontSize: '10px', lineHeight: 1.4,
            color: 'var(--text-primary)',
            background: 'rgba(255,69,58,0.12)',
            border: '1px solid rgba(255,69,58,0.35)',
          }}
        >
          {launchError}
        </div>
      )}

      {loading && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '80px' }}>
          <InfinityLoader size={68} />
        </div>
      )}

      {/* The third state (rule 11). It comes BEFORE the two below and
          short-circuits them on purpose: "we could not read your vault
          folder" and "you have no vaults" are different sentences with
          different next steps, and printing the second one over the
          first is the Pad telling somebody their memory is gone. */}
      {!loading && scanError && (
        <div style={{ padding: '18px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-danger-text)' }}>
            {t('vaultWidget.scanFailedTitle')}
          </div>
          <div style={{ fontSize: '11px', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
            {/* A vault-root code (doc 169 §11.7) gets its own sentence; the code stays below. */}
            {t(vaultRootErrorKey(scanError) ?? 'vaultWidget.scanFailedBody')}
          </div>
          {/* The raw message, shown as raw: nobody can act on a reason
              that was paraphrased into a category. */}
          <div style={{
            fontSize: '10.5px', lineHeight: 1.5, color: 'var(--text-muted)',
            fontFamily: 'var(--font-mono, monospace)', wordBreak: 'break-word',
          }}>{scanError}</div>
          <button
            onClick={() => { void load(); }}
            style={{
              alignSelf: 'flex-start', padding: '5px 12px', borderRadius: '7px',
              fontSize: '11px', cursor: 'pointer',
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >{t('vaultWidget.scanRetry')}</button>
        </div>
      )}

      {/* No workspace at all — the state that used to be one muted line and
          no control anywhere in the widget. It now carries the door (see
          vault/VaultNoWorkspace). */}
      {!loading && !scanError && !hasWs && <VaultNoWorkspace onReady={load} />}

      {/* First run. "Aucun vault — créer le premier" told the user WHAT was
          missing and nothing about what the thing IS or why they would want
          one, then handed them a form asking for a name and a type. This is
          the one screen where the product has to explain itself. */}
      {!loading && !scanError && hasWs && nodes.length === 0 && (
        <div style={{ padding: '18px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
            {t('vaultWidget.emptyTitle')}
          </div>
          <div style={{ fontSize: '11px', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
            {t('vaultWidget.emptyWhat')}
          </div>
          <div style={{ fontSize: '10.5px', lineHeight: 1.5, color: 'var(--text-muted)' }}>
            {t('vaultWidget.emptyHow')}
          </div>
          {rootPath && (
            <button
              onClick={() => setCreating({ parentDir: rootPath, parentId: null })}
              style={{
                alignSelf: 'flex-start', marginTop: '2px',
                padding: '6px 14px', borderRadius: '8px', cursor: 'pointer',
                fontSize: '11.5px', fontWeight: 600,
                background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)',
                border: 'none',
                boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--accent-violet, #7c4dff) 45%, transparent)',
                color: 'var(--accent-violet, #7c4dff)',
              }}
            >{t('vaultWidget.createFirst')}</button>
          )}
        </div>
      )}
    </>
  );
}

/** The search and the tiles, grouped: sandboxes first, then the human vaults. */
function VaultPadList({ appNames, filtered, flashId, knowledgeState, launchApp, loading, memBytesFor, metricsFor, miniPad, nodes, padExpandedIds, padFoldedGroups, scanError, search, searching, selected, setSearch, setSelected, spineStatsByVault, t, toggleExpand, toggleGroup, toggleMute, weights }: {
  appNames: Record<string, string>;
  filtered: ReturnType<typeof filterVaultNodes>;
  flashId: ComponentProps<typeof VaultPadGroups>['flashId'];
  knowledgeState: ComponentProps<typeof VaultPadGroups>['knowledgeState'];
  launchApp: ComponentProps<typeof VaultPadGroups>['onLaunchApp'];
  loading: boolean;
  memBytesFor: ComponentProps<typeof VaultPadGroups>['memBytesFor'];
  metricsFor: ComponentProps<typeof VaultPadGroups>['metricsFor'];
  miniPad: boolean;
  nodes: VaultNode[];
  padExpandedIds: ComponentProps<typeof VaultPadGroups>['expandedIds'];
  padFoldedGroups: ComponentProps<typeof VaultPadGroups>['foldedGroups'];
  scanError: string | null;
  search: string;
  searching: boolean;
  selected: VaultManifest | null;
  setSearch: Dispatch<SetStateAction<string>>;
  setSelected: Dispatch<SetStateAction<VaultManifest | null>>;
  spineStatsByVault: ComponentProps<typeof VaultPadGroups>['spineStatsByVault'];
  t: ReturnType<typeof useI18n>['t'];
  toggleExpand: ComponentProps<typeof VaultPadGroups>['onToggleExpand'];
  toggleGroup: ComponentProps<typeof VaultPadGroups>['onToggleGroup'];
  toggleMute: ComponentProps<typeof VaultPadGroups>['onToggleMute'];
  weights: Record<string, number>;
}) {
  return (
    <>
      {/* Vault pad — app/cartridge sandboxes first, then the human vaults.
          The sandboxes are the volatile half: they appear when an app is
          launched, fill up while you watch, and carry the permanence
          decision only the human can make. The human vaults are the stable
          half you already know by heart, so they read fine further down. */}
      {!loading && !scanError && nodes.length > 0 && (
        <VaultSearchField value={search} onChange={setSearch} t={t} />
      )}

      {!loading && !scanError && nodes.length > 0 && searching && filtered.matchCount === 0 && (
        <div style={{ padding: '10px 4px', fontSize: '11px', color: 'var(--text-muted)' }}>
          {t('vaultWidget.searchNoMatch', { query: search.trim() })}
        </div>
      )}

      {!loading && !scanError && nodes.length > 0 && (!searching || filtered.matchCount > 0) && (
        <VaultPadGroups
          knowledgeState={knowledgeState}
          nodes={filtered.nodes}
          weights={weights}
          expandedIds={padExpandedIds}
          foldedGroups={padFoldedGroups}
          hideEmptyGroups={searching}
          onToggleGroup={toggleGroup}
          onToggleExpand={toggleExpand}
          onToggleMute={toggleMute}
          onSelect={setSelected}
          onLaunchApp={launchApp}
          metricsFor={metricsFor}
          memBytesFor={memBytesFor}
          spineStatsByVault={spineStatsByVault}
          appNames={appNames}
          selected={selected}
          miniPad={miniPad}
          flashId={flashId}
          appSandboxTint={APP_SANDBOX_TINT}
          t={t}
        />
      )}
    </>
  );
}

/** The settings of the selected vault, sliding over the Pad. */
function VaultSlideOver({ appNames, handleWeightChange, load, memBytesFor, metricsFor, nodes, selected, setCreating, setSelected, spineStatsByVault, weights }: {
  appNames: Record<string, string>;
  handleWeightChange: ReturnType<typeof useVaultWeights>['handleWeightChange'];
  load: () => Promise<void>;
  memBytesFor: ComponentProps<typeof VaultPadGroups>['memBytesFor'];
  metricsFor: ComponentProps<typeof VaultPadGroups>['metricsFor'];
  nodes: VaultNode[];
  selected: VaultManifest | null;
  setCreating: Dispatch<SetStateAction<Creating | null>>;
  setSelected: Dispatch<SetStateAction<VaultManifest | null>>;
  spineStatsByVault: ComponentProps<typeof VaultPadGroups>['spineStatsByVault'];
  weights: Record<string, number>;
}) {
  return (
    <AnimatePresence>
      {selected && (
        <motion.div
          key={selected.id}
          initial={{ x: '104%' }}
          animate={{ x: 0 }}
          exit={{ x: '104%' }}
          transition={{ type: 'tween', duration: 0.22, ease: 'easeOut' }}
          style={{ position: 'absolute', inset: 0, zIndex: 2 }}
        >
          <VaultPanel
            // Same runtime payload, narrower local type: the Pad's VaultManifest
            // is a view of what scanTree already returns in full.
            vault={selected as unknown as PanelVaultManifest}
            weight={weights[selected.id] ?? 100}
            memBytes={memBytesFor(selected)}
            tileMetrics={metricsFor(selected)}
            appNames={appNames}
            spineStats={spineStatsByVault[selected.id]}
            onWeightChange={handleWeightChange}
            dense
            onBack={() => setSelected(null)}
            descendants={descendantsOf(nodes, selected.id, m => vaultLabel(m, appNames))}
            onRefresh={load}
            onDeleted={() => { setSelected(null); load(); }}
              onCreateSub={(parentDir, parentId) => setCreating({ parentDir, parentId })}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
