// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * studioErrors — how the studio names what went wrong, and where it says so.
 *
 * None of this is a component: two lookup tables, the rule that joins them, and
 * the one line that puts a failure where it can actually be read. It sat beside
 * the render, which also made the widget a module exporting a component AND
 * values — the shape React Fast Refresh cannot reload (doc 92 §10.8).
 *
 * @module studio/studioErrors
 */
import type { BoardRoute } from './studioBoardStore';

/**
 * Writes one line into the APP journal, not just this window's console.
 *
 * The studio's failures are diagnosed from `logs/main-<date>.log`; a warning
 * that only exists in DevTools is a warning nobody reads.
 */
export function note(text: string): void {
  try {
    window.mnemo?.logs?.note?.(text);
  } catch (err) {
    // Telemetry must never break what it describes; a failed note is a debug line.
    console.info('[STUDIO] journal note not written:', err);
  }
}

/** How the studio names the host's refusals. Anything else shows verbatim. */
const ERROR_KEY: Record<string, string> = {
  NO_API_KEY: 'imageStudio.errNoKey',
  NO_IMAGE_MODEL: 'imageStudio.errNoModel',
  NO_IMAGE_RETURNED: 'imageStudio.errNoImage',
  EMPTY_PROMPT: 'imageStudio.errEmpty',
  NO_IMAGE_TARGET: 'theia.gallery.noTarget',
  KEEP_FAILED: 'imageStudio.errKeepFailed',
  THEIA_ENGINE_REQUIRED: 'imageStudio.errNoEngine',
  // Installed, and the OS refuses to launch it — a different next step from
  // "install the engine", and the detail after the code names the executable
  // Windows blocked (main/models/spawnFailure.ts).
  SPAWN_BLOCKED: 'theia.spawnBlocked',
  ALREADY_RUNNING: 'imageStudio.errBusy',
  NO_SUBJECT: 'imageStudio.errNoSubject',
  NO_SERVICE_ACCOUNT: 'imageStudio.errNoServiceAccount',
  // There is no "unlock" in Settings: the wallet is restored from the Wallet
  // widget, which is the sentence the Hub already uses.
  WALLET_LOCKED: 'hub.err.walletLocked',
  CREDITS_WALLET_LOCKED: 'hub.err.walletLocked',
  LOCAL_ENGINE_NOT_INSTALLED: 'imageStudio.errNoLocalEngine',
  NO_LOCAL_MODEL: 'imageStudio.errNoLocalModel',
  ROUTE_TAKES_NO_IMAGE: 'imageStudio.errRouteTakesNoImage',
  MODEL_IS_GATED: 'imageStudio.errModelGated',
  // The gate, told apart (doc 90). 🚨 Three codes and not one, because the next
  // step differs every time: connect an account, replace a refused token, or go
  // accept the licence on the vendor's page with the token you already have.
  // Merged into "access denied", two of the three people are sent to do the one
  // thing that cannot help them.
  HF_TOKEN_REQUIRED: 'imageStudio.errHfTokenRequired',
  HF_TOKEN_REJECTED: 'imageStudio.errHfTokenRejected',
  HF_LICENCE_NOT_ACCEPTED: 'imageStudio.errHfLicence',
  VENV_BUSY: 'imageStudio.errVenvBusy',
  MODEL_TAKES_NO_MASK: 'imageStudio.errNoMask',
  MODEL_NOT_AVAILABLE: 'imageStudio.errModelNotAvailable',
  CREDITS_IMAGE_NOT_DEPLOYED: 'imageStudio.errCreditsNotDeployed',
  INTERRUPTED: 'imageStudio.errInterrupted',
  CREDITS_EXHAUSTED: 'imageStudio.errCreditsOut',
  CREDITS_NO_ACCOUNT: 'imageStudio.errCreditsNoAccount',
  // Google's shared pool said no after the gate's retries; nothing was charged.
  CREDITS_RATE_LIMITED: 'imageStudio.errCreditsRateLimited',
  // The far view's own ceiling on one picture (studio/useQuickBatch).
  IMAGE_TIMEOUT: 'imageStudio.errImageTimeout',
  // A far-view delete refused because another plane shows the same file.
  FILE_SHARED: 'imageStudio.quick.deleteShared',
  // The rest of the gate's refusals (main/models/imageCredits.ts). Without a
  // sentence each one showed as its bare code.
  CREDITS_SUSPENDED: 'api.credits.suspended',
  CREDITS_MODEL_NOT_ALLOWED: 'imageStudio.errCreditsModel',
  CREDITS_PROVIDER_ERROR: 'imageStudio.errCreditsProvider',
  CREDITS_PROVIDER_UNREACHABLE: 'imageStudio.errCreditsUnreachable',
  CREDITS_NOT_CONFIGURED: 'imageStudio.errCreditsNotConfigured',
  CREDITS_UNAUTHORIZED: 'imageStudio.errCreditsUnauthorized',
  // The brand kit (doc 92 §M). Each one is a different next step for the human:
  // change route, shrink the kit, deploy a newer gate, fix a moved file.
  ROUTE_TAKES_NO_REFERENCES: 'imageStudio.errNoReferences',
  MODEL_TAKES_NO_IMAGES: 'imageStudio.errNoReferences',
  TOO_MANY_REFERENCES: 'imageStudio.errTooManyRefs',
  GATE_NO_REFERENCES: 'imageStudio.errGateNoRefs',
  GATE_TOO_MANY_IMAGES: 'imageStudio.errTooManyRefs',
  BAD_REFERENCE: 'imageStudio.errBadReference',
  REFERENCE_UNREADABLE: 'imageStudio.errRefUnreadable',
  REFERENCE_TOO_LARGE: 'imageStudio.errRefTooLarge',
  DECODE_FAILED: 'imageStudio.errRefUnreadable',
  // The composer (doc 92 §11.6).
  COMPOSE_FAILED: 'imageStudio.errComposeFailed',
  COMPOSE_EMPTY: 'imageStudio.errComposeEmpty',
  NO_CHARTER_VAULT: 'imageStudio.errNoCharter',
  // The layer split's own ceiling (studio/callCeiling): the bridge went silent.
  LAYERS_TIMEOUT: 'imageStudio.errLayersTimeout',
  // Any short host call that never answered (studio/callCeiling).
  STUDIO_CALL_TIMEOUT: 'imageStudio.errCallTimeout',
  // The prompt assistant's own ceiling (doc 92 §24).
  COMPOSE_TIMEOUT: 'imageStudio.errComposeTimeout',
  // Text in a picture (doc 92 §20): the local OCR engine and its eraser.
  OCR_NOT_INSTALLED: 'imageStudio.textNeedsOcr',
  OCR_ENGINE_STALE: 'imageStudio.errTextStale',
  TEXT_TIMEOUT: 'imageStudio.errTextTimeout',
  EMPTY_MASK: 'imageStudio.errTextNothingToErase',
  UNREADABLE_IMAGE: 'imageStudio.errRefUnreadable',
};

