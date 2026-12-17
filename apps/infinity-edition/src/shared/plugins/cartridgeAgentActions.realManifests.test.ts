// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Every cartridge under apps/ that declares agent actions passes the host's own check.
 *
 * Field 2026-12-07: MascotStudio 0.2 shipped a `list` param without maxItems. Its own tests
 * were green (they check its manifest against its code, not against the host), and the app
 * answered every agent call with BAD_DECLARATION. This reads the real files.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { agentActionsFromManifest } from './cartridgeAgentActions';

const APPS_DIR = path.resolve(__dirname, '../../../..');

function manifestsWithActions(): Array<{ dir: string; manifest: Record<string, unknown> }> {
  const out: Array<{ dir: string; manifest: Record<string, unknown> }> = [];
  for (const dir of fs.readdirSync(APPS_DIR)) {
    const file = path.join(APPS_DIR, dir, 'mnemo-plugin.json');
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    if (manifest.agentActions !== undefined) out.push({ dir, manifest });
  }
  return out;
}

describe('agent actions declared by the cartridges in apps/', () => {
  const found = manifestsWithActions();

  it('finds the cartridges (the folder is read, not empty)', () => {
    expect(found.map((f) => f.dir)).toContain('mascot-studio');
  });

  it.each(found.map((f) => [f.dir, f.manifest] as const))('%s: the host accepts its declaration', (_dir, manifest) => {
    const checked = agentActionsFromManifest(manifest);
    expect(checked.ok ? 'ok' : checked.error).toBe('ok');
  });
});
