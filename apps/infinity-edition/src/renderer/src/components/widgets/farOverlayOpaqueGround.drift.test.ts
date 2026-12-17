// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * A far view drawn OVER a body that stays mounted and painted (the Recorder
 * over its session list) needs an opaque ground. In Glass, --bg-panel
 * inside a window is rescoped to a 4% wash (globals.css), so a layer painted
 * with it let the live content read straight through the far face. The ground
 * is --widget-panel-solid, resolved on <html> and opaque in every theme.
 *
 * jsdom resolves no theme variables, so this reads the sources.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = __dirname;
const read = (rel: string) => readFileSync(join(here, rel), 'utf8');

describe('far layers over a mounted body have an opaque ground', () => {
  // Hermes and the Translator (2026-11-12): instead of an opaque ground, the
  // live frame is not painted under the far view, so the far face is glass
  // like the rest of the window and nothing reads through it.
  it('the cartridge frame is at opacity 0 under a host far view', () => {
    const src = read('PluginWidget.tsx');
    // `!isLoaded ||` also keeps a loading frame transparent (laid out, never display:none).
    expect(src).toContain('opacity: !isLoaded || (hostFarView && far && (pluginId === MNEMO_HERMES_PLUGIN_ID || pluginId === TRANSLATOR_PLUGIN_ID)) ? 0 : 1');
  });

  for (const id of ['hermes-far-layer', 'translator-far-layer']) {
    it(`the ${id} paints no ground of its own`, () => {
      const src = read('PluginWidget.tsx');
      const layer = src.match(new RegExp(`data-testid="${id}"[^>]*>`));
      expect(layer, `${id} not found`).not.toBeNull();
      expect(layer![0]).not.toContain('background');
    });
  }

  it('the Review far face never grounds on --bg-panel (doc 196 §22)', () => {
    const rule = read('review/review.css').match(/\.rv-far \{[^}]*\}/)?.[0];
    expect(rule, '.rv-far not found').toBeDefined();
    expect(rule).not.toContain('--bg-panel');
    expect(rule).toContain('var(--widget-panel-solid)');
  });

  // The map keeps its last frame painted under its far view (doc 59 §6.14),
  // and --bg-void is rescoped inside a window too (a 22 % wash in Glass).
  it('the Neural Map far face grounds on --widget-panel-solid, never on a rescoped ground', () => {
    const layer = read('../neural/NeuralFar.tsx').match(/const LAYER: CSSProperties = \{[^}]*\}/)?.[0];
    expect(layer, 'LAYER not found').toBeDefined();
    expect(layer).toContain("background: 'var(--widget-panel-solid)'");
    expect(layer).not.toMatch(/--bg-void|--bg-panel/);
  });

  it('the Recorder far face never grounds on --bg-panel', () => {
    const css = read('recorder/recorderCss.ts');
    const rules = css.match(/\.rec-far(\[data-state="recording"\])? \{[^}]*\}/g) ?? [];
    expect(rules.length).toBe(2);
    for (const rule of rules) {
      expect(rule).not.toContain('--bg-panel');
      expect(rule).toContain('var(--widget-panel-solid)');
    }
  });
});

describe('surfaces raised inside a window paint the raised ground (2026-11-06)', () => {
  it('OPAQUE_PANEL_BG reads --widget-raised-bg, never the rescoped --bg-panel', () => {
    const src = read('widgetShellStyles.ts');
    const value = src.match(/export const OPAQUE_PANEL_BG = '([^']+)'/);
    expect(value, 'OPAQUE_PANEL_BG not found').not.toBeNull();
    expect(value![1]).toBe('var(--widget-raised-bg)');
  });

  // Overlay pages laid over a window's own content without a dialog role,
  // so the glass dialog rule never reaches them.
  for (const file of ['mnemohub/DevDashboard.tsx', 'mnemohub/HelpPanel.tsx', 'mnemohub/SubmitAppForm.tsx', 'mnemohub/ExternalCartridgeModal.tsx', 'TranslatorWidget.tsx', '../vault/VaultPanel.tsx']) {
    it(`${file} grounds its overlay on OPAQUE_PANEL_BG`, () => {
      const src = read(file);
      expect(src).toMatch(/background:\s*(dense \? )?OPAQUE_PANEL_BG/);
    });
  }
});
