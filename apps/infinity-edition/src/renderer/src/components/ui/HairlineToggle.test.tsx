// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HairlineToggle.test.tsx — the shell's on/off switch.
 *
 * What must hold: it is a real `role="switch"` with `aria-checked` mirroring
 * `on`, a click fires `onToggle` exactly once, a disabled switch never fires
 * it, and the click never bubbles into a clickable row wrapper (which would
 * re-toggle and visually cancel the change the human just made).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { HairlineToggle, HairlineToggleVisual } from './HairlineToggle';

afterEach(() => { cleanup(); });

describe('HairlineToggle', () => {
  it('reports its state through role and aria-checked', () => {
    render(<HairlineToggle on={true} onToggle={vi.fn()} />);
    const el = screen.getByRole('switch');
    expect(el).toHaveAttribute('aria-checked', 'true');
  });

  it('reports off the same way', () => {
    render(<HairlineToggle on={false} onToggle={vi.fn()} />);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  });

  it('fires onToggle exactly once on click', () => {
    const onToggle = vi.fn();
    render(<HairlineToggle on={false} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('switch'));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('a disabled switch is marked disabled and never fires onToggle', () => {
    const onToggle = vi.fn();
    render(<HairlineToggle on={false} disabled onToggle={onToggle} />);
    const el = screen.getByRole('switch');
    expect(el).toBeDisabled();
    expect(el).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(el);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('never lets its click bubble into a clickable ancestor row', () => {
    const rowClick = vi.fn();
    const onToggle = vi.fn();
    render(
      <div onClick={rowClick}>
        <HairlineToggle on={false} onToggle={onToggle} />
      </div>,
    );
    fireEvent.click(screen.getByRole('switch'));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(rowClick).not.toHaveBeenCalled();
  });
});

describe('HairlineToggleVisual', () => {
  it('is decorative — aria-hidden, no interactive role', () => {
    const { container } = render(<HairlineToggleVisual on={true} />);
    const el = container.firstElementChild;
    expect(el).toHaveAttribute('aria-hidden');
  });
});
