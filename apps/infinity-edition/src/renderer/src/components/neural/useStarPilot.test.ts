// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useStarPilot, readArcadePrefs, ARCADE_STORAGE_KEY, ARCADE_PANEL_ATTR, type StarPilotInputs } from './useStarPilot';
import { MIN_VAULT_LABEL_NODES } from './neuralGraphFrame';
import { islandAltitude, CHASE } from './starPilot';
import { minimapRect } from './starPilot';
import type { GraphLink, GraphNode } from './neuralTypes';
import type { ProjectedNode } from './canvasGraphTypes';
import { bonusOfColor } from './arcadeSpines';

// A manual rAF: each `frames(n)` runs n frames, 16.7 ms apart.
let queue: FrameRequestCallback[] = [];
let clock = 0;
function frames(n: number) {
  for (let i = 0; i < n; i++) {
    const q = queue;
    queue = [];
    clock += 1000 / 60;
    for (const cb of q) cb(clock);
  }
}

beforeEach(() => {
  queue = [];
  clock = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queue.push(cb); return queue.length; });
  vi.stubGlobal('cancelAnimationFrame', () => { queue = []; });
});
afterEach(() => { vi.unstubAllGlobals(); localStorage.removeItem(ARCADE_STORAGE_KEY); });

const node = (id: number, vaultId: string, x: number, y: number): GraphNode =>
  ({ id, vaultId, vaultName: vaultId.toUpperCase(), label: `m${id}`, spineType: 'NOTE', x, y, z: 0, degree: 1 } as unknown as GraphNode);

function setup(over: Partial<StarPilotInputs> = {}) {
  // A real canvas: the pilot listens to its wheel.
  const canvas = Object.assign(document.createElement('canvas'), { width: 800, height: 600 });
  // Island A: MIN_VAULT_LABEL_NODES stars around (200, 0); island B: as many around (-300, 100).
  const nodes: GraphNode[] = [];
  for (let i = 0; i < MIN_VAULT_LABEL_NODES; i++) nodes.push(node(i + 1, 'a', 200 + i, 0));
  for (let i = 0; i < MIN_VAULT_LABEL_NODES - 1; i++) nodes.push(node(100 + i, 'b', -300 + i, 100));
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const transform = { x: 400, y: 300, scale: 1 };
  const projMap = new Map<number, { sx: number; sy: number }>();
  const drawn: ProjectedNode[] = [];
  const transformRef = { current: transform };
  // Reads the LIVE camera: the pilot replaces the object, it does not mutate it.
  const project = () => {
    const cam = transformRef.current;
    projMap.clear();
    drawn.length = 0;
    for (const n of nodes) {
      const sx = cam.x + n.x * cam.scale, sy = cam.y + n.y * cam.scale;
      projMap.set(n.id, { sx, sy });
      drawn.push({ n, sx, sy, sz: 0, scale3: 1, r3: 2 });
    }
  };
  project();
  const links: GraphLink[] = [
    { source: 1, target: 100, weight: 0.9, flowOffset: 0, interVault: true },
    { source: 1, target: 2, weight: 0.3, flowOffset: 0, interVault: false },
  ];
  const refs = {
    canvasRef: { current: canvas },
    transformRef,
    projMapRef: { current: projMap },
    drawnRef: { current: drawn as ReadonlyArray<ProjectedNode> | null },
    linksRef: { current: links },
    nodeMapRef: { current: nodeMap },
    hoveredRef: { current: null as number | null },
    highlightedLinkRef: { current: null as { sourceId: number; targetId: number; age: number } | null },
    arcadeLabels: { score: 'S', best: 'B', over: 'O', newBest: 'N', again: 'A', ready: 'R', down: 'DOWN', chain: 'CHAIN', weapon: { base: 'GUN', spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER' }, pickup: { spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER', bomb: 'BOMB', shield: 'LIFE', drone: 'DRONE', orb: 'ORB', homing: 'HOMING' } },
  };
  const inputs: StarPilotInputs = { active: true, focused: true, chromeHidden: false, ...refs, ...over };
  const hook = renderHook((p: StarPilotInputs) => useStarPilot(p), { initialProps: inputs });
  // The camera the frame would project with: re-projected after each step.
  const run = (n: number) => { for (let i = 0; i < n; i++) { frames(1); project(); } };
  return { hook, refs, inputs, run, nodeMap };
}

function key(type: 'keydown' | 'keyup', code: string, extra: Partial<KeyboardEventInit> = {}, target?: HTMLElement) {
  const e = new KeyboardEvent(type, { code, key: extra.key ?? code, bubbles: true, cancelable: true, ...extra });
  act(() => { (target ?? window).dispatchEvent(e); });
  return e;
}

