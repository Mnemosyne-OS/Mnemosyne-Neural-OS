// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CaptureVeilApp — the veil of a screen capture (doc 220 §4).
 *
 * Main opens this page (`?captureVeil=<token>`) in a frameless window over the
 * whole display, after photographing it. The page shows that frozen picture:
 * nothing here is transparent, so what the person marks is exactly what is
 * saved.
 *
 *  1. drag a region (or Enter = the whole screen);
 *  2. mark it: R box, A arrow, N numbered pin, T note; each mark gets its
 *     number and its comment field;
 *  3. pick a folder and an agent with chips (no file dialog);
 *  4. Enter saves, Shift+Enter saves and captures again, Escape cancels.
 *
 * The marked picture is drawn here (canvas) at the picture's own pixel size;
 * the plain picture is cut by main from its own copy.
 *
 * @module components/captures/CaptureVeilApp
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent as ReactWheelEvent } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Copy, Keyboard, MapPin, Square, Type, X } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import CaptureShortcutsCard from './CaptureShortcutsCard';
import { folderLabel } from '../widgets/captures/capturesModel';
import type { CaptureSnapshot } from '../../../../shared/types/captures/captureSession';
import type { OfferedAgent } from '../../../../shared/types/captures/captureAgents';
import type { RewindState as CaptureRewindState } from '../../../../shared/types/captures/rewindHost';
import type { FolderSummary } from '../../../../shared/types/captures/captureStore';
import {
  BADGE_INK,
  MARK_COLORS,
  NOTE_INK,
  NOTE_PLATE,
  arrowHead,
  boxFrom,
  drawMarks,
  keyAction,
  markFromGesture,
  marksForSave,
  noteLine,
  penSizes,
  pngDataUrl,
  toImageBox,
  toRegionPoint,
  veilTokenOf,
  EDGES,
  edgeCursor,
  resizeRegion,
  rescaleBox,
  rescaleMarks,
  frameAge,
  shiftMarks,
  type Box,
  type Edge,
  type View,
  VIEW_1,
  toBase,
  zoomAt,
  type Scale,
  type Tool,
  type VeilMark,
} from './captureVeilModel';

const PANEL_W = 340;
const DIM = 'color-mix(in srgb, var(--bg-void) 55%, transparent)';

type Drag =
  | { mode: 'region'; ax: number; ay: number; bx: number; by: number }
  | { mode: 'mark'; a: { x: number; y: number }; b: { x: number; y: number } }
  | { mode: 'resize'; edge: Edge; ax: number; ay: number; start: Box; startMarks: VeilMark[] }
  | { mode: 'pan'; sx: number; sy: number; start: View };

/** Agents shown before « +N »: the panel must keep its buttons on screen. */
const AGENTS_SHOWN = 4;
/** Size of a region handle, in CSS pixels. */
const HANDLE = 12;

const TOOL_ICONS: Record<Tool, typeof Square> = { rect: Square, arrow: ArrowUpRight, pin: MapPin, text: Type };
const TOOLS: Tool[] = ['rect', 'arrow', 'pin', 'text'];

/** The list, with the chosen agent added at the end when the list no longer has it. */
function withChosen(list: OfferedAgent[], chosen: OfferedAgent | null): OfferedAgent[] {
  return chosen && !list.some((a) => a.sessionId === chosen.sessionId) ? [...list, chosen] : list;
}

/** The picture shown: its data URL, its size, and which frame of the rewind (null = « now »). */
interface Pic { url: string; width: number; height: number; frame: number | null }

function isTypingTarget(el: EventTarget | null): boolean {
  const n = el as HTMLElement | null;
  // A slider takes no text: the keys of the veil still work on the timeline.
  if (n?.tagName === 'INPUT' && (n as HTMLInputElement).type === 'range') return false;
  return !!n && (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.isContentEditable);
}

/** What the veil's keyboard reads and writes: the component's state at the key. */
interface VeilKeys {
  typing: boolean;
  helpOpen: boolean;
  setHelpOpen: Dispatch<SetStateAction<boolean>>;
  selected: number | null;
  setSelected: Dispatch<SetStateAction<number | null>>;
  cancel: () => void;
  save: (again: boolean) => Promise<void>;
  copy: () => Promise<void>;
  snap: { frames: readonly unknown[] } | null;
  setRegion: Dispatch<SetStateAction<Box | null>>;
  dims: { width: number; height: number };
  setTool: Dispatch<SetStateAction<Tool>>;
  setColorIdx: Dispatch<SetStateAction<number>>;
  setMarks: Dispatch<SetStateAction<VeilMark[]>>;
  marks: VeilMark[];
  setVz: Dispatch<SetStateAction<View>>;
  goTo: (pos: number) => Promise<void>;
  pic: Pic | null;
}

