// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Characterization of useStarPilot: scripted sessions at the keyboard and the
 * mouse must play exactly as on 2026-12-10 (useStarPilot.golden.json).
 *
 * Each session renders the hook on a fixed constellation, plays its steps
 * (keys, frames, the panel's setters, presses, rerenders with new props) and
 * records after every step: the pilot's state, the arcade's whole state, the
 * camera, the hovered star and the highlighted cord, the arcade view and
 * `piloting`, which returned functions changed identity, and a journal of the
 * side effects in order (sounds, localStorage writes, pointer lock, frames
 * asked and cancelled, window listeners, the open-node event, claimed keys).
 * The clock is manual (rAF and performance.now share it), the fight's
 * generator is seeded, floats are rounded to 6 decimals.
 * Written before useStarPilot was split; a deliberate change regenerates the
 * file with MNEMO_WRITE_GOLDEN=1 and says why in its commit.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import * as nodeFs from 'node:fs';
import * as path from 'node:path';
import type { GraphLink, GraphNode } from './neuralTypes';
import type { ProjectedNode } from './canvasGraphTypes';
import { MIN_VAULT_LABEL_NODES } from './neuralGraphFrame';
import { minimapRect } from './starPilot';

/** The minimap's spot on the 800 × 600 canvas. */
const MINI = minimapRect(800, 600);

const S = vi.hoisted(() => ({ journal: [] as string[], busy: { current: false } }));

vi.mock('./useEmbedPause', () => ({ useEmbedPause: () => S.busy }));
vi.mock('./arcadeSound', async (orig) => {
  const real = await orig<typeof import('./arcadeSound')>();
  return {
    ...real,
    createArcadeSound: () => {
      S.journal.push('sound.create');
      return new Proxy({}, {
        get: (_t, name: string) => (...a: unknown[]) => S.journal.push(`sound.${name}${a.length ? ` ${a.join(',')}` : ''}`),
      });
    },
  };
});

import { useStarPilot, ARCADE_STORAGE_KEY, ARCADE_PANEL_ATTR, type StarPilotInputs } from './useStarPilot';

// ── The manual clock ──────────────────────────────────────────────────────────
let queue: Array<{ id: number; cb: FrameRequestCallback }> = [];
let clock = 0;
let nextFrameId = 1;
function frames(n: number) {
  for (let i = 0; i < n; i++) {
    const q = queue;
    queue = [];
    clock += 1000 / 60;
    for (const f of q) f.cb(clock);
  }
}

const round = (_k: string, v: unknown): unknown => {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : String(v);
  if (v instanceof Set) return [...v];
  if (v instanceof Map) return [...v.entries()];
  if (typeof v === 'function') return undefined;
  return v;
};
const plain = (v: unknown): unknown => (v === undefined ? null : JSON.parse(JSON.stringify(v, round)));

// ── The constellation ─────────────────────────────────────────────────────────
const node = (id: number, vaultId: string, x: number, y: number, spine = 'NOTE'): GraphNode =>
  ({ id, vaultId, vaultName: vaultId.toUpperCase(), label: `m${id}`, spineType: spine, x, y, z: 0, degree: 1 + (id % 3) } as unknown as GraphNode);

const LABELS = { score: 'S', best: 'B', over: 'O', newBest: 'N', again: 'A', ready: 'R', down: 'DOWN', chain: 'CHAIN', weapon: { base: 'GUN', spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER' }, pickup: { spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER', bomb: 'BOMB', shield: 'LIFE', drone: 'DRONE', orb: 'ORB', homing: 'HOMING' } };

type Lock = 'none' | 'resolves' | 'rejects' | 'throws';

function world(lockMode: Lock = 'none') {
  const canvas = Object.assign(document.createElement('canvas'), { width: 800, height: 600 });
  (canvas as unknown as { requestPointerLock: () => unknown }).requestPointerLock = () => {
    S.journal.push(`requestPointerLock ${lockMode}`);
    if (lockMode === 'throws') throw new Error('not allowed');
    if (lockMode === 'rejects') return Promise.reject(new Error('refused'));
    return lockMode === 'resolves' ? Promise.resolve() : undefined;
  };
  const nodes: GraphNode[] = [];
  for (let i = 0; i < MIN_VAULT_LABEL_NODES; i++) nodes.push(node(i + 1, 'a', 200 + i * 3, (i % 2) * 4, i % 2 ? 'DOC' : 'NOTE'));
  for (let i = 0; i < MIN_VAULT_LABEL_NODES; i++) nodes.push(node(100 + i, 'b', -300 + i * 3, 100, 'IDEA'));
  nodes.push(node(500, 'c', 40, -60, 'DECISION'));
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const transformRef = { current: { x: 400, y: 300, scale: 1 } };
  const projMap = new Map<number, { sx: number; sy: number }>();
  const drawn: ProjectedNode[] = [];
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
    { source: 100, target: 500, weight: 0.5, flowOffset: 0, interVault: true },
    // The star island 1 locks: Tab has cords to walk from it.
    { source: 5, target: 104, weight: 0.8, flowOffset: 0, interVault: true },
    { source: 5, target: 3, weight: 0.4, flowOffset: 0, interVault: false },
    { source: 104, target: 500, weight: 0.7, flowOffset: 0, interVault: true },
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
    arcadeLabels: LABELS,
  };
  return { canvas, refs, project };
}