describe('useStarPilot', () => {
  it('an arrow shows the ship at the centre and claims the key', () => {
    const { hook, refs } = setup();
    const e = key('keydown', 'ArrowRight');
    expect(e.defaultPrevented).toBe(true);
    expect(hook.result.current.piloting).toBe(true);
    const s = hook.result.current.pilotRef.current!.state;
    // The camera's centre, in world units.
    expect([s.x, s.y]).toEqual([0, 0]);
    expect(refs.hoveredRef.current).toBeNull();
  });

  it('flies right while the key is held, the camera follows, and it locks the star it reaches', () => {
    const { hook, refs, run } = setup();
    const s = hook.result.current.pilotRef.current!.state;
    key('keydown', 'KeyD');
    // Let go at 150: the ship drifts on (~55 units at top speed) into island A.
    for (let i = 0; i < 100 && s.x < 150; i++) run(1);
    key('keyup', 'KeyD');
    run(200);
    expect(s.x).toBeGreaterThan(180);
    // Centred again once the ship stopped.
    const cam = refs.transformRef.current;
    expect(cam.x + s.x * cam.scale).toBeCloseTo(400, 0);
    expect(s.lockedId).not.toBeNull();
    expect(refs.hoveredRef.current).toBe(s.lockedId);
  });

  it('never takes a key typed into a field', () => {
    const { hook } = setup();
    const input = document.createElement('input');
    document.body.appendChild(input);
    const e = key('keydown', 'KeyW', {}, input);
    expect(e.defaultPrevented).toBe(false);
    expect(hook.result.current.piloting).toBe(false);
    input.remove();
  });

  it('listens to nothing when the map does not have the pointer, or is not a constellation', () => {
    for (const over of [{ focused: false }, { active: false }]) {
      const { hook } = setup(over);
      expect(key('keydown', 'ArrowUp').defaultPrevented).toBe(false);
      expect(hook.result.current.piloting).toBe(false);
      hook.unmount();
    }
  });

  it('a digit flies to that island, largest first, and zooms onto it', () => {
    const { hook, run } = setup();
    key('keydown', 'Digit1');
    run(200);
    const s = hook.result.current.pilotRef.current!.state;
    expect(s.x).toBeCloseTo(200 + (MIN_VAULT_LABEL_NODES - 1) / 2, 3);
    // Island B has fewer stars than the label floor: there is no key 2.
    expect(key('keydown', 'Digit2').defaultPrevented).toBe(false);
  });

  it('Tab follows the strongest cord and lights it; Shift+Tab comes back', () => {
    const { hook, refs, run } = setup();
    const s = hook.result.current.pilotRef.current!.state;
    key('keydown', 'Digit1');
    // Park right on star 1.
    s.flight = { x: 200, y: 0, scale: null };
    run(200);
    expect(s.lockedId).toBe(1);
    const tab = key('keydown', 'Tab', { key: 'Tab' });
    expect(tab.defaultPrevented).toBe(true);
    expect(refs.highlightedLinkRef.current).toMatchObject({ sourceId: 1, targetId: 100 });
    run(200);
    expect(s.lockedId).toBe(100);
    key('keydown', 'Tab', { key: 'Tab', shiftKey: true });
    run(200);
    expect(s.lockedId).toBe(1);
  });

  it('leaves Tab to the focus order when there is no cord to follow', () => {
    const { hook, run } = setup();
    // Piloting, parked at the centre of the camera: no star within reach.
    key('keydown', 'ArrowUp');
    key('keyup', 'ArrowUp');
    run(200);
    expect(hook.result.current.piloting).toBe(true);
    expect(hook.result.current.pilotRef.current!.state.lockedId).toBeNull();
    expect(key('keydown', 'Tab', { key: 'Tab' }).defaultPrevented).toBe(false);
  });

  it('Enter opens the locked star', () => {
    const { hook, run, nodeMap } = setup();
    const open = vi.fn();
    window.addEventListener('mnemo:neural-open-node', open);
    key('keydown', 'Digit1');
    hook.result.current.pilotRef.current!.state.flight = { x: 200, y: 0, scale: null };
    run(200);
    key('keydown', 'Enter', { key: 'Enter' });
    expect(open).toHaveBeenCalledTimes(1);
    expect((open.mock.calls[0]![0] as CustomEvent).detail.node).toBe(nodeMap.get(1));
    // Enter on a focused button presses the button, and opens nothing.
    const button = document.createElement('button');
    document.body.appendChild(button);
    key('keydown', 'Enter', { key: 'Enter' }, button);
    expect(open).toHaveBeenCalledTimes(1);
    button.remove();
    window.removeEventListener('mnemo:neural-open-node', open);
  });

  it('Escape puts the ship away — but not while it is bringing the chrome back', () => {
    const { hook, inputs } = setup();
    key('keydown', 'ArrowUp');
    hook.rerender({ ...inputs, chromeHidden: true });
    key('keydown', 'Escape', { key: 'Escape' });
    expect(hook.result.current.piloting).toBe(true);
    hook.rerender({ ...inputs, chromeHidden: false });
    key('keydown', 'Escape', { key: 'Escape' });
    expect(hook.result.current.piloting).toBe(false);
  });

  it('a press on the minimap flies there; a press elsewhere is left to the map', () => {
    const { hook, run } = setup();
    const pilot = hook.result.current.pilotRef.current!;
    // The frame builds the minimap's fit the first time it draws it.
    pilot.minimap.fit = { ox: 10, oy: 10, k: 0.5 };
    const r = minimapRect(800, 600);
    expect(hook.result.current.pressMinimap(400, 300)).toBe(false);
    let took = false;
    act(() => { took = hook.result.current.pressMinimap(r.x + 60, r.y + 30); });
    expect(took).toBe(true);
    run(200);
    expect([pilot.state.x, pilot.state.y]).toEqual([100, 40]);
  });

  it('a key held when the window loses focus is let go', () => {
    const { hook, run } = setup();
    key('keydown', 'ArrowRight');
    act(() => { window.dispatchEvent(new Event('blur')); });
    run(300);
    const s = hook.result.current.pilotRef.current!.state;
    expect(s.vx).toBe(0);
    // It drifted a little, and stopped.
    expect(s.x).toBeLessThan(40);
  });
});