/** `onKey`'s action, once the key is taken: the veil does what the key names. */
function runVeilKey(e: KeyboardEvent, act: NonNullable<ReturnType<typeof keyAction>>, k: VeilKeys): void {
  const { typing, helpOpen, setHelpOpen, selected, setSelected, cancel, save, copy, snap, setRegion, dims, setTool, setColorIdx, setMarks, marks, setVz, goTo, pic } = k;
  switch (act.type) {
    case 'escape':
      if (typing) (e.target as HTMLElement).blur();
      else if (helpOpen) setHelpOpen(false);
      else if (selected !== null) setSelected(null);
      else cancel();
      break;
    case 'save': void save(act.again); break;
    case 'copy': void copy(); break;
    case 'wholeScreen':
      if (snap) setRegion({ x: 0, y: 0, w: dims.width, h: dims.height });
      break;
    case 'tool': setTool(act.tool); break;
    case 'color':
      setColorIdx(act.index);
      if (selected !== null) setMarks((ms) => ms.map((m, i) => (i === selected ? { ...m, color: MARK_COLORS[act.index] ?? m.color } : m)));
      break;
    case 'undo': setMarks((ms) => ms.slice(0, -1)); setSelected(null); break;
    case 'deleteSelected':
      if (selected !== null) { setMarks((ms) => ms.filter((_, i) => i !== selected)); setSelected(null); }
      break;
    case 'reselect':
      // Marks live in the region's pixels: a new region only while there are none.
      if (!marks.length) setRegion(null);
      break;
    case 'help': setHelpOpen((o) => !o); break;
    case 'resetView': setVz(VIEW_1); break;
    case 'frame': if (snap) void goTo((pic?.frame ?? snap.frames.length) + act.step); break;
  }
}

