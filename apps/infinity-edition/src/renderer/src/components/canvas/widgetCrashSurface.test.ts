// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * widgetCrashSurface.test.ts — which surface a crashed window reports under.
 *
 * Small, because one decision here is easy to "simplify" into a bug: cutting
 * the id at the first `-` looks like the same rule and merges two different
 * dev panels.
 */
import { describe, it, expect } from 'vitest';
import { widgetReportSurface } from './widgetCrashSurface';

describe('widgetReportSurface', () => {
  it('names a singleton window by its id', () => {
    expect(widgetReportSurface({ id: 'notes' })).toBe('widget:notes');
    expect(widgetReportSurface({ id: 'neural' })).toBe('widget:neural');
  });

  it('🚨 keeps hyphenated singletons whole', () => {
    // Cutting at the first hyphen would file dev-logs and dev-diagnostics as
    // one surface, and they are two different panels.
    expect(widgetReportSurface({ id: 'dev-logs' })).toBe('widget:dev-logs');
    expect(widgetReportSurface({ id: 'dev-diagnostics' })).toBe('widget:dev-diagnostics');
    expect(widgetReportSurface({ id: 'dream-state' })).toBe('widget:dream-state');
    expect(widgetReportSurface({ id: 'image-studio' })).toBe('widget:image-studio');
    expect(widgetReportSurface({ id: 'epiphany-viewer' })).toBe('widget:epiphany-viewer');
  });

  it('groups the many-instance families, so reports do not fragment per window', () => {
    expect(widgetReportSurface({ id: 'chat-17' })).toBe('widget:chat');
    expect(widgetReportSurface({ id: 'images-3' })).toBe('widget:images');
    expect(widgetReportSurface({ id: 'imgedit-abc' })).toBe('widget:imgedit');
    expect(widgetReportSurface({ id: 'note-a1b2' })).toBe('widget:note');
    // A reader is not an editor, and they stay apart on their own: the
    // trailing hyphen in `note-` is what keeps it from swallowing `noteview-`.
    // Drop that hyphen from the list and this line is the one that goes red.
    expect(widgetReportSurface({ id: 'noteview-a1b2' })).toBe('widget:noteview');
  });

  it('leaves the singleton chat alone', () => {
    // The original window has no suffix and is not part of the family prefix.
    expect(widgetReportSurface({ id: 'chat' })).toBe('widget:chat');
  });

  it('gives a cartridge its own surface', () => {
    expect(widgetReportSurface({ id: 'plugin-x', isPlugin: true, pluginId: 'com.acme.oikos' }))
      .toBe('widget:plugin:com.acme.oikos');
  });

  it('falls back to the id a cartridge row actually carries, never an invented one', () => {
    expect(widgetReportSurface({ id: 'plugin-x', isPlugin: true })).toBe('widget:plugin-x');
  });
});
