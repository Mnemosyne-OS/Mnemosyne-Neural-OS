// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { rememberOutcome, resolvePending, clearOutcomes, MAX_KEPT_OUTCOMES, patchStoredConversation, persistOutcome } from './verificationOutcomes';
import { placeVerification } from './useInferenceRunner';
import type { Message, MessageVerification } from './chatTypes';

beforeEach(() => clearOutcomes());

const FAILED: MessageVerification = { status: 'failed', code: 'VERIFY_TIMEOUT' };

describe('verificationOutcomes — a verdict that came back while its conversation was away', () => {
  it('turns the saved pending mark into the outcome when the conversation is loaded again', () => {
    // Field 2026-09-27: switched away and back, the check was still "counting".
    rememberOutcome(1000, FAILED);
    expect(resolvePending({ status: 'pending', startedAt: 1000 })).toEqual(FAILED);
  });

  it('leaves an unknown pending mark, and any finished verdict, as they are', () => {
    rememberOutcome(1000, FAILED);
    expect(resolvePending({ status: 'pending', startedAt: 2000 })).toEqual({ status: 'pending', startedAt: 2000 });
    const done: MessageVerification = { status: 'failed', code: 'X' };
    expect(resolvePending(done)).toBe(done);
    expect(resolvePending(undefined)).toBeUndefined();
  });

  it('never keeps a pending state as an outcome', () => {
    rememberOutcome(1000, { status: 'pending', startedAt: 1000 });
    expect(resolvePending({ status: 'pending', startedAt: 1000 })).toEqual({ status: 'pending', startedAt: 1000 });
  });

  it(`keeps at most ${MAX_KEPT_OUTCOMES}, the oldest first out`, () => {
    for (let i = 0; i <= MAX_KEPT_OUTCOMES; i++) rememberOutcome(i, FAILED);
    expect(resolvePending({ status: 'pending', startedAt: 0 })?.status).toBe('pending');
    expect(resolvePending({ status: 'pending', startedAt: MAX_KEPT_OUTCOMES })?.status).toBe('failed');
  });

  it('patches the stored conversation by its pending mark, never by index', () => {
    const conv = { id: 'c', messages: [
      { role: 'user', content: 'q' },
      { role: 'mnemosyne', content: 'a', verification: { status: 'pending', startedAt: 1000 } as MessageVerification },
      { role: 'mnemosyne', content: 'b', verification: { status: 'pending', startedAt: 2000 } as MessageVerification },
    ] };
    const out = patchStoredConversation(conv, 2000, FAILED)!;
    expect(out.messages[1]!.verification).toEqual({ status: 'pending', startedAt: 1000 });
    expect(out.messages[2]!.verification).toEqual(FAILED);
    expect(out.id).toBe('c');
    expect(patchStoredConversation(conv, 3000, FAILED), 'no matching mark → nothing to write').toBeNull();
  });

  it('writes the verdict into the file of a conversation that is not on screen (Tony, 27/09)', async () => {
    const api = window.mnemo.conversation as unknown as { get: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> };
    const stored = { id: 'c', messages: [{ role: 'mnemosyne', content: 'a', verification: { status: 'pending', startedAt: 1000 } }] };
    api.get = vi.fn().mockResolvedValue(stored);
    api.save = vi.fn().mockResolvedValue(true);
    expect(await persistOutcome('c', 1000, FAILED)).toBe(true);
    expect(api.save.mock.calls[0]![0].messages[0].verification).toEqual(FAILED);
  });

  it('says a refused or impossible write, never pretends', async () => {
    const api = window.mnemo.conversation as unknown as { get: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> };
    api.get = vi.fn().mockResolvedValue(null);
    api.save = vi.fn();
    expect(await persistOutcome('gone', 1000, FAILED)).toBe(false);
    expect(api.save).not.toHaveBeenCalled();
    api.get = vi.fn().mockResolvedValue({ id: 'c', messages: [{ role: 'mnemosyne', content: 'a', verification: { status: 'pending', startedAt: 1000 } }] });
    api.save = vi.fn().mockResolvedValue(false);
    expect(await persistOutcome('c', 1000, FAILED)).toBe(false);
  });

  it('back BEFORE the check ends: the reloaded pending mark is the same, so the verdict lands', () => {
    const reloaded: Message[] = [
      { role: 'user', content: 'q' },
      { role: 'mnemosyne', content: 'a', verification: { status: 'pending', startedAt: 1000 } },
    ];
    expect(placeVerification(reloaded, 1, FAILED, 1000)[1]!.verification).toEqual(FAILED);
  });
});
