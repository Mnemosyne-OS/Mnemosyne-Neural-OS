// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasOrnaments — the light chips pinned to the canvas plane: a clock, a
 * weather readout, and the user collections (timezone clocks, photo frames,
 * stickers, shortcuts). They render INSIDE the world layer, under the widgets, so they
 * live at world coordinates and travel with the pan; each is draggable and
 * remembers its spot (useOrnaments).
 *
 * The weather chip is honest about its three non-data states: no city chosen,
 * loading, and provider error — it never renders a fabricated number.
 */
import { Suspense, useState, useEffect, useMemo, useCallback, type ReactNode } from 'react';
import {
  Sun, Moon, CloudSun, CloudMoon, Cloud, CloudFog, CloudDrizzle, CloudRain,
  CloudSnow, CloudLightning, CloudOff, CalendarDays, Droplet,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import {
  useOrnaments, setOrnamentItemPosition, setOrnamentItemSize,
  setOrnamentItemRotation, setOrnamentItemLocked, setOrnamentItemTint, flipOrnamentItem,
  applyBackgroundRemoval, restoreOriginalImage,
  removeOrnamentItem, setOrnamentGeometry, setTzClockGeometry,
  setLinkGeometry, updateLinkItem,
  type OrnamentId, type ItemKind, type ImageKind, type ClockStyle, type ChipGeometry,
} from './useOrnaments';
import { ChipFrame, type ChipControls } from './OrnamentFrame';
import AnalogClock from './AnalogClock';
import { setSelectedOrnament, isInsideOrnament } from './ornamentSelection';
import TzClockOrnament from './TzClockOrnament';
import ImageOrnament from './ImageOrnament';
import LinkOrnament from './LinkOrnament';
import { linkHost } from './linkOrnamentModel';
import type { LinkDraft } from './LinkDialog';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { useBackground } from '../../../theme/useBackground';
import { ErrorBoundary } from '../../ui/ErrorBoundary';

/** The edit form mounts on a menu entry and nothing else — it stays out of the
 *  first paint, like every other gesture-only surface in the shell. */
const LinkDialog = lazyWithRetry(() => import('./LinkDialog'));

// ── Clock ────────────────────────────────────────────────────────────────────

function ClockOrnament({ x, y, style, controls }: {
  x: number; y: number; style: ClockStyle; controls: ChipControls;
}) {
  const { lang } = useI18n();
  const timeFmt = useMemo(() => new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }), [lang]);
  const dateFmt = useMemo(() => new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long' }), [lang]);

  const [timeStr, setTimeStr] = useState(() => timeFmt.format(new Date()));
  const [dateStr, setDateStr] = useState(() => dateFmt.format(new Date()));
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const tick = () => {
      const d = new Date();
      // setState with an unchanged string is a no-op render-wise, so the 1s
      // tick only repaints when the displayed minute (or day) flips. The dial
      // is the exception: its sweep hand needs every second, so it pays for a
      // render per second — and only when it is the one on screen.
      setTimeStr(prev => { const s = timeFmt.format(d); return prev === s ? prev : s; });
      setDateStr(prev => { const s = dateFmt.format(d); return prev === s ? prev : s; });
      if (style === 'analog') setNow(d);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [timeFmt, dateFmt, style]);

  return (
    <ChipFrame c={controls} x={x} y={y}>
      {style === 'analog' ? (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <AnalogClock hours={now.getHours()} minutes={now.getMinutes()} seconds={now.getSeconds()} />
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'capitalize' }}>
            {dateStr}
          </div>
        </div>
      ) : (
        <>
          <div style={{
            fontSize: 26, fontWeight: 300, lineHeight: 1.1, letterSpacing: '0.04em',
            color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums',
          }}>
            {timeStr}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3, textTransform: 'capitalize' }}>
            {dateStr}
          </div>
        </>
      )}
    </ChipFrame>
  );
}

// ── Weather ──────────────────────────────────────────────────────────────────

