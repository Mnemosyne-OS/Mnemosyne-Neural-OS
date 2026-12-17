// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCartridgeGestures.test.tsx — a cartridge asks for gestures; the host
 * checks its manifest and the person's grant, then forwards only what it
 * declared, only to that iframe (doc 106 §32, lot 1).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { useRef } from 'react';
import { useCartridgeGestures, gesturesFromManifest } from './useCartridgeGestures';
import { gestureClientFor, sendGesture, sendDrag } from '../components/canvas/gesture/gestureClients';
import { setCanvasNeutralized } from '../components/canvas/canvasPan';

type Fn = ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<unknown>>>;
const plugins = () => (window as unknown as { mnemo: { plugins: { getInstalled: Fn; verifyPermission: Fn } } }).mnemo.plugins;

const MANIFEST = { permissions: ['gesture:receive'], gestures: { takes: ['orbit', 'depth', 'recenter'] } };

let frameWin: Window;
let posted: unknown[];

function Host({ active = true, loadCount = 0 }: { active?: boolean; loadCount?: number }) {
  const ref = useRef<HTMLIFrameElement | null>(null);
  useCartridgeGestures('atlas-win', 'body-atlas', ref, active, loadCount);
  return <iframe ref={(el) => { ref.current = el; if (el?.contentWindow) frameWin = el.contentWindow; }} src="http://localhost:5199/index.html" />;
}

const ask = (type = 'MNEMO_GESTURE_SUBSCRIBE', requestId = 'r1', source: Window | null = frameWin, pluginId = 'body-atlas') =>
  act(async () => {
    window.dispatchEvent(new MessageEvent('message', { data: { type, pluginId, requestId }, source }));
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
  });

beforeEach(() => {
  posted = [];
  plugins().getInstalled = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ success: true, plugins: [{ id: 'body-atlas', manifest: MANIFEST }] }));
  plugins().verifyPermission = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ success: true, isAuthorized: true }));
});
afterEach(() => { cleanup(); setCanvasNeutralized(false); });

function mount(props?: { active?: boolean; loadCount?: number }) {
  const r = render(<Host {...props} />);
  vi.spyOn(frameWin, 'postMessage').mockImplementation((m: unknown) => { posted.push(m); });
  return r;
}

describe('gesturesFromManifest', () => {
  it('needs the permission AND a valid takes list, and says which is missing', () => {
    expect(gesturesFromManifest(MANIFEST)).toEqual({ ok: true, takes: ['orbit', 'depth', 'recenter'], actions: [], labels: {} });
    expect(gesturesFromManifest({ gestures: { takes: ['orbit'] } })).toMatchObject({ ok: false, error: expect.stringContaining('gesture:receive') });
    expect(gesturesFromManifest({ permissions: ['gesture:receive'] })).toMatchObject({ ok: false, error: expect.stringContaining('gestures.takes') });
    expect(gesturesFromManifest({ permissions: ['gesture:receive'], gestures: { takes: ['fly'] } })).toMatchObject({ ok: false, error: expect.stringContaining('fly') });
    expect(gesturesFromManifest({ permissions: ['gesture:receive'], gestures: { takes: [] } }).ok).toBe(false);
    expect(gesturesFromManifest(undefined).ok).toBe(false);
  });
});

