// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraphControls.renderSection, pinned before it is split (CONVENTIONS §4.3).
 *
 * The controls are rendered with the drawer open and every fold unfolded, in
 * the three views, both lenses, both themes, a refused 3D, the brain figure,
 * the atlas floor off and on, and every switch of the render fold flipped.
 * Recorded per scenario: the drawer's HTML, then the call each control makes
 * when it is used (every slider pushed to its top, every box ticked, the
 * figure picked, the plot shapes, the lens tabs, the legend rows, the dice).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, afterEach, vi } from 'vitest';
import { join } from 'node:path';
import { render, fireEvent, cleanup, screen } from '@testing-library/react';
import NeuralGraphControls from './NeuralGraphControls';
import { DRAWER_OPEN_KEY, DRAWER_SECTIONS_KEY, DRAWER_SECTION_KEYS } from './neuralDrawerState';
import { NEURAL_PALETTE_DARK, NEURAL_PALETTE_LIGHT } from './neuralGraphPalette';
import { nodeCeiling } from './graphView';
import { checkGolden, playTwice } from '../../testing/goldenKit';

type Props = React.ComponentProps<typeof NeuralGraphControls>;

interface Scenario { name: string; props: Partial<Props> }

const SPINES = [
  { type: 'DECISION', color: '#ff0000', count: 12 },
  { type: 'concept', color: '#00ff00', count: 3 },
  { type: 'EMOTION', color: '#0000ff', count: 1 },
];
const VAULTS = [
  { id: 'v1', name: 'NOTES', color: '#123456', count: 40 },
  { id: 'v2', name: 'CODE', color: '#654321', count: 7 },
];

const SCENARIOS: Scenario[] = [
  { name: '3d dark, helix, spine lens', props: { view: '3d', topology: 'cylindrical', presentSpines: SPINES, hiddenSpines: new Set(['concept']) } },
  { name: '3d brain, spine lens: the vault switch shows', props: { view: '3d', topology: 'brain', presentSpines: SPINES } },
  { name: '3d brain, vault lens', props: { view: '3d', topology: 'brain', legendLens: 'vault', presentVaults: VAULTS, hiddenVaults: new Set(['v2']) } },
  { name: '3d refused, unlimited nodes', props: { view: '3d', webglRefusal: 'software', nodeLimit: nodeCeiling('3d', true) } },
  { name: '3d no webgl at all', props: { view: '3d', webglRefusal: 'none', topology: 'lorenz', expansionScale: 2.35, cometSpeed: 0, pulseRate: 2.5, autoOrbitSpeed: 3.9 } },
  { name: '3d every switch on', props: { view: '3d', interVaultOnly: true, groupByType: true, groupByVault: true, infiniteDepth: true, autoOrbit: false } },
  { name: '2d light, relief off', props: { view: '2d', isDark: false, TC: NEURAL_PALETTE_LIGHT, relief2d: false } },
  { name: '2d with no relief handler', props: { view: '2d', onRelief2dChange: undefined, legendLens: 'vault', presentVaults: VAULTS } },
  { name: 'atlas, floor off, rect', props: { view: 'atlas', atlasShape: 'rect', atlasMinChars: 0, atlasHidden: 0 } },
  { name: 'atlas light, floor on, disc', props: { view: 'atlas', atlasShape: 'disc', atlasMinChars: 1250, atlasHidden: 4321, isDark: false, TC: NEURAL_PALETTE_LIGHT } },
  { name: 'empty title keys fall back', props: { view: '3d', threshold: 0.05, linkCount: 0, nodeLimit: 1 } },
];

