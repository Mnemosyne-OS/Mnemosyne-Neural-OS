// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ConnectorsPage — Settings › Connectors: every notes system memory reads
 * from, one tile each (Tony, 2026-11-03).
 *
 * - The state of a tile is READ (connectorsModel): which watched folders carry
 *   that system's marks on disk, whether they are watched now, the Notion token.
 *   Never what the onboarding was told, never a fabricated « connected ».
 * - Each tile says, in one line, what Mnemosyne OS does in that system. It is
 *   not the same sentence everywhere because it is not the same truth:
 *   Obsidian receives notes when the person asks; Notion and AFFiNE never.
 * - 🚨 EVERY connector is set up HERE (Tony, 2026-11-03): a tile opens ONE
 *   setup panel right under the row of that tile, across the grid (below all
 *   the tiles it was off screen; at the top of the page it was far from the
 *   press). Nothing above the press moves. It is filled with the brick that already
 *   does it: NotionImportSection, AffineImportSection, LinkFolderSection. No
 *   second import path, no detour through Settings › Vaults, which keeps a
 *   pointer.
 *
 * - graphify (doc 208 §5.11): its tile lists the projects graphify already
 *   mapped (watched folders and folders the person pointed at), each with
 *   the date of its graph and « behind » when a commit is newer, and offers
 *   to watch the project's SOURCE folder (GraphifyConnectorPanel).
 *
 * Style: the app's theme (connectors.css, style-cartouche §0; the hard-coded
 * HUD went on 2026-11-14, connectors-hardcoded-hud).
 */
