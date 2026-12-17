// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevDiagnosticsFar — the diagnostics panel as read from across the board.
 *
 * The detailed panel is built for someone sitting in front of it: 10px labels,
 * per-core bars, a six-line process list. On a canvas zoomed to 22% those same
 * labels paint at under 3px — the information is all still there and none of it
 * is legible, which is the worst of both. So past a distance the widget stops
 * trying to be a readout and becomes a SIGN: three numbers big enough to read
 * from where you are, and a row of icons saying which engines hold memory.
 *
 * Nothing is invented on the way out. A counter this machine cannot report is
 * "—" here exactly as it is in the detailed panel, and the model row shows "—"
 * until a runtime list has actually come back: at this size a "0" would be the
 * most confident-looking lie on the screen.
 *
 * Type scales with the widget box rather than being fixed: the panel is
 * resizable, and an 84px number inside a 320px-tall widget would clip.
 */
import { useState, useEffect, useRef } from 'react';
import { Cpu, HardDrive, Zap, Loader2 } from 'lucide-react';
import type { LoadedRuntime } from './devDiagnosticsTypes';
import { runtimeKindIcon } from './runtimeKindIcon';
import { loadLevel, LOAD_COLOR, totalBytes } from '../../../lib/diagnosticsFormat';
import RacingGauge from './RacingGauge';
import type { MeterSkin } from './devDiagnosticsSkinPrefs';

/**
 * A model's weight as a percentage of the ONE capacity it actually competes
 * for: VRAM if it runs on a GPU-ish device, system RAM otherwise. Returns
 * null the moment either side of that ratio is missing — most kinds never
 * report `approxBytes` at all (runtimeRegistry.ts), and this must read as
 * "not shown" rather than as a percentage of the wrong pool.
 */
function kindWeightPct(
  weightBytes: number | null,
  device: string | null,
  memTotalBytes: number | null,
  vramTotalBytes: number | null,
): number | null {
  if (weightBytes == null || weightBytes <= 0) return null;
  const isGpu = device != null && device.toLowerCase() !== 'cpu';
  const denom = isGpu ? vramTotalBytes : memTotalBytes;
  if (denom == null || denom <= 0) return null;
  return (weightBytes / denom) * 100;
}

