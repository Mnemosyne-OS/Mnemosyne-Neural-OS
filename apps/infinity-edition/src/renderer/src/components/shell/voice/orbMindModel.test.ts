// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * orbMindModel — the chat's modes, in the chat's words, on a spoken prompt
 * (doc 159 §15).
 */
import { describe, it, expect } from 'vitest';
import { nextThinkingMode, openMindActive, spokenPolicy } from './orbMindModel';

describe('nextThinkingMode', () => {
  it('cycles the three modes the way the chat rail does', () => {
    expect(nextThinkingMode('rigorous')).toBe('balanced');
    expect(nextThinkingMode('balanced')).toBe('visionary');
    expect(nextThinkingMode('visionary')).toBe('rigorous');
  });
});

describe('openMindActive', () => {
  it('counts only outside the rigorous mode, like the chat', () => {
    expect(openMindActive('balanced', true)).toBe(true);
    expect(openMindActive('visionary', true)).toBe(true);
    expect(openMindActive('rigorous', true)).toBe(false);
    expect(openMindActive('balanced', false)).toBe(false);
  });
});

describe('spokenPolicy', () => {
  it('balanced with open mind: the permission to use general knowledge, labelled', () => {
    const p = spokenPolicy('balanced', true, false);
    expect(p).toContain('[OPEN MIND]');
    expect(p).not.toContain('[MEMORY ONLY]');
    expect(p).not.toContain('MODE]');
  });

  it('open mind off: memory only, positively', () => {
    expect(spokenPolicy('balanced', false, false)).toContain('[MEMORY ONLY]');
  });

  it('rigorous: its own block, and the open-mind switch is ignored', () => {
    const p = spokenPolicy('rigorous', true, false);
    expect(p).toContain('[RIGOROUS MODE]');
    expect(p).toContain('[MEMORY ONLY]');
    expect(p).not.toContain('[OPEN MIND]');
  });

  it('visionary: its own block, then the knowledge policy', () => {
    const p = spokenPolicy('visionary', true, false);
    expect(p.indexOf('[VISIONARY MODE]')).toBeLessThan(p.indexOf('[OPEN MIND]'));
  });

  it('in the model\'s own tone no knowledge block is added: the tone carries its own', () => {
    expect(spokenPolicy('balanced', true, true)).toBe('');
    expect(spokenPolicy('balanced', false, true)).toBe('');
    // The mode the person chose still applies.
    const rigorous = spokenPolicy('rigorous', true, true);
    expect(rigorous).toContain('[RIGOROUS MODE]');
    expect(rigorous).not.toContain('[MEMORY ONLY]');
  });
});
