// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageOrnament — a user image pinned to the canvas plane, in two skins:
 *  - 'photo': a framed print (polaroid-style card around the picture);
 *  - 'sticker': the bare image, no chrome — a PNG with transparency reads as a
 *    real sticker on the plane.
 *
 * Only the file PATH is persisted; pixels are read here through the sticker
 * image reader (CSP forbids file://, data: is allowed). That channel — not the
 * home-fenced dialog:readFile — is what lets a sticker library live on another
 * drive. Three honest states: loading, error (file gone/unreadable — shown
 * explicitly, never an empty hole), and the image.
 *
 * Everything you can DO to it — select, drag, rotate, resize, freeze, remove,
 * and the right-click menu — belongs to OrnamentFrame, shared with the clocks
 * and the weather chip. What stays here is what is specific to pixels: reading
 * them, and repainting them in a tint.
 *
 * A tint REPAINTS the image into a canvas — every opaque pixel becomes the
 * chosen colour, the alpha is kept. It is done on real pixels rather than with
 * a CSS mask on purpose: a mask that fails to load leaves no trace to debug and
 * paints nothing (measured on a real sticker, 2026-08-24), while this path
 * either produces an image or logs why it could not.
 */
import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { ImageOff, Loader2, X, Wallpaper, FolderOpen } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import OrnamentFrame from './OrnamentFrame';
import { menuItemStyle } from '../../ui/ContextMenuShell';
import { ITEM_MIN_W, ITEM_MAX_W } from './useOrnaments';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

/** Renderer-side safety net over the IPC round-trip (rule 9). */
const READ_IPC_TIMEOUT_MS = 15_000;

/** Background removal holds its promise through the FIRST use, which pays a
 *  one-time engine preparation (pip + a 224 MB model, progress on the activity
 *  bus) before the matte itself — a 15 s race would kill a healthy first run. */
const RMBG_IPC_TIMEOUT_MS = 10 * 60_000;
/** A HEALTHY run emits theia:progress at least once a second (the creep) and
 *  a cache hit resolves in milliseconds. An invoke that stays silent this
 *  long is LOST (a dev-reload ate the bridge, field 2026-08-26 — the chip
 *  ticked forever on a call the main had answered in 6 ms) — fail honestly
 *  and let the human re-click into the cache. */
const RMBG_SILENCE_MS = 45_000;
/** How long the failure chip stays before the ornament returns to normal. */
const RMBG_ERROR_MS = 7_000;

/**
 * The sentence each failure gets. Missing on purpose for 'failed': that one
 * names the OPERATION ("background removal failed" vs "edit failed"), so it is
 * resolved at the call site.
 */
const ERROR_KEY: Partial<Record<'engine' | 'blocked' | 'failed', string>> = {
  engine: 'appearance.ornamentBgEngineRequired',
  blocked: 'theia.spawnBlocked',
};

/** Still rasters only — mirrors the handler's allowlist, so the menu can say
 *  WHY an animated or vector sticker is not eligible instead of failing it. */
const RMBG_ELIGIBLE_RE = /\.(png|jpe?g|webp|bmp)$/i;

type ImgView = { kind: 'loading' } | { kind: 'error' } | { kind: 'ok'; url: string };

/** The polaroid card, or nothing at all for a bare sticker. */
function PhotoSkin({ on, children }: { on: boolean; children: ReactNode }) {
  if (!on) return <>{children}</>;
  return (
    <div style={{
      padding: '10px 10px 24px',
      background: 'var(--bg-panel)',
      border: '1px solid var(--border-subtle)',
      borderRadius: 6,
      boxShadow: 'var(--shadow-widget)',
    }}>
      {children}
    </div>
  );
}

function basename(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() || p;
}

/** The four matte-driven ops, and the call each one makes. */
export type MatteOp = 'rmbg' | 'crop' | 'blur' | 'outline';

/** What the chip says WHILE each one runs. */
const MATTE_BUSY_KEY: Record<MatteOp, string> = {
  rmbg: 'appearance.ornamentRemoveBgBusy',
  crop: 'appearance.ornamentCropBusy',
  blur: 'appearance.ornamentBlurBusy',
  outline: 'appearance.ornamentOutlineBusy',
};

const MATTE_CALL: Record<MatteOp, (p: string) => Promise<{ success: boolean; error?: string; data?: { path: string } }>> = {
  rmbg: (p) => window.mnemo.theia.removeBackground(p),
  crop: (p) => window.mnemo.theia.cropSubject(p),
  blur: (p) => window.mnemo.theia.blurBackground(p),
  outline: (p) => window.mnemo.theia.outlineSticker(p),
};

export default function ImageOrnament({
  id, kind, path, x, y, w, rot, locked, tint, origPath, flipX, flipY,
  onMove, onResize, onRotate, onToggleLock, onTint, onFlip, onBgApplied, onBgRestore, onRemove, onSetWallpaper,
}: {
  id: string;
  kind: 'photo' | 'sticker';
  path: string;
  x: number;
  y: number;
  w: number;
  rot: number;
  locked: boolean;
  tint: string | null;
  /** The pre-removal file, when a background removal repointed `path`. */
  origPath: string | null;
  /** Mirrored across the vertical / horizontal axis. */
  flipX: boolean;
  flipY: boolean;
  onMove: (x: number, y: number) => void;
  onResize: (w: number) => void;
  onRotate: (rot: number) => void;
  onToggleLock: (locked: boolean) => void;
  onTint: (tint: string | null) => void;
  onFlip: (axis: 'x' | 'y') => void;
  /** Adopt the cut PNG the engine wrote (store repoint — file already on disk). */
  onBgApplied: (newPath: string) => void;
  onBgRestore: () => void;
  onRemove: () => void;
  /** Make this image the board's wallpaper. Absent: the entry is not offered. */
  onSetWallpaper?: (path: string) => void;
}) {
  const { t } = useI18n();
  const [view, setView] = useState<ImgView>({ kind: 'loading' });
  /** The recoloured copy of the image, or null when there is no tint (or when
   *  the recolour could not run — the untinted image is then shown as-is). */
  const [tinted, setTinted] = useState<string | null>(null);
  /** Background removal in flight / its explicit failure (two honest states —
   *  the third, success, IS the repointed image). */
  const [bgBusy, setBgBusy] = useState(false);
  /**
   * WHICH op is running. Without it every edit announced itself as a
   * background removal — the chip, the failure line, all of it — and a crop
   * that worked perfectly read as "it launched a background removal again"
   * (field 2026-08-27). A label that names the wrong operation is a lie the
   * user has no way to check.
   */
  const [bgOp, setBgOp] = useState<MatteOp>('rmbg');
  /**
   * 'blocked' is its OWN state, never folded into 'failed': the engine is
   * installed and the operating system refused to launch it (field 2026-08-31,
   * a Windows tester whose every matte died on `spawn UNKNOWN`). "Background
   * removal failed" sends that person to try again forever; the antivirus and
   * the reinstall are the only two things that can help them.
   */
  const [bgError, setBgError] = useState<'engine' | 'blocked' | 'failed' | null>(null);
  /** Live percentage of the main-side job — REAL during the first-use
   *  preparation (pip + model download), from theia:progress. null until the
   *  first event lands, and null again once the matte starts: the matte has
   *  no measurable progress, and a creeping fake percent parked at its cap
   *  reads as "stuck" (field 2026-08-26, twice in one evening). */
  const [bgPct, setBgPct] = useState<number | null>(null);
  /** A refusal from "Show on disk" (path outside the allowed folders, file
   *  gone, extension the OS door refuses), said on the pixels like a matte
   *  failure, then cleared. */
  const [diskNote, setDiskNote] = useState<string | null>(null);
  const diskNoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The quality actually SERVING this matte, from the progress events — the
   *  ≤768 px routing may differ from the Settings pick, and doing it silently
   *  read as « j'ai mis high et c'est le light » (field 2026-08-27). */
  const [bgModel, setBgModel] = useState<'lite' | 'hq' | null>(null);
  /** Seconds since the click — the matte's honest instrument: a ticking clock
   *  never lies and never stalls. */
  const [bgElapsed, setBgElapsed] = useState(0);
  const aliveRef = useRef(true);
  const bgErrorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Last sign of life from the main-side job — fed by theia:progress, read
   *  by the silence watchdog in startRemoveBg. */
  const bgSignalRef = useRef(0);
  /** Cancel generation: bumping it makes the in-flight run's outcome a no-op.
   *  The engine still finishes and caches — a re-click adopts instantly. */
  const bgRunRef = useRef(0);
  /** Stable mirrors of the reactive props, so the clock/subscription effect
   *  depends on bgBusy ALONE — with the callbacks in its deps, every canvas
   *  re-render restarted the effect and REBOOTED the ticking clock
   *  (field 2026-08-26: « le compteur reboot »). */
  const pathRef = useRef(path);
  const onBgAppliedRef = useRef(onBgApplied);
  useEffect(() => { pathRef.current = path; onBgAppliedRef.current = onBgApplied; }, [path, onBgApplied]);

  // 🪤 Re-armed on every run, not only initialised at the first: React tears an
  // effect down and builds it back when it hides and reveals a subtree, and a
  // ref left at `false` makes every later result be dropped in silence — here
  // that is a matte whose spinner never clears. See aliveRefDrift.test.ts.
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (bgErrorTimer.current) clearTimeout(bgErrorTimer.current);
      if (diskNoteTimer.current) clearTimeout(diskNoteTimer.current);
    };
  }, []);

  // While a removal is in flight, follow the main-side job stream and tick the
  // clock so the chip MOVES for the whole duration. Cleanup returned (rule 10).
  useEffect(() => {
    if (!bgBusy) {
      setBgPct(null);
      setBgElapsed(0);
      setBgModel(null);
      return;
    }
    const t0 = Date.now();
    const tick = setInterval(() => setBgElapsed(Math.floor((Date.now() - t0) / 1000)), 1000);
    const off = window.mnemo.theia.onProgress((p) => {
      if (p.kind !== 'rmbg') return;
      if (p.done) {
        // Result push (belt over the invoke's REPLY, which proved lossy in a
        // dev-worn window — mattes done in 16.6 s, chips ticking for minutes):
        // adopt the cut when the event names OUR source. The invoke resolving
        // later too is idempotent — same path, origPath already remembered.
        if (p.src === pathRef.current && typeof p.path === 'string' && p.path) {
          console.info('[ORNAMENT] rmbg adopted via progress push:', p.path);
          onBgAppliedRef.current(p.path);
          setBgBusy(false);
        }
        return;
      }
      if (typeof p.pct !== 'number') return;
      bgSignalRef.current = Date.now();
      if (p.model === 'lite' || p.model === 'hq') setBgModel(p.model);
      // The prep stages report real percentages; 'matte' is the creep — show
      // the clock instead of a number that stalls at its cap.
      setBgPct(p.stage === 'matte' ? null : p.pct);
    });
    return () => { clearInterval(tick); off(); };
  }, [bgBusy]);

  /** Stop WAITING — the human's way out of any stuck-looking chip. The engine
   *  still finishes its matte in the background and caches the file, so the
   *  next click adopts it instantly; only the wait is discarded. */
  const cancelBg = useCallback(() => {
    bgRunRef.current++;
    setBgBusy(false);
    setBgPct(null);
    console.info('[ORNAMENT] rmbg wait cancelled by the user');
  }, []);

  /**
   * Starts one matte-driven edit. `rmbg` cuts the background out; the other
   * three are the free editing tier (doc 88) — they spend the SAME matte and
   * generate nothing, every pixel of the result comes from this file.
   *
   * One starter for all four, because everything hard here belongs to all of
   * them: the silence watchdog (an invoke that never resolves and never
   * reports), the absolute cap, the cancel generation, and the fact that the
   * main side answers on theia:progress as well as through the reply.
   */
  const startMatteOp = useCallback((op: MatteOp) => {
    if (bgBusy) return;
    setBgOp(op);
    const runId = ++bgRunRef.current;
    const live = () => aliveRef.current && bgRunRef.current === runId;
    setBgBusy(true);
    setBgError(null);
    const fail = (why: 'engine' | 'blocked' | 'failed') => {
      setBgError(why);
      if (bgErrorTimer.current) clearTimeout(bgErrorTimer.current);
      bgErrorTimer.current = setTimeout(() => {
        if (aliveRef.current) setBgError(null);
      }, RMBG_ERROR_MS);
    };
    const run = async () => {
      // Two rejections guard the await: the silence watchdog (no progress
      // event AND no resolution — the invoke is lost) and the absolute cap.
      const t0 = Date.now();
      bgSignalRef.current = t0;
      let watchdog: ReturnType<typeof setInterval> | null = null;
      console.info(`[ORNAMENT] ${op} invoke:`, path);
      try {
        const res = await Promise.race([
          MATTE_CALL[op](path),
          new Promise<never>((_, reject) => {
            watchdog = setInterval(() => {
              if (Date.now() - bgSignalRef.current > RMBG_SILENCE_MS) reject(new Error('RMBG_SILENT'));
              if (Date.now() - t0 > RMBG_IPC_TIMEOUT_MS) reject(new Error('IPC_TIMEOUT'));
            }, 5_000);
          }),
        ]);
        if (!live()) return;
        console.info(`[ORNAMENT] ${op} resolved:`, res?.success, res?.error ?? res?.data?.path);
        if (res?.success && res.data?.path) {
          onBgApplied(res.data.path);
          return;
        }
        console.warn(`[ORNAMENT] ${op} refused:`, path, res?.error);
        const code = res?.error ?? '';
        fail(code === 'THEIA_ENGINE_REQUIRED' ? 'engine'
          : code.startsWith('SPAWN_BLOCKED') ? 'blocked'
          : 'failed');
      } catch (err) {
        if (!live()) return;
        console.warn(`[ORNAMENT] ${op} failed:`, path, err);
        fail('failed');
      } finally {
        if (watchdog) clearInterval(watchdog);
        if (live()) setBgBusy(false);
      }
    };
    void run();
  }, [bgBusy, path, onBgApplied]);

  const startRemoveBg = useCallback(() => startMatteOp('rmbg'), [startMatteOp]);

  /**
   * Shows the file in the system's file manager, selected, so the person can
   * use it outside the app (their computer's own wallpaper, a mail). Goes
   * through the same door as everywhere else (`dialog:openInOS`), which
   * REVEALS and never opens: the path is checked by main.
   */
  const revealOnDisk = useCallback(() => {
    const say = (key: string) => {
      if (!aliveRef.current) return;
      setDiskNote(t(key));
      if (diskNoteTimer.current) clearTimeout(diskNoteTimer.current);
      diskNoteTimer.current = setTimeout(() => {
        if (aliveRef.current) setDiskNote(null);
      }, RMBG_ERROR_MS);
    };
    void withDeadlineCode(window.mnemo.dialog.openInOS(path), 'IPC_TIMEOUT', READ_IPC_TIMEOUT_MS).then(res => {
      if (!res?.success) {
        console.warn('[ORNAMENT] show on disk refused:', path, res?.error);
        say('appearance.ornamentShowOnDiskFailed');
      }
    }).catch(err => {
      console.warn('[ORNAMENT] show on disk failed:', path, err);
      say('appearance.ornamentShowOnDiskFailed');
    });
  }, [path, t]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await withDeadlineCode(window.mnemo.stickers.imageData(path), 'IPC_TIMEOUT', READ_IPC_TIMEOUT_MS);
        if (cancelled) return;
        if (res?.success && res.data) setView({ kind: 'ok', url: res.data });
        else setView({ kind: 'error' });
      } catch (err) {
        if (cancelled) return;
        console.warn('[ORNAMENT] image read failed:', path, err);
        setView({ kind: 'error' });
      }
    };
    setView({ kind: 'loading' });
    void load();
    return () => { cancelled = true; };
  }, [path]);

  /**
   * Repaint the image in the tint colour: draw it, then flood the colour with
   * `source-in`, which keeps exactly the alpha the file had. An animated GIF
   * freezes on its first frame — a tinted animation is not a thing a canvas can
   * make — and anything that cannot be drawn (no 2D context, a vector without
   * intrinsic size) falls back to the REAL image with a warning: a sticker must
   * never silently vanish because a colour could not be computed.
   */
  useEffect(() => {
    if (!tint || view.kind !== 'ok') {
      setTinted(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      try {
        const iw = img.naturalWidth;
        const ih = img.naturalHeight;
        if (!iw || !ih) throw new Error('NO_INTRINSIC_SIZE');
        const canvas = document.createElement('canvas');
        canvas.width = iw;
        canvas.height = ih;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('NO_2D_CONTEXT');
        ctx.drawImage(img, 0, 0);
        ctx.globalCompositeOperation = 'source-in';
        ctx.fillStyle = tint;
        ctx.fillRect(0, 0, iw, ih);
        setTinted(canvas.toDataURL('image/png'));
      } catch (err) {
        console.warn('[ORNAMENT] tint could not be painted, showing the original:', path, err);
        setTinted(null);
      }
    };
    img.onerror = () => {
      if (cancelled) return;
      console.warn('[ORNAMENT] tint source failed to decode, showing the original:', path);
      setTinted(null);
    };
    img.src = view.url;
    return () => { cancelled = true; };
  }, [tint, view, path]);

  // Both the chip and its tooltip say it: the chip is one nowrap line and
  // ellipsizes, so the sentence that names the fix is readable on hover.
  const bgErrorText = bgError
    ? t(ERROR_KEY[bgError] ?? (bgOp === 'rmbg' ? 'appearance.ornamentBgFailed' : 'appearance.ornamentEditFailed'))
    : diskNote;

  return (
    <OrnamentFrame
      id={id}
      x={x} y={y} rot={rot} locked={locked}
      title={basename(path)}
      sizing={{ mode: 'width', value: w, min: ITEM_MIN_W, max: ITEM_MAX_W, onChange: onResize }}
      tint={{ value: tint, onChange: onTint }}
      flip={{ x: flipX, y: flipY, onToggle: onFlip }}
      bg={{
        eligible: RMBG_ELIGIBLE_RE.test(path),
        busy: bgBusy,
        hasOriginal: origPath !== null,
        onRemove: startRemoveBg,
        onRestore: onBgRestore,
        onEdit: startMatteOp,
      }}
      onMove={onMove}
      onRotate={onRotate}
      onToggleLock={onToggleLock}
      onRemove={onRemove}
      menuExtra={close => (
        <>
          {onSetWallpaper && (
            <button role="menuitem" onClick={() => { close(); onSetWallpaper(path); }} style={menuItemStyle}>
              <Wallpaper size={13} strokeWidth={1.8} />
              {t('appearance.ornamentSetWallpaper')}
            </button>
          )}
          <button role="menuitem" onClick={() => { close(); revealOnDisk(); }} style={menuItemStyle}>
            <FolderOpen size={13} strokeWidth={1.8} />
            {t('appearance.ornamentShowOnDisk')}
          </button>
        </>
      )}
    >
      {liveW => (view.kind === 'ok' ? (
        // One element, tinted or not: whatever happens to the recolour, what
        // hangs on the plane is an <img> with a src that decoded. The photo
        // skin wraps it in its print card — a card is a box around the picture,
        // not padding on the picture itself (a padded <img> rounds its FRAME).
        <PhotoSkin on={kind === 'photo'}>
          <div style={{ position: 'relative' }}>
            <img
              src={tinted ?? view.url}
              alt=""
              draggable={false}
              style={{
                display: 'block', width: liveW, height: 'auto',
                borderRadius: kind === 'photo' ? 3 : 0,
                // The mirror rides the PIXELS, not the frame: flipping the box
                // would flip the rotate and resize handles with it, and a
                // resize handle that grows the item when you drag it left is
                // not a mirrored sticker, it is a broken one. Same reason the
                // busy chip below stays readable — it is a sibling, not a child.
                transform: flipX || flipY ? `scale(${flipX ? -1 : 1}, ${flipY ? -1 : 1})` : undefined,
                // The matte is being computed on THIS image: say so on the
                // pixels themselves — there is no toast system to say it for us.
                opacity: bgBusy ? 0.55 : 1,
                transition: 'opacity 160ms ease',
              }}
            />
            {(bgBusy || bgErrorText) && (
              <div
                role={bgBusy ? 'button' : undefined}
                title={bgBusy ? t('appearance.ornamentBgCancel') : (bgErrorText ?? undefined)}
                onPointerDown={e => e.stopPropagation()}
                onClick={bgBusy ? cancelBg : undefined}
                style={{
                  position: 'absolute', left: '50%', bottom: 6, transform: 'translateX(-50%)',
                  maxWidth: Math.max(liveW - 8, 40), padding: '3px 8px', borderRadius: 8,
                  fontSize: 10, lineHeight: 1.3, textAlign: 'center', whiteSpace: 'nowrap',
                  overflow: 'hidden', textOverflow: 'ellipsis',
                  color: 'var(--text-secondary)',
                  background: 'var(--bg-panel)',
                  border: '1px solid var(--border-subtle)',
                  boxShadow: 'var(--shadow-widget)',
                  // The busy chip is the human's way OUT: click cancels the
                  // wait (the engine finishes and caches in the background).
                  pointerEvents: bgBusy ? 'auto' : 'none',
                  cursor: bgBusy ? 'pointer' : 'default',
                }}
              >
                {bgBusy ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Loader2 size={11} strokeWidth={2} className="mnemo-spin" style={{ flexShrink: 0 }} />
                    {t(MATTE_BUSY_KEY[bgOp])}
                    {bgModel !== null && (
                      <span style={{ color: 'var(--text-muted)' }}>
                        ({t(bgModel === 'hq' ? 'theia.rmbg.hq' : 'theia.rmbg.lite')})
                      </span>
                    )}
                    <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {bgPct !== null
                        ? `${bgPct} %`
                        : `${Math.floor(bgElapsed / 60)}:${String(bgElapsed % 60).padStart(2, '0')}`}
                    </span>
                    <X size={11} strokeWidth={2} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
                  </span>
                ) : (
                  bgErrorText
                )}
              </div>
            )}
          </div>
        </PhotoSkin>
      ) : (
        <div style={{
          width: liveW, height: Math.round(liveW * 0.72),
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          color: 'var(--text-muted)', fontSize: 11,
          background: 'var(--bg-surface)',
          border: '1px dashed var(--border-subtle)', borderRadius: 6,
        }}>
          {view.kind === 'error' ? (
            <>
              <ImageOff size={16} strokeWidth={1.6} style={{ flexShrink: 0 }} />
              <span>{t('appearance.imageError')}</span>
            </>
          ) : '…'}
        </div>
      ))}
    </OrnamentFrame>
  );
}