describe('useStarPilot — the arcade', () => {
  it('Space fires only in the arcade, and the shot destroys a star for the drawing only', () => {
    const { hook, run, nodeMap } = setup();
    expect(key('keydown', 'Space').defaultPrevented).toBe(false);
    act(() => { hook.result.current.setArcadeOn(true); });
    expect(hook.result.current.arcade.on).toBe(true);
    expect(hook.result.current.piloting).toBe(true);
    const pilot = hook.result.current.pilotRef.current!;
    // Aim at island A (to the right of the centre).
    pilot.state.heading = 0;
    // The arcade opens on the insert-coin screen: the first Space is the coin, it fires nothing.
    expect(hook.result.current.arcade.lobby).toBe(true);
    expect(key('keydown', 'Space').defaultPrevented).toBe(true);
    key('keyup', 'Space');
    run(5);
    expect(pilot.arcade!.phase).toBe('ready');
    expect(pilot.arcade!.missiles).toHaveLength(0);
    expect(hook.result.current.arcade.lobby).toBe(false);
    expect(key('keydown', 'Space').defaultPrevented).toBe(true);
    run(40);
    key('keyup', 'Space');
    const a = pilot.arcade!;
    expect(a.phase).toBe('playing');
    expect(a.destroyed.size).toBeGreaterThan(0);
    expect(a.score).toBeGreaterThan(0);
    // Nothing is deleted: every node is still in the graph.
    expect(nodeMap.size).toBe(2 * MIN_VAULT_LABEL_NODES - 1);
  });

  it('Escape leaves the arcade first (every star comes back), the ship second', () => {
    const { hook } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    const a = hook.result.current.pilotRef.current!.arcade!;
    a.destroyed.add(1);
    key('keydown', 'Escape', { key: 'Escape' });
    expect(hook.result.current.arcade.on).toBe(false);
    expect(a.destroyed.size).toBe(0);
    expect(hook.result.current.piloting).toBe(true);
    key('keydown', 'Escape', { key: 'Escape' });
    expect(hook.result.current.piloting).toBe(false);
  });

  it('leaving the 2D view leaves the arcade', () => {
    const { hook, inputs } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    hook.rerender({ ...inputs, active: false });
    expect(hook.result.current.arcade.on).toBe(false);
  });

  it('a ship change starts a new round and is remembered', () => {
    const { hook } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    const a = hook.result.current.pilotRef.current!.arcade!;
    a.score = 99;
    act(() => { hook.result.current.setArcadeShip('hornet'); });
    expect(hook.result.current.arcade.ship).toBe('hornet');
    expect(a.score).toBe(0);
    expect(readArcadePrefs().ship).toBe('hornet');
  });

  it('a record survives a reload, and a stored value it cannot read is left at its default', () => {
    const { hook, run } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    const a = hook.result.current.pilotRef.current!.arcade!;
    a.phase = 'playing';
    // The easy level adds no factor to the final score.
    a.combat.level = 'easy';
    a.score = 321;
    a.combat.lives = 0;
    // The loop tells React when a round ends (the panel shows the record).
    act(() => { run(1); });
    expect(a.phase).toBe('over');
    expect(readArcadePrefs().best.dart).toBe(321);
    expect(hook.result.current.arcade.best.dart).toBe(321);
    localStorage.setItem(ARCADE_STORAGE_KEY, JSON.stringify({ ship: 'x-wing', iso: 'yes', best: { dart: -5, saucer: 'lots', hornet: 7 } }));
    expect(readArcadePrefs()).toEqual({
      ship: 'dart', camera: 'top', muted: false, volume: 1, level: 'normal', best: { dart: 0, saucer: 0, hornet: 7 },
    });
    localStorage.setItem(ARCADE_STORAGE_KEY, JSON.stringify({ level: 'impossible', volume: 9 }));
    expect(readArcadePrefs()).toMatchObject({ level: 'normal', volume: 1 });
  });

  it('the isometric view keeps the same world point under the centre of the screen', () => {
    const { hook, refs } = setup();
    const centreWorld = () => {
      const c = refs.transformRef.current;
      return { x: (400 - c.x) / c.scale, y: (300 - c.y) / c.scale };
    };
    refs.transformRef.current = { x: 150, y: 260, scale: 2 };
    const before = centreWorld();
    act(() => { hook.result.current.setArcadeOn(true); });
    act(() => { hook.result.current.setArcadeCamera('iso'); });
    const v = centreWorld();
    // In view space now: turned back to the world, it is the same point.
    const w = { x: (v.x / Math.SQRT1_2 + v.y / (Math.SQRT1_2 / 2)) / 2, y: (v.y / (Math.SQRT1_2 / 2) - v.x / Math.SQRT1_2) / 2 };
    expect(w.x).toBeCloseTo(before.x, 6);
    expect(w.y).toBeCloseTo(before.y, 6);
    // Leaving the arcade takes the isometric view with it, back to the same point.
    act(() => { hook.result.current.setArcadeOn(false); });
    expect(centreWorld().x).toBeCloseTo(before.x, 6);
    expect(centreWorld().y).toBeCloseTo(before.y, 6);
  });
});

