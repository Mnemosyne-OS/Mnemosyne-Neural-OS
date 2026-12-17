// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraphControls — the cable between the toolbar, the drawer and what is
 * remembered.
 *
 * `NeuralDrawer.test.tsx` proves the panel and the storage helpers each do
 * their part. This file proves the controls WIRE them: pressing the toolbar
 * toggle writes the open flag, unfolding a section writes the fold list, the
 * eye button asks for the chrome to go, and the brain figure surfaces its
 * one-click lens switch. Every piece here was individually fine before the
 * component ever called it — a green helper test says nothing about a caller
 * that forgot to.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import NeuralGraphControls from './NeuralGraphControls';
import { DRAWER_OPEN_KEY, DRAWER_SECTIONS_KEY } from './neuralDrawerState';
import { NEURAL_PALETTE_DARK } from './neuralGraphPalette';

function mount(overrides: Partial<React.ComponentProps<typeof NeuralGraphControls>> = {}) {
  const onHideChrome = vi.fn();
  const onLegendLensChange = vi.fn();
  const props: React.ComponentProps<typeof NeuralGraphControls> = {
    onReload: vi.fn(),
    onHideChrome,
    threshold: 0.72, onThresholdChange: vi.fn(),
    linkCount: 12,
    nodeLimit: 400, onNodeLimitChange: vi.fn(),
    view: '2d', onViewChange: vi.fn(),
    atlasShape: 'rect', onAtlasShapeChange: vi.fn(),
    atlasMinChars: 0, onAtlasMinCharsChange: vi.fn(),
    atlasHidden: 0,
    interVaultOnly: false, onInterVaultOnlyChange: vi.fn(),
    groupByType: false, onGroupByTypeChange: vi.fn(),
    groupByVault: false, onGroupByVaultChange: vi.fn(),
    autoOrbit: true, onAutoOrbitChange: vi.fn(),
    autoOrbitSpeed: 0.8, onAutoOrbitSpeedChange: vi.fn(),
    infiniteDepth: false, onInfiniteDepthChange: vi.fn(),
    presentSpines: [], hiddenSpines: new Set(), onToggleSpine: vi.fn(),
    legendLens: 'spine', onLegendLensChange,
    presentVaults: [], hiddenVaults: new Set(), onToggleVault: vi.fn(),
    isDark: true, TC: NEURAL_PALETTE_DARK,
    topology: 'cylindrical', onTopologyChange: vi.fn(),
    cometSpeed: 1, onCometSpeedChange: vi.fn(),
    expansionScale: 1, onExpansionScaleChange: vi.fn(),
    pulseRate: 1, onPulseRateChange: vi.fn(),
    presets: [], activePresetId: '', onSavePreset: vi.fn(), onLoadPreset: vi.fn(), onDeletePreset: vi.fn(),
    ...overrides,
  };
  const utils = render(<NeuralGraphControls {...props} />);
  return { ...utils, onHideChrome, onLegendLensChange };
}

