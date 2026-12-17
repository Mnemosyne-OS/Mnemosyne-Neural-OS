// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * faceCreatePrompt.test.ts — "Create a face" (doc 180 §11): the brief and the
 * person's words go in, the framing a backdrop face needs always follows them,
 * and the route is Mnemo's credits first.
 */
import { describe, it, expect } from 'vitest';
import { FACE_FRAMING, MAX_DESCRIPTION, composeFacePrompt, pickFaceRoute } from './faceCreatePrompt';

describe('composeFacePrompt', () => {
  it('says who, passes the description as written, and ends on the framing', () => {
    const p = composeFacePrompt({ gender: 'man', age: 'senior', hair: 'curly', description: '  yeux verts,\n barbe courte ' });
    expect(p).toMatch(/^Studio portrait photograph of a man, elderly/);
    expect(p).toContain('voluminous curly hair');
    expect(p).toContain('Details: yeux verts, barbe courte.');
    expect(p.endsWith(FACE_FRAMING)).toBe(true);
  });

  it('no description, no empty Details; a long one is cut', () => {
    expect(composeFacePrompt({ gender: 'woman', age: 'young', hair: 'long', description: ' ' })).not.toContain('Details');
    const long = composeFacePrompt({ gender: 'woman', age: 'young', hair: 'long', description: 'a'.repeat(1000) });
    expect(long).toContain('a'.repeat(MAX_DESCRIPTION));
    expect(long).not.toContain('a'.repeat(MAX_DESCRIPTION + 1));
  });
});

describe('pickFaceRoute', () => {
  const m = (id: string) => ({ id, method: 'generateContent' });
  it('credits first, a flash-image model when there is one', () => {
    expect(pickFaceRoute([
      { route: 'openai', available: true, models: [m('gpt-image-1')] },
      { route: 'gemini', available: true, models: [m('imagen-4'), m('gemini-3.1-flash-image')] },
      { route: 'mnemo', available: true, models: [m('imagen-4'), m('gemini-3.1-flash-image')] },
    ])).toEqual({ route: 'mnemo', model: m('gemini-3.1-flash-image') });
  });
  it('an unavailable route is skipped; nothing usable is null', () => {
    expect(pickFaceRoute([
      { route: 'mnemo', available: false, models: [m('gemini-3.1-flash-image')] },
      { route: 'openai', available: true, models: [m('gpt-image-1')] },
    ])).toEqual({ route: 'openai', model: m('gpt-image-1') });
    expect(pickFaceRoute([{ route: 'mnemo', available: false, models: [] }])).toBeNull();
  });
});
