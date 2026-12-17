// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbAttachStore: the canvas frees the orb with a LITERAL (importing the store
 * would pull it into the boot graph), so the two spellings are pinned here.
 * Nothing mounts SpatialCanvas in a test, so its line is read as text.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { attachOrb, detachOrb, orbAttachment, ORB_RELEASE_APP_EVENT } from './orbAttachStore';

const canvasSource = readFileSync(join(__dirname, '../../canvas/SpatialCanvas.tsx'), 'utf8');

afterEach(() => detachOrb());

describe('orbAttachStore', () => {
  it('the rail’s button sends the event the store listens to, spelled the same', () => {
    const caseLine = canvasSource.split('\n').find((l) => l.includes("case 'cmd.orb':")) ?? '';
    expect(caseLine).toContain(`new CustomEvent('${ORB_RELEASE_APP_EVENT}')`);
  });

  it('the canvas answers a summon with « summoned » in the same dispatch', () => {
    expect(canvasSource).toMatch(/if \(d\) d\.outcome = 'summoned';/);
  });

  it('a blank id attaches nothing; a blank name falls back to the id', () => {
    attachOrb('   ', 'x');
    expect(orbAttachment()).toBeNull();
    attachOrb('@x/app', '  ');
    expect(orbAttachment()).toEqual({ appId: '@x/app', name: '@x/app' });
  });

  it('the release event frees her', () => {
    attachOrb('@x/app', 'App');
    window.dispatchEvent(new CustomEvent(ORB_RELEASE_APP_EVENT));
    expect(orbAttachment()).toBeNull();
  });
});