describe('NeuralGraphControls — toolbar and drawer wiring', () => {
  beforeEach(() => { localStorage.clear(); cleanup(); });

  it('opens the drawer from the toolbar and remembers it', () => {
    mount();
    const drawer = screen.getByTestId('neural-drawer');
    expect(drawer.getAttribute('aria-hidden')).toBe('true');

    const toggle = screen.getByRole('button', { name: 'Graph settings', pressed: false });
    fireEvent.click(toggle);

    expect(drawer.getAttribute('aria-hidden')).toBe('false');
    expect(localStorage.getItem(DRAWER_OPEN_KEY)).toBe('true');
    expect(screen.getByRole('button', { name: 'Graph settings', pressed: true })).toBeTruthy();
  });

  it('reopens on the remembered state', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    mount();
    expect(screen.getByTestId('neural-drawer').getAttribute('aria-hidden')).toBe('false');
  });

  it('writes the folds when a section header is pressed', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    mount();
    // MOTION is folded by default; pressing it unfolds it and the list is written.
    fireEvent.click(screen.getByRole('button', { name: /MOTION/ }));
    const stored = JSON.parse(localStorage.getItem(DRAWER_SECTIONS_KEY) ?? '[]') as string[];
    expect(stored).toContain('motion');
    expect(screen.getByRole('button', { name: /MOTION/ }).getAttribute('aria-expanded')).toBe('true');
  });

  it('asks for the chrome to go from the eye button', () => {
    const { onHideChrome } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Graph only' }));
    expect(onHideChrome).toHaveBeenCalledTimes(1);
  });

  it('offers the vault lens beside the brain figure, and only when the lens is not already vault', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    const { onLegendLensChange } = mount({ view: '3d', topology: 'brain' });
    fireEvent.click(screen.getByRole('button', { name: 'Colour by vault' }));
    expect(onLegendLensChange).toHaveBeenCalledWith('vault');

    cleanup();
    mount({ view: '3d', topology: 'brain', legendLens: 'vault' });
    expect(screen.queryByRole('button', { name: 'Colour by vault' })).toBeNull();
    expect(screen.getByText(/Each vault occupies a lobe/)).toBeTruthy();

    cleanup();
    mount({ view: '3d', topology: 'spherical' });
    expect(screen.queryByText(/Each vault occupies a lobe/)).toBeNull();
  });

  it('has no prime-numbers fold — judged to have no visible effect on the graph', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    mount();
    expect(screen.queryByRole('button', { name: /PRIME/ })).toBeNull();
    expect(screen.getAllByRole('button', { expanded: false }).length + screen.getAllByRole('button', { expanded: true }).length).toBe(6);
  });

  it('names the three views and switches between them from the drawer header and the toolbar', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    const onViewChange = vi.fn();
    mount({ view: '3d', onViewChange });

    // The header: 3D is the pressed one, pressing another asks for that one.
    expect(screen.getByRole('button', { name: /3D · Space/, pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /2D · Reading/, pressed: false }));
    expect(onViewChange).toHaveBeenCalledWith('2d');
    fireEvent.click(screen.getByRole('button', { name: /Atlas · Browse/, pressed: false }));
    expect(onViewChange).toHaveBeenLastCalledWith('atlas');

    // Pressing the view already on asks for nothing — no reload for no change.
    fireEvent.click(screen.getByRole('button', { name: /3D · Space/, pressed: true }));
    expect(onViewChange).toHaveBeenCalledTimes(2);

    // The toolbar chip reads the view in letters and CYCLES: 3d → 2d → atlas.
    const chip = screen.getByRole('button', { name: 'View' });
    expect(chip.textContent).toBe('3D');
    fireEvent.click(chip);
    expect(onViewChange).toHaveBeenLastCalledWith('2d');

    // The old checkbox is gone from the Render fold.
    expect(screen.queryByLabelText(/WebGL/)).toBeNull();
  });

  it('the chip cycles all the way round, so the third view is reachable without the drawer', () => {
    const onViewChange = vi.fn();
    mount({ view: 'atlas', onViewChange });
    const chip = screen.getByRole('button', { name: 'View' });
    expect(chip.textContent).toBe('ATLAS');
    fireEvent.click(chip);
    expect(onViewChange).toHaveBeenLastCalledWith('3d');
  });

  it('on a machine without WebGL, keeps the 3D card in view, switched off, saying why', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    const onViewChange = vi.fn();
    mount({ view: '2d', onViewChange, webglRefusal: 'software' });
    const card = screen.getByRole('button', { name: /3D · Space/ }) as HTMLButtonElement;
    expect(card.disabled).toBe(true);
    expect(card.textContent).toMatch(/software rendering/);
    fireEvent.click(card);
    expect(onViewChange).not.toHaveBeenCalled();

    // The chip skips it. From the atlas the next view would be 3D; here it is 2D.
    cleanup();
    mount({ view: 'atlas', onViewChange, webglRefusal: 'software' });
    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    expect(onViewChange).toHaveBeenLastCalledWith('2d');
  });

  it('says how many nodes the 2D view holds on THIS machine', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    // Digits only: the thousands separator depends on the machine's locale.
    const digits = () => (screen.getByRole('button', { name: /2D · Reading/ }).textContent ?? '').replace(/\D/g, '');
    mount({ view: '2d' });
    expect(digits()).toBe('210000');
    cleanup();
    mount({ view: '2d', webglRefusal: 'none' });
    expect(digits()).toBe('21500');
  });

  it('offers no grouping over the 2D constellation, and keeps it in 3D', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    localStorage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify(['render']));
    const groupBoxes = () => screen.queryAllByRole('checkbox').filter((b) => /Group/.test(b.parentElement?.textContent ?? ''));
    mount({ view: '2d', groupByType: true });
    expect(groupBoxes()).toHaveLength(0);
    cleanup();
    mount({ view: '3d' });
    expect(groupBoxes()).toHaveLength(2);
  });

  it('in 2D, says what the constellation means and offers its relief instead of a figure', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    localStorage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify(['geometry', 'motion']));
    const onRelief2dChange = vi.fn();
    mount({ view: '2d', relief2d: true, onRelief2dChange });
    expect(screen.queryByDisplayValue('Cylindrical Helix')).toBeNull();
    expect(screen.getByText(/a cluster is a subject/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Relief under the map' }));
    expect(onRelief2dChange).toHaveBeenCalledWith(false);
    // A flat constellation does not turn: no 3D orbit to offer (and in 3D there is).
    expect(screen.queryByText('3D Auto-Orbit')).toBeNull();
    cleanup();
    mount({ view: '3d' });
    expect(screen.getByText('3D Auto-Orbit')).toBeTruthy();
  });

  it('shows the 3D figure formula over a figure, and none over the 2D constellation', () => {
    mount({ view: '3d' });
    expect(screen.getByTestId('formula-hero')).toBeTruthy();
    cleanup();
    mount({ view: '2d' });
    expect(screen.queryByTestId('formula-hero')).toBeNull();
  });

  it('gives each refusal its own sentence', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    const text = (r: 'none' | 'software' | 'error') => {
      cleanup();
      mount({ view: '2d', webglRefusal: r });
      return screen.getByRole('button', { name: /3D · Space/ }).textContent;
    };
    const lines = new Set([text('none'), text('software'), text('error')]);
    expect(lines.size).toBe(3);
  });

  it('shows the atlas no control that the atlas cannot answer', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    // The RENDER fold has to be OPEN, or its checkboxes are absent from the DOM
    // for a reason that has nothing to do with the view — and the three
    // assertions below would pass without proving anything.
    localStorage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify(['render']));
    mount({ view: 'atlas' });

    // MOTION belongs to a picture that moves; nothing in the atlas does.
    expect(screen.queryByRole('button', { name: /MOTION/ })).toBeNull();
    // GEOMETRY stays: in the atlas it says the plot shape instead of the figure.
    expect(screen.getByRole('button', { name: /GEOMETRY/ })).toBeTruthy();
    expect(screen.getAllByRole('button', { expanded: false }).length
      + screen.getAllByRole('button', { expanded: true }).length).toBe(5);

    // The two groupings ARE the atlas's own layout.
    expect(screen.queryByLabelText(/Group by/)).toBeNull();
    expect(screen.queryByText('Group by vault')).toBeNull();
    expect(screen.queryByText('Group by spine')).toBeNull();
    // The cross-vault filter still decides which cables are drawn, so it stays.
    expect(screen.getByText('Cross-vault only')).toBeTruthy();
  });

  it('says what the atlas is a map OF, beside the slider that bounds it', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    localStorage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify(['density']));
    mount({ view: 'atlas', nodeLimit: 1200 });

    expect(screen.getByText(/sample per vault/)).toBeTruthy();
    expect(screen.getByText(/never the whole of a vault/)).toBeTruthy();
    // The node slider's ceiling is the atlas's, not the 2D one it replaced.
    const slider = screen.getAllByRole('slider').find(el => el.getAttribute('max') === '6000');
    expect(slider).toBeTruthy();
  });

  it('keeps the formula watermark out of the atlas and puts the two gestures there instead', () => {
    mount({ view: 'atlas' });
    expect(screen.getByText(/double-click empty space/)).toBeTruthy();

    cleanup();
    mount({ view: '2d' });
    expect(screen.queryByText(/double-click empty space/)).toBeNull();
  });

  it('lists the brain first among the figures', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    mount({ view: '3d' });
    const select = screen.getByDisplayValue('Cylindrical Helix') as HTMLSelectElement;
    expect(select.options[0]?.value).toBe('brain');
  });

  it('offers the plot shape where the figure used to be, and only in the atlas', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    localStorage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify(['geometry']));
    const onAtlasShapeChange = vi.fn();
    mount({ view: 'atlas', onAtlasShapeChange });

    // No figure to choose in the atlas: the layout IS the board.
    expect(screen.queryByDisplayValue('Cylindrical Helix')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Discs', pressed: false }));
    expect(onAtlasShapeChange).toHaveBeenCalledWith('disc');

    // Pressing the shape already on asks for nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Grids', pressed: true }));
    expect(onAtlasShapeChange).toHaveBeenCalledTimes(1);

    cleanup();
    mount({ view: '2d' });
    expect(screen.queryByRole('button', { name: 'Discs' })).toBeNull();
  });

  it('says in characters what the size floor is, and how many it is holding back', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    localStorage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify(['density']));
    const onAtlasMinCharsChange = vi.fn();
    mount({ view: 'atlas', atlasMinChars: 300, atlasHidden: 42, onAtlasMinCharsChange });

    expect(screen.getByText('300 chars')).toBeTruthy();
    // 🎭 The number is SAID: a filter that quietly removes memories from a map of
    // what you have is the map lying by omission.
    expect(screen.getByText('42 held back by the size floor')).toBeTruthy();

    const slider = screen.getAllByRole('slider').find(el => el.getAttribute('max') === '4000');
    expect(slider).toBeTruthy();
    fireEvent.change(slider!, { target: { value: '500' } });
    expect(onAtlasMinCharsChange).toHaveBeenCalledWith(500);
  });

  it('says so when the floor is holding nothing back, and disappears outside the atlas', () => {
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    localStorage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify(['density']));
    mount({ view: 'atlas', atlasMinChars: 0, atlasHidden: 0 });
    expect(screen.getByText('all')).toBeTruthy();
    expect(screen.getByText('Nothing held back')).toBeTruthy();

    cleanup();
    mount({ view: '2d', atlasHidden: 7 });
    expect(screen.queryByText(/held back/)).toBeNull();
  });
});

