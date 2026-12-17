// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbRecipes — the gestures that worked, replayed without a model (doc 149 §19).
 */
import { describe, it, expect } from 'vitest';
import { forgetRecipe, parseRecipeBook, recipeKey, rememberRecipe, RECIPE_CAP } from './orbRecipes';

const STEP = { cartridgeId: '@x/atlas', action: 'rotate', args: { speed: 'fast' } };

describe('orbRecipes', () => {
  it('the key is the words folded and the apps: punctuation, case and accents do not make a new gesture', () => {
    expect(recipeKey('Ouvre Atlas, et fais tourner le cœur !', ['@x/atlas'])).toBe(recipeKey('ouvre atlas et fais tourner le coeur', ['@x/atlas']));
    expect(recipeKey('ouvre Atlas et fais tourner le cœur', ['@x/atlas'])).not.toBe(recipeKey('ouvre Atlas et fais tourner le foie', ['@x/atlas']));
    expect(recipeKey('a', ['@x/b', '@x/a'])).toBe(recipeKey('a', ['@x/a', '@x/b']));
  });

  it('an unreadable or foreign book is empty, and a recipe with a broken step is left out', () => {
    expect(parseRecipeBook(null)).toEqual({});
    expect(parseRecipeBook('{not json')).toEqual({});
    expect(parseRecipeBook('[1,2]')).toEqual({});
    const book = parseRecipeBook(JSON.stringify({ good: { steps: [STEP], say: 'ok', uses: 2, lastAt: '2026-10-13T00:00:00.000Z' }, bad: { steps: [{ action: 'x' }] }, empty: { steps: [] } }));
    expect(Object.keys(book)).toEqual(['good']);
  });

  it('remembering counts the uses; past the cap the least recently used goes', () => {
    let book = rememberRecipe({}, 'k', [STEP], 'ok', '2026-10-13T01:00:00.000Z');
    book = rememberRecipe(book, 'k', [STEP], 'ok', '2026-10-13T02:00:00.000Z');
    expect(book.k).toMatchObject({ uses: 2, lastAt: '2026-10-13T02:00:00.000Z' });
    for (let i = 0; i < RECIPE_CAP; i++) book = rememberRecipe(book, `n${i}`, [STEP], '', `2026-10-14T${String(i % 24).padStart(2, '0')}:00:${String(Math.floor(i / 24)).padStart(2, '0')}.000Z`);
    expect(Object.keys(book)).toHaveLength(RECIPE_CAP);
    expect(book.k).toBeUndefined();
    expect(forgetRecipe(book, 'n1').n1).toBeUndefined();
  });
});
