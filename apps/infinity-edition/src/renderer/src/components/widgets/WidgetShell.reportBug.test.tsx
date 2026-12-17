// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.reportBug.test.tsx — the WIRING, mounted for real.
 *
 * The pieces each have their own tests. What this one exercises is the path a
 * person takes: a real shell inside a real provider, a press on the control in
 * the header, and the modal opening against THAT window's id. The Todo lesson
 * (doc 96 §11) is that every piece can be right while nothing is connected.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import BugReportProvider from '../feedback/BugReportProvider';

function stubCanvas(w = 1280, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w });
  Object.defineProperty(el, 'clientHeight', { value: h });
  document.body.appendChild(el);
  return { current: el };
}

async function mount(options: { provider?: boolean; canReportBug?: boolean } = {}) {
  const { provider = true, canReportBug } = options;
  const shell = (
    <WidgetShell
      id="chat"
      title="CHAT"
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
      canReportBug={canReportBug}
    >
      <div>body</div>
    </WidgetShell>
  );
  await act(async () => {
    render(provider ? <BugReportProvider>{shell}</BugReportProvider> : shell);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  window.mnemo.feedback.diagnostics = vi.fn().mockResolvedValue({
    success: true, data: { context: { app: '1.0.0-test' }, wallet: '0x' + '1'.repeat(40) },
  });
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('report a problem, from any window', () => {
  it('draws the control when something can answer it', async () => {
    await mount();
    expect(screen.getByTestId('widget-report-bug')).toBeTruthy();
  });

  it('draws nothing when no provider is mounted', async () => {
    // A control that cannot work is worse than an absent one, and this is the
    // shape a bare window or a test gets.
    await mount({ provider: false });
    expect(screen.queryByTestId('widget-report-bug')).toBeNull();
  });

  it('respects a window that opted out', async () => {
    await mount({ canReportBug: false });
    expect(screen.queryByTestId('widget-report-bug')).toBeNull();
  });

  it('opens the report against THIS window', async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('widget-report-bug')); });
    // Awaited: the modal is behind a lazy boundary and arrives with its chunk.
    expect(await screen.findByTestId('bug-report-overlay')).toBeTruthy();
    expect(screen.getByText('Window: CHAT')).toBeTruthy();
    expect(window.mnemo.feedback.diagnostics).toHaveBeenCalledWith(
      expect.objectContaining({ surface: 'chat' }),
    );
  });

  it('carries a tooltip a human can read', async () => {
    await mount();
    expect(screen.getByTestId('widget-report-bug').getAttribute('title')).toBe('Report a problem');
  });

  it('stands visible without being hovered', async () => {
    // It used to rest at opacity 0 and appear on hover. A control nobody can
    // see is one nobody uses, and this one exists to be pressed at the moment
    // something breaks — not found by sweeping a pointer over a title bar.
    await mount();
    const button = screen.getByTestId('widget-report-bug');
    expect(button.style.opacity).toBe('');
  });

  it('never hides itself again once the pointer leaves the header', async () => {
    // The guard on the mutation that would restore hover-gating: leaving the
    // header must not take the control away with it.
    await mount();
    const button = screen.getByTestId('widget-report-bug');
    const header = button.closest('[style]')?.parentElement as HTMLElement;
    await act(async () => {
      fireEvent.mouseEnter(header);
      fireEvent.mouseLeave(header);
    });
    expect(button.style.opacity).toBe('');
    expect(screen.getByTestId('widget-report-bug')).toBeTruthy();
  });
});
