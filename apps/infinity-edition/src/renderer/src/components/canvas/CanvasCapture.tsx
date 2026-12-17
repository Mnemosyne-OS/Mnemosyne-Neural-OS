// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasCapture — the canvas doors of web capture (doc 87 lot 1).
 *
 * Paste a screenshot, or drop files / a dragged URL on the EMPTY plane → the
 * vault picker (or its remembered standing choice) → capture:toVault → the
 * bytes land in the vault's watched folder and the WATCHER ingests them like
 * any other arrival. Doors, not a pipeline.
 *
 * Two intents, two doors: events inside a widget ([data-widget-id]) or an
 * editable field are NEVER claimed — the chat's paste stays an attachment for
 * that conversation, the canvas paste means « mémorise ça ».
 *
 * The standing choice (« se souvenir ») is per door (paste vs drop), lives in
 * localStorage, and holding SHIFT re-opens the picker — the remembered choice
 * routes the DESTINATION, it never makes capture automatic (doc 87 §4).
 */
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { createPortal } from 'react-dom';
import { FolderOpen, Loader2, Plus, Sticker } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { openDroppedFile } from '../../lib/openedFiles';
import { THEIA_IMAGE_EXT_DOTTED } from '../../lib/imageExtensions';
import { createWatchedVault } from '../../lib/createWatchedVault';
import { useRepoTriage, type RepoTriageOutcome } from '../vault/repoTriage/useRepoTriage';
import { addImageItem } from './ornaments/useOrnaments';
import { getCanvasPan, getCanvasZoom } from './canvasPan';
import { missingEnginesFor } from '../ui/engineSetupProbe';
/**
 * Offered only when a capture needs an engine this machine does not have —
 * rare, and never on the path that draws the plane. The PROBE stays eager (it
 * is what decides), the panel does not (2026-09-06 boot-graph pass).
 */
const EngineSetupPanel = lazyWithRetry(() => import('../ui/EngineSetupPanel'), { name: 'EngineSetupPanel' });
import { reviewModeFor, isImageReviewItem } from './captureReviewModel';
import { classifyDrop, folderWatchTarget, flattenAdoptable, folderBaseName, type AdoptableVault, type DropClassification, type DroppedFolder } from './captureFolderDrop';
import { dragCarries, MNEMO_IMAGES_MIME, REVIEW_FILM_MIME, type MnemoImageRef } from '../../lib/mnemoImagesDrag';

/** The review opens on a gesture, never at boot: lazy, so its Markdown
 *  renderer and PDF screen stay out of the first paint (bootImportsDrift). */
const CaptureReview = lazyWithRetry(() => import('./CaptureReview'), { name: 'CaptureReview' });

/** The three GESTURE doors, and the one CODE opens (a Hermes production
 *  handed over for the human's sort — captureDoorEvent). */
type CaptureKind = 'paste' | 'drop' | 'browser' | 'hermes' | 'studio' | 'screen' | 'splat';
import {
  collectFromDataTransfer as collectItems, readFilesToItems, itemExt,
  type CaptureItem, type Collected,
} from './dropItems';
import { CAPTURE_ITEMS_EVENT, type CaptureDoorDetail } from './captureDoorEvent';
import { isExportCandidate, offerChatImportPath, routeDroppedFile } from '../widgets/chatimport/exportHandoff';
import { filePathOf } from '../../lib/filePathOf';
/**
 * What a door collected, and how many it had to leave behind at the cap.
 *
 * The count rides with the items all the way to the banner: a silent cap turns
 * "24 saved" into a number the human reads as the WHOLE batch, and the sixteen
 * files they believe are in memory are nowhere at all.
 */

interface Destination { workspaceId: string; name: string; extensions: string[] }

const REMEMBER_KEY = (kind: CaptureKind): string => `mnemo:capture-vault:${kind}`;
/** Above this many vaults the picker grows a search field. */
const VAULT_SEARCH_FROM = 6;
/** Case- and accent-blind name filter. */
function filterDestinations<D extends { name: string }>(list: D[], query: string): D[] {
  const fold = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const q = fold(query.trim());
  return q ? list.filter(d => fold(d.name).includes(q)) : list;
}
/**
 * A batch is sent in TRANCHES of this many items, one IPC call each (field
 * 2026-09-02: 44 items in ONE call = minutes with 44 spinners and no way
 * out — « tu asphyxies la machine »). Between tranches the count moves and
 * « Arrêter » can stop: what is already saved stays, and is said.
 */
const SEND_CHUNK = 8;

/** The remembered-choice sentinel for « poser en sticker » — a value no
 *  workspaceId (an absolute path) can ever collide with. */
const STICKER_CHOICE = '::stickers::';
/** « Plus tard » on the engine offer holds for the session — an offer that
 *  reopens on every screenshot is a nag, not a door. */
const SETUP_DISMISSED_KEY = 'mnemo:capture-engine-offer-dismissed';
/** A paste or a drop captures a handful of things, never an archive dump.
 *  What is past it is DROPPED, and said (see {@link Collected}). */
const MAX_ITEMS = 24;
/**
 * How long the board waits for main to read a dropped export: past main's
 * worker deadline (5 min, doc 118 §14.2), like the Conversations window.
 */
const EXPORT_READ_MS = 330_000;
/** The capture browser's plural gesture — « toutes les images de la page »
 *  (doc 87 §4) — is one click, one page, N files. Mirrors BROWSER_BATCH_MAX
 *  in main/windows/captureBrowserExtract.ts (the renderer cannot import it);
 *  main caps the call at the same number, so a drift here only trims. */
const BROWSER_MAX_ITEMS = 200;

/** The cap that applied to a gesture — what the "n too many" line names. */
const capFor = (kind: CaptureKind): number => (kind === 'browser' ? BROWSER_MAX_ITEMS : MAX_ITEMS);

const isClaimedElsewhere = (target: EventTarget | null): boolean => {
  const el = target as HTMLElement | null;
  return !!el?.closest?.('input, textarea, [contenteditable="true"]');
};

/** This door's cap, applied to the shared reader (see dropItems). */
const collectFromDataTransfer = (dt: DataTransfer): Promise<Collected> =>
  collectItems(dt, MAX_ITEMS);

/** Screen → world px (« écran = monde × zoom + pan »), read at GESTURE time —
 *  the pan may move while a picker is open. */
const worldPointFromClient = (el: HTMLElement, clientX: number, clientY: number): { x: number; y: number } => {
  const rect = el.getBoundingClientRect();
  const pan = getCanvasPan();
  const zoom = getCanvasZoom();
  return { x: (clientX - rect.left - pan.x) / zoom, y: (clientY - rect.top - pan.y) / zoom };
};

interface PendingCapture {
  items: CaptureItem[];
  kind: CaptureKind;
  preselect: string | null;
  /** World-px spot of the DROP gesture, captured at gesture time (the pan may
   *  move while the picker is open). null for paste/browser — no pointer. */
  dropAt: { x: number; y: number } | null;
  /** Items this gesture had to leave at the cap — 0 when everything fitted. */
  dropped: number;
}

/** The « aussi en sticker » preference — survives sessions, applies to the
 *  remembered-vault route too (one gesture, memory AND decoration). */
const ALSO_STICKER_KEY = 'mnemo:capture-also-sticker';

/**
 * ONE definition of « image » for the whole flow — the review's. Verifier
 * pass 2026-09-26: this file kept its own (the Theia ingest set, no gif /
 * svg / avif) while the review used a wider one, so two `.gif` URLs were
 * reviewed as « 2 images », then the picker hid the sticker exit and the
 * remembered sticker route was not applied. Theia's set is about what gets
 * INDEXED, not about what is a picture.
 */
