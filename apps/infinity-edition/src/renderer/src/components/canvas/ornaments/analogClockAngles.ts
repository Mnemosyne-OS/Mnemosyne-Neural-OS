// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * analogClockAngles.ts — the dial's geometry, on its own.
 *
 * It lives beside `AnalogClock.tsx` rather than inside it because a module that
 * exports BOTH a component and a plain value is the pair React Fast Refresh
 * refuses: every save to the component then reloads the whole tree instead of
 * hot-swapping that one module. The same trap was paid in `WeightSlider.tsx`
 * and `vaultFarModel.ts`, and again across three files in the 2026-09-11 sweep.
 *
 * The function itself is unchanged, comment included.
 */

export interface HandAngles {
  /** Degrees clockwise from 12 o'clock. */
  hour: number;
  minute: number;
  second: number;
}

/**
 * The hour hand CREEPS: at 3:30 it sits halfway to 4, not on 3. A dial whose
 * hour hand jumps from hour to hour reads as broken to anyone who owns a watch.
 */
export function handAngles(hours: number, minutes: number, seconds: number): HandAngles {
  const h = ((hours % 12) + 12) % 12;
  const m = ((minutes % 60) + 60) % 60;
  const s = ((seconds % 60) + 60) % 60;
  return {
    hour: (h + m / 60 + s / 3600) * 30,
    minute: (m + s / 60) * 6,
    second: s * 6,
  };
}
