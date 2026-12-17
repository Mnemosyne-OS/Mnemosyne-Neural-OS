// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetGeometryStore — a widget must reopen at the size it was closed at.
 *
 * What is pinned here is mostly the refusals: this store feeds a shell's initial
 * width/height, so a 0 / NaN / corrupt record must fall back to the component's
 * default rather than reopen the widget as an invisible sliver.
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { loadWidgetGeometry, saveWidgetGeometry } from './widgetGeometryStore';

const KEY = 'mnemo:widget-geometry';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('widgetGeometryStore', () => {
  it('round-trips a size and the rolled-up flag', () => {
    saveWidgetGeometry('mnemohub', { w: 420, h: 380, mini: true });
    expect(loadWidgetGeometry('mnemohub')).toEqual({ w: 420, h: 380, mini: true });
  });

  it('defaults mini to false rather than undefined', () => {
    saveWidgetGeometry('notes', { w: 700, h: 500 });
    expect(loadWidgetGeometry('notes')).toEqual({ w: 700, h: 500, mini: false });
  });

  it('keeps the rolled-up flag when a writer only knows the size', () => {
    // A layout preset carries w/h and nothing else — it must not unroll a widget
    // the user had deliberately collapsed.
    saveWidgetGeometry('mnemohub', { w: 420, h: 380, mini: true });
    saveWidgetGeometry('mnemohub', { w: 800, h: 600 });
    expect(loadWidgetGeometry('mnemohub')).toEqual({ w: 800, h: 600, mini: true });
  });

  it('unrolls only when the writer says so', () => {
    saveWidgetGeometry('mnemohub', { w: 420, h: 380, mini: true });
    saveWidgetGeometry('mnemohub', { w: 420, h: 380, mini: false });
    expect(loadWidgetGeometry('mnemohub')).toMatchObject({ mini: false });
  });

  it('keeps widgets independent and overwrites in place', () => {
    saveWidgetGeometry('a', { w: 300, h: 300 });
    saveWidgetGeometry('b', { w: 800, h: 600 });
    saveWidgetGeometry('a', { w: 310, h: 320 });
    expect(loadWidgetGeometry('a')).toMatchObject({ w: 310, h: 320 });
    expect(loadWidgetGeometry('b')).toMatchObject({ w: 800, h: 600 });
  });

  it('returns null for a widget that was never sized', () => {
    expect(loadWidgetGeometry('never-opened')).toBeNull();
  });

  it('refuses to store a degenerate size', () => {
    saveWidgetGeometry('zero', { w: 0, h: 400 });
    saveWidgetGeometry('nan', { w: Number.NaN, h: 400 });
    saveWidgetGeometry('negative', { w: -20, h: -20 });
    expect(loadWidgetGeometry('zero')).toBeNull();
    expect(loadWidgetGeometry('nan')).toBeNull();
    expect(loadWidgetGeometry('negative')).toBeNull();
  });

  it('rounds subpixel sizes', () => {
    saveWidgetGeometry('sub', { w: 420.6, h: 379.2 });
    expect(loadWidgetGeometry('sub')).toMatchObject({ w: 421, h: 379 });
  });

  it('falls back to the default when the stored JSON is corrupt', () => {
    localStorage.setItem(KEY, '{not json');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(loadWidgetGeometry('mnemohub')).toBeNull();
  });

  it('falls back to the default when a record is the wrong shape', () => {
    localStorage.setItem(KEY, JSON.stringify({ mnemohub: { w: 'wide', h: null } }));
    expect(loadWidgetGeometry('mnemohub')).toBeNull();
  });

  it('survives a corrupt store when writing (later reads work)', () => {
    localStorage.setItem(KEY, 'garbage');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    saveWidgetGeometry('mnemohub', { w: 500, h: 400 });
    expect(loadWidgetGeometry('mnemohub')).toMatchObject({ w: 500, h: 400 });
  });
});
