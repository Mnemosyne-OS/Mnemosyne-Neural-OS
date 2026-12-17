// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageStudioWidget — the room where images are made (doc 68, doc 92).
 *
 * A BOARD, not a chat log. The first version was a column of turns, and every
 * iteration pushed the picture you were comparing against off the top. Here a
 * variation sits NEXT TO its parent on a plane you pan and zoom, joined by a
 * hairline, so comparing is looking rather than scrolling. Maximize the widget
 * and the board is the whole screen.
 *
 * NOTHING HERE IS MEMORY. Every image lands in the staging vault and stays a
 * file until the human saves it into a vault they chose — the same gate the app
 * sandbox vaults have (doc 58): a machine may write, only a person promotes.
 * The one exception is deliberate and asked for upfront: pick a vault in the
 * "keep everything" selector and each arrival is copied there too.
 *
 * FOUR DOORS can draw (doc 92 §L1): the user's own Gemini key, their Vertex
 * service account, Mnemosyne credits, and eventually a model on this machine.
 * Each is offered only when it can actually produce something, and a door that
 * cannot says why — a hidden route reads as a missing feature.
 *
 * A ZONE IS A ZONE. On Vertex the mask is real inpainting. Everywhere else the
 * model redraws the whole frame and only the rectangle the human drew is taken
 * from that answer, so the pixels outside it are the original's, to the byte.
 */
import { IPC_TIMEOUT_MS, withDeadlineCode } from '../../lib/ipcTimeout';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2, Send, Check, X, Archive, ArchiveRestore, Trash2, KeyRound, RefreshCw, PanelTopOpen, PanelRightClose, Wand2 } from 'lucide-react';
import { type CropRect, isUsableCrop } from './studio/cropGeometry';
import StudioBoard from './studio/StudioBoard';
import { frameBoxes, textBarSpot, ZOOM_MIN, type BoardView, type WorldBox } from './studio/boardView';
import ToolRail from './studio/ToolRail';
import LocalEnginePanel from './studio/LocalEnginePanel';
import StudioBar from './studio/StudioBar';
import PlaneActions from './studio/PlaneActions';
import PlaneMenu from './studio/PlaneMenu';
import PlaneInfo from './studio/PlaneInfo';
import PlaneLayers from './studio/PlaneLayers';
import PlaneAdjust from './studio/PlaneAdjust';
import PlaneExport from './studio/PlaneExport';
import ExportDialog from './studio/ExportDialog';
import StudioPalette, { type PaletteModule } from './studio/StudioPalette';
import BrandKitPanel from './studio/BrandKitPanel';
import KitStrip from './studio/KitStrip';
import ComposePreview, { type ComposeDraft } from './studio/ComposePreview';
import { composeImagePrompt, improveImagePrompt, ComposeError } from './studio/promptComposer';
import { pickModelForRefs } from './studio/refsModel';
import { useVaultScope } from './chat/useVaultScope';

/** Stable options for useVaultScope: the studio lists local vaults only. */
const NO_ORG_SERVER = { withOrgServer: false } as const;
import {
  activeKit, charterVaultOf, parseKits, serializeKits, ridingKit,
  KIT_STORAGE_KEY, KITS_CHANGED_EVENT, SHOW_KITS_EVENT, mergePushedKits, type KitState,
} from './studio/brandKit';
import {
  resolveKitRefs, shrinkForReference, KitResolveError, type ResolvedRef,
} from './studio/brandKitResolve';
import { clampAdjust, type AdjustKey } from './studio/planeFilters';
import { cleanText, makeText, type PlaneText } from './studio/planeText';
import { TOOL_GROUPS, loadQuickTools, serializeQuickTools, QUICK_KEY, type StudioOp } from './studio/studioTools';
import {
  serializeBoards, makeBoard, duplicateBoard, placeChild, placeFirst, placeLayers,
  newBoardId, STORAGE_KEY, DEFAULT_BOARD_W, type Artboard, type BoardRoute,
} from './studio/studioBoardStore';
import {
  activeDoc, addDoc, archiveDoc, archivedDocs, deleteDoc, openDocs, parseDocs,
  patchActive, renameDoc, restoreDoc, serializeDocs,
  DOCS_STORAGE_KEY, type DocsState,
} from './studio/studioDocs';
import {
  BOARD_FORMATS, FREE_FORMAT_ID, formatById, formatLabel, frameRect,
} from './studio/boardFormats';
import {
  base64Of, mimeOf, decode, cropToDataUrl, maskFromZone, recomposeZone, bakeLayout, hasLayout,
} from './studio/studioImageOps';
import { ROUTE_LABEL, errorTextOf } from './studio/studioErrors';
import { offeredRoutes, firstRoute } from './studio/offeredRoutes';
import FloatingPanel from './studio/FloatingPanel';
import { withCeiling, LAYERS_CEILING_MS, STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT } from './studio/callCeiling';
import { fitRatio, lockFor, isWholePicture } from './studio/cropGeometry';
import {
  parseFloatBox, FLOAT_BOX_KEY, FLOAT_ON_KEY, KIT_FLOAT_BOX_KEY, KIT_FLOAT_DEFAULT, KIT_FLOAT_ON_KEY, type FloatBox,
} from './studio/floatBox';
import {
  shownBoards, membersOf, newGroupId, stackFrontFirst, type LayerGroup,
} from './studio/layerTree';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import { usePlanePictures } from './studio/usePlanePictures';
import { usePlaneEdits } from './studio/usePlaneEdits';
import { useStudioLayers } from './studio/useStudioLayers';
import { useBoardExport } from './studio/useBoardExport';
import { useStudioClipboard } from './studio/useStudioClipboard';
import { useStudioKeys } from './studio/useStudioKeys';
import AlignBar from './studio/AlignBar';
import TextToolbar from './studio/TextToolbar';
import PlaneTextScan from './studio/PlaneTextScan';
import { lineColors, textPlaneFor, toScanLines, zoneForLine, type ScanLine } from './studio/textScanModel';
import { alignBoxes, distributeBoxes, type AlignHow, type DistributeHow } from './studio/planeAlign';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useFarView } from '../../hooks/useFarView';
import { useI18n } from '../../i18n/useI18n';
import { armPlacement } from '../canvas/ornaments/stickerPlacement';
import { requestCaptureFlow } from '../canvas/captureDoorEvent';
import { boardPointAt, isKitDrag, kitPathOf } from './studio/kitDrag';
import QuickFar from './studio/QuickFar';
import { useQuickStudio } from './studio/useQuickStudio';
import { heightFor } from './studio/quickBatch';
import { requestWidgetFocus } from '../canvas/canvasPan';
import { creditRefusalOf } from '../../lib/creditRefusal';
import { CreditPacks } from './wallet/CreditPacks';

type StudioProps = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;

/** One image model a route can reach, as the host reports it. */
interface StudioModel {
  id: string;
  label?: string;
  method: 'generateContent' | 'predict';
  supportsMask: boolean;
  /** How many brand-kit pictures this model may be shown. Absent on a host
   *  that predates references, which is read as none rather than as many. */
  refsMax?: number;
  /** Who made it, on a route serving many makers (OpenRouter). */
  vendor?: string;
}

interface StudioRoute {
  route: BoardRoute;
  available: boolean;
  reason?: string;
  needsModelName?: boolean;
  /** This route can split a design into layers (OpenRouter). */
  layers?: boolean;
  models: StudioModel[];
}

/** One vault that can take a saved image. */
interface StudioVault { workspaceId: string; name: string }

/**
 * Reasons that mean "you never set this up", as opposed to "this is broken".
 *
 * The first kind is hidden from the selector; the second keeps its place, since
 * someone configured it on purpose and needs to read why it will not draw.
 */
/** Inert handlers for the distance view, stable across renders: a new arrow
 *  each time would break the memo on every plane, and the cheap view would cost
 *  more than the working one. */
const EMPTY_SELECTION: string[] = [];
const NO_SELECT = (): void => {};
const NO_SELECT_MANY = (): void => {};
const NO_MOVE = (): void => {};
const NO_MOVE_MANY = (): void => {};
const NO_RESIZE = (): void => {};
const NO_ROTATE = (): void => {};
const NO_MENU = (): void => {};
const NO_ZONE = (): void => {};
const NO_TEXT = (): void => {};

/** The crop frame's shapes: free, the picture's own, then the usual ratios. */
/** The prompt assistant's answer, however slow the model is (doc 92 §24). */
const COMPOSE_CEILING_MS = 90_000;

/** A history key that never merges: one press, one step (doc 92 §17.4). */
const once = (): string => `once:${Date.now()}:${Math.random()}`;

/** Reading a line's colour off the decoded picture: a moment, or white. */
const COLOR_CEILING_MS = 3000;

/** One OCR call from the studio, cold engine included (main bounds its own call at 90 s). */
const TEXT_CEILING_MS = 120_000;

/**
 * A line's colours read off the picture it sits on (doc 92 §20). Decoding
 * happens here, in the window that already holds the pixels; the arithmetic is
 * `lineColors`, which a test can reach.
 */