describe('the subscription', () => {
  it('checked and granted: READY with the declared gestures, then each one goes to this iframe', async () => {
    mount();
    await ask();
    expect(plugins().verifyPermission).toHaveBeenCalledWith('body-atlas', 'gesture:receive');
    expect(posted).toContainEqual({ type: 'MNEMO_GESTURE_READY', requestId: 'r1', takes: ['orbit', 'depth', 'recenter'], actions: [] });
    setCanvasNeutralized(true, 'atlas-win');
    expect(sendDrag(4, 5)).toBe(true);
    expect(sendGesture({ kind: 'zoom', factor: 2 })).toBeNull();
    expect(posted).toContainEqual({ type: 'MNEMO_GESTURE', requestId: 'r1', gesture: { kind: 'orbit', dx: 4, dy: 5 } });
  });

  it('a person who refuses: REFUSED, and no client', async () => {
    plugins().verifyPermission = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ success: true, isAuthorized: false }));
    mount();
    await ask();
    expect(posted).toContainEqual(expect.objectContaining({ type: 'MNEMO_GESTURE_REFUSED', requestId: 'r1' }));
    expect(gestureClientFor('atlas-win')).toBeNull();
  });

  it('a manifest without gestures is refused before any dialog', async () => {
    plugins().getInstalled = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ success: true, plugins: [{ id: 'body-atlas', manifest: { permissions: ['gesture:receive'] } }] }));
    mount();
    await ask();
    expect(plugins().verifyPermission).not.toHaveBeenCalled();
    expect(posted[0]).toMatchObject({ type: 'MNEMO_GESTURE_REFUSED', error: expect.stringContaining('gestures.takes') });
  });

  it('a request from another frame, or for another cartridge, is ignored', async () => {
    mount();
    await ask('MNEMO_GESTURE_SUBSCRIBE', 'r1', window);
    await ask('MNEMO_GESTURE_SUBSCRIBE', 'r1', frameWin, 'someone-else');
    expect(plugins().getInstalled).not.toHaveBeenCalled();
    expect(gestureClientFor('atlas-win')).toBeNull();
  });

  it('unsubscribe, a reload and unmounting all remove the client', async () => {
    const r = mount();
    await ask();
    expect(gestureClientFor('atlas-win')).not.toBeNull();
    await ask('MNEMO_GESTURE_UNSUBSCRIBE', 'r1');
    expect(gestureClientFor('atlas-win')).toBeNull();
    await ask('MNEMO_GESTURE_SUBSCRIBE', 'r2');
    expect(gestureClientFor('atlas-win')).not.toBeNull();
    r.rerender(<Host loadCount={1} />);
    expect(gestureClientFor('atlas-win')).toBeNull();
    await ask('MNEMO_GESTURE_SUBSCRIBE', 'r3');
    r.unmount();
    expect(gestureClientFor('atlas-win')).toBeNull();
  });

  it('a request still waiting on the dialog never registers once a newer one arrived', async () => {
    let grant!: (v: unknown) => void;
    plugins().verifyPermission = vi.fn()
      .mockImplementationOnce(() => new Promise(res => { grant = res; }))
      .mockImplementation(async () => ({ success: true, isAuthorized: true }));
    mount();
    await ask('MNEMO_GESTURE_SUBSCRIBE', 'old');
    await ask('MNEMO_GESTURE_SUBSCRIBE', 'new');
    await act(async () => { grant({ success: true, isAuthorized: true }); await new Promise(r => setTimeout(r, 0)); });
    expect(posted).not.toContainEqual(expect.objectContaining({ type: 'MNEMO_GESTURE_READY', requestId: 'old' }));
    expect(posted).toContainEqual(expect.objectContaining({ type: 'MNEMO_GESTURE_READY', requestId: 'new' }));
  });
});

describe("the app's own actions (doc 106 §32, lot 2)", () => {
  it('the client carries the app id and its actions; an action reaches only an app that declared it', async () => {
    plugins().getInstalled = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ success: true, plugins: [{ id: 'body-atlas', manifest: {
      ...MANIFEST, gestures: { takes: ['orbit'], actions: [{ id: 'explode', label: { en: 'Exploded view' } }] },
    } }] }));
    mount();
    await ask();
    const c = gestureClientFor('atlas-win');
    expect(c?.appId).toBe('body-atlas');
    expect(c?.actions).toEqual(['explode']);
    setCanvasNeutralized(true, 'atlas-win');
    expect(sendGesture({ kind: 'action', id: 'explode' })).toBe(true);
    expect(sendGesture({ kind: 'action', id: 'other' })).toBeNull();
    expect(posted).toContainEqual({ type: 'MNEMO_GESTURE', requestId: 'r1', gesture: { kind: 'action', id: 'explode' } });
  });
});

describe('where a screen point lands in the cartridge (point, select)', () => {
  it('in the iframe own px, corrected for the board scale; null outside', async () => {
    mount();
    await ask();
    const frame = document.querySelector('iframe')!;
    frame.getBoundingClientRect = () => ({ left: 100, top: 50, right: 300, bottom: 150, width: 200, height: 100, x: 100, y: 50, toJSON: () => ({}) });
    Object.defineProperty(frame, 'clientWidth', { configurable: true, value: 400 });
    const locate = gestureClientFor('atlas-win')?.locate;
    expect(locate?.(200, 100)).toEqual({ x: 200, y: 100 });
    expect(locate?.(99, 100)).toBeNull();
    expect(locate?.(200, 151)).toBeNull();
  });
});
