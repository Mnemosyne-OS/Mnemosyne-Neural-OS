// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubFar — the Hub as a launcher, once the board is too far away to shop.
 *
 * The store is a place you go to BROWSE: filters, categories, ratings, a hero
 * banner, descriptions. None of that survives distance, and none of it is what
 * you want from three thousand pixels away anyway — from there the Hub is the
 * one thing the detailed view buries under everything else: a row of icons for
 * the cartridges you actually have, one click from running.
 *
 * So the far view drops the store entirely and keeps only what is YOURS:
 * favorites first, then installed apps, Memory Packs, and the dev cartridges
 * you linked last — not everyone is a developer. Pills filter those shelves
 * (see launcherFilter). Nothing you could merely buy — an icon you cannot
 * launch is a decoy at this size.
 *
 * A running cartridge wears a dot. That is the other thing you cannot see from
 * far away today: whether the thing is already open somewhere.
 */
import { useState, useEffect, useRef, useMemo } from 'react';
import type { AppItem } from './appCatalog';
import { farIconScale } from '../../../lib/canvasLod';
import { useRailTooltip } from '../../shell/nav/Tooltip';
import {
  launcherShelves, filterCounts, offeredFilters, shelvesFor, parseLauncherFilter,
  type LauncherFilter, type ShelfKey,
} from './launcherFilter';

/**
 * The manual sizes, as multipliers on top of the automatic compensation. The
 * human's own choice, because only they know whether they want to SEE the
 * icons from where they sit or COUNT them at a glance.
 */
const ICON_STEPS = [0.8, 1, 1.3, 1.7, 2.2] as const;
const DEFAULT_STEP = 1;
const STEP_KEY = 'mnemohub.launcherIconStep';
const FILTER_KEY = 'mnemohub.launcherFilter';

/** Reads the remembered filter — a denied localStorage falls back to « all ». */
function loadFilter(): LauncherFilter {
  try {
    return parseLauncherFilter(localStorage.getItem(FILTER_KEY));
  } catch {
    // A denied localStorage is not a reason to lose the launcher.
    return 'all';
  }
}

const SHELF_LABEL: Record<ShelfKey, string> = {
  favorites: 'hub.favorites',
  apps: 'hub.filter.installed',
  memory: 'hub.far.filterMemory',
  dev: 'hub.devapps.title',
};

/** What each pill shows, said in its bubble. */
const FILTER_TIP: Record<LauncherFilter, string> = {
  all: 'hub.far.tipAll',
  favorites: 'hub.far.tipFavorites',
  memory: 'hub.far.tipMemory',
  dev: 'hub.far.tipDev',
};

/**
 * The house bubble (the rail's), not the OS `title`: slow, unstyled, and from
 * far away the one place the name of a small control can be read.
 */
interface Tip {
  show: (e: React.MouseEvent, label: string) => void;
  hide: () => void;
}

const FILTER_LABEL: Record<LauncherFilter, string> = {
  all: 'hub.filter.all',
  favorites: 'hub.favorites',
  memory: 'hub.far.filterMemory',
  dev: 'hub.far.filterDev',
};

/** Reads the remembered step, clamped — a stale or corrupt value must not blank the grid. */
function loadStep(): number {
  try {
    const raw = localStorage.getItem(STEP_KEY);
    if (raw === null) return DEFAULT_STEP;
    const n = parseInt(raw, 10);
    return Number.isInteger(n) && n >= 0 && n < ICON_STEPS.length ? n : DEFAULT_STEP;
  } catch {
    // A denied localStorage is not a reason to lose the launcher.
    return DEFAULT_STEP;
  }
}

interface MnemohubFarProps {
  /** Linked dev cartridges — the creator's own workbench, first in the grid. */
  devApps: AppItem[];
  /** Installed store cartridges. */
  installedApps: AppItem[];
  /** Ids currently running, in a window or on the canvas. */
  runningIds: Set<string>;
  /** The person's favorites (the store's ☆), shown first and filterable. */
  favorites: ReadonlySet<string>;
  /** The catalog is still loading: an empty grid would claim "you have none". */
  loading: boolean;
  /** Committed canvas zoom — the icons are compensated against it. */
  zoom: number;
  onOpen: (app: AppItem) => void;
  t: (key: string) => string;
}