import { Fragment, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import BrandMark, { type BrandName } from '../../onboarding/BrandMark';
import { lastVerifiedAccount, rememberVerify, shouldVerify } from './notionVerifyCache';
import { tilesFor, type SourceFolder, type Tile, type TileId } from './connectorsModel';
import { readGraphifyRoots, useGraphifyScan } from '../../onboarding/graphifyScan';
import GraphifyConnectorPanel from './GraphifyConnectorPanel';
import { putNotionFolderInMemory } from './notionToMemory';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import type { VaultTreeNode } from './vault/vaultTypes';
import './connectors.css';

const NotionImportSection = lazyWithRetry(() => import('./NotionImportSection'), { name: 'NotionImportSection' });
const AffineImportSection = lazyWithRetry(() => import('./AffineImportSection'), { name: 'AffineImportSection' });
const LinkFolderSection = lazyWithRetry(() => import('./LinkFolderSection'), { name: 'LinkFolderSection' });

type Sources = NonNullable<Awaited<ReturnType<Window['mnemo']['connectors']['notesSources']>>['data']>;

interface Loaded {
  sources: Sources;
  notionToken: boolean | null;
  /** Where the last Notion import wrote, as main kept it; null when none or unread. */
  notionLastDir: string | null;
  /** When that import ended, as main kept it; null when none or unread. */
  notionLastAt: string | null;
  affineInstalled: boolean | null;
  obsidianKnown: number | null;
}

type Setter<V> = Dispatch<SetStateAction<V>>;
type T = ReturnType<typeof useI18n>['t'];
type NotionStatus = Awaited<ReturnType<Window['mnemo']['notion']['status']>>;
type AffineStatus = Awaited<ReturnType<Window['mnemo']['affine']['status']>>;
type ObsidianVaults = Awaited<ReturnType<Window['mnemo']['obsidian']['vaults']>>;
type GraphifyScan = ReturnType<typeof useGraphifyScan>['state'];

/** What the open panel is drawn from. */
interface PanelCtx {
  t: T;
  loaded: Loaded | null;
  open: TileId | null;
  setOpen: Setter<TileId | null>;
  panelRef: MutableRefObject<HTMLElement | null>;
  load: () => Promise<void>;
  setNotionDir: Setter<string | null>;
  setCheckedTick: Setter<number>;
  notionUnwatched: string | null;
  storing: boolean;
  storeNotion: (dir: string) => Promise<void>;
  storeError: { code: string; text: string } | null;
  stored: { vault: string; watchError: string | null } | null;
  setAffineDir: Setter<string | null>;
  affineUnwatched: string | null;
  graphifyScan: GraphifyScan;
  graphifyRoots: string[];
  setGraphifyRoots: Setter<string[]>;
  rescanGraphify: () => void;
  openTile: Tile | null;
  when: (iso: string | null) => string;
  armedUnwatch: string | null;
  unwatching: string | null;
  openVaultOf: (f: SourceFolder, panel: TileId) => Promise<void>;
  onUnwatchClick: (f: SourceFolder, panel: TileId) => Promise<void>;
  unwatchNote: { ok: boolean; text: string; panel: TileId } | null;
}

/** What a tile is drawn from. */
interface TileCtx {
  t: T;
  open: TileId | null;
  setOpen: Setter<TileId | null>;
  extraLine: (tile: Tile) => string | null;
  notionImportAt: (tile: Tile) => string | null;
  when: (iso: string | null) => string;
  panelAfter: number;
  panel: JSX.Element | null;
}

const BRAND: Partial<Record<TileId, BrandName>> = { notion: 'notion', obsidian: 'obsidian', affine: 'affine', logseq: 'logseq', graphify: 'graphify' };

function FolderGlyph(): JSX.Element {
  return (
    <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
      <path d="M3 6.5h6l2 2h10v10.5H3z" />
    </svg>
  );
}

function CloseGlyph(): JSX.Element {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

/** Two spellings of one folder (slashes, case on Windows) are one folder. */
function normPath(p: string): string {
  return p.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
}

/** `dir` is `root` or a folder under it: a watched parent watches it too. */
function sameOrInside(dir: string, root: string): boolean {
  const d = normPath(dir);
  const r = normPath(root);
  return d === r || d.startsWith(`${r}/`);
}

/** The latest of these ISO dates, or null; an unreadable date is skipped. */
function latestIso(dates: readonly (string | null)[]): string | null {
  let best: string | null = null;
  for (const d of dates) {
    if (!d || Number.isNaN(Date.parse(d))) continue;
    if (best === null || Date.parse(d) > Date.parse(best)) best = d;
  }
  return best;
}

/** The refusals of the one-press store whose fix is in Settings › Vaults: the button to it sits beside them. */
const STORE_NEEDS_VAULTS = new Set(['NO_VAULT_ROOT', 'NO_WORKSPACE_ROOT']);

/** The folder of the vault `vaultId`, anywhere in the tree (sub-vaults, app sandboxes and packs included). */
function vaultDirIn(nodes: readonly VaultTreeNode[], vaultId: string): string | null {
  for (const node of nodes) {
    if (node.manifest.id === vaultId) return node.manifest.absolutePath;
    const inner = vaultDirIn(node.children ?? [], vaultId);
    if (inner) return inner;
  }
  return null;
}

/** How long a « Stop watching » stays armed for its second click (the house two-step). */
const UNWATCH_ARM_MS = 4000;

function RefreshGlyph(): JSX.Element {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
    </svg>
  );
}

export default function ConnectorsPage(): JSX.Element {
  const { t, lang } = useI18n();
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The tile whose setup is open, under that tile's row; one at a time. */
  const [open, setOpen] = useState<TileId | null>(null);
  /** The folder a Notion import just wrote into, offered to be linked to a vault. */
  const [notionDir, setNotionDir] = useState<string | null>(null);
  /**
   * The folder an AFFiNE import just wrote into, for this visit (affine.status
   * keeps no last folder). 2026-11-14 (connectors-affine-not-put-in-memory):
   * the folder was dropped, so an import into a folder no vault watches read
   * as done while nothing entered memory and the tile stayed « Not set up ».
   */
  const [affineDir, setAffineDir] = useState<string | null>(null);
  /** The one-press « put it in memory » of a Notion folder (notionToMemory). */
  const [storing, setStoring] = useState(false);
  /**
   * The refusal keeps its code: NO_VAULT_ROOT and NO_WORKSPACE_ROOT offer the
   * door to Vaults next to their sentence (connectors-no-vault-pointer, 2026-11-14).
   */
  const [storeError, setStoreError] = useState<{ code: string; text: string } | null>(null);
  /**
   * The vault that now keeps the folder, and main's reason when it could not
   * WATCH it (connectors-notion-stored-promise, 2026-11-14): kept is not
   * watched, and the receipt says which one happened.
   */
  const [stored, setStored] = useState<{ vault: string; watchError: string | null } | null>(null);
  /**
   * 2026-11-14 (connectors-no-unlink): « Manage » listed a folder and offered
   * only to ADD one, so letting a moved or unwanted folder go meant finding
   * Vaults › that vault › Sources. Each row now has « Stop watching » (two
   * clicks, the second within 4 s) and « Open the vault ». The row whose
   * button is armed, the row being let go, and what the last attempt said.
   */
  const [armedUnwatch, setArmedUnwatch] = useState<string | null>(null);
  const [unwatching, setUnwatching] = useState<string | null>(null);
  /**
   * `panel`: the panel the press was made in. A removal still running when
   * another panel opens answers after the switch: its note belongs to the
   * panel it was asked in, and is never shown under another tile (an
   * Obsidian folder's receipt under Logseq, review 2026-11-14).
   */
  const [unwatchNote, setUnwatchNote] = useState<{ ok: boolean; text: string; panel: TileId } | null>(null);
  const unwatchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (unwatchTimer.current) clearTimeout(unwatchTimer.current);
  }, []);
  // A note or an armed button belongs to the panel it was given in.
  useEffect(() => {
    setArmedUnwatch(null);
    setUnwatchNote(null);
  }, [open]);
  const panelRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    // Under the last row the panel can start below the fold: the press must show something.
    if (open) panelRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [open]);
  /** Tiles per row, read from the grid itself (the CSS decides it by width). */
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [cols, setCols] = useState(1);
  const hasGrid = loaded !== null;
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const read = (): void => {
      const n = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
      setCols(Math.max(1, n));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(grid);
    return () => ro.disconnect();
  }, [hasGrid]);
  /** The folders pointed at for graphify projects, and the scan of them plus the watched ones. */
  const [graphifyRoots, setGraphifyRoots] = useState<string[]>(readGraphifyRoots);
  const { state: graphifyScan, rescan: rescanGraphify } = useGraphifyScan(graphifyRoots);
  /** Bumped when the Notion section checks the token again: the tile re-reads the cache. */
  const [checkedTick, setCheckedTick] = useState(0);

  const load = useCallback((): Promise<void> => loadSources(aliveRef, setLoaded, setError), []);

  useEffect(() => {
    void load();
  }, [load]);

  const tiles = useMemo(() => {
    if (!loaded) return [];
    const refused = lastVerifiedAccount();
    return tilesFor({
      sources: loaded.sources,
      notionToken: loaded.notionToken,
      notionRefused: !!refused && refused.ok === false && refused.error === 'UNAUTHORIZED',
    });
    // checkedTick is the signal that lastVerifiedAccount() changed in storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, checkedTick]);

  const openTile = open ? tiles.find((x) => x.id === open) ?? null : null;
  /** The folder a Notion import wrote into (this visit's, else the last one main kept), when no vault watches it. */
  const notionUnwatched = notionUnwatchedDir(notionDir, loaded);
  /** The folder this visit's AFFiNE import wrote into, when no vault watches it. */
  const affineUnwatched = affineUnwatchedDir(affineDir, loaded);

  const storeNotion = async (dir: string): Promise<void> => {
    setStoring(true);
    setStoreError(null);
    // A second press never sits beside the receipt of the first one.
    setStored(null);
    const res = await putNotionFolderInMemory(dir);
    if (!aliveRef.current) return;
    setStoring(false);
    if (res.ok) {
      setStored({ vault: res.vaultName, watchError: res.watchError ?? null });
      void load();
      return;
    }
    const known: Record<string, string> = {
      TARGET_OVERLAP: t('connectors.notion.storeOverlap').replace('{path}', res.detail ?? ''),
      // 2026-11-14 (connectors-no-vault-pointer): impersonal, and the button
      // to Vaults sits next to it instead of a path to type in one's head.
      // No vault folder set at all (main's scanTree has no root)…
      NO_VAULT_ROOT: t('connectors.notionNoRoot'),
      // …or one is set, but its folder or its config cannot be read.
      NO_WORKSPACE_ROOT: t('connectors.vaultRootUnread'),
    };
    setStoreError({ code: res.error, text: known[res.error] ?? `${t('connectors.notion.storeFailed')} ${res.detail ?? res.error}` });
  };

  /** The vault folder a watched folder belongs to: the notes sources carry its id only. */
  const vaultDirOf = async (vaultId: string): Promise<string | null> => {
    const res = await withIpcTimeout(window.mnemo.vault.scanTree(), 'vault.scanTree');
    if (!res.success) throw new Error(res.error ?? 'SCAN_FAILED');
    return vaultDirIn(res.nodes as VaultTreeNode[], vaultId);
  };

  const onUnwatchClick = async (f: SourceFolder, panel: TileId): Promise<void> => {
    const key = `${f.vaultId}/${f.path}`;
    if (unwatching) return;
    if (armedUnwatch !== key) {
      setArmedUnwatch(key);
      setUnwatchNote(null);
      if (unwatchTimer.current) clearTimeout(unwatchTimer.current);
      unwatchTimer.current = setTimeout(() => setArmedUnwatch(null), UNWATCH_ARM_MS);
      return;
    }
    if (unwatchTimer.current) clearTimeout(unwatchTimer.current);
    setArmedUnwatch(null);
    setUnwatching(key);
    try {
      const dir = await vaultDirOf(f.vaultId);
      if (!aliveRef.current) return;
      if (!dir) {
        setUnwatchNote({ ok: false, text: t('connectors.vaultNotFound', { vault: f.vaultName }), panel });
        return;
      }
      const res = await withIpcTimeout(window.mnemo.vault.removeDocWatch(dir, f.path), 'vault.removeDocWatch');
      if (!aliveRef.current) return;
      if (!res.success) {
        console.error('[Connectors] removeDocWatch refused:', res.error);
        setUnwatchNote({ ok: false, text: `${t('connectors.unwatchFailed')} ${res.error ?? ''}`.trim(), panel });
        return;
      }
      // main answers `success` with `removed: 0` when no target matched (it
      // unbinds idempotently): the folder is still watched, never say otherwise.
      if ((res as typeof res & { removed?: number }).removed === 0) {
        setUnwatchNote({ ok: false, text: `${t('connectors.unwatchFailed')} ${f.path}`, panel });
        void load();
        return;
      }
      // Only the manifest changes: what the folder put in memory stays, and
      // the receipt says where. The list is read again, never edited here, so
      // the receipt names the folder: its row is gone once the list is back.
      const receipt = t('connectors.unwatched', { path: f.path, vault: f.vaultName });
      setUnwatchNote(res.watchError
        ? { ok: false, text: `${receipt} ${t('connectors.issue.not-watched')} ${res.watchError}`, panel }
        : { ok: true, text: receipt, panel });
      void load();
    } catch (err) {
      console.error('[Connectors] stop watching failed:', err);
      if (aliveRef.current) setUnwatchNote({ ok: false, text: `${t('connectors.unwatchFailed')} ${err instanceof Error ? err.message : String(err)}`, panel });
    } finally {
      if (aliveRef.current) setUnwatching(null);
    }
  };

  const openVaultOf = async (f: SourceFolder, panel: TileId): Promise<void> => {
    try {
      const dir = await vaultDirOf(f.vaultId);
      if (!aliveRef.current) return;
      if (!dir) {
        setUnwatchNote({ ok: false, text: t('connectors.vaultNotFound', { vault: f.vaultName }), panel });
        return;
      }
      openSettingsAt({ page: 'vaults', vaultPath: dir });
    } catch (err) {
      console.error('[Connectors] vault lookup failed:', err);
      if (aliveRef.current) setUnwatchNote({ ok: false, text: `${t('importDoors.vaultsUnread')} ${err instanceof Error ? err.message : String(err)}`, panel });
    }
  };

  const when = (iso: string | null): string =>
    iso ? new Date(iso).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' }) : t('connectors.never');

  /**
   * When pages last arrived in one of the Notion tile's OWN folders, as
   * measured: the `lastRunAt` each direct-import folder's manifest records,
   * and the last import main kept when it wrote INTO one of those folders.
   * 2026-11-14 (connectors-notion-connected-label): « Last import » fell back
   * on the last file event (the start-up scan touches every known file) and
   * took an import into any folder, a trial one included. Null: unknown.
   */
  const notionImportAt = (tile: Tile): string | null => {
    if (!loaded) return null;
    const lastDir = loaded.notionLastDir;
    const intoThisTile = lastDir !== null && tile.folders.some((f) => sameOrInside(lastDir, f.path));
    return latestIso([...tile.folders.map((f) => f.lastSync), intoThisTile ? loaded.notionLastAt : null]);
  };


  const extraLine = (tile: Tile): string | null => {
    if (!loaded) return null;
    if (tile.id === 'affine' && loaded.affineInstalled !== null)
      return loaded.affineInstalled ? t('connectors.affine.installed') : t('connectors.affine.notInstalled');
    if (tile.id === 'obsidian' && loaded.obsidianKnown !== null && loaded.obsidianKnown > 0)
      return t('connectors.obsidian.known').replace('{n}', String(loaded.obsidianKnown));
    if (tile.id === 'notion' && notionUnwatched) return t('connectors.notion.importedUnwatched').replace('{dir}', notionUnwatched);
    if (tile.id === 'notion' && tile.tokenWithoutFolder) return t('connectors.notion.tokenNoFolder');
    if (tile.id === 'graphify' && graphifyScan.status === 'done' && graphifyScan.data.projects.length > 0) {
      const behind = graphifyScan.data.projects.filter((p) => p.stale === true).length;
      return t('connectors.graphify.found').replace('{n}', String(graphifyScan.data.projects.length)).replace('{behind}', String(behind));
    }
    return null;
  };

  const panel = panelOf({
    t, loaded, open, setOpen, panelRef, load, setNotionDir, setCheckedTick, notionUnwatched, storing, storeNotion, storeError, stored, setAffineDir, affineUnwatched, graphifyScan, graphifyRoots, setGraphifyRoots, rescanGraphify, openTile, when, armedUnwatch, unwatching, openVaultOf, onUnwatchClick, unwatchNote,
  });
  const openIndex = open ? tiles.findIndex((x) => x.id === open) : -1;
  /** The panel goes after the last tile of the clicked tile's row. */
  const panelAfter = openIndex < 0 ? -1 : Math.min(tiles.length - 1, Math.floor(openIndex / cols) * cols + cols - 1);

  return (
    <div className="cx-root" data-testid="connectors-page">
      <div className="cx-head">
        <div>
          <div className="cx-lab">{t('connectors.eyebrow')}</div>
          <h2>{t('connectors.title')}</h2>
          <p className="cx-lead">{t('connectors.lead')}</p>
        </div>
        <button type="button" className="cx-icon cx-refresh" onClick={() => { void load(); rescanGraphify(); }} title={t('connectors.refresh')} aria-label={t('connectors.refresh')}>
          <RefreshGlyph />
        </button>
      </div>

      {error && <div className="cx-error" data-testid="connectors-error">{t('connectors.error')} {error}</div>}
      {!loaded && !error && <div className="cx-lab" data-testid="connectors-loading">{t('connectors.loading')}</div>}
      {loaded && !loaded.sources.engineLive && (
        <div className="cx-error" data-testid="connectors-engine-down">{t('connectors.engineDown')}</div>
      )}

      {loaded && (
        <div className="cx-grid" ref={gridRef}>
          {tiles.map((tile, i) => tileSection({ t, open, setOpen, extraLine, notionImportAt, when, panelAfter, panel }, tile, i))}

        </div>
      )}
    </div>
  );
}

/** Reads the sources and the three extra statuses; each extra that fails only leaves its line out. */
async function loadSources(
  aliveRef: MutableRefObject<boolean>, setLoaded: Setter<Loaded | null>, setError: Setter<string | null>,
): Promise<void> {
  try {
    const res = await withIpcTimeout(window.mnemo.connectors.notesSources(), 'connectors.notesSources');
    if (!aliveRef.current) return;
    if (!res.success || !res.data) {
      // Never error ABOVE tiles from an earlier read: they would read as current.
      setLoaded(null);
      setError(res.error ?? 'SOURCES_FAILED');
      return;
    }
    // 🚨 This page asks Notion itself (once per window, the section's cache):
    // a token revoked since would otherwise show « connected » until someone
    // opened the Notion panel (verification 2026-11-03).
    const verify = shouldVerify(false);
    // The extras only add a line each: one that fails leaves its line out
    // (null), it never fails the page.
    const [token, affine, obsidian] = await Promise.allSettled([
      withIpcTimeout(window.mnemo.notion.status({ verify }), 'notion.status'),
      withIpcTimeout(window.mnemo.affine.status(), 'affine.status'),
      withIpcTimeout(window.mnemo.obsidian.vaults(), 'obsidian.vaults'),
    ]);
    if (!aliveRef.current) return;
    const ok = <T,>(r: PromiseSettledResult<T>): T | null => {
      if (r.status === 'fulfilled') return r.value;
      console.warn('[Connectors] extra status not read:', r.reason);
      return null;
    };
    const tok = ok(token);
    if (verify && tok?.success && tok.data?.token.present) rememberVerify(tok.data.account);
    const aff = ok(affine);
    const obs = ok(obsidian);
    setError(null);
    setLoaded(loadedOf(res.data, tok, aff, obs));
  } catch (err) {
    if (aliveRef.current) setError(err instanceof Error ? err.message : String(err));
  }
}

/** What the page keeps of one read. */
function loadedOf(sources: Sources, tok: NotionStatus | null, aff: AffineStatus | null, obs: ObsidianVaults | null): Loaded {
  return {
    sources,
    notionToken: tok?.success && tok.data ? tok.data.token.present : null,
    notionLastDir: tok?.success && tok.data ? tok.data.lastImport?.targetDir ?? null : null,
    notionLastAt: tok?.success && tok.data ? tok.data.lastImport?.at ?? null : null,
    affineInstalled: aff?.success && aff.data ? aff.data.dataDir !== null : null,
    obsidianKnown: obs?.success && obs.data ? obs.data.vaults.length : null,
  };
}

/** The folder a Notion import wrote into (this visit's, else the last one main kept), when no vault watches it. */
function notionUnwatchedDir(notionDir: string | null, loaded: Loaded | null): string | null {
  const dir = notionDir ?? loaded?.notionLastDir ?? null;
  if (!dir || !loaded || loaded.sources.folders.some((f) => sameOrInside(dir, f.path))) return null;
  return dir;
}

/** The folder this visit's AFFiNE import wrote into, when no vault watches it. */
function affineUnwatchedDir(affineDir: string | null, loaded: Loaded | null): string | null {
  if (!affineDir || !loaded || loaded.sources.folders.some((f) => sameOrInside(affineDir, f.path))) return null;
  return affineDir;
}

/** The Notion panel: the import, then its folder put into memory. */
function notionPanel(c: PanelCtx): JSX.Element {
  const { t, load, setNotionDir, setCheckedTick, notionUnwatched, storing, storeNotion, storeError, stored } = c;
  return (
    <>
      <NotionImportSection
        onImported={(dir) => { setNotionDir(dir); void load(); }}
        onChecked={() => setCheckedTick((n) => n + 1)}
      />
      {/* An import wrote files; a folder no vault watches never becomes memory. */}
      {notionUnwatched && (
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="connectors-notion-link">
          <div className="cx-issue-line">{t('connectors.notion.notWatched')}</div>
          <div>
            <button type="button" className="cx-primary" disabled={storing} onClick={() => void storeNotion(notionUnwatched)} data-testid="connectors-notion-store">
              {storing ? t('connectors.notion.storing') : t('connectors.notion.store')}
            </button>
          </div>
          {storeError && (
            <div className="cx-issue-line" data-testid="connectors-notion-store-error">
              {storeError.text}
              {/* On the vault list, whose header holds « New vault »: a page-only
                  link landed on the tab remembered last (review, 2026-11-14). */}
              {STORE_NEEDS_VAULTS.has(storeError.code) && (
                <button type="button" style={{ marginLeft: 10 }} onClick={() => openSettingsAt({ page: 'vaults', tab: 'vaults' })} data-testid="connectors-notion-open-vaults">
                  {t('connectors.openVaults')}
                </button>
              )}
            </div>
          )}
          <details>
            <summary className="cx-lab" style={{ cursor: 'pointer' }}>{t('connectors.notion.otherVault')}</summary>
            <div style={{ marginTop: 8 }}>
              <LinkFolderSection presetPath={notionUnwatched} onLinked={() => void load()} plainButtons />
            </div>
          </details>
        </div>
      )}
      {/* 2026-11-14 (connectors-notion-stored-promise): no delay is
          promised. A first wave above the DocWatch thresholds (150
          files or 100 MB) waits for an approval asked elsewhere. And
          « watches » only when main watches: a folder the vault keeps
          while its watcher did not start is said as such, with why. */}
      {stored && (stored.watchError
        ? (
          <div className="cx-issue-line" role="alert" data-testid="connectors-notion-stored-unwatched">
            {t('connectors.notionStoredNotWatched', { vault: stored.vault })} {stored.watchError}
          </div>
        )
        : <div className="cx-access" role="status" data-testid="connectors-notion-stored">{t('connectors.notionStored', { vault: stored.vault })}</div>)}
    </>
  );
}

/** The AFFiNE panel: the import, then its folder linked to a vault. */
function affinePanel(c: PanelCtx): JSX.Element {
  const { t, load, setAffineDir, affineUnwatched } = c;
  return (
    <>
      <AffineImportSection onImported={(dir) => { setAffineDir(dir); void load(); }} />
      {/* An import wrote files; a folder no vault watches never becomes
          memory. No one-press store here: there is no AFFiNE vault to
          create on its own, so the folder is linked to a chosen vault. */}
      {affineUnwatched && (
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="connectors-affine-link">
          <div className="cx-issue-line">{t('connectors.affineNotWatched')}</div>
          <LinkFolderSection presetPath={affineUnwatched} onLinked={() => void load()} plainButtons />
        </div>
      )}
    </>
  );
}

/** The Graphify panel. */
function graphifyPanel(c: PanelCtx, loaded: Loaded): JSX.Element {
  const { load, graphifyScan, graphifyRoots, setGraphifyRoots, rescanGraphify, openTile, when } = c;
  return (
    <GraphifyConnectorPanel
      scan={graphifyScan}
      roots={graphifyRoots}
      onRootsChange={setGraphifyRoots}
      watchedBy={(path) => loaded.sources.folders.find((f) => f.exists && f.enabled && sameOrInside(path, f.path))?.vaultName ?? null}
      onLinked={() => { void load(); rescanGraphify(); }}
      outputWatched={openTile?.issue === 'graphify-output'}
      when={when}
    />
  );
}

/** The folder panels (Obsidian, Logseq, plain folders): the watched rows, then a link. */
function foldersPanel(c: PanelCtx, open: TileId): JSX.Element {
  const { t, load, openTile, armedUnwatch, unwatching, openVaultOf, onUnwatchClick, unwatchNote } = c;
  return (
    <>
      {openTile && openTile.folders.length > 0 && (
        <ul className="cx-folder-list" data-testid="connectors-panel-folders">
          {openTile.folders.map((f) => {
            const key = `${f.vaultId}/${f.path}`;
            const armed = armedUnwatch === key;
            return (
              <li key={key} data-testid="connectors-folder-row">
                <span className="cx-mono">{f.path}</span>
                <span className="cx-lab">{f.vaultName}</span>
                {!f.exists && <span className="cx-issue-line">{t('connectors.issue.folder-gone')}</span>}
                <span className="cx-folder-actions">
                  <button type="button" onClick={() => void openVaultOf(f, open)} data-testid="connectors-folder-open-vault">
                    {t('connectors.openVault')}
                  </button>
                  {/* One removal at a time, and it shows: while a folder
                      is let go, every row's button is off, so a press
                      on another row is never swallowed in silence. */}
                  <button
                    type="button"
                    className={armed ? 'cx-danger' : undefined}
                    disabled={unwatching !== null}
                    onClick={() => void onUnwatchClick(f, open)}
                    data-testid="connectors-folder-unwatch"
                  >
                    {armed ? t('connectors.unwatchConfirm') : t('connectors.unwatch')}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {unwatchNote && unwatchNote.panel === open && (
        <div
          className={unwatchNote.ok ? 'cx-ok-line' : 'cx-issue-line'}
          role={unwatchNote.ok ? 'status' : 'alert'}
          style={{ marginBottom: 10 }}
          data-testid="connectors-unwatch-note"
        >
          {unwatchNote.text}
        </div>
      )}
      <p className="cx-access" style={{ marginBottom: 10 }}>{t(`connectors.${open}.linkHint`)}</p>
      <LinkFolderSection onLinked={() => void load()} plainButtons />
    </>
  );
}

/** The setup panel of the open tile, drawn under its row. */
function panelOf(c: PanelCtx): JSX.Element | null {
  const { t, loaded, open, setOpen, panelRef } = c;
return loaded && open ? (
  <section ref={panelRef} className="cx-hud cx-panel" data-testid={`connectors-panel-${open}`}>
    <div className="cx-title" style={{ marginBottom: 12 }}>
      {t(`connectors.${open}.name`)}
      <button type="button" className="cx-icon" style={{ marginLeft: 'auto' }} onClick={() => setOpen(null)} title={t('connectors.close')} aria-label={t('connectors.close')} data-testid="connectors-panel-close">
        <CloseGlyph />
      </button>
    </div>
    <ErrorBoundary fallbackLabel={`connectors:${open}`} surface={`settings:connectors:${open}`}>
      <Suspense fallback={<div className="cx-lab">{t('connectors.loading')}</div>}>
        {open === 'notion' && notionPanel(c)}
        {open === 'affine' && affinePanel(c)}
        {open === 'graphify' && graphifyPanel(c, loaded)}
        {(open === 'obsidian' || open === 'logseq' || open === 'folder') && foldersPanel(c, open)}
      </Suspense>
    </ErrorBoundary>
  </section>
) : null;
}

/** One tile, and the open panel after it when it closes the open tile's row. */
function tileSection(c: TileCtx, tile: Tile, i: number): JSX.Element {
  const { t, open, setOpen, extraLine, notionImportAt, when, panelAfter, panel } = c;
  const brand = BRAND[tile.id];
  const extra = extraLine(tile);
  // 2026-11-14 (connectors-notion-connected-label): main never syncs
  // Notion (no watcher, no schedule): its pages arrive on « Import
  // now ». A watched Notion folder reads « Imported » with the date of
  // the last import, never « Connected », which read as a live sync.
  const imported = tile.id === 'notion' && tile.state === 'connected';
  const importAt = imported ? notionImportAt(tile) : null;
  return (
    <Fragment key={tile.id}>
    <section className={`cx-hud cx-tile cx-${tile.state}${open === tile.id ? ' cx-open' : ''}`} data-testid={`connector-${tile.id}`} data-state={tile.state}>
      <div className="cx-title">
        <span className="cx-num">{String(i + 1).padStart(2, '0')}</span>
        <span className="cx-brand">{brand ? <BrandMark name={brand} size={16} /> : <FolderGlyph />}</span>
        {t(`connectors.${tile.id}.name`)}
        <span className={`cx-state cx-${tile.state}`}>{imported ? t('connectors.stateImported') : t(`connectors.state.${tile.state}`)}</span>
      </div>

      <div className="cx-row">
        <span className="cx-lab">{imported ? t('connectors.lastImport') : t('connectors.lastSeen')}</span>
        <span className="cx-val" data-testid={`connector-${tile.id}-when`}>
          {tile.state === 'unknown'
            ? t('connectors.unknownValue')
            // An import date is a measured one or « Unknown », never a file event's.
            : imported ? (importAt ? when(importAt) : t('connectors.unknownValue')) : when(tile.lastSeen)}
        </span>
      </div>
      <div className="cx-row">
        <span className="cx-lab">{t('connectors.vault')}</span>
        <span className="cx-val">{tile.vaults.length ? tile.vaults.join(', ') : t('connectors.none')}</span>
      </div>
      {tile.folders.length > 0 && (
        <div className="cx-row">
          <span className="cx-lab">{t('connectors.folders')}</span>
          <span className="cx-val cx-mono" title={tile.folders.map((f) => f.path).join('\n')}>
            {tile.folders.length === 1 ? tile.folders[0]?.path : t('connectors.folderCount').replace('{n}', String(tile.folders.length))}
          </span>
        </div>
      )}
      {tile.issue && <div className="cx-issue-line">{t(`connectors.issue.${tile.issue}`)}</div>}
      {extra && <div className="cx-row"><span /><span className="cx-val" style={{ color: 'var(--text-secondary)' }}>{extra}</span></div>}

      <p className="cx-access">{t(`connectors.${tile.id}.access`)}</p>

      <div className="cx-actions">
        <button
          type="button"
          className={tile.state === 'off' ? 'cx-primary' : undefined}
          onClick={() => setOpen((v) => (v === tile.id ? null : tile.id))}
          aria-expanded={open === tile.id}
          data-testid={`connector-${tile.id}-open`}
        >
          {open === tile.id ? t('connectors.close') : tile.state === 'off' ? t('connectors.setup') : t('connectors.manage')}
        </button>
      </div>
    </section>
    {i === panelAfter && panel}
    </Fragment>
  );
}