/**
 * The provider's own refusal words → a sentence that says what to do.
 *
 * These arrive inside the detail of a NO_IMAGE_RETURNED, as Google writes them.
 * Left raw they are accurate and useless: IMAGE_PROHIBITED_CONTENT does not
 * tell anyone that naming a real person and a protected character is what the
 * filter caught, nor that the same prompt can pass once and be refused the
 * next time (field 2026-08-27: it worked once, then stopped).
 */
const REFUSAL_KEY: Record<string, string> = {
  IMAGE_PROHIBITED_CONTENT: 'imageStudio.refusedProhibited',
  PROHIBITED_CONTENT: 'imageStudio.refusedProhibited',
  IMAGE_SAFETY: 'imageStudio.refusedSafety',
  SAFETY: 'imageStudio.refusedSafety',
  RECITATION: 'imageStudio.refusedRecitation',
  IMAGE_OTHER: 'imageStudio.refusedOther',
  BLOCKLIST: 'imageStudio.refusedProhibited',
};

/**
 * The three shapes a door's HTTP refusal arrives in:
 * - `[Gemini] HTTP 402: {json}` — the Gemini and Vertex doors (cloud/cloudShared.ts);
 * - `openrouter 402: reason` — OpenAI, xAI, OpenRouter, Qwen (cloud/imageDoor.ts);
 * - `HTTP_502` — the credits gate, with no door named because it is ours.
 */
const BRACKETED = /^\[([^\]]{1,40})\] HTTP (\d{3})(?::\s*([\s\S]*))?$/;
const BARE = /^([a-z][a-z0-9-]{1,20}) (\d{3}):\s*([\s\S]*)$/;
const GATE = /^HTTP_(\d{3})$/;

