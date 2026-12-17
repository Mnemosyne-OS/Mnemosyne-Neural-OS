// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * enterpriseHandoverModel.test.ts — the four claims, and every way they could be
 * fabricated.
 *
 * Each assertion here corresponds to a sentence somebody will repeat in a
 * procurement meeting. The dangerous direction is always the same: a read that
 * failed rendering as the strongest claim on the screen.
 */
import { describe, it, expect } from 'vitest';
import { readHandoverFacts, corpusStaysHome, sealIsWorthless } from './enterpriseHandoverModel';

const LOCAL_CFG = { dualEmbedding: { primary: { provider: 'local-transformers' } } };
const VERTEX_CFG = { dualEmbedding: { primary: { provider: 'vertex' } } };

describe('the corpus row', () => {
  it('says it stays when the embedder runs here', () => {
    const f = readHandoverFacts(LOCAL_CFG, 'selfhosted', null);
    expect(f.corpus.destination).toBe('stays');
    expect(corpusStaysHome(f)).toBe(true);
  });

  // Same identity main uses (embeddingIsLocal): an Ollama embedder runs here too.
  it('keeps an ollama-embed corpus home, as main does', () => {
    const f = readHandoverFacts({ dualEmbedding: { primary: { provider: 'ollama-embed' } } }, 'selfhosted', null);
    expect(f.corpus.destination).toBe('stays');
    expect(corpusStaysHome(f)).toBe(true);
  });

  it('says it leaves when the embedder is a vendor, in the same calm voice', () => {
    // Chosen on purpose two screens earlier. The screen reports the install, it
    // does not defend it.
    const f = readHandoverFacts(VERTEX_CFG, 'selfhosted', null);
    expect(f.corpus.destination).toBe('vendor');
    expect(f.corpus.provider).toBe('vertex');
    expect(corpusStaysHome(f)).toBe(false);
  });

  it('is UNKNOWN when the configuration could not be read, never local', () => {
    // 🚨 The one that matters. A failed bridge call producing a green "never
    // leaves this machine" would be the app inventing the guarantee it is bought
    // for.
    const f = readHandoverFacts(null, 'selfhosted', null);
    expect(f.corpus.destination).toBe('unknown');
    expect(corpusStaysHome(f)).toBe(false);
  });

  it('is UNKNOWN when the config arrived without an embedder block', () => {
    const f = readHandoverFacts({ llmModel: 'selfhosted' }, 'selfhosted', null);
    expect(f.corpus.destination).toBe('unknown');
  });
});

describe('the answer row', () => {
  it('separates their own server from a vendor', () => {
    // Merging the two would make this screen say the opposite of what the
    // deployment does: a machine inside their perimeter is the whole product.
    expect(readHandoverFacts(LOCAL_CFG, 'selfhosted', null).answer.destination).toBe('their-server');
    expect(readHandoverFacts(LOCAL_CFG, 'gpt4o', null).answer.destination).toBe('vendor');
  });

  it('counts the sponsored rail as a vendor', () => {
    expect(readHandoverFacts(LOCAL_CFG, 'mnemo-cloud', null).answer.destination).toBe('vendor');
  });

  it('says it stays for a local model', () => {
    expect(readHandoverFacts(LOCAL_CFG, 'llama3-8b-q4', null).answer.destination).toBe('stays');
  });

  it('is unknown when no route was chosen', () => {
    expect(readHandoverFacts(LOCAL_CFG, undefined, null).answer.destination).toBe('unknown');
  });

  it('prefers the route just chosen over the one in the file', () => {
    // The file is written at different moments by different steps and, for the
    // sponsored rail and a local GGUF, not at this point at all. Reading it
    // first would report a default nobody picked as if it were the decision.
    const cfg = { ...LOCAL_CFG, llmModel: 'gpt4o' };
    expect(readHandoverFacts(cfg, 'llama3-8b-q4', null).answer.destination).toBe('stays');
  });

  it('shows the endpoint that will actually be dialled', () => {
    const cfg = { ...LOCAL_CFG, cloud: { baseUrl: 'http://10.0.0.12:8000' } };
    expect(readHandoverFacts(cfg, 'selfhosted', null).answer.endpoint)
      .toBe('http://10.0.0.12:8000/v1/chat/completions');
  });

  it('shows no endpoint at all rather than a guess, when the address is unusable', () => {
    const cfg = { ...LOCAL_CFG, cloud: { baseUrl: '10.0.0.12:8000' } }; // no scheme
    expect(readHandoverFacts(cfg, 'selfhosted', null).answer.endpoint).toBeNull();
  });

  it('never shows an endpoint for a route that is not theirs', () => {
    const cfg = { ...LOCAL_CFG, cloud: { baseUrl: 'http://10.0.0.12:8000' } };
    expect(readHandoverFacts(cfg, 'gpt4o', null).answer.endpoint).toBeNull();
  });
});

describe('the encryption row', () => {
  const enc = (data: Record<string, unknown>) => ({ success: true, data });

  it('reads armed as armed', () => {
    expect(readHandoverFacts(LOCAL_CFG, 'selfhosted', enc({ armed: true })).encryption.armed).toBe(true);
  });

  it('separates "not armed" from "nobody looked"', () => {
    // 🎭 They lead to different next steps, and only one of them is an
    // accusation about the state of this machine.
    expect(readHandoverFacts(LOCAL_CFG, 'selfhosted', enc({ armed: false })).encryption.armed).toBe(false);
    expect(readHandoverFacts(LOCAL_CFG, 'selfhosted', null).encryption.armed).toBeNull();
  });

  it('treats a failed status call as unread, not as unarmed', () => {
    const failed = { success: false, error: 'BOOM' };
    expect(readHandoverFacts(LOCAL_CFG, 'selfhosted', failed).encryption.armed).toBeNull();
  });

  it('warns only about a seal that was MEASURED to be worthless', () => {
    // Linux with no keyring seals with a public key while isEncryptionAvailable()
    // answers true. `unknown` is a machine nobody read, and warning about it is
    // an accusation.
    expect(sealIsWorthless(readHandoverFacts(LOCAL_CFG, 'selfhosted', enc({ armed: false, osKeystoreSeal: 'plaintext' })))).toBe(true);
    expect(sealIsWorthless(readHandoverFacts(LOCAL_CFG, 'selfhosted', enc({ armed: false, osKeystoreSeal: 'unknown' })))).toBe(false);
    expect(sealIsWorthless(readHandoverFacts(LOCAL_CFG, 'selfhosted', enc({ armed: false, osKeystoreSeal: 'sealed' })))).toBe(false);
    expect(sealIsWorthless(readHandoverFacts(LOCAL_CFG, 'selfhosted', null))).toBe(false);
  });
});

describe('retrieval', () => {
  it('is stated as structural, whatever else was configured', () => {
    // It runs against the local index in every configuration this wizard can
    // produce. That is the row the unplugged-cable demonstration rests on.
    expect(readHandoverFacts(VERTEX_CFG, 'gpt4o', null).retrieval.destination).toBe('stays');
  });
});
