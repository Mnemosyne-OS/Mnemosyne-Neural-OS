// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState, useCallback } from 'react';
import { X, RotateCw, Bookmark, Network, Shapes, Orbit, Layers, Palette, SlidersHorizontal, EyeOff } from 'lucide-react';
import type { ComponentType } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { ThemePalette } from './canvasGraphRenderer';
import { GraphPreset } from './useNeuralGraph';
import { FormulaHero } from './FormulaHero';
import { NeuralDrawer, type DrawerSection } from './NeuralDrawer';
import {
  readDrawerOpen, writeDrawerOpen, readOpenSections, writeOpenSections, toggleSection,
  DRAWER_WIDTH, type DrawerSectionKey,
} from './neuralDrawerState';
import { GraphPresetPanel } from './GraphPresetPanel';
import { handleSelectArrowKeys, TOPOLOGY_OPTIONS } from './controlsUtils';
import {
  GRAPH_VIEWS, nextGraphView, nodeCeiling, nodeFloor, nodeStep, viewChipLabel, type GraphView,
} from './graphView';
import type { WebGLRefusal } from './webglSupport';
import type { AtlasPlotShape } from './neuralAtlas';
import { spineDisplayName } from '../../lib/spineColors';

interface NeuralGraphControlsProps {
  onClose?: () => void;
  onReload: () => void;
  /** Hide every piece of chrome and leave the graph alone (Escape brings it back). */
  onHideChrome: () => void;
  threshold: number;
  onThresholdChange: (val: number) => void;
  linkCount: number;
  nodeLimit: number;
  onNodeLimitChange: (val: number) => void;
  view: GraphView;
  onViewChange: (view: GraphView) => void;
  /**
   * Why the 3D view cannot be drawn on this machine (webglSupport), or null
   * when it can. The 3D card then says why instead of offering itself, and
   * the toolbar chip skips it.
   */
  webglRefusal?: WebGLRefusal | null;
  /** Atlas only: rectangles or discs. */
  atlasShape: AtlasPlotShape;
  onAtlasShapeChange: (shape: AtlasPlotShape) => void;
  /** Atlas only: hide memories shorter than this many characters (0 = none). */
  atlasMinChars: number;
  /** 2D only: the relief under the constellation. */
  relief2d?: boolean;
  onRelief2dChange?: (on: boolean) => void;
  onAtlasMinCharsChange: (val: number) => void;
  /** How many the floor is holding back right now — measured by the layout. */
  atlasHidden: number;
  interVaultOnly: boolean;
  onInterVaultOnlyChange: (val: boolean) => void;
  groupByType: boolean;
  onGroupByTypeChange: (val: boolean) => void;
  groupByVault: boolean;
  onGroupByVaultChange: (val: boolean) => void;
  autoOrbit: boolean;
  onAutoOrbitChange: (val: boolean) => void;
  autoOrbitSpeed: number;
  onAutoOrbitSpeedChange: (val: number) => void;
  infiniteDepth: boolean;
  onInfiniteDepthChange: (val: boolean) => void;
  presentSpines: { type: string; color: string; count: number }[];
  hiddenSpines: Set<string>;
  onToggleSpine: (type: string) => void;
  /** [VAULT-LENS] Legend lens: color/filter by spine or by origin vault. */
  legendLens: 'spine' | 'vault';
  onLegendLensChange: (lens: 'spine' | 'vault') => void;
  presentVaults: { id: string; name: string; color: string; count: number }[];
  hiddenVaults: Set<string>;
  onToggleVault: (vaultId: string) => void;
  isDark: boolean;
  TC: ThemePalette;
  topology: string;
  onTopologyChange: (val: string) => void;
  cometSpeed: number;
  onCometSpeedChange: (val: number) => void;
  expansionScale: number;
  onExpansionScaleChange: (val: number) => void;
  pulseRate: number;
  onPulseRateChange: (val: number) => void;
  presets: GraphPreset[];
  activePresetId: string;
  onSavePreset: (name: string) => void;
  onLoadPreset: (id: string) => void;
  onDeletePreset: (id: string) => void;
}

/** The `t` of useI18n. */
type DrawerT = ReturnType<typeof useI18n>['t'];

/**
 * What the drawer's folds read: the controls' props (defaults applied) and what the
 * controls derive from them.
 */
interface SectionContext extends Omit<NeuralGraphControlsProps, 'onClose' | 'onReload' | 'onHideChrome' | 'onViewChange' | 'webglRefusal' | 'relief2d'> {
  t: DrawerT;
  webglMode: boolean;
  atlasMode: boolean;
  webglRefusal: WebGLRefusal | null;
  relief2d: boolean;
  handleRandomize: () => void;
  labelStyle: React.CSSProperties;
  checkboxLabelStyle: React.CSSProperties;
  selectStyle: React.CSSProperties;
  rangeStyle: React.CSSProperties;
  optBg: { background: string };
  accent: string;
}