const isImageItem = isImageReviewItem;

/** The question card of a folder dropped on the plane (sweep G25). */
interface FolderAsk {
  path: string; name: string; skipped: number; mode: 'ask' | 'existing';
  vaultName: string; busy: boolean; err: string | null; vaults: AdoptableVault[] | null; pickedId: string | null;
}

/** What a drop on the plane reaches in the component. */
interface PlaneDropDeps {
  t: ReturnType<typeof useI18n>['t'];
  setBanner: (banner: string | null) => void;
  setFolderAsk: (ask: FolderAsk) => void;
  askRepoTriage: (folder: string) => Promise<RepoTriageOutcome>;
  sayUnreadable: (n: number) => void;
  openFlow: (items: CaptureItem[], kind: CaptureKind, shiftKey: boolean, dropAt?: { x: number; y: number } | null, dropped?: number) => Promise<void>;
}

/** A drop past its guards: it carries a DataTransfer. */
type LoadedDrop = DragEvent & { dataTransfer: DataTransfer };

/** What an installed app did with a lone dropped file (openDroppedFile). */
type HandOff = Awaited<ReturnType<typeof openDroppedFile>>;

/** A lone file or several, read or not yet, and where the gesture was. */
interface FilesDrop {
  only: File | undefined;
  onlyPath: string | null;
  collected: Promise<Collected> | null;
  shiftKey: boolean;
  dropAt: { x: number; y: number };
}

/** Door 2: a drop on the EMPTY plane (files, or a URL dragged from a browser). */
function dropOnPlane(e: DragEvent, el: HTMLElement, d: PlaneDropDeps): void {
  if ((e.target as HTMLElement | null)?.closest?.('[data-widget-id]')) return;
  if (!e.dataTransfer) return;
  if (dragCarries(e.dataTransfer, REVIEW_FILM_MIME)) return;
  // A gallery selection dragged out of a memory widget lands as canvas
  // DECORATION, straight — its paths are already permanent (a vault's own
  // watched folder), so this skips the vault picker entirely (asking
  // "which vault" for a file already IN one is a question with no answer)
  // and pins each image under the point it was released on. No bytes to
  // copy, no IPC at all (field: « ça s'ancre pas dans le dashboard »).
  const collection = e.dataTransfer.getData(MNEMO_IMAGES_MIME);
  if (collection) {
    dropImageCollection(e, el, collection, d);
    return;
  }
  e.preventDefault();
  // A FOLDER in the gesture (G25): watched, never read — a different
  // question opens instead of the picker. One folder per drop; whatever
  // else rode along is COUNTED on the card, never dropped mute. A folder
  // the runtime gave no path for cannot be watched, and the banner says
  // what to do instead (before: a console warning nobody reads).
  const cls = classifyDrop(e.dataTransfer);
  const first = cls.folders[0];
  if (first) {
    dropFolder(cls, first, d);
    return;
  }
  dropFiles(e as LoadedDrop, el, cls, d);
}

/** A gallery selection: each image pinned as a sticker under the drop point. */
function dropImageCollection(e: DragEvent, el: HTMLElement, collection: string, d: PlaneDropDeps): void {
  const { t, setBanner } = d;
  e.preventDefault();
  const dropAt = worldPointFromClient(el, e.clientX, e.clientY);
  try {
    const refs = JSON.parse(collection) as MnemoImageRef[];
    let placed = 0;
    let atCap = false;
    for (const r of refs) {
      if (typeof r?.filePath !== 'string' || !r.filePath) continue;
      if (addImageItem('stickers', r.filePath, dropAt)) placed++;
      else atCap = true;
    }
    if (placed > 0 || atCap) {
      const capNote = atCap ? ` · ${t('appearance.ornamentLimit')}` : '';
      setBanner(placed > 0 ? `${t('capture.stickersPlaced').replace('{n}', String(placed))}${capNote}` : t('appearance.ornamentLimit'));
    }
  } catch (err) {
    console.warn('[CanvasCapture] bad image-collection payload:', err);
  }
}

/** A folder: a git repo is offered its split, anything else the watch card. */
function dropFolder(cls: DropClassification, first: DroppedFolder, d: PlaneDropDeps): void {
  const { t, setBanner, askRepoTriage, setFolderAsk } = d;
  const skipped = (cls.folders.length - 1) + cls.files.length;
  if (!first.path) { setBanner(t('capture.folderNoPath')); return; }
  const folderPath = first.path;
  // [REPO-TRIAGE] A git repo is asked its split before the usual card;
  // « all in one vault » and a plain folder go on to that card unchanged.
  void askRepoTriage(folderPath).then(outcome => {
    if (outcome.kind === 'cancel') return;
    if (outcome.kind === 'split') {
      setBanner(t('capture.folderWatched').replace('{v}', outcome.applied.parent.name).replace('{path}', folderPath));
      return;
    }
    setFolderAsk({
      path: folderPath, name: first.name, skipped, mode: 'ask',
      vaultName: folderBaseName(folderPath, first.name), busy: false, err: null, vaults: null, pickedId: null,
    });
  });
}

/** Files: a lone one may open in its app or be an export; the rest goes to the capture. */
function dropFiles(e: LoadedDrop, el: HTMLElement, cls: DropClassification, d: PlaneDropDeps): void {
  const { setBanner } = d;
  const shiftKey = e.shiftKey;
  // World-px spot of the gesture, captured NOW (« écran = monde × zoom +
  // pan », and the pan may move while the picker is open): a sticker must
  // appear under the cursor, never at a default corner behind a widget.
  const dropAt = worldPointFromClient(el, e.clientX, e.clientY);
  const only = cls.files.length === 1 ? cls.files[0] : undefined;
  // [doc 118 §16] A lone file that may be a conversation export: shown to main below.
  const onlyPath = only && isExportCandidate(only.name) ? filePathOf(only) : null;
  // 🔎 Every board drop says where it is going, in main's log: a drop that
  // went to the capture instead of Conversations left no trace at all
  // (field, 2026-11-19), and the three reasons look alike on screen.
  if (only) {
    console.info(`[CanvasCapture] drop "${only.name}" (${only.size} B): ${
      !isExportCandidate(only.name) ? 'not an export name' : onlyPath ? 'asking main whether it is an export' : 'export name, but no file path'}`);
  }
  // Read NOW: the gesture's DataTransfer is emptied once this handler returns.
  // 🚨 Not for an export candidate: its File object is kept and read only
  // if it turns out to go to the capture. Read eagerly, a 558 MB provider
  // zip was copied whole into the window on its way to Conversations.
  const collected = onlyPath ? null : collectFromDataTransfer(e.dataTransfer);
  // Not awaited when another door takes the file: its rejection must never go unhandled.
  collected?.catch((err: unknown) => console.warn('[CanvasCapture] drop read failed:', err));
  // 1. A lone file an installed app says it opens (doc 251), read by its own "format" field: that
  //    app opens it. SHIFT keeps the capture, as it re-opens the picker.
  const handed = only && !shiftKey
    ? openDroppedFile({ name: only.name, size: only.size, text: () => withIpcTimeout(only.text(), 'file.text') }, {
      installed: async () => {
        const res = await withIpcTimeout(window.mnemo.plugins.getInstalled(), 'plugins.getInstalled');
        return res?.success ? ((res.plugins ?? []) as Array<{ id: string; manifest?: unknown }>) : [];
      },
      // Loaded on the gesture, as SpatialCanvas does: kept out of the first paint.
      launch: async (id) => withIpcTimeout((await import('../widgets/launchApp')).launchAppById(id), 'launchAppById'),
    })
    : Promise.resolve(null);
  // 2. [doc 118 §16] ONE file that may be a conversation export (a provider zip, a
  //    conversations.json, a WhatsApp _chat.txt) is shown to main: an export opens
  //    Conversations, already read. 3. Anything else goes on to the capture.
  void handed
    .then((h) => afterHandOff(h, { only, onlyPath, collected, shiftKey, dropAt }, d))
    .catch(err => { console.warn('[CanvasCapture] drop read failed:', err); setBanner(String(err instanceof Error ? err.message : err)); });
}