describe('useStarPilot — firing from the arcade panel', () => {
  it('Space on the focused arcade button fires, it does not press the button again', () => {
    const { hook } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    const panel = document.createElement('div');
    panel.setAttribute(ARCADE_PANEL_ATTR, '');
    const button = document.createElement('button');
    panel.appendChild(button);
    document.body.appendChild(panel);
    expect(key('keydown', 'Space', {}, button).defaultPrevented).toBe(true);
    // Any other focused button keeps its Space.
    const other = document.createElement('button');
    document.body.appendChild(other);
    key('keyup', 'Space');
    expect(key('keydown', 'Space', {}, other).defaultPrevented).toBe(false);
    panel.remove();
    other.remove();
  });

  it('the sound switch is remembered', () => {
    const { hook } = setup();
    act(() => { hook.result.current.setArcadeMuted(true); });
    expect(hook.result.current.arcade.muted).toBe(true);
    expect(readArcadePrefs().muted).toBe(true);
  });
});

describe('useStarPilot — the third person', () => {
  it('the arrows turn and push the ship; the flat camera is left where it was', () => {
    const { hook, refs, run } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    act(() => { hook.result.current.setArcadeCamera('chase'); });
    const s = hook.result.current.pilotRef.current!.state;
    const cam = { ...refs.transformRef.current };
    s.heading = 0;
    key('keydown', 'ArrowLeft');
    run(10);
    key('keyup', 'ArrowLeft');
    expect(s.heading).toBeLessThan(0);
    const h0 = s.heading;
    key('keydown', 'ArrowUp');
    run(20);
    key('keyup', 'ArrowUp');
    expect(Math.atan2(s.vy, s.vx)).toBeCloseTo(h0, 6);
    expect(refs.transformRef.current).toEqual(cam);
  });

  it('leaving the third person centres the map on the ship', () => {
    const { hook, refs } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    act(() => { hook.result.current.setArcadeCamera('chase'); });
    const s = hook.result.current.pilotRef.current!.state;
    s.x = 250;
    s.y = -40;
    act(() => { hook.result.current.setArcadeCamera('top'); });
    const c = refs.transformRef.current;
    expect(c.x + s.x * c.scale).toBeCloseTo(400, 6);
    expect(c.y + s.y * c.scale).toBeCloseTo(300, 6);
  });

  it('a digit flies to the island on the MAP, not to where it sits on screen', () => {
    const { hook, refs, run } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    act(() => { hook.result.current.setArcadeCamera('chase'); });
    // Under the chase camera the screen positions are the camera's, not the map's.
    for (const p of refs.drawnRef.current ?? []) { (p as { sx: number }).sx = 9999; (p as { sy: number }).sy = -9999; }
    key('keydown', 'Digit1');
    run(300);
    const s = hook.result.current.pilotRef.current!.state;
    expect(s.x).toBeCloseTo(200 + (MIN_VAULT_LABEL_NODES - 1) / 2, 3);
    expect(s.y).toBeCloseTo(0, 3);
  });

  it('remembers the camera, and reads the older isometric switch', () => {
    const { hook } = setup();
    act(() => { hook.result.current.setArcadeCamera('chase'); });
    expect(readArcadePrefs().camera).toBe('chase');
    localStorage.setItem(ARCADE_STORAGE_KEY, JSON.stringify({ iso: true }));
    expect(readArcadePrefs().camera).toBe('iso');
    localStorage.setItem(ARCADE_STORAGE_KEY, JSON.stringify({ camera: 'fps' }));
    expect(readArcadePrefs().camera).toBe('top');
  });
});

