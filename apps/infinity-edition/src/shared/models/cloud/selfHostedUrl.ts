// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * models/cloud/selfHostedUrl.ts — what the operator typed, turned into the
 * endpoints that will actually be called.
 *
 * Two of them come out of one address, and they are derived from the SAME base on
 * purpose: `/chat/completions`, where an answer is asked for, and `/models`, what
 * that server says it serves. Derived apart, the Check button could prove a server
 * the answers never reach.
 *
 * This module has NO imports on purpose. It lives under `main/` because that is
 * where the route that uses it lives, and the renderer imports it directly, which
 * is the one thing that keeps the Settings field and the call in agreement: the
 * card shows the exact URL the request will go to, because it asks the same
 * function. Duplicating twenty lines of path handling on the renderer side would
 * produce a field that reassures the user about an endpoint nobody calls.
 *
 * Nothing here reaches the network. It is string work, and it is tested as such.
 *
 * @module models/cloud/selfHostedUrl
 */

/** Why a configured base URL cannot be turned into an endpoint. One reason per fix. */
export type SelfHostedUrlProblem =
  /** Nothing configured at all. */
  | 'MISSING'
  /** Not a URL we could parse, e.g. a bare host with no scheme. */
  | 'MALFORMED'
  /** Parsed, but not http(s): a model server cannot live behind `file:` or `data:`. */
  | 'BAD_SCHEME';

export type SelfHostedUrlResult =
  | { ok: true; url: string }
  | { ok: false; problem: SelfHostedUrlProblem };

/** The path every OpenAI-compatible server answers chat on. */
const CHAT_PATH = 'chat/completions';

/**
 * The prefix both endpoints hang off, e.g. `/v1` or `/api/openai`.
 *
 * Three shapes are accepted, because all three are what people paste out of their
 * own deployment notes:
 *
 *   http://10.0.0.12:8000                       → /v1
 *   http://10.0.0.12:8000/v1                    → /v1
 *   http://10.0.0.12:8000/v1/chat/completions   → /v1
 *
 * The `/v1` is only ADDED when there is no path at all, because that is the one
 * case where nothing was said. A path that WAS typed is respected as typed: a
 * gateway serving at `/api/openai` must not have a `/v1` invented under it.
 *
 * A query string survives (Azure-style gateways carry `api-version` in one); a
 * fragment does not, since it never reaches a server.
 *
 * `http://` is allowed on purpose. An internal vLLM is almost always plain HTTP on
 * a private address, and the model layer's fetch has no protocol restriction
 * (unlike the cartridge `hostFetch`, which is HTTPS-only). Every OTHER scheme is
 * refused: `file:` and `data:` are not model servers.
 */
function resolveBase(baseUrl?: string):
  | { ok: true; origin: string; prefix: string; search: string }
  | { ok: false; problem: SelfHostedUrlProblem } {
  const raw = (baseUrl ?? '').trim();
  if (!raw) return { ok: false, problem: 'MISSING' };

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    // A missing scheme is the common typo ("10.0.0.12:8000"), and it is NOT
    // guessed: picking http:// for someone would silently downgrade a server they
    // meant to reach over TLS. The message names the half that is missing.
    return { ok: false, problem: 'MALFORMED' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, problem: 'BAD_SCHEME' };
  }

  // `new URL('http://host:8000')` yields a pathname of '/', which is "nothing said".
  const path = parsed.pathname.replace(/\/+$/, '');
  const prefix = path.endsWith(`/${CHAT_PATH}`)
    ? path.slice(0, -(CHAT_PATH.length + 1))
    : path === ''
      ? '/v1'
      : path;

  return { ok: true, origin: parsed.origin, prefix, search: parsed.search };
}

/**
 * Where an answer is asked for: the chat endpoint under the address the human
 * declared in Settings, the only place it comes from. A missing scheme or a
 * malformed address is REFUSED with its own reason, never guessed — the card
 * shows the URL this function builds, so a guess would be shown as a fact.
 */
export function resolveSelfHostedUrl(baseUrl?: string): SelfHostedUrlResult {
  const base = resolveBase(baseUrl);
  if (!base.ok) return base;
  return { ok: true, url: `${base.origin}${base.prefix}/${CHAT_PATH}${base.search}` };
}

/**
 * Where that same server says what it serves.
 *
 * Read by the Check button in Settings and by the beta route check. It is the
 * OPERATOR'S server answering: the trap this whole feature exists to avoid is a
 * model name we invented, and a name their own server returns is the opposite of
 * that. Not every deployment serves it, which is why a 404 here says "no list",
 * never "your server is wrong".
 */
export function resolveSelfHostedModelsUrl(baseUrl?: string): SelfHostedUrlResult {
  const base = resolveBase(baseUrl);
  if (!base.ok) return base;
  return { ok: true, url: `${base.origin}${base.prefix}/models${base.search}` };
}