/** WMO weather interpretation code → icon. -1 = code missing (still valid data). */
function wmoIcon(code: number, isDay: boolean): ReactNode {
  const p = { size: 22, strokeWidth: 1.6 } as const;
  if (code === 0 || code === 1) return isDay ? <Sun {...p} /> : <Moon {...p} />;
  if (code === 2) return isDay ? <CloudSun {...p} /> : <CloudMoon {...p} />;
  if (code === 3) return <Cloud {...p} />;
  if (code === 45 || code === 48) return <CloudFog {...p} />;
  if (code >= 51 && code <= 57) return <CloudDrizzle {...p} />;
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return <CloudRain {...p} />;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return <CloudSnow {...p} />;
  if (code >= 95) return <CloudLightning {...p} />;
  return <Cloud {...p} />;
}

const WEATHER_POLL_MS = 15 * 60_000;
/** Renderer-side safety net over the IPC round-trip (rule 9). */
const WEATHER_IPC_TIMEOUT_MS = 20_000;
const FORECAST_IPC_TIMEOUT_MS = 20_000;

type WeatherView =
  | { kind: 'nocity' }
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ok'; tempC: number; weatherCode: number; isDay: boolean; city: string };

interface WeatherDayView {
  date: string;
  weatherCode: number;
  tempMaxC: number;
  tempMinC: number;
  precipitationProbability?: number;
}

type ForecastView =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ok'; days: WeatherDayView[] };

/**
 * The week strip — mounted only while the chip is expanded, so a city that is
 * never expanded never pays for a second IPC round-trip. Its own loading and
 * error states, same honesty rule as the chip itself: no fabricated day.
 */
function WeekForecast({ city }: { city: string }) {
  const { t, lang } = useI18n();
  const [state, setState] = useState<ForecastView>({ kind: 'loading' });
  const dayFmt = useMemo(() => new Intl.DateTimeFormat(lang, { weekday: 'short' }), [lang]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setState({ kind: 'loading' });
      try {
        const res = await Promise.race([
          window.mnemo.weather.getForecast(city),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('IPC_TIMEOUT')), FORECAST_IPC_TIMEOUT_MS)),
        ]);
        if (cancelled) return;
        if (res?.success && res.data && res.data.days.length > 0) {
          setState({ kind: 'ok', days: res.data.days });
        } else {
          setState({ kind: 'error' });
        }
      } catch (err) {
        if (cancelled) return;
        console.warn('[WEATHER] forecast fetch failed:', err);
        setState({ kind: 'error' });
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [city]);

  const rowStyle: React.CSSProperties = {
    display: 'flex', gap: 8, marginTop: 10, paddingTop: 10,
    borderTop: '1px solid var(--border-subtle)',
  };

  if (state.kind === 'loading') {
    return <div style={{ ...rowStyle, fontSize: 11, color: 'var(--text-muted)' }}>…</div>;
  }
  if (state.kind === 'error') {
    return (
      <div style={{ ...rowStyle, alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)' }}>
        <CloudOff size={14} strokeWidth={1.6} style={{ flexShrink: 0 }} />
        <span>{t('appearance.weatherForecastError')}</span>
      </div>
    );
  }

  return (
    <div style={rowStyle}>
      {state.days.map(day => {
        // Noon: a date-only string parsed at midnight can roll to the previous
        // day in a timezone west of UTC — noon keeps the weekday honest.
        const d = new Date(`${day.date}T12:00:00`);
        return (
          <div key={day.date} style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, minWidth: 30,
          }}>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'capitalize' }}>
              {dayFmt.format(d)}
            </span>
            <span style={{ display: 'flex', color: 'var(--text-secondary)' }}>
              {wmoIcon(day.weatherCode, true)}
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
              {Math.round(day.tempMaxC)}°
            </span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
              {Math.round(day.tempMinC)}°
            </span>
            {day.precipitationProbability !== undefined ? (
              <span
                title={t('appearance.weatherRainChance')}
                style={{ display: 'flex', alignItems: 'center', gap: 2, fontSize: 10, color: 'var(--text-muted)' }}
              >
                <Droplet size={10} strokeWidth={1.8} />
                {Math.round(day.precipitationProbability)}%
              </span>
            ) : (
              // No probability field back from the provider for this day — an
              // empty slot, never a fabricated 0%.
              <span style={{ height: 12 }} aria-hidden="true" />
            )}
          </div>
        );
      })}
    </div>
  );
}