/** One fold of the drawer, by its key. */
function drawerSectionBody(section: DrawerSectionKey, c: SectionContext): JSX.Element | null {
  switch (section) {
    case 'presets':
      return presetsFold(c);

    case 'density':
      return densityFold(c);

    case 'geometry':
      return geometryFold(c);

    case 'motion':
      return motionFold(c);

    case 'render':
      return renderFold(c);

    case 'legend':
      return legendFold(c);

    default:
      return null;
  }
}

/** PRESETS: the saved settings and the dice. */
function presetsFold(c: SectionContext): JSX.Element {
  const { t, handleRandomize, presets, activePresetId, onSavePreset, onLoadPreset, onDeletePreset, isDark, TC } = c;
  return (
    <GraphPresetPanel
      presets={presets}
      activePresetId={activePresetId}
      onSavePreset={onSavePreset}
      onLoadPreset={onLoadPreset}
      onDeletePreset={onDeletePreset}
      onRandomize={handleRandomize}
      isDark={isDark}
      TC={TC}
      t={t}
    />
  );
}

/** DENSITY: the link threshold, the node budget, and in the atlas its size floor. */
function densityFold(c: SectionContext): JSX.Element {
  const { t, webglMode, atlasMode, labelStyle, rangeStyle, isDark, TC, threshold, onThresholdChange, linkCount, nodeLimit, onNodeLimitChange, view, webglRefusal, atlasMinChars, onAtlasMinCharsChange, atlasHidden } = c;
  return (
    <>
      <label style={labelStyle}>
        <span>{t('neural.connectionsLabel').replace('{pct}', String(Math.round(threshold * 100)))}</span>
        <span style={{ opacity: 0.55 }}>{t('neural.linksCount').replace('{count}', String(linkCount))}</span>
      </label>
      <input type="range" min={0.05} max={0.99} step={0.01} value={threshold}
        onChange={e => onThresholdChange(parseFloat(e.target.value))}
        style={{ ...rangeStyle, accentColor: TC.ctrlAccent }} />
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: TC.ctrlText, opacity: 0.45, fontFamily: 'monospace' }}>
        <span>{t('neural.dense')}</span>
        <span>{t('neural.strict')}</span>
      </div>
      <label style={{ fontSize: 10, color: TC.ctrlText, fontFamily: 'monospace', marginTop: 4 }}>
        {t('neural.nodesLabel').replace('{count}', webglMode && nodeLimit === nodeCeiling('3d', true) ? t('neural.unlimited') : nodeLimit.toLocaleString())}
      </label>
      <input type="range" min={nodeFloor(view)} max={nodeCeiling(view, webglRefusal === null)} step={nodeStep(view, webglRefusal === null)} value={nodeLimit}
        onChange={e => onNodeLimitChange(parseInt(e.target.value))}
        style={{ ...rangeStyle, accentColor: isDark ? '#a78bfa' : '#5856D6' }} />
      {atlasMode && (
        <>
          {/* The size floor. Its unit is CHARACTERS because nothing on
              this path tokenizes, and a ratio applied to a character
              count would wear the units of a measurement nobody made. */}
          <label style={{ ...labelStyle, marginTop: 6 }}>
            <span>{t('neural.atlasMinChars')}</span>
            <span>{atlasMinChars === 0
              ? t('neural.atlasMinCharsOff')
              : t('neural.atlasMinCharsValue').replace('{n}', atlasMinChars.toLocaleString())}</span>
          </label>
          <input type="range" min={0} max={4000} step={50} value={atlasMinChars}
            onChange={e => onAtlasMinCharsChange(parseInt(e.target.value))}
            style={{ ...rangeStyle, accentColor: TC.ctrlFloorAccent }} />
          {/* 🎭 Said, not implied: a filter that quietly removes memories
              from a map of what you have is the map lying by omission.
              Zero hidden is worth saying too — it tells the human the
              floor is doing nothing yet. */}
          <div style={{ fontSize: 9, fontFamily: 'monospace', color: TC.legendCount }}>
            {atlasHidden > 0
              ? t('neural.atlasHiddenCount').replace('{n}', atlasHidden.toLocaleString())
              : t('neural.atlasHiddenNone')}
          </div>
          {/* What the atlas is a map OF. The population slider is the
              whole story, and main splits that budget between the vaults
              — so this is a sample per vault, and saying otherwise would
              let the board read as "all my memory". */}
          <div style={{ fontSize: 9, fontFamily: 'monospace', lineHeight: 1.45, color: TC.ctrlText, opacity: 0.7 }}>
            {t('neural.atlasNote')}
          </div>
        </>
      )}
    </>
  );
}

