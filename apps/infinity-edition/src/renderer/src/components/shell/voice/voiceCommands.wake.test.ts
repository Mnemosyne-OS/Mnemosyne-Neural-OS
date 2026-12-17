// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The one list of prefixes the router and the wake word's engine share
 * (doc 165 §4): « hé Irina » must wake the engine the router then hears.
 */
import { describe, it, expect } from 'vitest';
import { extractHermesRequest } from './voiceCommands';
import { NAME_PREFIXES } from '../../../../../shared/wake/wakeSettingsModel';

describe('one list of prefixes for the router and the engine', () => {
  it('every prefix the engine listens for opens a request in the router', () => {
    for (const p of NAME_PREFIXES) {
      expect(extractHermesRequest(`${p} Irina, crée une tâche`, 'Irina'), p).toBe('crée une tâche');
    }
  });
});
