// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { ADVANCED_TILES, SIMPLE_TILES, installStep, isAdvancedOpen, isProviderReady, pickAction } from './webProviderModel';

const base = { searxngUrl: '', jinaApiKey: '', hermesConsentAt: null };

describe('isProviderReady', () => {
  it('Jina needs a key, SearXNG a URL', () => {
    expect(isProviderReady({ ...base, provider: 'jina' }, null)).toBe(false);
    expect(isProviderReady({ ...base, provider: 'jina', jinaApiKey: 'k' }, null)).toBe(true);
    expect(isProviderReady({ ...base, provider: 'searxng', searxngUrl: 'http://x' }, null)).toBe(true);
  });

  it('Hermes needs consent, and a MEASURED absence counts against it — an unknown does not', () => {
    const h = { ...base, provider: 'hermes' as const, hermesConsentAt: '2026-09-25' };
    expect(isProviderReady({ ...h, hermesConsentAt: null }, true)).toBe(false);
    expect(isProviderReady(h, true)).toBe(true);
    expect(isProviderReady(h, null)).toBe(true);
    expect(isProviderReady(h, false)).toBe(false);
  });
});

describe('pickAction', () => {
  it('asks for consent the first time Hermes is picked, then switches', () => {
    expect(pickAction('jina', 'hermes', null)).toBe('ask-consent');
    expect(pickAction('jina', 'hermes', '2026-09-25')).toBe('switch');
  });

  it('other tiles switch directly, the active one does nothing', () => {
    expect(pickAction('hermes', 'searxng', null)).toBe('switch');
    expect(pickAction('searxng', 'searxng', null)).toBe('none');
  });
});

describe('simple and advanced tiles', () => {
  it('shows Hermes alone on top, and every other provider behind Advanced', () => {
    expect(SIMPLE_TILES).toEqual(['hermes']);
    expect(ADVANCED_TILES).toEqual(['searxng', 'jina']);
  });

  it('Advanced follows the person on Hermes, and cannot close on a route in use', () => {
    expect(isAdvancedOpen('hermes', false, true)).toEqual({ open: false, forced: false });
    expect(isAdvancedOpen('hermes', true, true)).toEqual({ open: true, forced: false });
    expect(isAdvancedOpen('searxng', false, true)).toEqual({ open: true, forced: true });
    expect(isAdvancedOpen('jina', false, true)).toEqual({ open: true, forced: true });
  });

  it('the untouched shipped default (Jina, no key, off) does not pin Advanced open', () => {
    expect(isAdvancedOpen('jina', false, false)).toEqual({ open: false, forced: false });
  });
});

describe('installStep', () => {
  it('counts the stage, and names no step for an unknown one', () => {
    expect(installStep('python')).toEqual({ n: 1, of: 8 });
    expect(installStep('check')).toEqual({ n: 8, of: 8 });
    expect(installStep('done')).toBeNull();
    expect(installStep(null)).toBeNull();
  });
});
