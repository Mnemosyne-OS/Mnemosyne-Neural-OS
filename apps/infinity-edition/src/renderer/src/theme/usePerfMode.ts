// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePerfMode.ts — "Light mode" (performance) toggle
 *
 * A single runtime switch that strips every non-essential display effect to free
 * GPU + memory on weak machines:
 *   ✦ kills the compositor-heavy frosted-glass blur on every widget/panel
 *     (globals.css → body.mnemo-perf-lite, which beats the inline styles)
 *   ✦ freezes decorative background animations
 *   ✦ tells BackgroundLayer to drop the heavy layers (WebGL neural graph,
 *     animated ∞, sandboxed module) and keep only the static grid
 *
 * Persisted to localStorage under 'mnemo_perf_mode' ('on' | 'off'). When the key
 * is absent the choice is still UNDECIDED: on first run we probe the hardware via
 * metrics:get and auto-enable on integrated-GPU / low-RAM machines (the user can
 * always turn it back off — the auto decision is then remembered as an explicit
 * 'on', so we never fight a manual override).
 *
 * Mirrors the no-Context, storage-event-sync pattern of useWidgetStyle.tsx.
 *
 * Usage:
 *   const { enabled, setEnabled, autoEnabled } = usePerfMode();
 */

import { useState, useEffect, useCallback } from 'react';

// ── Persistence ────────────────────────────────────────────────────────────────
const LS_KEY = 'mnemo_perf_mode';
/** Set to '1' the one time perf mode was turned on by auto-detection (for the UI notice). */
const LS_AUTO_KEY = 'mnemo_perf_mode_auto';
/** Same-window live-sync between hook instances. */
const CHANGE_EVENT = 'mnemo:perf-mode-changed';
/** Body class that the CSS / BackgroundLayer key off. */
const BODY_CLASS = 'mnemo-perf-lite';

type StoredMode = 'on' | 'off';

/** Returns the saved mode, or null when the user/hardware hasn't decided yet. */
function readMode(): StoredMode | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw === 'on' || raw === 'off' ? raw : null;
  } catch (err) {
    console.warn('[usePerfMode] failed to read perf-mode flag:', err);
    return null;
  }
}

function wasAutoEnabled(): boolean {
  try {
    return localStorage.getItem(LS_AUTO_KEY) === '1';
  } catch (err) {
    console.warn('[usePerfMode] failed to read auto-enabled flag:', err);
    return false;
  }
}

function applyClass(on: boolean): void {
  if (typeof document === 'undefined') return;
  document.body.classList.toggle(BODY_CLASS, on);
}

// ── Auto-detection ─────────────────────────────────────────────────────────────

/** RAM at/under this is treated as "low" (covers 8 GB laptops). */
const LOW_RAM_BYTES = 8.6 * 1024 ** 3;
const DEDICATED_GPU = /(nvidia|geforce|rtx|gtx|radeon|amd)/i;

/** The subset of metrics:get the auto-detect heuristic reads. */
export interface PerfProbe {
  memUsedBytes?: number;
  memFreeBytes?: number;
  gpuInfo?: { controllers?: Array<{ model?: string }> };
}

/**
 * Pure heuristic: should perf mode be auto-enabled for this host? True when the
 * machine looks resource-limited — total RAM at/under ~8 GB, or an integrated GPU
 * with no dedicated card. Kept side-effect-free so it can be unit-tested in
 * isolation (the real probe just feeds it metrics:get).
 */
export function shouldAutoEnablePerfMode(m: PerfProbe | null | undefined): boolean {
  if (!m) return false;
  const totalBytes = (Number(m.memUsedBytes) || 0) + (Number(m.memFreeBytes) || 0);
  const lowRam = totalBytes > 0 && totalBytes <= LOW_RAM_BYTES;

  const controllers = m.gpuInfo?.controllers ?? [];
  // A dedicated card shows up either as a matching model string or as a second
  // controller alongside the integrated one.
  const hasDedicated =
    controllers.length >= 2 || controllers.some(g => DEDICATED_GPU.test(g?.model ?? ''));
  const integratedOnly = controllers.length > 0 && !hasDedicated;

  return lowRam || integratedOnly;
}

/**
 * Probe the host once and, if it looks resource-limited, enable perf mode and
 * remember it as an auto decision. No-op when a choice already exists or the
 * metrics bridge is unavailable.
 */
async function autoDetectIfUndecided(): Promise<void> {
  if (readMode() !== null) return;
  try {
    // metrics.get exposes more than the renderer d.ts narrows it to (model strings,
    // byte totals) — read it loosely like GpuSection does.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const m: any = await window.mnemo?.metrics?.get?.();
    if (readMode() !== null) return; // bail if a choice landed meanwhile

    if (shouldAutoEnablePerfMode(m)) {
      try {
        localStorage.setItem(LS_KEY, 'on');
        localStorage.setItem(LS_AUTO_KEY, '1');
      } catch (err) {
        console.warn('[usePerfMode] failed to persist auto-enabled perf mode:', err);
      }
      applyClass(true);
      window.dispatchEvent(new Event(CHANGE_EVENT));
    }
  } catch (err) {
    // Detection is best-effort: a missing/failed metrics bridge just leaves perf
    // mode off (its default), never blocks the app — still worth a trace to tell
    // "no dedicated GPU" apart from "the probe itself failed".
    console.warn('[usePerfMode] hardware auto-detect failed, leaving perf mode off:', err);
  }
}

// ── Module-load: apply the saved choice before first paint + kick auto-detect ───
if (typeof document !== 'undefined') {
  applyClass(readMode() === 'on');
  // Defer the async probe so it never delays first paint.
  setTimeout(() => { void autoDetectIfUndecided(); }, 0);
}

// ── Hook ───────────────────────────────────────────────────────────────────────
export function usePerfMode() {
  const [enabled, setEnabledState] = useState<boolean>(() => readMode() === 'on');
  const [autoEnabled, setAutoEnabled] = useState<boolean>(() => readMode() === 'on' && wasAutoEnabled());

  // Cross-window (storage) + same-window (custom event) sync.
  useEffect(() => {
    const sync = () => {
      const on = readMode() === 'on';
      setEnabledState(on);
      setAutoEnabled(on && wasAutoEnabled());
      applyClass(on);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === LS_KEY || e.key === LS_AUTO_KEY) sync();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const setEnabled = useCallback((on: boolean) => {
    setEnabledState(on);
    setAutoEnabled(false); // an explicit toggle clears the "auto" provenance
    applyClass(on);
    try {
      localStorage.setItem(LS_KEY, on ? 'on' : 'off');
      localStorage.removeItem(LS_AUTO_KEY);
    } catch (err) {
      console.warn('[usePerfMode] failed to persist perf-mode flag:', err);
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return { enabled, setEnabled, autoEnabled };
}
