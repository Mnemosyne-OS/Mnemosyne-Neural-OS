// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Golden reference for CaptureVeilApp's `onKey` (the veil's keyboard), written
 * by the unsplit component (CONVENTIONS 4.3) and replayed after its split.
 *
 * The veil is rendered whole and driven by keystrokes (and the few pointer
 * gestures that make a region and a mark). After each step it records whether
 * the key was taken (`defaultPrevented`), every call the veil made to
 * `window.mnemo.captures`, which element holds the focus, the buttons shown
 * pressed, and a fingerprint of the whole DOM, so any change of state a key
 * makes (help, tool, colour, marks, region, zoom, frame) shows.
 */
import { createElement } from 'react';
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice } from '../../testing/goldenKit';
import CaptureVeilApp from './CaptureVeilApp';

const GOLDEN = join(__dirname, 'CaptureVeilApp.onKey.golden.json');

type Api = Record<string, ReturnType<typeof vi.fn>>;
const api = (): Api => window.mnemo.captures as unknown as Api;

function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const v = new DataView(b.buffer);
  v.setUint32(8, 13);
  b.set([0x49, 0x48, 0x44, 0x52], 12);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

const AGENT = { sessionId: 's1', harness: 'claude-code', label: 'wt-captures', agentName: 'Claude Code', cwd: 'C:/r', branch: 'feat', lastEventAt: null };
const FRAMES = [{ index: 0, at: 9_000, width: 1000, height: 600 }, { index: 1, at: 9_800, width: 1000, height: 600 }];

