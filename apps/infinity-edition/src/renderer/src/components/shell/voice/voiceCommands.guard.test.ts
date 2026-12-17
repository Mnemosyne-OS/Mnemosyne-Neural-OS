// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { interpretVoice } from './voiceCommands';

const WIDGETS = [{ id: 'notes', label: 'Notes' }];

describe('Sentinel by voice (doc 152 §9)', () => {
  it('arms on « active / arme » + its name, in three languages', () => {
    for (const said of ['active la garde', 'arme sentinel', 'arm the guard', 'activa la guardia']) {
      expect(interpretVoice(said, WIDGETS)).toMatchObject({ kind: 'action', id: 'cmd.guardArm' });
    }
  });

  it('« désactive » is never read as « active »', () => {
    for (const said of ['désactive la garde', 'désarme sentinel', 'disarm the guard', 'desactiva la guardia']) {
      expect(interpretVoice(said, WIDGETS)).toMatchObject({ kind: 'action', id: 'cmd.guardDisarm' });
    }
  });

  it('the name alone, or the verb alone, does nothing', () => {
    expect(interpretVoice('active les notifications', WIDGETS)).not.toMatchObject({ id: 'cmd.guardArm' });
    expect(interpretVoice('parle-moi de sentinel', WIDGETS)).not.toMatchObject({ id: 'cmd.guardArm' });
  });
});
