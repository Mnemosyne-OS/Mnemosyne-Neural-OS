// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * pluginErrors.test.ts — what is specific to the plugins table.
 *
 * Coverage (every code main refuses with has a sentence, in all seven locales)
 * is checked for this subsystem and the others by lib/ipcErrors.test.ts, and the
 * lookup mechanism is tested there too. What lives here is the one rule that is
 * peculiar to plugins: a code whose sentence depends on the act, not the door.
 */
import { describe, it, expect } from 'vitest';
import {
  PLUGIN_ERROR_KEYS, INSTALL_ACTION_KEYS, LAUNCH_ACTION_KEYS,
  explainPluginError,
} from './pluginErrors';

const t = (k: string) => k;
const fallback = (c: string | undefined) => `raw:${c}`;

describe('pluginErrors', () => {
  // Keeping LICENSE_REQUIRED out of the base table is what stops a launch
  // refusal from telling someone they need a license to INSTALL something they
  // already own, and vice versa.
  it('says LICENSE_REQUIRED about the act the caller names, and refuses to guess', () => {
    expect(PLUGIN_ERROR_KEYS.LICENSE_REQUIRED).toBeUndefined();
    expect(explainPluginError('LICENSE_REQUIRED', t, fallback, INSTALL_ACTION_KEYS)).toBe('hub.err.licenseInstall');
    expect(explainPluginError('LICENSE_REQUIRED', t, fallback, LAUNCH_ACTION_KEYS)).toBe('hub.err.licenseLaunch');
    // No act named: better a visible code than the wrong verb.
    expect(explainPluginError('LICENSE_REQUIRED', t, fallback)).toBe('raw:LICENSE_REQUIRED');
  });

  // The user-facing door says the quota as a spent free cartridge, the creator
  // door as a used dev slot. One code, two readers, one table.
  it('lets a door say one code differently without forking the table', () => {
    const overrides = { DEV_LINK_LICENSE_REQUIRED: 'hub.external.errQuota' };
    expect(explainPluginError('DEV_LINK_LICENSE_REQUIRED', t, fallback, overrides)).toBe('hub.external.errQuota');
    expect(explainPluginError('ID_CONFLICT', t, fallback, overrides)).toBe('hub.devlink.errIdConflict');
    expect(explainPluginError('DEV_LINK_LICENSE_REQUIRED', t, fallback)).toBe('hub.devlink.errLicense');
  });
});
