// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageGalleryWidget — the image gallery (doc 86 §13).
 *
 * The field ask, verbatim: « juste afficher les images, sans texte rien —
 * affiche le vault où ya des images, et ça s'affiche point barre. » Vault
 * pills (only vaults that HOLD images), a thumbnail grid, nothing else.
 * Thumbnails are the STORED WebP derivatives (light, already paid for) —
 * original pixels are only read by the viewer, on double-click, which opens
 * with the whole vault as its filmstrip.
 *
 * Selection is a first-class citizen (field 2026-08-24): click selects,
 * Ctrl toggles, Shift ranges, Ctrl+A takes the loaded set, Escape clears.
 * A selection DRAGS into the chat as a typed image collection, and the
 * context menu carries the vault operations — send to chat, copy path,
 * show in explorer, move to another vault, delete (trash + forget).
 *
 * Three honest states (loading / error / data), paged fetches (48 per page,
 * a sentinel loads the next), every listener cleaned up. Page responses are
 * SEQUENCED: a vault switch mid-fetch discards the stale reply instead of
 * rendering vault A's thumbs under vault B's pill (review 2026-08-24).
 *
 * Two more doors, near AND far (field 2026-09-03):
 *  - an OS file dropped straight on the widget lands in the DISPLAYED vault
 *    — no picker, this widget already answers "where" (see galleryDropZone.ts
 *    for why that door is a NATIVE listener, not a React onDrop);
 *  - dragging a cell OUT onto the empty canvas pins it as a sticker at the
 *    drop point (CanvasCapture's own door reads the same MNEMO_IMAGES_MIME
 *    payload the chat-attachment drag already used) — no vault picker, the
 *    file is already IN one.
 * The displayed vault and its last category pill persist across an app
 * restart or a widget close/reopen, per vault (`chooseVault`/`setCategory`).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useFarView } from '../../hooks/useFarView';
import { useI18n } from '../../i18n/useI18n';
import { emitVaultTreeChanged } from '../../lib/vaultEvents';
import { THEIA_IMAGE_EXT_DOTTED } from '../../lib/imageExtensions';
import { withIpcTimeout as withTimeout } from '../../lib/ipcTimeout';
import { categoryIdForLabel, labelForSpineId, parseCreated, spineHuman, spineIdOfLabel } from '../../lib/theiaFormat';
import { MNEMO_IMAGES_MIME, type MnemoImageRef } from '../../lib/mnemoImagesDrag';
import { clampMenuIntoBox } from './imageGalleryMenu';
import { useGalleryDropZone } from './galleryDropZone';
import ExplorerSeen from './explorer/ExplorerSeen';
import { useSeenSearch } from './explorer/useSeenSearch';
import { NO_FILTER, type AddState, type DayGroup, type GalleryCategory, type GalleryFilter, type GalleryImage, type GalleryVault } from './imageGallery/galleryTypes';
import { AddFolderPanel, CategoryEditPanel, GalleryDropHint, GalleryFilterRow, GalleryPillRow, NewArrivalsChip, SelectionBar } from './imageGallery/GalleryPanels';
import { GalleryGrid, type CellHandlers } from './imageGallery/GalleryGrid';
import { DeleteConfirm, GalleryNearMenu, type MenuOps } from './imageGallery/GalleryMenus';
import { GalleryFarView } from './imageGallery/GalleryFarView';
import { useGalleryGhosts } from './imageGallery/useGalleryGhosts';

/** G28: while any vault still owes derivations, the pills are re-read at this
 *  cadence — the pass-end push is the primary signal, this is the belt for a
 *  gallery that mounted after it. */
const PENDING_POLL_MS = 10_000;

/** Persisted across app restarts and widget closes: the last-displayed vault,
 *  and — PER VAULT — its last category pill. Pinned/stars stay ephemeral
 *  (session-only): the field ask was specifically the category. */
const LAST_VAULT_KEY = 'mnemo:gallery-last-vault';
const CATEGORY_STORE_KEY = 'mnemo:gallery-category-by-vault';
const readCategoryMap = (): Record<string, string> => {
  try {
    const raw = localStorage.getItem(CATEGORY_STORE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (err) {
    console.warn('[ImageGallery] category store unreadable:', err);
    return {};
  }
};
const persistedCategoryFor = (workspaceId: string): string | null => readCategoryMap()[workspaceId] ?? null;
const persistCategoryFor = (workspaceId: string, spine: string | null): void => {
  const map = readCategoryMap();
  if (spine) map[workspaceId] = spine; else delete map[workspaceId];
  localStorage.setItem(CATEGORY_STORE_KEY, JSON.stringify(map));
};

const PAGE = 48;
/** Base64 thumbs held in state, at most — older ones drop to placeholders so a
 *  fully-scrolled 10k-image vault stays ~10 MB, not hundreds (review 2026-08-24). */
const KEEP_THUMBS = 576;

const dayKeyOf = (createdAt: string | null): string => {
  const d = createdAt ? parseCreated(createdAt) : null;
  return d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : '';
};

/** Consecutive same-day runs of the newest-first rows become sections. */
function groupByDay(images: GalleryImage[]): DayGroup[] {
  const dayGroups: DayGroup[] = [];
  images.forEach((img, idx) => {
    const key = dayKeyOf(img.createdAt);
    const last = dayGroups[dayGroups.length - 1];
    if (last && last.key === key) last.items.push({ img, idx });
    else dayGroups.push({ key, createdAt: img.createdAt, items: [{ img, idx }] });
  });
  return dayGroups;
}

/** A drop straight on the widget never opens the vault picker — a handful,
 *  like a paste (doc 87's MAX_ITEMS), never an archive dump. */
const MAX_DROP_ITEMS = 24;
const isDroppableImageFile = (file: File): boolean => {
  if (file.type.startsWith('image/')) return true;
  const ext = /\.[a-z0-9]{1,8}$/i.exec(file.name)?.[0]?.toLowerCase();
  return !!ext && (THEIA_IMAGE_EXT_DOTTED as readonly string[]).includes(ext);
};
/** Renderer-side read, no path API involved — the exact shape capture.toVault
 *  expects (doc 87's readFileToItem). This door never opens the vault picker:
 *  it always targets whichever vault is already on screen. */
const readDroppedFile = (file: File): Promise<{ bytesBase64: string; suggestedName: string; mime?: string }> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`unreadable: ${file.name}`));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve({
        bytesBase64: comma >= 0 ? result.slice(comma + 1) : result,
        suggestedName: file.name || 'image',
        mime: file.type || undefined,
      });
    };
    reader.readAsDataURL(file);
  });