// ── A session: steps, each followed by a snapshot ─────────────────────────────
type Hook = ReturnType<typeof renderHook<ReturnType<typeof useStarPilot>, StarPilotInputs>>;
interface Session {
  hook: Hook;
  props: StarPilotInputs;
  w: ReturnType<typeof world>;
  run: (n: number) => void;
  key: (type: 'keydown' | 'keyup', code: string, extra?: Partial<KeyboardEventInit>, target?: HTMLElement) => void;
  api: () => ReturnType<typeof useStarPilot>;
  rerender: (over: Partial<StarPilotInputs>) => void;
}
type Step = [string, (s: Session) => void];

const RETURNED = ['pressMinimap', 'pressCanvas', 'setArcadeOn', 'setArcadeShip', 'setArcadeCamera', 'setArcadeMuted', 'setArcadeVolume', 'setArcadeLevel', 'insertCoin'] as const;

function snapshot(s: Session, prev: Record<string, unknown>): Record<string, unknown> {
  const r = s.api();
  const p = r.pilotRef.current!;
  const changed = RETURNED.filter((k) => prev[k] !== undefined && prev[k] !== r[k]);
  for (const k of RETURNED) prev[k] = r[k];
  return plain({
    piloting: r.piloting,
    view: r.arcade,
    state: p.state,
    arcade: { ...p.arcade, table: p.arcade?.table },
    labels: p.arcadeLabels === LABELS ? 'LABELS' : p.arcadeLabels,
    camera: s.w.refs.transformRef.current,
    hovered: s.w.refs.hoveredRef.current,
    cord: s.w.refs.highlightedLinkRef.current,
    queued: queue.length,
    changed,
  }) as Record<string, unknown>;
}

