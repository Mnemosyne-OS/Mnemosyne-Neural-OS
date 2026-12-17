// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The interface's copy of two brain modules (open interface prep, lot 1).
 *
 * The Self-hosted settings card checks an address and a declared context
 * window with the same code as the brain's cloud routes. The published brain
 * is Node bytecode that a browser cannot load, so the interface keeps a copy
 * of these two pure files. The brain stays the source: this fails when the
 * two drift, naming the file to copy again.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const BRAIN = join(__dirname, '..', '..', '..', '..', '..', '..', 'packages', 'brain', 'src', 'models', 'cloud');
const eol = (s: string): string => s.replace(/\r\n/g, '\n');

describe('the interface copy of the self-hosted checks', () => {
  for (const name of ['selfHostedUrl.ts', 'selfHostedWindow.ts']) {
    it(`${name} is the brain's, byte for byte`, () => {
      const brain = eol(readFileSync(join(BRAIN, name), 'utf8'));
      expect(brain.length).toBeGreaterThan(500); // a wrong path read as empty would prove nothing
      expect(eol(readFileSync(join(__dirname, name), 'utf8')), `copy packages/brain/src/models/cloud/${name} here again`).toBe(brain);
    });
  }
  it('the copies import nothing: the interface bundles them', () => {
    for (const name of ['selfHostedUrl.ts', 'selfHostedWindow.ts']) {
      expect(readFileSync(join(__dirname, name), 'utf8')).not.toMatch(/^\s*import\s/m);
    }
  });
});