export interface DevDiagnosticsFarProps {
  /** null while nothing has been sampled yet — never rendered as 0. */
  cpuPct: number | null;
  memPct: number | null;
  /** Already formatted ("14 / 32 GB"), or null when unsampled. */
  memLabel: string | null;
  /** null when the card does not report its load. */
  gpuPct: number | null;
  /** Formatted VRAM, "—" when the card does not report it. */
  vramLabel: string | null;
  /** Whether the machine reported any GPU controller at all. */
  hasGpu: boolean;
  /** null = no runtime list has come back yet; [] = measured, nothing loaded. */
  runtimes: LoadedRuntime[] | null;
  docWatchActive: boolean;
  /** Last sampling error, so the distant view is not a calm frozen face. */
  error: string | null;
  /** Which face the CPU/memory/GPU numbers wear — the same choice as the detailed panel's gear. */
  skin: MeterSkin;
  /**
   * Bytes, for the loaded-models weight gauge (gauge skin only) — the
   * denominator a model's `approxBytes` is measured against. null when this
   * machine has not reported the total: a gauge needs BOTH sides of the
   * ratio, and drawing one against a guessed ceiling would be exactly the
   * fabricated value this panel promises never to show.
   */
  memTotalBytes: number | null;
  vramTotalBytes: number | null;
  /**
   * Drop every runtime of one kind. Optional: without it the icons stay the
   * sign they have always been.
   *
   * Grouped, because that is how the row is drawn and how the question is
   * actually asked — "the voice engines", "the image engine" — not
   * "stt-gpu#1". A group with anything busy in it is not offered at all: the
   * underlying unload refuses mid-work anyway, and a button that silently does
   * nothing is worse than one that is visibly unavailable.
   */
  onUnloadKind?: (kind: LoadedRuntime['kind']) => void;
  /** The kind being dropped right now — its icon is held disabled. */
  unloadingKind?: LoadedRuntime['kind'] | null;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

/** How much room the CPU/RAM/GPU tiles actually have — three explicit states
 *  instead of one formula stretched past where it holds. 'roomy' is the full
 *  content (dial+sub, or number+icon+label+bar); 'snug' drops the secondary
 *  line (the sub GB text, or the label+bar); 'tight' drops everything but the
 *  colour-coded number, because at that size an icon or a dial does not add
 *  information, it just runs into the tile next to it. */
type Density = 'roomy' | 'snug' | 'tight';

/**
 * `unit` sized off REAL measured space, not a guessed fraction of the whole
 * panel — that guess is what let a dial (or a stack of three text rows)
 * overflow its own flex share and paint over the tile below it (field
 * 2026-09-03, screenshots at both a normal and a very short window). The
 * ratios are the content's own height/width in units of `unit`, rounded UP
 * from the JSX below for safety margin: underestimating one means the
 * content it describes can still overflow, so every ratio here errs toward
 * "computes a slightly smaller unit than the absolute maximum" rather than
 * risk the bug this replaces.
 */
function densityAndUnit(
  perTileH: number,
  perTileW: number,
  measured: boolean,
  skin: MeterSkin,
): { density: Density; unit: number } {
  // Before the wrapper has been measured (first paint), assume there is
  // room — the same role the old `|| 64` fallback played.
  if (!measured) return { density: 'roomy', unit: 60 };

  const density: Density = skin === 'gauge'
    ? (perTileH >= 110 && perTileW >= 90 ? 'roomy' : perTileH >= 68 && perTileW >= 60 ? 'snug' : 'tight')
    : (perTileH >= 60 && perTileW >= 50 ? 'roomy' : perTileH >= 36 && perTileW >= 36 ? 'snug' : 'tight');

  const heightRatio = density === 'tight' ? 1.4
    : skin === 'gauge' ? (density === 'roomy' ? 2.0 : 1.7)
    : (density === 'roomy' ? 2.0 : 1.7);
  const widthRatio = density === 'tight' ? 2.8 : skin === 'gauge' ? 2.6 : 3.4;

  const unit = Math.max(12, Math.min(170, Math.min(perTileH / heightRatio, perTileW / widthRatio)));
  return { density, unit };
}

export default function DevDiagnosticsFar({
  cpuPct, memPct, memLabel, gpuPct, vramLabel, hasGpu, runtimes, docWatchActive, error, skin,
  memTotalBytes, vramTotalBytes,
  onUnloadKind, unloadingKind = null, t,
}: DevDiagnosticsFarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setBox({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // One unit drives every size below, taken from whichever dimension runs out
  // first: a wide short panel and a narrow tall one both have to stay in their
  // box. The `|| 64` covers the first paint, before the box is measured.
  const unit = Math.max(26, Math.min(110, Math.min(box.h * 0.15, box.w * 0.28) || 64));

  /**
   * The CPU/RAM/GPU dials get their own, bigger unit and their own layout
   * decision — they are the whole point of this row, and stacking them full
   * width (the old layout) wasted every pixel of a widened window on empty
   * margin either side of one centered dial. Wide enough box (width ≥
   * height, i.e. someone dragged the window sideways rather than tall) lays
   * them out SIDE BY SIDE instead, which both uses that width and frees the
   * full box height to one row instead of splitting it three ways.
   *
   * Sized off the WRAPPER's own measured box (metricsRef), not the whole
   * panel's — the wrapper is one flex child of several, and how much of the
   * panel it actually gets is a fact only a second ResizeObserver can supply,
   * not a constant multiplied against the wrong denominator.
   */
  const metricsRef = useRef<HTMLDivElement | null>(null);
  const [metricsBox, setMetricsBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = metricsRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setMetricsBox({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    setMetricsBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const metricCount = hasGpu ? 3 : 2;
  const isWide = box.w > 0 && box.w >= box.h;
  const metricsMeasured = metricsBox.w > 0 && metricsBox.h > 0;
  const perTileW = isWide ? metricsBox.w / metricCount : metricsBox.w;
  const perTileH = isWide ? metricsBox.h : metricsBox.h / metricCount;
  const { density, unit: metricUnit } = densityAndUnit(perTileH, perTileW, metricsMeasured, skin);

  /**
   * Grouped by kind: five copies of one icon say less than "×5".
   *
   * `totalBytes` sums the group's `approxBytes` — but only while every member
   * still has one; the moment any is unknown the SUM is unknown too, because
   * silently adding just the known members and calling that "the weight"
   * would undercount without saying so. `device` follows the same rule for
   * the opposite reason: a group split across CPU and GPU has no single
   * capacity to be a fraction of, so it collapses to null rather than picking
   * one side and mislabelling the other half.
   */
  const groups = new Map<LoadedRuntime['kind'], { n: number; busy: boolean; totalBytes: number | null; device: string | null }>();
  for (const rt of runtimes ?? []) {
    const prev = groups.get(rt.kind);
    const groupBytes = prev === undefined
      ? rt.approxBytes
      : (prev.totalBytes == null || rt.approxBytes == null ? null : prev.totalBytes + rt.approxBytes);
    const device = prev === undefined ? rt.device : (prev.device === rt.device ? prev.device : null);
    groups.set(rt.kind, { n: (prev?.n ?? 0) + 1, busy: (prev?.busy ?? false) || rt.busy, totalBytes: groupBytes, device });
  }

  return (
    <div ref={rootRef} style={rootStyle} data-testid="diagnostics-far">
      {error && (
        <div
          title={t('devDiagnostics.error').replace('{error}', error)}
          style={{
            height: Math.max(4, unit * 0.09),
            borderRadius: '999px',
            background: 'var(--accent-error-text, #ef4444)',
            flex: '0 0 auto',
          }}
        />
      )}

      <div
        ref={metricsRef}
        data-testid="diagnostics-far-metrics"
        style={{
          display: 'flex',
          flexDirection: isWide ? 'row' : 'column',
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: isWide ? 'flex-start' : 'stretch',
          gap: isWide ? metricUnit * 0.3 : 0,
          flex: '1 1 0', minHeight: 0,
        }}
      >
        <BigStat
          unit={metricUnit}
          wide={isWide}
          density={density}
          icon={<Cpu size={metricUnit * 0.42} style={{ color: 'var(--text-muted)' }} />}
          label={t('devDiagnostics.cpuLoad')}
          shortLabel={t('devDiagnostics.cpuShort')}
          pct={cpuPct}
          skin={skin}
        />
        <BigStat
          unit={metricUnit}
          wide={isWide}
          density={density}
          icon={<HardDrive size={metricUnit * 0.42} style={{ color: 'var(--text-muted)' }} />}
          label={t('devDiagnostics.memory')}
          shortLabel={t('devDiagnostics.memoryShort')}
          pct={memPct}
          sub={memLabel}
          skin={skin}
        />
        {/* The GPU row is only a row when there IS a GPU: an empty tile on a
            machine with no card is a hole where the panel looks broken. */}
        {hasGpu && (
          <BigStat
            unit={metricUnit}
            wide={isWide}
            density={density}
            icon={<Zap size={metricUnit * 0.42} style={{ color: 'var(--text-muted)' }} />}
            label={t('devDiagnostics.gpu')}
            pct={gpuPct}
            sub={vramLabel && vramLabel !== '—' ? `${t('devDiagnostics.vram')} ${vramLabel}` : null}
            skin={skin}
          />
        )}
      </div>

      {/* What is holding memory right now, as glyphs. */}
      <div style={{ ...tileStyle, borderTop: '1px solid var(--border-subtle)', paddingTop: unit * 0.16 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: unit * 0.18 }}>
          <span style={{
            fontSize: unit,
            lineHeight: 1,
            fontWeight: 700,
            fontVariantNumeric: 'tabular-nums',
            color: 'var(--text-primary)',
          }}>
            {runtimes === null ? '—' : runtimes.length}
          </span>
          <span style={{ ...labelStyle, fontSize: Math.max(9, unit * 0.2) }}>
            {t('devDiagnostics.runtime.title')}
          </span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: unit * 0.28, marginTop: unit * 0.14 }}>
          {[...groups.entries()].map(([kind, g]) => {
            // Busy REPLACES the glyph rather than only tinting it — a state
            // carried by colour alone is a state half the people looking at
            // this row cannot reach (same rule the docwatch dot below follows
            // with role/aria-label; here the fix is a shape, not a label).
            // A kind main sends before this map learns it draws the generic chip, never a crash.
            const Icon = g.busy ? Loader2 : runtimeKindIcon(kind);
            const label = t('devDiagnostics.runtime.kind.' + kind);
            const dropping = unloadingKind === kind;
            // Offered only when the whole group is idle and a handler exists.
            const canDrop = !!onUnloadKind && !g.busy && !dropping;
            const name = g.busy
              ? `${label} · ${t('devDiagnostics.runtime.inUse')}`
              : canDrop ? `${label} · ${t('devDiagnostics.runtime.unload')}` : label;
            const shared: React.CSSProperties = {
              display: 'flex', alignItems: 'center', gap: unit * 0.08,
              color: g.busy ? 'var(--accent-success-text)' : 'var(--text-secondary)',
            };
            const weightPct = kindWeightPct(g.totalBytes, g.device, memTotalBytes, vramTotalBytes);
            /*
             * The row was a SIGN: it said which engines hold memory and offered
             * no way to act on that, so reading it from across the board meant
             * travelling back to the panel to do anything about it (field
             * 2026-08-28, at 85% memory). Each glyph is now the lever for its
             * own group — which is what someone looking at this row from a
             * distance already wanted to press.
             */
            const glyph = canDrop ? (
              <button
                type="button"
                onClick={() => onUnloadKind(kind)}
                aria-label={name}
                title={name}
                style={{
                  ...shared,
                  background: 'transparent', border: 'none', padding: 0,
                  cursor: 'pointer', font: 'inherit',
                }}
              >
                <Icon size={unit * 0.44} className={g.busy ? 'mnemo-spin' : undefined} />
                {g.n > 1 && (
                  <span style={{ fontSize: Math.max(9, unit * 0.22), fontWeight: 600 }}>×{g.n}</span>
                )}
              </button>
            ) : (
              <span
                // A glyph that carries its meaning in a `title` alone is
                // readable by an eye and by nothing else. role+aria-label make
                // it an image with a name, which is what it actually is; the
                // title stays for the pointer.
                role="img"
                aria-label={name}
                title={name}
                style={{ ...shared, opacity: dropping ? 0.45 : 1 }}
              >
                <Icon size={unit * 0.44} className={g.busy ? 'mnemo-spin' : undefined} />
                {g.n > 1 && (
                  <span style={{ fontSize: Math.max(9, unit * 0.22), fontWeight: 600 }}>×{g.n}</span>
                )}
              </span>
            );
            return (
              <div key={kind} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: unit * 0.05 }}>
                {glyph}
                {/* Gauge skin only, and only once BOTH the model's own size and a
                    real capacity to measure it against are known — see
                    memTotalBytes/vramTotalBytes above for why a guessed ceiling
                    is refused rather than drawn. */}
                {skin === 'gauge' && g.totalBytes != null && (
                  <>
                    {weightPct != null && (
                      <RacingGauge pct={weightPct} width={unit * 1.05} height={unit * 0.64} />
                    )}
                    <span
                      title={t('devDiagnostics.runtime.weight')}
                      style={{ fontSize: Math.max(8, unit * 0.15), color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}
                    >
                      {totalBytes(g.totalBytes)}
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* One dot for the background job that can be silently off. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: unit * 0.14, flex: '0 0 auto' }}>
        <span
          // Same reason as the engine chips: the dot's colour IS the value, so
          // the value has to exist somewhere that is not a colour.
          role="img"
          aria-label={docWatchActive ? t('devDiagnostics.active') : t('devDiagnostics.disabled')}
          title={docWatchActive ? t('devDiagnostics.active') : t('devDiagnostics.disabled')}
          style={{
            width: Math.max(6, unit * 0.16), height: Math.max(6, unit * 0.16), borderRadius: '50%',
            background: docWatchActive ? 'var(--accent-success-text)' : 'var(--accent-warning-text)',
          }}
        />
        <span style={{ ...labelStyle, fontSize: Math.max(9, unit * 0.18) }}>
          {t('devDiagnostics.docwatch')}
        </span>
      </div>
    </div>
  );
}

/**
 * One number, as large as the box allows, with its name under it. `pct === null`
 * means unsampled or unreadable and prints "—" — the bar disappears with it,
 * because a bar drawn at 0% is a measurement claim of its own.
 */
function BigStat({ unit, icon, label, shortLabel, pct, sub, skin, wide = false, density }: {
  unit: number;
  icon: React.ReactNode;
  label: string;
  /** The word shown in the gauge skin instead of the percentage ("CPU", "RAM"). Falls back to `label`. */
  shortLabel?: string;
  pct: number | null;
  sub?: string | null;
  skin: MeterSkin;
  /**
   * True once the parent has switched the metric row to side-by-side (the
   * box is wider than it is tall). A wide tile sizes itself off `unit`
   * instead of stretching to fill a vertical share it is no longer stacked
   * into — the stacked layout's `flex: 1 1 0` would otherwise blow each tile
   * up to a third of the box's full height with mostly empty space around a
   * dial that already has its final size.
   */
  wide?: boolean;
  /** How much of this tile's own space is actually available — see densityAndUnit. */
  density: Density;
}) {
  const color = pct == null ? 'var(--text-muted)' : LOAD_COLOR[loadLevel(pct)];
  // A dial needs a value to point at — an unsampled "—" keeps the plain icon
  // rather than a needle resting at 0, which would read as a measured zero.
  const showGauge = skin === 'gauge' && pct != null && density !== 'tight';
  const wrapStyle: React.CSSProperties = wide
    ? { display: 'flex', flexDirection: 'column', alignItems: 'center', flex: '0 0 auto' }
    : { ...tileStyle, alignItems: 'center' };

  if (density === 'tight') {
    // Too little room for an icon, a label, or a dial to add anything — the
    // colour-coded number alone, which is the one thing every density keeps.
    return (
      <div style={wide ? wrapStyle : { ...tileStyle, alignItems: 'center', justifyContent: 'center' }}>
        <span style={{
          fontSize: unit * 1.15, lineHeight: 1, fontWeight: 700,
          fontVariantNumeric: 'tabular-nums', color,
        }}>
          {pct == null ? '—' : `${Math.round(pct)}%`}
        </span>
      </div>
    );
  }

  if (showGauge) {
    // The gauge skin's whole point: the instrument IS the read-out. No
    // headline number competing with it for the eye — the dial bakes the
    // percentage and the metric's name into itself (RacingGauge's showValue).
    return (
      <div style={wrapStyle}>
        <RacingGauge pct={pct} width={unit * 2.3} height={unit * 1.55} showValue label={shortLabel ?? label} />
        {/* 'snug' drops this line — the sub GB text is the one thing that
            fits inside 'roomy' but not the tighter budget below it. */}
        {density === 'roomy' && sub && (
          <span style={{
            fontSize: Math.max(9, unit * 0.16),
            color: 'var(--text-muted)',
            fontVariantNumeric: 'tabular-nums',
            marginTop: unit * 0.02,
          }}>
            {sub}
          </span>
        )}
      </div>
    );
  }

  return (
    <div style={wide ? wrapStyle : tileStyle}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: unit * 0.16 }}>
        <span style={{
          fontSize: unit * 1.15,
          lineHeight: 1,
          fontWeight: 700,
          fontVariantNumeric: 'tabular-nums',
          color,
        }}>
          {pct == null ? '—' : `${Math.round(pct)}%`}
        </span>
        {icon}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: unit * 0.14, marginTop: unit * 0.08 }}>
        <span style={{ ...labelStyle, fontSize: Math.max(9, unit * 0.2) }}>{label}</span>
        {/* 'snug' drops the sub text — same reasoning as the gauge branch above. */}
        {density === 'roomy' && sub && (
          <span style={{
            fontSize: Math.max(9, unit * 0.18),
            color: 'var(--text-muted)',
            fontVariantNumeric: 'tabular-nums',
          }}>
            {sub}
          </span>
        )}
      </div>
      {/* 'snug' also drops the bar: with the sub line gone there is nothing
          left to distinguish it from a slightly shorter number+icon+label,
          and a bar squeezed into what little height remains is the same
          overflow this whole density system exists to stop. */}
      {density === 'roomy' && pct != null && (
        <div style={{
          height: Math.max(4, unit * 0.1),
          background: 'rgba(255, 255, 255, 0.06)',
          borderRadius: '999px',
          overflow: 'hidden',
          marginTop: unit * 0.12,
        }}>
          <div style={{
            height: '100%',
            width: `${Math.min(100, Math.max(0, pct))}%`,
            background: color,
            borderRadius: '999px',
            transition: 'width 300ms ease-out',
          }} />
        </div>
      )}
    </div>
  );
}

const rootStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0,
  padding: '18px', gap: '10px', background: 'transparent', overflow: 'hidden',
  fontFamily: 'system-ui, -apple-system, sans-serif',
};

const tileStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', justifyContent: 'center',
  flex: '1 1 0', minHeight: 0,
};

const labelStyle: React.CSSProperties = {
  color: 'var(--text-secondary)', fontWeight: 600,
  textTransform: 'uppercase', letterSpacing: '0.06em',
};
