// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ReplyBox.test.tsx — the reply box the cockpit card and the Chantier's robot
 * share (doc 158 §14): a main that never answers must not leave it inert.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import ReplyBox from './ReplyBox';
import { mockMnemo } from '../../../../../test/setup';

beforeEach(() => { localStorage.setItem('mnemo_lang', 'en'); vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });

describe('ReplyBox', () => {
  it('gives up on a reply main never answers, says it failed, and can send again', async () => {
    (mockMnemo.cockpit.reply as unknown as ReturnType<typeof vi.fn>).mockReturnValueOnce(new Promise(() => {}));
    render(<ReplyBox session="s" tree="C:/repo" />);
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(16_000); });
    expect(document.querySelector('[data-cockpit-reply-failed]')).not.toBeNull();
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('names its close button', () => {
    render(<ReplyBox session="s" tree="C:/repo" />);
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });
});
