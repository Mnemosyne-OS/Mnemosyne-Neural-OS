// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * menuTours.test — a tour aims only at handles the code sets, says only keys
 * the locales carry, and the doors name tours that exist (doc 247 §3-§4).
 *
 * Also keeps the two event-name literals (NavBar, SpatialCanvas) equal to the
 * constants of tourEvents: they are literals so the boot graph does not grow.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import en from '../../i18n/locales/en.json';
import { TOURS } from './menuTours';
import { TOUR_RAIL_EVENT, TOUR_START_EVENT } from './tourEvents';
import { SYSTEM_ACTIONS } from '../keybindings';

const RENDERER = join(__dirname, '..', '..');

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !p.includes(`${join('lib', 'tours')}`)) out.push(readFileSync(p, 'utf8'));
  }
  return out;
}
const CODE = sources(RENDERER).join('\n');

function lookup(key: string): unknown {
  return key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), en);
}

/** Every `[attr="value"]` a selector names, and every bare `[attr]`. */
function handles(selector: string): string[] {
  return [...selector.matchAll(/\[([a-z-]+)(?:="([^"]+)")?\]/g)].map(m => m[1] ?? '');
}

describe('the shipped tours', () => {
  const steps = Object.values(TOURS).flatMap(t => t.steps.map(s => ({ tour: t.id, step: s })));

  it('aim only at handles some source file sets', () => {
    for (const { tour, step } of steps) {
      const sels = [...step.targets, ...(step.awaitSelector ? [step.awaitSelector] : []), ...(step.dragTo ? [step.dragTo.selector] : [])];
      for (const sel of sels) {
        for (const m of sel.matchAll(/\[([a-z-]+)="([^"]+)"\]/g)) {
          const [, attr, value] = m;
          const set = attr === 'data-nav-item'
            ? CODE.includes(`itemId="${value}"`) || CODE.includes(`data-nav-item="${value}"`)
            : CODE.includes(`${attr}="${value}"`);
          expect(set, `${tour}/${step.id}: ${attr}="${value}" is set nowhere`).toBe(true);
        }
        for (const attr of handles(sel)) {
          expect(CODE.includes(attr), `${tour}/${step.id}: ${attr} is set nowhere`).toBe(true);
        }
      }
    }
  });

  it('say only keys the English locale carries', () => {
    for (const tour of Object.values(TOURS)) {
      expect(typeof lookup(tour.titleKey), tour.titleKey).toBe('string');
      for (const s of tour.steps) {
        expect(typeof lookup(s.titleKey), s.titleKey).toBe('string');
        expect(typeof lookup(s.bodyKey), s.bodyKey).toBe('string');
      }
    }
  });

  it('offer only tours that exist at their end', () => {
    for (const tour of Object.values(TOURS)) {
      if (tour.nextTourId) expect(TOURS[tour.nextTourId], tour.nextTourId).toBeTruthy();
    }
  });

  it('a drag step says where it lands', () => {
    for (const { step } of steps) if (step.ghost === 'drag') expect(step.dragTo).toBeTruthy();
  });
});

describe('the doors', () => {
  const canvas = readFileSync(join(RENDERER, 'components', 'canvas', 'SpatialCanvas.tsx'), 'utf8');
  const navbar = readFileSync(join(RENDERER, 'components', 'shell', 'NavBar.tsx'), 'utf8');

  it('the canvas starts tours that exist, under the event name the host listens to', () => {
    const asked = [...canvas.matchAll(/new CustomEvent\('([^']+)', \{ detail: \{ tourId: '([^']+)' \} \}\)/g)];
    expect(asked.length).toBeGreaterThanOrEqual(2);
    for (const [, name, id] of asked) {
      expect(name).toBe(TOUR_START_EVENT);
      expect(TOURS[id ?? ''], id).toBeTruthy();
    }
  });

  it('every tour action is in the catalogue the palette lists', () => {
    for (const id of ['cmd.tourMenu', 'cmd.tourRightClick']) {
      const action = SYSTEM_ACTIONS.find(a => a.id === id);
      expect(action, id).toBeTruthy();
      expect(typeof lookup(action!.labelKey!)).toBe('string');
      expect(canvas.includes(`case '${id}':`)).toBe(true);
    }
  });

  it('the rail listens under the name the tours send', () => {
    expect(navbar.includes(`window.addEventListener('${TOUR_RAIL_EVENT}'`)).toBe(true);
  });
});