/** GEOMETRY: the plot shape in the atlas, the relief in 2D, else the 3D figure. */
function geometryFold(c: SectionContext): JSX.Element {
  const { t, atlasMode, labelStyle, checkboxLabelStyle, accent, TC, view, atlasShape, onAtlasShapeChange, relief2d, onRelief2dChange } = c;
  // In the atlas there is no figure to choose: the layout is the board.
  // What IS a choice there is the shape of a vault's plot, and it belongs
  // under the same title — the fold the human already opens to change how
  // the graph is shaped.
  if (atlasMode) {
    const shapeChoice = (target: AtlasPlotShape, label: string) => {
      const active = atlasShape === target;
      return (
        <button
          key={target}
          type="button"
          onClick={() => { if (!active) onAtlasShapeChange(target); }}
          aria-pressed={active}
          style={{
            flex: 1, padding: '5px 8px', cursor: active ? 'default' : 'pointer',
            fontSize: 10, fontFamily: 'monospace', borderRadius: 6,
            border: `1px solid ${active ? TC.ctrlActiveBorder : TC.ctrlBorder}`,
            background: active ? TC.ctrlActiveBg : 'transparent',
            color: active ? accent : TC.ctrlText,
          }}
        >{label}</button>
      );
    };
    return (
      <>
        <label style={labelStyle}><span>{t('neural.atlasShape')}</span></label>
        <div role="group" aria-label={t('neural.atlasShape')} style={{ display: 'flex', gap: 6 }}>
          {shapeChoice('rect', t('neural.atlasShapeRect'))}
          {shapeChoice('disc', t('neural.atlasShapeDisc'))}
        </div>
        <div style={{ fontSize: 9, fontFamily: 'monospace', lineHeight: 1.45, color: TC.ctrlText, opacity: 0.7 }}>
          {t('neural.atlasShapeHint')}
        </div>
      </>
    );
  }
  // In 2D the arrangement is the constellation (useConstellation): the 3D
  // figures flattened into blots, so there is no figure to pick here.
  // What the fold says instead is what the shape MEANS, and the one
  // choice that is left — the relief under it.
  if (view === '2d') {
    return (
      <>
        <div style={{ fontSize: 9, fontFamily: 'monospace', lineHeight: 1.45, color: TC.ctrlText, opacity: 0.8 }}>
          {t('neural.constellationHint')}
        </div>
        <label style={checkboxLabelStyle}>
          <input type="checkbox" checked={relief2d} onChange={e => onRelief2dChange?.(e.target.checked)} />
          {t('neural.relief2d')}
        </label>
      </>
    );
  }
  return figureFold(c);
}

