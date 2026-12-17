// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.modeEvent — "mets en plein écran", asked from outside.
 *
 * The mode is the shell's own state; a command reaches it through
 * `requestWidgetMode` (lib/keybindings), which must take the SAME path as a
 * click on the button: the canvas is told through `onModeChange`, and a
 * request for another window's id is ignored.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import { requestWidgetMode } from '../../lib/keybindings';

function stubCanvas(w = 1280, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w });
  Object.defineProperty(el, 'clientHeight', { value: h });
  document.body.appendChild(el);
  return { current: el };
}

async function mount(onModeChange: (m: 'normal' | 'mini' | 'max') => void) {
  const view = render(
    <WidgetShell
      id="notes"
      title="NOTES"
      initialX={0}
      initialY={0}
      zIndex={1}
      canvasRef={stubCanvas()}
      others={[]}
      onFocus={() => {}}
      onClose={() => {}}
      onDragEnd={() => {}}
      onResizeEnd={() => {}}
      onGuide={() => {}}
      onModeChange={onModeChange}
    >
      <div>body</div>
    </WidgetShell>,
  );
  await act(async () => {});
  return view;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
});
afterEach(() => cleanup());

describe('WidgetShell — a mode asked from outside', () => {
  it('takes "max" for its own id and reports it like a click would', async () => {
    const onModeChange = vi.fn();
    await mount(onModeChange);
    await act(async () => { requestWidgetMode('notes', 'max'); });
    expect(onModeChange).toHaveBeenCalledWith('max');
    await act(async () => { requestWidgetMode('notes', 'normal'); });
    expect(onModeChange).toHaveBeenLastCalledWith('normal');
  });

  it('ignores a request for another window', async () => {
    const onModeChange = vi.fn();
    await mount(onModeChange);
    await act(async () => { requestWidgetMode('agenda', 'max'); });
    expect(onModeChange).not.toHaveBeenCalled();
  });

  it('stops listening once unmounted (rule 10)', async () => {
    const onModeChange = vi.fn();
    const view = await mount(onModeChange);
    view.unmount();
    await act(async () => { requestWidgetMode('notes', 'max'); });
    expect(onModeChange).not.toHaveBeenCalled();
  });
});
