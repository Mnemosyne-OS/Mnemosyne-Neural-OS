// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * windowBlankSpot.test.ts — a double-click on a window's empty space frames
 * that window; a double-click on anything with a meaning of its own does not.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { blankWindowSpotId } from './windowBlankSpot';

function mount(): void {
  document.body.innerHTML = `
    <div data-widget-id="settings">
      <div id="header">Settings</div>
      <div data-widget-body="">
        <div id="blank"><div id="inner-blank"></div>
          <p id="text">Couleur d'accent</p>
          <button id="btn"><span id="btn-span"></span></button>
          <div role="slider" id="slider"><div id="thumb"></div></div>
          <svg id="icon"><path id="path"></path></svg>
          <input id="input" />
          <div contenteditable="true" id="editable"><div id="edit-inner"></div></div>
        </div>
      </div>
    </div>
    <div data-widget-body=""><div id="orphan"></div></div>`;
}

const at = (id: string) => document.getElementById(id);

describe('blankWindowSpotId', () => {
  beforeEach(mount);

  it('names the window when the spot is blank body', () => {
    expect(blankWindowSpotId(at('blank'))).toBe('settings');
    expect(blankWindowSpotId(at('inner-blank'))).toBe('settings');
  });

  it('leaves the title bar to its own double-click (roll up)', () => {
    expect(blankWindowSpotId(at('header'))).toBeNull();
  });

  it('leaves text to word selection', () => {
    expect(blankWindowSpotId(at('text'))).toBeNull();
  });

  it('leaves controls, icons and editable areas alone', () => {
    for (const id of ['btn', 'btn-span', 'slider', 'thumb', 'icon', 'path', 'input', 'editable', 'edit-inner']) {
      expect(blankWindowSpotId(at(id)), id).toBeNull();
    }
  });

  it('answers null outside a window or with no target', () => {
    expect(blankWindowSpotId(at('orphan'))).toBeNull();
    expect(blankWindowSpotId(null)).toBeNull();
    expect(blankWindowSpotId(window)).toBeNull();
  });
});
