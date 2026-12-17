// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The wallet's overlays are drawn over the wallet itself. In the glass theme
 * `--bg-panel` is a 4 % wash inside a window, and only a raised surface with
 * a dialog role gets the opaque grounds back (styles/globals.css, the
 * `[role="dialog"]` rules under `.mnemo-widget-panel`; a nested blur cannot
 * see the window's content). Without the role the wallet read straight
 * through the form: on a fresh macOS install (2026-11-05) the licence request
 * and the call-cost lines were printed on top of each other, then the credit
 * request over the wallet on Windows.
 *
 * Read from the source: every overlay of this folder that covers the wallet
 * (`position: 'absolute'` + `inset: 0`) must carry `role="dialog"`.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = __dirname;
const overlays = readdirSync(DIR)
  .filter((f) => f.endsWith('.tsx') && !f.includes('.test.'))
  .filter((f) => /position:\s*'absolute',\s*inset:\s*0/.test(readFileSync(join(DIR, f), 'utf8').replace(/\s+/g, ' ')));

describe('wallet overlays in the glass theme', () => {
  it('finds the overlays it guards', () => {
    expect(overlays).toEqual(expect.arrayContaining([
      'AddCreditModal.tsx', 'CreditRequestModal.tsx', 'ExportKeyModal.tsx', 'LicenseRequestModal.tsx', 'PrivacyModal.tsx',
    ]));
  });

  it.each(overlays)('%s carries role="dialog", so the glass theme gives it an opaque ground', (f) => {
    expect(readFileSync(join(DIR, f), 'utf8')).toMatch(/role="dialog"/);
  });
});