function play(steps: Step[], opts: { lock?: Lock; stored?: string; over?: Partial<StarPilotInputs> } = {}) {
  S.journal = [];
  S.busy.current = false;
  queue = [];
  clock = 0;
  nextFrameId = 1;
  localStorage.clear();
  if (opts.stored !== undefined) localStorage.setItem(ARCADE_STORAGE_KEY, opts.stored);
  let lockEl: Element | null = null;
  const w = world(opts.lock);
  const props: StarPilotInputs = { active: true, focused: true, chromeHidden: false, ...w.refs, ...opts.over };
  const out: Array<Record<string, unknown>> = [];
  const restore: Array<() => void> = [];
  const spy = <T extends object>(obj: T, name: keyof T, impl: (...a: any[]) => unknown) => {
    const orig = obj[name];
    (obj as Record<string, unknown>)[name as string] = impl;
    restore.push(() => { (obj as Record<string, unknown>)[name as string] = orig; });
  };
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { const id = nextFrameId++; queue.push({ id, cb }); S.journal.push(`raf ${id}`); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { S.journal.push(`cancelRaf ${id}`); queue = queue.filter((f) => f.id !== id); });
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.spyOn(Date, 'now').mockImplementation(() => 1_765_000_000_000 + Math.round(clock));
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => lockEl });
  spy(document, 'exitPointerLock', () => { S.journal.push('exitPointerLock'); lockEl = null; });
  // localStorage is an in-memory object (test setup): its instance is patched.
  const setItem = localStorage.setItem.bind(localStorage);
  spy(localStorage, 'setItem', (k: string, v: string) => { S.journal.push(`localStorage ${k} ${v}`); setItem(k, v); });
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  const watched = new Set(['keydown', 'keyup', 'blur']);
  spy(window, 'addEventListener', (t: string, f: EventListener, o?: unknown) => { if (watched.has(t)) S.journal.push(`listen ${t} ${String(o ?? false)}`); add(t, f, o as boolean); });
  spy(window, 'removeEventListener', (t: string, f: EventListener, o?: unknown) => { if (watched.has(t)) S.journal.push(`unlisten ${t} ${String(o ?? false)}`); remove(t, f, o as boolean); });
  const onOpen = (e: Event) => S.journal.push(`open-node ${(e as CustomEvent<{ node: GraphNode }>).detail.node.id}`);
  add('mnemo:neural-open-node', onOpen);
  const warn = vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { S.journal.push(`warn ${a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ')}`); });
  try {
    const hook = renderHook((p: StarPilotInputs) => useStarPilot(p), { initialProps: props }) as Hook;
    let current = props;
    const s: Session = {
      hook, props, w,
      api: () => hook.result.current,
      run: (n) => { for (let i = 0; i < n; i++) { act(() => { frames(1); }); w.project(); } },
      key: (type, code, extra = {}, target) => {
        const e = new KeyboardEvent(type, { code, key: extra.key ?? code, bubbles: true, cancelable: true, ...extra });
        act(() => { (target ?? window).dispatchEvent(e); });
        S.journal.push(`${type} ${code}${e.defaultPrevented ? ' claimed' : ''}`);
      },
      rerender: (over) => { current = { ...current, ...over }; hook.rerender(current); },
    };
    const prev: Record<string, unknown> = {};
    out.push({ step: 'mount', ...snapshot(s, prev), journal: S.journal.splice(0) });
    for (const [name, fn] of steps) {
      fn(s);
      out.push({ step: name, ...snapshot(s, prev), journal: S.journal.splice(0) });
    }
    hook.unmount();
    out.push({ step: 'unmount', journal: S.journal.splice(0) });
  } finally {
    remove('mnemo:neural-open-node', onOpen);
    for (const r of restore.reverse()) r();
    warn.mockRestore();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
  return out;
}

const panelButton = () => {
  const wrap = document.createElement('div');
  wrap.setAttribute(ARCADE_PANEL_ATTR, '');
  const b = document.createElement('button');
  wrap.appendChild(b);
  document.body.appendChild(wrap);
  return b;
};
const otherButton = () => document.body.appendChild(document.createElement('button'));
const textField = () => document.body.appendChild(document.createElement('input'));