/** GEOMETRY in 3D: the figure, the brain's lens hint, the expansion. */
function figureFold(c: SectionContext): JSX.Element {
  const { t, labelStyle, selectStyle, rangeStyle, optBg, accent, isDark, TC, topology, onTopologyChange, legendLens, onLegendLensChange, expansionScale, onExpansionScaleChange } = c;
  return (
    <>
      <label style={labelStyle}><span>{t('neural.topology') || 'Topology'}</span></label>
      <select value={topology} onChange={e => onTopologyChange(e.target.value)}
        onKeyDown={e => handleSelectArrowKeys(e, TOPOLOGY_OPTIONS, topology, onTopologyChange)} style={selectStyle}>
        <option value="brain" style={optBg}>{t('neural.topBrain')}</option>
        <option value="cylindrical" style={optBg}>{t('neural.topCylindrical') || 'Cylindrical Helix'}</option>
        <option value="spherical" style={optBg}>{t('neural.topSpherical') || 'Spherical Nebula'}</option>
        <option value="toroidal" style={optBg}>{t('neural.topToroidal') || 'Toroidal Ring'}</option>
        <option value="flat" style={optBg}>{t('neural.topFlat') || 'Fermat Disk'}</option>
        <option value="mobius" style={optBg}>{t('neural.topMobius') || 'Möbius Strip'}</option>
        <option value="klein" style={optBg}>{t('neural.topKlein') || 'Klein Bottle'}</option>
        <option value="lorenz" style={optBg}>{t('neural.topLorenz') || 'Lorenz Attractor'}</option>
        <option value="double_helix" style={optBg}>{t('neural.topDoubleHelix') || 'Double Helix'}</option>
        <option value="trefoil" style={optBg}>{t('neural.topTrefoil') || 'Trefoil Knot'}</option>
        <option value="rossler" style={optBg}>{t('neural.topRossler') || 'Rössler Attractor'}</option>
        <option value="dini" style={optBg}>{t('neural.topDini') || "Dini's Surface"}</option>
        <option value="seashell" style={optBg}>{t('neural.topSeashell') || 'Logarithmic Seashell'}</option>
        <option value="torus_knot" style={optBg}>{t('neural.topTorusKnot') || 'Torus Knot (8,3)'}</option>
        <option value="borromean" style={optBg}>{t('neural.topBorromean') || 'Borromean Rings'}</option>
        <option value="astroid" style={optBg}>{t('neural.topAstroid') || 'Astroidal Star'}</option>
        <option value="enneper" style={optBg}>{t('neural.topEnneper') || 'Enneper Surface'}</option>
        <option value="saddle" style={optBg}>{t('neural.topSaddle') || 'Hyperbolic Paraboloid'}</option>
        <option value="catenoid" style={optBg}>{t('neural.topCatenoid') || 'Catenoid Surface'}</option>
        <option value="clifford" style={optBg}>{t('neural.topClifford') || 'Clifford Torus'}</option>
      </select>
      {topology === 'brain' && (
        // The brain is the one figure that reads WHERE a node comes from:
        // each vault is a lobe. That only shows when the legend colours by
        // vault, so the fact and the one-click switch sit together here.
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 9, fontFamily: 'monospace', color: TC.ctrlText, lineHeight: 1.4 }}>
          <span style={{ flex: 1 }}>{t('neural.brainLensHint')}</span>
          {legendLens !== 'vault' && (
            <button
              type="button"
              onClick={() => onLegendLensChange('vault')}
              style={{
                flexShrink: 0, padding: '3px 7px', fontSize: 9, fontFamily: 'monospace', cursor: 'pointer',
                borderRadius: 5, border: `1px solid ${TC.ctrlBorder}`, background: 'transparent', color: accent,
              }}
            >{t('neural.brainLensAction')}</button>
          )}
        </div>
      )}
      <label style={{ ...labelStyle, marginTop: 4 }}>
        <span>{t('neural.expansionScale') || 'Graph Expansion'}</span>
        <span>{expansionScale.toFixed(1)}x</span>
      </label>
      <input type="range" min={0.3} max={3.0} step={0.1} value={expansionScale}
        onChange={e => onExpansionScaleChange(parseFloat(e.target.value))}
        style={{ ...rangeStyle, accentColor: isDark ? '#10b981' : '#059669' }} />
    </>
  );
}

/** MOTION: the comets, the orbit and the breathing. */
function motionFold(c: SectionContext): JSX.Element {
  const { t, webglMode, labelStyle, checkboxLabelStyle, rangeStyle, isDark, TC, view, cometSpeed, onCometSpeedChange, autoOrbit, onAutoOrbitChange, autoOrbitSpeed, onAutoOrbitSpeedChange, pulseRate, onPulseRateChange } = c;
  return (
    <>
      <label style={labelStyle}>
        <span>{t('neural.cometSpeed') || 'Comet Speed'}</span>
        <span>{cometSpeed.toFixed(1)}x</span>
      </label>
      <input type="range" min={0.0} max={3.0} step={0.1} value={cometSpeed}
        onChange={e => onCometSpeedChange(parseFloat(e.target.value))}
        style={{ ...rangeStyle, accentColor: isDark ? '#ec4899' : '#db2777' }} />
      {/* A 2D constellation is flat and does not turn: no orbit to offer. */}
      {view !== '2d' && (
        <label style={checkboxLabelStyle} title={t('neural.orbit3dHint')}>
          <input type="checkbox" checked={autoOrbit} onChange={e => onAutoOrbitChange(e.target.checked)} />
          {t('neural.orbit3d')}
        </label>
      )}
      {webglMode && (
        <>
          <label style={labelStyle}>
            <span>{t('neural.autoOrbitSpeed')}</span>
            <span>{autoOrbitSpeed.toFixed(1)}x</span>
          </label>
          <input type="range" min={0.1} max={4.0} step={0.1} value={autoOrbitSpeed}
            onChange={e => onAutoOrbitSpeedChange(parseFloat(e.target.value))}
            style={{ ...rangeStyle, accentColor: TC.ctrlAccent }} />
          <label style={labelStyle}>
            <span>{t('neural.pulseRate') || 'Breathing Rate'}</span>
            <span>{pulseRate.toFixed(1)}x</span>
          </label>
          <input type="range" min={0.0} max={3.0} step={0.1} value={pulseRate}
            onChange={e => onPulseRateChange(parseFloat(e.target.value))}
            style={{ ...rangeStyle, accentColor: isDark ? '#6366f1' : '#4f46e5' }} />
        </>
      )}
    </>
  );
}

