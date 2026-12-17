// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitFields.test.ts — the switch that hides a line must never hide one
 * nobody turned off.
 *
 * Every fallback is ON: unreadable JSON, a missing key, a value that is not a
 * boolean, a field the file predates. A fallback to OFF would remove a line
 * the person never touched, and they would read the missing duration as a
 * broken measurement rather than as a preference.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { parseFieldPrefs, hiddenCount, COCKPIT_FIELDS, FIELD_DEFAULTS, FIELDS_KEY, FIELDS_CHANGE_EVENT } from './cockpitFields';
import {
  getCockpitFields, setCockpitField, showAllCockpitFields, resetCockpitFieldsForTests, useCockpitFields,
} from './useCockpitFields';

describe('another window changing the prefs', () => {
  beforeEach(() => resetCockpitFieldsForTests());
  afterEach(() => resetCockpitFieldsForTests());

  it('reaches a mounted hook through the storage event (the cache is dropped first)', () => {
    const { result } = renderHook(() => useCockpitFields());
    expect(result.current.span).toBe(true);
    // What the OTHER window wrote — this window's cache still says "on".
    localStorage.setItem(FIELDS_KEY, JSON.stringify({ span: false }));
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: FIELDS_KEY })); });
    expect(result.current.span).toBe(false);
    expect(getCockpitFields().span).toBe(false);
  });

  it('ignores a storage event about some other key', () => {
    const { result } = renderHook(() => useCockpitFields());
    const before = result.current;
    localStorage.setItem(FIELDS_KEY, JSON.stringify({ span: false }));
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' })); });
    expect(result.current).toBe(before);
  });
});

describe('parseFieldPrefs', () => {
  it('turns everything on when there is nothing to read', () => {
    expect(parseFieldPrefs(null)).toEqual(FIELD_DEFAULTS);
    expect(parseFieldPrefs('')).toEqual(FIELD_DEFAULTS);
    expect(parseFieldPrefs('{ not json')).toEqual(FIELD_DEFAULTS);
    expect(parseFieldPrefs('"a string"')).toEqual(FIELD_DEFAULTS);
    expect(parseFieldPrefs('null')).toEqual(FIELD_DEFAULTS);
  });

  it('honours only an explicit false — anything else stays on', () => {
    expect(parseFieldPrefs(JSON.stringify({ span: false })).span).toBe(false);
    // Not a boolean, so not a decision.
    expect(parseFieldPrefs(JSON.stringify({ span: 0 })).span).toBe(true);
    expect(parseFieldPrefs(JSON.stringify({ span: 'no' })).span).toBe(true);
    // A field the stored file predates stays on.
    const old = parseFieldPrefs(JSON.stringify({ state: false }));
    expect(old.state).toBe(false);
    expect(old.subagents).toBe(true);
    // A key that is not a field is ignored, not adopted.
    expect(Object.keys(parseFieldPrefs(JSON.stringify({ nope: false })))).toEqual([...COCKPIT_FIELDS]);
  });

  it('counts what is hidden, for the "show everything" button', () => {
    expect(hiddenCount(FIELD_DEFAULTS)).toBe(0);
    expect(hiddenCount({ ...FIELD_DEFAULTS, span: false, files: false })).toBe(2);
  });
});

describe('the store', () => {
  beforeEach(() => resetCockpitFieldsForTests());
  afterEach(() => resetCockpitFieldsForTests());

  it('remembers a hidden line and puts every line back on demand', () => {
    setCockpitField('span', false);
    expect(getCockpitFields().span).toBe(false);
    expect(localStorage.getItem(FIELDS_KEY)).toContain('"span":false');
    showAllCockpitFields();
    expect(getCockpitFields()).toEqual(FIELD_DEFAULTS);
  });

  it('announces every change, so both layers repaint at once', () => {
    const heard = vi.fn();
    window.addEventListener(FIELDS_CHANGE_EVENT, heard);
    setCockpitField('files', false);
    showAllCockpitFields();
    window.removeEventListener(FIELDS_CHANGE_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('hands back the SAME object until something changes — a new one each read would loop React', () => {
    const a = getCockpitFields();
    expect(getCockpitFields()).toBe(a);
    setCockpitField('mail', false);
    const b = getCockpitFields();
    expect(b).not.toBe(a);
    expect(getCockpitFields()).toBe(b);
  });
});
