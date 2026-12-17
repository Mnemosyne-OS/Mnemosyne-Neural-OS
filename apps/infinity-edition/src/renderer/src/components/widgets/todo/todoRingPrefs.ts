// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoRingPrefs — the sound a NEW reminder starts with.
 *
 * Not a settings page and not a master volume: the sound lives on the task (it
 * is a field of its alarm, saved in the vault file with the rest of it), and
 * this only remembers what was picked LAST so the next reminder starts there
 * instead of back at the default. The studio's tool rail does the same thing
 * with its variants — a choice made once should not have to be made again.
 *
 * ⚠️ IT CHANGES NOTHING THAT ALREADY EXISTS. Turning task A up to klaxon does
 * not touch task B's reminder, today or ever. It only decides where task C
 * starts when it is created.
 *
 * 🚨 Reading is defensive in the same direction as the vault file: a value it
 * cannot trust becomes the default, never a plausible-looking number. This is
 * localStorage — another build, another tab, or a person with the devtools open
 * can have written anything into it.
 */
import { normalizeTone, defaultTone, type RingTone } from './todoShared';

const KEY = 'mnemo_todo_ring_defaults';

/** What a reminder created right now would sound like. */
export function readToneDefaults(): RingTone {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return defaultTone();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaultTone();
    return normalizeTone(parsed as Record<string, unknown>);
  } catch (err) {
    console.warn('[TodoRing] stored ring defaults unreadable:', err);
    return defaultTone();
  }
}

/** Remembers this sound for the next reminder. Failing to store it costs the
 *  next alarm its head start and nothing else, so it never throws. */
export function writeToneDefaults(tone: RingTone): void {
  try {
    const clean = normalizeTone(tone as unknown as Record<string, unknown>);
    window.localStorage.setItem(KEY, JSON.stringify(clean));
  } catch (err) {
    console.warn('[TodoRing] could not store ring defaults:', err);
  }
}
