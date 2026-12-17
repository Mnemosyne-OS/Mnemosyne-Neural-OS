// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import WidgetShellHeader, { type WidgetShellHeaderProps } from './WidgetShellHeader';

const base: WidgetShellHeaderProps = {
  icon: '◈', title: 'Test', isMini: false, isMax: false, canMaximize: true,
  onToggleMini: () => {}, onToggleMax: () => {}, onClose: () => {},
  toggleMiniLabel: 'min', toggleMaxLabel: 'max', closeLabel: 'close',
};

function lensOf(container: HTMLElement): HTMLElement {
  return container.querySelector('[data-widget-chrome-lens]') as HTMLElement;
}

describe('WidgetShellHeader — chrome lens', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('magnifies the buttons on hover when the board is zoomed out', () => {
    const { container } = render(<WidgetShellHeader {...base} zoom={0.4} />);
    const header = container.firstElementChild as HTMLElement;
    expect(lensOf(container).dataset.widgetChromeLens).toBe('closed');
    fireEvent.mouseEnter(header);
    expect(lensOf(container).dataset.widgetChromeLens).toBe('open');
    expect(lensOf(container).style.transform).toBe('scale(2.5)');
  });

  it('closes after a grace delay, not on the first pixel out', () => {
    vi.useFakeTimers();
    const { container } = render(<WidgetShellHeader {...base} zoom={0.4} />);
    const header = container.firstElementChild as HTMLElement;
    fireEvent.mouseEnter(header);
    fireEvent.mouseLeave(header);
    expect(lensOf(container).dataset.widgetChromeLens).toBe('open');
    act(() => { vi.advanceTimersByTime(300); });
    expect(lensOf(container).dataset.widgetChromeLens).toBe('closed');
  });

  it('does nothing at normal zoom', () => {
    const { container } = render(<WidgetShellHeader {...base} zoom={1} />);
    fireEvent.mouseEnter(container.firstElementChild as HTMLElement);
    expect(lensOf(container).dataset.widgetChromeLens).toBe('closed');
    expect(lensOf(container).style.transform).toBe('scale(1)');
  });

  it('does nothing on a maximized window', () => {
    const { container } = render(<WidgetShellHeader {...base} isMax zoom={0.3} />);
    fireEvent.mouseEnter(container.firstElementChild as HTMLElement);
    expect(lensOf(container).dataset.widgetChromeLens).toBe('closed');
  });
});
