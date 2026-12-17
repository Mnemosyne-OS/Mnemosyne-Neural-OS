// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * dockActiveState.test.ts — whether a dock icon's dot is lit.
 *
 * The case this exists for: a cartridge open on the canvas never lit its icon,
 * because a pinned cartridge's dock id (`plugin-<app>`) is never the id of the
 * widget it opens (`plugin-<app>-<widget>`), and the rail compared them with
 * exact equality.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dockItemIsActive, pluginIdOfDockItem } from './dockActiveState';

const src = (rel: string) => readFileSync(join(__dirname, rel), 'utf-8');

/** The real rule from dockTarget, restated: every chat-family widget id. */
const isChat = (id: string) => id === 'chat' || id.startsWith('chat-');
const open = (widgetIds: string[], pluginIds: string[] = []) => ({ widgetIds, pluginIds });

describe('pluginIdOfDockItem', () => {
  it('reads the cartridge out of a pinned dock id', () => {
    expect(pluginIdOfDockItem('plugin-@mnemosyne-plugins/translator'))
      .toBe('@mnemosyne-plugins/translator');
  });

  it('says nothing for a built-in', () => {
    expect(pluginIdOfDockItem('notes')).toBeNull();
    expect(pluginIdOfDockItem('image-studio')).toBeNull();
  });

  it('says nothing for the bare prefix, rather than an empty app id', () => {
    // An empty id would match an equally empty entry and light a random dot.
    expect(pluginIdOfDockItem('plugin-')).toBeNull();
  });
});

describe('dockItemIsActive', () => {
  it('lights a built-in that is open', () => {
    expect(dockItemIsActive('notes', open(['notes', 'vault']), isChat)).toBe(true);
  });

  it('leaves a built-in that is not open dark', () => {
    expect(dockItemIsActive('todo', open(['notes']), isChat)).toBe(false);
  });

  it('lights a cartridge open on the canvas — the whole point', () => {
    // The widget id it opened under shares nothing but the pluginId.
    expect(dockItemIsActive(
      'plugin-com.acme.crm',
      open(['plugin-com.acme.crm-board'], ['com.acme.crm']),
      isChat,
    )).toBe(true);
  });

  it('leaves a pinned cartridge that is NOT open dark', () => {
    expect(dockItemIsActive(
      'plugin-com.acme.crm',
      open(['notes'], ['com.other.app']),
      isChat,
    )).toBe(false);
  });

  it('does not light app "foo-bar" off the pluginId of app "foo"', () => {
    // What a prefix match on the widget id would get wrong. The pluginId list
    // is compared exactly, so this half stays unambiguous. (The legacy branch
    // below is the half that cannot: it is exact equality on the widget id,
    // and `plugin-foo-bar` is a legal id for both readings. Pre-existing, kept
    // deliberately, not claimed as fixed.)
    expect(dockItemIsActive(
      'plugin-foo-bar',
      open(['plugin-foo-main'], ['foo']),
      isChat,
    )).toBe(false);
  });

  it('still lights a legacy pin whose dock id IS a widget id', () => {
    // These predate `usePinToDock`; answering them only by pluginId would turn a
    // working dot off.
    expect(dockItemIsActive(
      'plugin-foo-main',
      open(['plugin-foo-main'], ['foo']),
      isChat,
    )).toBe(true);
  });

  it('still lights app "foo-bar" when IT is the one open', () => {
    expect(dockItemIsActive(
      'plugin-foo-bar',
      open(['plugin-foo-bar-main'], ['foo-bar']),
      isChat,
    )).toBe(true);
  });

  it('lights the chat icon for any member of the chat family', () => {
    expect(dockItemIsActive('chat', open(['chat-2']), isChat)).toBe(true);
    expect(dockItemIsActive('chat', open(['notes']), isChat)).toBe(false);
  });

  it('lights nothing when the canvas reports nothing open', () => {
    for (const id of ['chat', 'notes', 'plugin-com.acme.crm']) {
      expect(dockItemIsActive(id, open([], []), isChat)).toBe(false);
    }
  });
});

/**
 * The rule above is worth nothing if nobody feeds it. This is the failure this
 * fix exists to undo — the state was retrievable and never retrieved — so the
 * two ends of the wire are pinned as text, the house pattern for a seam that
 * cannot be mounted cheaply (see `dismissEventDrift`, `focusLinkTargets`).
 */
describe('the wiring, not just the rule', () => {
  it('NavBar answers through dockItemIsActive rather than re-deriving the comparison', () => {
    const navbar = src('../NavBar.tsx');
    expect(navbar).toContain("from './nav/dockActiveState'");
    expect(navbar).toContain('dockItemIsActive(');
    // The old inline comparison must be gone, not merely bypassed: left behind,
    // it is the answer a future edit reaches for first.
    expect(navbar).not.toContain('activeWidgets.includes(id)');
  });

  it('SpatialCanvas actually hands the rail the open cartridge ids', () => {
    const canvas = src('../../canvas/SpatialCanvas.tsx');
    expect(canvas).toContain('activePluginIds=');
    // Read off the widget's own field. Parsing them back out of the widget id
    // is the ambiguity dockActiveState exists to avoid.
    expect(canvas).toContain('w.pluginId');
  });
});