const SESSIONS: Record<string, { steps: Step[]; opts?: Parameters<typeof play>[1] }> = {
  'flat flight, islands, cords, open, escape': { steps: [
    ['ctrl+D is not taken', (s) => s.key('keydown', 'KeyD', { ctrlKey: true })],
    ['D in a text field is not taken', (s) => s.key('keydown', 'KeyD', {}, textField())],
    ['Tab before the ship is out', (s) => s.key('keydown', 'Tab', { key: 'Tab' })],
    ['hold D', (s) => s.key('keydown', 'KeyD')],
    ['fly 40 frames', (s) => s.run(40)],
    ['shift held while flying', (s) => { s.key('keydown', 'ShiftLeft', { shiftKey: true }); s.run(10); }],
    ['let go of D and shift', (s) => { s.key('keyup', 'KeyD'); s.key('keyup', 'ShiftLeft'); }],
    ['drift until the loop sleeps', (s) => s.run(240)],
    ['island 1 locks a star', (s) => { s.key('keydown', 'Digit1'); s.run(150); }],
    ['Tab follows the strongest cord', (s) => { s.key('keydown', 'Tab', { key: 'Tab' }); s.run(90); }],
    ['Tab again', (s) => { s.key('keydown', 'Tab', { key: 'Tab' }); s.run(90); }],
    ['Shift+Tab goes back', (s) => { s.key('keydown', 'Tab', { key: 'Tab', shiftKey: true }); s.run(90); }],
    ['Tab on a button is the button\'s', (s) => s.key('keydown', 'Tab', { key: 'Tab' }, otherButton())],
    ['Enter opens the locked star', (s) => s.key('keydown', 'Enter', { key: 'Enter' })],
    ['Enter on a button is the button\'s', (s) => s.key('keydown', 'Enter', { key: 'Enter' }, otherButton())],
    ['island 1', (s) => { s.key('keydown', 'Digit1'); s.run(120); }],
    ['island 2 on the keypad', (s) => { s.key('keydown', 'Numpad2'); s.run(120); }],
    ['island 9 does not exist', (s) => s.key('keydown', 'Digit9')],
    ['arrow up and left together', (s) => { s.key('keydown', 'ArrowUp'); s.key('keydown', 'ArrowLeft'); s.run(20); s.key('keyup', 'ArrowUp'); s.key('keyup', 'ArrowLeft'); s.run(200); }],
    ['the map is moved away: the next key centres the ship', (s) => { s.w.refs.transformRef.current = { x: -3000, y: 900, scale: 2 }; s.w.project(); s.key('keydown', 'KeyS'); s.key('keyup', 'KeyS'); s.run(5); }],
    ['blur clears the held keys', (s) => { s.key('keydown', 'KeyW'); act(() => { window.dispatchEvent(new Event('blur')); }); s.run(3); }],
    ['Escape under a hidden chrome keeps the ship', (s) => { s.rerender({ chromeHidden: true }); s.key('keydown', 'Escape', { key: 'Escape' }); }],
    ['Escape puts the ship away', (s) => { s.rerender({ chromeHidden: false }); s.key('keydown', 'Escape', { key: 'Escape' }); }],
  ] },
  'the minimap': { steps: [
    ['a press outside the minimap', (s) => { act(() => { S.journal.push(`pressMinimap ${s.api().pressMinimap(10, 10)}`); }); }],
    ['draw a frame so the minimap has a fit', (s) => { s.key('keydown', 'KeyD'); s.run(3); s.key('keyup', 'KeyD'); s.run(100); }],
    ['a press inside it flies there', (s) => {
      // The frame builds the minimap's fit the first time it draws it.
      s.api().pilotRef.current!.minimap.fit = { ox: 10, oy: 10, k: 0.5 };
      act(() => { S.journal.push(`pressMinimap ${s.api().pressMinimap(MINI.x + MINI.w / 2, MINI.y + MINI.h / 2)}`); });
      s.run(120);
    }],
    ['under a hidden chrome it is not there', (s) => { s.rerender({ chromeHidden: true }); act(() => { S.journal.push(`pressMinimap ${s.api().pressMinimap(MINI.x + MINI.w / 2, MINI.y + MINI.h / 2)}`); }); }],
  ] },
  'the arcade from above': { steps: [
    ['arcade on', (s) => { act(() => { s.api().setArcadeOn(true); }); }],
    ['arcade on again does nothing', (s) => { act(() => { s.api().setArcadeOn(true); }); }],
    ['level hard in the lobby', (s) => { act(() => { s.api().setArcadeLevel('hard'); }); }],
    ['ship saucer', (s) => { act(() => { s.api().setArcadeShip('saucer'); }); }],
    ['volume 99 is refused', (s) => { act(() => { s.api().setArcadeVolume(99); }); }],
    ['muted', (s) => { act(() => { s.api().setArcadeMuted(true); }); }],
    ['volume 1 turns the sound back on', (s) => { act(() => { s.api().setArcadeVolume(1); }); }],
    ['Space on another button in the lobby', (s) => s.key('keydown', 'Space', {}, otherButton())],
    ['an embedding in flight', (s) => { S.busy.current = true; s.key('keydown', 'Space', { repeat: true }); }],
    ['Space puts the coin in', (s) => { s.key('keydown', 'Space', {}, panelButton()); s.key('keyup', 'Space'); }],
    ['level is locked once the coin is in', (s) => { act(() => { s.api().setArcadeLevel('easy'); }); }],
    ['Space held waits for the embedding', (s) => { s.key('keydown', 'Space'); s.run(20); }],
    ['the embedding ends: fire', (s) => { S.busy.current = false; s.run(60); s.key('keyup', 'Space'); }],
    ['fly and fire for a while', (s) => { s.key('keydown', 'KeyD'); s.key('keydown', 'Space'); s.run(150); s.key('keyup', 'KeyD'); s.run(150); s.key('keyup', 'Space'); }],
    ['B drops a bomb', (s) => { s.key('keydown', 'KeyB'); s.run(5); }],
    ['B held repeats nothing', (s) => { s.key('keydown', 'KeyB', { repeat: true }); s.key('keyup', 'KeyB'); s.run(5); }],
    ['iso camera', (s) => { act(() => { s.api().setArcadeCamera('iso'); }); s.run(30); }],
    ['island 1 in iso', (s) => { s.key('keydown', 'Digit1'); s.run(90); }],
    ['Tab in iso', (s) => { s.key('keydown', 'Tab', { key: 'Tab' }); s.run(60); }],
    ['iso again does nothing', (s) => { act(() => { s.api().setArcadeCamera('iso'); }); }],
    ['back to top', (s) => { act(() => { s.api().setArcadeCamera('top'); }); s.run(10); }],
    ['Escape in play leaves the arcade', (s) => { s.key('keydown', 'Escape', { key: 'Escape' }); s.run(5); }],
    ['arcade on again, a coin, a burst', (s) => { act(() => { s.api().setArcadeOn(true); }); s.key('keydown', 'Enter', { key: 'Enter' }); s.key('keydown', 'Space'); s.run(20); s.key('keyup', 'Space'); }],
    ['run on', (s) => s.run(300)],
    ['Escape leaves the arcade', (s) => s.key('keydown', 'Escape', { key: 'Escape' })],
    ['Space outside the arcade', (s) => s.key('keydown', 'Space')],
  ] },
  'the chase camera, a coin that throws': { opts: { lock: 'throws' }, steps: [
    ['arcade on, chase camera', (s) => { act(() => { s.api().setArcadeOn(true); s.api().setArcadeCamera('chase'); }); }],
    ['the coin by Enter, the lock throws', (s) => s.key('keydown', 'Enter', { key: 'Enter' })],
    ['chase keys steer', (s) => { s.key('keydown', 'KeyW'); s.key('keydown', 'KeyA'); s.run(60); s.key('keyup', 'KeyA'); s.run(30); s.key('keyup', 'KeyW'); s.run(60); }],
    ['island 2 in chase flies at altitude', (s) => { s.key('keydown', 'Digit2'); s.run(150); }],
    ['Tab in chase', (s) => { s.key('keydown', 'Tab', { key: 'Tab' }); s.run(120); }],
    ['fire in chase', (s) => { s.key('keydown', 'Space'); s.run(120); s.key('keyup', 'Space'); }],
    ['bomb in chase', (s) => { s.key('keydown', 'KeyB'); s.run(3); }],
    ['minimap press in chase', (s) => { s.api().pilotRef.current!.minimap.fit = { ox: 10, oy: 10, k: 0.5 }; act(() => { S.journal.push(`pressMinimap ${s.api().pressMinimap(MINI.x + MINI.w / 2, MINI.y + MINI.h / 2)}`); }); s.run(60); }],
    ['Enter on the locked star in chase', (s) => s.key('keydown', 'Enter', { key: 'Enter' })],
    ['Escape in chase leaves the arcade', (s) => { s.key('keydown', 'Escape', { key: 'Escape' }); s.run(3); }],
    ['arcade on again, back in chase', (s) => { act(() => { s.api().setArcadeOn(true); }); s.run(3); }],
    ['back to top from chase', (s) => { act(() => { s.api().setArcadeCamera('top'); }); s.run(30); }],
  ] },
  'the coin with a lock that rejects, then one already held': { opts: { lock: 'rejects' }, steps: [
    ['arcade on, chase camera', (s) => { act(() => { s.api().setArcadeOn(true); s.api().setArcadeCamera('chase'); }); }],
    ['coin from the panel', (s) => { act(() => { s.api().insertCoin(); }); }],
    ['the rejection lands', (s) => { s.run(1); }],
    ['coin again does nothing', (s) => { act(() => { s.api().insertCoin(); }); }],
  ] },
  'the end of a round and the initials': { steps: [
    ['arcade on, a round lost', (s) => {
      act(() => { s.api().setArcadeOn(true); });
      const a = s.api().pilotRef.current!.arcade!;
      a.phase = 'playing';
      a.score = 777;
      a.combat.lives = 0;
      s.run(1);
    }],
    ['D writes a letter', (s) => s.key('keydown', 'KeyD')],
    ['a digit is ignored', (s) => s.key('keydown', 'Digit4')],
    ['a digit naming an island is ignored too', (s) => { s.key('keydown', 'Digit1'); s.run(30); }],
    ['B and A write letters', (s) => { s.key('keydown', 'KeyB'); s.key('keydown', 'KeyA'); }],
    ['Enter files the score', (s) => { s.key('keydown', 'Enter', { key: 'Enter' }); s.run(5); }],
    ['run to the lobby', (s) => s.run(600)],
    ['a second round lost', (s) => {
      const a = s.api().pilotRef.current!.arcade!;
      s.key('keydown', 'Space'); s.key('keyup', 'Space');
      a.phase = 'playing';
      a.score = 900;
      a.combat.lives = 0;
      s.run(1);
    }],
    ['Escape gives the initials up', (s) => s.key('keydown', 'Escape', { key: 'Escape' })],
  ] },
  'stored choices and the props changing': { opts: { stored: JSON.stringify({ ship: 'hornet', iso: true, muted: true, volume: 2.5, level: 'hard', best: { dart: 12.7, saucer: -3, hornet: 'x' } }) }, steps: [
    ['new labels', (s) => s.rerender({ arcadeLabels: { ...LABELS, chain: 'KETTE' } })],
    ['arcade on', (s) => { act(() => { s.api().setArcadeOn(true); }); s.key('keydown', 'Space'); s.key('keyup', 'Space'); }],
    ['fire a little', (s) => { s.key('keydown', 'Space'); s.run(40); s.key('keyup', 'Space'); }],
    ['hold D, then the map loses focus', (s) => { s.key('keydown', 'KeyD'); s.rerender({ focused: false }); s.run(20); }],
    ['keys while unfocused', (s) => s.key('keydown', 'KeyD')],
    ['focused again', (s) => { s.rerender({ focused: true }); s.key('keydown', 'KeyS'); s.run(10); }],
    ['the constellation goes away', (s) => { s.rerender({ active: false }); s.run(5); }],
    ['it comes back', (s) => { s.rerender({ active: true }); s.key('keydown', 'KeyW'); s.run(10); }],
  ] },
  'unreadable stored choices': { opts: { stored: '{not json' }, steps: [
    ['arcade on', (s) => { act(() => { s.api().setArcadeOn(true); }); }],
  ] },
  'the iso legacy flag loses to a stored camera': { opts: { stored: JSON.stringify({ camera: 'chase', iso: true, volume: 0, best: { saucer: 5 } }) }, steps: [
    ['arcade on', (s) => { act(() => { s.api().setArcadeOn(true); }); }],
    ['arcade off', (s) => { act(() => { s.api().setArcadeOn(false); }); }],
  ] },
};

const GOLDEN = path.join(__dirname, 'useStarPilot.golden.json');

describe('useStarPilot characterization', () => {
  it('plays every scripted session exactly as it did when the golden file was written', { timeout: 120_000 }, () => {
    const actual: Record<string, unknown> = {};
    for (const [name, { steps, opts }] of Object.entries(SESSIONS)) actual[name] = play(steps, opts);
    // Played twice: a session that leaks into the next would show here.
    const again: Record<string, unknown> = {};
    for (const [name, { steps, opts }] of Object.entries(SESSIONS)) again[name] = play(steps, opts);
    expect(again).toEqual(actual);
    if (process.env.MNEMO_WRITE_GOLDEN === '1') nodeFs.writeFileSync(GOLDEN, `${JSON.stringify(actual, null, 1)}\n`);
    const expected = JSON.parse(nodeFs.readFileSync(GOLDEN, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(actual)).toEqual(Object.keys(expected));
    expect(actual).toEqual(expected);
  });
});