/** Once the app hand-over answered: opened, refused, or on to Conversations or the capture. */
async function afterHandOff(h: HandOff, drop: FilesDrop, d: PlaneDropDeps): Promise<void> {
  const { only, onlyPath, collected, shiftKey, dropAt } = drop;
  const { t, setBanner, sayUnreadable, openFlow } = d;
  if (h && 'opened' in h) return;
  if (h && 'refused' in h) { setBanner(t('capture.openAppFailed').replace('{reason}', h.refused)); return; }
  if (h && 'ambiguous' in h) console.warn('[CanvasCapture] several apps open', h.ambiguous, '— the capture keeps the file');
  if (only && onlyPath) {
    setBanner(t('capture.exportReading'));
    let answer = '';
    const route = await routeDroppedFile(onlyPath, async p => {
      const res = await withIpcTimeout(window.mnemo.chatImport.inspect({ path: p }), 'chatImport.inspect', EXPORT_READ_MS);
      answer = res.success ? 'an export' : (res.error ?? 'refused');
      return res;
    });
    setBanner(null);
    console.info(`[CanvasCapture] drop "${only.name}": main says ${answer || 'nothing (the ask failed)'} → ${route === 'export' ? 'Conversations' : 'the capture'}`);
    if (route === 'export') { offerChatImportPath(onlyPath); return; }
    const c = await readFilesToItems([only], MAX_ITEMS);
    sayUnreadable(c.unreadable);
    return openFlow(c.items, 'drop', shiftKey, dropAt, c.dropped);
  }
  const c = await (collected ?? readFilesToItems(only ? [only] : [], MAX_ITEMS));
  sayUnreadable(c.unreadable);
  return openFlow(c.items, 'drop', shiftKey, dropAt, c.dropped);
}

