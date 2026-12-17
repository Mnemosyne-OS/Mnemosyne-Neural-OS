// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * appProcessLabel — how one of Mnemosyne's own processes is named on screen.
 *
 * Pure, and in its own module rather than beside the panel: a `.tsx` that
 * exports both a component and a value is the pair React Fast Refresh refuses,
 * and the last time that slipped in, every save above it reloaded the whole
 * canvas.
 *
 * It returns a locale KEY and its parameters, never a sentence — the panel does
 * the `t()`. That is what lets the naming rules be tested without a locale file.
 *
 * @module lib/appProcessLabel
 */

/** One row as the metrics channel delivers it (global.d.ts SystemMetrics). */
export interface AppProcessRowLike {
  role: 'main' | 'window' | 'gpu' | 'utility' | 'other';
  displays?: number[];
  otherWindows?: string[];
  service?: string;
}

export interface ProcLabel {
  key: string;
  params?: Record<string, string | number>;
}

/**
 * Display 0 is the window the boot creates with `{ primary: true }` — it owns
 * the app's singletons. It is called "the main window" rather than "window 0"
 * because nobody counts their windows from zero, and "window 1" would collide
 * with the desktop chips, which are numbered from one on a different axis.
 */
const PRIMARY_DISPLAY = 0;

export function describeProcess(row: AppProcessRowLike): ProcLabel {
  if (row.role === 'main') return { key: 'devDiagnostics.proc.main' };
  if (row.role === 'gpu') return { key: 'devDiagnostics.proc.gpu' };

  if (row.role === 'window') {
    const displays = row.displays ?? [];
    const [only] = displays;
    if (displays.length === 1 && only !== undefined) {
      return only === PRIMARY_DISPLAY
        ? { key: 'devDiagnostics.proc.windowMain' }
        : { key: 'devDiagnostics.proc.windowScreen', params: { n: only } };
    }
    if (displays.length > 1) {
      // Same-origin windows can share one renderer process, and then the cost is
      // genuinely shared: naming only the first would bill it to one of them.
      return { key: 'devDiagnostics.proc.windowShared', params: { list: displays.join(', ') } };
    }
    const named = row.otherWindows ?? [];
    const [onlyName] = named;
    if (named.length === 1 && onlyName !== undefined) {
      return { key: 'devDiagnostics.proc.windowNamed', params: { name: onlyName } };
    }
    if (named.length > 1) return { key: 'devDiagnostics.proc.windowSharedNamed', params: { n: named.length } };
    return { key: 'devDiagnostics.proc.window' };
  }

  // Chromium's service names ("Network Service", "Audio Service") are its own
  // proper nouns: shown as they come, never translated into something the user
  // could not then search for.
  if (row.service) return { key: 'devDiagnostics.proc.named', params: { name: row.service } };
  return row.role === 'utility'
    ? { key: 'devDiagnostics.proc.utility' }
    : { key: 'devDiagnostics.proc.other' };
}

/**
 * The measurement, as a line: `12.4 % · 318 MB`.
 *
 * 🚨 An unknown is a dash on ITS side only. `cpuPercent` is null on a process's
 * first appearance (Chromium's first reading is 0 by construction) and that is
 * an unknown, not an idle process — writing `0 %` there would answer "who is
 * heavy" with a number nobody measured.
 */
export function formatProcessCost(
  row: { cpuPercent: number | null; memBytes: number | null },
  mb: (bytes: number) => string,
): string {
  const cpu = row.cpuPercent === null ? '—' : `${row.cpuPercent} %`;
  const mem = row.memBytes === null ? '—' : mb(row.memBytes);
  return `${cpu} · ${mem}`;
}
