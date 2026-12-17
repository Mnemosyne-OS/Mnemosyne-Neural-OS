// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.themeMarks.test.tsx — what the shell says on its panel for the
 * themes that draw on it.
 *
 * HUD draws its corner brackets on `.mnemo-widget-panel:not([data-widget-bare])`,
 * lit on `[data-widget-active]`, and squares the shell through
 * `--widget-shell-radius` (globals.css). The first tests pinned those three as
 * source text of WidgetShell.tsx: an attribute broken with its string kept in
 * a comment left them green (cold review, 2026-11-11). This mounts the shell
 * and reads the panel.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, cleanup, fireEvent, screen } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import { setCanvasZoom } from '../canvas/canvasPan';

function stubCanvas(w = 1280, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w });
  Object.defineProperty(el, 'clientHeight', { value: h });
  document.body.appendChild(el);
  return { current: el };
}

async function mount(over: Record<string, unknown> = {}) {
  await act(async () => {
    render(
      <WidgetShell
        id="chat" title="Mnemosyne OS" icon="◎" initW={460} initH={560} initialX={0} initialY={0} zIndex={1}
        canvasRef={stubCanvas()} others={[]}
        onFocus={() => {}} onClose={() => {}} onDragEnd={() => {}} onResizeEnd={() => {}} onGuide={() => {}}
        {...over}
      >
        <div>body</div>
      </WidgetShell>,
    );
  });
}
const panel = () => document.querySelector('.mnemo-widget-panel') as HTMLElement;

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); localStorage.setItem('mnemo_lang', 'en'); });
afterEach(() => { cleanup(); document.body.innerHTML = ''; setCanvasZoom(1); });

describe('WidgetShell — the marks a theme reads on the panel', () => {
  it('a framed window is not bare; rolled up into a view of its own, it is', async () => {
    await mount({ miniView: <div data-testid="orb">orb</div> });
    expect(panel().hasAttribute('data-widget-bare')).toBe(false);
    await act(async () => { fireEvent.click(screen.getByTitle('Roll up')); });
    expect(screen.queryByTestId('orb')).not.toBeNull();
    // The bare orb has no frame to mark: no brackets around it.
    expect(panel().hasAttribute('data-widget-bare')).toBe(true);
  });

  it('a window with no view of its own, rolled up to its bar, keeps its frame', async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getByTitle('Roll up')); });
    expect(panel().hasAttribute('data-widget-bare')).toBe(false);
  });

  it('the focused window says so, the others do not', async () => {
    await mount({ isActive: true });
    expect(panel().hasAttribute('data-widget-active')).toBe(true);
    cleanup(); document.body.innerHTML = '';
    await mount({ isActive: false });
    expect(panel().hasAttribute('data-widget-active')).toBe(false);
  });

  it('the corner is the theme token while framed, and square once maximised', async () => {
    await mount();
    expect(panel().style.borderRadius).toBe('var(--widget-shell-radius)');
    await act(async () => { fireEvent.click(screen.getByTitle('Fullscreen')); });
    // jsdom serialises a numeric 0 radius as "0px" (or "0").
    expect(['0', '0px']).toContain(panel().style.borderRadius);
    // A maximised window is still framed for the stylesheet: HUD draws its brackets there too.
    expect(panel().hasAttribute('data-widget-bare')).toBe(false);
  });
});
