// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Verification probe (doc 159 §7): the zoom the camera trip
 * ends at when the orb opens a REAL window (built-in sizes from
 * INITIAL_WIDGETS, real cartridge defaults) on REAL screen sizes, against the
 * far-view threshold (canvasLod). The rule under test: « une vignette à côté
 * d'elle vaut moins qu'une fenêtre sous elle ». Written when ORB_BESIDE_MIN_W
 * guarded the half's WIDTH and nothing the zoom; since the fix every case either
 * frames above the far-view exit or is refused (no half offered).
 */
import { describe, it, expect } from 'vitest';
import { besideOrbFit, besideOrbLanding, orbSideRegions, ORB_BESIDE_GAP, ORB_BESIDE_MIN_W } from './canvasPan';
import { INITIAL_WIDGETS } from './CanvasWidgets';
import { LOD_FAR_ENTER } from '../../lib/canvasLod';
import { orbWindowBounds } from '../../../../shared/windows/floatingOrbModel';
import { summonedOrbCentre } from '../shell/floatingOrb/summonedOrbModel';

const RAIL = 64;      // the nav rail docked on the left, the default

const SCREENS = [
  { name: '2560×1440', w: 2560, h: 1440 },
  { name: '1920×1080', w: 1920, h: 1080 },
  { name: '1536×864 (laptop 125 %)', w: 1536, h: 864 },
  { name: '1366×768 (laptop)', w: 1366, h: 768 },
  { name: '1280×720 (window)', w: 1280, h: 720 },
];
const size = (id: string) => { const w = INITIAL_WIDGETS.find(x => x.id === id)!; return { w: w.w, h: w.h }; };
const WINDOWS = [
  { name: 'Notes', ...size('notes') },
  { name: 'Agenda', ...size('agenda') },
  { name: 'To-do', ...size('todo') },
  { name: 'Réglages', ...size('settings') },
  { name: 'cartouche par défaut 800×600', w: 800, h: 600 },
  { name: 'Atlas 1180×840', w: 1180, h: 840 },
];

describe('VERIF §7 — the zoom a window the orb opens ends at', () => {
  it('table: screen × window → zoom, and whether it is under the far-view threshold', () => {
    const rows: string[] = [];
    let farCases = 0;
    for (const s of SCREENS) {
      const canvas = { x: RAIL, y: 0, w: s.w - RAIL, h: s.h };
      // Her live box at bottom centre (windows exist), no text field.
      const { cx, cy } = summonedOrbCentre({ w: s.w, h: s.h }, false, false);
      const b = orbWindowBounds(cx, cy, 'live', { x: 0, y: 0, width: s.w, height: s.h });
      const orb = { x: b.x, y: b.y, w: b.width, h: b.height };
      const regions = orbSideRegions(canvas, orb);
      for (const win of WINDOWS) {
        const pos = besideOrbLanding(canvas, orb, { x: 0, y: 0 }, 1, { w: win.w, h: win.h }, []);
        if (!pos) { rows.push(`${s.name} | ${win.name} | no half offered (usual rule)`); continue; }
        const fit = besideOrbFit(canvas, orb, { x: 0, y: 0 }, 1, { x: pos.x, y: pos.y, w: win.w, h: win.h })!;
        const far = fit.zoom < LOD_FAR_ENTER;
        if (far) farCases++;
        rows.push(`${s.name} | half ${regions.right?.w ?? '-'} px | ${win.name} | zoom ${fit.zoom.toFixed(2)}${far ? '  << FAR VIEW (< ' + LOD_FAR_ENTER + ')' : ''}`);
      }
    }
    console.log(`[verif §7] ORB_BESIDE_MIN_W=${ORB_BESIDE_MIN_W}, gap=${ORB_BESIDE_GAP} → usable width of the narrowest half offered: ${ORB_BESIDE_MIN_W - 2 * ORB_BESIDE_GAP} px\n` + rows.join('\n'));
    console.log(`[verif §7] ${farCases} of ${rows.length} screen×window cases end under the far-view threshold`);
    expect(rows.length).toBeGreaterThan(0);
    expect(farCases).toBe(0);
  });
});
