// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * modelErrors.ts — Localizes main-process model errors for display.
 *
 * The main process throws English error messages prefixed with a stable code:
 *   "[ERR_MODEL_NOT_DOWNLOADED:qwen2-7b-q4] GGUF model not downloaded: ..."
 *
 * At display time the renderer maps the code to a translated string from the
 * `modelErrors.*` locale section ({detail} carries the optional dynamic part).
 * Unknown codes fall back to the raw English message, so nothing is ever lost.
 *
 * `model:download` answers with `String(err)`, which prefixes `Error: `: the
 * code is read behind it too, or no download refusal would ever be translated.
 */

const CODE_RE = /^(?:Error:\s*)?\[(ERR_[A-Z0-9_]+)(?::([^\]]+))?\]\s*/;

export function localizeModelError(raw: string, t: (key: string) => string): string {
  const m = raw.match(CODE_RE);
  if (!m) return raw;
  const [, code, detail] = m;
  const key = `modelErrors.${code}`;
  const translated = t(key);
  if (translated === key) return raw; // no locale entry → raw English message
  return translated.replace('{detail}', detail ?? '');
}