export default function CaptureVeilApp() {
  const { t, lang } = useI18n();
  const token = useMemo(() => veilTokenOf(), []);
  const [snap, setSnap] = useState<CaptureSnapshot | null>(null);
  /** The picture shown and drawn on: « now » (frame null) or a frame of the rewind. */
  const [pic, setPic] = useState<Pic | null>(null);
  const imgUrl = pic?.url ?? null;
  const nowPic = useRef<Pic | null>(null);
  const frameUrls = useRef(new Map<number, string>());
  /** The last frame asked: an older answer arriving late never replaces it. */
  const wantFrame = useRef(0);
  const [frameLoading, setFrameLoading] = useState(false);
  const [frameError, setFrameError] = useState<string | null>(null);
  /** The rewind's state, read when there is no timeline: where it is, and a way to switch it on. */
  const [rewindState, setRewindState] = useState<CaptureRewindState | null>(null);
  const [rewindJustOn, setRewindJustOn] = useState(false);
  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.captures.rewindState(), 'captures.rewindState')
      .then((r) => { if (alive && r.success && r.data) setRewindState(r.data); })
      .catch((err: unknown) => console.warn('[captures] rewind state unreadable:', err));
    return () => { alive = false; };
  }, []);
  const switchRewindOn = async () => {
    try {
      const r = await withIpcTimeout(window.mnemo.captures.rewind({ on: true }), 'captures.rewind');
      if (r.success && r.data) { setRewindState(r.data); setRewindJustOn(true); }
      else setSaveError(r.error ?? 'UNKNOWN');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    }
  };
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const viewW = view.w;
  const [region, setRegion] = useState<Box | null>(null); // picture px
  const [drag, setDrag] = useState<Drag | null>(null);
  const [marks, setMarks] = useState<VeilMark[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [tool, setTool] = useState<Tool>('rect');
  const [colorIdx, setColorIdx] = useState(0);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [folders, setFolders] = useState<FolderSummary[]>([]);
  const [folder, setFolder] = useState('inbox');
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** 'ok' after a copy, 'error:<code>' when it failed, null before. */
  const [copyState, setCopyState] = useState<string | null>(null);
  /** The panel folded to a thin bar, to see the whole picture. */
  const [panelFolded, setPanelFolded] = useState(false);
  /** The zoom and pan of the picture (wheel, middle button, Space + drag). */
  const [vz, setVz] = useState<View>(VIEW_1);
  const spaceDown = useRef(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [allAgents, setAllAgents] = useState(false);
  /** The comment being written: it opens to 3 lines, the others stay on one. */
  const [editing, setEditing] = useState<number | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const helpBtn = useRef<HTMLButtonElement>(null);
  const [agents, setAgents] = useState<OfferedAgent[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(false);
  /** The person chose: a fresh agent list must not change their choice. */
  const agentTouched = useRef(false);
  const chooseAgent = (id: string | null) => { agentTouched.current = true; setAgentId(id); };
  const agentIdRef = useRef<string | null>(null);
  agentIdRef.current = agentId;
  const commentRefs = useRef<Array<HTMLTextAreaElement | null>>([]);
  const focusMark = useRef<number | null>(null);

  // ─── loading the frozen picture ──────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    if (!token) { setLoadError('NO_TOKEN'); return undefined; }
    withIpcTimeout(window.mnemo.captures.snapshot({ token }), 'captures.snapshot')
      .then(async (res) => {
        if (!alive) return;
        if (!res.success || !res.data) { setLoadError(res.error ?? 'UNKNOWN'); return; }
        const data = res.data;
        // A data: URL, not a blob: one: the window's CSP allows `img-src data:`
        // and not `blob:`, and widening the whole app's policy for one picture
        // is the wrong trade.
        const url = await pngDataUrl(data.png);
        if (!alive) return;
        const first: Pic = { url, width: data.width, height: data.height, frame: null };
        nowPic.current = first;
        setPic(first);
        // No list = no rewind on this screen (an older main, or the plain capture).
        setSnap({ ...data, frames: Array.isArray(data.frames) ? data.frames : [], takenAt: typeof data.takenAt === 'number' ? data.takenAt : Date.now() });
        setFolders(data.folders);
        setFolder(data.last.folder || 'inbox');
        // The agent of the last capture stays chosen, and stays on screen even
        // when it is not in the list (silent for 3 hours, past the 12 shown):
        // a choice that vanished would save « for nobody » without a word.
        const last = data.last.agent ? { agentName: data.last.agent.harness, branch: null, lastEventAt: null, ...data.last.agent } : null;
        if (last && !agentTouched.current) setAgentId(last.sessionId);
        setAgents(withChosen(data.agents, last));
        // The list on disk takes about 2 s to read: the veil opens on the last
        // one and swaps in the fresh one when it lands.
        if (!data.agentsFresh) {
          setAgentsLoading(true);
          try {
            const fresh = await withIpcTimeout(window.mnemo.captures.agents(), 'captures.agents');
            if (alive && fresh.success && fresh.data) {
              const list = fresh.data;
              setAgents((prev) => withChosen(list, prev.find((a) => a.sessionId === agentIdRef.current) ?? null));
            }
          } catch (err) {
            console.warn('[captures] fresh agent list unavailable:', err);
          } finally {
            if (alive) setAgentsLoading(false);
          }
        }
      })
      .catch((err: unknown) => { if (alive) setLoadError(err instanceof Error ? err.message : String(err)); });
    return () => { alive = false; };
  }, [token]);

  useEffect(() => {
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  /** Picture pixels per CSS pixel. */
  /** Picture pixels per CSS pixel, per axis (the picture is stretched over the whole veil). */
  /** The size of the picture shown (« now » or a frame): what region and marks are measured in. */
  const dims = pic ?? { width: 1, height: 1 };
  const sc: Scale = pic ? { x: pic.width / Math.max(1, view.w), y: pic.height / Math.max(1, view.h) } : { x: 1, y: 1 };
  const scale = sc.x;
  const sizes = penSizes(scale);

  const cancel = useCallback(() => {
    void window.mnemo.captures.cancel({ token }).catch((err: unknown) => console.warn('[captures] cancel failed:', err));
  }, [token]);

  // ─── the rewind: going back to a frame ───────────────────────────────────
  /**
   * Shows frame `pos` of the rewind (`frames.length` = « now »). Its bytes are
   * asked once, then kept. A frame of another size scales the region and the
   * marks so they stay on the same part of the screen.
   */
  const goTo = async (pos: number) => {
    if (!snap) return;
    const n = snap.frames.length;
    const target = Math.max(0, Math.min(n, Math.round(pos)));
    // Every ask takes a ticket, even one that changes nothing: a frame still
    // on its way must never replace what was asked after it.
    const ticket = ++wantFrame.current;
    if (target === (pic?.frame ?? n)) { setFrameLoading(false); return; }
    let next: Pic | null = null;
    if (target === n) {
      next = nowPic.current;
      setFrameError(null);
      setFrameLoading(false);
    } else {
      const f = snap.frames[target];
      if (!f) return;
      let url = frameUrls.current.get(f.index);
      if (!url) {
        setFrameLoading(true);
        setFrameError(null);
        try {
          const res = await withIpcTimeout(window.mnemo.captures.frame({ token, index: f.index }), 'captures.frame');
          if (!res.success || !res.data) { if (ticket === wantFrame.current) setFrameError(res.error ?? 'UNKNOWN'); return; }
          url = await pngDataUrl(res.data, 'image/jpeg');
          frameUrls.current.set(f.index, url);
        } catch (err) {
          if (ticket === wantFrame.current) setFrameError(err instanceof Error ? err.message : String(err));
          return;
        } finally {
          if (ticket === wantFrame.current) setFrameLoading(false);
        }
      }
      next = { url, width: f.width, height: f.height, frame: f.index };
    }
    if (!next || ticket !== wantFrame.current) return;
    const from = pic;
    const to = next;
    if (from && (from.width !== to.width || from.height !== to.height)) {
      setRegion((r) => (r ? rescaleBox(r, from, to) : r));
      setMarks((ms) => rescaleMarks(ms, from, to));
    }
    setPic(to);
  };

  // ─── the picture as it will be saved (and copied) ────────────────────────
  /** The region with its marks drawn, as PNG bytes, at the picture's own pixel size. */
  const renderPicture = async (): Promise<Uint8Array> => {
    if (!region || !imgRef.current) throw new Error('NO_REGION');
    const canvas = document.createElement('canvas');
    canvas.width = region.w;
    canvas.height = region.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('NO_CANVAS');
    ctx.drawImage(imgRef.current, region.x, region.y, region.w, region.h, 0, 0, region.w, region.h);
    if (marks.length) drawMarks(ctx, marks, scale);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('NO_PNG');
    return new Uint8Array(await blob.arrayBuffer());
  };

  /** To share fast: the picture with its marks on the clipboard; the veil stays open. */
  const copy = async () => {
    if (!region) return;
    setCopyState(null);
    try {
      const res = await withIpcTimeout(window.mnemo.captures.copy({ png: await renderPicture() }), 'captures.copy');
      setCopyState(res.success ? 'ok' : `error:${res.error ?? 'UNKNOWN'}`);
    } catch (err) {
      setCopyState(`error:${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // ─── saving ──────────────────────────────────────────────────────────────
  const save = useCallback(async (again: boolean) => {
    if (!snap || !region || saving || !imgRef.current) return;
    setSaving(true);
    setSaveError(null);
    try {
      const marked = marks.length ? await renderPicture() : null;
      const forAgent = agents.find((a) => a.sessionId === agentId) ?? null;
      // A folder name typed and not yet confirmed with Enter is the folder the
      // person means: saving into the previous one would hide the capture.
      const target = newFolder !== null && newFolder.trim() ? await commitNewFolder() : folder;
      if (target === null) { setSaving(false); return; }
      const res = await withIpcTimeout(
        window.mnemo.captures.finish({ token, region, marked, marks: marksForSave(marks), title, note, folder: target, forAgent, again, ...(pic && pic.frame !== null ? { frameIndex: pic.frame } : {}) }),
        'captures.finish',
      );
      if (!res.success) { setSaveError(res.error ?? 'UNKNOWN'); setSaving(false); }
      // On success main closes this window.
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- commitNewFolder reads the same state listed here
  }, [snap, region, saving, marks, scale, agents, agentId, token, title, note, folder, newFolder, pic]);

  // ─── keys ────────────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = isTypingTarget(e.target);
      const act = keyAction(e, typing, region !== null);
      if (!act) return;
      // Enter on a focused button presses THAT button (Cancel, Copy…), never Save.
      if (act.type === 'save' && !e.ctrlKey && !e.metaKey && (e.target as HTMLElement | null)?.tagName === 'BUTTON') return;
      e.preventDefault();
      runVeilKey(e, act, {
        typing, helpOpen, setHelpOpen, selected, setSelected, cancel, save, copy,
        snap, setRegion, dims, setTool, setColorIdx, setMarks, marks, setVz, goTo, pic,
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- copy reads region and marks, listed here
  }, [region, helpOpen, selected, cancel, save, snap, marks, pic]);

  // Space held (outside a field): a drag moves the picture instead of drawing.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || isTypingTarget(e.target)) return;
      e.preventDefault();
      if (!spaceDown.current) { spaceDown.current = true; setSpaceHeld(true); }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      spaceDown.current = false;
      setSpaceHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  // A new mark's comment field takes the keyboard.
  useEffect(() => {
    if (focusMark.current === null) return;
    commentRefs.current[focusMark.current]?.focus();
    focusMark.current = null;
  }, [marks.length]);

  // ─── pointer ─────────────────────────────────────────────────────────────
  const regionCss = region ? { x: region.x / sc.x, y: region.y / sc.y, w: region.w / sc.x, h: region.h / sc.y } : null;

  /** A gesture's point in base coordinates (the unzoomed screen): what region and marks are measured in. */
  const base = (e: { clientX: number; clientY: number }) => toBase(vz, e.clientX, e.clientY);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!snap) return;
    if ((e.target as HTMLElement).closest('[data-veil-ui]')) return;
    const startPan = () => {
      setDrag({ mode: 'pan', sx: e.clientX, sy: e.clientY, start: vz });
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    };
    // The middle button, or Space held: move the picture, never draw.
    if (e.button === 1 || (e.button === 0 && spaceDown.current)) { e.preventDefault(); startPan(); return; }
    if (e.button !== 0) return;
    const b = base(e);
    if (!region) {
      setDrag({ mode: 'region', ax: b.x, ay: b.y, bx: b.x, by: b.y });
    } else if (regionCss && b.x >= regionCss.x && b.x <= regionCss.x + regionCss.w && b.y >= regionCss.y && b.y <= regionCss.y + regionCss.h) {
      const p = toRegionPoint(b.x, b.y, sc, region);
      setDrag({ mode: 'mark', a: p, b: p });
      setSelected(null);
    } else {
      // Outside the region there is nothing to draw: a drag there moves the picture.
      startPan();
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  /** A handle of the region: recrop, the marks staying on the same spot of the picture. */
  const onHandleDown = (edge: Edge) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !region) return;
    e.stopPropagation();
    const b = base(e);
    setDrag({ mode: 'resize', edge, ax: b.x, ay: b.y, start: region, startMarks: marks });
    const root = (e.currentTarget as HTMLElement).closest('[data-testid="capture-veil"]') as HTMLElement | null;
    root?.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    if (drag.mode === 'pan') {
      setVz({ ...drag.start, ox: drag.start.ox + e.clientX - drag.sx, oy: drag.start.oy + e.clientY - drag.sy });
      return;
    }
    const b = base(e);
    if (drag.mode === 'region') setDrag({ ...drag, bx: b.x, by: b.y });
    else if (drag.mode === 'resize') {
      if (!snap) return;
      const next = resizeRegion(drag.start, drag.edge, (b.x - drag.ax) * sc.x, (b.y - drag.ay) * sc.y, dims.width, dims.height);
      setRegion(next);
      setMarks(shiftMarks(drag.startMarks, drag.start, next));
    } else if (region) setDrag({ ...drag, b: toRegionPoint(b.x, b.y, sc, region) });
  };

  /** The wheel zooms around the cursor; over the panel it scrolls the panel. */
  const onWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-veil-ui]')) return;
    setVz((v) => zoomAt(v, e.clientX, e.clientY, e.deltaY));
  };

  const onPointerUp = () => {
    if (!drag || !snap) return;
    if (drag.mode === 'pan' || drag.mode === 'resize') {
      // The view, or the region and its marks, already follow the pointer.
    } else if (drag.mode === 'region') {
      const b = toImageBox(boxFrom(drag.ax, drag.ay, drag.bx, drag.by), sc, dims.width, dims.height);
      // A click without a drag means « the whole screen ».
      setRegion(b.w < 8 || b.h < 8 ? { x: 0, y: 0, w: dims.width, h: dims.height } : b);
    } else {
      const m = markFromGesture(tool, drag.a, drag.b, scale, MARK_COLORS[colorIdx] ?? MARK_COLORS[0]);
      if (m) {
        focusMark.current = marks.length;
        setMarks((ms) => [...ms, m]);
        setSelected(marks.length);
      }
    }
    setDrag(null);
  };

  // ─── folders ─────────────────────────────────────────────────────────────
  /** Creates the typed folder and chooses it; its slug, or null when it was refused. */
  const commitNewFolder = async (): Promise<string | null> => {
    const label = (newFolder ?? '').trim();
    if (!label) { setNewFolder(null); return folder; }
    try {
      const res = await withIpcTimeout(window.mnemo.captures.newFolder({ label }), 'captures.newFolder');
      if (!res.success || !res.data) { setSaveError(res.error ?? 'UNKNOWN'); return null; }
      const slug = res.data;
      setFolders((fs) => (fs.some((f) => f.slug === slug) ? fs : [{ slug, label, count: 0, fresh: 0, lastAt: null }, ...fs]));
      setFolder(slug);
      setNewFolder(null);
      return slug;
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
      return null;
    }
  };

  // ─── render ──────────────────────────────────────────────────────────────
  if (loadError) {
    return (
      <div style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', background: 'var(--bg-void)', color: 'var(--text-primary)' }}>
        <div style={{ textAlign: 'center' }}>
          <p>{t('captures.veil.loadFailed', { error: loadError })}</p>
          <button type="button" onClick={cancel} style={buttonStyle(false)}>{t('captures.close')}</button>
        </div>
      </div>
    );
  }
  if (!snap || !imgUrl) {
    return <div style={{ position: 'fixed', inset: 0, background: 'var(--bg-void)', color: 'var(--text-muted)', display: 'grid', placeItems: 'center' }}>{t('captures.veil.loading')}</div>;
  }

  const dragBox = drag?.mode === 'region' ? boxFrom(drag.ax, drag.ay, drag.bx, drag.by) : null;
  const shown = regionCss ?? dragBox;
  const preview = drag?.mode === 'mark' ? markFromGesture(tool, drag.a, drag.b, scale, MARK_COLORS[colorIdx] ?? MARK_COLORS[0]) : null;
  // The panel is docked to a side of the screen, full height: its buttons are
  // always on screen, however many marks there are. The right side, unless the
  // region reaches under it and the left side is free.
  const dockLeft = regionCss ? regionCss.x + regionCss.w > viewW - PANEL_W - 24 && regionCss.x > PANEL_W + 24 : false;
  /** The layer the picture, the region, the marks and the handles live in, in base coordinates. */
  const viewLayer: CSSProperties = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: view.w,
    height: view.h,
    transform: `translate(${vz.ox}px, ${vz.oy}px) scale(${vz.zoom})`,
    transformOrigin: '0 0',
  };
  const zoomed = vz.zoom !== 1 || vz.ox !== 0 || vz.oy !== 0;
  const shownAgents = allAgents ? agents : agents.filter((a, i) => i < AGENTS_SHOWN || a.sessionId === agentId);
  const hiddenAgents = agents.length - shownAgents.length;

  return (
    <div
      data-testid="capture-veil"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onWheel={onWheel}
      style={{ position: 'fixed', inset: 0, overflow: 'hidden', cursor: drag?.mode === 'pan' ? 'grabbing' : spaceHeld ? 'grab' : 'crosshair', userSelect: 'none', background: 'var(--bg-void)' }}
    >
      {/* The picture, the region and its marks move together with the zoom and the pan. */}
      <div data-testid="capture-view" style={viewLayer}>
      <img ref={imgRef} src={imgUrl} alt="" draggable={false} onError={() => setLoadError('IMAGE_UNREADABLE')} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />

      {/* The dim around the region (all of it before one is drawn). */}
      {shown ? (
        <>
          <div style={{ ...dimStyle, left: 0, top: 0, width: '100%', height: shown.y }} />
          <div style={{ ...dimStyle, left: 0, top: shown.y + shown.h, width: '100%', bottom: 0 }} />
          <div style={{ ...dimStyle, left: 0, top: shown.y, width: shown.x, height: shown.h }} />
          <div style={{ ...dimStyle, left: shown.x + shown.w, top: shown.y, right: 0, height: shown.h }} />
          <div style={{ position: 'absolute', left: shown.x - 1, top: shown.y - 1, width: shown.w, height: shown.h, border: '1px solid var(--accent)', pointerEvents: 'none' }} />
        </>
      ) : (
        <div style={{ ...dimStyle, inset: 0 }} />
      )}

      {/* The marks, drawn in the region's own pixels. */}
      {regionCss && region ? (
        <svg
          width={regionCss.w}
          height={regionCss.h}
          viewBox={`0 0 ${region.w} ${region.h}`}
          preserveAspectRatio="none"
          style={{ position: 'absolute', left: regionCss.x, top: regionCss.y, overflow: 'visible', pointerEvents: 'none' }}
        >
          {[...marks, ...(preview ? [preview] : [])].map((m, i) => (
            <MarkSvg key={i} m={m} n={i + 1} sizes={sizes} selected={i === selected} ghost={preview !== null && i === marks.length} />
          ))}
        </svg>
      ) : null}
      </div>

      {!region ? (
        <div data-veil-ui style={{ ...hintStyle, left: '50%', top: 18, transform: 'translateX(-50%)' }}>
          {t('captures.veil.hintSelect')}
          <button type="button" onClick={cancel} style={{ ...buttonStyle(false), marginLeft: 12 }}>{t('captures.cancel')}</button>
        </div>
      ) : null}

      <div style={viewLayer}>
      {/* The handles of the region: recrop by any edge or corner. */}
      {region && regionCss && !drag ? EDGES.map((edge) => {
        const cx = edge.includes('w') ? regionCss.x : edge.includes('e') ? regionCss.x + regionCss.w : regionCss.x + regionCss.w / 2;
        const cy = edge.includes('n') ? regionCss.y : edge.includes('s') ? regionCss.y + regionCss.h : regionCss.y + regionCss.h / 2;
        return (
          <div
            key={edge}
            data-testid={`capture-handle-${edge}`}
            title={t('captures.veil.recrop')}
            onPointerDown={onHandleDown(edge)}
            style={{ position: 'absolute', left: cx - HANDLE / 2 / vz.zoom, top: cy - HANDLE / 2 / vz.zoom, width: HANDLE / vz.zoom, height: HANDLE / vz.zoom, borderRadius: 3, background: 'var(--accent)', border: `${2 / vz.zoom}px solid var(--text-on-accent)`, cursor: edgeCursor(edge), zIndex: 5 }}
          />
        );
      }) : null}
      </div>

      {region && regionCss && panelFolded ? (
        <div data-veil-ui data-testid="capture-panel-folded" style={{ ...panelBase, [dockLeft ? 'left' : 'right']: 12, top: 12, padding: 6, gap: 6, alignItems: 'center' }}>
          <button type="button" aria-label={t('captures.veil.unfold')} title={t('captures.veil.unfold')} onClick={() => setPanelFolded(false)} style={toolStyle(false)}>
            {dockLeft ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </button>
          <button type="button" disabled={saving} onClick={() => void save(false)} style={buttonStyle(true)}>{t('captures.save')}</button>
          <button type="button" disabled={saving} onClick={() => void copy()} aria-label={t('captures.copy')} title={t('captures.copyHint')} style={toolStyle(false)}><Copy size={14} /></button>
        </div>
      ) : null}

      {region && regionCss && !panelFolded ? (
        <div
          data-veil-ui
          data-testid="capture-panel"
          style={{ ...panelBase, [dockLeft ? 'left' : 'right']: 12, top: 12, bottom: 12, width: PANEL_W }}
        >
          {/* Head: the tools, always on screen. */}
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '10px 12px', borderBottom: '1px solid var(--border-subtle)' }}>
            {TOOLS.map((tl) => {
              const Icon = TOOL_ICONS[tl];
              return (
                <button key={tl} type="button" title={t(`captures.tool.${tl}`)} aria-label={t(`captures.tool.${tl}`)} aria-pressed={tool === tl} onClick={() => setTool(tl)} style={toolStyle(tool === tl)}>
                  <Icon size={16} />
                </button>
              );
            })}
            <span style={{ flex: 1 }} />
            {MARK_COLORS.map((c, i) => (
              <button key={c} type="button" aria-label={t('captures.color', { n: i + 1 })} aria-pressed={colorIdx === i} onClick={() => setColorIdx(i)}
                style={{ width: 16, height: 16, borderRadius: '50%', background: c, border: colorIdx === i ? '2px solid var(--text-primary)' : '2px solid transparent', cursor: 'pointer', padding: 0 }} />
            ))}
            <button type="button" aria-label={t('captures.veil.fold')} title={t('captures.veil.fold')} onClick={() => setPanelFolded(true)} style={{ ...toolStyle(false), width: 26, height: 26, marginLeft: 4 }}>
              {dockLeft ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
            </button>
          </div>

          {/* Body: the only part that scrolls. */}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('captures.titlePlaceholder')} style={inputStyle} />

            {marks.length === 0 ? (
              <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>{t('captures.veil.hintMark')}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {marks.map((m, i) => (
                  <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }} onPointerDown={() => setSelected(i)}>
                    <span style={{ flexShrink: 0, marginTop: 4, width: 20, height: 20, borderRadius: '50%', background: m.color, color: 'var(--text-on-accent)', display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 700, outline: i === selected ? '2px solid var(--text-primary)' : 'none' }}>{i + 1}</span>
                    <textarea
                      ref={(el) => { commentRefs.current[i] = el; }}
                      value={m.comment}
                      onFocus={() => setEditing(i)}
                      onBlur={() => setEditing((e) => (e === i ? null : e))}
                      onChange={(e) => { const v = e.target.value; setMarks((ms) => ms.map((x, j) => (j === i ? { ...x, comment: v } : x))); }}
                      placeholder={t(m.kind === 'text' ? 'captures.notePlaceholder' : 'captures.commentPlaceholder')}
                      rows={editing === i ? 3 : 1}
                      style={{ ...inputStyle, flex: 1, resize: 'none', padding: '4px 8px', lineHeight: 1.35 }}
                    />
                    <button type="button" aria-label={t('captures.removeMark', { n: i + 1 })} onClick={() => { setMarks((ms) => ms.filter((_, j) => j !== i)); setSelected(null); }} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '6px 2px' }}>
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('captures.generalNote')} rows={1} style={{ ...inputStyle, resize: 'none' }} />

            <Section label={t('captures.folder')}>
              {folders.map((f) => (
                <button key={f.slug} type="button" onClick={() => setFolder(f.slug)} aria-pressed={folder === f.slug} style={chipStyle(folder === f.slug)}>{folderLabel(f, t('captures.inbox'))}</button>
              ))}
              {!folders.some((f) => f.slug === folder) ? <button type="button" aria-pressed style={chipStyle(true)}>{folderLabel({ slug: folder, label: folder }, t('captures.inbox'))}</button> : null}
              {newFolder === null ? (
                <button type="button" onClick={() => setNewFolder('')} style={chipStyle(false)}>+ {t('captures.newFolder')}</button>
              ) : (
                <input
                  autoFocus
                  value={newFolder}
                  onChange={(e) => setNewFolder(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); void commitNewFolder(); } }}
                  onBlur={() => { if (!newFolder.trim()) setNewFolder(null); }}
                  placeholder={t('captures.newFolderPlaceholder')}
                  style={{ ...inputStyle, width: 160, padding: '3px 8px' }}
                />
              )}
            </Section>

            <Section label={t('captures.forAgent')}>
              <button type="button" onClick={() => chooseAgent(null)} aria-pressed={agentId === null} style={chipStyle(agentId === null)}>{t('captures.anyAgent')}</button>
              {shownAgents.map((a) => (
                <button key={a.sessionId} type="button" onClick={() => chooseAgent(a.sessionId)} aria-pressed={agentId === a.sessionId} title={`${a.agentName}${a.cwd ? ` · ${a.cwd}` : ''}`} style={chipStyle(agentId === a.sessionId)}>
                  {a.label}
                </button>
              ))}
              {hiddenAgents > 0 ? (
                <button type="button" onClick={() => setAllAgents(true)} style={chipStyle(false)}>{t('captures.veil.moreAgents', { n: hiddenAgents })}</button>
              ) : null}
              {agents.length === 0 ? <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{agentsLoading ? t('captures.agentsLoading') : t('captures.noAgent')}</span> : null}
            </Section>
          </div>

          {/* Foot: what to do, always on screen. */}
          <div style={{ padding: '10px 12px', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {saveError ? <p role="alert" style={{ margin: 0, fontSize: 12, color: 'var(--text-danger)' }}>{t('captures.saveFailed', { error: saveError })}</p> : null}
            {copyState === 'ok' ? <p role="status" style={{ margin: 0, fontSize: 12, color: 'var(--accent-success-text)' }}>{t('captures.copied')}</p> : null}
            {copyState?.startsWith('error:') ? <p role="alert" style={{ margin: 0, fontSize: 12, color: 'var(--text-danger)' }}>{t('captures.copyFailed', { error: copyState.slice(6) })}</p> : null}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" disabled={saving} onClick={() => void save(false)} style={buttonStyle(true)}>{saving ? t('captures.saving') : t('captures.save')}</button>
              <button type="button" disabled={saving} onClick={() => void save(true)} style={buttonStyle(false)}>{t('captures.saveNext')}</button>
              <button type="button" disabled={saving} onClick={() => void copy()} title={t('captures.copyHint')} style={buttonStyle(false)}><Copy size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />{t('captures.copy')}</button>
              <button type="button" disabled={saving} onClick={cancel} style={buttonStyle(false)}>{t('captures.cancel')}</button>
            </div>
          </div>
        </div>
      ) : null}

      {snap.frames.length > 0 ? (
        <div data-veil-ui data-testid="capture-timeline" style={{ ...hintStyle, left: '50%', bottom: 16, transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 10, width: 'min(560px, 56vw)' }}>
          <span style={{ whiteSpace: 'nowrap' }}>⏪ {t('captures.rewind.label')}</span>
          <input
            type="range"
            aria-label={t('captures.rewind.label')}
            min={0}
            max={snap.frames.length}
            step={1}
            value={pic?.frame ?? snap.frames.length}
            onChange={(e) => { void goTo(Number(e.target.value)); }}
            style={{ flex: 1, accentColor: 'var(--accent)' }}
          />
          <span style={{ minWidth: 72, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: frameError ? 'var(--text-danger)' : undefined }}>
            {frameError
              ? t('captures.rewind.frameFailed', { error: frameError })
              : frameLoading
                ? '…'
                : pic?.frame === null || pic?.frame === undefined
                  ? t('captures.rewind.now')
                  : t('captures.rewind.ago', { s: frameAge(snap.frames[pic.frame]?.at ?? snap.takenAt, snap.takenAt).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}
          </span>
        </div>
      ) : rewindState ? (
        // No timeline on this capture: say where the rewind is, and switch it
        // on from here for the next ones (it cannot reach back before it ran).
        <div data-veil-ui data-testid="capture-rewind-hint" style={{ ...hintStyle, left: '50%', bottom: 16, transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 10 }}>
          {rewindState.on || rewindJustOn ? (
            <span>⏪ {rewindJustOn ? t('captures.rewind.armed') : t('captures.rewind.otherScreen', { screen: rewindState.display?.label ?? '' })}</span>
          ) : (
            <button type="button" title={t('captures.rewind.hint')} onClick={() => void switchRewindOn()} style={{ ...buttonStyle(false), padding: '4px 10px' }}>
              ⏪ {t('captures.rewind.turnOn')}
            </button>
          )}
        </div>
      ) : null}
      {zoomed ? (
        <button data-veil-ui data-testid="capture-zoom" type="button" title={t('captures.veil.resetView')} onClick={() => setVz(VIEW_1)} style={{ ...hintStyle, left: 16, top: 16, cursor: 'pointer' }}>
          {Math.round(vz.zoom * 100)} % · {t('captures.veil.resetView')}
        </button>
      ) : null}
      <button ref={helpBtn} data-veil-ui type="button" onClick={() => setHelpOpen((o) => !o)} style={{ ...hintStyle, left: 16, bottom: 16, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
        <Keyboard size={14} /> {t('captures.keys.hint')}
      </button>
      <div data-veil-ui>
        <CaptureShortcutsCard open={helpOpen} onClose={() => setHelpOpen(false)} triggerRef={helpBtn} style={{ left: 16, bottom: 56 }} />
      </div>
    </div>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.6, color: 'var(--text-muted)', marginBottom: 4 }}>{label}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>{children}</div>
    </div>
  );
}

function MarkSvg({ m, n, sizes, selected, ghost }: { m: VeilMark; n: number; sizes: ReturnType<typeof penSizes>; selected: boolean; ghost: boolean }) {
  const sw = selected ? sizes.line * 1.6 : sizes.line;
  const op = ghost ? 0.7 : 1;
  const badge = (
    <g>
      <circle cx={m.x} cy={m.y} r={sizes.badge} fill={m.color} stroke={BADGE_INK} strokeWidth={Math.max(1, sizes.badge / 6)} />
      <text x={m.x} y={m.y} fill={BADGE_INK} fontSize={sizes.font} fontWeight={700} textAnchor="middle" dominantBaseline="central" fontFamily="system-ui, sans-serif">{n}</text>
    </g>
  );
  if (m.kind === 'rect') {
    return <g opacity={op}><rect x={m.x} y={m.y} width={m.w} height={m.h} fill="none" stroke={m.color} strokeWidth={sw} />{badge}</g>;
  }
  if (m.kind === 'arrow') {
    const x2 = m.x2 ?? m.x;
    const y2 = m.y2 ?? m.y;
    const [b1, b2] = arrowHead(m.x, m.y, x2, y2, sizes.head);
    return (
      <g opacity={op}>
        <line x1={m.x} y1={m.y} x2={x2} y2={y2} stroke={m.color} strokeWidth={sw} strokeLinecap="round" />
        <polygon points={`${x2},${y2} ${b1.x},${b1.y} ${b2.x},${b2.y}`} fill={m.color} />
        {badge}
      </g>
    );
  }
  if (m.kind === 'text' && m.comment.trim()) {
    const text = noteLine(m.comment);
    // The same plate as the saved picture: a box behind the text, sized by the font.
    const w = text.length * sizes.font * 0.55 + sizes.font;
    return (
      <g opacity={op}>
        <rect x={m.x + sizes.badge} y={m.y - sizes.font * 0.8} width={w} height={sizes.font * 1.6} fill={NOTE_PLATE} />
        <text x={m.x + sizes.badge + sizes.font / 2} y={m.y} fill={NOTE_INK} fontSize={sizes.font} fontWeight={600} dominantBaseline="central" fontFamily="system-ui, sans-serif">{text}</text>
        {badge}
      </g>
    );
  }
  return <g opacity={op}>{badge}</g>;
}

const dimStyle: CSSProperties = { position: 'absolute', background: DIM, pointerEvents: 'none' };

/** The docked panel: a column whose head and foot stay, whose body scrolls. */
const panelBase: CSSProperties = {
  position: 'absolute',
  zIndex: 10,
  display: 'flex',
  flexDirection: 'column',
  cursor: 'default',
  borderRadius: 12,
  border: '1px solid var(--border-active)',
  background: 'var(--widget-raised-bg)',
  boxShadow: 'var(--widget-active-shadow)',
  color: 'var(--text-primary)',
  overflow: 'hidden',
};

const hintStyle: CSSProperties = {
  position: 'absolute',
  padding: '8px 14px',
  borderRadius: 10,
  border: '1px solid var(--border-active)',
  background: 'var(--widget-raised-bg)',
  color: 'var(--text-primary)',
  fontSize: 13,
  cursor: 'default',
};

const inputStyle: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '6px 8px',
  borderRadius: 6,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-input)',
  color: 'var(--text-primary)',
  fontSize: 13,
  fontFamily: 'var(--font-family)',
};

function chipStyle(on: boolean): CSSProperties {
  return {
    padding: '3px 10px',
    borderRadius: 999,
    border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`,
    background: on ? 'var(--accent)' : 'var(--bg-input)',
    color: on ? 'var(--text-on-accent)' : 'var(--text-secondary)',
    fontSize: 12,
    cursor: 'pointer',
    maxWidth: 200,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  };
}

function toolStyle(on: boolean): CSSProperties {
  return {
    width: 30,
    height: 30,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 7,
    border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`,
    background: on ? 'var(--accent)' : 'var(--bg-input)',
    color: on ? 'var(--text-on-accent)' : 'var(--text-secondary)',
    cursor: 'pointer',
  };
}

function buttonStyle(primary: boolean): CSSProperties {
  return {
    padding: '6px 12px',
    borderRadius: 7,
    border: `1px solid ${primary ? 'var(--accent)' : 'var(--border-active)'}`,
    background: primary ? 'var(--accent)' : 'var(--bg-input)',
    color: primary ? 'var(--text-on-accent)' : 'var(--text-primary)',
    fontSize: 13,
    cursor: 'pointer',
  };
}