type GalleryProps = Omit<WidgetShellProps, 'title' | 'icon' | 'children'> & {
  /**
   * Drawn inside another window (the explorer's Images tab, doc 174 lot 3):
   * no shell of its own and no far view — the host window owns both, and
   * swaps this whole tab out when it pulls away.
   */
  embedded?: boolean;
};

/** What the one-shot « add an image folder » reads from the widget and writes back. */
interface AddFolderInput {
  adding: AddState | null;
  setAdding: React.Dispatch<React.SetStateAction<AddState | null>>;
  t: ReturnType<typeof useI18n>['t'];
  vaults: GalleryVault[] | null;
  setVaults: (list: GalleryVault[]) => void;
  setPendingVaults: React.Dispatch<React.SetStateAction<string[]>>;
  pollRef: { current: ReturnType<typeof setInterval> | null };
  fetchVaults: () => Promise<GalleryVault[]>;
  chooseVault: (workspaceId: string | null) => void;
}

/** Whether the image engine can index; switches images on when only that is missing. False = the setup panel is shown. */
async function imagesReady(adding: AddState, setAdding: AddFolderInput['setAdding']): Promise<boolean> {
  const status = await withTimeout(window.mnemo.theia.status(), 'theia.status');
  if (!status?.success || !status.data) throw new Error(status?.error ?? 'theia status failed');
  if (!status.data.engineReady || !status.data.modelReady) {
    setAdding({ ...adding, phase: 'needsSetup', err: null });
    return false;
  }
  if (!status.data.config.enabled) {
    const en = await withTimeout(window.mnemo.theia.setEnabled(true), 'theia.setEnabled');
    if (!en?.success) throw new Error(en?.error ?? 'setEnabled failed');
  }
  return true;
}

/** Creates the vault under the workspace root; its folder on disk. */
async function createImageVault(adding: AddState): Promise<string> {
  const cfg = await withTimeout(window.mnemo.vault.getConfig(), 'vault.getConfig');
  const root = cfg?.rootPath;
  if (!root) throw new Error('no workspace root');
  const created = await withTimeout(window.mnemo.vault.create({
    parentDir: root, parentId: null,
    displayName: adding.name.trim(),
    type: 'CREATIVE', color: '#7c8ce0', icon: '🖼',
  }), 'vault.create');
  if (created?.success === false || !created?.manifest?.absolutePath) {
    throw new Error(created?.error ?? 'vault:create failed');
  }
  return created.manifest.absolutePath;
}

/** Points the new vault's DocWatch at the folder; a refusal rolls the vault back and throws. */
async function watchFolder(vaultPath: string, adding: AddState, t: AddFolderInput['t']): Promise<void> {
  const dw = await withTimeout(window.mnemo.vault.setDocWatch(vaultPath, {
    path: adding.folder, extensions: [...THEIA_IMAGE_EXT_DOTTED], depth: 5, enabled: true, lastSyncAt: null,
  }), 'vault.setDocWatch');
  if (dw?.success === false) {
    // Roll back OUR OWN seconds-old creation: an orphaned target-less
    // vault would make the retry create a same-name twin (review
    // 2026-08-24 — the one-shot transaction has no other owner).
    // deleteDocs:false — user files are never this rollback's to touch.
    try {
      await withTimeout(window.mnemo.vault.delete({ path: vaultPath, deleteDocs: false }), 'vault.delete');
      emitVaultTreeChanged({ reason: 'deleted' });
    } catch (rollbackErr) {
      console.warn('[ImageGallery] one-shot rollback failed (orphan vault left):', rollbackErr);
    }
    throw new Error(dw.error === 'TARGET_OVERLAP' ? t('theia.gallery.addOverlap') : (dw?.error ?? 'setDocWatch failed'));
  }
}

/** One census tick: the new vault counted is chosen and the poll ends; 18 ticks without it say « still working ». */
async function pollTick(input: AddFolderInput, createdName: string, preExisting: Set<string>, ticks: number): Promise<void> {
  const { pollRef, setAdding } = input;
  try {
    const list = await input.fetchVaults();
    input.setVaults(list);
    const mine = list.find(v => v.name === createdName && !preExisting.has(v.workspaceId));
    if (mine) {
      input.chooseVault(mine.workspaceId);
      setAdding(null);
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      return;
    }
  } catch (err) {
    // A failed tick is not a verdict — the next tick retries.
    console.warn('[ImageGallery] poll tick failed:', err);
  }
  if (ticks >= 18 && pollRef.current) {
    clearInterval(pollRef.current);
    pollRef.current = null;
    // Still ingesting (large folder, slow disk, a gated wave): say so.
    setAdding(prev => prev && prev.phase === 'done' ? { ...prev, phase: 'slow' } : prev);
  }
}

/** The one-shot « add an image folder » (doc 86 §13): a vault, its DocWatch target, then a census poll. */
async function addImageFolder(input: AddFolderInput): Promise<void> {
  const { adding, setAdding, pollRef } = input;
  if (!adding || adding.phase !== 'form' || !adding.name.trim()) return;
  setAdding({ ...adding, phase: 'busy', err: null });
  try {
    if (!(await imagesReady(adding, setAdding))) return;
    const vaultPath = await createImageVault(adding);
    await watchFolder(vaultPath, adding, input.t);
    emitVaultTreeChanged({ reason: 'created' });
    const createdName = adding.name.trim();
    // The pill row shows the newborn immediately — spinner until counted.
    input.setPendingVaults(prev => prev.includes(createdName) ? prev : [...prev, createdName]);
    // The new vault is whoever carries this name AND was not there before —
    // a pre-existing same-name vault must never be presented as the finished
    // import (review 2026-08-24: the poll matched by display name alone).
    const preExisting = new Set((input.vaults ?? []).map(v => v.workspaceId));
    setAdding({ ...adding, phase: 'done', err: null });
    if (pollRef.current) clearInterval(pollRef.current);
    let ticks = 0;
    pollRef.current = setInterval(async () => {
      ticks += 1;
      await pollTick(input, createdName, preExisting, ticks);
    }, 10_000);
  } catch (err) {
    setAdding(prev => prev
      ? { ...prev, phase: 'form', err: err instanceof Error ? err.message : String(err) }
      : prev);
  }
}

