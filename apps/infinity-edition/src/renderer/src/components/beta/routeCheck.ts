// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * routeCheck — "does this install actually have an intelligence that answers?"
 *
 * Hiding the quest and declaring "I have my own APIs" are both claims the app
 * should not take on trust: someone who ticks either and then finds a mute app has
 * been let down twice — once by the silence, once by the box that promised it was
 * fine. So both go through this check first.
 *
 * The verification costs NOTHING: `listCloudModels` asks the provider which models
 * it will serve for the stored key — a real round trip that proves the credential,
 * with no tokens spent (no inference, so no credit burnt and no inferMutex taken).
 *
 * The verdicts are deliberately six, not two. A walled endpoint is an UNKNOWN,
 * never a refusal: a provider with no list endpoint (minimax, vertex) and a
 * provider we could not reach both mean "we cannot tell", and rendering either as
 * "you have no API" would invent a failure the user does not have.
 *
 * @module components/beta/routeCheck
 */

export type RouteVerdict =
  /** Nothing configured, or the provider says the key is missing. */
  | { state: 'none' }
  /** A local model is active — sovereign, nothing to verify remotely. */
  | { state: 'local' }
  /** The sponsored Mnemosyne rail — it works, but it is not the user's own key. */
  | { state: 'sponsored' }
  /** The provider answered with its catalogue: the credential is proven good. */
  | { state: 'verified'; provider: string }
  /** A key is stored, but this provider has no catalogue to ask. Unknown, not bad. */
  | { state: 'unverifiable'; provider: string }
  /** We never reached them (offline, DNS, 5xx). Unknown, not bad. */
  | { state: 'unreachable'; provider: string }
  /** The provider rejected the credential. This one IS bad. */
  | { state: 'refused'; provider: string };

/** Shape of the (untyped) model config, narrowed to what this module reads. */
interface ModelConfigShape {
  mode?: string;
  local?: { activeModel?: string };
  cloud?: { provider?: string };
}

type ListResult =
  | { success: true }
  | { success: false; code: 'UNSUPPORTED' | 'NO_KEY' | 'AUTH' | 'HTTP' | 'NETWORK' | 'NO_BASE_URL' };

/**
 * What the saved config alone can settle. Returns a verdict when the answer needs
 * no network, or the provider whose catalogue must be asked.
 */
export function resolveRouteFromConfig(cfg: unknown): RouteVerdict | { ask: string } {
  const c = (cfg ?? {}) as ModelConfigShape;
  if (c.mode === 'local' && c.local?.activeModel) return { state: 'local' };
  const provider = c.cloud?.provider;
  if (!provider) return { state: 'none' };
  if (provider === 'mnemo') return { state: 'sponsored' };
  return { ask: provider };
}

/** Turn a catalogue answer into a verdict, keeping "unknown" out of "bad". */
export function interpretListResult(provider: string, res: ListResult): RouteVerdict {
  if (res.success) return { state: 'verified', provider };
  switch (res.code) {
    case 'NO_KEY':      return { state: 'none' };
    // A self-hosted provider with no address declared is nothing configured, which
    // is the same answer as no key: a field to fill, not a credential to blame.
    case 'NO_BASE_URL': return { state: 'none' };
    case 'AUTH':        return { state: 'refused', provider };
    case 'UNSUPPORTED': return { state: 'unverifiable', provider };
    // HTTP and NETWORK are both "we did not get an answer" — the key is untouched
    // by our failure to reach its owner, so it must not be reported as refused.
    case 'HTTP':
    case 'NETWORK':     return { state: 'unreachable', provider };
  }
}

/**
 * Is there something here that can think? Only an outright absence and an outright
 * refusal are "no" — every flavour of "we could not tell" counts as yes, because
 * blocking a human on OUR ignorance is the worse failure.
 */
export function hasUsableRoute(v: RouteVerdict): boolean {
  return v.state !== 'none' && v.state !== 'refused';
}

/** Run the check. Never throws: an unreadable config is an unknown, not a refusal. */
export async function checkRoute(): Promise<RouteVerdict> {
  let cfg: unknown = null;
  try {
    cfg = await window.mnemo.model.getConfig();
  } catch (err) {
    console.error('[routeCheck] model config unreadable:', err);
    return { state: 'none' };
  }

  const resolved = resolveRouteFromConfig(cfg);
  if ('state' in resolved) return resolved;

  try {
    const res = await window.mnemo.model.listCloudModels(resolved.ask);
    return interpretListResult(resolved.ask, res);
  } catch (err) {
    console.error('[routeCheck] catalogue probe failed:', err);
    return { state: 'unreachable', provider: resolved.ask };
  }
}
