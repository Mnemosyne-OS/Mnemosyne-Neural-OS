// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FileDropZone.test — the three drop targets now say the same things.
 *
 * What is pinned here is what the zone REFUSES to draw as much as what it
 * draws: no bar over a total nobody measured, a spinner that actually turns,
 * and a busy zone that cannot be clicked into starting a second job.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import FileDropZone from './FileDropZone';
import { DROP_ACCENT, DROP_TINT } from './dropZoneStyle';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const show = (props: Partial<React.ComponentProps<typeof FileDropZone>> = {}) =>
  render(
    <FileDropZone
      data-testid="zone"
      over={false}
      zoneRef={() => undefined}
      icon={<span data-testid="rest-icon">icon</span>}
      title="Drop an audio file here"
      {...props}
    />,
  );

describe('at rest', () => {
  it('shows its icon, its sentence and what it takes', () => {
    show({ hint: 'mp3, m4a, wav' });
    expect(screen.getByTestId('rest-icon')).toBeTruthy();
    expect(screen.getByText('Drop an audio file here')).toBeTruthy();
    expect(screen.getByText('mp3, m4a, wav')).toBeTruthy();
    expect(screen.getByTestId('zone').dataset.over).toBe('no');
  });

  it('takes the shared accent while something hovers it', () => {
    show({ over: true });
    const zone = screen.getByTestId('zone');
    expect(zone.dataset.over).toBe('yes');
    // 🚨 The SAME token the gallery overlay uses: three hand-written copies of
    // this colour are how one gesture came to look like three features.
    expect(zone.style.borderColor || zone.style.border).toContain('accent-violet');
    expect(zone.style.background).toContain('color-mix');
    expect(DROP_TINT).toContain(DROP_ACCENT);
  });

  it('is reachable by keyboard when it can be activated', () => {
    const onActivate = vi.fn();
    show({ onActivate });
    const zone = screen.getByTestId('zone');
    expect(zone.getAttribute('role')).toBe('button');
    fireEvent.keyDown(zone, { key: 'Enter' });
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('is NOT a button when there is nothing to activate', () => {
    // A zone that only accepts drops must not read as clickable.
    show();
    expect(screen.getByTestId('zone').getAttribute('role')).toBeNull();
  });
});

describe('while it is working', () => {
  it('replaces the sentence with what is being read, and says it is busy', () => {
    show({ busyLabel: 'Importing interview.mp3…' });
    const zone = screen.getByTestId('zone');
    expect(zone.dataset.busy).toBe('yes');
    expect(zone.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Importing interview.mp3…')).toBeTruthy();
    // The resting icon is gone; a spinner took its place.
    expect(screen.queryByTestId('rest-icon')).toBeNull();
  });

  it('turns the spinner — a frozen ring is what a dead control looks like', () => {
    const { container } = show({ busyLabel: 'Reading…' });
    expect(container.querySelector('.mnemo-spin')).toBeTruthy();
  });

  it('draws NO progress bar, ever', () => {
    // 🎭 Nothing on this path measures a total, and a bar is a very convincing
    // way of showing a number nobody has.
    const { container } = show({ busyLabel: 'Reading…', busySince: Date.now() - 5_000 });
    expect(container.querySelector('progress')).toBeNull();
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
  });

  it('offers a clock instead, and it ticks', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    show({ busyLabel: 'Reading…', busySince: Date.now() });
    const before = screen.getByTestId('drop-elapsed').textContent;
    await act(async () => { vi.advanceTimersByTime(2_000); });
    expect(screen.getByTestId('drop-elapsed').textContent).not.toBe(before);
  });

  it('has no clock when nobody said when it started', () => {
    // 🎭 A counter from an unknown start is a number nobody measured.
    show({ busyLabel: 'Reading…' });
    expect(screen.queryByTestId('drop-elapsed')).toBeNull();
  });

  it('cannot be clicked into starting a second job', () => {
    const onActivate = vi.fn();
    show({ onActivate, busyLabel: 'Reading…' });
    const zone = screen.getByTestId('zone');
    fireEvent.click(zone);
    fireEvent.keyDown(zone, { key: 'Enter' });
    expect(onActivate).not.toHaveBeenCalled();
  });
});

describe('the two shapes', () => {
  it('is a column when it is the panel, a row when it is a field', () => {
    show();
    expect(screen.getByTestId('zone').style.flexDirection).toBe('column');
    cleanup();
    show({ variant: 'inline' });
    // A row is what a field inside a modal has room for; growing it to a panel
    // would push the dialog's own buttons off screen.
    expect(screen.getByTestId('zone').style.flexDirection).toBe('row');
  });

  it('only fills its row when asked to', () => {
    show({ variant: 'inline' });
    expect(screen.getByTestId('zone').style.flex).toBe('');
    cleanup();
    show({ variant: 'inline', grow: true });
    // 🪤 jsdom expands the shorthand: `flex: 1` reads back as '1 1 0%'.
    expect(screen.getByTestId('zone').style.flex).toBe('1 1 0%');
  });
});