async function readLineColors(url: string, box: CropRect): Promise<{ text: string; background: string }> {
  const img = await decode(url);
  const sx = Math.max(0, Math.floor(box.x * img.naturalWidth));
  const sy = Math.max(0, Math.floor(box.y * img.naturalHeight));
  const sw = Math.max(2, Math.round(box.w * img.naturalWidth));
  const sh = Math.max(2, Math.round(box.h * img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('NO_CANVAS');
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  return lineColors(ctx.getImageData(0, 0, sw, sh).data, sw, sh);
}

/** The longest side of an image pasted onto the board, in pixels. */
const PASTE_MAX_SIDE = 4096;

/** How long the board must stay still before the plans are written to storage. */
const SAVE_PAUSE_MS = 400;

const CROP_RATIOS = ['free', 'original', '1:1', '4:3', '3:4', '16:9', '9:16'] as const;

/** The shapes offered. Mirrors ASPECT_RATIOS main-side, which is what filters
 *  them before they reach a provider — this list is the UI half. */
const ASPECTS = ['1:1', '4:3', '3:4', '16:9', '9:16'];

/** The narrowest the studio is usable at, with the board alone. Opening the
 *  palette asks the shell for this PLUS the dock, so the board keeps it. */
/**
 * What this room calls itself.
 *
 * Its OWN version, not the app's: the studio is where the week's work lands and
 * saying so is what makes a rough edge read as a rough edge rather than as a
 * shipped product being broken.
 */
const STUDIO_VERSION = 'Beta 0.8';

const STUDIO_MIN_W = 520;
/**
 * The docked palette's width, owned here because this is what asks for both:
 * the room the shell grows by, and the column that fills it.
 *
 * 🪤 It lived in StudioPalette.tsx next to the component, and React Fast
 * Refresh killed the whole canvas over it — a module that exports a component
 * AND a constant is re-executed inconsistently, and the import fails with "does
 * not provide an export named PALETTE_W". Green in tsc, green in the tests,
 * dead in dev.
 */
const PALETTE_W = 236;

/** The matte ops, reaching the same main-side pipeline as the canvas menu. */
const MATTE_CALL: Record<string, (p: string) => Promise<{ success: boolean; error?: string; data?: { path: string } }>> = {
  rmbg: (p) => window.mnemo.theia.removeBackground(p),
  'crop-subject': (p) => window.mnemo.theia.cropSubject(p),
  blur: (p) => window.mnemo.theia.blurBackground(p),
  outline: (p) => window.mnemo.theia.outlineSticker(p),
};

/** A picture is a couple of megabytes over the bridge: generous, and finite. */


export default function ImageStudioWidget(props: StudioProps) {
  const { t } = useI18n();
  const [routes, setRoutes] = useState<StudioRoute[] | null>(null);
  /** Why the doors could not be read, already a code; null when they were (or are being) read. */
  const [routesError, setRoutesError] = useState<string | null>(null);
  const [route, setRoute] = useState<BoardRoute>('gemini');
  const [modelId, setModelId] = useState('');
  /** Typed by hand when a Vertex project will not list its catalogue. */
  const [namedModel, setNamedModel] = useState('');
  const [vaults, setVaults] = useState<StudioVault[]>([]);
  const [keepIn, setKeepIn] = useState('');
  // The brand kit: which pictures from memory every generation must honour.
  const [kits, setKits] = useState<KitState>(() => parseKits(localStorage.getItem(KIT_STORAGE_KEY)));
  /**
   * The prompt Mnemosyne wrote, waiting to be read.
   *
   * Nothing is drawn while this exists: an image is billed and is built from
   * this text, and a person who never read it cannot be said to have asked for
   * what came back.
   */
  const [draft, setDraft] = useState<ComposeDraft | null>(null);
  const [composing, setComposing] = useState(false);
  /**
   * Every vault, for the WRITTEN charter. The same house hook the chat uses
   * for its own read scope, so a vault created anywhere reaches this list
   * without reopening the studio.
   *
   * The callback it takes is how a stale selection is cleared: a charter vault
   * that no longer exists must not stay named on a kit. The hook hands over the
   * ids that EXIST and each caller prunes its own shape — the studio names one
   * vault, the chat holds a set of them.
   */
  // The studio never offers a space of the organisation server (doc 271): it never asks.
  const { vaultList } = useVaultScope(useCallback((known: string[]) => {
    setKits(prev => {
      const kit = activeKit(prev);
      const named = kit?.charterVaultId ?? '';
      if (!kit || !named || known.includes(named)) return prev;
      return { ...prev, kits: prev.kits.map(k => (k.id === kit.id ? { ...k, charterVaultId: '' } : k)) };
    });
  }, []), NO_ORG_SERVER);
  const textVaults = useMemo(
    () => vaultList.map(v => ({ id: v.id, name: v.name })),
    [vaultList],
  );
  useEffect(() => {
    try {
      localStorage.setItem(KIT_STORAGE_KEY, serializeKits(kits));
      window.dispatchEvent(new Event(KITS_CHANGED_EVENT));
    } catch (err) {
      // A kit that is not remembered is an annoyance; it must never stop the
      // studio from drawing.
      console.warn('[STUDIO] brand kit could not be saved:', err);
    }
  }, [kits]);
  const [aspect, setAspect] = useState('');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /**
   * The last picture was refused for want of Mnemosyne credit: the packs show,
   * near and far, until a picture lands (lib/creditRefusal).
   */
  const [creditRefused, setCreditRefused] = useState(false);
  /** The export, while it runs and once it is over. Null when none has been
   *  asked for — or when the human backed out of the save dialog, which is a
   *  decision and not an outcome. */
  /**
   * How far the board is.
   *
   * 🚨 The studio is mostly TOOL: seven controls in a bar, a rail, a docked
   * palette, a prompt box. All of it stops being legible long before the
   * pictures do, and at distance it is what covers the only thing worth looking
   * at from there (field 2026-08-29: from afar, only the design should show).
   *
   * So distance keeps the plane and drops the workshop around it.
   */
  const far = useFarView(props.id);
  /** The archived plan whose delete has been armed. Two presses: this one
   *  cannot be taken back, and the drawer is where things are safe. */
  const [confirmForget, setConfirmForget] = useState<string | null>(null);
  /**
   * A picture pasted into the prompt box: "make it look like THIS".
   *
   * ⛔ Deliberately NOT part of the kit and never written to storage. A charter
   * is permanent and a pasted reference is a passing idea; letting one become
   * the other is how a brand drifts on the first style experiment. It rides
   * alongside the kit for as long as it is on screen, and dies with the widget.
   */
  const [inspiration, setInspiration] = useState<{ data: string; mimeType: string; url: string } | null>(null);

  /**
   * The plans that are open.
   *
   * 🚨 The first read after this shipped finds nothing under the new key and
   * everything under the old one. `parseDocs` adopts that board as the first
   * plan: an empty studio would read as "my work is gone".
   */
  const [docs, setDocs] = useState<DocsState>(() => {
    try {
      return parseDocs(
        window.localStorage.getItem(DOCS_STORAGE_KEY),
        window.localStorage.getItem(STORAGE_KEY),
        t('imageStudio.doc.first'),
        Date.now(),
      );
    } catch (err) {
      console.warn('[STUDIO] the plans could not be read:', err);
      return parseDocs(null, null, t('imageStudio.doc.first'), Date.now());
    }
  });
  /**
   * The planes of the plan being looked at.
   *
   * Kept as its own state rather than read out of `docs` on every render: every
   * edit in this widget goes through `setBoards`, and threading each of them
   * through the document list would be a rewrite with a bug in it. The two are
   * merged on a switch and on every save.
   */
  const [boards, setBoards] = useState<Artboard[]>(() => {
    try {
      // A restored plane carries a CODE where a live one carries a sentence
      // (nothing translated it on the way to disk). Say it in words now, or the
      // board shows the user an identifier.
      return activeDoc(docs).boards.map(b => (b.error ? { ...b, error: errorTextOf(b.error, t) } : b));
    } catch (err) {
      console.warn('[STUDIO] board could not be read:', err);
      return [];
    }
  });
  /** The plan's layers folders (doc 92 §17), merged into `docs` like `boards`. */
  const [groups, setGroups] = useState<LayerGroup[]>(() => activeDoc(docs).groups ?? []);
  /**
   * What is ON the board: every plane whose eye, and every folder's around it,
   * is open. The board draws and exports this; the panel lists everything.
   */
  const shown = useMemo(() => shownBoards(boards, groups), [boards, groups]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /**
   * The other planes picked, beside the primary one.
   *
   * `selectedId` stays the plane every PANEL talks about: a details panel
   * showing four planes at once shows nothing. This is what moves together and
   * what the board outlines.
   */
  const [alsoSelected, setAlsoSelected] = useState<string[]>([]);
  /** The plane a right-click opened a menu on, and where the cursor was. */
  const [menuAt, setMenuAt] = useState<{ board: Artboard; x: number; y: number } | null>(null);
  /** The plane whose info panel is open, by id: the panel follows the plane's
   *  live state, so holding the object would show a stale rating. */
  // Open by default: the tools are the point of this room, and a panel nobody
  // opens is a panel nobody knows about.
  const [paletteOpen, setPaletteOpen] = useState(true);
  // Per plan: switching back to one returns you where you were.
  const [view, setView] = useState<BoardView>(() => activeDoc(docs).view);
  /** The frame this plan is for, by id. The board stays infinite either way. */
  const [formatId, setFormatId] = useState<string>(() => activeDoc(docs).formatId);
  /** The plane whose zone is being drawn, the zone, and what it is for. */
  const [zoning, setZoning] = useState<string | null>(null);
  const [zone, setZone] = useState<CropRect | null>(null);
  const [zoneOp, setZoneOp] = useState<StudioOp | null>(null);
  /** Step progress of a local generation. null when the route cannot report. */
  const [pendingPct, setPendingPct] = useState<number | null>(null);
  /** The layers panel taken out of the palette, and where it floats. */
  const [layersFloating, setLayersFloating] = useState<boolean>(() => {
    try { return window.localStorage.getItem(FLOAT_ON_KEY) === '1'; } catch (err) {
      console.warn('[STUDIO] floating layers flag unreadable:', err);
      return false;
    }
  });
  const [floatBox, setFloatBox] = useState<FloatBox>(() => {
    try { return parseFloatBox(window.localStorage.getItem(FLOAT_BOX_KEY)); } catch (err) {
      console.warn('[STUDIO] floating layers box unreadable:', err);
      return parseFloatBox(null);
    }
  });
  useEffect(function saveLayersFloat() {
    try {
      window.localStorage.setItem(FLOAT_ON_KEY, layersFloating ? '1' : '0');
      window.localStorage.setItem(FLOAT_BOX_KEY, JSON.stringify(floatBox));
    } catch (err) {
      console.warn('[STUDIO] floating layers could not be saved:', err);
    }
  }, [layersFloating, floatBox]);
  /** The brand kit taken out of the palette (doc 92 §30), same rules as the layers. */
  const [kitFloating, setKitFloating] = useState<boolean>(() => {
    try { return window.localStorage.getItem(KIT_FLOAT_ON_KEY) === '1'; } catch (err) {
      console.warn('[STUDIO] floating kit flag unreadable:', err);
      return false;
    }
  });
  const [kitFloatBox, setKitFloatBox] = useState<FloatBox>(() => {
    try { return parseFloatBox(window.localStorage.getItem(KIT_FLOAT_BOX_KEY), KIT_FLOAT_DEFAULT); } catch (err) {
      console.warn('[STUDIO] floating kit box unreadable:', err);
      return KIT_FLOAT_DEFAULT;
    }
  });
  // The kits agents pushed (doc 244 §9), merged at mount and on each push,
  // each push once: the studio is the one that saves them.
  useEffect(() => {
    let alive = true;
    const pull = () => {
      void withDeadlineCode(window.mnemo.theia.pushedKits(), 'TIMEOUT', IPC_TIMEOUT_MS).then((r) => {
        if (!alive) return;
        if (!r.success || !r.data) { console.error('[STUDIO] pushed brand kits unreadable:', r.error); return; }
        const rows = r.data;
        setKits(prev => mergePushedKits(prev, rows));
      }).catch((err: unknown) => console.error('[STUDIO] pushed brand kits unreadable:', err));
    };
    pull();
    const off = window.mnemo.theia.onKitsPushed(pull);
    return () => { alive = false; off(); };
  }, []);
  // Another window asked for the kits ("Manage kits" in the review's thumbnail):
  // the panel comes out of the palette. A studio opened by that same click
  // reads the flag the asker stored instead.
  useEffect(() => {
    const show = () => setKitFloating(true);
    window.addEventListener(SHOW_KITS_EVENT, show);
    return () => window.removeEventListener(SHOW_KITS_EVENT, show);
  }, []);
  useEffect(function saveKitFloat() {
    try {
      window.localStorage.setItem(KIT_FLOAT_ON_KEY, kitFloating ? '1' : '0');
      window.localStorage.setItem(KIT_FLOAT_BOX_KEY, JSON.stringify(kitFloatBox));
    } catch (err) {
      console.warn('[STUDIO] floating kit could not be saved:', err);
    }
  }, [kitFloating, kitFloatBox]);
  /** The shape the crop frame keeps: 'free', 'original', or a pixel ratio like '16:9'. */
  const [cropRatio, setCropRatio] = useState<string>('free');
  /** The plane being split into layers, and since when: drives the loader. */
  const [splitting, setSplitting] = useState<{ id: string; startedAt: number } | null>(null);
  const [quick, setQuick] = useState<Record<string, StudioOp>>(() => {
    try {
      return loadQuickTools(window.localStorage.getItem(QUICK_KEY));
    } catch {
      return loadQuickTools(null);
    }
  });

  const wrapRef = useRef<HTMLDivElement | null>(null);

  // Every plane's bytes, and the reasons the missing ones are missing.
  const { urls, readErrors, seed, retry: retryRead } = usePlanePictures(boards.map(b => b.path));

  const selected = useMemo(() => boards.find(b => b.id === selectedId) ?? null, [boards, selectedId]);
  /**
   * The doors worth listing.
   *
   * ⛔ A provider you never configured is not a broken door, it is a door you do
   * not have. Listing six of them so five can say "no key" is a selector made of
   * things that do not concern you (field 2026-08-29: "sert à rien de dire y'a
   * pas de key si l'user a rien renseigné").
   *
   * A door that IS configured and still cannot draw keeps its place and its
   * reason: that one is a fact about a setup someone made on purpose.
   *
   * 🚨 When nothing at all is configured the WHOLE list comes back, or the
   * studio would open with an empty selector and no way to learn what exists.
   */
  const offered = useMemo(() => (routes ? offeredRoutes(routes) : null), [routes]);

  const currentRoute = useMemo(() => routes?.find(r => r.route === route) ?? null, [routes, route]);
  const currentModel = useMemo(
    () => currentRoute?.models.find(m => m.id === modelId) ?? null,
    [currentRoute, modelId],
  );
  /** True when the chosen model keeps the pixels outside a zone by itself. */
  const hasRealMask = !!currentModel?.supportsMask;
  /**
   * How many kit pictures this door can carry.
   *
   * A host that predates references says nothing, and nothing is read as ZERO:
   * assuming "it probably takes some" is how a charter gets sent into a void
   * and billed. No model chosen yet is the same unknown.
   */
  const refsMax = currentModel?.refsMax ?? 0;
  /** The kit whose pictures ride, or null — on, chosen, and not empty. */
  const kit = useMemo(() => ridingKit(kits), [kits]);
  /** The kit that is SELECTED, riding or not. The strip shows this one: a
   *  charter switched off is still something the human needs to see. */
  const shownKit = useMemo(() => activeKit(kits), [kits]);
  /**
   * A kit that is on but cannot travel on this route.
   *
   * Deliberately BLOCKING: the human asked for their charter, and drawing
   * without it would return something that looks right and is not. The way
   * out is one click on the kit's own switch, which the message names.
   */
  /** Everything that would ride as a reference this turn: the kit, plus a
   *  pasted picture. The route's ceiling counts them together. */
  const refCount = (kit?.picks.length ?? 0) + (inspiration ? 1 : 0);
  /** The vault whose written charter feeds the prompt, or empty for none. */
  const charterVaultId = useMemo(() => charterVaultOf(kits), [kits]);
  /**
   * The model takes NO picture but the kit has a written charter: the words
   * ride and the pictures stay home, SAID on the strip (doc 92 §24, chosen by
   * the person over a hard stop). Without a charter there is nothing of the
   * kit left to send, so that case still blocks.
   */
  const picturesHome = refCount > 0 && refsMax === 0 && !!charterVaultId;
  const kitBlocked = refCount > 0 && (refsMax === 0 ? !charterVaultId : refCount > refsMax);
  const charterVaultName = useMemo(
    () => textVaults.find(v => v.id === charterVaultId)?.name ?? charterVaultId,
    [textVaults, charterVaultId],
  );

  /** `addText` is declared after the rail's handler: reached through a ref. */
  const addTextRef = useRef<() => void>(() => {});

  /** Everything picked, primary first. */
  const selectedIds = useMemo(
    () => (selectedId ? [selectedId, ...alsoSelected.filter(id => id !== selectedId)] : []),
    [selectedId, alsoSelected],
  );

  /**
   * Picking a plane. `additive` is ctrl or cmd: it adds the plane to the group,
   * or takes it back out.
   *
   * ⛔ A plain pick CLEARS the group. Without that, a plane picked five minutes
   * ago would still travel with the one being dragged now.
   */
  const pick = useCallback(function pickImpl(id: string | null, additive = false) {
    if (!additive || !id) {
      setSelectedId(id);
      setAlsoSelected([]);
      return;
    }
    setSelectedId(prev => {
      if (prev === null) return id;
      if (prev !== id) {
        setAlsoSelected(rest => (rest.includes(id) ? rest.filter(x => x !== id) : [...rest, id]));
      }
      return prev;
    });
  }, []);

  /** Picks a whole group at once, from the marquee. */
  const pickMany = useCallback((ids: string[]) => {
    setSelectedId(ids[0] ?? null);
    setAlsoSelected(ids.slice(1));
  }, []);


  const errorText = useCallback((code: string): string => errorTextOf(code, t), [t]);


  /**
   * Asks every door what it can do.
   *
   * `pick` only on the first pass: a refresh after installing a local model
   * must not yank the user onto another route mid-thought.
   */
  const refreshRoutes = useCallback(async function refreshRoutesImpl(pick = false) {
    try {
      const res = await withCeiling(window.mnemo.theia.imageRoutes(), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
      const rows = (res?.success && res.data ? res.data.routes : []) as StudioRoute[];
      // An unread list is not an empty one: the far view says which it is.
      setRoutesError(res?.success ? null : (res?.error ?? 'FAILED'));
      setRoutes(rows);
      const list = offeredRoutes(rows);
      // On the way in, or whenever the door we point at is not one the selector
      // shows: land on a listed door. Pointing at a row nobody can see reads as
      // a selector showing the wrong thing.
      if (pick || !list.some(r => r.route === route)) {
        const first = firstRoute(list);
        if (first) {
          setRoute(first.route);
          setModelId(first.models[0]?.id ?? '');
        }
      } else {
        // The route stays; its models may have just appeared.
        setModelId(prev => prev || (rows.find(r => r.route === route)?.models[0]?.id ?? ''));
      }
    } catch (err) {
      console.error('[STUDIO] imageRoutes failed:', err);
      setRoutesError(err instanceof Error ? err.message : String(err));
      setRoutes([]);
    }
  }, [route]);

  // Which doors can draw. Asked once on open — these are network calls on
  // metered credentials, not something a re-render may repeat.
  useEffect(() => {
    void refreshRoutes(true);
    // Deliberately once: refreshRoutes is re-created when the route changes,
    // and re-running this would re-pick a door under the user's hand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A local generation reports its steps on the engine's progress channel.
  // Without the cleanup a reopened studio would stack listeners and the
  // percentage would jump between two runs.
  useEffect(function followEngineProgress() {
    const off = window.mnemo.theia.onProgress(p => {
      if (p.kind !== 'generate') return;
      // A drawing that carries a jobId is someone else's (the chat's image
      // card): the studio sends none, and its bar must not move with theirs.
      if (p.jobId) return;
      setPendingPct(p.done ? null : p.pct);
    });
    return off;
  }, []);

  // The vaults an image can be saved into. Same list the gallery shows.
  useEffect(function readGalleryVaults() {
    let alive = true;
    void (async () => {
      try {
        const res = await withCeiling(window.mnemo.theia.galleryVaults(), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
        if (!alive || !res?.success || !res.data) return;
        setVaults(res.data.vaults.map(v => ({ workspaceId: v.workspaceId, name: v.name })));
      } catch (err) {
        // A missing vault list costs the SAVE button, not the studio.
        console.error('[STUDIO] galleryVaults failed:', err);
      }
    })();
    return () => { alive = false; };
  }, []);




  // The plans survive the widget closing. The live board is merged into the
  // active one on the way out, which is the only place the two meet.
  //
  // 🪤 Written AFTER the hand stops, never per frame: a drag or a pan changes
  // `boards`/`view` on every pointer move, and serialising every plan into
  // storage that often made moving a plane stutter (field 2026-09-29). The
  // pending write is flushed on unmount and when the page goes away, so a
  // close in the middle of the pause loses nothing.
  const saveRef = useRef<() => void>(() => {});
  saveRef.current = () => {
    try {
      window.localStorage.setItem(
        DOCS_STORAGE_KEY,
        serializeDocs(patchActive(docs, { boards, view, formatId, groups })),
      );
      // ⛔ The old single-board key is the fallback, and it is written ONLY
      // when the plan being looked at has planes on it.
      //
      // 🚨 Writing it unconditionally emptied it the moment someone opened a
      // new plan, which is exactly when the net matters: it is what a build
      // without documents reads, and what parseDocs adopts if the document
      // list ever rots. A net that clears itself is worse than no net.
      if (boards.length > 0) window.localStorage.setItem(STORAGE_KEY, serializeBoards(boards));
    } catch (err) {
      console.warn('[STUDIO] the plans could not be saved:', err);
    }
  };
  useEffect(() => {
    const timer = window.setTimeout(() => saveRef.current(), SAVE_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [docs, boards, view, formatId, groups]);
  useEffect(() => {
    const flush = (): void => saveRef.current();
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, []);

  /**
   * Switches plan, saving the one being left.
   *
   * The merge happens HERE and not in the effect above, because the effect
   * writes storage and never state: without this, switching would load the new
   * plan's planes over the old plan's unsaved ones.
   */
  const switchDoc = useCallback(function switchDocImpl(id: string) {
    if (id === docs.activeId) return;
    // 🚨 A picture or a split still on its way lands on whatever plan is ACTIVE
    // when it answers: leaving the plan mid-job put the layers on the wrong one
    // (doc 92 §17.2). Refused and said, never done behind the job's back.
    if (busy) { setNotice(t('imageStudio.docLockedBusy')); return; }
    const saved = patchActive(docs, { boards, view, formatId, groups });
    const target = saved.docs.find(d => d.id === id);
    if (!target) return;
    setDocs({ ...saved, activeId: id });
    setBoards(target.boards);
    setGroups(target.groups ?? []);
    setView(target.view);
    setFormatId(target.formatId);
    setSelectedId(null);
  }, [docs, boards, view, formatId, groups, busy, t]);

  /** Opens an empty plan and moves to it. At the cap this does nothing and
   *  says so, rather than closing the oldest one for you. */
  const newDoc = useCallback(function newDocImpl() {
    if (busy) { setNotice(t('imageStudio.docLockedBusy')); return; }
    const saved = patchActive(docs, { boards, view, formatId, groups });
    const next = addDoc(saved, t('imageStudio.doc.newName'), Date.now());
    if (next === saved) { setNotice(t('imageStudio.doc.full')); return; }
    setDocs(next);
    setBoards([]);
    setGroups([]);
    setView({ x: 0, y: 0, zoom: 1, rot: 0 });
    setFormatId(FREE_FORMAT_ID);
    setSelectedId(null);
  }, [docs, boards, view, formatId, groups, busy, t]);

  /** Moves to whichever plan the store now points at, loading its state. */
  const goToDoc = useCallback(function goToDocImpl(next: DocsState) {
    if (busy && next.activeId !== docs.activeId) { setNotice(t('imageStudio.docLockedBusy')); return; }
    const target = activeDoc(next);
    setDocs(next);
    setBoards(target.boards);
    setGroups(target.groups ?? []);
    setView(target.view);
    setFormatId(target.formatId);
    setSelectedId(null);
  }, [busy, docs.activeId, t]);

  /**
   * Puts the plan being looked at away. Its planes are kept.
   *
   * 🚨 This used to DELETE, under a button that said "close". Close promises a
   * way back everywhere else it is written, and there was none.
   */
  const archiveOne = useCallback((id: string) => {
    // Save first: the plan being put away must keep what is on screen, and so
    // must the one being looked at when it is a different plan.
    const saved = patchActive(docs, { boards, view, formatId });
    const next = archiveDoc(saved, id);
    if (next === saved) { setNotice(t('imageStudio.doc.lastOne')); return; }
    goToDoc(next);
  }, [docs, boards, view, formatId, goToDoc, t]);

  const archiveCurrent = useCallback(() => archiveOne(docs.activeId), [archiveOne, docs.activeId]);

  const restore = useCallback((id: string) => {
    const saved = patchActive(docs, { boards, view, formatId });
    const next = restoreDoc(saved, id);
    if (next === saved) { setNotice(t('imageStudio.doc.full')); return; }
    goToDoc(next);
  }, [docs, boards, view, formatId, goToDoc, t]);

  /** Throws one away for good. Offered on archived plans only, so nothing on
   *  the bench can vanish under a click meant for something else. */
  const forget = useCallback((id: string) => {
    goToDoc(deleteDoc(patchActive(docs, { boards, view, formatId }), id));
  }, [docs, boards, view, formatId, goToDoc]);

  /** The frame this plan is for, in board points, or null on the free plane. */
  const format = useMemo(() => formatById(formatId), [formatId]);
  const frame = useMemo(() => frameRect(format), [format]);

  const patch = useCallback((id: string, next: Partial<Artboard>) => {
    setBoards(prev => prev.map(b => (b.id === id ? { ...b, ...next } : b)));
  }, []);

  /**
   * Editing in place, and Ctrl+Z. Declared here because everything it needs —
   * the board, the busy flag, the way to name an error — exists by now, and
   * everything that uses it comes after.
   */
  /**
   * Whether the studio is where the human is working: the last press landed in
   * it. A press in ANOTHER window of the canvas hands the keys back; a press
   * outside every window (a menu portalled to the body, the plane itself)
   * changes nothing. Read by Ctrl+Z and Ctrl+C/X/V (doc 92 §17.5).
   */
  const activeRef = useRef(false);
  useEffect(() => {
    const onPress = (e: Event): void => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest) return;
      const mine = wrapRef.current?.closest('[data-widget-id]') ?? wrapRef.current;
      if (mine?.contains(target)) activeRef.current = true;
      else if (target.closest('[data-widget-id]')) activeRef.current = false;
    };
    document.addEventListener('pointerdown', onPress, true);
    document.addEventListener('contextmenu', onPress, true);
    return () => {
      document.removeEventListener('pointerdown', onPress, true);
      document.removeEventListener('contextmenu', onPress, true);
    };
  }, []);
  const isActive = useCallback(() => activeRef.current, []);

  const edits = usePlaneEdits({
    boards, busy, setBusy, setBoards, setGroups, setSelectedId, setNotice, patch, errorText, seed, isActive,
  });
  const { applyToPlane, writeStaged } = edits;

  // 🚨 Another plan on screen = an empty history. A layers step holds the
  // planes of the plan it was taken on, and undone here it would put them on
  // this one (doc 92 §17.3).
  const resetHistory = edits.reset;
  useEffect(() => { resetHistory(); }, [docs.activeId, resetHistory]);

  /** Every change to the layers, each one undoable (doc 92 §17.3). */
  const layers = useStudioLayers({
    boards, groups, setBoards, setGroups, selectedId, setSelectedId,
    recordTree: edits.recordTree, retire: edits.retire, t,
  });

  /**
   * Changes some fields of planes AND remembers the way back (doc 92 §17.4).
   *
   * Every gesture that is not a picture edit and not a layers change comes
   * through here: moving, sizing, turning, flipping, sliders, text. The frames
   * of one gesture share a `mergeKey` and fold into ONE step; a button press
   * passes a key of its own, so two quick presses are two steps.
   *
   * The before is read off the planes as they are NOW (a ref, so the handler
   * stays stable for the board's memo): only the first frame's before is kept.
   */
  const boardsNow = useRef(boards);
  boardsNow.current = boards;
  const { recordFields } = edits;
  const track = useCallback((
    label: string, mergeKey: string, changes: Array<{ id: string; next: Partial<Artboard> }>,
  ) => {
    const byId = new Map(boardsNow.current.map(b => [b.id, b]));
    recordFields(label, mergeKey, changes.flatMap(({ id, next }) => {
      const b = byId.get(id);
      if (!b) return [];
      const before = Object.fromEntries(Object.keys(next).map(k => [k, b[k as keyof Artboard]])) as Partial<Artboard>;
      return [{ id, before, after: next }];
    }));
  }, [recordFields]);
  /** One plane, tracked and applied. */
  const trackPatch = useCallback((label: string, mergeKey: string, id: string, next: Partial<Artboard>) => {
    track(label, mergeKey, [{ id, next }]);
    patch(id, next);
  }, [track, patch]);

  /** Writes down where a dragged group landed. The board owns the arithmetic:
   *  it captured where each plane started. */
  const moveMany = useCallback((moves: Array<{ id: string; x: number; y: number }>) => {
    track(t('imageStudio.historyMove'), `move:${moves.map(m => m.id).sort().join(',')}`,
      moves.map(m => ({ id: m.id, next: { x: m.x, y: m.y } })));
    const by = new Map(moves.map(m => [m.id, m]));
    setBoards(prev => prev.map(b => {
      const to = by.get(b.id);
      return to ? { ...b, x: to.x, y: to.y } : b;
    }));
  }, [track, t]);

  /** Ctrl+C, Ctrl+X, Ctrl+V on the planes, across plans (doc 92 §17.5). */
  const viewCenter = useCallback(function viewCenterImpl() {
    const el = wrapRef.current;
    const w = el?.clientWidth ?? 600;
    const h = el?.clientHeight ?? 400;
    return { x: (w / 2 - view.x) / view.zoom, y: (h / 2 - view.y) / view.zoom };
  }, [view]);

  /** Where a new plane goes: beside its parent, or under the eye. */
  const spotFor = useCallback(function spotForImpl(parent: Artboard | null, all: Artboard[]): { x: number; y: number } {
    if (parent) return placeChild(parent, all);
    const el = wrapRef.current;
    const w = el?.clientWidth ?? 600;
    const h = el?.clientHeight ?? 400;
    return placeFirst({ x: (w / 2 - view.x) / view.zoom, y: (h / 2 - view.y) / view.zoom }, DEFAULT_BOARD_W);
  }, [view]);

  /** Reads a result back and lands it on its plane, ready or explained. */
  const land = useCallback(async function landImpl(id: string, res: { success: boolean; error?: string; data?: { path?: string; model?: string; device?: string; costUsd?: number } } | null) {
    const outPath = res?.success ? (res.data?.path ?? null) : null;
    let url: string | null = null;
    if (outPath) {
      const read = await window.mnemo.stickers.imageData(outPath);
      url = read?.success && read.data ? read.data : null;
      if (url) {
        seed(outPath, url as string);
      }
    }
    patch(id, {
      status: res?.success && outPath && url ? 'ready' : 'error',
      path: outPath,
      ...(res?.data?.model ? { model: res.data.model } : {}),
      // Said, never inferred: a run that fell to the CPU took minutes and the
      // plane has to be able to say so.
      ...(res?.data?.device ? { device: res.data.device } : {}),
      // The provider's bill for this picture, only when it reported one.
      ...(typeof res?.data?.costUsd === 'number' ? { costUsd: res.data.costUsd } : {}),
      error: res?.success
        ? (outPath && !url ? errorText('NO_IMAGE_RETURNED') : null)
        : errorText(res?.error ?? 'FAILED'),
    });
    if (res?.success) setCreditRefused(false);
    else if (creditRefusalOf(res?.error)) setCreditRefused(true);
    // Whether the plane now shows a picture: the far view's tile says the same thing.
    return !!(res?.success && outPath && url);
  }, [patch, errorText, seed]);

  /**
   * The far view's quick creation (doc 92 §32): its words, picks and batch
   * live here so stepping closer does not end a batch mid-picture.
   */
  const { removePlanes } = layers;
  /** « Remove from board » from afar is the near view's own act, one undoable step. */
  const quickRemovePlanes = useCallback((ids: string[], keepFiles: boolean) => {
    removePlanes(ids, t('imageStudio.historyRemove'), { keepFiles });
  }, [removePlanes, t]);
  /** Another plane shows this file, on this plan or another (a duplicate, a
   *  copy pasted across plans): erasing it would blank that one. */
  const pathShared = useCallback((path: string, exceptBoardId: string) => (
    boards.some(b => b.id !== exceptBoardId && b.path === path)
    || docs.docs.some(d => d.id !== docs.activeId && d.boards.some(b => b.path === path))
  ), [boards, docs]);
  const quickFar = useQuickStudio({
    routes, aspect, boards, setBoards, land, patch, errorText, t,
    fallback: { route, modelId },
    eye: viewCenter,
    removePlanes: quickRemovePlanes,
    purgeHistory: edits.purge,
    pathShared,
  });
  /** A finished tile, opened: the plane picked and framed, and the camera brought to the studio. */
  const openQuickPlane = useCallback(function openQuickPlaneImpl(boardId: string) {
    const b = boards.find(x => x.id === boardId);
    if (!b) return;
    pick(boardId);
    const el = wrapRef.current;
    const framed = frameBoxes(
      [{ x: b.x, y: b.y, w: b.w, h: heightFor(b.aspect, b.w) }],
      el?.clientWidth || 860, el?.clientHeight || 540,
    );
    if (framed) setView(v => ({ ...framed, rot: v.rot }));
    requestWidgetFocus(props.id);
  }, [boards, pick, props.id]);
  const quickPicture = useCallback(function quickPictureImpl(boardId: string): string | null {
    const path = boards.find(x => x.id === boardId)?.path;
    return path ? (urls[path] ?? null) : null;
  }, [boards, urls]);
  const doorLabel = useCallback((r: string) => t(ROUTE_LABEL[r as BoardRoute] ?? r), [t]);

  /**
   * Draws one picture onto a new plane.
   *
   * `edit` carries a picture the model works from, and on a mask-capable route
   * the mask that says where. Everything else about the call is the same.
   */
  /**
   * One call to the host's image generator. No plane, no state, just the answer.
   *
   * Extracted because a zone edit now REPLACES the picture it was drawn on, so
   * it needs the reply without the new plane that `generate` creates.
   */
  /**
   * Takes a picture out of a paste, at the size a reference travels at.
   *
   * Reuses the kit's own shrinker, so a pasted screenshot obeys the same
   * ceiling and the same alpha rule as a logo: one interpretation of "a
   * reference picture", not two.
   */
  const takePaste = useCallback(async function takePasteImpl(e: React.ClipboardEvent) {
    const file = [...(e.clipboardData?.items ?? [])]
      .find(i => i.kind === 'file' && i.type.startsWith('image/'))
      ?.getAsFile();
    if (!file) return;
    e.preventDefault();
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('READ_FAILED'));
        reader.readAsDataURL(file);
      });
      const small = shrinkForReference(await decode(url));
      if (!small) { setNotice(errorText('REFERENCE_TOO_LARGE')); return; }
      setInspiration({ data: base64Of(small), mimeType: mimeOf(small), url: small });
    } catch (err) {
      // A paste that could not be read is said out loud: silently doing
      // nothing reads as a feature that does not exist.
      console.error('[STUDIO] pasted picture could not be read:', err);
      setNotice(errorText('REFERENCE_UNREADABLE'));
    }
  }, [errorText]);

  const requestImage = useCallback(async function requestImageImpl(
    text: string,
    edit?: { image: string; mask?: string; mimeType?: string },
  ) {
    const wanted = route === 'vertex' && namedModel ? namedModel : modelId;
    // The kit is read from disk at every generation, never cached: a logo that
    // was replaced in its vault must be the one that rides, and a picture that
    // has MOVED stops the call instead of shortening the charter in silence.
    let refs: ResolvedRef[] = [];
    // A model that takes no picture gets none (doc 92 §24): the charter's words
    // already rode in the prompt, and a reference sent here is refused whole.
    if (kit && refsMax > 0) {
      refs = await resolveKitRefs(kit.picks, p => window.mnemo.stickers.imageData(p));
    }
    // The pasted picture goes LAST: the charter is what the image must honour,
    // the paste is what it should look like.
    if (inspiration && refsMax > 0) {
      refs = [...refs, { data: inspiration.data, mimeType: inspiration.mimeType, filePath: '' }];
    }
    return window.mnemo.theia.generateImage({
      prompt: text,
      route,
      ...(wanted ? { model: { id: wanted, method: currentModel?.method ?? 'generateContent' } } : {}),
      ...(keepIn ? { workspaceId: keepIn } : {}),
      ...(aspect ? { aspectRatio: aspect } : {}),
      ...(edit ? { edit } : {}),
      ...(refs.length > 0
        ? { refs: refs.map(r => ({ data: r.data, mimeType: r.mimeType })) }
        : {}),
    });
  }, [route, aspect, modelId, namedModel, currentModel, keepIn, kit, inspiration, refsMax]);

  const generate = useCallback(async function generateImpl(
    words: string,
    parent: Artboard | null,
    edit?: { image: string; mask?: string; mimeType?: string },
    labelOverride?: string,
  ) {
    const text = words.trim();
    if (!text || busy) return;
    // The label is the human's own sentence when one was composed FROM it, so
    // the board stays readable; the paragraph that was really sent rides
    // separately rather than existing nowhere.
    const sentPrompt = labelOverride && labelOverride !== text ? text : '';
    const now = Date.now();
    const id = newBoardId(now);
    setBoards(prev => {
      const spot = spotFor(parent, prev);
      return [...prev, makeBoard({
        id, prompt: labelOverride ?? text, route, at: now,
        x: spot.x, y: spot.y, aspect,
        parentId: parent?.id ?? null,
        model: modelId || namedModel,
        // Stamped at the moment of the call, from the kit that actually rides.
        ...(kit ? { kit: kit.name } : {}),
        ...(sentPrompt ? { sentPrompt } : {}),
      })];
    });
    setSelectedId(id);
    setBusy(true);
    try {
      const res = await requestImage(text, edit);
      // The model can refuse a ratio. The host retries without it rather than
      // losing the image, so the picture is real and the SHAPE is not what was
      // asked: say that, once.
      if (res?.data?.ratioApplied === false) setNotice(t('imageStudio.ratioIgnored'));
      // 🚨 A billed picture drawn WITHOUT the charter it was supposed to
      // honour looks exactly like a good one. Said out loud, every time.
      if (res?.data?.refsApplied === false) setNotice(t('imageStudio.kit.notApplied'));
      await land(id, res);
      if (res?.success && res.data?.savedTo) patch(id, { savedTo: res.data.savedTo });
      // Made but not kept: said, so "Save to…" on the plane does not read as
      // the vault choice having been ignored.
      if (res?.success && res.data?.keepError) setNotice(t('imageStudio.keepFailed', { why: errorText(res.data.keepError) }));
      return res?.success ? (res.data?.path ?? null) : null;
    } catch (err) {
      console.error('[STUDIO] generateImage failed:', err);
      // A kit that could not be read never reached the host: name the file, so
      // the human knows which reference to fix rather than which model to blame.
      const why = err instanceof KitResolveError
        ? `${errorText(err.code)} — ${err.filePath}`
        : (err instanceof Error ? err.message : String(err));
      patch(id, { status: 'error', error: why });
      return null;
    } finally {
      setBusy(false);
      setPendingPct(null);
    }
  }, [busy, route, aspect, modelId, namedModel, kit, spotFor, requestImage, land, patch, errorText, t]);



  /** Runs a matte op on the plane you picked, in place. */
  const runMatte = useCallback(async function runMatteImpl(source: Artboard, op: string, label: string) {
    await applyToPlane(source, async () => {
      const call = MATTE_CALL[op];
      if (!call) throw new Error('UNKNOWN_OP');
      const res = await call(source.path as string);
      const out = res?.success ? (res.data?.path ?? null) : null;
      if (!out) throw new Error(res?.error ?? 'FAILED');
      return out;
    }, label);
  }, [applyToPlane]);



  /**
   * Applies whatever the zone was drawn for.
   *
   * A manual crop is arithmetic, done here. A zone edit goes to the model: with
   * a real mask on Vertex, and everywhere else by taking ONLY the rectangle out
   * of a whole redraw, which is what keeps the promise the tool made.
   */
  const applyZone = useCallback(async function applyZoneImpl() {
    const source = boards.find(b => b.id === zoning);
    if (!source?.path || !isUsableCrop(zone) || !zoneOp) return;
    const url = urls[source.path];
    if (!url) { setNotice(t('imageStudio.errNoImage')); return; }
    const rect = zone;
    // Cleared before the work, not after: the overlay is a question that has
    // been answered, and leaving it up during a model call invites a second
    // Apply on a rectangle that is already being used.
    setZoning(null);
    setZone(null);
    setZoneOp(null);

    if (zoneOp === 'crop-manual') {
      await applyToPlane(
        source,
        async () => writeStaged(await cropToDataUrl(url, rect), 'crop'),
        t('imageStudio.cropManual'),
      );
      return;
    }

    const words = zoneOp === 'zone-erase'
      ? t('imageStudio.zoneErasePrompt')
      : prompt.trim() || t('imageStudio.zoneReplaceFallback');
    const label = hasRealMask
      ? `${t(zoneOp === 'zone-erase' ? 'imageStudio.zoneErase' : 'imageStudio.zoneReplace')} · ${words}`
      : `${t('imageStudio.zoneRecomposed')} · ${words}`;

    await applyToPlane(source, async () => {
      const mask = hasRealMask ? await maskFromZone(url, rect) : null;
      const res = await requestImage(words, {
        image: base64Of(url),
        mimeType: mimeOf(url),
        ...(mask ? { mask: base64Of(mask) } : {}),
      });
      const drawn = res?.success ? (res.data?.path ?? null) : null;
      if (!drawn) throw new Error(res?.error ?? 'NO_IMAGE_RETURNED');
      // A real mask means the provider only touched the rectangle. Everywhere
      // else the model redrew the whole frame, so ONLY the rectangle is taken
      // out of its answer and the rest stays the original, to the byte.
      if (hasRealMask) return drawn;
      const read = await window.mnemo.stickers.imageData(drawn);
      if (!read?.success || !read.data) throw new Error(read?.error ?? 'READ_FAILED');
      return writeStaged(await recomposeZone(url, read.data, rect), 'zone');
    }, label);
    setPrompt('');
  }, [boards, zoning, zone, zoneOp, urls, hasRealMask, prompt, applyToPlane, writeStaged, requestImage, t]);

  /**
   * A plane's box on the board. The height is READ from the plane as drawn —
   * the picture decides it, the store only knows the width — and falls back to
   * a square, as `fit` assumes, when the plane is not on screen yet.
   */
  const boxOf = useCallback(function boxOfImpl(b: Artboard): WorldBox {
    const el = wrapRef.current?.querySelector<HTMLElement>(`[data-testid="artboard-${b.id}"]`);
    const drawn = el && view.zoom > 0 ? el.offsetHeight / view.zoom : 0;
    return { x: b.x, y: b.y, w: b.w, h: drawn > 0 ? drawn : b.w };
  }, [view.zoom]);

  /**
   * Brings these boxes under the eye, keeping the human's tilt: the board turns
   * around the viewport's centre, so what is centred stays centred.
   */
  const focusBoxes = useCallback(function focusBoxesImpl(boxes: WorldBox[]) {
    const el = wrapRef.current;
    const framed = frameBoxes(boxes, el?.clientWidth ?? 0, el?.clientHeight ?? 0);
    if (framed) setView(v => ({ ...framed, rot: v.rot }));
  }, []);

  /**
   * An image pasted from outside the studio (a web page, a screenshot) becomes
   * a plane where the eye is (doc 92 §17.6). Re-encoded as PNG because staging
   * takes PNG only, and capped at PASTE_MAX_SIDE so a 12 000 px screenshot
   * does not hit the host's size ceiling. A kit picture dropped on the board
   * (§28) takes the same road, centred on the pointer instead of the eye.
   */
  const placePicture = useCallback(async function placePictureImpl(
    url: string, label: { prompt: string; history: string; suffix: string }, at: { x: number; y: number } | null,
  ): Promise<void> {
    const img = await decode(url);
    const scale = Math.min(1, PASTE_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('NO_CANVAS');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const path = await writeStaged(canvas.toDataURL('image/png'), label.suffix);
    const now = Date.now();
    const c = at ?? viewCenter();
    const w = DEFAULT_BOARD_W;
    const h = img.naturalWidth > 0 ? w * (img.naturalHeight / img.naturalWidth) : w;
    const plane = makeBoard({
      id: newBoardId(now), prompt: label.prompt, route: 'local', at: now,
      x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2), w, path, status: 'ready',
    });
    layers.addPlanes([plane], label.history);
    pickMany([plane.id]);
  }, [writeStaged, viewCenter, layers, pickMany]);

  const pasteImage = useCallback(function pasteImageImpl(file: File) {
    void (async () => {
      try {
        const url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.onerror = () => reject(new Error('READ_FAILED'));
          reader.readAsDataURL(file);
        });
        await placePicture(url, { prompt: t('imageStudio.pastedImage'), history: t('imageStudio.historyPaste'), suffix: 'paste' }, null);
      } catch (err) {
        // Said out loud: a paste that silently does nothing reads as a missing feature.
        console.error('[STUDIO] pasted picture could not be placed:', err);
        setNotice(errorText(err instanceof Error ? err.message : 'REFERENCE_UNREADABLE'));
      }
    })();
  }, [placePicture, errorText, t]);

  /**
   * A kit picture dropped on the board becomes a plane under the pointer
   * (doc 92 §28). It is COPIED into staging, never referenced where it lives:
   * a plane's file is deleted with the plane, and this one belongs to a vault.
   */
  const dropKitPicture = useCallback(async function dropKitPictureImpl(filePath: string, at: { x: number; y: number }) {
    try {
      const read = await Promise.race([
        window.mnemo.stickers.imageData(filePath),
        new Promise<null>(resolve => setTimeout(() => resolve(null), 15_000)),
      ]);
      if (!read?.success || !read.data) throw new Error(read ? (read.error ?? 'READ_FAILED') : 'READ_TIMEOUT');
      const name = filePath.split(/[\\/]/).pop() ?? filePath;
      await placePicture(read.data, { prompt: name, history: t('imageStudio.historyKitDrop'), suffix: 'kit' }, at);
    } catch (err) {
      console.error('[STUDIO] kit picture could not be placed:', filePath, err);
      setNotice(t('imageStudio.kitDropFailed'));
    }
  }, [placePicture, t]);

  // Native listeners: the canvas capture listens natively above the widget,
  // and a React handler runs too late to keep the drop from reaching it.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const over = (e: DragEvent) => {
      if (!isKitDrag(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const drop = (e: DragEvent) => {
      const path = kitPathOf(e.dataTransfer);
      if (!path) return;
      e.preventDefault();
      e.stopPropagation();
      const at = boardPointAt({ x: e.clientX, y: e.clientY }, el.getBoundingClientRect(), el.clientWidth, view);
      void dropKitPicture(path, at);
    };
    el.addEventListener('dragover', over);
    el.addEventListener('drop', drop);
    return () => {
      el.removeEventListener('dragover', over);
      el.removeEventListener('drop', drop);
    };
  }, [view, dropKitPicture]);

  /**
   * Text found in one plane's picture (doc 92 §20): the lines, where they are,
   * and the one being edited. `path` is the file that was read: once the plane
   * shows another file, the boxes no longer describe it and the scan goes.
   */
  const [textScan, setTextScan] = useState<{
    planeId: string; path: string; lines: ScanLine[]; scanning: boolean; error: string | null; needsOcr: boolean;
  } | null>(null);
  const [textPick, setTextPick] = useState<number | null>(null);
  useEffect(function dropStaleTextScan() {
    if (!textScan || textScan.scanning) return;
    const plane = boards.find(b => b.id === textScan.planeId);
    if (!plane || plane.path !== textScan.path) { setTextScan(null); setTextPick(null); }
  }, [boards, textScan]);
  useEffect(() => { setTextScan(null); setTextPick(null); }, [docs.activeId]);

  const scanText = useCallback(async function scanTextImpl(plane: Artboard) {
    if (!plane.path) { setNotice(t('imageStudio.errNoImage')); return; }
    const path = plane.path;
    setTextPick(null);
    setTextScan({ planeId: plane.id, path, lines: [], scanning: true, error: null, needsOcr: false });
    try {
      const res = await withCeiling(window.mnemo.theia.textLines(path), TEXT_CEILING_MS, 'TEXT_TIMEOUT');
      if (!res?.success || !res.data) {
        const code = res?.error ?? 'OCR_FAILED';
        setTextScan({ planeId: plane.id, path, lines: [], scanning: false, error: errorText(code), needsOcr: code === 'OCR_NOT_INSTALLED' });
        return;
      }
      setTextScan({
        planeId: plane.id, path, lines: toScanLines(res.data.lines, res.data.w, res.data.h),
        scanning: false, error: null, needsOcr: false,
      });
    } catch (err) {
      console.error('[STUDIO] text scan failed:', err);
      const code = err instanceof Error ? err.message : 'OCR_FAILED';
      setTextScan({ planeId: plane.id, path, lines: [], scanning: false, error: errorText(code), needsOcr: false });
    }
  }, [errorText, t]);

  /** The plane a scan belongs to, if it can still be edited in place (straight, unmirrored). */
  const scannedPlane = useCallback(function scannedPlaneImpl(): Artboard | null {
    const plane = textScan ? boards.find(b => b.id === textScan.planeId) : undefined;
    if (!plane?.path) return null;
    // The boxes are in the picture's own frame: on a turned or mirrored plane
    // the new words would land beside the old ones.
    if (plane.rot || plane.flipX || plane.flipY) { setNotice(t('imageStudio.textNeedsStraight')); return null; }
    return plane;
  }, [textScan, boards, t]);

  /** A model redraws the line: the zone tool, already drawn and worded (doc 92 §20). */
  const editTextWithAI = useCallback(function editTextWithAIImpl(index: number, next: string) {
    const line = textScan?.lines[index];
    const plane = scannedPlane();
    if (!line || !plane) return;
    setSelectedId(plane.id);
    setZoning(plane.id);
    setZone(zoneForLine(line));
    setZoneOp('zone-replace');
    setPrompt(t('imageStudio.textReplacePrompt', { old: line.text, next: next.trim() }));
    setTextPick(null);
    setNotice(t('imageStudio.textZoneReady'));
  }, [textScan, scannedPlane, t]);

  /**
   * Locally: the letters erased (OpenCV, free), then the new words as a text
   * plane on top, in the colour the old ones had. Two steps of the history:
   * the erase and the new text.
   */
  const editTextLocally = useCallback(async function editTextLocallyImpl(index: number, next: string) {
    const line = textScan?.lines[index];
    const plane = scannedPlane();
    if (!line || !plane?.path) return;
    const url = urls[plane.path];
    const box = boxOf(plane);
    let color = '#ffffff';
    if (url) {
      try {
        // Bounded: a picture that never decodes must not hold the edit forever.
        color = (await withCeiling(readLineColors(url, line.box), COLOR_CEILING_MS, 'COLOR_TIMEOUT')).text;
      } catch (err) {
        // A colour we could not read is white, and the text layer can be recoloured.
        console.warn('[STUDIO] line colour unreadable:', err);
      }
    }
    let erased: string | null = null;
    await applyToPlane(plane, async () => {
      const res = await withCeiling(
        window.mnemo.theia.textErase(plane.path as string, [line.quad]), TEXT_CEILING_MS, 'TEXT_TIMEOUT',
      );
      const out = res?.success ? (res.data?.path ?? null) : null;
      if (!out) throw new Error(res?.error ?? 'FAILED');
      erased = out;
      return out;
    }, t('imageStudio.historyTextErase'));
    if (!erased) return;
    const nowPath: string = erased;
    // The other lines are still where they were: the erase changed nothing else.
    setTextScan(s => (s && s.planeId === plane.id
      ? { ...s, path: nowPath, lines: s.lines.filter((_, k) => k !== index) }
      : s));
    setTextPick(null);
    const words = next.trim();
    if (!words) return;
    const spot = textPlaneFor(box, line, words, color);
    const now = Date.now();
    const made = makeBoard({
      id: newBoardId(now), prompt: words, route, at: now,
      x: spot.x, y: spot.y, w: spot.w, status: 'ready', text: spot.text,
    });
    layers.addPlanes([made], t('imageStudio.historyText'));
    pickMany([made.id]);
  }, [textScan, scannedPlane, urls, boxOf, applyToPlane, layers, pickMany, route, t]);

  const copyText = useCallback((text: string) => {
    const write = navigator.clipboard?.writeText;
    if (typeof write !== 'function') { setNotice(t('imageStudio.textCopyFailed')); return; }
    write.call(navigator.clipboard, text)
      .then(() => setNotice(t('imageStudio.textCopied')))
      .catch((err: unknown) => {
        console.error('[STUDIO] copy failed:', err);
        setNotice(t('imageStudio.textCopyFailed'));
      });
  }, [t]);

  /** The boxes on the plane, stable between renders so the plane's memo holds. */
  const textBoxes = useMemo(() => textScan?.lines.map(l => l.box) ?? [], [textScan]);
  const boardTextScan = useMemo(
    () => (textScan && !textScan.scanning && !textScan.error
      ? { planeId: textScan.planeId, boxes: textBoxes, pick: textPick }
      : null),
    [textScan, textBoxes, textPick],
  );

  /**
   * Where the floating text bar goes: over the ONE picked text plane, on
   * screen, never while a frame is being drawn. On a turned board the plane's
   * screen box is not its world box, so the bar waits in the corner there.
   */
  const textBar = useMemo(function textBarImpl() {
    if (!selected?.text || selectedIds.length !== 1 || zoning) return null;
    const room = { w: wrapRef.current?.clientWidth ?? 0, h: wrapRef.current?.clientHeight ?? 0 };
    if (view.rot) return { left: 8, top: 8 };
    const b = boxOf(selected);
    return textBarSpot({
      left: b.x * view.zoom + view.x,
      top: b.y * view.zoom + view.y,
      bottom: (b.y + b.h) * view.zoom + view.y,
    }, room);
  }, [selected, selectedIds, zoning, view, boxOf]);

  useStudioClipboard({
    boards, picked: selectedIds, docId: docs.activeId, viewCenter, isActive,
    removePlanes: layers.removePlanes, addPlanes: layers.addPlanes, select: pickMany, pasteImage, setNotice, t,
  });

  /** Several planes at once: lined up, spaced, grouped (doc 92 §17.6). One press, one step. */
  const placeMany = useCallback(function placeManyImpl(label: string, moves: Array<{ id: string; x: number; y: number }>) {
    if (moves.length === 0) return;
    track(label, once(), moves.map(m => ({ id: m.id, next: { x: m.x, y: m.y } })));
    const by = new Map(moves.map(m => [m.id, m]));
    setBoards(prev => prev.map(b => {
      const to = by.get(b.id);
      return to ? { ...b, x: to.x, y: to.y } : b;
    }));
  }, [track]);
  const pickedBoxes = useCallback(() => {
    const want = new Set(selectedIds);
    return shown.filter(b => want.has(b.id)).map(b => ({ id: b.id, ...boxOf(b) }));
  }, [selectedIds, shown, boxOf]);
  const alignPicked = useCallback((how: AlignHow) => {
    placeMany(t('imageStudio.historyAlign'), alignBoxes(pickedBoxes(), how));
  }, [placeMany, pickedBoxes, t]);
  const distributePicked = useCallback((how: DistributeHow) => {
    placeMany(t('imageStudio.historyAlign'), distributeBoxes(pickedBoxes(), how));
  }, [placeMany, pickedBoxes, t]);
  const groupPicked = useCallback((): boolean => layers.groupSelection(selectedIds) !== null, [layers, selectedIds]);

  useStudioKeys({
    isActive,
    onDelete: useCallback(() => {
      if (selectedIds.length === 0) return false;
      layers.removePlanes(selectedIds, t('imageStudio.historyRemove'));
      setAlsoSelected([]);
      return true;
    }, [selectedIds, layers, t]),
    onDuplicate: useCallback(() => {
      const want = new Set(selectedIds);
      const chosen = boards.filter(b => want.has(b.id));
      if (chosen.length === 0) return false;
      const now = Date.now();
      let all = boards;
      const made = chosen.map((b, i) => {
        const copy = duplicateBoard(b, all, now + i);
        all = [...all, copy];
        return copy;
      });
      layers.addPlanes(made, t('imageStudio.historyDuplicate'));
      pickMany(made.map(m => m.id).reverse());
      return true;
    }, [selectedIds, boards, layers, pickMany, t]),
    onNudge: useCallback((dx: number, dy: number) => {
      const want = new Set(selectedIds);
      const chosen = boards.filter(b => want.has(b.id));
      if (chosen.length === 0) return false;
      // Arrow presses in a row fold into one step, like a drag.
      track(t('imageStudio.historyMove'), `nudge:${[...want].sort().join(',')}`,
        chosen.map(b => ({ id: b.id, next: { x: b.x + dx, y: b.y + dy } })));
      setBoards(prev => prev.map(b => (want.has(b.id) ? { ...b, x: b.x + dx, y: b.y + dy } : b)));
      return true;
    }, [selectedIds, boards, track, t]),
    onSelectAll: useCallback(() => {
      if (shown.length === 0) return false;
      pickMany(shown.map(b => b.id).reverse());
      return true;
    }, [shown, pickMany]),
    onDeselect: useCallback(() => {
      // Escape while a frame is being drawn belongs to the frame.
      if (zoning || selectedIds.length === 0) return false;
      pickMany([]);
      return true;
    }, [zoning, selectedIds, pickMany]),
    onGroup: groupPicked,
  });

  /** A frame worth applying: usable, and for a crop, not still the whole picture. */
  const zoneReady = isUsableCrop(zone) && !(zoneOp === 'crop-manual' && isWholePicture(zone));

  /**
   * Enter applies the frame, Escape puts it away, like every crop tool. Only
   * while a frame is armed, and never while typing: Enter in the prompt field
   * sends a picture, it must not also cut one.
   */
  useEffect(() => {
    if (!zoning) return;
    const onKey = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.key === 'Enter' && zoneReady && !busy) {
        e.preventDefault();
        void applyZone();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setZoning(null);
        setZone(null);
        setZoneOp(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoning, zoneReady, busy, applyZone]);

  /**
   * The crop frame's locked shape, in image fractions (1 = the picture's own
   * shape), or null for a free frame. A pixel ratio needs the picture's own
   * width/height, read off the plane as drawn.
   */
  const cropLock = useMemo(function cropLockImpl(): number | null {
    if (zoneOp !== 'crop-manual' || cropRatio === 'free') return null;
    if (cropRatio === 'original') return 1;
    const [a, b] = cropRatio.split(':').map(Number);
    const plane = boards.find(x => x.id === zoning);
    if (!plane || !a || !b) return null;
    const box = boxOf(plane);
    return lockFor(a / b, box.w / box.h);
  }, [zoneOp, cropRatio, boards, zoning, boxOf]);

  /** A shape chosen for the crop: the frame becomes the largest of that shape. */
  const pickCropRatio = useCallback(function pickCropRatioImpl(ratio: string) {
    setCropRatio(ratio);
    if (ratio === 'free') return;
    const plane = boards.find(x => x.id === zoning);
    if (!plane) return;
    const box = boxOf(plane);
    const [a, b] = ratio.split(':').map(Number);
    const lock = ratio === 'original' ? 1 : (a && b ? lockFor(a / b, box.w / box.h) : null);
    if (lock) setZone(fitRatio(lock));
  }, [boards, zoning, boxOf]);

  /**
   * Splits the selected design into layers, one new plane per layer.
   *
   * The layers arrive as FILES in staging and land beside the source, children
   * of it, so the original is never touched. The call's bill rides on every
   * layer, labelled as the call's (doc 92 §16).
   */
  const decompose = useCallback(async function decomposeImpl(source: Artboard) {
    const url = source.path ? urls[source.path] : undefined;
    if (!url) { setNotice(t('imageStudio.errNoImage')); return; }
    setBusy(true);
    setSplitting({ id: source.id, startedAt: Date.now() });
    try {
      // Bounded here too: main bounds its own calls, but a bridge that never
      // answers would leave the loader turning forever.
      const res = await withCeiling(
        window.mnemo.theia.decomposeLayers({ image: base64Of(url), mimeType: mimeOf(url) }),
        LAYERS_CEILING_MS, 'LAYERS_TIMEOUT',
      );
      const paths = res?.success ? (res.data?.paths ?? []) : [];
      if (paths.length === 0) {
        setNotice(errorText(res?.error ?? 'NO_IMAGE_RETURNED'));
        return;
      }
      const now = Date.now();
      const sourceBox = boxOf(source);
      const { w, spots } = placeLayers(source, paths.length, boards, sourceBox.h);
      // Every split gets its own folder, named after what was split. Splitting a
      // layer that already sits in a folder nests the new one inside it, so a
      // second split reads as a sub-folder of the first (doc 92 §17).
      const folder: LayerGroup = {
        id: newGroupId(now),
        name: t('imageStudio.layersFolder', { name: source.prompt.slice(0, 40) }),
        parentId: source.groupId ?? null,
      };
      const made = paths.map((_, i) => makeBoard({
        id: newBoardId(now + i),
        // The folder carries the context: a layer's own name stays short.
        prompt: t('imageStudio.layerName', { n: i + 1, total: paths.length }),
        route: 'openrouter', at: now, ...spots[i], w,
        parentId: source.id,
        groupId: folder.id,
        model: res.data?.model ?? '',
      }));
      setGroups(prev => [...prev, folder]);
      // 🪤 The model answers FRONT FIRST: measured on the field's own splits,
      // the one fully opaque layer (the background) is always the LAST path.
      // The board stacks back first, so the answer is laid down reversed —
      // appended as it came, the background covered every other layer
      // (field 2026-09-30, doc 92 §25).
      setBoards(prev => [...prev, ...stackFrontFirst(made)]);
      // The eye goes where the layers went: the source and its grid, framed
      // together, the first layer selected so the palette shows where it is.
      setSelectedId(made[0]?.id ?? null);
      focusBoxes([sourceBox, ...made.map(b => ({ x: b.x, y: b.y, w: b.w, h: Math.round(sourceBox.h * b.w / source.w) }))]);
      await Promise.all(made.map((b, i) => land(b.id, {
        success: true,
        data: {
          path: paths[i],
          ...(res.data?.model ? { model: res.data.model } : {}),
          ...(typeof res.data?.costUsd === 'number' ? { costUsd: res.data.costUsd } : {}),
        },
      })));
      // One layer is a real answer, and a different one: the model found
      // nothing to separate. Said, so it does not read as a half-done split.
      setNotice(paths.length === 1
        ? t('imageStudio.layersOne')
        : t('imageStudio.layersDone', { n: paths.length }));
    } catch (err) {
      console.error('[STUDIO] decomposeLayers failed:', err);
      setNotice(errorText(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
      setSplitting(null);
    }
  }, [urls, boards, land, errorText, boxOf, focusBoxes, t]);

  /** Why a tool cannot run right now. Empty means it can. */
  const blockedReason = useCallback(function blockedReasonImpl(op: StudioOp): string {
    // Writing needs no picture: it makes a plane of its own.
    if (op === 'text-add') return '';
    if (!selected) return t('imageStudio.selectFirst');
    if (op === 'duplicate') return '';
    // ⛔ A text plane has no file, and says so in its own words. Checked BEFORE
    // the generic "needs a picture": that one is about a plane still drawing or
    // one whose file went away, which is a different thing to do about it.
    if (selected.text) return t('imageStudio.text.noPicture');
    if (!selected.path || selected.status !== 'ready') return t('imageStudio.needsPicture');
    if ((op === 'zone-replace' || op === 'zone-erase') && !currentRoute?.available) {
      return t('imageStudio.routeUnavailable');
    }
    if (op === 'variation' && !currentRoute?.available) return t('imageStudio.routeUnavailable');
    if (op === 'layers') {
      // Whatever route draws, layers go through OpenRouter: say which of its
      // two gates is shut, because the next step differs.
      const or = routes?.find(r => r.route === 'openrouter');
      if (!or?.available) return t('imageStudio.layersNeedOpenrouter');
      if (!or.layers) return t('imageStudio.layersNoModel');
    }
    // ⛔ A zone is read as a fraction of the plane's own box, and a turned view
    // reports that box as the rectangle AROUND it. The zone would be off by an
    // amount nobody could see until the picture came back wrong.
    if ((op === 'zone-replace' || op === 'zone-erase' || op === 'crop-manual') && (view.rot ?? 0) !== 0) {
      return t('imageStudio.zoneNeedsStraight');
    }
    return '';
  }, [selected, currentRoute, routes, view.rot, t]);

  const runTool = useCallback(function runToolImpl(op: StudioOp) {
    if (op === 'text-add') { addTextRef.current(); return; }
    if (!selected) return;
    if (op === 'duplicate') {
      const next = duplicateBoard(selected, boards, Date.now());
      layers.addPlanes([next], t('imageStudio.historyDuplicate'));
      setSelectedId(next.id);
      return;
    }
    if (op === 'text-scan') {
      void scanText(selected);
      return;
    }
    if (op === 'variation') {
      void generate(selected.prompt, selected);
      return;
    }
    if (op === 'layers') {
      void decompose(selected);
      return;
    }
    if (op === 'crop-manual' || op === 'zone-replace' || op === 'zone-erase') {
      // Arm the zone: nothing happens until Apply is pressed. A crop starts on
      // the WHOLE picture with its handles, like every crop tool; a zone to
      // redraw starts empty, because there is no sensible default region.
      setZone(op === 'crop-manual' ? { x: 0, y: 0, w: 1, h: 1 } : null);
      setCropRatio('free');
      setZoneOp(op);
      setZoning(prev => (prev === selected.id && zoneOp === op ? null : selected.id));
      return;
    }
    const label = TOOL_GROUPS.flatMap(g => g.variants).find(v => v.op === op);
    void runMatte(selected, op, label ? t(label.labelKey) : op);
  }, [selected, zoneOp, generate, decompose, runMatte, boards, layers, scanText, t]);

  const pickQuick = useCallback((groupId: string, op: StudioOp) => {
    setQuick(prev => {
      const next = { ...prev, [groupId]: op };
      try {
        window.localStorage.setItem(QUICK_KEY, serializeQuickTools(next));
      } catch (err) {
        console.warn('[STUDIO] quick tool could not be saved:', err);
      }
      return next;
    });
  }, []);

  const save = useCallback(async function saveImpl(board: Artboard, workspaceId: string) {
    if (!board.path || !workspaceId) return;
    try {
      const res = await withCeiling(window.mnemo.theia.generationSave(board.path, workspaceId), STUDIO_CALL_CEILING_MS, STUDIO_CALL_TIMEOUT);
      const savedPath = res?.success ? (res.data?.path ?? null) : null;
      if (savedPath) {
        patch(board.id, { savedTo: savedPath });
        setNotice(t('imageStudio.saved'));
      } else {
        setNotice(errorText(res?.error ?? 'FAILED'));
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  }, [patch, t, errorText]);

  const discard = useCallback(async (board: Artboard) => {
    if (!board.path) return;
    // The plane STAYS: what you asked for is part of the board even when the
    // answer is thrown away. Only the picture goes — and not from the disk
    // yet: Ctrl+Z brings it back, so the file waits until nothing can
    // (doc 92 §17.4).
    trackPatch(t('imageStudio.historyDiscard'), once(), board.id, { path: null, savedTo: null, status: 'ready' });
    edits.retire([board.path]);
  }, [trackPatch, edits, t]);

  /**
   * Puts a plane on the board — at a spot the human picks.
   *
   * It used to land at the next position of a spawn spiral. Fine for a first
   * sticker, wrong for every one after: the board is arranged, and a picture
   * that appears where nobody asked has to be dragged before it is worth
   * anything. So the click ARMS a placement and the canvas takes the aim.
   *
   * The file does not move: the canvas references it by path, so a generation
   * on the board is still a generation in staging until it is saved somewhere.
   */
  /**
   * Removes one plane entirely, picture included.
   *
   * 🪤 Not the same act as `discard`, which throws the PICTURE away and keeps
   * the plane, because the words that asked for it are part of the board. Both
   * are wanted, so both exist and neither borrows the other's name — and on a
   * plane that failed, discard alone did nothing at all: there was no file to
   * throw away, so the dead plane stayed put.
   */
  const removeBoard = useCallback((board: Artboard) => {
    // 🚨 Undoable, so the file is NOT deleted here: it waits until Ctrl+Z can
    // no longer bring the plane back (doc 92 §17.4). Its edit steps stay too,
    // and work again the moment the plane is back.
    layers.removePlanes([board.id], t('imageStudio.historyRemove'));
  }, [layers, t]);

  /**
   * Removes every plane that produced no picture.
   *
   * A failed attempt is worth keeping while you read it — it says what you
   * asked and what came back — and worth nothing once you have. Sweeping them
   * by hand, one right-click at a time, is a chore the board created.
   *
   * Only errors: a pending plane is a call in flight and a ready one is work.
   */
  const clearErrors = useCallback(() => {
    layers.removePlanes(boards.filter(b => b.status === 'error').map(b => b.id), t('imageStudio.historyClearErrors'));
  }, [layers, boards, t]);


  /**
   * The board's handlers, kept STABLE.
   *
   * They were inline arrows, so every render handed the board four new
   * functions and defeated any memoisation underneath. That is paid at sixty
   * frames a second: one pointermove during a drag re-rendered every plane on
   * the board, each one rebuilding its filter string and re-reading its PNG
   * header, for one plane that had actually moved.
   */
  const moveBoard = useCallback(
    (id: string, x: number, y: number) => trackPatch(t('imageStudio.historyMove'), `move:${id}`, id, { x, y }),
    [trackPatch, t],
  );
  const resizeBoard = useCallback(
    (id: string, w: number) => trackPatch(t('imageStudio.historyResize'), `size:${id}`, id, { w }),
    [trackPatch, t],
  );
  const rotateBoard = useCallback(
    (id: string, rot: number) => trackPatch(t('imageStudio.historyRotate'), `turn:${id}`, id, { rot }),
    [trackPatch, t],
  );
  const openMenu = useCallback(
    (board: Artboard, at: { x: number; y: number }) => setMenuAt({ board, x: at.x, y: at.y }),
    [],
  );

  /** One adjustment on the selected plane, clamped to its own range. */
  const setAdjust = useCallback(function setAdjustImpl(key: AdjustKey, value: number) {
    if (!selectedId) return;
    const b = boardsNow.current.find(x => x.id === selectedId);
    if (!b) return;
    // One slider drag = one step: the frames of the same slider fold together.
    trackPatch(t('imageStudio.historyAdjust'), `adjust:${selectedId}:${key}`, selectedId,
      { adjust: { ...b.adjust, [key]: clampAdjust(key, value) } });
  }, [selectedId, trackPatch, t]);

  /**
   * Turns the arrangement of ONE plane into a picture.
   *
   * Everywhere else in the studio a turn, a mirror and a slider are layout: the
   * file stays the picture the model made, and the panels say so. This is the
   * deliberate act that ends that promise for one plane, and it ends it the way
   * the manual crop already does — by writing a NEW file beside the old one and
   * hanging it on its own plane, a child of the one it came from.
   *
   * So the original is never re-encoded. Somebody who bakes a rotation they
   * regret still has the picture that was generated, one plane to the left.
   *
   * The child lands neutral: its own rotation and sliders start at zero,
   * because they are now in its pixels. Carrying them over would apply the
   * arrangement twice.
   */
  const bakeSelected = useCallback(async function bakeSelectedImpl() {
    const source = selected;
    if (!source?.path || !hasLayout(source)) return;
    const url = urls[source.path];
    if (!url) { setNotice(t('imageStudio.errNoImage')); return; }
    await applyToPlane(
      source,
      async () => writeStaged(await bakeLayout(url, source), 'flat'),
      t('imageStudio.bakeToFile'),
      // The turn and the sliders are IN the pixels now, so the plane must stop
      // claiming them. Undo puts both the file and the claim back together.
      { rot: 0, flipX: false, flipY: false, adjust: {} },
    );
  }, [selected, urls, applyToPlane, writeStaged, t]);

  /** The export and what it says it did (studio/useBoardExport). */
  const { exportReport, setExportReport, runExport } = useBoardExport({ shown, urls, selectedId, frame, format, t });

  /** Drops a text plane where the eye is, and picks it so you can type. */
  const addText = useCallback(() => {
    const now = Date.now();
    const spot = spotFor(null, boards);
    const made = makeBoard({
      id: newBoardId(now), prompt: t('imageStudio.text.title'), route, at: now,
      x: spot.x, y: spot.y, w: DEFAULT_BOARD_W,
      status: 'ready',
      text: makeText(),
    });
    // Undoable like every other new plane (doc 92 §22).
    layers.addPlanes([made], t('imageStudio.historyAddText'));
    pickMany([made.id]);
    setPaletteOpen(true);
  }, [route, spotFor, boards, layers, pickMany, t]);
  addTextRef.current = addText;

  const setText = useCallback((id: string, value: string) => {
    const b = boardsNow.current.find(x => x.id === id);
    if (!b?.text) return;
    // Typing folds into one step until the keys rest for a moment.
    trackPatch(t('imageStudio.historyText'), `text:${id}`, id, { text: { ...b.text, value } });
  }, [trackPatch, t]);

  const styleText = useCallback(function styleTextImpl(id: string, next: Partial<PlaneText>) {
    const b = boardsNow.current.find(x => x.id === id);
    if (!b?.text) return;
    // Through the same reader the store uses, so a size typed by hand lands
    // inside the same bounds a stored one does.
    trackPatch(t('imageStudio.historyText'), `textStyle:${id}:${Object.keys(next).sort().join(',')}`, id,
      { text: cleanText({ ...b.text, ...next }) ?? b.text });
  }, [trackPatch, t]);

  /** Moves one plane through the stack. The array order IS the stack. */
  /**
   * The layers panel, built once: it lives in the palette or, detached, in a
   * floating window over the board (doc 92 §17.1), and both are the same panel.
   */
  const layersPanel = useMemo(() => (
        <PlaneLayers
          embedded
          boards={boards}
          groups={groups}
          urls={urls}
          selectedId={selectedId}
          onSelect={id => {
            // Picking a row brings its plane under the eye: on a large board
            // the row alone did not say where the plane was.
            setSelectedId(id);
            const b = boards.find(x => x.id === id);
            if (b) focusBoxes([boxOf(b)]);
          }}
          onFocusGroup={groupId => {
            const members = new Set(membersOf(groupId, boards, groups));
            const boxes = boards.filter(b => members.has(b.id)).map(boxOf);
            if (boxes.length > 0) focusBoxes(boxes);
          }}
          onMove={layers.move}
          onStep={layers.step}
          onToggleEye={layers.toggleEye}
          onToggleFold={layers.toggleFold}
          onRenameGroup={layers.rename}
          onNewFolder={layers.newFolder}
          onUngroup={layers.ungroup}
          onDeleteFolder={layers.deleteFolder}
          onReverseFolder={layers.reverseFolder}
          onClose={() => setPaletteOpen(false)}
          split={{
            // While a split runs, the loader stands in for the button: the
            // "one job at a time" line read as an error during our own job.
            blocked: splitting ? '' : (busy ? t('imageStudio.errBusy') : blockedReason('layers')),
            onRun: () => { if (selected) void decompose(selected); },
            runningSince: splitting?.startedAt ?? null,
            // The key's two fixes, where the refusal is read, whatever route draws.
            ...(routes?.find(r => r.route === 'openrouter')?.reason === 'NO_API_KEY'
              ? { fix: { onAddKey: () => openSettingsAt({ page: 'api', tab: 'keys' }), onRecheck: () => void refreshRoutes() } }
              : {}),
          }}
        />
  ), [boards, groups, urls, selectedId, focusBoxes, boxOf, layers, splitting, busy, blockedReason, selected, decompose, routes, refreshRoutes, t]);

  /**
   * What the palette holds.
   *
   * A module is a component and an id, so adding one — a histogram, a curve, a
   * batch export — is a line in this list rather than a change to the palette.
   */
  const paletteModules = useMemo<PaletteModule[]>(() => [
    {
      id: 'layers',
      labelKey: 'imageStudio.layers',
      openByDefault: true,
      body: (
        layersFloating ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 10.5, color: 'var(--text-muted)' }}>
            {t('imageStudio.layersFloatingNote')}
            <button type="button" style={btnStyle} onClick={() => setLayersFloating(false)}>
              <PanelRightClose size={12} /> {t('imageStudio.layersDock')}
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button type="button" style={btnStyle} onClick={() => setLayersFloating(true)}>
              <PanelTopOpen size={12} /> {t('imageStudio.layersDetach')}
            </button>
            {layersPanel}
          </div>
        )
      ),
    },
    {
      id: 'plan',
      labelKey: 'imageStudio.doc.title',
      body: (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <input
            value={activeDoc(docs).name}
            onChange={e => setDocs(prev => renameDoc(prev, prev.activeId, e.target.value))}
            aria-label={t('imageStudio.doc.name')}
            style={{
              width: '100%', boxSizing: 'border-box', padding: '4px 6px', borderRadius: 6,
              fontSize: 11, background: 'var(--bg-input)',
              border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
            }}
          />
          {/* What this plan will actually produce, spelled out where there is
              room for the whole sentence. */}
          <p style={{ margin: 0, fontSize: 10, lineHeight: 1.4, color: 'var(--text-muted)' }}>
            {formatLabel(format, t('imageStudio.formatFree'))}
          </p>
          {/* The last plan on the bench is never put away: a studio with nothing
              open has no state to draw into. */}
          {openDocs(docs).length > 1 && (
            <button onClick={archiveCurrent} style={planBtnStyle}>
              <Archive size={11} /> {t('imageStudio.doc.archive')}
            </button>
          )}

          {/* The drawer. Present only when something is in it: an empty
              "Archived (0)" is a section that spends its life doing nothing. */}
          {archivedDocs(docs).length > 0 && (
            <>
              <p style={{ margin: '4px 0 0', fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                {t('imageStudio.doc.archived')}
              </p>
              {archivedDocs(docs).map(d => (
                <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span style={{
                    flex: 1, minWidth: 0, fontSize: 10.5, color: 'var(--text-secondary)',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>
                    {d.name} · {d.boards.length}
                  </span>
                  <button
                    onClick={() => restore(d.id)}
                    title={t('imageStudio.doc.restore')}
                    aria-label={`${t('imageStudio.doc.restore')} · ${d.name}`}
                    style={{ ...planBtnStyle, padding: '3px 5px' }}
                  >
                    <ArchiveRestore size={11} />
                  </button>
                  {/* Two presses, because this one cannot be taken back. */}
                  <button
                    onClick={() => (confirmForget === d.id ? forget(d.id) : setConfirmForget(d.id))}
                    title={t('imageStudio.doc.forget')}
                    aria-label={`${t('imageStudio.doc.forget')} · ${d.name}`}
                    style={{
                      ...planBtnStyle, padding: '3px 5px',
                      ...(confirmForget === d.id
                        ? { borderColor: 'var(--accent-danger-text, #ef4444)', color: 'var(--accent-danger-text, #ef4444)' }
                        : {}),
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
              {confirmForget && (
                <p style={{ margin: 0, fontSize: 10, lineHeight: 1.4, color: 'var(--accent-warning-text)' }}>
                  {t('imageStudio.doc.forgetConfirm')}
                </p>
              )}
            </>
          )}
        </div>
      ),
    },
    {
      id: 'kit',
      labelKey: 'imageStudio.kit.title',
      body: kitFloating ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 10.5, color: 'var(--text-muted)' }}>
          {t('imageStudio.kit.floatingNote')}
          <button type="button" style={btnStyle} onClick={() => setKitFloating(false)}>
            <PanelRightClose size={12} /> {t('imageStudio.layersDock')}
          </button>
        </div>
      ) : (
        <BrandKitPanel
          state={kits}
          onState={setKits}
          vaults={vaults}
          textVaults={textVaults}
          refsMax={refsMax}
          onDetach={() => setKitFloating(true)}
        />
      ),
    },
    // ⛔ No « Text » section here any more: it appeared in the middle of the
    // palette when a text was picked and every section below it jumped (field
    // 2026-09-30). The type floats over the board instead (TextToolbar).
    {
      id: 'adjust',
      labelKey: 'imageStudio.adjustments',
      body: (
        <PlaneAdjust
          adjust={selected?.adjust ?? null}
          onChange={setAdjust}
          onReset={() => { if (selectedId) trackPatch(t('imageStudio.historyAdjust'), once(), selectedId, { adjust: {} }); }}
          onBake={() => { void bakeSelected(); }}
          baking={busy}
        />
      ),
    },
    {
      id: 'export',
      labelKey: 'imageStudio.export',
      body: (
        <PlaneExport
          hasBoard={boards.some(b => b.path)}
          hasSelection={!!selected?.path}
          onExport={runExport}
        />
      ),
    },
    {
      id: 'details',
      labelKey: 'imageStudio.info',
      body: selected ? (
        <PlaneInfo
          embedded
          board={selected}
          vaults={vaults}
          onStars={stars => patch(selected.id, { stars })}
          onTransform={next => trackPatch(t('imageStudio.historyTransform'), once(), selected.id, next)}
          onRemark={remark => patch(selected.id, { remark })}
          onSave={workspaceId => { void save(selected, workspaceId); }}
          onBake={() => { void bakeSelected(); }}
          baking={busy}
          onClose={() => setPaletteOpen(false)}
        />
      ) : null,
    },
  ], [boards, selected, selectedId, vaults, textVaults, busy, kits, refsMax, docs, format, confirmForget, archiveCurrent, restore, forget, setAdjust, patch, trackPatch, save, runExport, bakeSelected, layersFloating, layersPanel, kitFloating, t]);

  /**
   * The plane the details panel is showing.
   *
   * Once open, it follows the SELECTION rather than the plane it was opened
   * on: clicking another picture is how a person asks "and this one?", and a
   * panel that kept showing the previous plane would be answering a question
   * nobody is asking any more.
   */
  /**
   * « Enregistrer dans un coffre… » from the right-click (doc 92 §27).
   *
   * One menu row per vault was a wall at 560 vaults, and it could not make a
   * new vault. The capture flow's picker already does both (search, « + New
   * vault », a remembered choice under its own door), so the picture goes
   * there as bytes, the way a paste would.
   */
  const saveToVault = useCallback(async function saveToVaultImpl(board: Artboard) {
    if (!board.path) return;
    let dataUrl: string | null = urls[board.path] ?? null;
    if (!dataUrl) {
      try {
        const read = await Promise.race([
          window.mnemo.stickers.imageData(board.path),
          new Promise<null>(resolve => setTimeout(() => resolve(null), 15_000)),
        ]);
        dataUrl = read?.success && read.data ? read.data : null;
      } catch (err) {
        console.error('[STUDIO] save to vault: read failed:', err);
      }
    }
    const m = dataUrl ? /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl) : null;
    if (!m) { setNotice(t('imageStudio.saveReadFailed')); return; }
    const leaf = board.path.split(/[\\/]/).pop() ?? 'image.png';
    requestCaptureFlow({
      items: [{ bytesBase64: m[2], mime: m[1], suggestedName: leaf, hint: 'image' }],
      door: 'studio',
    });
  }, [urls, t]);

  const toCanvas = useCallback(function toCanvasImpl(board: Artboard) {
    if (!board.path) return;
    armPlacement({
      kind: 'stickers',
      path: board.path,
      // The bytes are already decoded in this window, so the ghost under the
      // cursor is the real picture rather than a placeholder.
      ...(urls[board.path] ? { previewUrl: urls[board.path] } : {}),
      label: board.prompt.slice(0, 48),
    });
    setNotice(t('imageStudio.placeArmed'));
  }, [t, urls]);

  /** Brings the whole board back under the eye. */
  const fit = useCallback(function fitImpl() {
    if (boards.length === 0) { setView({ x: 0, y: 0, zoom: 1 }); return; }
    const el = wrapRef.current;
    const vw = el?.clientWidth ?? 600;
    const vh = el?.clientHeight ?? 400;
    const minX = Math.min(...boards.map(b => b.x));
    const minY = Math.min(...boards.map(b => b.y));
    const maxX = Math.max(...boards.map(b => b.x + b.w));
    const maxY = Math.max(...boards.map(b => b.y + b.w));
    const zoom = Math.max(ZOOM_MIN, Math.min(1.5, Math.min(vw / (maxX - minX + 80), vh / (maxY - minY + 80))));
    setView({
      zoom,
      x: vw / 2 - ((minX + maxX) / 2) * zoom,
      y: vh / 2 - ((minY + maxY) / 2) * zoom,
    });
  }, [boards]);

  /** Every offered size, with the whole truth on one line. */
  const formatChoices = useMemo(
    () => BOARD_FORMATS.map(f => ({ id: f.id, label: formatLabel(f, t('imageStudio.formatFree')) })),
    [t],
  );

  const routeBlocked = !currentRoute?.available;
  /**
   * Why the chosen door cannot draw, naming THAT door.
   *
   * 🚨 The missing-key sentence used to name Gemini whatever route you picked,
   * so choosing Grok answered "no Gemini key yet" (field 2026-08-29). A message
   * that names the wrong provider sends someone to configure something they
   * were not using.
   */
  const routeProblem = useMemo(function routeProblemImpl() {
    const reason = currentRoute?.reason ?? 'NO_IMAGE_MODEL';
    const door = t(ROUTE_LABEL[route]);
    // The door NAMES itself, then the sentence. Interpolating a label that
    // already reads "My Gemini key" into "No {p} key yet" produced "No My
    // Gemini key key yet".
    if (reason === 'NO_API_KEY') return `${door} · ${t('imageStudio.errNoKeyFor')}`;
    return errorText(reason);
  }, [currentRoute, route, errorText, t]);
  const canSend = !busy && !composing && !routeBlocked && !kitBlocked && prompt.trim().length > 0;

  /**
   * A model that can carry the kit, when this one cannot (doc 92 §24): the
   * strip's one-click way out. Null when no model anywhere declares enough.
   */
  const kitSwitch = useMemo(
    () => ((kitBlocked || picturesHome) ? pickModelForRefs(routes ?? [], route, refCount) : null),
    [kitBlocked, picturesHome, routes, route, refCount],
  );
  const switchToKitModel = useCallback(() => {
    if (!kitSwitch) return;
    setRoute(kitSwitch.route as BoardRoute);
    setModelId(kitSwitch.modelId);
    setNotice(t('imageStudio.kit.switched', { model: kitSwitch.modelId }));
  }, [kitSwitch, t]);

  /**
   * « Improve the prompt » (doc 92 §24): the words rewritten for drawing and
   * SHOWN before anything is drawn. From the kit's charter vault when one is
   * named, from the words alone otherwise (memory off, and the draft says so).
   * Bounded: a model that never answers must not hold the box.
   */
  const improve = useCallback(async function improveImpl() {
    const words = prompt.trim();
    if (!words || busy || composing || routeBlocked) return;
    setComposing(true);
    try {
      const infer = (req: unknown) => window.mnemo.model.infer(req as Parameters<typeof window.mnemo.model.infer>[0]);
      const written = charterVaultId
        ? await withCeiling(composeImagePrompt({
          words, systemPrompt: kits.composerSystemPrompt ?? '', vaultId: charterVaultId, infer,
        }), COMPOSE_CEILING_MS, 'COMPOSE_TIMEOUT')
        : await withCeiling(improveImagePrompt({
          words, modelLabel: currentModel?.label ?? modelId, infer,
        }), COMPOSE_CEILING_MS, 'COMPOSE_TIMEOUT');
      setDraft({
        words, text: written.text, sourceCount: written.sourceCount, vaultName: charterVaultName,
        mode: charterVaultId ? 'charter' : 'improve',
      });
      setPrompt('');
    } catch (err) {
      console.error('[STUDIO] improving the prompt failed:', err);
      const code = err instanceof ComposeError ? err.code : (err instanceof Error ? err.message : String(err));
      setNotice(`${t('imageStudio.compose.failed')} ${errorText(code)}`);
    } finally {
      setComposing(false);
    }
  }, [prompt, busy, composing, routeBlocked, charterVaultId, charterVaultName, kits.composerSystemPrompt, currentModel, modelId, errorText, t]);

  /**
   * What pressing send does.
   *
   * With a charter vault declared, it WRITES the prompt and stops: the draft is
   * shown and nothing is drawn until a person confirms it. Without one, the
   * typed words go straight out, exactly as before.
   *
   * ⛔ A failed composition never falls back to the raw words. That would draw
   * a perfectly good picture built from none of the charter, under a feature
   * that promised the charter, and it would look right.
   */
  const submit = useCallback(async function submitImpl() {
    const words = prompt.trim();
    if (!words || !canSend) return;
    if (!charterVaultId) {
      void generate(words, selected);
      setPrompt('');
      return;
    }
    setComposing(true);
    try {
      const written = await withCeiling(composeImagePrompt({
        words,
        systemPrompt: kits.composerSystemPrompt ?? '',
        vaultId: charterVaultId,
        infer: req => window.mnemo.model.infer(req),
      }), COMPOSE_CEILING_MS, 'COMPOSE_TIMEOUT');
      setDraft({ words, text: written.text, sourceCount: written.sourceCount, vaultName: charterVaultName });
      setPrompt('');
    } catch (err) {
      console.error('[STUDIO] composing the prompt failed:', err);
      setNotice(err instanceof ComposeError
        ? `${t('imageStudio.compose.failed')} ${errorText(err.code)}`
        : (err instanceof Error ? err.message : String(err)));
    } finally {
      setComposing(false);
    }
  }, [prompt, canSend, charterVaultId, charterVaultName, kits.composerSystemPrompt, selected, generate, errorText, t]);

  /**
   * Is there anything for the distance view to BE?
   *
   * 🚨 Scenery is a picture standing on the plane. With no plane on the board
   * there is no picture, so dropping the window AND the surface leaves a window
   * painting nothing at all: the studio vanished from the canvas entirely
   * (field 2026-08-30, Tony — "sinon le widget devient complètement invisible").
   * An empty studio therefore keeps its frame at distance, exactly like the
   * readouts doc 59 §6 says must keep theirs: what is left to look at is the
   * window's own name, and a window is the only thing that carries one.
   */
  const scenery = boards.length > 0;

  /** The packs under a refusal for want of credit, one press from their confirmation. */
  const creditPacks = creditRefused
    ? <div data-testid="studio-credit-packs" style={{ pointerEvents: 'auto', padding: '6px 0' }}><CreditPacks /></div>
    : null;

  return (
    <WidgetShell
      {...props}
      icon="✦"
      // The room says what state it is in. Not the app's version: this is the
      // STUDIO's own, and it is beta because most of what it does was written
      // this week.
      title={`${t('imageStudio.title').toUpperCase()} · ${STUDIO_VERSION}`}
      initW={880} initH={660} minW={STUDIO_MIN_W} minH={420}
      // Its body becomes the bare plane past the threshold — no glyph over it,
      // and no window around it either: what the studio draws at that distance
      // is a PICTURE, which is scenery by doc 59's own test (a readout without a
      // frame is text lying on the plane; a picture without one is the picture).
      // The board drops its own surface to match, otherwise removing the window
      // would just reveal the same opaque rectangle one layer down.
      //
      // ⛔ Only while there IS a picture: an empty studio has nothing to be
      // scenery, and a bare window over a bare board is invisible.
      bareFarView={scenery}
      // The panel is added BESIDE the board, never taken out of it: the shell
      // grows by exactly the dock's width (and never shrinks back, so a manual
      // resize survives). Same brick as the chat's history sidebar.
      ensureMinWidth={paletteOpen ? STUDIO_MIN_W + PALETTE_W + 8 : undefined}
    >
      {far ? (
        /*
         * The plane alone. Same board, same planes, same camera: this is not a
         * second rendering of the studio, it is the studio without the bench
         * around it, so what you see at distance is what you were working on.
         *
         * ⛔ Nothing is interactive from here beyond looking: picking a plane
         * you cannot see the tools for would select something you cannot then
         * do anything with.
         */
        <div style={{ ...(scenery ? farRootStyle : farPlateStyle), position: 'relative' }}>
          <QuickFar
            jobs={quickFar.batch.jobs}
            pictureOf={quickPicture}
            draft={quickFar.prompt}
            pickCount={quickFar.ordered.length}
            onOpenPlane={openQuickPlane}
            onRemove={quickFar.batch.remove}
            onRetry={quickFar.batch.retry}
            onClear={quickFar.batch.clear}
            onAgain={quickFar.batch.again}
            // Keeping is « Save to a vault… »: the capture's vault picker, the same door as up close.
            onKeep={id => { const b = boards.find(x => x.id === id); if (b) void saveToVault(b); }}
            keptOf={quickFar.keptIn}
            onDelete={quickFar.removePicture}
            fileShared={quickFar.fileShared}
            errorText={errorText}
            doorLabel={doorLabel}
            t={t}
            banner={creditPacks}
            composer={{
              models: quickFar.models,
              picks: quickFar.picks,
              onPicks: quickFar.setPicks,
              prompt: quickFar.prompt,
              onPrompt: quickFar.setPrompt,
              aspect,
              onAspect: setAspect,
              aspects: ASPECTS,
              onAssist: () => { void quickFar.assist(); },
              assisting: quickFar.assisting,
              ownWords: quickFar.ownWords,
              onRestoreWords: quickFar.restoreWords,
              assistError: quickFar.assistError,
              onGenerate: () => { quickFar.generate(); },
              kitName: kit?.name ?? null,
              onOpenStudio: () => requestWidgetFocus(props.id),
              // The doors' own three states: being read, unreadable, read.
              modelsState: routes === null ? 'loading' : (routesError ? 'error' : 'ready'),
              modelsError: routesError ? errorText(routesError) : null,
              onRetryModels: () => { void refreshRoutes(); },
              doorLabel,
              t,
            }}
          >
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
          <StudioBoard
            bare={scenery}
            boards={shown}
            urls={urls}
            selectedId={null}
            selectedIds={EMPTY_SELECTION}
            view={view}
            onView={setView}
            onSelect={NO_SELECT}
            onSelectMany={NO_SELECT_MANY}
            onMove={NO_MOVE}
            onMoveMany={NO_MOVE_MANY}
            onResize={NO_RESIZE}
            onRotate={NO_ROTATE}
            onContextMenu={NO_MENU}
            readErrors={readErrors}
            onRetryRead={retryRead}
            zoning={null}
            zone={null}
            onZone={NO_ZONE}
            emptyLabel={t('imageStudio.empty')}
            pendingPct={pendingPct}
            workingId={splitting?.id ?? null}
            frame={frame}
            onText={NO_TEXT}
          />
          </div>
          </QuickFar>
        </div>
      ) : (
      <div style={rootStyle}>
        <StudioBar
          docs={openDocs(docs).map(d => ({ id: d.id, name: d.name, count: d.boards.length }))}
          docId={docs.activeId}
          onDocId={switchDoc}
          onNewDoc={newDoc}
          onArchiveDoc={archiveOne}
          onRenameDoc={name => setDocs(prev => renameDoc(prev, prev.activeId, name))}
          viewRot={view.rot ?? 0}
          onViewRot={deg => setView(v => ({ ...v, rot: deg }))}
          onAddText={addText}
          formatId={formatId}
          onFormatId={setFormatId}
          formats={formatChoices}
          routes={offered}
          route={route}
          onRoute={next => {
            setRoute(next);
            const row = routes?.find(r => r.route === next);
            setModelId(row?.models[0]?.id ?? '');
          }}
          current={currentRoute}
          modelId={modelId}
          onModelId={setModelId}
          namedModel={namedModel}
          onNamedModel={setNamedModel}
          aspect={aspect}
          onAspect={setAspect}
          aspects={ASPECTS}
          keepIn={keepIn}
          onKeepIn={setKeepIn}
          vaults={vaults}
          onFit={fit}
          errorCount={boards.filter(b => b.status === 'error').length}
          onClearErrors={clearErrors}
          layersOpen={paletteOpen}
          onToggleLayers={() => setPaletteOpen(v => !v)}
          undoLabel={edits.undoLabel}
          redoLabel={edits.redoLabel}
          onUndo={() => edits.step('undo')}
          onRedo={() => edits.step('redo')}
          routeLabelKey={ROUTE_LABEL}
        />

        {/* A door that cannot draw says why, rather than being missing. */}
        {routeBlocked && routes && (
          <div style={{ ...noticeStyle, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ flex: '1 1 200px' }}>{routeProblem}</span>
            {/* The reason comes with the button that fixes it. A key is added in
                Settings, and the studio only asks its doors when it opens — so
                the second button asks again once the key is saved. */}
            {currentRoute?.reason === 'NO_API_KEY' && (
              <>
                <button type="button" style={btnStyle} onClick={() => openSettingsAt({ page: 'api', tab: 'keys' })}>
                  <KeyRound size={12} /> {t('imageStudio.addKey')}
                </button>
                <button type="button" style={btnStyle} onClick={() => void refreshRoutes()}>
                  <RefreshCw size={12} /> {t('imageStudio.recheckRoutes')}
                </button>
              </>
            )}
          </div>
        )}

        {/* …and on the machine's own door, the reason comes with the button
            that fixes it: an install, a download, or a model you name. */}
        {route === 'local' && <LocalEnginePanel collapsible onChanged={() => void refreshRoutes()} />}
        {notice && <div style={noticeStyle}>{notice}</div>}
        {creditPacks}

        <div style={{ display: 'flex', gap: 8, flex: 1, minHeight: 0 }}>
          <ToolRail
            quick={quick}
            onQuick={pickQuick}
            onRun={runTool}
            blockedReason={blockedReason}
            activeOp={zoning ? zoneOp : null}
            busy={busy}
          />
          <div ref={wrapRef} style={{ flex: 1, minWidth: 0, display: 'flex', position: 'relative' }}>
            {textScan && (
              <PlaneTextScan
                lines={textScan.lines}
                pick={textPick}
                onPick={setTextPick}
                onCopy={copyText}
                onEditAI={editTextWithAI}
                onEditLocal={(i, next) => { void editTextLocally(i, next); }}
                onClose={() => { setTextScan(null); setTextPick(null); }}
                busy={busy}
                scanning={textScan.scanning}
                error={textScan.error}
                {...(textScan.needsOcr ? { onOpenSettings: () => openSettingsAt({ page: 'ocr' }) } : {})}
              />
            )}
            {textBar && selected?.text && (
              <TextToolbar
                text={selected.text}
                left={textBar.left}
                top={textBar.top}
                onChange={next => styleText(selected.id, next)}
                opacity={selected.adjust.opacity ?? 100}
                onOpacity={v => setAdjust('opacity', v)}
              />
            )}
            <AlignBar
              count={selectedIds.length}
              onAlign={alignPicked}
              onDistribute={distributePicked}
              onGroup={() => { groupPicked(); }}
            />
            <StudioBoard
              boards={shown}
              urls={urls}
              selectedId={selectedId}
              textScan={boardTextScan}
              onTextBox={setTextPick}
              view={view}
              onView={setView}
              onSelect={pick}
              selectedIds={selectedIds}
              onSelectMany={pickMany}
              onMoveMany={moveMany}
              onMove={moveBoard}
              onResize={resizeBoard}
              onRotate={rotateBoard}
              onContextMenu={openMenu}
              readErrors={readErrors}
              onRetryRead={retryRead}
              zoning={zoning}
              zone={zone}
              zoneLock={cropLock}
              zoneGrid={zoneOp === 'crop-manual'}
              onZone={setZone}
              emptyLabel={t('imageStudio.empty')}
              pendingPct={pendingPct}
            workingId={splitting?.id ?? null}
              frame={frame}
              onText={setText}
            />
            {layersFloating && (
              <FloatingPanel
                title={t('imageStudio.layers')}
                box={floatBox}
                room={() => ({ w: wrapRef.current?.clientWidth ?? 0, h: wrapRef.current?.clientHeight ?? 0 })}
                onBox={setFloatBox}
                onDock={() => setLayersFloating(false)}
              >
                {layersPanel}
              </FloatingPanel>
            )}
            {kitFloating && (
              <FloatingPanel
                title={t('imageStudio.kit.title')}
                box={kitFloatBox}
                room={() => ({ w: wrapRef.current?.clientWidth ?? 0, h: wrapRef.current?.clientHeight ?? 0 })}
                onBox={setKitFloatBox}
                onDock={() => setKitFloating(false)}
              >
                <BrandKitPanel
                  state={kits}
                  onState={setKits}
                  vaults={vaults}
                  textVaults={textVaults}
                  refsMax={refsMax}
                  roomy
                />
              </FloatingPanel>
            )}
          </div>
          {paletteOpen && (
            <StudioPalette
              modules={paletteModules}
              width={PALETTE_W}
              onClose={() => setPaletteOpen(false)}
            />
          )}
        </div>

        {/* The zone bar: nothing is cut or redrawn until this is pressed. */}
        {zoning && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            {zoneOp === 'crop-manual' && (
              <div role="radiogroup" aria-label={t('imageStudio.cropShape')} style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {CROP_RATIOS.map(r => (
                  <button
                    key={r}
                    type="button"
                    role="radio"
                    aria-checked={cropRatio === r}
                    onClick={() => pickCropRatio(r)}
                    style={{
                      ...btnStyle, padding: '3px 7px',
                      border: cropRatio === r ? '1px solid var(--accent-violet, #7c4dff)' : '1px solid var(--border-subtle)',
                    }}
                  >
                    {r === 'free' ? t('imageStudio.cropFree') : r === 'original' ? t('imageStudio.cropOriginal') : r}
                  </button>
                ))}
              </div>
            )}
            <span style={{ fontSize: 10.5, color: 'var(--text-muted)', flex: 1 }}>
              {zoneReady
                ? (zoneOp === 'crop-manual'
                  ? t('imageStudio.cropReady')
                  : hasRealMask ? t('imageStudio.zoneReady') : t('imageStudio.zoneReadyRecompose'))
                : t('imageStudio.cropHint')}
            </span>
            <button
              onClick={() => void applyZone()}
              disabled={busy || !zoneReady}
              aria-label={t('imageStudio.cropApply')}
              style={{ ...btnStyle, opacity: busy || !zoneReady ? 0.45 : 1 }}
            >
              <Check size={12} /> {t('imageStudio.cropApply')}
            </button>
            <button
              onClick={() => { setZoning(null); setZone(null); setZoneOp(null); }}
              aria-label={t('imageStudio.cropCancel')}
              style={{ ...btnStyle, padding: '5px 7px' }}
            >
              <X size={12} />
            </button>
          </div>
        )}

        {menuAt && (
          <PlaneMenu
            board={menuAt.board}
            x={menuAt.x}
            y={menuAt.y}
            onSaveToVault={() => { void saveToVault(menuAt.board); }}
            onExport={() => { void runExport({ format: 'png', scope: 'selected', quality: 92, planeId: menuAt.board.id }); }}
            onToCanvas={() => toCanvas(menuAt.board)}
            onInfo={() => { setSelectedId(menuAt.board.id); setPaletteOpen(true); }}
            onArrange={how => layers.arrange(menuAt.board.id, how)}
            onDuplicate={() => {
              const next = duplicateBoard(menuAt.board, boards, Date.now());
              layers.addPlanes([next], t('imageStudio.historyDuplicate'));
              setSelectedId(next.id);
            }}
            onDiscard={() => { void discard(menuAt.board); }}
            onRemove={() => removeBoard(menuAt.board)}
            onRemoveFromPlan={() => layers.removePlanes([menuAt.board.id], t('imageStudio.menuRemoveFromPlan'), { keepFiles: true })}
            onClose={() => setMenuAt(null)}
          />
        )}



        {/* Where the export says what it did. Portalled to the body from
            inside, because this shell sits on a transformed plane. */}
        {exportReport && (
          <ExportDialog
            report={exportReport}
            onClose={() => setExportReport(null)}
            onOpenFile={path => { void window.mnemo.dialog.openFileExternal(path); }}
            onRevealFile={path => { void window.mnemo.dialog.openInOS(path); }}
          />
        )}

        {/* What can be done with the plane you picked. */}
        {selected && selected.path && selected.status === 'ready' && (
          <PlaneActions
            board={selected}
            vaults={vaults}
            onSave={workspaceId => { void save(selected, workspaceId); }}
            onToCanvas={() => toCanvas(selected)}
            onDiscard={() => void discard(selected)}
          />
        )}

        {/* The prompt Mnemosyne wrote, before it costs anything — and, while it
            is being written, the wait, in the same box. */}
        {(draft || composing) && (
          <ComposePreview
            draft={draft}
            pending={composing}
            pendingLabel={charterVaultId ? undefined : t('imageStudio.compose.improving')}
            busy={busy}
            onText={next => setDraft(d => (d ? { ...d, text: next } : d))}
            onSend={() => {
              const d = draft;
              if (!d) return;
              setDraft(null);
              // The plane is labelled with what was ASKED; the paragraph that
              // was sent travels as the fourth argument's counterpart.
              void generate(d.text, selected, undefined, d.words);
            }}
            onCancel={() => { if (draft) setPrompt(draft.words); setDraft(null); }}
          />
        )}

        {/* What the next image is built from. Above the box on purpose: a
            charter that rides invisibly is the failure this feature exists to
            prevent, and it was invisible while the palette was closed. */}
        <KitStrip
          kit={shownKit}
          vaults={vaults}
          charterVaultName={shownKit?.charterVaultId ? charterVaultName : ''}
          inspiration={inspiration?.url ?? null}
          onDropInspiration={() => setInspiration(null)}
          enabled={kits.enabled}
          onToggle={next => setKits(prev => ({ ...prev, enabled: next }))}
          blocked={!routeBlocked && kitBlocked}
          refsMax={refsMax}
          picturesHome={!routeBlocked && picturesHome}
          onSwitchModel={kitSwitch ? switchToKitModel : null}
          onOpenPalette={() => setPaletteOpen(true)}
        />

        {/* Say what you want. Enter sends; Shift+Enter keeps writing. */}
        <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
          <textarea
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            onPaste={e => { void takePaste(e); }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder={t('imageStudio.placeholder')}
            disabled={routeBlocked}
            rows={2}
            style={inputStyle}
          />
          <button
            type="button"
            data-testid="prompt-improve"
            onClick={() => { void improve(); }}
            disabled={busy || composing || routeBlocked || prompt.trim().length === 0}
            title={charterVaultId ? t('imageStudio.compose.write') : t('imageStudio.compose.improve')}
            aria-label={charterVaultId ? t('imageStudio.compose.write') : t('imageStudio.compose.improve')}
            style={{ ...btnStyle, opacity: busy || composing || routeBlocked || !prompt.trim() ? 0.45 : 1, padding: '8px 10px' }}
          >
            <Wand2 size={13} />
          </button>
          <button
            onClick={() => { void submit(); }}
            disabled={!canSend}
            title={charterVaultId ? t('imageStudio.compose.write') : t('imageStudio.send')}
            aria-label={charterVaultId ? t('imageStudio.compose.write') : t('imageStudio.send')}
            style={{ ...btnStyle, opacity: canSend ? 1 : 0.45, padding: '8px 10px' }}
          >
            {busy || composing ? <Loader2 size={13} className="mnemo-spin" /> : <Send size={13} />}
          </button>
        </div>
      </div>
      )}
    </WidgetShell>
  );
}

const rootStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 8, height: '100%', padding: 10,
  boxSizing: 'border-box', background: 'var(--bg-panel)',
};

/**
 * The distance view's root: the same column, with nothing painted.
 *
 * 🚨 No `--bg-panel` and no padding. `bareFarView` removes the WINDOW; this
 * removes the widget's own plate. Leave either in and the frame disappears onto
 * a rectangle that is still there, which reads as a bug rather than as scenery.
 */
const farRootStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', height: '100%',
  boxSizing: 'border-box', background: 'transparent',
};

/**
 * The distance view of a studio that has drawn NOTHING yet.
 *
 * 🚨 The plate comes back, and so does the window around it (`bareFarView` is
 * off in that case). Transparent over an empty board is not scenery, it is a
 * disappearance: the window is still on the plane, still takes the clicks, and
 * shows nothing that says where it is.
 */
const farPlateStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', height: '100%', padding: 10,
  boxSizing: 'border-box', background: 'var(--bg-panel)',
};

const inputStyle: React.CSSProperties = {
  flex: 1, resize: 'none', padding: '7px 9px', borderRadius: 8, fontSize: 12,
  fontFamily: 'inherit', lineHeight: 1.4,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)', outline: 'none',
};

const btnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '5px 9px', borderRadius: 7,
  cursor: 'pointer', fontSize: 11,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

const planBtnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '4px 7px',
  borderRadius: 6, cursor: 'pointer', fontSize: 10.5,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)',
};

const noticeStyle: React.CSSProperties = {
  fontSize: 11, color: 'var(--text-secondary)', padding: '6px 8px', borderRadius: 7,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', flexShrink: 0,
};
