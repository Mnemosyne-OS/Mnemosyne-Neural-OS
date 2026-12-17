// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * studioTools.test.ts — the rail remembers, and never presses into nothing.
 *
 * The quick variant is the whole point of the long press: the tool you chose
 * yesterday is the one a short press runs today. The failure that would make
 * the rail worse than a flat menu is a remembered op that no longer exists,
 * leaving a button that does nothing when pressed.
 */
import { describe, it, expect } from 'vitest';
import {
  TOOL_GROUPS, loadQuickTools, serializeQuickTools, findVariant,
} from './studioTools';

describe('the groups', () => {
  it('all have a variant to run', () => {
    for (const g of TOOL_GROUPS) expect(g.variants.length).toBeGreaterThan(0);
  });

  it('never declare the same op twice', () => {
    const ops = TOOL_GROUPS.flatMap(g => g.variants.map(v => v.op));
    expect(new Set(ops).size).toBe(ops.length);
  });

  it('mark every op that spends money', () => {
    // A tool that costs a provider call says so before it is pressed.
    expect(findVariant('variation')?.costs).toBe(true);
    expect(findVariant('zone-replace')?.costs).toBe(true);
    // …and the ones that only spend the matte already paid for do not.
    expect(findVariant('rmbg')?.costs).toBeUndefined();
    expect(findVariant('crop-manual')?.costs).toBeUndefined();
  });

  it('mark the ops that need a zone drawn first', () => {
    expect(findVariant('zone-erase')?.needsZone).toBe(true);
    expect(findVariant('blur')?.needsZone).toBeUndefined();
  });
});

describe('the remembered variant', () => {
  it('defaults to each group first tool', () => {
    const quick = loadQuickTools(null);
    for (const g of TOOL_GROUPS) expect(quick[g.id]).toBe(g.variants[0].op);
  });

  it('comes back the way it was stored', () => {
    const stored = serializeQuickTools({ cut: 'crop-subject' } as never);
    expect(loadQuickTools(stored).cut).toBe('crop-subject');
  });

  it('puts the frame button back on the hand crop for someone who last used the subject crop', () => {
    // The subject crop left the frame group (doc 92 §18): a stored choice that
    // is no longer in its group must not keep the frame button on a model.
    expect(loadQuickTools(JSON.stringify({ frame: 'crop-subject' })).frame).toBe('crop-manual');
  });

  it('keeps every model-driven crop out of the frame group', () => {
    const frame = TOOL_GROUPS.find(g => g.id === 'frame')!;
    expect(frame.variants.map(v => v.op)).toEqual(['crop-manual']);
  });

  it('falls back when the stored tool no longer exists', () => {
    // A button that presses into nothing is worse than a button that forgot.
    const quick = loadQuickTools(JSON.stringify({ frame: 'a-tool-we-removed' }));
    expect(quick.frame).toBe(TOOL_GROUPS[0]!.variants[0].op);
  });

  it('refuses a tool from another group', () => {
    const quick = loadQuickTools(JSON.stringify({ frame: 'rmbg' }));
    expect(quick.frame).toBe(TOOL_GROUPS[0]!.variants[0].op);
  });

  it('survives an unreadable store', () => {
    expect(loadQuickTools('{{{').frame).toBeTruthy();
  });
});