describe('useStarPilot — flying with the mouse, in 3D', () => {
  /** Pretends the browser gave (or took back) the pointer lock. */
  function lockTo(el: unknown) {
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => el });
    act(() => { document.dispatchEvent(new Event('pointerlockchange')); });
  }
  afterEach(() => {
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => null });
  });

  function chase() {
    const t = setup();
    const canvas = t.refs.canvasRef.current as unknown as Record<string, unknown>;
    canvas.requestPointerLock = vi.fn();
    Object.defineProperty(document, 'exitPointerLock', { configurable: true, value: vi.fn() });
    act(() => { t.hook.result.current.setArcadeOn(true); });
    // The coin goes in before the chase camera: these tests count the presses' own captures.
    act(() => { t.hook.result.current.insertCoin(); });
    act(() => { t.hook.result.current.setArcadeCamera('chase'); });
    return { ...t, canvas };
  }

  it('the first press takes the mouse; it is never the map\'s', () => {
    const { hook, canvas } = chase();
    let took = false;
    act(() => { took = hook.result.current.pressCanvas(0); });
    expect(took).toBe(true);
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);
    expect(hook.result.current.pressCanvas(2)).toBe(false);
  });

  it('on the insert-coin screen a press is taken but neither captures the mouse nor fires', () => {
    const t = setup();
    const canvas = t.refs.canvasRef.current as unknown as Record<string, unknown>;
    canvas.requestPointerLock = vi.fn();
    act(() => { t.hook.result.current.setArcadeOn(true); });
    act(() => { t.hook.result.current.setArcadeCamera('chase'); });
    let took = false;
    act(() => { took = t.hook.result.current.pressCanvas(0); });
    expect(took).toBe(true);
    expect(canvas.requestPointerLock).not.toHaveBeenCalled();
    t.run(3);
    expect(t.hook.result.current.pilotRef.current!.arcade!.phase).toBe('lobby');
    // The coin is the gesture that captures it.
    act(() => { t.hook.result.current.insertCoin(); });
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);
  });

  it('outside the third person a press is left to the map', () => {
    const { hook } = chase();
    act(() => { hook.result.current.setArcadeCamera('top'); });
    expect(hook.result.current.pressCanvas(0)).toBe(false);
  });

  it('with the mouse taken, moving it aims and its button fires', () => {
    const { hook, canvas, run } = chase();
    lockTo(canvas);
    expect(hook.result.current.mouseAim).toBe('locked');
    const s = hook.result.current.pilotRef.current!.state;
    const h0 = s.heading;
    act(() => { document.dispatchEvent(new MouseEvent('mousemove', { movementX: 50, movementY: -40 })); });
    expect(s.heading).toBeCloseTo(h0 + 50 * CHASE.mouse, 9);
    expect(s.pitch).toBeCloseTo(40 * CHASE.mouse, 9);
    act(() => { hook.result.current.pressCanvas(0); });
    run(2);
    expect(hook.result.current.pilotRef.current!.arcade!.phase).toBe('playing');
    act(() => { document.dispatchEvent(new MouseEvent('mouseup', { button: 0 })); });
  });

  it('a mouse that is not taken does not aim', () => {
    const { hook } = chase();
    const s = hook.result.current.pilotRef.current!.state;
    const h0 = s.heading;
    act(() => { document.dispatchEvent(new MouseEvent('mousemove', { movementX: 50, movementY: 0 })); });
    expect(s.heading).toBe(h0);
  });

  it('leaving the third person frees the mouse and levels the nose', () => {
    const { hook, canvas } = chase();
    lockTo(canvas);
    const s = hook.result.current.pilotRef.current!.state;
    s.pitch = 0.7;
    act(() => { hook.result.current.setArcadeCamera('top'); });
    expect(document.exitPointerLock).toHaveBeenCalled();
    expect(s.pitch).toBe(0);
  });

  it('E and Q climb and dive in the third person only', () => {
    const { hook, run } = chase();
    const s = hook.result.current.pilotRef.current!.state;
    expect(key('keydown', 'KeyE').defaultPrevented).toBe(true);
    run(20);
    key('keyup', 'KeyE');
    expect(s.z).toBeGreaterThan(0);
    act(() => { hook.result.current.setArcadeCamera('top'); });
    expect(key('keydown', 'KeyQ').defaultPrevented).toBe(false);
  });

  it('a digit flies to the island at its altitude', () => {
    const { hook, run } = chase();
    key('keydown', 'Digit1');
    run(300);
    expect(hook.result.current.pilotRef.current!.state.z).toBeCloseTo(islandAltitude('a'), 2);
  });
});