/** RENDER & DATA: what is drawn and how it is grouped. */
function renderFold(c: SectionContext): JSX.Element {
  const { t, webglMode, atlasMode, checkboxLabelStyle, view, interVaultOnly, onInterVaultOnlyChange, groupByType, onGroupByTypeChange, groupByVault, onGroupByVaultChange, infiniteDepth, onInfiniteDepthChange } = c;
  return (
    <>
      <label style={checkboxLabelStyle}>
        <input type="checkbox" checked={interVaultOnly} onChange={e => onInterVaultOnlyChange(e.target.checked)} />
        {t('neural.crossVaultOnly')}
      </label>
      {/* The two groupings ARE the atlas's layout — it is grouped by vault
          by construction, and its plots are not force-drawn clusters that
          something else can rearrange. Shown there, they would be two
          switches that change nothing. The same holds for the 2D
          constellation, which already groups by resemblance and names
          its clusters: its forces pulled the nodes out of their islands
          into fat spine bands, and left the relief under empty ground
          (terrain, 2026-09-29). The choice stays stored for the 3D. */}
      {!atlasMode && view !== '2d' && (
        <>
          <label style={checkboxLabelStyle}>
            <input type="checkbox" checked={groupByType} onChange={e => onGroupByTypeChange(e.target.checked)} />
            {t('neural.groupBySpine')}
          </label>
          <label style={checkboxLabelStyle}>
            <input type="checkbox" checked={groupByVault} onChange={e => onGroupByVaultChange(e.target.checked)} />
            {t('neural.groupByVault')}
          </label>
        </>
      )}
      {webglMode && (
        <label style={checkboxLabelStyle}>
          <input type="checkbox" checked={infiniteDepth} onChange={e => onInfiniteDepthChange(e.target.checked)} />
          {t('neural.infiniteDepth')}
        </label>
      )}
    </>
  );
}

