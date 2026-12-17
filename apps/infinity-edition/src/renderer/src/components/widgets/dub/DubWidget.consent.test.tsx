// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Regression tests from the cold review of doc 215 (2026-11-10).
 * Each one was a verification probe that was red before its fix.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import DubWidget from '../DubWidget';

vi.mock('../WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
const props = {} as ComponentProps<typeof DubWidget>;
type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.dub as unknown as Record<'status' | 'pickVideo' | 'list' | 'start', Fn>;
const ready = { supported: true, ffmpeg: true, qwen3: true, whisper: true, ownVoice: true, clones: [], targets: ['es', 'fr'], localModel: 'lfm-8b', running: null };

describe('PROBE doc 215, consent', () => {
  it('W5 the consent ticked for one video does not stand for the next video picked', async () => {
    api().status.mockResolvedValue({ success: true, data: ready });
    api().list.mockResolvedValue({ success: true, data: [] });
    api().pickVideo.mockResolvedValueOnce({ success: true, data: 'C:/v/alice.mp4' }).mockResolvedValueOnce({ success: true, data: 'C:/v/bob.mp4' });
    render(<DubWidget {...props} />);
    fireEvent.click(await screen.findByText('Choose a video'));
    await screen.findByText('alice.mp4');
    fireEvent.click(screen.getByRole('button', { name: 'The person in the video' }));
    const box = await screen.findByLabelText(/I have the consent/) as HTMLInputElement;
    fireEvent.click(box);
    await waitFor(() => expect(box.checked).toBe(true));
    fireEvent.click(screen.getByText('Another video'));
    await screen.findByText('bob.mp4');
    const after = screen.getByLabelText(/I have the consent/) as HTMLInputElement;
    const dub = screen.getByRole('button', { name: 'Dub' }) as HTMLButtonElement;
    console.log('[W5] after picking another video, consent still ticked:', after.checked, '| "Dub" enabled:', !dub.disabled);
    expect(after.checked).toBe(false);
  });
});