function WeatherOrnament({ x, y, city, controls }: {
  x: number; y: number; city: string; controls: ChipControls;
}) {
  const { t } = useI18n();
  const [view, setView] = useState<WeatherView>({ kind: city ? 'loading' : 'nocity' });
  const [showWeek, setShowWeek] = useState(false);

  useEffect(() => {
    setShowWeek(false);
    if (!city) {
      setView({ kind: 'nocity' });
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const res = await Promise.race([
          window.mnemo.weather.get(city),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('IPC_TIMEOUT')), WEATHER_IPC_TIMEOUT_MS)),
        ]);
        if (cancelled) return;
        if (res?.success && res.data) {
          setView({ kind: 'ok', tempC: res.data.tempC, weatherCode: res.data.weatherCode, isDay: res.data.isDay, city: res.data.city });
        } else {
          // An unreachable provider or unknown city is an explicit non-answer —
          // the chip shows "unavailable", never a number it does not have.
          setView({ kind: 'error' });
        }
      } catch (err) {
        if (cancelled) return;
        console.warn('[WEATHER] ornament fetch failed:', err);
        setView({ kind: 'error' });
      }
    };
    setView({ kind: 'loading' });
    void load();
    const id = setInterval(() => { void load(); }, WEATHER_POLL_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, [city]);

  return (
    <ChipFrame c={controls} x={x} y={y}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {view.kind === 'ok' ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
              <span style={{ display: 'flex', color: 'var(--text-secondary)' }}>
                {wmoIcon(view.weatherCode, view.isDay)}
              </span>
              <div>
                <div style={{
                  fontSize: 22, fontWeight: 300, lineHeight: 1.1,
                  color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums',
                }}>
                  {Math.round(view.tempC)}°
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{view.city}</div>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 11, maxWidth: 190, flex: 1 }}>
              {view.kind !== 'loading' && <CloudOff size={16} strokeWidth={1.6} style={{ flexShrink: 0 }} />}
              <span>
                {view.kind === 'nocity' && t('appearance.weatherNoCity')}
                {view.kind === 'loading' && '…'}
                {view.kind === 'error' && t('appearance.weatherError')}
              </span>
            </div>
          )}
          {city && (
            <button
              type="button"
              onPointerDown={e => e.stopPropagation()}
              onClick={() => setShowWeek(v => !v)}
              aria-pressed={showWeek}
              aria-label={t('appearance.weatherWeek')}
              title={t('appearance.weatherWeek')}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                width: 22, height: 22, padding: 0, borderRadius: 6, flexShrink: 0,
                color: showWeek ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)',
                background: showWeek ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)' : 'transparent',
                border: 'none', cursor: 'pointer',
              }}
            >
              <CalendarDays size={14} strokeWidth={1.8} />
            </button>
          )}
        </div>
        {showWeek && city && <WeekForecast city={city} />}
      </div>
    </ChipFrame>
  );
}

// ── Root ─────────────────────────────────────────────────────────────────────

