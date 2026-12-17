// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * An agent's plan, read against what the wizard offers (doc 155 lot 2):
 * unknown values are dropped AND listed, never coerced.
 */
import { describe, it, expect } from 'vitest';
import { isWizardModelId, planForWizard } from './agentPlan';

describe('planForWizard', () => {
  it('maps the plan onto the fields the wizard screens read', () => {
    const r = planForWizard({
      userName: 'Tony', aiName: 'Irina', language: 'fr', identity: ['developer'],
      folders: ['/c'], repos: ['https://github.com/a/b'], llm: 'mnemo-cloud', voice: true, spines: ['SESSION'],
    });
    expect(r.patch).toEqual({
      userName: 'Tony', aiName: 'Irina', identity: ['developer'], workspaceFolders: ['/c'],
      workspaceRepos: ['https://github.com/a/b'], llmModel: 'mnemo-cloud', voiceEnabled: true,
      spinePreferences: { primary: ['SESSION'], custom: [] },
    });
    expect(r.language).toBe('fr');
    expect(r.dropped).toEqual([]);
  });

  it('unknown profile, model and category are dropped and listed with their reason', () => {
    const r = planForWizard({ identity: ['developer', 'astronaut'], llm: 'gpt-9-ultra', spines: ['SESSION', 'NOPE'] });
    expect(r.patch.identity).toEqual(['developer']);
    expect(r.patch.llmModel).toBeUndefined();
    expect(r.patch.spinePreferences?.primary).toEqual(['SESSION']);
    expect(r.dropped).toEqual([
      { field: 'identity', value: 'astronaut', reason: 'unknownProfile' },
      { field: 'llm', value: 'gpt-9-ultra', reason: 'unknownModel' },
      { field: 'spines', value: 'NOPE', reason: 'unknownCategory' },
    ]);
  });

  it('the enterprise track offers departments, not personas', () => {
    expect(planForWizard({ identity: ['engineering', 'developer'] }, true).patch.identity).toEqual(['engineering']);
    expect(planForWizard({ identity: ['engineering'] }, false).dropped).toHaveLength(1);
  });

  it('a voice set to false is a choice, kept as false', () => {
    expect(planForWizard({ voice: false }).patch.voiceEnabled).toBe(false);
    expect(planForWizard({}).patch).toEqual({});
  });

  it('an embedding id is never a chat model', () => {
    expect(isWizardModelId('jina-cloud')).toBe(false);
    expect(isWizardModelId('mnemo-cloud')).toBe(true);
    expect(isWizardModelId('qwen35-2b-q4')).toBe(true);
  });
});
