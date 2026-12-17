// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devDiagnosticsSkinPrefs — which face the CPU/memory meters wear.
 *
 * Same reasoning as agendaPrefs.ts: a UI convenience for whoever is sitting at
 * this machine, not data about the machine itself, so it lives in
 * localStorage rather than anywhere synced or shared.
 *
 * @module widgets/dev/devDiagnosticsSkinPrefs
 */

const KEY = 'mnemo:diagnostics-meter-skin';

export type MeterSkin = 'bars' | 'gauge';

/** Bars is the skin this panel shipped with — an unset preference must keep drawing it. */
export function readMeterSkin(): MeterSkin {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === 'gauge' ? 'gauge' : 'bars';
  } catch {
    return 'bars';
  }
}

export function writeMeterSkin(skin: MeterSkin): void {
  try {
    localStorage.setItem(KEY, skin);
  } catch {
    // Best effort — a machine with storage disabled just keeps the fallback.
  }
}