export default function CanvasOrnaments() {
  const { t } = useI18n();
  const { prefs, setPosition, setOn } = useOrnaments();
  // One background instance for every image on the plane, not one per sticker:
  // each instance adds two window listeners.
  const { setCustomPath, setLayerOn } = useBackground();
  /** An image of the plane becomes the board's wallpaper (the 'custom' layer). */
  const setAsWallpaper = useCallback((path: string) => {
    setCustomPath(path);
    setLayerOn('custom', true);
  }, [setCustomPath, setLayerOn]);

  // One listener for the whole family: a press anywhere that is not an ornament
  // (nor its portalled menu) drops the selection, and so does Escape. Capture
  // phase, so a widget that swallows the event still clears it.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!isInsideOrnament(e.target)) setSelectedOrnament(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedOrnament(null);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  const moveItem = useCallback((kind: ItemKind, id: string) =>
    (px: number, py: number) => setOrnamentItemPosition(kind, id, px, py), []);

  /**
   * The clock and the weather chip have no list to be removed from: closing one
   * IS turning it off, which is the same switch Settings shows. Nothing is lost
   * — its position, size and tilt stay stored for the next time it is on.
   */
  const fixedControls = useCallback((id: OrnamentId, title: string, state: ChipGeometry): ChipControls => ({
    id,
    title,
    scale: state.scale, rot: state.rot, locked: state.locked,
    onMove: (px: number, py: number) => setPosition(id, px, py),
    onRotate: (rot: number) => setOrnamentGeometry(id, { rot }),
    onScale: (scale: number) => setOrnamentGeometry(id, { scale }),
    onToggleLock: (locked: boolean) => setOrnamentGeometry(id, { locked }),
    onRemove: () => setOn(id, false),
  }), [setPosition, setOn]);
  const resizeItem = useCallback((kind: ImageKind, id: string) =>
    (w: number) => setOrnamentItemSize(kind, id, w), []);
  const rotateItem = useCallback((kind: ImageKind, id: string) =>
    (rot: number) => setOrnamentItemRotation(kind, id, rot), []);
  const lockItem = useCallback((kind: ImageKind, id: string) =>
    (locked: boolean) => setOrnamentItemLocked(kind, id, locked), []);
  const tintItem = useCallback((kind: ImageKind, id: string) =>
    (tint: string | null) => setOrnamentItemTint(kind, id, tint), []);
  const flipItem = useCallback((kind: ImageKind, id: string) =>
    (axis: 'x' | 'y') => flipOrnamentItem(kind, id, axis), []);
  const bgApplyItem = useCallback((kind: ImageKind, id: string) =>
    (newPath: string) => applyBackgroundRemoval(kind, id, newPath), []);
  const bgRestoreItem = useCallback((kind: ImageKind, id: string) =>
    () => restoreOriginalImage(kind, id), []);
  const removeItem = useCallback((kind: ImageKind, id: string) =>
    () => removeOrnamentItem(kind, id), []);

  /**
   * Which shortcut is being edited, held by ID and re-read from the store below.
   * Holding the ITEM would show a stale address to whoever reopened the dialog
   * after an edit from another window — and this store syncs across windows.
   */
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const editingLink = prefs.links.find(l => l.id === editingLinkId) ?? null;

  const submitLinkEdit = useCallback((draft: LinkDraft) => {
    if (!editingLinkId) return 'appearance.linkGone';
    // The store refuses an address that is not one, and refuses an id that no
    // longer exists (removed while the dialog was open, or on another desktop).
    return updateLinkItem(editingLinkId, draft) ? null : 'appearance.linkGone';
  }, [editingLinkId]);

  return (
    <>
      {prefs.clock.on && (
        <ClockOrnament
          x={prefs.clock.x} y={prefs.clock.y} style={prefs.clockStyle}
          controls={fixedControls('clock', t('appearance.ornamentClock'), prefs.clock)}
        />
      )}
      {prefs.weather.on && (
        <WeatherOrnament
          x={prefs.weather.x} y={prefs.weather.y}
          city={prefs.weather.city}
          controls={fixedControls('weather', t('appearance.ornamentWeather'), prefs.weather)}
        />
      )}
      {prefs.tzClocks.map(c => (
        <TzClockOrnament
          key={c.id}
          tz={c.tz} label={c.label} x={c.x} y={c.y} style={prefs.clockStyle}
          controls={{
            id: c.id,
            title: c.label || c.tz,
            scale: c.scale, rot: c.rot, locked: c.locked,
            onMove: moveItem('tzClocks', c.id),
            onRotate: rot => setTzClockGeometry(c.id, { rot }),
            onScale: scale => setTzClockGeometry(c.id, { scale }),
            onToggleLock: locked => setTzClockGeometry(c.id, { locked }),
            onRemove: () => removeOrnamentItem('tzClocks', c.id),
          }}
        />
      ))}
      {prefs.photos.map(p => (
        <ImageOrnament
          key={p.id} id={p.id} kind="photo"
          path={p.path} x={p.x} y={p.y} w={p.w} rot={p.rot} locked={p.locked} tint={p.tint}
          origPath={p.origPath}
          flipX={p.flipX} flipY={p.flipY}
          onMove={moveItem('photos', p.id)}
          onResize={resizeItem('photos', p.id)}
          onRotate={rotateItem('photos', p.id)}
          onToggleLock={lockItem('photos', p.id)}
          onTint={tintItem('photos', p.id)}
          onFlip={flipItem('photos', p.id)}
          onBgApplied={bgApplyItem('photos', p.id)}
          onBgRestore={bgRestoreItem('photos', p.id)}
          onRemove={removeItem('photos', p.id)}
          onSetWallpaper={setAsWallpaper}
        />
      ))}
      {prefs.links.map(l => (
        <LinkOrnament
          key={l.id}
          url={l.url} label={l.label} target={l.target} x={l.x} y={l.y}
          view={l.view} iconPath={l.iconPath}
          cadenceMs={l.cadenceMs} lastClickAt={l.lastClickAt}
          onEdit={() => setEditingLinkId(l.id)}
          controls={{
            id: l.id,
            // The menu header names the thing, and falls back to the host —
            // never an empty header, never a made-up name.
            title: l.label || linkHost(l.url) || l.url,
            scale: l.scale, rot: l.rot, locked: l.locked,
            onMove: moveItem('links', l.id),
            onRotate: rot => setLinkGeometry(l.id, { rot }),
            onScale: scale => setLinkGeometry(l.id, { scale }),
            onToggleLock: locked => setLinkGeometry(l.id, { locked }),
            onRemove: () => removeOrnamentItem('links', l.id),
          }}
        />
      ))}
      {editingLink && (
        <Suspense fallback={null}>
          {/* ⚠️ On failure the form is ABSENT and only the journal says why —
              the same lesser-of-two-bad-answers as a canvas layer. What it must
              never do is let a chunk that did not arrive reach App's boundary
              and replace the whole board with one crash screen. */}
          <ErrorBoundary
            fallbackLabel="LinkDialog"
            surface="canvas-ornament:link-dialog"
            wrapFallback={() => null}
          >
            <LinkDialog
              initial={{
              url: editingLink.url,
              label: editingLink.label,
              target: editingLink.target,
              iconPath: editingLink.iconPath,
              iconOrigPath: editingLink.iconOrigPath,
              cadenceMs: editingLink.cadenceMs,
            }}
              onSubmit={submitLinkEdit}
              onClose={() => setEditingLinkId(null)}
            />
          </ErrorBoundary>
        </Suspense>
      )}
      {prefs.stickers.map(s => (
        <ImageOrnament
          key={s.id} id={s.id} kind="sticker"
          path={s.path} x={s.x} y={s.y} w={s.w} rot={s.rot} locked={s.locked} tint={s.tint}
          origPath={s.origPath}
          flipX={s.flipX} flipY={s.flipY}
          onMove={moveItem('stickers', s.id)}
          onResize={resizeItem('stickers', s.id)}
          onRotate={rotateItem('stickers', s.id)}
          onToggleLock={lockItem('stickers', s.id)}
          onTint={tintItem('stickers', s.id)}
          onFlip={flipItem('stickers', s.id)}
          onBgApplied={bgApplyItem('stickers', s.id)}
          onBgRestore={bgRestoreItem('stickers', s.id)}
          onRemove={removeItem('stickers', s.id)}
          onSetWallpaper={setAsWallpaper}
        />
      ))}
    </>
  );
}
