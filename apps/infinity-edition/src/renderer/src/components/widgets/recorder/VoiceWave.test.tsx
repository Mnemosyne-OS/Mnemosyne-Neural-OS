// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceWave.test — two rules of its header (found unguarded by the cold
 * verification, doc 112 §15.5):
 *  - the frame loop is cancelled on cleanup (rule 13),
 *  - under prefers-reduced-motion the wave is drawn once and no loop runs.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import VoiceWave from './VoiceWave';

let raf: ReturnType<typeof vi.fn>;
let caf: ReturnType<typeof vi.fn>;

beforeEach(() => {
  let id = 0;
  raf = vi.fn(() => ++id);
  caf = vi.fn();
  vi.stubGlobal('requestAnimationFrame', raf);
  vi.stubGlobal('cancelAnimationFrame', caf);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('VoiceWave', () => {
  it('an active wave runs a frame loop and cancels it on unmount (rule 13)', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    const { unmount } = render(<VoiceWave getLevel={() => 0.5} active />);
    expect(raf).toHaveBeenCalledTimes(1);
    unmount();
    expect(caf).toHaveBeenCalledWith(1);
  });

  it('an inactive wave starts no loop', () => {
    render(<VoiceWave getLevel={() => 0.5} active={false} />);
    expect(raf).not.toHaveBeenCalled();
  });

  it('under prefers-reduced-motion an active wave is drawn once and no loop runs', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    const { container } = render(<VoiceWave getLevel={() => 0.5} active />);
    expect(raf).not.toHaveBeenCalled();
    expect(container.querySelectorAll('path')).toHaveLength(3);
  });
});
