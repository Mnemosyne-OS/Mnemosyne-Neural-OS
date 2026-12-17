// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTaskPlan.test.ts — a plan refused for want of credit says so by its code.
 *
 * The chat writes the refusal into the conversation; the reason here is what
 * lets it draw the credit packs under that line. Read from the RAW
 * `errorCode`, never from the sentence.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTaskPlan } from './useTaskPlan';
import type { Message } from './chatTypes';

const infer = vi.fn();
const abort = vi.fn(async () => undefined);

const CONVERSATION: Message[] = [
  { role: 'user', content: 'I need to call the bank tomorrow.' },
  { role: 'mnemosyne', content: 'Noted.' },
];

beforeEach(() => {
  infer.mockReset();
  abort.mockReset();
  (window as unknown as { mnemo: unknown }).mnemo = { model: { infer, abort } };
});

describe('useTaskPlan — a refusal for want of credit', () => {
  it.each([
    ['no_account', 'no_account'],
    ['CLOUD_CREDITS_EXHAUSTED', 'exhausted'],
  ] as const)('%s is reported beside MODEL_FAILED', async (errorCode, reason) => {
    infer.mockResolvedValue({ success: false, error: 'refused', errorCode });
    const { result } = renderHook(() => useTaskPlan());
    await act(async () => { await result.current.run(CONVERSATION, 'en'); });
    expect(result.current.error).toBe('MODEL_FAILED');
    expect(result.current.creditRefusal).toBe(reason);
    act(() => { result.current.clear(); });
    expect(result.current.creditRefusal).toBe(null);
  });

  it('another refusal is not one', async () => {
    infer.mockResolvedValue({ success: false, error: 'bad key', errorCode: 'CLOUD_AUTH_FAILED' });
    const { result } = renderHook(() => useTaskPlan());
    await act(async () => { await result.current.run(CONVERSATION, 'en'); });
    expect(result.current.error).toBe('MODEL_FAILED');
    expect(result.current.creditRefusal).toBe(null);
  });
});
