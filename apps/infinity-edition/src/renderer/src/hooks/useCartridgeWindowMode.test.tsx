// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A cartridge asks for its own window fullscreen (a double-click in its
 * distance view, field 2026-12-08), and only its own frame is heard.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useCartridgeWindowMode, CARTRIDGE_WINDOW_MODE_MESSAGE } from './useCartridgeWindowMode';
import { WIDGET_MODE_EVENT } from '../lib/keybindings';

const PLUGIN = '@x/studio';
const WIDGET = 'plugin-@x/studio-main';

function frame(): HTMLIFrameElement {
  const el = document.createElement('iframe');
  document.body.appendChild(el);
  return el;
}

function listen() {
  const asked: unknown[] = [];
  const on = (e: Event) => asked.push((e as CustomEvent).detail);
  window.addEventListener(WIDGET_MODE_EVENT, on);
  return { asked, off: () => window.removeEventListener(WIDGET_MODE_EVENT, on) };
}

function post(source: Window | null, data: unknown): void {
  window.dispatchEvent(new MessageEvent('message', { data, source }));
}

afterEach(() => { document.body.innerHTML = ''; });

describe('useCartridgeWindowMode', () => {
  it('puts its own window fullscreen, and back, when its own frame asks', () => {
    const own = frame();
    const ref = { current: own };
    const ev = listen();
    const hook = renderHook(() => useCartridgeWindowMode(WIDGET, PLUGIN, ref));

    post(own.contentWindow, { type: CARTRIDGE_WINDOW_MODE_MESSAGE, pluginId: PLUGIN, mode: 'max' });
    post(own.contentWindow, { type: CARTRIDGE_WINDOW_MODE_MESSAGE, pluginId: PLUGIN, mode: 'normal' });
    expect(ev.asked).toEqual([{ id: WIDGET, mode: 'max' }, { id: WIDGET, mode: 'normal' }]);

    hook.unmount();
    ev.off();
  });

  it('ignores another frame, another cartridge id and an unknown mode', () => {
    const own = frame();
    const other = frame();
    const ref = { current: own };
    const ev = listen();
    const hook = renderHook(() => useCartridgeWindowMode(WIDGET, PLUGIN, ref));

    post(other.contentWindow, { type: CARTRIDGE_WINDOW_MODE_MESSAGE, pluginId: PLUGIN, mode: 'max' });
    post(own.contentWindow, { type: CARTRIDGE_WINDOW_MODE_MESSAGE, pluginId: '@x/other', mode: 'max' });
    post(own.contentWindow, { type: CARTRIDGE_WINDOW_MODE_MESSAGE, pluginId: PLUGIN, mode: 'mini' });
    expect(ev.asked).toEqual([]);

    hook.unmount();
    ev.off();
  });
});
