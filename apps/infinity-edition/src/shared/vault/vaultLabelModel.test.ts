// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * vaultLabelModel.test.ts — the naming rule imports nothing, because the
 * renderer bundles it (vaultTypes.ts re-exports it). One `node:fs` or one
 * `electron` import here and the renderer bundle drags main-process code in.
 * Same guard as selfHostedUrl.test.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appNamesFrom } from './vaultLabelModel';

describe('vaultLabelModel imports nothing, because the renderer bundles it', () => {
  const source = (): string => readFileSync(join(__dirname, 'vaultLabelModel.ts'), 'utf8');

  it('has no import statement at all', () => {
    const imports = [...source().matchAll(/^\s*import\s.+$/gm)].map(m => m[0].trim());
    expect(imports, `vaultLabelModel.ts must stay dependency-free: ${imports.join(' | ')}`).toEqual([]);
  });

  it('uses no Node global either', () => {
    const src = source();
    expect(/\bprocess\./.test(src)).toBe(false);
    expect(/\brequire\(/.test(src)).toBe(false);
    expect(src.includes('__dirname')).toBe(false);
  });
});

describe('appNamesFrom', () => {
  it('keeps the trimmed declared name, and leaves out an app that declares none', () => {
    expect(appNamesFrom([
      { id: '@mnemosyne-plugins/mnemo-archipel', manifest: { displayName: " L'Archipel CRM " } },
      { id: '@mnemosyne-plugins/nameless', manifest: {} },
      { id: '@mnemosyne-plugins/blank', manifest: { displayName: '  ' } },
    ])).toEqual({ '@mnemosyne-plugins/mnemo-archipel': "L'Archipel CRM" });
    expect(appNamesFrom(null)).toEqual({});
  });
});