/** A short, stable fingerprint of a string (FNV-1a). */
function fingerprint(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

type Ctx = { container: HTMLElement };
type Step = { label: string; run: (c: Ctx) => unknown | Promise<unknown> };
interface Scenario { name: string; frames?: boolean; steps: Step[] }

let prevented: boolean[] = [];
const seen = new Map<string, number>();

function key(target: EventTarget, init: KeyboardEventInit): void {
  const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  fireEvent(target as Element, ev);
  prevented.push(ev.defaultPrevented);
}
const press = (label: string, init: KeyboardEventInit): Step => ({ label, run: () => key(window, init) });
const pressOn = (label: string, pick: () => Element, init: KeyboardEventInit): Step => ({ label, run: () => key(pick(), init) });

const veil = (): Element => screen.getByTestId('capture-veil');
function click(x: number, y: number, id: number): void {
  const v = veil();
  fireEvent.pointerDown(v, { button: 0, clientX: x, clientY: y, pointerId: id });
  fireEvent.pointerUp(v, { clientX: x, clientY: y, pointerId: id });
}
const markA: Step = { label: 'pin mark A', run: () => click(150, 120, 2) };
const markB: Step = { label: 'pin mark B', run: () => click(400, 300, 3) };
/** Picks mark `i` from the panel's comment list (its row selects it). */
const pick = (i: number): Step => ({
  label: `select mark ${i + 1} from the list`,
  run: () => {
    const rows = [...screen.getByTestId('capture-panel').querySelectorAll('div')].filter((d) => d.querySelector(':scope > textarea, :scope > input') && d.style.gap === '6px');
    if (rows[i]) fireEvent.pointerDown(rows[i]!);
  },
});

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

/** What the veil asked main since the last look. */
function calls(): unknown[] {
  const out: unknown[] = [];
  for (const [name, fn] of Object.entries(api())) {
    if (typeof fn?.mock?.calls?.length !== 'number') continue;
    const from = seen.get(name) ?? 0;
    for (const args of fn.mock.calls.slice(from)) out.push([name, ...args.map((a: unknown) => (a instanceof Uint8Array ? `bytes(${a.length})` : a))]);
    seen.set(name, fn.mock.calls.length);
  }
  return JSON.parse(JSON.stringify(out, (_k, v: unknown) => (v instanceof Uint8Array ? `bytes(${v.length})` : v))) as unknown[];
}

function look(c: Ctx) {
  const html = c.container.innerHTML.replace(/(src|href)="[^"]*"/g, '$1=""');
  const active = document.activeElement;
  return {
    prevented: prevented.splice(0),
    calls: calls(),
    focus: active && active !== document.body ? `${active.tagName}${active.getAttribute('placeholder') ? `[${active.getAttribute('placeholder')}]` : ''}` : 'body',
    pressed: [...c.container.querySelectorAll('[aria-pressed="true"]')].map((b) => b.getAttribute('aria-label') ?? b.textContent ?? ''),
    panel: !!c.container.querySelector('[data-testid="capture-panel"]'),
    marks: [...c.container.querySelectorAll('svg circle, svg rect, svg line, svg path')].map((el) => `${el.tagName}:${el.getAttribute('fill') ?? ''}:${el.getAttribute('stroke') ?? ''}:${el.getAttribute('stroke-width') ?? ''}`),
    dom: fingerprint(html),
  };
}

const SCENARIOS: Scenario[] = [
  {
    name: 'before the picture arrives: Enter takes no whole screen',
    steps: [press('enter, no picture yet', { key: 'Enter' })],
  },
  {
    name: 'no region: help, view, frames, keys that need a region, Escape through its layers, then the whole screen',
    frames: true,
    steps: [
      { label: 'loaded', run: () => undefined },
      press('? opens the help', { key: '?' }),
      press('escape closes the help', { key: 'Escape' }),
      press('? again', { key: '?' }),
      press('? closes it', { key: '?' }),
      press('0 resets the view', { key: '0', code: 'Digit0' }),
      press('r needs a region', { key: 'r' }),
      press('ctrl+c needs a region', { key: 'c', ctrlKey: true }),
      press('alt+r is left alone', { key: 'r', altKey: true }),
      press('← one frame back', { key: 'ArrowLeft' }),
      press('← steps back from the frame shown', { key: 'ArrowLeft' }),
      press('shift+→ five frames on', { key: 'ArrowRight', shiftKey: true }),
      press('ctrl+enter takes the whole screen', { key: 'Enter', ctrlKey: true }),
    ],
  },
  {
    name: 'a region: tools, colours, marks, selection, undo, delete, reselect, copy, the field, Escape, save',
    steps: [
      { label: 'loaded', run: () => undefined },
      press('enter takes the whole screen', { key: 'Enter' }),
      press('a: arrow', { key: 'a' }),
      press('t: text', { key: 't' }),
      press('p: pin', { key: 'p' }),
      press('n: pin', { key: 'n' }),
      press('r: rectangle', { key: 'R' }),
      press('3: third colour', { key: '3' }),
      press('azerty 2 by its code', { key: 'é', code: 'Digit2' }),
      press('9: no such colour', { key: '9' }),
      press('x: nothing', { key: 'x' }),
      press('ctrl+shift+c is not a copy', { key: 'c', ctrlKey: true, shiftKey: true }),
      press('n: pins for the marks', { key: 'n' }),
      markA,
      markB,
      pick(0),
      press('4 recolours the selected mark', { key: '4' }),
      press('escape drops the selection', { key: 'Escape' }),
      press('5 with nothing selected', { key: '5' }),
      press('delete with nothing selected', { key: 'Delete' }),
      pick(1),
      press('backspace deletes the selected mark', { key: 'Backspace' }),
      press('ctrl+z takes the last mark back', { key: 'z', ctrlKey: true }),
      markA,
      press('s with marks keeps the region', { key: 's' }),
      press('ctrl+c copies', { key: 'c', ctrlKey: true }),
      press('meta+z also undoes', { key: 'Z', metaKey: true }),
      press('ctrl+z with no marks', { key: 'z', ctrlKey: true }),
      press('s with no marks reselects', { key: 's' }),
      press('enter takes the whole screen again', { key: 'Enter' }),
      press('? opens the help', { key: '?' }),
      pressOn('enter on a button presses that button, never save', () => screen.getAllByRole('button')[0]!, { key: 'Enter' }),
      { label: 'focus the title field', run: () => { (screen.getByTestId('capture-panel').querySelector('input, textarea') as HTMLElement | null)?.focus(); } },
      pressOn('r while typing', () => document.activeElement ?? document.body, { key: 'r' }),
      pressOn('escape while typing blurs', () => document.activeElement ?? document.body, { key: 'Escape' }),
      press('escape closes the help', { key: 'Escape' }),
      press('ctrl+enter saves', { key: 'Enter', ctrlKey: true }),
      press('ctrl+shift+enter saves and asks for the next', { key: 'Enter', ctrlKey: true, shiftKey: true }),
      press('escape cancels', { key: 'Escape' }),
    ],
  },
  {
    name: 'a region: plain Enter saves, Shift+Enter saves again',
    steps: [
      { label: 'loaded', run: () => undefined },
      press('enter takes the whole screen', { key: 'Enter' }),
      press('ctrl+c copies the region', { key: 'c', ctrlKey: true }),
      press('ctrl+KeyC on another layout copies too', { key: 'с', code: 'KeyC', ctrlKey: true }),
      press('enter saves', { key: 'Enter' }),
      press('shift+enter saves again', { key: 'Enter', shiftKey: true }),
    ],
  },
];

const spies: Array<{ mockRestore: () => void }> = [];

beforeEach(() => {
  window.history.pushState({}, '', '/?captureVeil=tk');
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });
  HTMLElement.prototype.setPointerCapture = vi.fn();
  spies.push(vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({ measureText: (s: string) => ({ width: s.length }) }, {
    get: (target, prop: string) => (prop in target ? (target as Record<string, unknown>)[prop] : () => undefined),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D));
  spies.push(vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb: BlobCallback) {
    cb({ arrayBuffer: async () => png(this.width, this.height).buffer } as unknown as Blob);
  }));
});
afterEach(() => { cleanup(); spies.splice(0).forEach((s) => s.mockRestore()); window.history.pushState({}, '', '/'); });

