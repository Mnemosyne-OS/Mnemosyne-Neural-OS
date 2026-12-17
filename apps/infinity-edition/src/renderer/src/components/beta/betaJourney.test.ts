// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  cartridgeWindowsInLayout,
  computeBetaJourney,
  BETA_MILESTONE_ORDER,
  BETA_MILESTONE_TARGETS,
  type BetaJourneyInputs,
} from './betaJourney';

const NONE: BetaJourneyInputs = {
  sponsoredModelChosen: false,
  hasWorkspace: false,
  memoryCount: 0,
  openedCartridges: 0,
  conversationCount: 0,
};

const ALL: BetaJourneyInputs = {
  sponsoredModelChosen: true,
  hasWorkspace: true,
  memoryCount: 42,
  openedCartridges: 2,
  conversationCount: 3,
};

describe('computeBetaJourney', () => {
  it('reports 0/5 for a brand-new install', () => {
    const j = computeBetaJourney(NONE);
    expect(j.total).toBe(5);
    expect(j.completedCount).toBe(0);
    expect(j.allComplete).toBe(false);
    expect(j.milestones.map((m) => m.id)).toEqual([...BETA_MILESTONE_ORDER]);
    expect(j.milestones.every((m) => !m.done)).toBe(true);
  });

  it('maps each signal to exactly its own milestone', () => {
    const done = (i: Partial<BetaJourneyInputs>, id: string) => {
      const j = computeBetaJourney({ ...NONE, ...i });
      expect(j.completedCount).toBe(1);
      expect(j.milestones.find((m) => m.id === id)?.done).toBe(true);
    };
    done({ sponsoredModelChosen: true }, 'model');
    done({ hasWorkspace: true }, 'vault');
    done({ memoryCount: 1 }, 'notes');
    done({ openedCartridges: 1 }, 'cartridge');
    done({ conversationCount: 1 }, 'query');
  });

  it('treats zero counts as not-done (strictly > 0)', () => {
    const j = computeBetaJourney({ ...NONE, memoryCount: 0, openedCartridges: 0, conversationCount: 0 });
    expect(j.completedCount).toBe(0);
  });

  it('reports allComplete once every milestone is satisfied', () => {
    const j = computeBetaJourney(ALL);
    expect(j.completedCount).toBe(5);
    expect(j.allComplete).toBe(true);
  });
});

describe('computeBetaJourney — BYOK', () => {
  // The trap this closes: milestone 'model' used to mean "took the sponsored
  // rail". A tester on their own key could never satisfy it, so the quest froze
  // at 4/5 and the HUD would have stayed on screen forever.
  it('accepts a configured own route once BYOK is declared', () => {
    const j = computeBetaJourney({ ...NONE, byokDeclared: true, ownModelConfigured: true });
    expect(j.milestones.find((m) => m.id === 'model')?.done).toBe(true);
  });

  it('does NOT accept a declaration with nothing configured', () => {
    const j = computeBetaJourney({ ...NONE, byokDeclared: true, ownModelConfigured: false });
    expect(j.milestones.find((m) => m.id === 'model')?.done).toBe(false);
  });

  it('does NOT accept a configured key without the declaration', () => {
    const j = computeBetaJourney({ ...NONE, byokDeclared: false, ownModelConfigured: true });
    expect(j.milestones.find((m) => m.id === 'model')?.done).toBe(false);
  });

  it('lets a BYOK tester reach 5/5', () => {
    const j = computeBetaJourney({
      ...ALL, sponsoredModelChosen: false, byokDeclared: true, ownModelConfigured: true,
    });
    expect(j.allComplete).toBe(true);
  });
});

describe('computeBetaJourney — next step', () => {
  it('points at the first unfinished milestone in path order', () => {
    expect(computeBetaJourney(NONE).next?.id).toBe('model');
    expect(computeBetaJourney({ ...NONE, sponsoredModelChosen: true }).next?.id).toBe('vault');
    expect(computeBetaJourney({ ...NONE, sponsoredModelChosen: true, hasWorkspace: true }).next?.id).toBe('notes');
  });

  it('skips finished milestones even when they are out of order', () => {
    const j = computeBetaJourney({ ...NONE, conversationCount: 5, memoryCount: 5 });
    expect(j.next?.id).toBe('model');
  });

  it('is null at 5/5', () => {
    expect(computeBetaJourney(ALL).next).toBeNull();
  });
});

describe('BETA_MILESTONE_TARGETS', () => {
  // Every unfinished step is a door in the HUD; a milestone without a destination
  // would render an arrow that goes nowhere.
  it('gives every milestone a destination', () => {
    for (const id of BETA_MILESTONE_ORDER) {
      expect(BETA_MILESTONE_TARGETS[id]).toBeDefined();
    }
  });

  it('carries the target on each computed milestone', () => {
    const j = computeBetaJourney(NONE);
    for (const m of j.milestones) {
      expect(m.target).toEqual(BETA_MILESTONE_TARGETS[m.id]);
    }
  });

  it('sends the model step to Settings › Intelligence', () => {
    expect(BETA_MILESTONE_TARGETS.model).toEqual({ kind: 'settings', page: 'api', tab: 'model' });
  });
});

describe('cartridgeWindowsInLayout', () => {
  it('counts the distinct cartridges with a window, on the board and on every desktop', () => {
    const w = (pluginId: string) => ({ id: `plugin-${pluginId}`, isPlugin: true, pluginId });
    expect(cartridgeWindowsInLayout({
      widgets: [w('a'), { id: 'chat' }],
      desktops: [{ id: 'main', widgets: [w('a'), w('b')] }, { id: 'd2', widgets: [] }],
    })).toBe(2);
  });
  it('a built-in window or an unreadable layout counts nothing', () => {
    expect(cartridgeWindowsInLayout({ widgets: [{ id: 'chat' }, { id: 'p', isPlugin: true }] })).toBe(0);
    // A row that names a cartridge without being a cartridge window does not count.
    expect(cartridgeWindowsInLayout({ widgets: [{ id: 'p', pluginId: 'x' }, { id: 'q', isPlugin: 'yes', pluginId: 'y' }] })).toBe(0);
    expect(cartridgeWindowsInLayout(null)).toBe(0);
    expect(cartridgeWindowsInLayout({ desktops: 'x' })).toBe(0);
  });
});
