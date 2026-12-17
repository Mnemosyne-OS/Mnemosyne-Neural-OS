// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * keylessModels.test.ts — adding a row to one list must not break the lists that filter it.
 *
 * Mnemosyne Cloud is keyless: the sovereign wallet proves entitlement and the
 * founder's key lives on the gate. Adding the second tier (`mnemo-cloud-deep`)
 * added an id to the catalogue, to isCloudModel and to the provider table — but
 * the "does this need an API key?" check was an equality test against the single
 * old id, so picking the deep tier demanded a key that cannot exist.
 *
 * Nothing threw. The panel just asked for something impossible.
 */
import { describe, it, expect } from 'vitest';
import { isMnemoCloudModel, isCloudModel, isVertexModel, isSelfHostedModel, CLOUD_PROVIDERS } from './models.catalog';

describe('isMnemoCloudModel', () => {
  it('covers every Mnemosyne Cloud tier, not just the first one', () => {
    expect(isMnemoCloudModel('mnemo-cloud')).toBe(true);
    expect(isMnemoCloudModel('mnemo-cloud-deep')).toBe(true);
  });

  it('does not swallow other providers', () => {
    for (const id of ['gpt4o', 'claude', 'deepseek', 'gemini-2.5-pro', 'vertex-pro', '']) {
      expect(isMnemoCloudModel(id)).toBe(false);
    }
  });
});

describe('the keyless models stay keyless', () => {
  /**
   * Mirrors the `neededKeys` rule in ApiSettings: a cloud model needs a key from
   * column 03 unless it is Vertex (shared JSON), Mnemosyne Cloud (keyless), or
   * self-hosted (optional key, entered next to the address it belongs to).
   *
   * A mirror of production logic drifts, and this one had: `isSelfHostedModel`
   * was added to the real guard when the self-hosted route shipped and never
   * here, so the copy stated a rule the app no longer follows — and quietly, as
   * no case in the table exercised it.
   */
  const needsKey = (id: string): boolean =>
    isCloudModel(id) && !isVertexModel(id) && !isMnemoCloudModel(id) && !isSelfHostedModel(id);

  it('never asks for an API key for a Mnemosyne Cloud tier', () => {
    expect(needsKey('mnemo-cloud')).toBe(false);
    expect(needsKey('mnemo-cloud-deep')).toBe(false);
  });

  it('still asks for one where a key is genuinely required', () => {
    for (const id of ['gpt4o', 'claude', 'groq', 'mistral', 'deepseek', 'grok']) {
      expect(needsKey(id)).toBe(true);
      // And each of those really does declare key metadata to collect.
      expect(CLOUD_PROVIDERS[id]).toBeDefined();
    }
  });

  it('leaves Vertex on its shared JSON credential rather than a key field', () => {
    expect(needsKey('vertex-pro')).toBe(false);
    expect(needsKey('vertex-llm')).toBe(false);
  });

  it('never asks column 03 for the self-hosted key, which is optional and lives in its card', () => {
    // Their server usually has no auth at all. A field in the key column would
    // read as required, and the one place the key belongs is beside the address
    // it authenticates.
    expect(isCloudModel('selfhosted')).toBe(true);   // it does go over the network
    expect(needsKey('selfhosted')).toBe(false);      // and it still asks for nothing
  });

  it('recognises both tiers as cloud at all — otherwise the mode inference flips to local', () => {
    expect(isCloudModel('mnemo-cloud')).toBe(true);
    expect(isCloudModel('mnemo-cloud-deep')).toBe(true);
  });
});