describe('NeuralGraphControls — the node slider cannot go under the floor of the view', () => {
  beforeEach(() => {
    localStorage.clear(); cleanup();
    localStorage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify(['density']));
  });

  // The atlas raises any limit under 1 200 at the next mount. A slider that let
  // the human set 500 there made a choice the app then overwrote without a word.
  it('starts the atlas slider at its floor', () => {
    const { container } = mount({ view: 'atlas', nodeLimit: 1200 });
    const slider = [...container.querySelectorAll('input[type=range]')].find(s => s.getAttribute('max') === '6000');
    expect(slider?.getAttribute('min')).toBe('1200');
  });

  it('keeps the 2D slider at 50, up to the ceiling of whoever draws it', () => {
    const { container } = mount({ view: '2d', nodeLimit: 400 });
    const gl = [...container.querySelectorAll('input[type=range]')].find(s => s.getAttribute('max') === '10000');
    expect(gl?.getAttribute('min')).toBe('50');
    cleanup();
    const refused = mount({ view: '2d', nodeLimit: 400, webglRefusal: 'none' }).container;
    const canvas = [...refused.querySelectorAll('input[type=range]')].find(s => s.getAttribute('max') === '1500');
    expect(canvas?.getAttribute('min')).toBe('50');
  });
});
