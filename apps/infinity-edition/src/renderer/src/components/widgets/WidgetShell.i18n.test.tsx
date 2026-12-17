// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.i18n.test — the three window buttons speak the app's language.
 *
 * 🚨 Their tooltips were English literals in `WidgetShellHeader` — "Minimize",
 * "Restore", "Fullscreen", "Close" — on the title bar of EVERY window in the
 * product, right beside a bug button that was correctly translated through a
 * prop from the shell. Nothing caught it because nothing rendered the header
 * against a locale.
 *
 * Driven at the SHELL, not the header: the header is a pure render and would
 * pass whatever it was handed. The question is whether the shell hands it
 * anything at all.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import { setLang } from '../../i18n/useI18n';

function stubCanvas(w = 1280, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w });
  Object.defineProperty(el, 'clientHeight', { value: h });
  document.body.appendChild(el);
  return { current: el };
}

async function mount() {
  await act(async () => {
    render(
      <WidgetShell
        id="notes"
        title="NOTES"
        initialX={0}
        initialY={0}
        zIndex={1}
        canvasRef={stubCanvas()}
        others={[]}
        onFocus={() => {}}
        onClose={() => {}}
        onDragEnd={() => {}}
        onResizeEnd={() => {}}
        onGuide={() => {}}
      >
        <div>body</div>
      </WidgetShell>,
    );
  });
}

// 🪤 `_lang` is resolved at MODULE EVALUATION, so writing localStorage after
// the import changes nothing — the language has to be SET.
afterEach(() => { cleanup(); document.body.innerHTML = ''; setLang('en'); });

describe('the window buttons', () => {
  beforeEach(() => { localStorage.clear(); });

  it('carry French tooltips on a French install', async () => {
    setLang('fr');
    await mount();
    expect(screen.getByTitle('Replier')).toBeTruthy();
    expect(screen.getByTitle('Plein écran')).toBeTruthy();
    expect(screen.getByTitle('Fermer')).toBeTruthy();
    // ⛔ and none of the English literals that used to be hardcoded.
    expect(screen.queryByTitle('Minimize')).toBeNull();
    expect(screen.queryByTitle('Close')).toBeNull();
  });

  it('flip to the opposite verb once the window is in that state', async () => {
    setLang('fr');
    await mount();
    await act(async () => { fireEvent.click(screen.getByTitle('Replier')); });
    expect(screen.getByTitle('Déplier')).toBeTruthy();
  });

  it('are English on an English install', async () => {
    setLang('en');
    await mount();
    expect(screen.getByTitle('Roll up')).toBeTruthy();
    expect(screen.getByTitle('Close')).toBeTruthy();
  });
});
