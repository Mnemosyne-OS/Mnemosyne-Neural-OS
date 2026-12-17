// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.behindFullscreen.test — a fullscreen window shows the wallpaper,
 * not the windows below it.
 *
 * Field 2026-12-10: under Glass the fullscreen panel is half transparent and
 * blurred, and the neutralized plane brings the windows near its origin on
 * screen. Two image viewers opened from the chat the day before showed through
 * every fullscreen app, reboot after reboot. A window drawn below the
 * fullscreen one now hides its panel; one drawn above stays visible.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRef } from 'react';
import { render, act, cleanup } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import { WidgetHostProvider } from './widgetHost';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); });

async function panelOf(zIndex: number, fullscreenZ: number | null | undefined): Promise<HTMLElement> {
  const canvasRef = createRef<HTMLDivElement>();
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(
      <div ref={canvasRef}>
        <WidgetHostProvider value={{ fullscreenZ }}>
          <WidgetShell
            id="images-1"
            title="Image"
            initialX={0}
            initialY={0}
            zIndex={zIndex}
            canvasRef={canvasRef}
            others={[]}
            onFocus={() => {}}
            onClose={() => {}}
            onDragEnd={() => {}}
            onResizeEnd={() => {}}
            onGuide={() => {}}
          >
            <div>body</div>
          </WidgetShell>
        </WidgetHostProvider>
      </div>,
    );
  });
  const panel = (view as ReturnType<typeof render>).container.querySelector('.mnemo-widget-panel');
  if (!(panel instanceof HTMLElement)) throw new Error('no panel rendered');
  return panel;
}

describe('a window below a fullscreen one', () => {
  it('hides its panel', async () => {
    const panel = await panelOf(3, 7);
    expect(panel.style.opacity).toBe('0');
    expect(panel.hasAttribute('data-widget-behind-fullscreen')).toBe(true);
  });

  it('stays visible when it is drawn above the fullscreen window', async () => {
    const panel = await panelOf(9, 7);
    expect(panel.style.opacity).toBe('');
    expect(panel.hasAttribute('data-widget-behind-fullscreen')).toBe(false);
  });

  it('stays visible when no window is fullscreen', async () => {
    expect((await panelOf(3, null)).style.opacity).toBe('');
    expect((await panelOf(3, undefined)).style.opacity).toBe('');
  });
});
