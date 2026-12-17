// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetHost.test.tsx — the canvas hears every widget go fullscreen.
 *
 * The bug this locks down: `onModeChange` was a prop each widget component had
 * to forward to its shell, and fifteen of the sixteen did not. The canvas
 * therefore never learned that a hub app, a chat or a viewer was maximized, so
 * it never neutralized the plane's pan/zoom — and the widget's inset:0 box
 * filled the TRANSFORMED plane instead of the viewport. With the view panned
 * 2 300px down, "fullscreen" rendered 2 300px below the fold, which reads
 * exactly like "the app went to the bottom of the canvas".
 *
 * So the shell below is mounted WITHOUT the prop, on purpose.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRef } from 'react';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import { WidgetHostProvider } from './widgetHost';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); });

async function mountShell(onModeChange: (id: string, mode: string) => void) {
  const canvasRef = createRef<HTMLDivElement>();
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(
      <div ref={canvasRef}>
        <WidgetHostProvider value={{ onModeChange }}>
          <WidgetShell
            id="plugin-hub-app"
            title="Hub app"
            initialX={40}
            initialY={60}
            zIndex={5}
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
  return view as ReturnType<typeof render>;
}

describe('widget host — mode changes reach the canvas', () => {
  it('reports fullscreen even though the widget forwards no prop', async () => {
    const onModeChange = vi.fn();
    await mountShell(onModeChange);

    fireEvent.click(screen.getByTitle('Fullscreen'));
    expect(onModeChange).toHaveBeenCalledWith('plugin-hub-app', 'max');
  });

  it('reports the way back, so the canvas stops neutralizing its own pan', async () => {
    const onModeChange = vi.fn();
    await mountShell(onModeChange);

    fireEvent.click(screen.getByTitle('Fullscreen'));
    fireEvent.click(screen.getByTitle('Leave fullscreen'));
    expect(onModeChange).toHaveBeenLastCalledWith('plugin-hub-app', 'normal');
  });

  it('reports a roll-up too — a minimized widget is no longer the maximized one', async () => {
    const onModeChange = vi.fn();
    await mountShell(onModeChange);

    fireEvent.click(screen.getByTitle('Roll up'));
    expect(onModeChange).toHaveBeenCalledWith('plugin-hub-app', 'mini');
  });

  /*
   * Field 2026-12-08 (MascotStudio, top dock): the canvas still said
   * "fullscreen" while the shell on screen was a plain window, cut off under
   * the dock. A shell that goes away in 'max' left the canvas neutralized.
   */
  it('reports leaving fullscreen when it unmounts while maximized', async () => {
    const onModeChange = vi.fn();
    const view = await mountShell(onModeChange);

    fireEvent.click(screen.getByTitle('Fullscreen'));
    view.unmount();
    expect(onModeChange).toHaveBeenLastCalledWith('plugin-hub-app', 'normal');
  });

  it('says nothing at unmount when it was not fullscreen', async () => {
    const onModeChange = vi.fn();
    const view = await mountShell(onModeChange);

    view.unmount();
    expect(onModeChange).not.toHaveBeenCalled();
  });

  it('works with no host at all — a shell outside a canvas still toggles', async () => {
    const canvasRef = createRef<HTMLDivElement>();
    await act(async () => {
      render(
        <div ref={canvasRef}>
          <WidgetShell
            id="standalone"
            title="Alone"
            initialX={0}
            initialY={0}
            zIndex={1}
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
        </div>,
      );
    });
    // No provider, no crash: the context defaults to an empty host.
    expect(() => fireEvent.click(screen.getByTitle('Fullscreen'))).not.toThrow();
    expect(screen.getByTitle('Leave fullscreen')).toBeInTheDocument();
  });
});