describe('useStarPilot — when the mouse cannot be captured', () => {
  // Terrain, 2026-09-29: the app refused 'pointerLock' and the click did
  // nothing at all. A refusal must leave a mouse that still aims.
  function refusedChase(refuse: 'promise' | 'event') {
    const t = setup();
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    document.body.appendChild(canvas);
    (canvas as unknown as { requestPointerLock: () => unknown }).requestPointerLock = () => {
      if (refuse === 'promise') return Promise.reject(new Error('denied'));
      document.dispatchEvent(new Event('pointerlockerror'));
      return undefined;
    };
    t.refs.canvasRef.current = canvas;
    act(() => { t.hook.result.current.setArcadeOn(true); });
    // The coin goes in before the chase camera: these tests count the presses' own captures.
    act(() => { t.hook.result.current.insertCoin(); });
    act(() => { t.hook.result.current.setArcadeCamera('chase'); });
    return { ...t, canvas };
  }

  for (const refuse of ['promise', 'event'] as const) {
    it(`a refused capture (${refuse}) switches to aiming by moving over the map`, async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { hook, canvas } = refusedChase(refuse);
      await act(async () => { hook.result.current.pressCanvas(0); await Promise.resolve(); });
      expect(hook.result.current.mouseAim).toBe('free');
      const s = hook.result.current.pilotRef.current!.state;
      const h0 = s.heading;
      act(() => { canvas.dispatchEvent(new MouseEvent('mousemove', { movementX: 30, bubbles: true })); });
      expect(s.heading).toBeCloseTo(h0 + 30 * CHASE.mouse, 9);
      // A move somewhere else on the screen (a panel, the drawer) does not aim.
      act(() => { document.body.dispatchEvent(new MouseEvent('mousemove', { movementX: 30, bubbles: true })); });
      expect(s.heading).toBeCloseTo(h0 + 30 * CHASE.mouse, 9);
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
      canvas.remove();
    });
  }

  it('once aiming without capture, a press fires instead of asking again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { hook, canvas, run } = refusedChase('event');
    const ask = vi.spyOn(canvas as unknown as { requestPointerLock: () => unknown }, 'requestPointerLock');
    act(() => { hook.result.current.pressCanvas(0); });
    expect(ask).toHaveBeenCalledTimes(1);
    act(() => { hook.result.current.pressCanvas(0); });
    expect(ask).toHaveBeenCalledTimes(1);
    run(2);
    expect(hook.result.current.pilotRef.current!.arcade!.phase).toBe('playing');
    act(() => { document.dispatchEvent(new MouseEvent('mouseup', { button: 0 })); });
    warn.mockRestore();
    canvas.remove();
  });
});

describe('useStarPilot — the 3D ship leans into its turns', () => {
  it('turning right banks right, and it levels out once the turn ends', () => {
    const { hook, run } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    act(() => { hook.result.current.setArcadeCamera('chase'); });
    const s = hook.result.current.pilotRef.current!.state;
    key('keydown', 'ArrowRight');
    run(20);
    expect(s.bank).toBeGreaterThan(0.2);
    key('keyup', 'ArrowRight');
    run(80);
    expect(Math.abs(s.bank)).toBeLessThan(0.02);
    key('keydown', 'ArrowLeft');
    run(20);
    key('keyup', 'ArrowLeft');
    expect(s.bank).toBeLessThan(-0.2);
  });

  it('never banks outside the third person, even leaving it mid-turn', () => {
    const { hook, run } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    act(() => { hook.result.current.setArcadeCamera('chase'); });
    const s = hook.result.current.pilotRef.current!.state;
    key('keydown', 'ArrowRight');
    run(20);
    expect(s.bank).toBeGreaterThan(0.2);
    act(() => { hook.result.current.setArcadeCamera('top'); });
    run(1);
    key('keyup', 'ArrowRight');
    expect(s.bank).toBe(0);
  });
});

