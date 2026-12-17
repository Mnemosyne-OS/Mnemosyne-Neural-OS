// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ProcessOverlay.test.tsx — a picture becoming a face (doc 181 §6): the list of
 * steps follows what the read has really produced, a cut-out Theia could not
 * make is said skipped, and the particles are let in (onDone) only once the
 * steps have been shown, never as soon as the face is read.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { ProcessOverlay } from './ProcessOverlay';
import type { ProcessView } from './processView';
import type { PortraitSpec } from '@mnemosyne_os/avatar/portraitFigure';

vi.mock('../../../i18n/useI18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../i18n/useI18n')>();
  const t = (k: string) => k;
  return { ...actual, useI18n: () => ({ t, lang: 'en' }) };
});

afterEach(() => { cleanup(); vi.useRealTimers(); });

const states = () => screen.getAllByRole('listitem').map(li => `${li.getAttribute('data-state')}`);
const start = 1000;

describe('ProcessOverlay', () => {
  it('the steps follow the read: the picture, then the cut-out under way', () => {
    render(<ProcessOverlay view={{ step: 'cutting', startedAt: start, photo: 'data:image/png;base64,AA' }} />);
    expect(states()).toEqual(['done', 'now', 'next', 'next', 'next']);
  });

  it('no cut-out: the step is said skipped, and the points are under way', () => {
    const view: ProcessView = { step: 'reading', startedAt: start, photo: 'data:,' , points: { list: [[1, 2]], width: 10, height: 10, at: start } };
    render(<ProcessOverlay view={view} />);
    expect(states()).toEqual(['done', 'skipped', 'now', 'next', 'next']);
    expect(screen.getAllByRole('listitem')[2]).toHaveTextContent('· 1');
  });

  it('the particles are let in only once the points and the map have been shown', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const onDone = vi.fn();
    const t0 = performance.now();
    const view: ProcessView = {
      step: 'formed', startedAt: t0, photo: 'data:,', matte: 'data:,',
      points: { list: [[1, 2]], width: 10, height: 10, at: t0 },
      classified: { px: new Uint8Array(4), rgba: new Uint8ClampedArray(16), width: 2, height: 2, at: t0 },
      spec: {} as PortraitSpec,
    };
    render(<ProcessOverlay view={view} onDone={onDone} />);
    // Read at once, shown over 1.1 s of points, 0.9 s of map, 0.4 s held.
    act(() => { vi.advanceTimersByTime(2300); });
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByTestId('process-overlay')).not.toHaveClass('as-process-done');
    act(() => { vi.advanceTimersByTime(200); });
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('process-overlay')).toHaveClass('as-process-done');
    expect(states()[4]).toBe('now');
  });
});
