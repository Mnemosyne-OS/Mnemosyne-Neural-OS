// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAssistantName — the name the person gave their assistant (profile `ai.name`,
 * set on the onboarding's last step (StepAvatar), editable in Settings › Profile). Doc 123 §10:
 * the request trigger and every line the assistant says use it.
 *
 * Read once per window and shared. While unread, or when unreadable, the answer
 * is « Mnemosyne » — the onboarding's own default — and « Hermes » keeps
 * working as a trigger either way.
 */
import { useEffect, useState } from 'react';

export const DEFAULT_ASSISTANT_NAME = 'Mnemosyne';
/** How long the profile read may take before the default stands. */
const READ_TIMEOUT_MS = 15_000;

let cached: string | null = null;
let inflight: Promise<string> | null = null;

function readName(): Promise<string> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    const timeout = new Promise<null>(res => setTimeout(() => res(null), READ_TIMEOUT_MS));
    inflight = Promise.race([window.mnemo.profile.get(), timeout])
      .then((p: unknown) => {
        // A read that timed out is not a profile without a name: not cached.
        if (p === null) return DEFAULT_ASSISTANT_NAME;
        const name = (p as { ai?: { name?: unknown } } | null)?.ai?.name;
        const clean = typeof name === 'string' && name.trim() ? name.trim() : DEFAULT_ASSISTANT_NAME;
        cached = clean;
        return clean;
      })
      .catch((err: unknown) => {
        console.warn('[assistant] profile unreadable, the assistant keeps its default name:', err);
        return DEFAULT_ASSISTANT_NAME;
      })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

/** Fired by forgetAssistantName: every mounted reader asks again. */
export const ASSISTANT_NAME_CHANGED_EVENT = 'mnemo:assistant-name-changed';

/**
 * Forget the cached name (Settings › Profile saved a new one), and tell every
 * mounted reader. Until 2026-10-22 only the cache was cleared, so a reader
 * already mounted (the orb, the wake word) kept the old name until it remounted.
 */
export function forgetAssistantName(): void {
  cached = null;
  window.dispatchEvent(new Event(ASSISTANT_NAME_CHANGED_EVENT));
}

export function useAssistantName(): string {
  const [name, setName] = useState<string>(cached ?? DEFAULT_ASSISTANT_NAME);
  useEffect(() => {
    let alive = true;
    const read = () => { void readName().then(n => { if (alive) setName(n); }); };
    read();
    window.addEventListener(ASSISTANT_NAME_CHANGED_EVENT, read);
    return () => { alive = false; window.removeEventListener(ASSISTANT_NAME_CHANGED_EVENT, read); };
  }, []);
  return name;
}

/**
 * The name once the profile was READ, null before. For a surface that tells
 * someone else (a cartridge's « Parler à Irina »): sending the default first
 * made the button say « Mnemosyne » and then the real name.
 */
export function useAssistantNameRead(): string | null {
  const [name, setName] = useState<string | null>(cached);
  useEffect(() => {
    let alive = true;
    const read = () => { void readName().then(n => { if (alive) setName(n); }); };
    read();
    window.addEventListener(ASSISTANT_NAME_CHANGED_EVENT, read);
    return () => { alive = false; window.removeEventListener(ASSISTANT_NAME_CHANGED_EVENT, read); };
  }, []);
  return name;
}