describe('useStarPilot — the fight', () => {
  it('B drops the bomb in the arcade, and is left alone outside it', () => {
    const { hook, refs } = setup();
    expect(key('keydown', 'KeyB').defaultPrevented).toBe(false);
    act(() => { hook.result.current.setArcadeOn(true); });
    const a = hook.result.current.pilotRef.current!.arcade!;
    a.phase = 'playing';
    const bombs = a.combat.bombs;
    // A star right under the ship (the centre of the screen).
    refs.projMapRef.current.set(999, { sx: 400, sy: 300 });
    expect(key('keydown', 'KeyB').defaultPrevented).toBe(true);
    expect(a.combat.bombs).toBe(bombs - 1);
    expect(a.destroyed.has(999)).toBe(true);
  });

  it('a change of view clears the enemies (their coordinates were the old view\'s)', () => {
    const { hook } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    const a = hook.result.current.pilotRef.current!.arcade!;
    a.combat.enemies.push({ id: 1, kind: 'gunner' as const, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hp: 2, nextShot: 0, chargeAt: 0, burstLeft: 0, burstAt: 0, orbit: 1, hitAt: -Infinity });
    act(() => { hook.result.current.setArcadeCamera('iso'); });
    expect(a.combat.enemies).toHaveLength(0);
  });
});

describe('useStarPilot — the initials at the end of a round', () => {
  it('while they are asked, the keys write them (a letter does not steer, B does not bomb), Enter files the score', () => {
    localStorage.removeItem('mnemo:arcade_scores');
    const { hook, run } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    const a = hook.result.current.pilotRef.current!.arcade!;
    const s = hook.result.current.pilotRef.current!.state;
    a.phase = 'playing';
    a.score = 777;
    a.combat.lives = 0;
    act(() => { run(1); });
    expect(a.end?.entry).not.toBeNull();
    const x0 = s.x;
    const bombs = a.combat.bombs;
    for (const code of ['KeyD', 'KeyB', 'KeyA']) expect(key('keydown', code).defaultPrevented).toBe(true);
    key('keyup', 'KeyD');
    run(5);
    expect(s.x).toBe(x0);
    expect(a.combat.bombs).toBe(bombs);
    key('keydown', 'Enter', { key: 'Enter' });
    expect(a.end?.entry).toBeNull();
    expect(a.end?.rank).toBe(0);
    expect(a.table[0]).toMatchObject({ name: 'DBA', score: a.score, ship: 'dart' });
    expect(JSON.parse(localStorage.getItem('mnemo:arcade_scores')!)[0].name).toBe('DBA');
    localStorage.removeItem('mnemo:arcade_scores');
  });
});

describe('useStarPilot — the vortex', () => {
  it('switching the arcade on brings the memory out of the vortex', () => {
    const { hook } = setup();
    const before = performance.now();
    act(() => { hook.result.current.setArcadeOn(true); });
    expect(hook.result.current.pilotRef.current!.arcade!.vortexAt).toBeGreaterThanOrEqual(before);
  });
});