export default function ImageGalleryWidget({ embedded = false, ...props }: GalleryProps) {
  const { t } = useI18n();
  const [vaults, setVaults] = useState<GalleryVault[] | null>(null);
  const [vaultsError, setVaultsError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** Read inside async code instead of the `selected` closure — a plain ref
   *  mirror avoids re-creating loadVaults every switch (rule 10's cousin). */
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selected;
  const [images, setImages] = useState<GalleryImage[]>([]);
  const [total, setTotal] = useState(0);
  /**
   * Whether `total` has been ANSWERED for the vault currently on screen.
   *
   * 🚨 `total` is a plain number because the near view only ever compares it
   * (`images.length < total`), and it is reset to 0 on every vault/filter
   * switch. The DISTANCE view draws it, and there a 0 nobody measured is the
   * most convincing lie on the board: between the vault census landing and the
   * first page coming back, the sheet printed a big « 0 » and « no images » for
   * a vault whose own pill had just said 1 240. `ImageGalleryFar` already
   * separates the two (`total: null` → « — » + spinner); it was this widget
   * that had nothing to tell it apart with, because it guarded on `vaults`
   * alone — which says the LIST arrived, not the count.
   */
  const [totalKnown, setTotalKnown] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  /** Monotonic page-request id — only the LATEST request owns the grid. */
  const reqSeqRef = useRef(0);
  const [adding, setAdding] = useState<AddState | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Image selection (chronicleIds) — the vault ops' subject ─────────────
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const anchorRef = useRef<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; moveOpen: boolean } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // ── Category pills (emergent DYNAMIC_IMG_* spines) + live-arrival chip ──
  const [categories, setCategories] = useState<GalleryCategory[] | null>(null);
  const [filter, setFilter] = useState<GalleryFilter>(NO_FILTER);
  /** Images that landed (index pass settled) while the user was scrolled deep
   *  — surfaced as a « n new » chip instead of yanking the grid to the top. */
  const [pendingNew, setPendingNew] = useState(0);
  const gridScrollRef = useRef<HTMLDivElement>(null);
  // ── Category rename/merge (doc 86 §11's promised tooling) ───────────────
  /** Right-click a category pill → this inline panel. ONE input: a NEW name
   *  renames the category, an EXISTING category's name merges into it (the
   *  hint says which before anything is written). */
  const [catEdit, setCatEdit] = useState<{ spine: string; draft: string } | null>(null);
  const [catBusy, setCatBusy] = useState(false);

  /** The category the typed name means: names are compared as SHOWN (translated). */
  const catIdOf = (draft: string): string => categoryIdForLabel(draft.trim(), (categories ?? []).map(c => c.spine));
  const mergeTargetOf = (draft: string): GalleryCategory | null => {
    const id = catIdOf(draft);
    if (!draft.trim() || !catEdit || id === catEdit.spine) return null;
    return (categories ?? []).find(c => c.spine === id) ?? null;
  };

  const applyCatRename = async () => {
    if (!catEdit || catBusy || !selected || !catEdit.draft.trim()) return;
    const targetId = catIdOf(catEdit.draft);
    // The name it already shows: nothing to rename (it used to become a new id).
    if (targetId === catEdit.spine) { setCatEdit(null); return; }
    // Into a category that exists or a bank one: sent as the words main folds
    // back to THAT id, never the translated name (which folds to another).
    const typed = catEdit.draft.trim();
    const toLabel = spineIdOfLabel(typed) === targetId ? typed : labelForSpineId(targetId);
    setCatBusy(true);
    try {
      const res = await withTimeout(window.mnemo.theia.spineRename({
        workspaceId: selected, fromSpine: catEdit.spine, toLabel,
      }), 'spineRename');
      if (!res?.success || !res.data) {
        throw new Error(res?.error === 'EMPTY_SPINE_LABEL' ? t('theia.gallery.dSpineEmpty') : (res?.error ?? 'spineRename failed'));
      }
      setNotice(t('theia.gallery.dSaved'));
      setCatEdit(null);
      // Unfiltered page 0 refreshes the pills (old pill gone, target grown).
      // The renamed/merged spine id no longer exists — a remembered filter
      // pointing at it must not survive as a silently-dead category.
      setFilter(f => ({ ...f, spine: null }));
      persistCategoryFor(selected, null);
      if (filter.spine === null) void loadPage(selected, 0, { ...filter, spine: null });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setCatBusy(false);
    }
  };

  /** A category-pill click: updates the live filter AND remembers it for this
   *  vault, so the same pill is still pressed next time the vault (or the
   *  app) reopens. */
  const setCategory = useCallback((spine: string | null) => {
    setFilter(f => ({ ...f, spine }));
    if (selected) persistCategoryFor(selected, spine);
  }, [selected]);

  // ── Thumbnail size — the human picks the zoom (field 2026-08-25) ────────
  const [cellSize, setCellSize] = useState<number>(function readCellSize() {
    const stored = Number(localStorage.getItem('mnemo:gallery-cell'));
    return Number.isFinite(stored) && stored >= 84 && stored <= 220 ? stored : 108;
  });
  useEffect(() => { localStorage.setItem('mnemo:gallery-cell', String(cellSize)); }, [cellSize]);

  // ── Pending arrivals (field 2026-08-25: « un délai assez long ») ────────
  const { setGhostMap, ghostCells, pendingHere, addGhosts, pendingVaults, setPendingVaults } = useGalleryGhosts(selected, vaults);
  /** Transient operation feedback (copied / deleted / moved / imported). */
  const [notice, setNotice] = useState<string | null>(null);
  const [busyOp, setBusyOp] = useState(false);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5_000);
    return () => clearTimeout(timer);
  }, [notice]);

  // The post-add poll self-clears; unmount must clear it too (rule 10).
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  const fetchVaults = useCallback(async function fetchVaultsImpl(): Promise<GalleryVault[]> {
    const res = await withTimeout(window.mnemo.theia.galleryVaults(), 'galleryVaults');
    if (!res?.success || !res.data) throw new Error(res?.error ?? 'galleryVaults failed');
    return res.data.vaults;
  }, []);

  /** Switch the displayed vault AND restore ITS remembered category in the
   *  SAME state update — one render, so the page-load effect below fires
   *  once per switch instead of once with the stale filter and once with
   *  the restored one. */
  const chooseVault = useCallback(function chooseVaultImpl(workspaceId: string | null) {
    // Another vault's pills are never this one's: they wait for its first page.
    if (workspaceId !== selectedRef.current) setCategories(null);
    setSelected(workspaceId);
    setFilter(workspaceId ? { ...NO_FILTER, spine: persistedCategoryFor(workspaceId) } : NO_FILTER);
    if (workspaceId) localStorage.setItem(LAST_VAULT_KEY, workspaceId);
  }, []);

  const loadVaults = useCallback(async function loadVaultsImpl() {
    setVaultsError(null);
    setVaults(null);
    try {
      const list = await fetchVaults();
      setVaults(list);
      // A selection already in the ref (an in-session switch) wins if it still
      // exists; otherwise the LAST vault from a previous app/widget life is
      // tried before falling back to the first — a stale id (its vault since
      // deleted) must never be presented as chosen.
      const remembered = selectedRef.current ?? localStorage.getItem(LAST_VAULT_KEY);
      const resolved = (remembered && list.some(v => v.workspaceId === remembered))
        ? remembered
        : (list[0]?.workspaceId ?? null);
      setSelected(resolved);
      setFilter(resolved ? { ...NO_FILTER, spine: persistedCategoryFor(resolved) } : NO_FILTER);
      if (resolved) localStorage.setItem(LAST_VAULT_KEY, resolved);
    } catch (err) {
      setVaultsError(err instanceof Error ? err.message : String(err));
      setVaults([]);
    }
  }, [fetchVaults]);

  useEffect(() => { void loadVaults(); }, [loadVaults]);

  // G28: re-read the pills while something is still owed, and stop the
  // moment nothing is (or the widget unmounts — rule 10). The pass-end push
  // remains the primary signal; a failed tick is not a verdict.
  const anyPending = (vaults ?? []).some(v => (v.pending ?? 0) > 0);
  useEffect(() => {
    if (!anyPending) return;
    const timer = setInterval(() => {
      fetchVaults()
        .then(list => setVaults(list))
        .catch(err => console.warn('[ImageGallery] pending poll failed:', err));
    }, PENDING_POLL_MS);
    return () => clearInterval(timer);
  }, [anyPending, fetchVaults]);

  const loadPage = useCallback(async function loadPageImpl(workspaceId: string, offset: number, f: GalleryFilter) {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setPageError(null);
    try {
      const res = await withTimeout(
        window.mnemo.theia.galleryImages({
          workspaceId, offset, limit: PAGE,
          ...(f.spine ? { spine: f.spine } : {}),
          ...(f.pinned ? { pinnedOnly: true } : {}),
          ...(f.stars != null ? { minRating: f.stars } : {}),
        }),
        'galleryImages');
      if (seq !== reqSeqRef.current) return; // a newer request owns the grid
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'galleryImages failed');
      const data = res.data;
      // The COUNT rides the first page only; later pages return null (the
      // total cannot change mid-scroll) and the stored one stands.
      if (data.total != null) { setTotal(data.total); setTotalKnown(true); }
      // Category pills ride every first page, filtered or not: taken from
      // unfiltered pages only, a gallery reopened on a remembered category
      // never had them, and the « All » that clears it was gone (2026-10-21).
      // A null (a core without the spine index) keeps what is on screen.
      if (offset === 0 && data.categories != null) setCategories(data.categories);
      if (offset === 0) setPendingNew(0);
      setImages(prev => {
        const next = offset === 0 ? data.images : [...prev, ...data.images];
        // Evict base64 far behind the append point — the metadata (path, name,
        // click-to-open) stays; a scrolled-back cell degrades to a placeholder.
        for (let i = 0; i < next.length - KEEP_THUMBS; i++) {
          const cell = next[i];
          if (cell?.thumbDataUrl) next[i] = { ...cell, thumbDataUrl: null };
        }
        return next;
      });
    } catch (err) {
      if (seq === reqSeqRef.current) setPageError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === reqSeqRef.current) setLoading(false);
    }
  }, []);

  // Vault or filter switch → fresh first page, selection cleared (ids are
  // per-vault; a filtered range-select over stale rows would lie). A vault
  // pill clears the filter in the SAME batch, so this runs once per switch.
  useEffect(() => {
    if (!selected) return;
    setImages([]);
    setTotal(0);
    // The count belongs to the vault being LEFT — until the new one answers,
    // nobody has measured anything (see `totalKnown`).
    setTotalKnown(false);
    setPicked(new Set());
    anchorRef.current = null;
    setMenu(null);
    setPendingNew(0);
    // ghostMap is NOT cleared here: the wait is per-vault and survives the
    // switch — coming back must still show what is on its way.
    void loadPage(selected, 0, filter);
  }, [selected, filter, loadPage]);

  // Infinite scroll: the sentinel under the grid pulls the next page.
  useEffect(function watchSentinel() {
    const el = sentinelRef.current;
    if (!el || !selected || loading) return;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some(e => e.isIntersecting)) return;
      if (images.length < total) void loadPage(selected, images.length, filter);
    }, { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, [selected, filter, images.length, total, loading, loadPage]);

  // ── Live arrival: an index pass settled somewhere → refresh the pills; if
  //    OUR vault grew, show the new images (reload when the user is at the
  //    top, a « n new » chip when they are scrolled deep). The ref-hop keeps
  //    ONE subscription while the handler always sees fresh state (rule 10).
  const onIndexedRef = useRef<() => void>(() => {});
  onIndexedRef.current = function refreshAfterIndex() {
    void (async () => {
      const prevCounts = new Map((vaults ?? []).map(v => [v.workspaceId, v.count]));
      let list: GalleryVault[];
      try { list = await fetchVaults(); } catch (err) {
        console.warn('[ImageGallery] post-index pill refresh failed:', err);
        return;
      }
      setVaults(list);
      // EVERY vault that grew sheds its ghosts — not just the displayed one
      // (the wait is per-vault, and so is its resolution).
      const grown = list.filter(v => v.count > (prevCounts.get(v.workspaceId) ?? 0)).map(v => v.workspaceId);
      if (grown.length > 0) {
        setGhostMap(prev => {
          const next = { ...prev };
          for (const w of grown) delete next[w];
          return Object.keys(next).length === Object.keys(prev).length ? prev : next;
        });
      }
      if (!selected) { setSelected(list[0]?.workspaceId ?? null); return; }
      const mine = list.find(v => v.workspaceId === selected);
      if (!mine) return;
      const diff = mine.count - (prevCounts.get(selected) ?? 0);
      if (diff <= 0) return; // the pass fed another vault (or aux only)
      if (images.length <= PAGE) void loadPage(selected, 0, filter);
      else setPendingNew(prev => prev + diff);
    })();
  };
  useEffect(() => {
    const off = window.mnemo.theia.onIndexed(() => onIndexedRef.current());
    // Boot: the widget can mount while the vault stream is still mounting —
    // the first census answers « no images » honestly but INCOMPLETELY. The
    // mount-settled push re-reads with the same grew-or-chip logic.
    const offMounted = window.mnemo.vault.onAllMounted(() => onIndexedRef.current());
    return () => { off(); offMounted(); };
  }, []);

  // Order-proof belt: if the push fired BEFORE this widget subscribed (fast
  // boot, widget opened late in the stream), an empty-but-errorless census
  // re-reads on a bounded ladder instead of standing as a verdict forever.
  const emptyRetryRef = useRef(0);
  useEffect(function retryEmptyCensus() {
    if (vaults === null || vaults.length > 0 || vaultsError) { emptyRetryRef.current = 0; return; }
    const delays = [3_000, 8_000, 15_000, 30_000];
    const d = delays[emptyRetryRef.current];
    if (d === undefined) return; // ladder exhausted — the empty state stands
    const timer = setTimeout(async () => {
      emptyRetryRef.current += 1;
      try {
        const list = await fetchVaults();
        setVaults(list); // a fresh [] re-arms the next rung (new reference)
        if (list.length > 0) setSelected(prev => prev ?? list[0]?.workspaceId ?? null);
      } catch (err) {
        console.warn('[ImageGallery] boot-gap retry failed:', err);
      }
    }, d);
    return () => clearTimeout(timer);
  }, [vaults, vaultsError, fetchVaults]);

  const showNewImages = () => {
    if (!selected) return;
    setPendingNew(0);
    gridScrollRef.current?.scrollTo({ top: 0 });
    void loadPage(selected, 0, filter);
  };

  // ── The human layer on the cells: quick-fav / pin icons + the edit widget ──
  /** Writes one patch and reconciles: local row patch when no filter cares,
   *  a page-0 reload when the active filter's own axis changed (a row that
   *  stops matching must LEAVE, not linger). */
  const writeQuick = async (ids: number[], patch: { rating?: number | null; pinned?: boolean }) => {
    if (!selected) return;
    try {
      const res = await withTimeout(window.mnemo.theia.imageMetaSet({
        workspaceId: selected, chronicleIds: ids, patch,
      }), 'imageMetaSet');
      if (!res?.success) throw new Error(res?.error ?? 'imageMetaSet failed');
      const filterCares = (patch.pinned !== undefined && filter.pinned)
        || (patch.rating !== undefined && filter.stars != null);
      if (filterCares) {
        void loadPage(selected, 0, filter);
      } else {
        setImages(prev => prev.map(i => ids.includes(i.chronicleId)
          ? {
              ...i,
              ...(patch.rating !== undefined ? { rating: patch.rating } : {}),
              ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
            }
          : i));
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const quickPin = (img: GalleryImage) =>
    writeQuick([img.chronicleId], { pinned: !img.pinned });

  /** Right-click « Modifier… » → a separate edit widget; several selected →
   *  it opens on the whole selection as a filmstrip (field 2026-08-24). */
  const openEditor = () => {
    if (!selected) return;
    const items = images
      .filter(i => picked.has(i.chronicleId))
      .map(i => ({ chronicleId: i.chronicleId, fileName: i.fileName, filePath: i.filePath }));
    if (items.length === 0) return;
    window.dispatchEvent(new CustomEvent('mnemo:edit-images', { detail: { workspaceId: selected, items } }));
    setMenu(null);
  };

  // The edit widget's writes come home: patch rows in place, and a SPINE
  // change re-reads (pills, categories and any active filter must follow).
  useEffect(() => {
    const onMetaChanged = (e: Event) => {
      const d = (e as CustomEvent).detail as {
        workspaceId?: string; ids?: number[]; spineChanged?: boolean;
        patch?: { rating?: number | null; pinned?: boolean };
      } | undefined;
      if (!d || d.workspaceId !== selected) return;
      const axisChanged = (d.patch?.pinned !== undefined && filter.pinned)
        || (d.patch?.rating !== undefined && filter.stars != null);
      if (d.spineChanged || axisChanged) {
        void loadPage(selected, 0, filter);
        return;
      }
      const ids = new Set(d.ids ?? []);
      if (ids.size === 0 || !d.patch) return;
      const patch = d.patch;
      setImages(prev => prev.map(i => ids.has(i.chronicleId)
        ? {
            ...i,
            ...(patch.rating !== undefined ? { rating: patch.rating } : {}),
            ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
          }
        : i));
    };
    window.addEventListener('mnemo:images-meta-changed', onMetaChanged);
    return () => window.removeEventListener('mnemo:images-meta-changed', onMetaChanged);
  }, [selected, filter, loadPage]);

  // ── Selection mechanics ─────────────────────────────────────────────────
  const cellClick = (e: React.MouseEvent, img: GalleryImage, idx: number) => {
    setMenu(null);
    if (e.shiftKey && anchorRef.current !== null) {
      const a = Math.min(anchorRef.current, idx);
      const b = Math.max(anchorRef.current, idx);
      const range = images.slice(a, b + 1).map(i => i.chronicleId);
      setPicked(prev => e.ctrlKey || e.metaKey ? new Set([...prev, ...range]) : new Set(range));
      return; // shift keeps the anchor — a second shift-click re-ranges
    }
    if (e.ctrlKey || e.metaKey) {
      setPicked(prev => {
        const next = new Set(prev);
        if (next.has(img.chronicleId)) next.delete(img.chronicleId);
        else next.add(img.chronicleId);
        return next;
      });
    } else {
      setPicked(new Set([img.chronicleId]));
    }
    anchorRef.current = idx;
  };

  /** The refs (path + thumb) of the CURRENT selection — the drag/chat payload. */
  const pickedRefs = (extra?: GalleryImage): MnemoImageRef[] => {
    const ids = new Set(picked);
    if (extra) ids.add(extra.chronicleId);
    return images
      .filter((i): i is GalleryImage & { filePath: string } => ids.has(i.chronicleId) && !!i.filePath)
      .map(i => ({ filePath: i.filePath, fileName: i.fileName, thumbDataUrl: i.thumbDataUrl }));
  };
  const pickedPaths = (): string[] => pickedRefs().map(r => r.filePath);

  const onCellDragStart = (e: React.DragEvent, img: GalleryImage) => {
    // Dragging an unselected cell selects it — the drag carries what you see.
    let refs: MnemoImageRef[];
    if (picked.has(img.chronicleId)) refs = pickedRefs();
    else { setPicked(new Set([img.chronicleId])); refs = pickedRefs(img).filter(r => r.filePath === img.filePath); }
    if (refs.length === 0) { e.preventDefault(); return; }
    e.dataTransfer.setData(MNEMO_IMAGES_MIME, JSON.stringify(refs));
    e.dataTransfer.setData('text/plain', refs.map(r => r.filePath).join('\n'));
    e.dataTransfer.effectAllowed = 'copy';
  };

  // ── Drop-to-import: an OS file (or a browser image) dropped straight on the
  //    gallery lands in the DISPLAYED vault — no picker, the widget you are
  //    looking at already answers "where". Handled by useGalleryDropZone's
  //    NATIVE listeners (doc 96 §10.1) — a React onDrop prop here would
  //    silently never fire, because the canvas's own native drop listener
  //    (CanvasCapture) sits below the app's React root and settles the
  //    event first.
  const importDroppedFiles = useCallback(async function importDroppedFilesImpl(allFiles: File[]) {
    if (!selected) return;
    const files = allFiles.filter(isDroppableImageFile).slice(0, MAX_DROP_ITEMS);
    if (files.length === 0) {
      // The overlay invited the drop; swallowing it read as a dead control.
      if (allFiles.length > 0) setNotice(t('theia.gallery.dropNoImages'));
      return;
    }
    setBusyOp(true);
    try {
      // One unreadable file must not sink the batch: the readable ones go.
      const read = await Promise.allSettled(files.map(readDroppedFile));
      const items = read.flatMap(r => (r.status === 'fulfilled' ? [r.value] : []));
      const unreadable = read.flatMap(r => (r.status === 'rejected' ? [r.reason] : []));
      for (const reason of unreadable) console.warn('[Gallery] dropped file skipped:', reason);
      let saved = 0;
      let failed = unreadable.length;
      let firstError: string | null = unreadable.length > 0 ? String(unreadable[0] instanceof Error ? unreadable[0].message : unreadable[0]) : null;
      if (items.length > 0) {
        const res = await withTimeout(window.mnemo.capture.toVault({ workspaceId: selected, items }), 'capture.toVault');
        if (!res?.success || !res.data) throw new Error(res?.error ?? 'capture failed');
        saved = res.data.saved;
        failed += res.data.failed.length;
        firstError ??= res.data.failed[0]?.error ?? null;
        if (saved > 0) addGhosts(selected, saved);
      }
      // One notice for the whole drop: what landed AND what did not. Two
      // notices in a row left only the last one on screen — a partial
      // success read as a plain failure.
      if (failed === 0) {
        setNotice(t('theia.gallery.opImported').replace('{n}', String(saved)));
      } else {
        const line = t('theia.gallery.dropPartial').replace('{saved}', String(saved)).replace('{failed}', String(failed));
        setNotice(firstError ? `${line} — ${firstError}` : line);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyOp(false);
    }
  }, [selected, addGhosts, t]);

  /** State-tracked (not a plain ref): near/far swap the whole subtree, and a
   *  ref that never re-renders would not tell the zone hook a new element
   *  arrived (doc 96 §10.1's own lesson). */
  const [dropZoneEl, setDropZoneEl] = useState<HTMLDivElement | null>(null);
  const dragOver = useGalleryDropZone(dropZoneEl, {
    enabled: !!selected,
    onFiles: (files) => { void importDroppedFiles(files); },
  });

  // Keyboard on the grid container: Ctrl+A / Escape / Delete (rule 10 — React
  // handler on our own element, no window listener to clean).
  const onGridKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setPicked(new Set(images.map(i => i.chronicleId)));
    } else if (e.key === 'Escape') {
      setPicked(new Set());
      setMenu(null);
      setConfirmOpen(false);
    } else if (e.key === 'Delete' && picked.size > 0) {
      e.preventDefault();
      requestDelete();
    }
  };

  // ── Context menu (positioned INSIDE the widget: the canvas plane is
  //    transformed, so client coords are rescaled against our own rect) ────
  const onCellContextMenu = (e: React.MouseEvent, img: GalleryImage, idx: number) => {
    e.preventDefault();
    if (!picked.has(img.chronicleId)) { setPicked(new Set([img.chronicleId])); anchorRef.current = idx; }
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const scale = rect.width > 0 && el.offsetWidth > 0 ? rect.width / el.offsetWidth : 1;
    setMenu({ x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale, moveOpen: false });
  };

  /**
   * The same menu, from the contact sheet. There `menu.x/y` are SCREEN
   * coordinates: the far menu is portaled out of the plane (ContextMenuShell),
   * because anything rendered inside it is painted at the board's zoom and a
   * menu at 22 % is a grey smudge (doc 59 §6.7).
   */
  const onFarCellContextMenu = (id: number, clientX: number, clientY: number) => {
    const idx = images.findIndex(i => i.chronicleId === id);
    if (idx < 0) return;
    setPicked(new Set([id]));
    anchorRef.current = idx;
    setMenu({ x: clientX, y: clientY, moveOpen: false });
  };

  // The menu opens AT the click, then is pulled back inside the widget.
  //
  // Only the top-left corner was clamped (`Math.max(4, …)`), so a right-click
  // near the right or bottom edge put the menu past the widget's box — and this
  // widget clips (`overflow: hidden`), so the entries were simply cut off and
  // read as « la modale est cachée » (field 2026-08-25). Measured rather than
  // estimated: the size changes when the « Déplacer vers » submenu unfolds, which
  // is exactly the case that overflows a short widget, so `menu.moveOpen` is a
  // dependency. Position stays widget-local — the canvas plane is transformed,
  // and a portal to <body> would land at the wrong place (the 2.7 lesson).
  useLayoutEffect(function clampMenuIntoWidget() {
    const el = menuRef.current;
    const box = rootRef.current;
    if (!menu || !el || !box) return;
    const { x, y } = clampMenuIntoBox(
      menu,
      { w: el.offsetWidth, h: el.offsetHeight },
      { w: box.clientWidth, h: box.clientHeight },
    );
    if (x !== menu.x || y !== menu.y) setMenu(m => (m ? { ...m, x, y } : m));
    // `menu` alone is enough: unfolding the submenu replaces the object, so the
    // measurement re-runs on the taller menu. The corrected position replaces it
    // once more and the second pass is a no-op — it converges, it does not loop.
  }, [menu]);

  // ── Vault operations ────────────────────────────────────────────────────
  const sendToChat = () => {
    const refs = pickedRefs();
    if (refs.length === 0) return;
    window.dispatchEvent(new CustomEvent('mnemo:attach-images', { detail: { images: refs } }));
    setMenu(null);
  };

  const copyPaths = async () => {
    const paths = pickedPaths();
    if (paths.length === 0) return;
    try {
      // Electron's clipboard via IPC — navigator.clipboard silently rejects
      // in this context (field 2026-08-24: « copie path idem »).
      const res = await withTimeout(window.mnemo.dialog.copyText(paths.join('\n')), 'copyText');
      setNotice(res?.success ? t('theia.gallery.opCopied') : (res?.error ?? 'copy failed'));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
    setMenu(null);
  };

  const revealInExplorer = async () => {
    const [only] = pickedPaths();
    if (!only || pickedPaths().length !== 1) return;
    const res = await withTimeout(window.mnemo.dialog.openInOS(only), 'openInOS');
    if (!res?.success) setNotice(res?.error ?? 'openInOS failed');
    setMenu(null);
  };

  /** Refresh pills + drop ONLY the ids the op actually settled (a failed item
   *  is still on disk and still chronicled — erasing it from the grid would
   *  fabricate a deletion, review 2026-08-24). */
  const afterRemoval = async (succeededIds: Set<number>) => {
    setImages(prev => prev.filter(i => !succeededIds.has(i.chronicleId)));
    setTotal(prev => Math.max(0, prev - succeededIds.size));
    setPicked(new Set());
    try { setVaults(await fetchVaults()); } catch (err) { console.warn('[ImageGallery] pill refresh failed:', err); }
  };
  /** Map an op's failed PATHS back to the surviving chronicle ids. */
  const succeededOf = (failed: Array<{ path: string }>): Set<number> => {
    const failedPaths = new Set(failed.map(f => f.path));
    return new Set(images
      .filter(i => picked.has(i.chronicleId) && i.filePath && !failedPaths.has(i.filePath))
      .map(i => i.chronicleId));
  };

  // The human decides: trash (never a permanent unlink) + the vault forgets.
  // Our own themed panel — the native confirm() wears Chromium's package-name
  // chrome and no theme (field 2026-08-24: « modale personnalisée stp »).
  const [confirmOpen, setConfirmOpen] = useState(false);
  const requestDelete = () => {
    if (!selected || picked.size === 0 || busyOp) return;
    setMenu(null);
    setConfirmOpen(true);
  };

  const deleteSelection = async () => {
    if (!selected || picked.size === 0 || busyOp) return;
    const refs = pickedRefs();
    if (refs.length === 0) return;
    setBusyOp(true);
    setConfirmOpen(false);
    setMenu(null);
    try {
      const res = await withTimeout(window.mnemo.theia.galleryDelete({
        workspaceId: selected, filePaths: refs.map(r => r.filePath),
      }), 'galleryDelete');
      if (!res?.success || !res.data) throw new Error(res?.error === 'NO_IMAGE_TARGET' ? t('theia.gallery.noTarget') : (res?.error ?? 'galleryDelete failed'));
      await afterRemoval(succeededOf(res.data.failed));
      setNotice(t('theia.gallery.opDeleted').replace('{n}', String(res.data.deleted)));
      const firstFail = res.data.failed[0];
      if (firstFail) setNotice(`${res.data.failed.length} × ${firstFail.error}`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyOp(false);
    }
  };

  const moveSelection = async (toWorkspaceId: string) => {
    if (!selected || picked.size === 0 || busyOp) return;
    const refs = pickedRefs();
    if (refs.length === 0) return;
    setBusyOp(true);
    setMenu(null);
    try {
      const res = await withTimeout(window.mnemo.theia.galleryMove({
        fromWorkspaceId: selected, toWorkspaceId, filePaths: refs.map(r => r.filePath),
      }), 'galleryMove');
      if (!res?.success || !res.data) throw new Error(res?.error === 'NO_IMAGE_TARGET' ? t('theia.gallery.noTarget') : (res?.error ?? 'galleryMove failed'));
      await afterRemoval(succeededOf(res.data.failed));
      setNotice(res.data.moved > 0
        ? t('theia.gallery.opMoved').replace('{n}', String(res.data.moved))
        : (res.data.failed[0]?.error ?? t('theia.gallery.noTarget')));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyOp(false);
    }
  };

  const importPhotos = async () => {
    if (!selected || busyOp) return;
    setBusyOp(true);
    try {
      const res = await window.mnemo.theia.galleryImport({ workspaceId: selected });
      if (!res?.success) {
        setNotice(res?.error === 'NO_IMAGE_TARGET' ? t('theia.gallery.noTarget') : (res?.error ?? 'import failed'));
      } else {
        const imported = res.data?.imported ?? 0;
        if (imported > 0) {
          setNotice(t('theia.gallery.opImported').replace('{n}', String(imported)));
          if (selected) addGhosts(selected, imported); // ingestion runs — show the wait
        }
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyOp(false);
    }
  };

  // ── The one-shot « add an image folder » (doc 86 §13) ───────────────────
  const pickFolder = async () => {
    const folder = await window.mnemo.dialog.selectFolder();
    if (!folder) return;
    const base = folder.split(/[\\/]/).filter(Boolean).pop() ?? 'Images';
    setAdding({ folder, name: base, phase: 'form', err: null });
  };

  const createAndIndex = async () => {
    await addImageFolder({ adding, setAdding, t, vaults, setVaults, setPendingVaults, pollRef, fetchVaults, chooseVault });
  };

  // Double-click keeps the user HOME: the in-app viewer opens with the WHOLE
  // vault selection as its filmstrip, starting on the clicked image.
  const open = (img: GalleryImage) => {
    const paths = images.map(i => i.filePath).filter((p): p is string => !!p);
    if (paths.length === 0 || !img.filePath) return;
    const startIndex = Math.max(0, paths.indexOf(img.filePath));
    window.dispatchEvent(new CustomEvent('mnemo:open-images', { detail: { paths, startIndex } }));
    setMenu(null);
  };

  const otherVaults = (vaults ?? []).filter(v => v.workspaceId !== selected);

  // The timeline: rows arrive newest-first (id DESC ≈ ingestion order), so
  // consecutive same-day runs become sections. The FLAT idx rides along —
  // the shift-range and the viewer both live on the flat list.
  const dayGroups = groupByDay(images);
  const dayLabelOf = (createdAt: string | null): string | null => {
    const d = createdAt ? parseCreated(createdAt) : null;
    if (!d) return null;
    const now = new Date();
    const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
    if (days === 0) return t('theia.gallery.today');
    if (days === 1) return t('theia.gallery.yesterday');
    return d.toLocaleDateString();
  };
  /**
   * Distance turns the gallery into a contact sheet. The tool (pills, filters,
   * ratings, the growing page) stops being legible long before the pictures do.
   */
  // The hook is called either way: hook order cannot depend on a prop.
  const farView = useFarView(props.id);
  const far = farView && !embedded;

  // « Montre-moi » (doc 174 §8, lot 3): pictures found by what they show, in
  // the vault on screen, or every vault when none is chosen.
  const [seekQuery, setSeekQuery] = useState('');
  const { seen, paths: seenPaths } = useSeenSearch({
    query: seekQuery, workspaceIds: selected ? [selected] : null, folder: null, mediaKey: null, nameOnly: false, debounceMs: 350,
  });
  // `menu.x/y` is widget-local up close and screen-space far away: a menu
  // opened in one view has no valid position in the other.
  useEffect(() => { setMenu(null); }, [far]);

  const openFirstPicked = () => {
    const first = images.find(i => picked.has(i.chronicleId));
    if (first) open(first);
  };
  const toggleMove = () => setMenu(m => m ? { ...m, moveOpen: !m.moveOpen } : m);
  /** The menu's rows, near and far: the same operations. */
  const menuOps: MenuOps = {
    onOpenFirst: openFirstPicked, onSendToChat: sendToChat, onEdit: openEditor, onCopyPaths: copyPaths,
    onReveal: revealInExplorer, onToggleMove: toggleMove, onMove: moveSelection, onDelete: requestDelete,
  };
  const cellHandlers: CellHandlers = {
    onClick: cellClick, onOpen: open, onContextMenu: onCellContextMenu, onDragStart: onCellDragStart,
    onRate: writeQuick, onPin: quickPin,
  };
  const openById = (id: number) => { const img = images.find(i => i.chronicleId === id); if (img) open(img); };
  // The gallery's own pager, called from the sheet's scroll: same
  // pages, same 576-thumbnail eviction, so the far view costs what the
  // near one costs and never grows its own pile.
  const needMore = () => {
    if (selected && !loading && images.length < total) {
      void loadPage(selected, images.length, filter);
    }
  };
  const resetAndReload = () => { setFilter(NO_FILTER); setCategories(null); setSelected(null); void loadVaults(); };
  const closeMenuOutside = (e: React.MouseEvent) => { if (menu && !(e.target as HTMLElement).closest('[data-gallery-menu]')) setMenu(null); };
  const retryPage = () => { if (selected) void loadPage(selected, images.length, filter); };
  const editCategory = (spine: string) => setCatEdit({ spine, draft: spineHuman(spine) });
  const closeConfirm = () => setConfirmOpen(false);

  return (
    <GalleryFrame embedded={embedded} shell={props} title={t('theia.gallery.title').toUpperCase()}>
      {far ? (
        <GalleryFarView
          vaults={vaults} totalKnown={totalKnown} total={total} selected={selected} onSelectVault={chooseVault}
          images={images} onOpen={openById} onNeedMore={needMore} loading={loading} pendingNew={pendingNew}
          onDropFiles={importDroppedFiles} onCellContextMenu={onFarCellContextMenu}
          menu={menu} onCloseMenu={() => setMenu(null)}
          picked={picked} otherVaults={otherVaults} ops={menuOps}
          confirmOpen={confirmOpen} onCancelConfirm={closeConfirm} onConfirmDelete={deleteSelection} t={t}
        />
      ) : (
      <div
        ref={(node) => { rootRef.current = node; setDropZoneEl(node); }}
        style={{ display: 'flex', flexDirection: 'column', height: '100%', position: 'relative', outline: 'none' }}
        tabIndex={0}
        onKeyDown={onGridKeyDown}
        onMouseDown={closeMenuOutside}
      >
        {dragOver && selected && (
          <GalleryDropHint vaultName={vaults?.find(v => v.workspaceId === selected)?.name ?? ''} t={t} />
        )}
        <GalleryPillRow
          vaults={vaults} selected={selected} pendingVaults={pendingVaults}
          seekQuery={seekQuery} onSeek={setSeekQuery} busyOp={busyOp} adding={!!adding}
          onChooseVault={chooseVault} onImportPhotos={importPhotos} onPickFolder={pickFolder}
          onCloseAdding={() => setAdding(null)} onRefresh={resetAndReload} t={t}
        />

        {seekQuery.trim() && (
          <div style={{ padding: '0 12px 8px' }}>
            <ExplorerSeen seen={seen} t={t} onOpen={(i) => {
              window.dispatchEvent(new CustomEvent('mnemo:open-images', { detail: { paths: seenPaths, startIndex: i } }));
            }} />
          </div>
        )}

        {selected && (
          <GalleryFilterRow
            categories={categories} filter={filter} setFilter={setFilter} setCategory={setCategory}
            onEditCategory={editCategory} cellSize={cellSize} setCellSize={setCellSize} t={t}
          />
        )}

        {catEdit && (
          <CategoryEditPanel
            catEdit={catEdit} setCatEdit={setCatEdit} mergeTarget={mergeTargetOf(catEdit.draft)}
            catBusy={catBusy} onApply={applyCatRename} t={t}
          />
        )}

        {pendingNew > 0 && <NewArrivalsChip count={pendingNew} onShow={showNewImages} t={t} />}

        {picked.size > 0 && (
          <SelectionBar count={picked.size} busyOp={busyOp} onSend={sendToChat} onDelete={requestDelete} onClear={() => setPicked(new Set())} t={t} />
        )}

        {notice && (
          <div style={{ margin: '0 12px 8px', fontSize: 11, color: 'var(--text-secondary)' }}>{notice}</div>
        )}

        {adding && <AddFolderPanel adding={adding} setAdding={setAdding} onCreate={createAndIndex} t={t} />}

        <GalleryGrid
          scrollRef={gridScrollRef} sentinelRef={sentinelRef}
          vaults={vaults} vaultsError={vaultsError} pageError={pageError} onRetryPage={retryPage}
          ghostCells={ghostCells} pendingHere={pendingHere} cellSize={cellSize}
          dayGroups={dayGroups} dayLabelOf={dayLabelOf} picked={picked} loading={loading}
          h={cellHandlers} t={t}
        />

        {/* Themed delete confirm — our own panel, never Chromium's package-name chrome */}
        {confirmOpen && <DeleteConfirm where="widget" count={picked.size} onCancel={closeConfirm} onConfirm={deleteSelection} t={t} />}

        {menu && <GalleryNearMenu menu={menu} menuRef={menuRef} pickedCount={picked.size} otherVaults={otherVaults} ops={menuOps} t={t} />}
      </div>
      )}
    </GalleryFrame>
  );
}

/** The window around the gallery, or none when another window hosts it (`embedded`). */
function GalleryFrame({ embedded, shell, title, children }: {
  embedded: boolean;
  shell: Omit<GalleryProps, 'embedded'>;
  title: string;
  children: ReactNode;
}) {
  if (embedded) {
    return <div style={{ position: 'relative', height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>{children}</div>;
  }
  return (
    <WidgetShell
      {...shell}
      icon="🖼"
      title={title}
      initW={760} initH={600} minW={420} minH={340}
      // Its body becomes a contact sheet past the threshold — no glyph over it.
      hasFarView
    >
      {children}
    </WidgetShell>
  );
}
