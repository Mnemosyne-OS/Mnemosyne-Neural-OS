// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * scenarioAudience.test.ts — « Je rentre des cours » is offered on the board
 * only to someone who ticked « student » at onboarding (Tony, 30/10: « vérifie
 * que c'est uniquement si j'ai coché étudiant »).
 */
import { describe, it, expect } from 'vitest';
import { BACK_FROM_CLASS_ID, scenariosOfferedTo } from './builtinScenarios';

const offered = (ids: string[]) => scenariosOfferedTo(ids).map(s => s.id);

describe('scenariosOfferedTo', () => {
  it('offers « Je rentre des cours » to a student, alone or with other usages', () => {
    expect(offered(['student'])).toContain(BACK_FROM_CLASS_ID);
    expect(offered(['developer', 'creative', 'student'])).toContain(BACK_FROM_CLASS_ID);
  });

  it('offers it to nobody else, nor before the profile is read', () => {
    expect(offered(['developer', 'creative', 'researcher', 'educator', 'personal'])).not.toContain(BACK_FROM_CLASS_ID);
    expect(offered([])).not.toContain(BACK_FROM_CLASS_ID);
  });
});
