// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * formatElapsed — "12 s", "3 min", "2 h", "5 j": one unit, the largest that is
 * not zero.
 *
 * Lifted out of `cockpit/cockpitModel.ts` when the link chips (doc 119) needed
 * the same sentence. Moved rather than copied on purpose: two implementations
 * of "how long ago" drift, and then two surfaces of the same app round the same
 * instant differently — which is the shape of the bug CockpitCardView already
 * carries a note about (one number printed twice in two sentences).
 *
 * No import of its own, so it costs the boot graph one small file and nothing
 * else. The unit LABELS come from the caller because they are i18n; the
 * arithmetic does not.
 */

export interface ElapsedUnits { s: string; m: string; h: string; d: string }

export function formatElapsed(ms: number, u: ElapsedUnits): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} ${u.s}`;
  if (s < 3600) return `${Math.floor(s / 60)} ${u.m}`;
  if (s < 86400) return `${Math.floor(s / 3600)} ${u.h}`;
  return `${Math.floor(s / 86400)} ${u.d}`;
}