/** The legend, by spine or by origin vault. */
function legendFold(c: SectionContext): JSX.Element {
  const { t, TC, legendLens, onLegendLensChange, presentSpines, hiddenSpines, onToggleSpine, presentVaults, hiddenVaults, onToggleVault } = c;
  // [VAULT-LENS] Two lenses over the same legend slot: WHAT the memory is
  // (spine) vs WHERE it comes from (origin vault). Same toggle mechanics.
  const lensTab = (lens: 'spine' | 'vault', label: string) => (
    <button
      onClick={() => onLegendLensChange(lens)}
      style={{
        flex: 1, padding: '3px 0', fontSize: 9, fontFamily: 'monospace',
        letterSpacing: '0.06em', cursor: 'pointer', borderRadius: 5,
        border: `1px solid ${legendLens === lens ? TC.ctrlActiveBorder : TC.ctrlBorder}`,
        background: legendLens === lens ? TC.ctrlActiveBg : 'transparent',
        color: legendLens === lens ? TC.legendTitle : TC.legendCount,
      }}
    >{label}</button>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', gap: 4, marginBottom: 4 }}>
        {lensTab('spine', t('neural.lensSpines') || 'SPINES')}
        {lensTab('vault', t('neural.lensVaults') || 'VAULTS')}
      </div>
      {legendLens === 'spine' && presentSpines.map(({ type, color, count }) => {
        const hidden = hiddenSpines.has(type);
        return (
          <div key={type} onClick={() => onToggleSpine(type)}
            title={t('neural.toggleHint').replace('{count}', String(count))}
            style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', opacity: hidden ? 0.3 : 1, transition: 'opacity 150ms' }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: color, flexShrink: 0, boxShadow: `0 0 5px ${color}88` }} />
            <span style={{ fontSize: 10, fontFamily: 'monospace', color: TC.legendItem, letterSpacing: '0.04em' }}>{spineDisplayName(type, t)}</span>
            <span style={{ fontSize: 9, fontFamily: 'monospace', color: TC.legendCount, marginLeft: 'auto', paddingLeft: 8 }}>{count}</span>
          </div>
        );
      })}
      {legendLens === 'vault' && presentVaults.map(({ id, name, color, count }) => {
        const hidden = hiddenVaults.has(id);
        return (
          <div key={id} onClick={() => onToggleVault(id)}
            title={t('neural.toggleHint').replace('{count}', String(count))}
            style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', opacity: hidden ? 0.3 : 1, transition: 'opacity 150ms' }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: color, flexShrink: 0, boxShadow: `0 0 5px ${color}88` }} />
            <span style={{ fontSize: 10, fontFamily: 'monospace', color: TC.legendItem, letterSpacing: '0.04em' }}>{name}</span>
            <span style={{ fontSize: 9, fontFamily: 'monospace', color: TC.legendCount, marginLeft: 'auto', paddingLeft: 8 }}>{count}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Neural Graph control surface — a small toolbar in the top-right corner, ONE
 * sliding drawer that stacks every settings section as a fold (NeuralDrawer),
 * and the hero formula overlay that showcases the active topology's equation.
 *
 * Until 2026-09-08 this was a right-edge icon rail whose icons each opened a
 * popover anchored to the icon. Seven popovers, seven rectangles over the
 * graph, none of them where the previous one was — the drawer is the answer to
 * "les panneaux right sont pas pratiques".
 */
export default function NeuralGraphControls({
  onClose,
  onReload,
  onHideChrome,
  threshold,
  onThresholdChange,
  linkCount,
  nodeLimit,
  onNodeLimitChange,
  view,
  onViewChange,
  webglRefusal = null,
  atlasShape,
  onAtlasShapeChange,
  atlasMinChars,
  relief2d = true,
  onRelief2dChange,
  onAtlasMinCharsChange,
  atlasHidden,
  interVaultOnly,
  onInterVaultOnlyChange,
  groupByType,
  onGroupByTypeChange,
  groupByVault,
  onGroupByVaultChange,
  autoOrbit,
  onAutoOrbitChange,
  autoOrbitSpeed,
  onAutoOrbitSpeedChange,
  infiniteDepth,
  onInfiniteDepthChange,
  presentSpines,
  hiddenSpines,
  onToggleSpine,
  legendLens,
  onLegendLensChange,
  presentVaults,
  hiddenVaults,
  onToggleVault,
  isDark,
  TC,
  topology,
  onTopologyChange,
  cometSpeed,
  onCometSpeedChange,
  expansionScale,
  onExpansionScaleChange,
  pulseRate,
  onPulseRateChange,
  presets,
  activePresetId,
  onSavePreset,
  onLoadPreset,
  onDeletePreset,
}: NeuralGraphControlsProps) {
  const { t } = useI18n();

  // Which renderer is on decides what every other knob MEANS. Two derived
  // booleans keep the rest of this file reading as it did when the view was one.
  const webglMode = view === '3d';
  const atlasMode = view === 'atlas';

  // The drawer and its folds remember themselves across sessions.
  const [drawerOpen, setDrawerOpen] = useState(() => readDrawerOpen(localStorage));
  const [openSections, setOpenSections] = useState<Set<DrawerSectionKey>>(() => readOpenSections(localStorage));

  const setDrawer = useCallback((open: boolean) => {
    setDrawerOpen(open);
    writeDrawerOpen(localStorage, open);
  }, []);

  const handleToggleSection = useCallback((key: DrawerSectionKey) => {
    setOpenSections(prev => {
      const next = toggleSection(prev, key);
      writeOpenSections(localStorage, next);
      return next;
    });
  }, []);

  const randomOf = (arr: readonly string[], fallback: string): string =>
    arr[Math.floor(Math.random() * arr.length)] ?? fallback;

  // The dice rolls what the eye can tell apart: the figure, its size, the
  // comets. The prime family and seed left the dice with their fold (see
  // `neuralDrawerState`): a roll nobody can see is a control pretending.
  const handleRandomize = () => {
    onTopologyChange(randomOf(TOPOLOGY_OPTIONS, 'cylindrical'));
    onExpansionScaleChange(parseFloat((Math.random() * 2.7 + 0.3).toFixed(1)));
    onCometSpeedChange(parseFloat((Math.random() * 3.0).toFixed(1)));
  };

  // Shared style helpers keep the section bodies terse and consistent.
  const labelStyle: React.CSSProperties = { fontSize: 10, color: TC.ctrlText, fontFamily: 'monospace', display: 'flex', justifyContent: 'space-between', alignItems: 'center' };
  const checkboxLabelStyle: React.CSSProperties = { fontSize: 10, color: TC.ctrlText, fontFamily: 'monospace', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' };
  const selectStyle: React.CSSProperties = {
    width: '100%',
    background: isDark ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.8)',
    border: `1px solid ${TC.ctrlBorder}`,
    borderRadius: 4,
    color: TC.ctrlText,
    fontFamily: 'monospace',
    fontSize: 10,
    padding: '2px 4px',
    outline: 'none',
    cursor: 'pointer',
  };
  const rangeStyle: React.CSSProperties = { width: '100%' };
  const optBg = { background: isDark ? '#141416' : '#fff' };
  const accent = TC.ctrlAccent;

  const sectionTitle: Record<DrawerSectionKey, string> = {
    presets: t('neural.presets') || 'PRESETS',
    density: t('neural.sectionDensity') || 'DENSITY',
    geometry: t('neural.sectionGeometry') || 'GEOMETRY',
    motion: t('neural.sectionMotion') || 'MOTION',
    render: t('neural.sectionRender') || 'RENDER & DATA',
    legend: legendLens === 'vault'
      ? (t('neural.vaultOrigins') || 'ORIGIN VAULTS')
      : (t('neural.spineTypes') || 'SPINE TYPES'),
  };

  const sectionIcon: Record<DrawerSectionKey, ComponentType<{ size?: number | string }>> = {
    presets: Bookmark,
    density: Network,
    geometry: Shapes,
    motion: Orbit,
    render: Layers,
    legend: Palette,
  };

  const renderSection = (section: DrawerSectionKey) => drawerSectionBody(section, {
    t, webglMode, atlasMode, handleRandomize, labelStyle, checkboxLabelStyle, selectStyle, rangeStyle, optBg, accent,
    presets, activePresetId, onSavePreset, onLoadPreset, onDeletePreset, isDark, TC,
    threshold, onThresholdChange, linkCount, nodeLimit, onNodeLimitChange, view, webglRefusal,
    atlasMinChars, onAtlasMinCharsChange, atlasHidden, atlasShape, onAtlasShapeChange, relief2d, onRelief2dChange,
    topology, onTopologyChange, legendLens, onLegendLensChange, expansionScale, onExpansionScaleChange,
    cometSpeed, onCometSpeedChange, autoOrbit, onAutoOrbitChange, autoOrbitSpeed, onAutoOrbitSpeedChange,
    pulseRate, onPulseRateChange, interVaultOnly, onInterVaultOnlyChange, groupByType, onGroupByTypeChange,
    groupByVault, onGroupByVaultChange, infiniteDepth, onInfiniteDepthChange,
    presentSpines, hiddenSpines, onToggleSpine, presentVaults, hiddenVaults, onToggleVault,
  });

  // The view is the first choice, not a checkbox at the bottom of a fold named
  // "Render": which of the two renderers is on decides what every other knob
  // means (a node ceiling of 1 500 or 100 000, hulls or halos). Two named
  // buttons, each with one line saying what that view is FOR.
  const viewChoice = (target: GraphView, label: string, hint: string) => {
    const active = view === target;
    // A view this machine cannot draw is still SHOWN (a missing card reads as a
    // missing feature), switched off, with the reason where its hint was.
    const refused = target === '3d' && webglRefusal !== null;
    return (
      <button
        key={target}
        type="button"
        onClick={() => { if (!active && !refused) onViewChange(target); }}
        aria-pressed={active}
        disabled={refused}
        style={{
          flex: 1, display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start',
          opacity: refused ? 0.55 : 1,
          padding: '7px 9px', cursor: active || refused ? 'default' : 'pointer', textAlign: 'left',
          borderRadius: 7,
          border: `1px solid ${active ? TC.ctrlActiveBorder : TC.ctrlBorder}`,
          background: active ? TC.ctrlActiveBg : 'transparent',
          transition: 'background 150ms ease, border-color 150ms ease',
        }}
      >
        <span style={{ fontSize: 11, fontFamily: 'monospace', fontWeight: 700, letterSpacing: '0.06em', color: active ? accent : TC.legendTitle }}>{label}</span>
        <span style={{ fontSize: 9, fontFamily: 'monospace', lineHeight: 1.35, color: TC.ctrlText, opacity: active ? 1 : 0.75 }}>{hint}</span>
      </button>
    );
  };
  const REFUSAL_COPY: Record<WebGLRefusal, string> = {
    none: t('neural.view3dRefusedNone'),
    software: t('neural.view3dRefusedSoftware'),
    error: t('neural.view3dRefusedError'),
  };
  const VIEW_COPY: Record<GraphView, { label: string; hint: string }> = {
    '3d': { label: t('neural.view3d'), hint: webglRefusal ? REFUSAL_COPY[webglRefusal] : t('neural.view3dHint') },
    '2d': { label: t('neural.view2d'), hint: t('neural.view2dHint').replace('{count}', nodeCeiling('2d', webglRefusal === null).toLocaleString()) },
    atlas: { label: t('neural.viewAtlas'), hint: t('neural.viewAtlasHint') },
  };
  // A column, not a row: three cards across 292 px would get 88 px each, and the
  // one line saying what a view is FOR is the reason the switch reads at all.
  const viewSwitch = (
    <div role="group" aria-label={t('neural.view')} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {GRAPH_VIEWS.map(v => viewChoice(v, VIEW_COPY[v].label, VIEW_COPY[v].hint))}
    </div>
  );

  // MOTION is not shown in the atlas: the comets, the orbit and the breathing
  // all belong to a picture that moves, and nothing in the atlas does — every
  // one of them would be a control the human moves while nothing answers.
  // GEOMETRY stays, saying the one thing that IS a choice there (above).
  const HIDDEN_IN_ATLAS: ReadonlyArray<DrawerSectionKey> = ['motion'];
  const sections: DrawerSection[] = (Object.keys(sectionIcon) as DrawerSectionKey[])
    .filter(key => !(atlasMode && HIDDEN_IN_ATLAS.includes(key)))
    .map(key => ({
      key,
      title: sectionTitle[key],
      Icon: sectionIcon[key],
      body: renderSection(key),
    }));

  // The toolbar's four verbs. It slides left with the drawer so it is never
  // covered by the panel it opens.
  const toolButton = (
    onClick: () => void, label: string, Icon: ComponentType<{ size?: number | string }>,
    opts: { color?: string; pressed?: boolean } = {},
  ) => (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={opts.pressed}
      style={{
        width: 30,
        height: 30,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: opts.pressed ? TC.ctrlActiveBg : 'transparent',
        border: 'none',
        borderRadius: 7,
        color: opts.pressed ? accent : (opts.color ?? TC.ctrlText),
        cursor: 'pointer',
        transition: 'background 150ms ease, color 150ms ease',
      }}
    >
      <Icon size={16} />
    </button>
  );

  return (
    <>
      {/* Bottom-left slot. In the atlas the formula would be the equation of a
          figure nothing is drawing, so the space says what the two gestures
          nobody can guess are instead. */}
      {atlasMode ? (
        <div
          style={{
            position: 'absolute', left: 26, bottom: 24, maxWidth: 440,
            fontFamily: 'monospace', fontSize: 10, lineHeight: 1.6,
            color: TC.ctrlText, opacity: 0.65, pointerEvents: 'none', userSelect: 'none',
          }}
        >
          {t('neural.atlasHintNav')}
        </div>
      ) : view === '2d' ? null : (
        // The formula of the 3D figure. Not under the 2D constellation: it
        // described a shape that view no longer draws (terrain, 2026-09-29).
        <FormulaHero topology={topology} isDark={isDark} t={t} />
      )}

      {/* Top-right toolbar */}
      <div
        role="toolbar"
        aria-label={t('neural.controls')}
        style={{
          position: 'absolute',
          top: 8,
          right: drawerOpen ? DRAWER_WIDTH + 8 : 8,
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          padding: 3,
          background: TC.ctrlBg,
          border: `1px solid ${TC.ctrlBorder}`,
          borderRadius: 9,
          backdropFilter: 'blur(10px)',
          pointerEvents: 'auto',
          transition: 'right 260ms cubic-bezier(0.16,1,0.3,1)',
          zIndex: 6,
        }}
      >
        {toolButton(() => setDrawer(!drawerOpen), t('neural.controls'), SlidersHorizontal, { pressed: drawerOpen })}
        {/* The current view, in letters, even with the drawer closed — and one
            press flips it. "3D"/"2D" is the whole label: a glyph would have to
            be learned, the letters are read. */}
        <button
          type="button"
          onClick={() => onViewChange(nextGraphView(view, webglRefusal === null))}
          title={`${VIEW_COPY[view].label} → ${VIEW_COPY[nextGraphView(view, webglRefusal === null)].label}`}
          aria-label={t('neural.view')}
          style={{
            height: 30, minWidth: 34, padding: '0 8px', display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'transparent', border: 'none', borderRadius: 7, cursor: 'pointer',
            color: accent, fontSize: 11, fontFamily: 'monospace', fontWeight: 700, letterSpacing: '0.08em',
          }}
        >{viewChipLabel(view)}</button>
        {toolButton(onReload, t('neural.reload'), RotateCw, { color: isDark ? '#00e676' : '#145A24' })}
        {toolButton(onHideChrome, t('neural.graphOnly'), EyeOff)}
        {onClose && toolButton(onClose, t('neural.close'), X, { color: '#94a3b8' })}
      </div>

      <NeuralDrawer
        open={drawerOpen}
        onClose={() => setDrawer(false)}
        title={t('neural.controls')}
        closeLabel={t('neural.close')}
        sections={sections}
        openSections={openSections}
        onToggleSection={handleToggleSection}
        isDark={isDark}
        TC={TC}
        header={viewSwitch}
      />
    </>
  );
}