/** How a door's own id reads: the provider ids are lower case in the thrown text. */
const DOOR_NAME: Record<string, string> = {
  // `grok` is the xAI door's provider id (the chat's key store name).
  openai: 'OpenAI', xai: 'xAI', grok: 'xAI', openrouter: 'OpenRouter', qwen: 'Qwen', minimax: 'MiniMax',
  gemini: 'Gemini', vertex: 'Vertex',
};

/** What each status asks of the human, by family. */
function httpKey(status: number): string {
  if (status === 402) return 'imageStudio.errHttp.billing';
  if (status === 401 || status === 403) return 'imageStudio.errHttp.key';
  if (status === 429) return 'imageStudio.errHttp.rate';
  if (status >= 500) return 'imageStudio.errHttp.down';
  return 'imageStudio.errHttp.other';
}

/**
 * The provider's own sentence out of a JSON body, when there is one. The body
 * arrives cut at 300 characters, so this reads the `message` field by pattern
 * rather than parsing JSON that may not close.
 */
function providerMessage(body: string): string {
  const m = /"message"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(body);
  const text = (m?.[1] ?? body).replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > 140 ? `${text.slice(0, 139)}…` : text;
}

/**
 * A door's raw HTTP refusal turned into what to do about it (doc 92 §33).
 *
 * 🚨 It used to reach the tile as `[Gemini] HTTP 402: { "error": { "code": 402,
 * "message": "Your prepayment credits are depleted…` : JSON nobody reads, cut
 * mid-word, for a refusal whose next step is one sentence (top up, or pick
 * another model). Returns null for anything that is not such a refusal.
 *
 * A 429 keeps the provider's words in brackets: "too fast" and "quota spent
 * for the day" share the status, and only the reason says whether waiting a
 * minute helps.
 */
function httpRefusalText(
  code: string, t: (k: string, vars?: Record<string, string | number>) => string,
): string | null {
  const text = code.trim();
  let door = '';
  let status = 0;
  let body = '';
  const bracketed = BRACKETED.exec(text);
  const bare = bracketed ? null : BARE.exec(text);
  const gate = bracketed || bare ? null : GATE.exec(text);
  if (bracketed) {
    door = bracketed[1] ?? '';
    status = Number(bracketed[2]);
    body = bracketed[3] ?? '';
  } else if (bare) {
    const id = bare[1] ?? '';
    door = DOOR_NAME[id] ?? id;
    status = Number(bare[2]);
    body = bare[3] ?? '';
  } else if (gate) {
    door = t('imageStudio.routeMnemo');
    status = Number(gate[1]);
  } else {
    return null;
  }
  const why = providerMessage(body);
  const sentence = t(httpKey(status), { door, why: why || `HTTP ${status}` });
  return status === 429 && why ? `${sentence} (${why})` : sentence;
}

/**
 * A host code as a sentence, or the code itself when we have no sentence.
 *
 * An HTTP refusal becomes a sentence chosen by its status. A known code is
 * translated. Its detail (the model that was refused, the provider's block
 * reason, the prose it answered instead) is appended, or replaced by a sentence
 * when it holds a provider refusal word. The sentence explains the class of
 * failure and the detail says which one it was: "the model answered without an
 * image" is true of a safety refusal, of a wrong model and of a model that
 * replied in prose, and those need three different reactions.
 */
export function errorTextOf(code: string, t: (k: string, vars?: Record<string, string | number>) => string): string {
  const refusal = httpRefusalText(code, t);
  if (refusal) return refusal;
  const cut = code.indexOf(': ');
  const head = cut > 0 ? code.slice(0, cut) : code;
  const detail = cut > 0 ? code.slice(cut + 2).trim() : '';
  const key = ERROR_KEY[head];
  if (!key) return code;
  if (!detail) return t(key);
  // A refusal the provider named: say what it means, not what it typed.
  for (const [token, sentence] of Object.entries(REFUSAL_KEY)) {
    if (detail.includes(token)) return `${t(key)} ${t(sentence)}`;
  }
  return `${t(key)} ${detail}`;
}

export const ROUTE_LABEL: Record<BoardRoute, string> = {
  gemini: 'imageStudio.routeGemini',
  openai: 'imageStudio.routeOpenai',
  xai: 'imageStudio.routeXai',
  minimax: 'imageStudio.routeMinimax',
  qwen: 'imageStudio.routeQwen',
  openrouter: 'imageStudio.routeOpenrouter',
  vertex: 'imageStudio.routeVertex',
  mnemo: 'imageStudio.routeMnemo',
  local: 'imageStudio.routeLocal',
};