export default function MnemohubFar({
  devApps, installedApps, runningIds, favorites, loading, zoom, onOpen, t,
}: MnemohubFarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  // Vertical axis: the pills and tiles sit in rows, so a sideways bubble would
  // cover the next one (Tooltip.tsx, 'auto-y').
  const { show, hide, node: tipNode } = useRailTooltip('auto-y');
  const tip: Tip = { show, hide };
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const [step, setStep] = useState(loadStep);
  useEffect(() => {
    try {
      localStorage.setItem(STEP_KEY, String(step));
    } catch (err) {
      // The size still applies for this session; only the memory of it is lost.
      console.error('[MnemoHub] Could not persist the launcher icon size:', err);
    }
  }, [step]);

  const [filter, setFilter] = useState<LauncherFilter>(loadFilter);
  useEffect(() => {
    try {
      localStorage.setItem(FILTER_KEY, filter);
    } catch (err) {
      // The filter still applies for this session; only the memory of it is lost.
      console.error('[MnemoHub] Could not persist the launcher filter:', err);
    }
  }, [filter]);

  const { counts, offered, shown } = useMemo(() => {
    const shelves = launcherShelves(devApps, installedApps, favorites);
    const c = filterCounts(shelves);
    const o = offeredFilters(c);
    return { counts: c, offered: o, shown: shelvesFor(filter, shelves, o) };
  }, [devApps, installedApps, favorites, filter]);
  // The pill drawn as pressed is the filter actually in force, never a stale one.
  const active: LauncherFilter = offered.includes(filter) ? filter : 'all';

  // Three things decide a tile's size, in this order:
  //   1. the panel — the Hub is resizable, and the same grid has to work in a
  //      360px column and in a maximized window;
  //   2. the distance — below 50% the canvas shrinks everything, so the tile
  //      grows in WORLD units to hold its apparent size (field: fine at 50%,
  //      unidentifiable under it);
  //   3. the human, who overrides both with +/-.
  const auto = farIconScale(zoom);
  const base = Math.max(56, Math.min(150, (box.w || 520) / 5));
  // Never wider than half the panel: two columns is the least a grid can be
  // before it stops being one.
  // `?? 1` and not an assertion: a step out of range is a corrupt preference,
  // and the launcher renders at its natural size rather than not at all.
  const manual = ICON_STEPS[step] ?? 1;
  const tile = Math.min(base * auto * manual, Math.max(56, (box.w || 520) * 0.45));
  // The name needs a little more width than the icon, and nothing more: every
  // pixel past that is air between two icons.
  const cell = tile * 0.98;
  const total = devApps.length + installedApps.length;

  return (
    <div ref={rootRef} style={rootStyle}>
      {tipNode}
      {loading && total === 0 ? (
        // Never "you have no cartridges" while we are still finding out.
        <div style={{ ...noteStyle, fontSize: Math.max(11, tile * 0.16) }}>{t('hub.loading')}</div>
      ) : total === 0 ? (
        <div style={{ ...noteStyle, fontSize: Math.max(11, tile * 0.16) }}>{t('hub.myApps.empty')}</div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <FilterPills
              offered={offered}
              active={active}
              counts={counts}
              tile={tile}
              onChange={setFilter}
              tip={tip}
              t={t}
            />
            <SizeControl
              step={step}
              tile={tile}
              onChange={(next) => setStep(next)}
              tip={tip}
              t={t}
            />
          </div>
          {shown.map(shelf => shelf.apps.length > 0 ? (
            <Section
              key={shelf.key}
              label={t(SHELF_LABEL[shelf.key])}
              apps={shelf.apps}
              tile={tile}
              cell={cell}
              runningIds={runningIds}
              onOpen={onOpen}
              tip={tip}
              t={t}
            />
          ) : (
            // Only the favorites pill lands here: say how to fill it.
            <div key={shelf.key} style={{ ...noteStyle, fontSize: Math.max(11, tile * 0.16) }}>
              {t('hub.far.favoritesEmpty')}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

/**
 * The manual size lever. It rides the same `tile` as the icons it sizes, so it
 * never becomes the one thing on the panel you cannot click from where you are
 * standing — a control for a distance problem has to survive the distance.
 */
/**
 * The filter pills. Same rule as the size lever: they ride `tile`, so they stay
 * clickable from the distance the launcher exists for.
 */
function FilterPills({ offered, active, counts, tile, onChange, tip, t }: {
  offered: readonly LauncherFilter[];
  active: LauncherFilter;
  counts: Record<LauncherFilter, number>;
  tile: number;
  onChange: (filter: LauncherFilter) => void;
  tip: Tip;
  t: (key: string) => string;
}) {
  const h = Math.max(20, Math.min(tile * 0.24, 64));
  return (
    <div role="group" aria-label={t('hub.far.filterGroup')} style={{ display: 'flex', flexWrap: 'wrap', gap: h * 0.2, flex: 1, minWidth: 0 }}>
      {offered.map(f => {
        const on = f === active;
        return (
          <button
            key={f}
            type="button"
            aria-pressed={on}
            data-filter={f}
            onClick={() => { tip.hide(); onChange(f); }}
            onMouseEnter={(e) => tip.show(e, t(FILTER_TIP[f]))}
            onMouseLeave={tip.hide}
            style={{
              height: h,
              padding: `0 ${h * 0.4}px`,
              borderRadius: h / 2,
              display: 'flex', alignItems: 'center', gap: h * 0.2,
              // Same tokens as the store's own pills (hubPillStyle).
              background: on ? 'var(--active-bg)' : 'transparent',
              border: `1px solid ${on ? 'var(--active-border)' : 'var(--border-subtle)'}`,
              color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontSize: h * 0.45, lineHeight: 1, whiteSpace: 'nowrap',
              cursor: 'pointer', outline: 'none',
            }}
          >
            {t(FILTER_LABEL[f])}
            <span style={{ color: 'var(--text-muted)' }}>{counts[f]}</span>
          </button>
        );
      })}
    </div>
  );
}

function SizeControl({ step, tile, onChange, tip, t }: {
  step: number;
  tile: number;
  onChange: (step: number) => void;
  tip: Tip;
  t: (key: string) => string;
}) {
  const btn = Math.max(20, Math.min(tile * 0.24, 64));
  const style = (enabled: boolean): React.CSSProperties => ({
    width: btn, height: btn,
    borderRadius: btn * 0.28,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'transparent',
    border: '1px solid var(--border-subtle)',
    color: enabled ? 'var(--text-secondary)' : 'var(--text-muted)',
    fontSize: btn * 0.5, lineHeight: 1,
    cursor: enabled ? 'pointer' : 'default',
    opacity: enabled ? 1 : 0.4,
    outline: 'none', padding: 0,
  });
  return (
    <div style={{ display: 'flex', gap: btn * 0.2, marginLeft: 'auto', flexShrink: 0 }}>
      <button
        type="button"
        onClick={() => onChange(step - 1)}
        disabled={step === 0}
        onMouseEnter={(e) => tip.show(e, t('hub.far.iconSmaller'))}
        onMouseLeave={tip.hide}
        aria-label={t('hub.far.iconSmaller')}
        style={style(step > 0)}
      >
        −
      </button>
      <button
        type="button"
        onClick={() => onChange(step + 1)}
        disabled={step === ICON_STEPS.length - 1}
        onMouseEnter={(e) => tip.show(e, t('hub.far.iconBigger'))}
        onMouseLeave={tip.hide}
        aria-label={t('hub.far.iconBigger')}
        style={style(step < ICON_STEPS.length - 1)}
      >
        +
      </button>
    </div>
  );
}

function Section({ label, apps, tile, cell, runningIds, onOpen, tip, t }: {
  label: string;
  apps: AppItem[];
  tile: number;
  /** Column width: the icon plus just enough room for its name. */
  cell: number;
  runningIds: Set<string>;
  onOpen: (app: AppItem) => void;
  tip: Tip;
  t: (key: string) => string;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: tile * 0.05 }}>
      <div style={{
        fontSize: Math.max(9, tile * 0.13),
        fontWeight: 600,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: 'var(--text-muted)',
      }}>
        {label}
      </div>
      {/* Fixed cells, NOT `1fr`. With stretched columns every pixel left over
          at the end of a row is dredged back into the cells, so three big icons
          in a 570px panel sat in 190px cells with 80px of air between them —
          the launcher read as a spreadsheet. A cell barely wider than the icon
          packs them like a pad and lets a fourth column appear instead. */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: `repeat(auto-fill, ${cell}px)`,
        justifyContent: 'start',
        gap: tile * 0.07,
      }}>
        {apps.map((app) => (
          <AppTile
            key={app.id}
            app={app}
            tile={tile}
            running={runningIds.has(app.id)}
            onOpen={onOpen}
            tip={tip}
            t={t}
          />
        ))}
      </div>
    </div>
  );
}

function AppTile({ app, tile, running, onOpen, tip, t }: {
  app: AppItem;
  tile: number;
  running: boolean;
  onOpen: (app: AppItem) => void;
  tip: Tip;
  t: (key: string) => string;
}) {
  const glyph = tile * 0.46;
  return (
    <button
      type="button"
      onClick={() => { tip.hide(); onOpen(app); }}
      onMouseEnter={(e) => tip.show(e, `${app.displayName} · ${t(running ? 'hub.far.tipRunning' : 'hub.launchApp')}`)}
      onMouseLeave={tip.hide}
      // The running state is on the button, not only in a colour: a dot is not
      // readable by anything but an eye.
      data-running={running ? 'true' : 'false'}
      aria-label={`${app.displayName} · ${t('hub.launchApp')}`}
      style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: tile * 0.05,
        padding: tile * 0.03,
        background: 'transparent', border: 'none', cursor: 'pointer',
        color: 'var(--text-secondary)', outline: 'none', minWidth: 0,
      }}
    >
      <span style={{
        position: 'relative',
        width: tile * 0.86, height: tile * 0.86,
        borderRadius: tile * 0.18,
        background: 'var(--bg-surface, rgba(255,255,255,0.03))',
        border: `1px solid ${running ? 'var(--accent-success-text)' : 'var(--border-subtle)'}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: glyph, lineHeight: 1, overflow: 'hidden',
        color: 'var(--text-primary)',
      }}>
        {/* Same treatment as the card: the shipped icon as an <img> (script-inert
            for an untrusted SVG), the emoji only when the cartridge ships none. */}
        {app.iconUrl
          ? <img src={app.iconUrl} width={glyph} height={glyph} alt="" aria-hidden="true" style={{ objectFit: 'contain', display: 'block' }} />
          : app.icon}
        {running && (
          <span style={{
            position: 'absolute', top: tile * 0.06, right: tile * 0.06,
            width: Math.max(5, tile * 0.1), height: Math.max(5, tile * 0.1),
            borderRadius: '50%', background: 'var(--accent-success-text)',
          }} />
        )}
      </span>
      {/* The name stays under the icon: at 60% it is what tells two similar
          glyphs apart, and past that the icon is carrying it alone. */}
      <span style={{
        fontSize: Math.max(8, tile * 0.13),
        lineHeight: 1.2,
        maxWidth: '100%',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        textAlign: 'center',
      }}>
        {app.displayName}
      </span>
    </button>
  );
}

const rootStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: '10px',
  width: '100%', height: '100%', padding: '12px',
  overflowY: 'auto', background: 'var(--bg-panel)',
  boxSizing: 'border-box',
  fontFamily: 'var(--font-family, "Inter", sans-serif)',
};

const noteStyle: React.CSSProperties = {
  margin: 'auto', textAlign: 'center', color: 'var(--text-muted)',
};
