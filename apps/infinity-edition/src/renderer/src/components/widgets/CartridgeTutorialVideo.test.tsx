// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, renderHook, fireEvent, waitFor } from '@testing-library/react';
import { TutorialVideoButton, TutorialVideoOverlay } from './CartridgeTutorialVideo';
import { useTutorialVideo, __resetTutorialVideoReadForTests } from './useTutorialVideo';

const GEV = '@mnemosyne-plugins/mnemo-gods-eye-view';
const ID = 'GRJaKcXZS94';

beforeEach(() => {
  __resetTutorialVideoReadForTests();
  (window.mnemo.plugins as unknown as { getInstalled: unknown }).getInstalled = vi.fn(async () => ({
    success: true,
    plugins: [
      { id: GEV, name: "God's Eye View", manifest: { tutorialVideo: { en: `https://www.youtube.com/watch?v=${ID}` } } },
      { id: '@x/plain', name: 'Plain', manifest: {} },
    ],
  }));
});

describe('useTutorialVideo', () => {
  it('reads the video an app declares, and none for an app that declares nothing', async () => {
    const gev = renderHook(() => useTutorialVideo(GEV, 'fr', 0));
    await waitFor(() => expect(gev.result.current).toEqual({ videoId: ID, lang: 'en' }));
    const plain = renderHook(() => useTutorialVideo('@x/plain', 'fr', 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(plain.result.current).toBeNull();
    // Opened together, they shared one read.
    expect(window.mnemo.plugins.getInstalled).toHaveBeenCalledTimes(1);
  });

  it('an unreadable install list is no button, never a crash', async () => {
    (window.mnemo.plugins as unknown as { getInstalled: unknown }).getInstalled = vi.fn(async () => ({ success: false, error: 'boom' }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderHook(() => useTutorialVideo(GEV, 'fr', 0));
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(result.current).toBeNull();
    warn.mockRestore();
  });
});

describe('TutorialVideoOverlay', () => {
  it('plays the nocookie embed of the id and says the language; the same language asks no subtitles', () => {
    const { container } = render(<TutorialVideoOverlay video={{ videoId: ID, lang: 'en' }} onClose={() => {}} />);
    const frame = container.querySelector('iframe') as HTMLIFrameElement;
    expect(frame.src.startsWith(`https://www.youtube-nocookie.com/embed/${ID}?`)).toBe(true);
    expect(new URL(frame.src).searchParams.has('cc_lang_pref')).toBe(false);
    const line = container.querySelector('[data-tutorial-video-language]')!.textContent!;
    expect(line).toMatch(/English/);
    expect(line).not.toMatch(/subtitles/);
  });

  it("a video in another language names it and asks subtitles in the person's", () => {
    const { container } = render(<TutorialVideoOverlay video={{ videoId: ID, lang: 'es' }} onClose={() => {}} />);
    const line = container.querySelector('[data-tutorial-video-language]')!.textContent!;
    expect(line).toMatch(/Spanish/);
    expect(line).toMatch(/subtitles in English/);
    const frame = container.querySelector('iframe') as HTMLIFrameElement;
    expect(new URL(frame.src).searchParams.get('cc_load_policy')).toBe('1');
  });

  it('✕ closes it, and « Open on YouTube » opens the same video outside', () => {
    const onClose = vi.fn();
    const { getByRole } = render(<TutorialVideoOverlay video={{ videoId: ID, lang: 'en' }} onClose={onClose} />);
    (window.mnemo as unknown as { openExternal: unknown }).openExternal = vi.fn(async () => ({ success: true }));
    fireEvent.click(getByRole('button', { name: 'Open on YouTube' }));
    expect(window.mnemo.openExternal).toHaveBeenCalledWith(`https://www.youtube.com/watch?v=${ID}`);
    fireEvent.click(getByRole('button', { name: 'Close the video' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('TutorialVideoButton', () => {
  it('a labelled ▶ that toggles', () => {
    const onOpen = vi.fn();
    const { getByRole } = render(<TutorialVideoButton open={false} onOpen={onOpen} />);
    fireEvent.click(getByRole('button', { name: 'How it works' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
