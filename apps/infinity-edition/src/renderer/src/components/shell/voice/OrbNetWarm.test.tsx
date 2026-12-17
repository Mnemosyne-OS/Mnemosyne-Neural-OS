// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbNetWarm — the connection is kept warm while the orb listens, once more
 * when it stops, and never after (doc 149 §19.2).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { OrbNetWarm, ORB_WARM_EVERY_MS } from './OrbNetWarm';

type Fn = ReturnType<typeof vi.fn>;
const orb = () => (window as unknown as { mnemo: { orb: { warm: Fn } } }).mnemo.orb;

beforeEach(() => {
  vi.useFakeTimers();
  orb().warm = vi.fn().mockResolvedValue({ success: true, data: { warming: true } });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('OrbNetWarm', () => {
  it('warms while listening, once more when the listening ends, then stops', () => {
    const r = render(<OrbNetWarm active={true} />);
    expect(orb().warm).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(ORB_WARM_EVERY_MS * 2);
    expect(orb().warm).toHaveBeenCalledTimes(3);
    r.rerender(<OrbNetWarm active={false} />);
    expect(orb().warm).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(ORB_WARM_EVERY_MS * 5);
    expect(orb().warm).toHaveBeenCalledTimes(4);
  });

  it('an orb that is not listening warms nothing', () => {
    render(<OrbNetWarm active={false} />);
    vi.advanceTimersByTime(ORB_WARM_EVERY_MS * 3);
    expect(orb().warm).not.toHaveBeenCalled();
  });
});