describe('useStarPilot — verification pass (2026-09-29)', () => {
  it('a key the pilot takes goes no further: the board never sees Space nor an AZERTY Z', () => {
    const { hook } = setup();
    const board = vi.fn();
    window.addEventListener('keydown', board);
    act(() => { hook.result.current.setArcadeOn(true); });
    key('keydown', 'Space');
    key('keyup', 'Space');
    // AZERTY: the physical W key reads 'z', the board's solo shortcut.
    key('keydown', 'KeyW', { key: 'z' });
    key('keyup', 'KeyW');
    expect(board).not.toHaveBeenCalled();
    // A key it does not take goes on as before.
    key('keydown', 'KeyP', { key: 'p' });
    expect(board).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', board);
  });

  it('a held B spends one bomb, not one per repeat', () => {
    const { hook } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    const a = hook.result.current.pilotRef.current!.arcade!;
    a.phase = 'playing';
    a.combat.bombs = 5;
    key('keydown', 'KeyB');
    key('keydown', 'KeyB', { repeat: true });
    key('keydown', 'KeyB', { repeat: true });
    expect(a.combat.bombs).toBe(4);
  });

  it('turning away from every star under the chase camera does not end the round', () => {
    const { hook, refs, run } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    act(() => { hook.result.current.setArcadeCamera('chase'); });
    const a = hook.result.current.pilotRef.current!.arcade!;
    a.phase = 'playing';
    a.combat.invulnerableUntil = Infinity;
    // Nothing on screen (the camera looks at the void), stars still drawn.
    refs.projMapRef.current.clear();
    frames(3);
    expect(a.phase).toBe('playing');
    // Every drawn star down: now it is over.
    for (const p of refs.drawnRef.current ?? []) a.destroyed.add(p.n.id);
    frames(1);
    expect(a.phase).toBe('over');
    void run;
  });

  it('Escape gives up the initials: nothing filed, and the keys are free again', () => {
    localStorage.removeItem('mnemo:arcade_scores');
    const { hook, run } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    const a = hook.result.current.pilotRef.current!.arcade!;
    a.phase = 'playing';
    a.score = 777;
    a.combat.lives = 0;
    act(() => { run(1); });
    expect(a.end?.entry).not.toBeNull();
    expect(key('keydown', 'Escape', { key: 'Escape' }).defaultPrevented).toBe(true);
    expect(a.end?.entry).toBeNull();
    expect(a.end?.rank).toBeNull();
    expect(a.table).toHaveLength(0);
    expect(localStorage.getItem('mnemo:arcade_scores')).toBeNull();
  });

  it('the wheel moves the chase camera in the third person, and leaves the flat camera alone', () => {
    const { hook, refs } = setup();
    act(() => { hook.result.current.setArcadeOn(true); });
    const s = hook.result.current.pilotRef.current!.state;
    const canvas = refs.canvasRef.current as HTMLCanvasElement;
    // Top view: the wheel is not the pilot's.
    const top = new WheelEvent('wheel', { deltaY: 200, cancelable: true });
    canvas.dispatchEvent(top);
    expect(top.defaultPrevented).toBe(false);
    expect(s.chaseZoom).toBe(1);
    act(() => { hook.result.current.setArcadeCamera('chase'); });
    const map = vi.fn();
    canvas.addEventListener('wheel', map);
    const out = new WheelEvent('wheel', { deltaY: 200, cancelable: true });
    canvas.dispatchEvent(out);
    expect(out.defaultPrevented).toBe(true);
    expect(s.chaseZoom).toBeGreaterThan(1);
    // The map's own wheel (the flat zoom) never hears it.
    expect(map).not.toHaveBeenCalled();
    canvas.removeEventListener('wheel', map);
  });
});

describe('useStarPilot — the arcade colours its grey stars', () => {
  it('a DocWatch star is given a colour that pays, as soon as the arcade looks at the board', () => {
    const { hook, refs } = setup();
    const first = refs.drawnRef.current?.[0];
    if (!first) throw new Error('fixture has no drawn star');
    (first.n as { spineType: string }).spineType = 'DOC_WATCH';
    act(() => { hook.result.current.setArcadeOn(true); });
    const a = hook.result.current.pilotRef.current!.arcade!;
    a.phase = 'playing';
    a.combat.invulnerableUntil = Infinity;
    frames(1);
    const c = a.palette.given.get('DOC_WATCH');
    expect(c).toBeDefined();
    expect(bonusOfColor(c!)).not.toBe('malus');
  });
});

describe('useStarPilot — a round waits for the embedding in flight', () => {
  it('Space does nothing while an embedding runs; the round starts once it is done', async () => {
    const model = (window as unknown as { mnemo: { model: Record<string, ReturnType<typeof vi.fn>> } }).mnemo.model;
    let push: ((s: { busy: boolean; paused: boolean }) => void) | null = null;
    model.embedState!.mockResolvedValue({ success: true, data: { busy: true, paused: true } });
    model.onEmbedState!.mockImplementation((cb: typeof push) => { push = cb; return () => { push = null; }; });
    try {
      const { hook } = setup();
      act(() => { hook.result.current.setArcadeOn(true); });
      await act(async () => { await Promise.resolve(); });
      const a = hook.result.current.pilotRef.current!.arcade!;
      // The coin first, then the shot that waits for the embedding.
      key('keydown', 'Space');
      key('keyup', 'Space');
      key('keydown', 'Space');
      frames(3);
      expect(a.phase).toBe('ready');
      expect(a.embedWait).toBe(true);
      act(() => push?.({ busy: false, paused: true }));
      frames(2);
      expect(a.embedWait).toBe(false);
      expect(a.phase).toBe('playing');
      key('keyup', 'Space');
    } finally {
      model.embedState!.mockResolvedValue({ success: true, data: { busy: false, paused: false } });
      model.onEmbedState!.mockImplementation(() => () => {});
    }
  });
});