function script(frames: boolean): void {
  for (const fn of Object.values(api())) if (typeof fn?.mockClear === 'function') fn.mockClear();
  api().snapshot!.mockResolvedValue({
    success: true,
    data: {
      token: 'tk', png: png(2000, 1200), width: 2000, height: 1200, scaleFactor: 2, takenAt: 10_000,
      ...(frames ? { frames: FRAMES } : {}),
      folders: [{ slug: 'inbox', label: 'inbox', count: 0, fresh: 0, lastAt: null }, { slug: 'ui', label: 'UI bugs', count: 2, fresh: 1, lastAt: 1 }],
      agents: [AGENT], agentsFresh: true, last: { folder: 'ui', agentSessionId: 's1', agent: { sessionId: 's1', harness: 'claude-code', label: 'wt-captures', cwd: 'C:/r' } },
    },
  });
  api().finish!.mockResolvedValue({ success: false, error: 'HELD_FOR_THE_GOLDEN' });
  api().copy?.mockResolvedValue({ success: true, data: true });
  api().frame?.mockResolvedValue({ success: true, data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]) });
}

async function play(s: Scenario) {
  script(!!s.frames);
  prevented = [];
  seen.clear();
  const { container } = render(createElement(CaptureVeilApp));
  const c: Ctx = { container };
  const out: unknown[] = [];
  const isLoaded = (st: Step) => st.label === 'loaded';
  for (const st of s.steps) {
    if (isLoaded(st)) {
      await screen.findByTestId('capture-veil');
      await waitFor(() => { if (screen.queryByText('Opening the capture…')) throw new Error('still opening'); });
    }
    await act(async () => { await st.run(c); });
    await settle();
    out.push({ step: st.label, ...look(c) });
  }
  cleanup();
  return out;
}

describe('CaptureVeilApp onKey, pinned (golden)', () => {
  it('every scripted key does exactly what it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  }, 60_000);
});