export default function CanvasCapture({ canvasRef }: { canvasRef: React.RefObject<HTMLDivElement | null> }) {
  const { t } = useI18n();
  const [pending, setPending] = useState<PendingCapture | null>(null);
  const [destinations, setDestinations] = useState<Destination[] | null>(null);
  const [remember, setRemember] = useState(false);
  /** Filter over the vault list: a machine can carry hundreds of vaults. */
  const [vaultQuery, setVaultQuery] = useState('');
  const [alsoSticker, setAlsoSticker] = useState(() => localStorage.getItem(ALSO_STICKER_KEY) === '1');
  const [busy, setBusy] = useState(false);
  /** Which exit is working — the spinner sits on THAT row, not on all of them. */
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  /** Tranche progress of the send in flight; null when nothing is sending. */
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  /** Set by « Arrêter » — read between tranches, never mid-call. */
  const stopRef = useRef(false);
  /**
   * The same fact, in state, and only so the button can SAY it was pressed.
   *
   * `stopRef` is what the loop reads; writing a ref renders nothing, so the
   * `disabled` that hung off it could only land by accident of an unrelated
   * setState between two tranches. A control whose press produces no visible
   * change for up to two minutes reads as a dead control (doc 91 §7).
   */
  const [stopping, setStopping] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  /** The « create a receiving vault right here » form (field 2026-08-24). */
  const [creating, setCreating] = useState<{ folder: string; name: string; busy: boolean; err: string | null } | null>(null);
  /**
   * « A FOLDER dropped on the plane » (sweep G25, field 2026-09-05: « je
   * peux pas envoyer un dossier complet »). The folder is WATCHED, never
   * copied — by a new vault made for it, or by an existing vault that
   * adopts it as one more target. `vaults` stays null until the tree has
   * been read (a loading row, never an empty list that reads as « no
   * vault »); `pickedId` names the row whose click is in flight.
   */
  const [folderAsk, setFolderAsk] = useState<FolderAsk | null>(null);
  /** [REPO-TRIAGE] Doc 204: a dropped git repo is offered a split first. */
  const { ask: askRepoTriage, modal: repoTriageModal } = useRepoTriage();
  /** The post-send « a motor is missing for this capture » offer — type-aware:
   *  images → Theia, PDFs → OCR choice. The files are already SAVED. */
  const [setupOffer, setSetupOffer] = useState<{ images: boolean; pdf: boolean } | null>(null);
  /**
   * « Poser en sticker » without a pointer (paste, the capture browser, the
   * remembered route) — field 2026-09-02: « on doit avoir le curseur qui
   * demande où on le pose ». A crosshair layer waits for ONE click on the
   * plane and resolves the world point; Escape resolves null and nothing is
   * written. A drop already carries its point and never asks.
   */
  const [placing, setPlacing] = useState<{ resolve: (p: { x: number; y: number } | null) => void } | null>(null);
  /**
   * The review step (doc 87 §7, field 2026-09-02): several images, a
   * Markdown or a PDF are shown to the human BEFORE the vault picker — drop
   * the uninteresting images, edit the text, recover the PDF's highlights
   * and add remarks. The validated items then take the exact route the
   * batch would have taken (remembered choice or picker).
   */
  const [review, setReview] = useState<{ items: CaptureItem[]; kind: CaptureKind; shiftKey: boolean; dropAt: { x: number; y: number } | null; dropped: number } | null>(null);
  /**
   * A gesture that arrives while another is being worked on WAITS its turn.
   *
   * Verifier pass 2026-09-26 (doc 87 §8 backlog #3, measured): « Mémoriser
   * cette image » in the browser during an images review opened the picker
   * UNDER the review, and the review's « Continuer » then replaced that
   * picker's batch with its own — the browser's item never reached a vault
   * while its chrome had said « 1 élément envoyé ». One surface at a time,
   * nothing overwritten: the late batch is queued, said, and opened by the
   * same door once the current one closes (sent, cancelled or placed).
   */
  const queueRef = useRef<Array<{ items: CaptureItem[]; kind: CaptureKind; shiftKey: boolean; dropAt: { x: number; y: number } | null; dropped: number }>>([]);
  const [queued, setQueued] = useState(0);
  /**
   * TRUE from a validated review to the picker (or the send) it opens —
   * `routeItems` reads the destinations first, and in that gap no surface is
   * on screen. Without this the queue drained INTO that gap and the two
   * routes raced for the picker (found by the first run of the queue test).
   */
  const [routing, setRouting] = useState(false);
  const occupied = !!(review || pending || busy || placing || folderAsk || routing);
  const occupiedRef = useRef(occupied);
  occupiedRef.current = occupied;
  const placingRef = useRef(placing);
  placingRef.current = placing;
  const askPlacement = useCallback((): Promise<{ x: number; y: number } | null> =>
    new Promise(resolve => setPlacing({ resolve })), []);
  useEffect(() => {
    if (!placing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      placing.resolve(null);
      setPlacing(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [placing]);
  // Unmounting mid-placement must not leave a promise hanging forever.
  useEffect(() => () => { placingRef.current?.resolve(null); }, []);

  /**
   * The line that names what a gesture had to leave behind. Appended to the
   * closing banner of EVERY route (picker, remembered vault, sticker), because
   * the picker is the one surface a standing choice skips.
   */
  const tooManyNote = useCallback((kind: CaptureKind, dropped: number): string => (
    dropped > 0
      ? ` · ${t('capture.tooMany').replace('{n}', String(dropped)).replace('{max}', String(capFor(kind)))}`
      : ''
  ), [t]);

  /**
   * A file the reader could not open is SAID, in a banner, whatever the rest
   * of the gesture does next. Before: one such file threw the whole drop
   * away with a console line for company (verifier pass 2026-09-26).
   */
  const sayUnreadable = useCallback((n: number) => {
    if (n > 0) setBanner(t('capture.unreadable').replace('{n}', String(n)));
  }, [t]);

  const maybeOfferSetup = useCallback(async (items: CaptureItem[]) => {
    if (sessionStorage.getItem(SETUP_DISMISSED_KEY) === '1') return;
    const images = items.some(isImageItem);
    const pdf = items.some(it => itemExt(it) === '.pdf');
    if (!images && !pdf) return;
    const missing = await missingEnginesFor({ images, pdf });
    if (missing.images || missing.pdf) setSetupOffer(missing);
  }, []);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 3_000);
    return () => clearTimeout(timer);
  }, [banner]);

  // A dismissed picker must not resurrect a stale create form next time.
  useEffect(() => { if (!pending) { setCreating(null); setVaultQuery(''); } }, [pending]);

  /**
   * The sticker leg, shared by the sticker-only exit and the « aussi en
   * sticker » combo: bytes land in the sticker library main-side, the paths
   * are pinned AT the drop point when the gesture has one.
   */
  const placeStickers = useCallback(async (items: CaptureItem[], dropAt: { x: number; y: number } | null): Promise<{ placed: number; atCap: boolean; failed: number }> => {
    const images = items.filter(isImageItem);
    if (images.length === 0) return { placed: 0, atCap: false, failed: 0 };
    const res = await withIpcTimeout(window.mnemo.capture.toStickers({ items: images }), 'capture.toStickers', 30_000 + images.length * 32_000);
    if (!res?.success || !res.data) throw new Error(res?.error ?? 'capture failed');
    let placed = 0;
    let atCap = false;
    for (const s of res.data.saved) {
      if (addImageItem('stickers', s.path, dropAt ?? undefined)) placed++;
      else atCap = true; // the 30-sticker cap refused — the file stays in the library
    }
    return { placed, atCap, failed: res.data.failed.length };
  }, []);

  const sendTo = useCallback(async (workspaceId: string, vaultName: string, items: CaptureItem[], kind: CaptureKind, rememberChoice: boolean, dropAt: { x: number; y: number } | null, dropped = 0) => {
    setBusy(true);
    setSendingTo(workspaceId);
    stopRef.current = false;
    setStopping(false);
    setProgress({ done: 0, total: items.length });
    try {
      // Tranches: main downloads the items one by one (30 s each at worst),
      // so one call per tranche keeps the count moving and « Arrêter »
      // reachable; the wait per call grows with the tranche, never a fixed
      // 120 s that times the banner out while files keep landing. The wait
      // sits ABOVE main's worst case for the tranche (8 × 30 s un-staged
      // downloads = 240 s): a renderer deadline shorter than main's own says
      // « timed out » while the files keep landing (§8 backlog #4).
      let saved = 0;
      const failed: Array<{ name: string; error: string }> = [];
      /** The names of the items a tranche accepted, for the producer that handed them over. */
      const sentNames: string[] = [];
      let stopped = false;
      let aborted = false;
      for (let i = 0; i < items.length; i += SEND_CHUNK) {
        if (stopRef.current) { stopped = true; break; }
        const chunk = items.slice(i, i + SEND_CHUNK);
        const res = await withIpcTimeout(window.mnemo.capture.toVault({ workspaceId, items: chunk }), 'capture.toVault', 30_000 + chunk.length * 32_000);
        if (!res?.success || !res.data) {
          // What the earlier tranches saved stays saved, and stays SAID: this
          // tranche's items count as failed with the reason, the tranches after
          // it are not attempted (the cause is almost always shared), and the
          // sticker leg is skipped as for a stopped send.
          const error = res?.error ?? 'capture failed';
          failed.push(...chunk.map(c => ({ name: c.suggestedName ?? c.url ?? '?', error })));
          aborted = true;
          break;
        }
        saved += res.data.saved;
        failed.push(...res.data.failed);
        const refused = new Set(res.data.failed.map(f => f.name));
        for (const c of chunk) if (c.suggestedName && !refused.has(c.suggestedName)) sentNames.push(c.suggestedName);
        setProgress({ done: Math.min(items.length, i + chunk.length), total: items.length });
      }
      if (rememberChoice) localStorage.setItem(REMEMBER_KEY(kind), workspaceId);
      // The bytes are in the vault: the picker closes NOW, so a placement
      // click (below) lands on the plane and not on the modal.
      setPending(null);
      // The combo (field 2026-08-27): memory AND decoration in one gesture.
      // A sticker failure never undoes the vault send — it is SAID instead.
      // A STOPPED send skips the sticker leg: half a batch of decoration
      // nobody asked for is not what « arrêter » means.
      let stickerNote = '';
      if (!stopped && !aborted && alsoSticker && items.some(isImageItem)) {
        const at = dropAt ?? await askPlacement();
        if (!at) {
          stickerNote = ` · ${t('capture.placeCancelled')}`;
        } else {
          try {
            const st = await placeStickers(items, at);
            if (st.placed > 0) stickerNote = ` · ${t('capture.stickersPlaced').replace('{n}', String(st.placed))}`;
            if (st.atCap) stickerNote += ` · ${t('appearance.ornamentLimit')}`;
          } catch (err) {
            console.warn('[CanvasCapture] also-sticker leg failed:', err);
            stickerNote = ` · ${t('capture.stickersFailed')}`;
          }
        }
      }
      const failedNote = failed.length > 0
        ? ` · ${t('capture.failedCount').replace('{n}', String(failed.length))} (${failed[0]?.error ?? ''})`
        : '';
      const stoppedNote = stopped ? ` · ${t('capture.stopped').replace('{n}', String(items.length))}` : '';
      setBanner(`${t('capture.sent').replace('{v}', vaultName)} · ${t('capture.savedCount').replace('{n}', String(saved))}${stoppedNote}${tooManyNote(kind, dropped)}${stickerNote}${failedNote}`);
      // The bytes are on disk but ingestion+derivation take seconds — tell
      // the gallery so it can show ghost cells instead of dead air.
      if (saved > 0) {
        window.dispatchEvent(new CustomEvent('mnemo:capture-pending', {
          detail: {
            workspaceId, count: saved,
            // Which files went in, so the producer that handed them over (the
            // studio's far view, doc 92 §33) can mark exactly those as kept.
            // `vaultLabel`, never `vaultName`: to the gallery that key means
            // "a vault created seconds ago" and draws a pending pill for it.
            names: sentNames, vaultLabel: vaultName,
          },
        }));
      }
      // The files are SAVED — now, if reading them needs a missing engine
      // (Theia for images, OCR for scanned PDFs), offer to set it up.
      if (!stopped && !aborted) void maybeOfferSetup(items);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setSendingTo(null);
      setProgress(null);
      setStopping(false);
    }
  }, [t, maybeOfferSetup, alsoSticker, placeStickers, askPlacement, tooManyNote]);

  /**
   * The picker's OTHER exit (field 2026-08-26): the image becomes canvas
   * DECORATION, not memory. Bytes land in stickersDir() main-side; the
   * returned paths are pinned as stickers right here. Only image items ride —
   * a mixed drop sends its images and reports the rest as skipped.
   */
  const sendToStickers = useCallback(async (items: CaptureItem[], kind: CaptureKind, rememberChoice: boolean, dropAt: { x: number; y: number } | null, dropped = 0) => {
    if (!items.some(isImageItem)) return;
    // The ROUTE is chosen by the click on the button — remembered now, even
    // if this one placement is then cancelled.
    if (rememberChoice) localStorage.setItem(REMEMBER_KEY(kind), STICKER_CHOICE);
    // The picker closes first (the click must land on the plane), the point
    // is asked BEFORE any byte is written: Escape leaves no file behind.
    setPending(null);
    const at = dropAt ?? await askPlacement();
    if (!at) { setBanner(t('capture.placeCancelled')); return; }
    setBusy(true);
    setSendingTo(STICKER_CHOICE);
    try {
      const { placed, atCap, failed } = await placeStickers(items, at);
      const failNote = failed > 0
        ? ` · ${t('capture.failedCount').replace('{n}', String(failed))}`
        : '';
      const capNote = atCap ? ` · ${t('appearance.ornamentLimit')}` : '';
      setBanner(`${t('capture.stickersPlaced').replace('{n}', String(placed))}${capNote}${tooManyNote(kind, dropped)}${failNote}`);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setSendingTo(null);
    }
  }, [t, placeStickers, askPlacement, tooManyNote]);

  // ── « + Nouveau coffre » from the picker: pick the receiving folder on
  //    disk, name the vault, one click chains create → watched target → send.
  //    The gallery one-shot's recipe (rollback included), pointed at capture.
  const pickNewVaultFolder = async () => {
    const folder = await window.mnemo.dialog.selectFolder();
    if (!folder) return;
    const base = folder.split(/[\\/]/).filter(Boolean).pop() ?? 'Captures';
    setCreating({ folder, name: base, busy: false, err: null });
  };

  const createAndSend = async () => {
    if (!creating || creating.busy || !creating.name.trim() || !pending) return;
    const name = creating.name.trim();
    setCreating({ ...creating, busy: true, err: null });
    try {
      const preExisting = new Set((destinations ?? []).map(d => d.workspaceId));
      // The contract must accept what is being captured RIGHT NOW plus the
      // usual capture types — a target that ignores the pending bytes would
      // « succeed » into nothing (the galleryMove lesson).
      const exts = new Set<string>([...THEIA_IMAGE_EXT_DOTTED, '.pdf', '.md', '.txt']);
      for (const it of pending.items) {
        const e = itemExt(it);
        if (e) exts.add(e);
      }
      await createWatchedVault({
        name, caller: 'CanvasCapture',
        target: { path: creating.folder, extensions: [...exts].sort(), depth: 5, enabled: true, lastSyncAt: null },
      }).catch((err: unknown) => {
        throw err instanceof Error && err.message === 'TARGET_OVERLAP' ? new Error(t('theia.gallery.addOverlap')) : err;
      });
      // The vault EXISTS but has no images yet — the gallery shows it as a
      // ghost pill (spinner) until its first census counts it in.
      window.dispatchEvent(new CustomEvent('mnemo:capture-pending', { detail: { vaultName: name } }));
      // No silent Theia enable here anymore: image ingestion is OPT-IN
      // (doc 86) and the post-send engine offer is the consent surface.
      // The new vault is whoever is NOT pre-existing and wears the name —
      // create+attach are awaited, so it answers almost immediately.
      let mine: Destination | null = null;
      for (let tries = 0; tries < 5 && !mine; tries++) {
        const res = await withIpcTimeout(window.mnemo.capture.destinations(), 'capture.destinations');
        const list = res?.success && res.data ? res.data.vaults : [];
        setDestinations(list);
        mine = list.find(d => !preExisting.has(d.workspaceId) && d.name === name) ?? null;
        if (!mine) await new Promise(r => setTimeout(r, 400));
      }
      if (!mine) {
        // The vault EXISTS (it is in the refreshed list) — only the send is
        // left to the human. Never claim a failure that did not happen.
        setCreating(prev => prev ? { ...prev, busy: false, err: t('capture.createNotReady') } : prev);
        return;
      }
      setCreating(null);
      await sendTo(mine.workspaceId, mine.name, pending.items, pending.kind, remember, pending.dropAt, pending.dropped);
    } catch (err) {
      setCreating(prev => prev
        ? { ...prev, busy: false, err: err instanceof Error ? err.message : String(err) }
        : prev);
    }
  };

  // ── A dropped FOLDER (G25): watched, never copied ───────────────────────
  const finishFolderWatch = (vaultName: string, folderPath: string) => {
    setFolderAsk(null);
    // The watcher's first census takes seconds — the gallery shows ghost
    // cells for this vault instead of dead air.
    window.dispatchEvent(new CustomEvent('mnemo:capture-pending', { detail: { vaultName } }));
    setBanner(t('capture.folderWatched').replace('{v}', vaultName).replace('{path}', folderPath));
  };

  /** New vault whose ONLY target is the dropped folder — the createAndSend
   *  recipe (rollback included) without the send: nothing to copy. */
  const watchFolderInNewVault = async () => {
    if (!folderAsk || folderAsk.busy || !folderAsk.vaultName.trim()) return;
    const name = folderAsk.vaultName.trim();
    const folderPath = folderAsk.path;
    setFolderAsk({ ...folderAsk, busy: true, err: null });
    try {
      // The dropped folder is the human's: the shared recipe's rollback never
      // touches it (deleteDocs:false).
      await createWatchedVault({ name, caller: 'CanvasCapture', target: folderWatchTarget(folderPath) })
        .catch((err: unknown) => {
          throw err instanceof Error && err.message === 'TARGET_OVERLAP' ? new Error(t('theia.gallery.addOverlap')) : err;
        });
      finishFolderWatch(name, folderPath);
    } catch (err) {
      setFolderAsk(prev => prev ? { ...prev, busy: false, err: err instanceof Error ? err.message : String(err) } : prev);
    }
  };

  /** An existing vault adopts the folder as one more watched target. A
   *  nested or duplicate path is refused by main (TARGET_OVERLAP) and SAID. */
  const watchFolderInVault = async (v: AdoptableVault) => {
    if (!folderAsk || folderAsk.busy) return;
    const folderPath = folderAsk.path;
    setFolderAsk({ ...folderAsk, busy: true, err: null, pickedId: v.id });
    try {
      const dw = await withIpcTimeout(window.mnemo.vault.setDocWatch(v.absolutePath, folderWatchTarget(folderPath)), 'vault.setDocWatch');
      if (dw?.success === false) {
        throw new Error(dw.error === 'TARGET_OVERLAP' ? t('theia.gallery.addOverlap') : (dw?.error ?? 'setDocWatch failed'));
      }
      finishFolderWatch(v.displayName, folderPath);
    } catch (err) {
      setFolderAsk(prev => prev ? { ...prev, busy: false, pickedId: null, err: err instanceof Error ? err.message : String(err) } : prev);
    }
  };

  /** The « existing vault » branch reads the tree ONCE it is asked for. */
  const showAdoptableVaults = async () => {
    if (!folderAsk || folderAsk.busy) return;
    setFolderAsk({ ...folderAsk, mode: 'existing', err: null });
    try {
      const tree = await withIpcTimeout(window.mnemo.vault.scanTree(), 'vault.scanTree');
      if (!tree?.success) throw new Error(tree?.error ?? 'scanTree failed');
      const vaults = flattenAdoptable(tree.nodes);
      setFolderAsk(prev => prev ? { ...prev, vaults } : prev);
    } catch (err) {
      // An unread tree is an ERROR row, never « no vault » (absent ≠ zero).
      setFolderAsk(prev => prev ? { ...prev, vaults: [], err: err instanceof Error ? err.message : String(err) } : prev);
    }
  };

  /** The routing itself — remembered choice, sticker route, or the picker. */
  const routeItems = useCallback(async (items: CaptureItem[], kind: CaptureKind, shiftKey: boolean, dropAt: { x: number; y: number } | null = null, dropped = 0) => {
    if (items.length === 0) return;
    setRouting(true);
    try {
      const remembered = localStorage.getItem(REMEMBER_KEY(kind));
      let dests: Destination[] = [];
      try {
        const res = await withIpcTimeout(window.mnemo.capture.destinations(), 'capture.destinations');
        dests = res?.success && res.data ? res.data.vaults : [];
      } catch (err) {
        console.warn('[CanvasCapture] destinations failed:', err);
      }
      setDestinations(dests);
      // The standing choice routes the destination — SHIFT re-opens the picker,
      // and a remembered vault that no longer exists falls back to asking.
      // The sticker choice routes only an ALL-images gesture: a mixed drop
      // means a decision, so the picker opens.
      if (remembered === STICKER_CHOICE && !shiftKey && items.every(isImageItem)) {
        void sendToStickers(items, kind, false, dropAt, dropped);
        return;
      }
      const rememberedDest = remembered ? dests.find(d => d.workspaceId === remembered) : null;
      if (rememberedDest && !shiftKey) {
        void sendTo(rememberedDest.workspaceId, rememberedDest.name, items, kind, false, dropAt, dropped);
        return;
      }
      setRemember(!!rememberedDest || remembered === STICKER_CHOICE);
      setPending({ items, kind, preselect: rememberedDest?.workspaceId ?? (remembered === STICKER_CHOICE ? STICKER_CHOICE : null), dropAt, dropped });
    } finally {
      // Batched with the setPending / setBusy / setPlacing above: the next
      // surface is on screen in the same render this flag drops.
      setRouting(false);
    }
  }, [sendTo, sendToStickers]);

  /** Every door enters here: a batch that deserves a review gets one first.
   *  A batch arriving while another is on screen waits (see queueRef). */
  const openFlow = useCallback(async (items: CaptureItem[], kind: CaptureKind, shiftKey: boolean, dropAt: { x: number; y: number } | null = null, dropped = 0) => {
    if (items.length === 0) return;
    if (occupiedRef.current) {
      queueRef.current.push({ items, kind, shiftKey, dropAt, dropped });
      setQueued(queueRef.current.length);
      setBanner(t('capture.queued').replace('{n}', String(queueRef.current.length)));
      return;
    }
    if (reviewModeFor(items, { singleImage: kind === 'hermes' || kind === 'screen' })) { setReview({ items, kind, shiftKey, dropAt, dropped }); return; }
    await routeItems(items, kind, shiftKey, dropAt, dropped);
  }, [routeItems, t]);

  // The queue drains one batch per closing — never two surfaces at once.
  useEffect(() => {
    if (occupied) return;
    const next = queueRef.current.shift();
    setQueued(queueRef.current.length);
    if (next) void openFlow(next.items, next.kind, next.shiftKey, next.dropAt, next.dropped);
  }, [occupied, openFlow]);

  // ── Door 1: paste on the canvas (a screenshot, a copied file) ───────────
  // ClipboardEvent carries no modifiers — Shift is tracked from the keyboard
  // itself so « Shift+coller » can re-open the picker.
  const shiftHeldRef = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { shiftHeldRef.current = e.shiftKey; };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    };
  }, []);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isClaimedElsewhere(e.target)) return; // the chat's paste stays the chat's
      const files: File[] = [];
      for (const it of e.clipboardData?.items ?? []) {
        if (it.kind === 'file') {
          const f = it.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length === 0) return;
      e.preventDefault();
      const shiftKey = shiftHeldRef.current;
      void readFilesToItems(files, MAX_ITEMS)
        .then(c => { sayUnreadable(c.unreadable); return openFlow(c.items, 'paste', shiftKey, null, c.dropped); })
        .catch(err => { console.warn('[CanvasCapture] paste read failed:', err); setBanner(String(err instanceof Error ? err.message : err)); });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [openFlow, sayUnreadable]);

  // ── Door 3: the capture browser (doc 87 lot 3) — items grabbed in its own
  //    window (right-click an image, page screenshot) land HERE so the whole
  //    picker/standing/engine-offer machinery is reused, kind 'browser'.
  useEffect(() => {
    const off = window.mnemo.capture.onFromBrowser((p) => {
      const usable = (p?.items ?? []).filter(it => it && (it.url || it.bytesBase64));
      const items = usable.slice(0, BROWSER_MAX_ITEMS);
      if (items.length === 0) return;
      // Main caps at the same number, so this normally trims nothing — but a
      // drift between the two would otherwise be invisible on this side too.
      void openFlow(items, 'browser', false, null, Math.max(0, usable.length - BROWSER_MAX_ITEMS));
    });
    return off;
  }, [openFlow]);

  // ── Door 4: CODE hands over what something PRODUCED for the person (a
  //    Hermes run, doc 123 lot 5) — the same review, picker and standing
  //    choice, under its own remembered destination. The human sorts; nothing
  //    enters memory on its own.
  useEffect(() => {
    const onItems = (e: Event) => {
      const d = (e as CustomEvent<CaptureDoorDetail>).detail;
      if (!d || (d.door !== 'hermes' && d.door !== 'studio' && d.door !== 'screen' && d.door !== 'splat')) return;
      const usable = (d.items ?? []).filter(it => it && (it.url || it.bytesBase64));
      const items = usable.slice(0, MAX_ITEMS);
      if (items.length === 0) return;
      d.claimed = true;
      void openFlow(items, d.door, false, null, Math.max(0, usable.length - MAX_ITEMS) + (d.dropped ?? 0));
    };
    window.addEventListener(CAPTURE_ITEMS_EVENT, onItems);
    return () => window.removeEventListener(CAPTURE_ITEMS_EVENT, onItems);
  }, [openFlow]);

  // ── Door 2: drop on the EMPTY plane (files, or a URL dragged from a browser) ──
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onDragOver = (e: DragEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('[data-widget-id]')) return; // widgets own their drops
      // A film card of the review library is moved between its shelves, never
      // captured: the plane does not take it (doc 196 §19).
      if (dragCarries(e.dataTransfer, REVIEW_FILM_MIME)) return;
      e.preventDefault();
    };
    const onDrop = (e: DragEvent) => dropOnPlane(e, el, { t, setBanner, setFolderAsk, askRepoTriage, sayUnreadable, openFlow });
    el.addEventListener('dragover', onDragOver);
    el.addEventListener('drop', onDrop);
    return () => {
      el.removeEventListener('dragover', onDragOver);
      el.removeEventListener('drop', onDrop);
    };
  }, [canvasRef, openFlow, sayUnreadable, t, askRepoTriage]);

  // Portaled to BODY: the canvas plane is transformed, fixed positioning is
  // only honest outside it (the 2.7 modal lesson).
  return createPortal(
    <>
      {review && (
        <Suspense fallback={null}>
          <CaptureReview
            items={review.items}
            singleImage={review.kind === 'hermes' || review.kind === 'screen'}
            onCancel={() => setReview(null)}
            onValidate={(validated) => {
              const r = review;
              setReview(null);
              void routeItems(validated, r.kind, r.shiftKey, r.dropAt, r.dropped);
            }}
          />
        </Suspense>
      )}
      {pending && (
        <div
          onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setPending(null); }}
          style={{
            position: 'fixed', inset: 0, zIndex: 12000,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'color-mix(in srgb, var(--bg-void, #000) 45%, transparent)',
          }}
        >
          <div style={{
            minWidth: 320, maxWidth: 460, padding: '16px 18px', borderRadius: 12,
            background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
              {t('capture.title')}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
              {t('capture.itemCount').replace('{n}', String(pending.items.length))}
            </div>
            {/* The count above is what will be sent; this is what the gesture
                had to leave behind. Without it, the first number reads as the
                whole batch. */}
            {pending.dropped > 0 && (
              <div data-testid="capture-too-many" style={{ fontSize: 11, color: 'var(--accent-warning-text)', marginTop: 3 }}>
                {t('capture.tooMany')
                  .replace('{n}', String(pending.dropped))
                  .replace('{max}', String(capFor(pending.kind)))}
              </div>
            )}
            {progress && (
              <div role="status" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 6 }}>
                {t('capture.sending').replace('{k}', String(progress.done)).replace('{n}', String(progress.total))}
              </div>
            )}
            {/* The decoration exit: images only; a mixed capture shows the
                ratio so « 2/5 » is never a surprise. Sits ABOVE the vault
                list — it is not a vault, it must not read as one. */}
            {pending.items.some(isImageItem) && (
              <button
                disabled={busy}
                onClick={() => { void sendToStickers(pending.items, pending.kind, remember, pending.dropAt, pending.dropped); }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, padding: '8px 10px',
                  borderRadius: 8, cursor: 'pointer', textAlign: 'left', width: '100%',
                  background: pending.preselect === STICKER_CHOICE
                    ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)'
                    : 'transparent',
                  border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
                }}
              >
                <Sticker size={13} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
                <span style={{ flex: 1, minWidth: 0, fontSize: 12 }}>
                  {t('capture.toStickers')}
                  {pending.items.some(it => !isImageItem(it)) && (
                    <span style={{ marginLeft: 6, fontSize: 9.5, color: 'var(--text-muted)' }}>
                      {pending.items.filter(isImageItem).length}/{pending.items.length}
                    </span>
                  )}
                </span>
                {busy && sendingTo === STICKER_CHOICE && <Loader2 size={12} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />}
              </button>
            )}
            {(destinations?.length ?? 0) > VAULT_SEARCH_FROM && (
              <input
                data-testid="capture-vault-search"
                value={vaultQuery}
                onChange={e => setVaultQuery(e.target.value)}
                placeholder={t('capture.searchVault')}
                aria-label={t('capture.searchVault')}
                style={{
                  width: '100%', boxSizing: 'border-box', marginTop: 12, padding: '6px 10px', borderRadius: 8, fontSize: 12,
                  background: 'var(--bg-void, rgba(0,0,0,0.2))', border: '1px solid var(--border-subtle)',
                  color: 'var(--text-primary)', outline: 'none',
                }}
              />
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 12, maxHeight: 260, overflowY: 'auto' }}>
              {destinations === null && <Loader2 size={14} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />}
              {destinations?.length === 0 && (
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('capture.noVault')}</div>
              )}
              {destinations && destinations.length > 0 && filterDestinations(destinations, vaultQuery).length === 0 && (
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('capture.noVaultMatch')}</div>
              )}
              {destinations && filterDestinations(destinations, vaultQuery).map(d => (
                <button
                  key={d.workspaceId}
                  disabled={busy}
                  onClick={() => { void sendTo(d.workspaceId, d.name, pending.items, pending.kind, remember, pending.dropAt, pending.dropped); }}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8,
                    cursor: 'pointer', textAlign: 'left',
                    background: pending.preselect === d.workspaceId
                      ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)'
                      : 'transparent',
                    border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
                  }}
                >
                  <FolderOpen size={13} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
                  <span style={{ flex: 1, minWidth: 0, fontSize: 12 }}>
                    {d.name}
                    <span style={{ display: 'block', fontSize: 9.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {d.extensions.join(' ')}
                    </span>
                  </span>
                  {busy && sendingTo === d.workspaceId && <Loader2 size={12} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />}
                </button>
              ))}
            </div>
            {creating ? (
              <div style={{
                marginTop: 10, padding: 10, borderRadius: 9,
                background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                display: 'flex', flexDirection: 'column', gap: 8,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: 'var(--text-muted)' }}>
                  <FolderOpen size={12} style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', direction: 'rtl' }}>{creating.folder}</span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    value={creating.name}
                    onChange={e => setCreating({ ...creating, name: e.target.value })}
                    onKeyDown={e => { if (e.key === 'Enter') void createAndSend(); }}
                    placeholder={t('capture.vaultName')}
                    style={{
                      flex: 1, minWidth: 0, padding: '6px 10px', borderRadius: 8, fontSize: 12,
                      background: 'var(--bg-void, rgba(0,0,0,0.2))', border: '1px solid var(--border-subtle)',
                      color: 'var(--text-primary)', outline: 'none',
                    }}
                  />
                  <button
                    onClick={() => { void createAndSend(); }}
                    disabled={creating.busy || !creating.name.trim()}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8,
                      cursor: creating.busy ? 'wait' : 'pointer', fontSize: 11.5, whiteSpace: 'nowrap',
                      background: creating.busy || !creating.name.trim()
                        ? 'var(--bg-surface)'
                        : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 18%, transparent)',
                      border: `1px solid ${creating.busy || !creating.name.trim() ? 'var(--border-subtle)' : 'var(--accent-violet, #7c4dff)'}`,
                      color: creating.busy || !creating.name.trim() ? 'var(--text-muted)' : 'var(--text-primary)',
                    }}
                  >
                    {creating.busy && <Loader2 size={12} className="mnemo-spin" />}
                    {t('capture.createSend')}
                  </button>
                </div>
                {creating.err && (
                  <div style={{ fontSize: 11, color: 'var(--accent-danger-text, #e58b8b)' }}>{creating.err}</div>
                )}
              </div>
            ) : (
              <button
                onClick={() => { void pickNewVaultFolder(); }}
                disabled={busy}
                style={{
                  display: 'flex', alignItems: 'center', gap: 7, marginTop: 8, padding: '7px 10px',
                  borderRadius: 8, cursor: 'pointer', fontSize: 11.5, width: '100%',
                  background: 'transparent', border: '1px dashed var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              ><Plus size={13} /> {t('capture.newVault')}</button>
            )}
            {/* Memory AND decoration in one gesture (field 2026-08-27): with
                this on, choosing a vault also pins the images as stickers at
                the drop point. A preference, not a standing capture. */}
            {pending.items.some(isImageItem) && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 12, fontSize: 11.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={alsoSticker}
                  onChange={e => {
                    setAlsoSticker(e.target.checked);
                    localStorage.setItem(ALSO_STICKER_KEY, e.target.checked ? '1' : '0');
                  }}
                />
                {t('capture.alsoStickers')}
              </label>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 8, fontSize: 11.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
              {t('capture.remember')}
            </label>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 4 }}>
              {t('capture.rememberHint')}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
              {/* Never a locked door: while a send runs, this is « Arrêter »
                  (after the current tranche; what is saved stays and is said). */}
              <button
                onClick={() => { if (busy) { stopRef.current = true; setStopping(true); } else setPending(null); }}
                disabled={busy && stopping}
                style={{
                  padding: '5px 12px', borderRadius: 7, cursor: 'pointer', fontSize: 11.5,
                  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
                }}
              >{busy ? t('capture.stop') : t('common.cancel')}</button>
            </div>
          </div>
        </div>
      )}
      {folderAsk && (
        <div
          data-testid="capture-folder-ask"
          onMouseDown={(e) => { if (e.target === e.currentTarget && !folderAsk.busy) setFolderAsk(null); }}
          style={{
            position: 'fixed', inset: 0, zIndex: 12000,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'color-mix(in srgb, var(--bg-void, #000) 45%, transparent)',
          }}
        >
          <div style={{
            minWidth: 340, maxWidth: 480, padding: '16px 18px', borderRadius: 12,
            background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
              {t('capture.folderTitle').replace('{name}', folderAsk.name)}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, fontSize: 10.5, color: 'var(--text-muted)' }}>
              <FolderOpen size={12} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', direction: 'rtl' }}>{folderAsk.path}</span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6, lineHeight: 1.5 }}>
              {t('capture.folderHint')}
            </div>
            {folderAsk.skipped > 0 && (
              <div data-testid="capture-folder-skipped" style={{ fontSize: 11, color: 'var(--accent-warning-text)', marginTop: 4 }}>
                {t('capture.folderSkipped').replace('{n}', String(folderAsk.skipped))}
              </div>
            )}
            {folderAsk.mode === 'ask' ? (
              <>
                <div style={{
                  marginTop: 12, padding: 10, borderRadius: 9,
                  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                  display: 'flex', flexDirection: 'column', gap: 8,
                }}>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{t('capture.folderNewVault')}</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      value={folderAsk.vaultName}
                      onChange={e => setFolderAsk({ ...folderAsk, vaultName: e.target.value })}
                      onKeyDown={e => { if (e.key === 'Enter') void watchFolderInNewVault(); }}
                      placeholder={t('capture.vaultName')}
                      style={{
                        flex: 1, minWidth: 0, padding: '6px 10px', borderRadius: 8, fontSize: 12,
                        background: 'var(--bg-void, rgba(0,0,0,0.2))', border: '1px solid var(--border-subtle)',
                        color: 'var(--text-primary)', outline: 'none',
                      }}
                    />
                    <button
                      onClick={() => { void watchFolderInNewVault(); }}
                      disabled={folderAsk.busy || !folderAsk.vaultName.trim()}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8,
                        cursor: folderAsk.busy ? 'wait' : 'pointer', fontSize: 11.5, whiteSpace: 'nowrap',
                        background: folderAsk.busy || !folderAsk.vaultName.trim()
                          ? 'var(--bg-surface)'
                          : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 18%, transparent)',
                        border: `1px solid ${folderAsk.busy || !folderAsk.vaultName.trim() ? 'var(--border-subtle)' : 'var(--accent-violet, #7c4dff)'}`,
                        color: folderAsk.busy || !folderAsk.vaultName.trim() ? 'var(--text-muted)' : 'var(--text-primary)',
                      }}
                    >
                      {folderAsk.busy && <Loader2 size={12} className="mnemo-spin" />}
                      {t('capture.folderCreate')}
                    </button>
                  </div>
                </div>
                <button
                  onClick={() => { void showAdoptableVaults(); }}
                  disabled={folderAsk.busy}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 7, marginTop: 8, padding: '7px 10px',
                    borderRadius: 8, cursor: 'pointer', fontSize: 11.5, width: '100%',
                    background: 'transparent', border: '1px dashed var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                ><Plus size={13} /> {t('capture.folderExisting')}</button>
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 12, maxHeight: 260, overflowY: 'auto' }}>
                {folderAsk.vaults === null && <Loader2 size={14} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />}
                {folderAsk.vaults?.length === 0 && !folderAsk.err && (
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('capture.folderNoVault')}</div>
                )}
                {folderAsk.vaults?.map(v => (
                  <button
                    key={v.id}
                    disabled={folderAsk.busy}
                    onClick={() => { void watchFolderInVault(v); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8,
                      cursor: 'pointer', textAlign: 'left', background: 'transparent',
                      border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
                    }}
                  >
                    <FolderOpen size={13} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
                    <span style={{ flex: 1, minWidth: 0, fontSize: 12 }}>{v.displayName}</span>
                    {folderAsk.busy && folderAsk.pickedId === v.id && <Loader2 size={12} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />}
                  </button>
                ))}
              </div>
            )}
            {folderAsk.err && (
              <div style={{ fontSize: 11, color: 'var(--accent-danger-text, #e58b8b)', marginTop: 8 }}>{folderAsk.err}</div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
              <button
                onClick={() => setFolderAsk(null)}
                disabled={folderAsk.busy}
                style={{
                  padding: '5px 12px', borderRadius: 7, cursor: 'pointer', fontSize: 11.5,
                  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
                }}
              >{t('common.cancel')}</button>
            </div>
          </div>
        </div>
      )}
      {setupOffer && (
        <div
          onMouseDown={(e) => { if (e.target === e.currentTarget) setSetupOffer(null); }}
          style={{
            position: 'fixed', inset: 0, zIndex: 12000,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'color-mix(in srgb, var(--bg-void, #000) 45%, transparent)',
          }}
        >
          <div style={{
            minWidth: 340, maxWidth: 480, padding: '16px 18px', borderRadius: 12,
            background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
              {t('engineSetup.captureTitle')}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3, marginBottom: 12, lineHeight: 1.5 }}>
              {t('engineSetup.captureNote')}
            </div>
            <Suspense fallback={null}>
              <EngineSetupPanel
                needImages={setupOffer.images}
                needPdf={setupOffer.pdf}
                onAllReady={() => { setSetupOffer(null); setBanner(t('engineSetup.allReady')); }}
              />
            </Suspense>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
              <button
                onClick={() => { sessionStorage.setItem(SETUP_DISMISSED_KEY, '1'); setSetupOffer(null); }}
                style={{
                  padding: '5px 12px', borderRadius: 7, cursor: 'pointer', fontSize: 11.5,
                  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
                }}
              >{t('engineSetup.later')}</button>
            </div>
          </div>
        </div>
      )}
      {placing && (
        <div
          data-testid="sticker-placement"
          onClick={(e) => {
            const el = canvasRef.current;
            // No plane to measure against = no point to fabricate: cancel.
            placing.resolve(el ? worldPointFromClient(el, e.clientX, e.clientY) : null);
            setPlacing(null);
          }}
          style={{ position: 'fixed', inset: 0, zIndex: 12001, cursor: 'crosshair', background: 'transparent' }}
        >
          <div style={{
            position: 'absolute', top: 18, left: '50%', transform: 'translateX(-50%)',
            padding: '8px 14px', borderRadius: 9, fontSize: 11.5, whiteSpace: 'nowrap', pointerEvents: 'none',
            background: 'var(--bg-menu)', border: '1px solid var(--accent-violet, #7c4dff)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.5)', color: 'var(--text-primary)',
          }}>
            {t('capture.placeHint')}
          </div>
        </div>
      )}
      {/* A batch waiting its turn stays SAID until it opens — a banner that
          fades in 3 s would leave « where did my capture go? ». */}
      {queued > 0 && (
        <div data-testid="capture-queued" style={{
          position: 'fixed', bottom: 56, left: '50%', transform: 'translateX(-50%)', zIndex: 12000,
          padding: '5px 10px', borderRadius: 9, fontSize: 10.5,
          background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
        }}>
          {t('capture.queued').replace('{n}', String(queued))}
        </div>
      )}
      {banner && (
        <div style={{
          position: 'fixed', bottom: 22, left: '50%', transform: 'translateX(-50%)', zIndex: 12000,
          padding: '8px 14px', borderRadius: 9, fontSize: 11.5,
          background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
          boxShadow: '0 8px 32px rgba(0,0,0,0.5)', color: 'var(--text-primary)',
        }}>
          {banner}
        </div>
      )}
      {repoTriageModal}
    </>,
    document.body,
  );
}
