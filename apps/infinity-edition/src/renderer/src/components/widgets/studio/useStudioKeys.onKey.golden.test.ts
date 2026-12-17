// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useStudioKeys' key handler, pinned before it is split (CONVENTIONS §4.3).
 *
 * Every key the board knows (and a few it does not) under every modifier, with
 * handlers that act and handlers that do nothing, from the window and from a
 * text field, with the studio active and not. Per key press: the ordered calls
 * the handler made (isActive included, since it is asked only after the
 * cheaper guards) and whether the press was kept from the rest of the app.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, afterEach } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import { join } from 'node:path';
import { useStudioKeys, type StudioKeysDeps } from './useStudioKeys';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

afterEach(cleanup);

const KEYS = ['Delete', 'Backspace', 'd', 'D', 'a', 'A', 'g', 'G', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ArrowFoo', 'x'];
const MODS: Array<[string, KeyboardEventInit]> = [
  ['none', {}], ['ctrl', { ctrlKey: true }], ['meta', { metaKey: true }], ['shift', { shiftKey: true }],
  ['ctrl+shift', { ctrlKey: true, shiftKey: true }], ['alt', { altKey: true }], ['meta+shift', { metaKey: true, shiftKey: true }],
];

interface Scenario { name: string; answer: boolean; active: boolean; from: 'window' | 'input' | 'editable' }

const SCENARIOS: Scenario[] = [
  { name: 'handlers act, from the window', answer: true, active: true, from: 'window' },
  { name: 'handlers do nothing, from the window', answer: false, active: true, from: 'window' },
  { name: 'studio not active', answer: true, active: false, from: 'window' },
  { name: 'from a text field', answer: true, active: true, from: 'input' },
  { name: 'from an editable block', answer: true, active: true, from: 'editable' },
];

function play(s: Scenario): unknown {
  const calls: unknown[] = [];
  const handler = (name: string) => (...args: unknown[]) => { calls.push([name, ...args]); return s.answer; };
  const deps: StudioKeysDeps = {
    isActive: () => { calls.push(['isActive']); return s.active; },
    onDelete: handler('onDelete'), onDuplicate: handler('onDuplicate'), onNudge: handler('onNudge'),
    onSelectAll: handler('onSelectAll'), onDeselect: handler('onDeselect'), onGroup: handler('onGroup'),
  };
  const hook = renderHook(() => useStudioKeys(deps));
  let target: EventTarget = window;
  if (s.from === 'input') target = document.body.appendChild(document.createElement('input'));
  if (s.from === 'editable') {
    const div = document.createElement('div');
    div.contentEditable = 'true';
    target = document.body.appendChild(div);
  }
  const out: unknown[] = [];
  for (const k of KEYS) {
    for (const [mod, init] of MODS) {
      calls.length = 0;
      const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(e);
      out.push([k, mod, [...calls], e.defaultPrevented]);
    }
  }
  hook.unmount();
  if (target instanceof Element) target.remove();
  // After unmount the listener is gone.
  calls.length = 0;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', cancelable: true }));
  out.push(['after unmount', [...calls]]);
  return out;
}

const GOLDEN = join(__dirname, 'useStudioKeys.onKey.golden.json');

describe('useStudioKeys onKey, pinned (golden)', () => {
  it('every key press calls and keeps exactly what it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
