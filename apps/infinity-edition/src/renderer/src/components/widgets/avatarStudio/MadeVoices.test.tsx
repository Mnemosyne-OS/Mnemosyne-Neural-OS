// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MadeVoices.test.tsx — the catalogue of the voices made (doc 181 §10.6):
 * ★ puts a voice first and back, ✎ renames its label only (the clone name the
 * avatars wear stays), every refusal is said on screen, and a success reads
 * the list again from main.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';
import { MadeVoices } from './MadeVoices';

type Fn = ReturnType<typeof vi.fn>;
const tts = () => window.mnemo.tts as unknown as Record<'designList' | 'designFavorite' | 'designRename' | 'designSample', Fn>;
const made = (name: string, over: Partial<DesignedVoice> = {}): DesignedVoice => ({
  name, label: name, lang: 'fr', instruct: 'female', traits: [], free: '', seed: 1, seconds: 7, at: '2026-10-27T00:00:00.000Z', favorite: false, ...over,
});
const button = (text: string) => screen.getAllByRole('button').find((b) => b.textContent === text)!;

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  tts().designList.mockReset().mockResolvedValue({ success: true, data: [made('Iris')] });
  tts().designFavorite.mockReset().mockResolvedValue({ success: true });
  tts().designRename.mockReset().mockResolvedValue({ success: true });
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { cleanup(); warn.mockRestore(); });

const mount = (over: Partial<Parameters<typeof MadeVoices>[0]> = {}) => {
  const props = { onWear: vi.fn(), onRemoved: vi.fn(), version: 0, ...over };
  render(<MadeVoices {...props} />);
  return props;
};

describe('the catalogue of the voices made', () => {
  it('☆ asks main to put the voice first, then reads the list again', async () => {
    mount();
    await screen.findByRole('radio', { name: /Iris/ });
    tts().designList.mockResolvedValue({ success: true, data: [made('Iris', { favorite: true })] });
    fireEvent.click(button('☆'));
    expect(tts().designFavorite).toHaveBeenCalledWith('Iris', true);
    // The favorite is marked from what main says now, not from the click.
    expect(await screen.findByRole('radio', { name: /★/ })).toBeTruthy();
    expect(tts().designList).toHaveBeenCalledTimes(2);
  });

  it('★ takes it back out of the favorites', async () => {
    tts().designList.mockResolvedValue({ success: true, data: [made('Iris', { favorite: true })] });
    mount();
    await screen.findByRole('radio', { name: /Iris/ });
    fireEvent.click(button('★'));
    expect(tts().designFavorite).toHaveBeenCalledWith('Iris', false);
  });

  it('✎ renames the label in place: Enter saves, the clone name is what main is given', async () => {
    tts().designList.mockResolvedValue({ success: true, data: [made('iris-2', { label: 'Iris' })] });
    mount();
    await screen.findByRole('radio', { name: /Iris/ });
    fireEvent.click(button('✎'));
    const input = screen.getByRole('textbox');
    expect((input as HTMLInputElement).value).toBe('Iris');
    fireEvent.change(input, { target: { value: 'Conteuse' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(tts().designRename).toHaveBeenCalledWith('iris-2', 'Conteuse');
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });

  it('Escape leaves the name as it was, and an empty name is never sent', async () => {
    mount();
    await screen.findByRole('radio', { name: /Iris/ });
    fireEvent.click(button('✎'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Autre' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(button('✎'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(tts().designRename).not.toHaveBeenCalled();
  });

  // Chromium fires blur on an input being removed, and React hands it the handler of the render
  // before: Escape then that blur saved anyway, Enter then that blur saved twice. One act = that order.
  it('the blur of the input leaving saves nothing more: Escape stays cancelled, Enter saves once', async () => {
    mount();
    await screen.findByRole('radio', { name: /Iris/ });
    fireEvent.click(button('✎'));
    let input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Autre' } });
    act(() => { fireEvent.keyDown(input, { key: 'Escape' }); fireEvent.blur(input); });
    expect(tts().designRename).not.toHaveBeenCalled();
    fireEvent.click(button('✎'));
    input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Conteuse' } });
    act(() => { fireEvent.keyDown(input, { key: 'Enter' }); fireEvent.blur(input); });
    expect(tts().designRename).toHaveBeenCalledTimes(1);
  });

  it('a refused favorite or rename is said on screen, in words', async () => {
    tts().designFavorite.mockResolvedValue({ success: false, error: 'NOT_DESIGNED:Iris' });
    mount();
    await screen.findByRole('radio', { name: /Iris/ });
    fireEvent.click(button('☆'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toMatch(/^$|avatarStudio\./);
    const favoriteWords = alert.textContent;
    tts().designRename.mockResolvedValue({ success: false, error: 'BAD_NAME' });
    fireEvent.click(button('✎'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'X' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    await waitFor(() => expect(screen.getByRole('alert').textContent).not.toBe(favoriteWords));
    expect(screen.getByRole('alert').textContent).not.toMatch(/avatarStudio\./);
  });

  it('one click on a voice and its owner is told which', async () => {
    const p = mount();
    fireEvent.click(await screen.findByRole('radio', { name: /Iris/ }));
    expect(p.onWear).toHaveBeenCalledWith(expect.objectContaining({ name: 'Iris' }));
  });

  it('with nothing made and no way to create from here, it says so', async () => {
    tts().designList.mockResolvedValue({ success: true, data: [] });
    mount();
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(document.querySelector('.as-forge-muted')?.textContent).not.toMatch(/^$|avatarStudio\./);
  });
});
