// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * planeMenuTarget.test.ts — the one line that decides whether every widget in
 * the app keeps its own right-click.
 *
 * The plane's menu is new, and the failure it could cause is not subtle: a
 * blacklist that missed one case would open "Add a shortcut…" on top of a text
 * field, an iframe, or a sticker's own menu. So the rule is a whitelist, and this
 * file states both halves — what IS the plane, and that everything else, named or
 * not, is left alone.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { isPlaneTarget } from './planeMenuTarget';

let canvas: HTMLDivElement;

beforeEach(() => {
  canvas = document.createElement('div');
  document.body.appendChild(canvas);
});

afterEach(() => {
  canvas.remove();
});

function child(html: string, into: HTMLElement = canvas): HTMLElement {
  into.insertAdjacentHTML('beforeend', html);
  return into.lastElementChild as HTMLElement;
}

describe('isPlaneTarget — what counts as the plane', () => {
  it('the canvas box itself (the locked canvas has no pan surface)', () => {
    expect(isPlaneTarget(canvas, canvas)).toBe(true);
  });

  it('the pan surface laid over an unlocked canvas', () => {
    const pan = child('<div data-canvas-pan-surface=""></div>');
    expect(isPlaneTarget(pan, canvas)).toBe(true);
  });

  it('the space-held pan surface that covers everything', () => {
    const pan = child('<div data-canvas-space-pan=""></div>');
    expect(isPlaneTarget(pan, canvas)).toBe(true);
  });

  it('something INSIDE a pan surface still counts as the plane', () => {
    const pan = child('<div data-canvas-pan-surface=""><span>x</span></div>');
    expect(isPlaneTarget(pan.querySelector('span'), canvas)).toBe(true);
  });
});

describe('isPlaneTarget — what keeps its own right-click', () => {
  it('🚨 a widget, its content, and a field inside it', () => {
    const widget = child('<div data-widget-id="notes"><textarea></textarea></div>');
    expect(isPlaneTarget(widget, canvas)).toBe(false);
    expect(isPlaneTarget(widget.querySelector('textarea'), canvas)).toBe(false);
  });

  it('an ornament — it has its own menu, with its own entries', () => {
    const orn = child('<div data-ornament-id="sticker-1"><img alt="" /></div>');
    expect(isPlaneTarget(orn, canvas)).toBe(false);
    expect(isPlaneTarget(orn.querySelector('img'), canvas)).toBe(false);
  });

  it('a cartridge iframe', () => {
    expect(isPlaneTarget(child('<iframe title="cartridge"></iframe>'), canvas)).toBe(false);
  });

  it('🚨 an ANONYMOUS element nobody thought about — the whitelist leaves it alone', () => {
    // This is the whole reason it is not a blacklist: a surface added next year
    // keeps its right-click without having to know this handler exists.
    expect(isPlaneTarget(child('<div class="something-invented-later"></div>'), canvas)).toBe(false);
  });

  it('an element outside the canvas entirely (the dock, a title bar)', () => {
    const outside = child('<div></div>', document.body);
    expect(isPlaneTarget(outside, canvas)).toBe(false);
    outside.remove();
  });

  it('a non-element target, and no canvas at all', () => {
    expect(isPlaneTarget(null, canvas)).toBe(false);
    expect(isPlaneTarget(undefined, canvas)).toBe(false);
    expect(isPlaneTarget(document, canvas)).toBe(false);
    // 🚨 With no canvas element, the box-identity half cannot be checked — so it
    // must not fall back to "yes". A pan surface still answers for itself.
    expect(isPlaneTarget(canvas, null)).toBe(false);
    expect(isPlaneTarget(child('<div data-canvas-pan-surface=""></div>'), null)).toBe(true);
  });
});
