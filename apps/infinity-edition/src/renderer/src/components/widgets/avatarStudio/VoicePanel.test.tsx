// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoicePanel.test.tsx — the voices made in the studio, in the Voice tab (doc
 * 181 §10.4): one click and the avatar wears one in its language, a removal
 * asks twice and tells everyone who wore it, a refusal is said on screen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { VoicePanel } from './VoicePanel';
import type { Avatar } from '../../../theme/useAvatars';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';
import { OPEN_SETTINGS_EVENT, consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../lib/settingsDeepLink';

type Fn = ReturnType<typeof vi.fn>;
const tts = () => window.mnemo.tts as unknown as Record<'designList' | 'designRemove', Fn>;
const iris: DesignedVoice = { name: 'Iris', label: 'Iris', lang: 'es', instruct: 'female, warm', traits: [], free: '', seed: 1, seconds: 7, at: '2026-10-27T00:00:00.000Z', favorite: false };
const avatar: Avatar = { id: 'avatar-main', name: 'Irina', face: { ...DEFAULT_AI_FACE }, voice: null, lang: 'fr' };

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  tts().designList.mockResolvedValue({ success: true, data: [iris] });
  tts().designRemove.mockReset().mockResolvedValue({ success: true });
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { cleanup(); warn.mockRestore(); });

const mount = (over: Partial<Parameters<typeof VoicePanel>[0]> = {}) => {
  const props = { avatar, onChange: vi.fn(), onForge: vi.fn(), onVoiceRemoved: vi.fn(), designedVersion: 0, ...over };
  render(<VoicePanel {...props} />);
  return props;
};

describe('the voices made', () => {
  it('one click and the avatar wears it, in the language it was made in', async () => {
    const p = mount();
    fireEvent.click(await screen.findByRole('radio', { name: /Iris/ }));
    expect(p.onChange).toHaveBeenCalledWith({ voice: { family: 'local', localEngine: 'qwen3', clone: 'Iris' }, lang: 'es' });
  });

  it('the voice worn is the one marked', async () => {
    mount({ avatar: { ...avatar, voice: { family: 'local', localEngine: 'qwen3', clone: 'Iris' } } });
    expect(await screen.findByRole('radio', { name: /Iris/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('a removal asks twice, then tells who wore it', async () => {
    const p = mount();
    await screen.findByRole('radio', { name: /Iris/ });
    const remove = screen.getByRole('button', { name: 'Remove' });
    fireEvent.click(remove);
    expect(tts().designRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));
    await waitFor(() => expect(p.onVoiceRemoved).toHaveBeenCalledWith('Iris'));
    expect(tts().designRemove).toHaveBeenCalledWith('Iris');
  });

  it('a refused removal is said on screen, and nobody loses the voice', async () => {
    tts().designRemove.mockResolvedValue({ success: false, error: 'NOT_DESIGNED:Iris' });
    const p = mount();
    await screen.findByRole('radio', { name: /Iris/ });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(p.onVoiceRemoved).not.toHaveBeenCalled();
  });

  it('« Create a voice » opens the forge', async () => {
    const p = mount();
    fireEvent.click(await screen.findByText(/✦/));
    expect(p.onForge).toHaveBeenCalledTimes(1);
  });

  // Qwen3 installs on Windows only: elsewhere the section would lead to a card that cannot install.
  it('is not offered where Qwen3 does not install', () => {
    const win = window.mnemo.window as unknown as { platform: string };
    const was = win.platform;
    win.platform = 'darwin';
    try {
      mount();
      expect(screen.queryByText(/✦/)).toBeNull();
    } finally {
      win.platform = was;
    }
  });
});

describe('a local engine not on the disk (field report, 02/11)', () => {
  const status = () => (window.mnemo.tts as unknown as Record<'localStatus', Fn>).localStatus;
  const piper: Avatar = { ...avatar, voice: { family: 'local', localEngine: 'piper' } };
  // Back to setup.ts's answer, so the next file sees the shared mock unchanged.
  afterEach(() => { status().mockReset().mockResolvedValue({ success: true, data: { ready: false, hasSpeaker: false, speaker: null } }); consumeSettingsDeepLink(); });

  it('says so, and its button opens Settings › Voice on the speaking tab', async () => {
    status().mockResolvedValue({ success: true, data: { ready: false } });
    mount({ avatar: piper });
    expect((await screen.findByTestId('avatar-engine-missing')).textContent).toContain('Piper');
    const opened = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, opened);
    try {
      fireEvent.click(screen.getByTestId('avatar-engine-install'));
      expect(opened).toHaveBeenCalledTimes(1);
      expect(peekSettingsDeepLink()).toEqual({ page: 'voice', tab: 'speak' });
    } finally {
      window.removeEventListener(OPEN_SETTINGS_EVENT, opened);
    }
  });

  it('says nothing when the engine is installed', async () => {
    status().mockResolvedValue({ success: true, data: { ready: true } });
    mount({ avatar: piper });
    await waitFor(() => expect(status()).toHaveBeenCalledWith('piper'));
    expect(screen.queryByTestId('avatar-engine-missing')).toBeNull();
  });

  it('an unread status is never shown as « not installed »', async () => {
    status().mockResolvedValue({ success: false, error: 'boom' });
    mount({ avatar: piper });
    await waitFor(() => expect(status()).toHaveBeenCalledWith('piper'));
    expect(screen.queryByTestId('avatar-engine-missing')).toBeNull();
  });

  it('offers no Qwen3 tile where Qwen3 does not run', async () => {
    const win = window.mnemo.window as unknown as { platform: string };
    const was = win.platform;
    win.platform = 'linux';
    try {
      mount({ avatar: piper });
      expect(screen.queryByRole('radio', { name: 'Qwen3-TTS' })).toBeNull();
      expect(screen.getByRole('radio', { name: 'Piper' })).toBeTruthy();
      await screen.findByTestId('avatar-engine-missing');
    } finally {
      win.platform = was;
    }
  });
});