function mount(journal: unknown[][], overrides: Partial<Props>): void {
  const spy = (name: string) => (...args: unknown[]) => { journal.push([name, ...args]); };
  const props: Props = {
    onReload: spy('onReload'),
    onHideChrome: spy('onHideChrome'),
    threshold: 0.72, onThresholdChange: spy('onThresholdChange'),
    linkCount: 12,
    nodeLimit: 400, onNodeLimitChange: spy('onNodeLimitChange'),
    view: '2d', onViewChange: spy('onViewChange'),
    atlasShape: 'rect', onAtlasShapeChange: spy('onAtlasShapeChange'),
    atlasMinChars: 0, onAtlasMinCharsChange: spy('onAtlasMinCharsChange'),
    atlasHidden: 0,
    relief2d: true, onRelief2dChange: spy('onRelief2dChange'),
    interVaultOnly: false, onInterVaultOnlyChange: spy('onInterVaultOnlyChange'),
    groupByType: false, onGroupByTypeChange: spy('onGroupByTypeChange'),
    groupByVault: false, onGroupByVaultChange: spy('onGroupByVaultChange'),
    autoOrbit: true, onAutoOrbitChange: spy('onAutoOrbitChange'),
    autoOrbitSpeed: 0.8, onAutoOrbitSpeedChange: spy('onAutoOrbitSpeedChange'),
    infiniteDepth: false, onInfiniteDepthChange: spy('onInfiniteDepthChange'),
    presentSpines: [], hiddenSpines: new Set(), onToggleSpine: spy('onToggleSpine'),
    legendLens: 'spine', onLegendLensChange: spy('onLegendLensChange'),
    presentVaults: [], hiddenVaults: new Set(), onToggleVault: spy('onToggleVault'),
    isDark: true, TC: NEURAL_PALETTE_DARK,
    topology: 'cylindrical', onTopologyChange: spy('onTopologyChange'),
    cometSpeed: 1, onCometSpeedChange: spy('onCometSpeedChange'),
    expansionScale: 1, onExpansionScaleChange: spy('onExpansionScaleChange'),
    pulseRate: 1, onPulseRateChange: spy('onPulseRateChange'),
    presets: [], activePresetId: '', onSavePreset: spy('onSavePreset'), onLoadPreset: spy('onLoadPreset'), onDeletePreset: spy('onDeletePreset'),
    ...overrides,
  };
  render(<NeuralGraphControls {...props} />);
}

/** Every control of the folds, used once, in document order. */
function exerciseEveryControl(drawer: HTMLElement, journal: unknown[][]): void {
  for (const input of [...drawer.querySelectorAll('input')]) {
    journal.push(['use', input.type, input.getAttribute('max')]);
    if (input.type === 'range') fireEvent.change(input, { target: { value: input.getAttribute('max') ?? '1' } });
    else if (input.type === 'checkbox') fireEvent.click(input);
  }
  for (const select of [...drawer.querySelectorAll('select')]) {
    journal.push(['use', 'select', select.value]);
    fireEvent.change(select, { target: { value: 'lorenz' } });
    fireEvent.keyDown(select, { key: 'ArrowDown' });
  }
  for (const button of [...drawer.querySelectorAll('button')]) {
    // Fold headers would fold the very bodies being exercised; they are not renderSection's.
    if (button.hasAttribute('aria-expanded')) continue;
    journal.push(['use', 'button', button.textContent, button.getAttribute('aria-pressed')]);
    fireEvent.click(button);
  }
  for (const row of [...drawer.querySelectorAll('div[title]')]) {
    journal.push(['use', 'row', row.getAttribute('title'), row.textContent]);
    fireEvent.click(row);
  }
}

function play(s: Scenario): unknown {
  cleanup();
  localStorage.clear();
  localStorage.setItem(DRAWER_OPEN_KEY, 'true');
  localStorage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify([...DRAWER_SECTION_KEYS]));
  let k = 0;
  const random = vi.spyOn(Math, 'random').mockImplementation(() => ((k++ * 0.37) % 1));
  const journal: unknown[][] = [];
  try {
    mount(journal, s.props);
    const drawer = screen.getByTestId('neural-drawer');
    const html = drawer.innerHTML;
    exerciseEveryControl(drawer, journal);
    return { html, journal };
  } finally {
    random.mockRestore();
  }
}

const GOLDEN = join(__dirname, 'NeuralGraphControls.renderSection.golden.json');

afterEach(() => { cleanup(); localStorage.clear(); });

describe('NeuralGraphControls.renderSection, pinned (golden)', () => {
  it('every fold renders and answers exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
