// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BootSplash.test — the "OS" wordmark accent must survive a theme switch.
 *
 * It used to be a hardcoded `#A78BFA`, a violet tuned for the dark boot
 * screen's near-black `--bg-void`. Light theme flips `--bg-void` to a pale
 * grey and `--accent-violet` to a darker violet (`#5B34C9`) for exactly that
 * reason — the literal never moved with either, so a light-theme boot showed
 * a pale lavender word on a pale grey field. `--accent-violet` is the token
 * that already carries the theme-correct value.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import BootSplash from './BootSplash';
import { splashArt, splashBaseline, splashVersion } from '../../../../shared/windows/bootSplashArt';

afterEach(cleanup);

describe('BootSplash', () => {
  it('accents the "OS" wordmark with the theme token, never a hardcoded hex', () => {
    const { getByText } = render(<BootSplash />);
    const os = getByText('OS');
    expect(os.style.color).toBe('var(--accent-violet)');
  });

  it('leaves "MNEMOSYNE" on the primary text token', () => {
    const { getByText } = render(<BootSplash />);
    expect(getByText('MNEMOSYNE').style.color).toBe('var(--text-primary)');
  });
});

describe('BootSplash release line', () => {
  it('names the version that is starting, from the same table as the native splash', () => {
    const { getByText } = render(<BootSplash />);
    expect(getByText(splashBaseline(splashVersion(__APP_VERSION__, import.meta.env.DEV)))).toBeTruthy();
  });

  it('draws the release art around the sign when the release has some', () => {
    const { getByTestId } = render(<BootSplash />);
    const hands = getByTestId('boot-art').querySelectorAll('.boot-hand');
    expect(hands.length).toBe(splashArt(splashVersion(__APP_VERSION__, import.meta.env.DEV)) ? 2 : 0);
  });
});

describe('BootSplash particles (doc 173 §9)', () => {
  it('waits for the brain on its night ground, without the old sign', async () => {
    vi.resetModules();
    const start = vi.fn(() => ({ dispose: vi.fn() }));
    let release: () => void = () => {};
    const gate = new Promise<void>(r => { release = r; });
    vi.doMock('./bootParticles', async () => { await gate; return { startBootParticles: start }; });
    const { default: Fresh } = await import('./BootSplash');
    const { getByTestId } = render(<Fresh />);
    expect(getByTestId('boot-art').style.display).toBe('none');
    release();
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(getByTestId('boot-art').style.display).toBe('none');
    vi.doUnmock('./bootParticles');
  });

  it('brings the sign back when there is no WebGL', async () => {
    const { getByTestId } = render(<BootSplash />);
    await waitFor(() => expect(getByTestId('boot-art').style.display).toBe('flex'));
  });
});
