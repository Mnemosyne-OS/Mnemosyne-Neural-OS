// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatFontScale — user-controlled text size for the chat message area.
 *
 * Persists a zoom factor to localStorage and applies it as a CSS variable
 * (--chat-zoom) on <html>; the ChatMessages scroll container reads it via
 * `zoom: var(--chat-zoom)`, scaling all chat content uniformly (bubbles, markdown,
 * sources). Mirrors useTheme's pattern (no provider; storage-event sync).
 */
import { useEffect, useState, useCallback } from 'react';

/** Discrete zoom steps cycled by the rail button. */
export const FONT_SCALE_STEPS = [0.9, 1.0, 1.15, 1.3, 1.5];

const LS_KEY = 'mnemo:chat_font_scale';
const CHANGE_EVENT = 'mnemo:chat-font-scale-changed';

function readScale(): number {
  try {
    const v = Number(localStorage.getItem(LS_KEY));
    if (FONT_SCALE_STEPS.includes(v)) return v;
  } catch { /* unavailable */ }
  return 1.0;
}

function applyScale(scale: number): void {
  document.documentElement.style.setProperty('--chat-zoom', String(scale));
}

// Apply once at module load so the size is right before first paint.
if (typeof document !== 'undefined') applyScale(readScale());

export function useChatFontScale() {
  const [scale, setScaleState] = useState<number>(readScale);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === LS_KEY) { const s = readScale(); setScaleState(s); applyScale(s); }
    };
    const onLocal = () => setScaleState(readScale());
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, onLocal);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CHANGE_EVENT, onLocal);
    };
  }, []);

  const setScale = useCallback((s: number) => {
    applyScale(s);
    setScaleState(s);
    try { localStorage.setItem(LS_KEY, String(s)); } catch { /* unavailable */ }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  /** Advance to the next size step (wraps around). */
  const cycle = useCallback(() => {
    const i = FONT_SCALE_STEPS.indexOf(readScale());
    const next = FONT_SCALE_STEPS[(i + 1) % FONT_SCALE_STEPS.length] ?? 1.0;
    setScale(next);
  }, [setScale]);

  return { scale, setScale, cycle };
}
