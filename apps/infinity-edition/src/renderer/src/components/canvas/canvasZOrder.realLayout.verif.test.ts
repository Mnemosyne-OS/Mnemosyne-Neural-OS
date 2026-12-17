// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * SONDE à VRAIES DONNÉES (doc 156 lot 2, passe du 2026-10-14) — laissée en place.
 *
 * Reads the layouts the app wrote on this machine (read-only,
 * ~/.mnemosyne/layouts/display-*.json) and runs every window, of every desktop,
 * through drawnZ and compactZ: a window not kept on top draws at its own z, a
 * window kept on top draws above the plane and under the cockpit cards, and
 * compacting the z counter never drops the flag.
 *
 * Skipped (and said) when the files are not readable from this shell.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { compactZ, drawnZ, WIDGET_Z_CEILING } from './canvasZOrder';
import type { WidgetState } from './CanvasWidgets';

/** Forward slashes on every OS: the report below names a file by its last segment. */
const LAYOUTS = `${homedir().replace(/\\/g, '/')}/.mnemosyne/layouts`;
const FILES = ['display-0', 'display-1', 'display-100'].map(f => `${LAYOUTS}/${f}.json`);

interface Layout { widgets: WidgetState[]; desktops?: Array<{ id: string; name?: string; widgets: WidgetState[] }>; activeDesktopId?: string; savedAt?: string }

describe('the real layouts of this machine through drawnZ', () => {
  const present = FILES.filter(f => existsSync(f));
  it.skipIf(present.length === 0)('draws every saved window at a sane z, on every desktop, before and after compactZ', () => {
    const lines: string[] = [];
    for (const file of present) {
      const j = JSON.parse(readFileSync(file, 'utf8')) as Layout;
      const boards: Array<[string, WidgetState[]]> = [['top-level', j.widgets], ...(j.desktops ?? []).map(d => [`desktop ${d.name || d.id}`, d.widgets] as [string, WidgetState[]])];
      for (const [name, list] of boards) {
        for (const pass of [list, compactZ(list)]) {
          for (const w of pass) {
            const z = drawnZ(w, pass);
            expect(Number.isFinite(z), `${file} ${name} ${w.id}`).toBe(true);
            if (w.onTop) {
              expect(z).toBeGreaterThan(WIDGET_Z_CEILING);
              expect(z).toBeLessThan(9150);
            } else {
              expect(z).toBe(w.zIndex);
              expect(z).toBeLessThanOrEqual(WIDGET_Z_CEILING);
            }
          }
          expect(pass.filter(w => w.onTop).length).toBe(list.filter(w => w.onTop).length); // compactZ keeps the flag
        }
        const onTop = list.filter(w => w.onTop).map(w => `${w.id}(z${w.zIndex}→${drawnZ(w, list)})`);
        lines.push(`${file.split('/').pop()} ${name}: ${list.length} windows, z max ${Math.max(...list.map(w => w.zIndex))}, on top: ${onTop.join(' ') || 'none'}`);
      }
    }
    console.log('[REAL-DATA]\n' + lines.join('\n'));
  });
});
