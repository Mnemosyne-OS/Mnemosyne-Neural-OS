// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { handToScreenPoint, hitTestDockItem, PRACTICE_TARGET_ID } from './dockHitTest';

describe('handToScreenPoint', () => {
  it('maps the normalised frame linearly across the whole window', () => {
    vi.stubGlobal('innerWidth', 1000);
    vi.stubGlobal('innerHeight', 800);
    expect(handToScreenPoint(0.5, 0.25)).toEqual({ x: 500, y: 200 });
    vi.unstubAllGlobals();
  });
});

describe('hitTestDockItem', () => {
  // jsdom does not implement elementFromPoint at all (not even a stub that
  // always returns null) — vi.spyOn needs the property to already exist, so
  // it is assigned directly here rather than spied on.
  afterEach(() => {
    delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
  });

  it('returns the id when the point lands on a dock button', () => {
    const button = document.createElement('button');
    button.setAttribute('data-nav-item', 'notes');
    document.elementFromPoint = vi.fn().mockReturnValue(button);
    expect(hitTestDockItem(10, 10)).toBe('notes');
  });

  it('walks up to the button when the point lands on an icon INSIDE it', () => {
    const button = document.createElement('button');
    button.setAttribute('data-nav-item', 'chat');
    const icon = document.createElement('span');
    button.appendChild(icon);
    document.elementFromPoint = vi.fn().mockReturnValue(icon);
    expect(hitTestDockItem(10, 10)).toBe('chat');
  });

  it('returns null when nothing is at that point', () => {
    document.elementFromPoint = vi.fn().mockReturnValue(null);
    expect(hitTestDockItem(10, 10)).toBeNull();
  });

  it('returns null for an element that is not a dock button', () => {
    const div = document.createElement('div');
    document.elementFromPoint = vi.fn().mockReturnValue(div);
    expect(hitTestDockItem(10, 10)).toBeNull();
  });
});

describe('the walkthrough practice target', () => {
  afterEach(() => {
    delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
  });

  it('answers with the practice id, never a dock id', () => {
    const target = document.createElement('div');
    target.setAttribute('data-gesture-practice', '');
    const label = document.createElement('span');
    target.appendChild(label);
    document.elementFromPoint = vi.fn().mockReturnValue(label);
    expect(hitTestDockItem(10, 10)).toBe(PRACTICE_TARGET_ID);
  });
});
