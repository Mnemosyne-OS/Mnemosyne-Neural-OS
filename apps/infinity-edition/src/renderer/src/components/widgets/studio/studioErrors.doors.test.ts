// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * What each door's refusal reads as on a tile, from the cold review of doc 92
 * §33, kept as tests once the phrasing covered every door (§34).
 *
 * §33 says "a door's HTTP error becomes a sentence". The shipped test feeds the
 * one format `[Door] HTTP 402: {json}`. This feeds what each door of
 * main/models really throws (templates read in the source), with the
 * providers' own wording, through the French locale.
 */
import { describe, it, expect } from 'vitest';
import fr from '../../../i18n/locales/fr.json';
import { errorTextOf } from './studioErrors';

function t(key: string, vars?: Record<string, string | number>): string {
  let node: unknown = fr;
  for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
  let s = typeof node === 'string' ? node : key;
  for (const [k, v] of Object.entries(vars ?? {})) s = s.split(`{{${k}}}`).join(String(v));
  return s;
}

/** cloudShared.assertOk: `[${provider}] HTTP ${status}: ${body.slice(0, 300)}` (Gemini, Vertex). */
const assertOk = (provider: string, status: number, body: string): string => `[${provider}] HTTP ${status}: ${body.slice(0, 300)}`;
/** cloud/imageDoor.ts:157: `${provider} ${status}: ${shortReason(body)}` (openai, grok, openrouter, qwen). */
const imageDoor = (provider: string, status: number, reason: string): string => `${provider} ${status}: ${reason}`;

const CASES: Array<[string, string]> = [
  ['gemini 402 (the doc case)', assertOk('Gemini', 402, '{\n  "error": {\n    "code": 402,\n    "message": "Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing.",\n    "status": "FAILED_PRECONDITION"\n  }\n}')],
  ['gemini 429 quota, free tier limit 0', assertOk('Gemini', 429, '{\n  "error": {\n    "code": 429,\n    "message": "You exceeded your current quota, please check your plan and billing details. Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0",\n    "status": "RESOURCE_EXHAUSTED"\n  }\n}')],
  ['gemini 403 API not enabled', assertOk('Gemini', 403, '{\n  "error": {\n    "code": 403,\n    "message": "Generative Language API has not been used in project 123 before or it is disabled.",\n    "status": "PERMISSION_DENIED"\n  }\n}')],
  ['gemini 400 bad key', assertOk('Gemini', 400, '{\n  "error": {\n    "code": 400,\n    "message": "API key not valid. Please pass a valid API key.",\n    "status": "INVALID_ARGUMENT"\n  }\n}')],
  ['gemini 503 html body', assertOk('Gemini', 503, '<html><head><title>503 Service Unavailable</title></head><body>upstream connect error</body></html>')],
  ['vertex 404', assertOk('Vertex', 404, '{"error":{"code":404,"message":"Publisher Model `projects/x/locations/us-central1/publishers/google/models/imagen-9` was not found","status":"NOT_FOUND"}}')],
  ['openrouter 402', imageDoor('openrouter', 402, 'Insufficient credits. Add more using https://openrouter.ai/settings/credits')],
  ['openai 401', imageDoor('openai', 401, 'Incorrect API key provided: sk-proj-****. You can find your API key at https://platform.openai.com/account/api-keys.')],
  ['openai 429 billing', imageDoor('openai', 429, 'You exceeded your current quota, please check your plan and billing details.')],
  ['grok 402', imageDoor('grok', 402, 'Your team has run out of credits.')],
  ['qwen 402', imageDoor('qwen', 402, 'Arrearage: Access denied, please make sure your account is in good standing.')],
  ['credits gate, unnamed status', 'HTTP_502'],
  ['far view own ceiling', 'IMAGE_TIMEOUT'],
];

describe('what each door refusal reads as on a tile', () => {
  for (const [name, code] of CASES) {
    it(name, () => {
      const said = errorTextOf(code, t);
      // §33: a sentence, never the raw `door status:` line or a bare code.
      expect(said).not.toBe(code);
      expect(said).not.toMatch(/^\[?[a-z]+\]? ?\d{3}:/i);
      expect(said).not.toMatch(/^[A-Z_]+$/);
    });
  }
});

describe('the door is named as people know it', () => {
  it('a lower-case provider id becomes its name', () => {
    expect(errorTextOf("grok 402: Your team has run out of credits.", t)).toContain('xAI');
    expect(errorTextOf('openrouter 402: Insufficient credits.', t)).toContain('OpenRouter');
  });
});
