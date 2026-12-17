// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceLibrary.test.tsx — the Voices screen (doc 181 §13.3): the newest voice
 * first, a sort and a language tile that change what is listed, a voice put on
 * the avatar picked, the forge reached from there, and a machine without Qwen3
 * told why there is nothing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';
import type { Avatar } from '../../../theme/useAvatars';
import { VoiceLibrary } from './VoiceLibrary';
import { MadeVoices } from './MadeVoices';

type Fn = ReturnType<typeof vi.fn>;
const tts = () => window.mnemo.tts as unknown as Record<'designList' | 'designFavorite' | 'designSample' | 'designRemove', Fn>;
const made = (name: string, over: Partial<DesignedVoice> = {}): DesignedVoice => ({
  name, label: name, lang: 'fr', instruct: '', traits: [], free: '', seed: 1, seconds: 7, at: '2026-10-27T10:00:00.000Z', favorite: false, ...over,
});
const irina: Avatar = { id: 'avatar-irina', name: 'Irina', face: { ...DEFAULT_AI_FACE, face: 'woman' }, voice: null, lang: null };

beforeEach(() => {
  tts().designList.mockReset().mockResolvedValue({
    success: true,
    data: [made('Iris', { at: '2026-10-20T10:00:00.000Z' }), made('Bruno', { lang: 'de', at: '2026-10-28T09:00:00.000Z' }), made('Amy', { lang: 'en', at: '2026-10-25T09:00:00.000Z' })],
  });
  tts().designFavorite.mockReset().mockResolvedValue({ success: true });
});
afterEach(() => cleanup());

const mount = (over: Partial<Parameters<typeof VoiceLibrary>[0]> = {}) => {
  const props = {
    avatar: irina, avatarName: 'Irina', wearers: () => [], canDesign: true, version: 0,
    onWear: vi.fn(), onRemoved: vi.fn(), onCreate: vi.fn(), ...over,
  };
  render(<VoiceLibrary {...props} />);
  return props;
};
const listed = () => within(screen.getByRole('listbox')).getAllByRole('option').map(o => o.querySelector('.as-card-name')?.textContent);

describe('the Voices screen', () => {
  it('lists the newest voice first, and picks it', async () => {
    mount();
    await screen.findByRole('listbox');
    expect(listed()).toEqual(['Bruno', 'Amy', 'Iris']);
    expect(screen.getByRole('option', { name: /Bruno/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('sorts by name, and a language tile keeps only its voices', async () => {
    mount();
    await screen.findByRole('listbox');
    fireEvent.click(screen.getByRole('button', { name: 'By name' }));
    expect(listed()).toEqual(['Amy', 'Bruno', 'Iris']);
    fireEvent.click(screen.getByRole('button', { name: /Deutsch/ }));
    expect(listed()).toEqual(['Bruno']);
  });

  it('puts the voice picked on the avatar picked in the studio, and says who wears it', async () => {
    const props = mount({ wearers: name => (name === 'Amy' ? ['Justin'] : []) });
    await screen.findByRole('listbox');
    fireEvent.click(screen.getByRole('option', { name: /Amy/ }));
    expect(screen.getByText('Justin')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Wear on Irina' }));
    expect(props.onWear).toHaveBeenCalledWith(expect.objectContaining({ name: 'Amy' }));
  });

  it('a voice the avatar wears says so, and cannot be put on twice', async () => {
    mount({ avatar: { ...irina, voice: { family: 'local', localEngine: 'qwen3', clone: 'Bruno' } } });
    await screen.findByRole('listbox');
    expect(screen.getByRole('button', { name: /Worn by Irina/ })).toBeDisabled();
  });

  it('« Create a voice » opens the forge', async () => {
    const props = mount();
    await screen.findByRole('listbox');
    fireEvent.click(screen.getByRole('button', { name: /Create a voice/ }));
    expect(props.onCreate).toHaveBeenCalled();
  });

  it('a star given in the Voice node shows on the Voices screen mounted beside it', async () => {
    mount();
    render(<MadeVoices onWear={vi.fn()} onRemoved={vi.fn()} version={0} />);
    await screen.findByRole('listbox');
    await screen.findAllByRole('radio', { name: /Iris/ });
    tts().designList.mockResolvedValue({ success: true, data: [made('Iris', { favorite: true, at: '2026-10-20T10:00:00.000Z' })] });
    fireEvent.click(screen.getAllByRole('button').find(b => b.textContent === '☆' && b.closest('.as-made'))!);
    // The screen that was not clicked reads the list again: its card wears the star.
    expect(await within(screen.getByRole('option', { name: /Iris/ })).findByText('★')).toBeTruthy();
  });

  // Doc 181 §13.6: the tile plays at once and holds the red bin, without picking the voice first.
  it('a tile plays its voice directly, the voice picked staying the same', async () => {
    tts().designSample.mockReset().mockResolvedValue({ success: false, error: 'NO_AUDIO' });
    mount();
    await screen.findByRole('listbox');
    const amy = screen.getByRole('option', { name: /Amy/ }).closest('.as-voice-tile') as HTMLElement;
    fireEvent.click(within(amy).getByRole('button', { name: 'Play' }));
    expect(tts().designSample).toHaveBeenCalledWith('Amy');
    expect(screen.getByRole('option', { name: /Bruno/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('the red bin on a tile asks first, then removes, and keeps its buttons shown while it asks', async () => {
    tts().designRemove.mockReset().mockResolvedValue({ success: true });
    const props = mount();
    await screen.findByRole('listbox');
    const tile = () => screen.getByRole('option', { name: /Iris/ }).closest('.as-voice-tile') as HTMLElement;
    fireEvent.click(within(tile()).getByRole('button', { name: 'Remove' }));
    expect(tts().designRemove).not.toHaveBeenCalled();
    expect(tile()).toHaveAttribute('data-live', 'true');
    expect(within(tile()).getByRole('button', { name: 'Confirm removal' })).toHaveAttribute('data-confirm', 'true');
    fireEvent.click(within(tile()).getByRole('button', { name: 'Confirm removal' }));
    expect(tts().designRemove).toHaveBeenCalledWith('Iris');
    await waitFor(() => expect(props.onRemoved).toHaveBeenCalledWith('Iris'));
  });

  it('a star on a tile puts the voice first', async () => {
    mount();
    await screen.findByRole('listbox');
    const amy = screen.getByRole('option', { name: /Amy/ }).closest('.as-voice-tile') as HTMLElement;
    fireEvent.click(within(amy).getByRole('button', { name: 'Add to favorites' }));
    expect(tts().designFavorite).toHaveBeenCalledWith('Amy', true);
  });

  it('without Qwen3 the screen says why it holds nothing', () => {
    mount({ canDesign: false });
    expect(screen.getByText('Windows only')).toBeTruthy();
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
