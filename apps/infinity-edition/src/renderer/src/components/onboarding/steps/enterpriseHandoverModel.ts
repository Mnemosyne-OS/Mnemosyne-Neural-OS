// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * enterpriseHandoverModel — turning the install that was just described into the
 * four sentences a compliance officer asks for, and refusing to answer the ones
 * nobody measured.
 *
 * Doc 97 §3 gives the shape and the discipline: three properties, in the order
 * they get asked, and ⛔ never the sentence "nothing leaves", which stops being
 * true the moment an answer is generated anywhere but this machine. The honest
 * form is *your corpus never leaves; what leaves is these N passages, which you
 * can read, and only if you say yes*.
 *
 * Why this is a pure function and not a `useEffect` inside the screen: every
 * value here is a claim someone will repeat in a procurement meeting. A claim
 * that can only be exercised by mounting a React tree in jsdom is a claim nobody
 * tests the edges of, and the edges are the whole point:
 *
 *  - 🎭 An unread configuration is `unknown`, never "local". Rendering a green
 *    "stays on this machine" because a bridge call failed would be the app
 *    inventing the one guarantee it is being bought for.
 *  - 🎭 `armed: null` is "nobody looked", which is not "not armed". They lead to
 *    different next steps and only one of them is an accusation.
 *  - ⚖️ A corpus embedded through a vendor is reported as leaving, plainly, even
 *    though the person chose it on purpose two screens ago. The screen reports
 *    the install, it does not defend it.
 *
 * @module onboarding/steps/enterpriseHandoverModel
 */
import { isCloudModel } from '../../settings/api/models.catalog';
import { resolveSelfHostedUrl } from '../../../../../shared/models/cloud/selfHostedUrl';

/**
 * Where the data in one row of the screen goes.
 *
 * `their-server` is deliberately its own value rather than a flavour of
 * `vendor`: a machine inside the customer's own perimeter is the entire product,
 * and merging it with "a company we pay" would make the screen say the opposite
 * of what the deployment does.
 */
export type Destination = 'stays' | 'their-server' | 'vendor' | 'unknown';

/** The four lines of the closing screen, each with where it goes or `unknown`. */
export interface HandoverFacts {
  /** The documents themselves, which is what the embedder decides. */
  corpus: { destination: Destination; provider: string | null };
  /** Ranking. Structural: it runs against the local index whatever else is set. */
  retrieval: { destination: 'stays' };
  /** The generated answer, which is the only thing that can leave on purpose. */
  answer: { destination: Destination; route: string | null; endpoint: string | null };
  /** `armed: null` = the status was never read. Not the same as false. */
  encryption: {
    armed: boolean | null;
    seal: 'sealed' | 'plaintext' | 'unknown' | 'unavailable' | null;
  };
}

/**
 * The provider strings the embed engine counts as running on this machine. A
 * mirror of `embeddingIsLocal` in main/models/modelConfig.ts — the renderer
 * cannot import it. With `local-transformers` alone, an `ollama-embed` install
 * was told its documents were sent to a cloud vendor, the reverse of the truth
 * (doc 97, verification pass of 2026-09-30).
 */
const LOCAL_EMBED_PROVIDERS: ReadonlySet<string> = new Set(['local-transformers', 'ollama-embed']);

interface ConfigShape {
  dualEmbedding?: { primary?: { provider?: string } };
  cloud?: { baseUrl?: string };
  llmModel?: string;
}

interface EncStatusShape {
  success?: boolean;
  data?: { armed?: boolean; osKeystoreSeal?: 'sealed' | 'plaintext' | 'unknown' | 'unavailable' };
}

/**
 * @param cfg        what `model.getConfig()` answered, or null if it did not
 * @param llmModel   the route the wizard just declared; the config may not carry
 *                   it yet, because only the self-hosted and BYOK paths write one
 *                   before the profile is finalised
 * @param encStatus  what `vaultEncryption.status()` answered, or null
 */
export function readHandoverFacts(
  cfg: unknown,
  llmModel: string | undefined,
  encStatus: unknown,
): HandoverFacts {
  const c = (cfg ?? null) as ConfigShape | null;
  const provider = c?.dualEmbedding?.primary?.provider ?? null;

  const corpusDestination: Destination =
    provider === null ? 'unknown'
      : LOCAL_EMBED_PROVIDERS.has(provider) ? 'stays'
        : 'vendor';

  // The route the wizard just chose wins over the file: the file is written at
  // different moments by different steps, and for the sponsored rail and a local
  // GGUF it is not written at this point at all. Reading it first would report a
  // default nobody picked as though it were the decision.
  const route = llmModel ?? c?.llmModel ?? null;
  const answerDestination: Destination =
    route === null ? 'unknown'
      : route === 'selfhosted' ? 'their-server'
        : route === 'mnemo-cloud' ? 'vendor'
          : isCloudModel(route) ? 'vendor'
            : 'stays';

  // Only ever shown for the self-hosted route, and computed by the SAME function
  // the route calls, so the address on this screen cannot drift from the address
  // that gets dialled.
  const declared = c?.cloud?.baseUrl?.trim();
  const resolved = answerDestination === 'their-server' && declared
    ? resolveSelfHostedUrl(declared)
    : null;
  const endpoint = resolved?.ok === true ? resolved.url : null;

  const enc = (encStatus ?? null) as EncStatusShape | null;
  const encData = enc?.success === true ? enc.data : undefined;

  return {
    corpus: { destination: corpusDestination, provider },
    retrieval: { destination: 'stays' },
    answer: { destination: answerDestination, route, endpoint },
    encryption: {
      armed: typeof encData?.armed === 'boolean' ? encData.armed : null,
      seal: encData?.osKeystoreSeal ?? null,
    },
  };
}

/**
 * True when the closing sentence may claim the corpus stays put.
 *
 * 🚨 It requires BOTH halves to be *measured*: an unknown embedder is not a
 * local one. This is the guard that stops a failed bridge call from producing
 * the strongest claim on the screen.
 */
export function corpusStaysHome(facts: HandoverFacts): boolean {
  return facts.corpus.destination === 'stays';
}

/**
 * True when the seal this machine would use is worth less than the word
 * "encrypted" suggests: Linux with no keyring seals with a key that is public,
 * while `isEncryptionAvailable()` answers true (doc 97 §7).
 *
 * ⚠️ `unknown` is NOT included. Nobody read the backend, and warning about a
 * machine nobody measured is an accusation.
 */
export function sealIsWorthless(facts: HandoverFacts): boolean {
  return facts.encryption.seal === 'plaintext';
}
