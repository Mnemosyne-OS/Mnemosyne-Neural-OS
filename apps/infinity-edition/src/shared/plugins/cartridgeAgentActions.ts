// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeAgentActions — the `agentActions` block of a cartridge manifest:
 * what an agent (Claude Code, another IDE, Hermes) may ask an OPEN cartridge
 * to do, and the check of its arguments (doc 149).
 *
 * Tony, 2026-10-12: Mnemosyne is the human interface, the IDE agents are the
 * hands. The agent finds a cartridge's actions through the os_find / os_run
 * catalog, the host relays the call to the cartridge's open window, and the
 * cartridge runs it with its own code, the same code as its buttons, so the
 * person sees it happen.
 *
 * ⚠️ Import-free: the renderer bundles it (the relay checks what a window
 * subscribes with) and main reads it (the list, the argument check). One
 * list, one check: two copies would let main accept what the window refuses.
 *
 * 🚨 The schema is CLOSED both ways: an action the manifest does not declare
 * is never relayed, an argument it does not declare is refused by name.
 * 🚨 `effect` is DECLARED, never guessed: `spend` (credits) asks for a scope
 * of its own, so a person who let an agent drive a cartridge has not thereby
 * let it spend.
 *
 * @module shared/plugins/cartridgeAgentActions
 */

export const AGENT_EFFECTS = ['read', 'write', 'spend'] as const;
export type AgentEffect = typeof AGENT_EFFECTS[number];

export type AgentParam =
  | { type: 'string'; description: string; maxLength?: number; enum?: string[] }
  | { type: 'number'; description: string; minimum?: number; maximum?: number }
  | { type: 'boolean'; description: string }
  | { type: 'object'; description: string }
  | { type: 'list'; description: string; maxItems: number };

export interface AgentAction {
  id: string;
  /** One line: what it does for the person. */
  summary: string;
  /** What an agent must know before calling it (limits, what the answer means). */
  details?: string;
  effect: AgentEffect;
  params: Record<string, AgentParam>;
  required: string[];
}

/** An action id: short, readable, safe in a catalog name. */
const ACTION_ID = /^[a-z][a-zA-Z0-9]{0,39}$/;
const PARAM_NAME = /^[a-zA-Z][a-zA-Z0-9]{0,39}$/;
/** A cartridge is a tool, not a language: past this an agent cannot read the list. */
export const MAX_AGENT_ACTIONS = 40;
const MAX_PARAMS = 16;
const SUMMARY_MAX = 300;
const DETAILS_MAX = 2000;
const DESCRIPTION_MAX = 300;
/** The longest a string argument may ever be, whatever the manifest says. */
export const STRING_CAP = 20_000;

type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Own keys only: `toString` or `constructor` live on every object and are not arguments. */
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

function validateParam(name: string, raw: unknown): Checked<AgentParam> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const description = text(r.description, DESCRIPTION_MAX);
  if (!description) return { ok: false, error: `param "${name}" needs a description (≤ ${DESCRIPTION_MAX} characters)` };
  switch (r.type) {
    case 'string': {
      const p: AgentParam = { type: 'string', description };
      if (r.maxLength !== undefined) {
        if (!finite(r.maxLength) || r.maxLength < 1 || r.maxLength > STRING_CAP) return { ok: false, error: `param "${name}": maxLength must be 1..${STRING_CAP}` };
        p.maxLength = r.maxLength;
      }
      if (r.enum !== undefined) {
        if (!Array.isArray(r.enum) || !r.enum.length || !r.enum.every((x) => typeof x === 'string' && x)) return { ok: false, error: `param "${name}": enum must be a list of strings` };
        p.enum = [...new Set(r.enum as string[])];
      }
      return { ok: true, value: p };
    }
    case 'number': {
      const p: AgentParam = { type: 'number', description };
      if (r.minimum !== undefined) { if (!finite(r.minimum)) return { ok: false, error: `param "${name}": minimum must be a number` }; p.minimum = r.minimum; }
      if (r.maximum !== undefined) { if (!finite(r.maximum)) return { ok: false, error: `param "${name}": maximum must be a number` }; p.maximum = r.maximum; }
      return { ok: true, value: p };
    }
    case 'boolean': return { ok: true, value: { type: 'boolean', description } };
    case 'object': return { ok: true, value: { type: 'object', description } };
    case 'list': {
      if (!finite(r.maxItems) || r.maxItems < 1 || r.maxItems > 500) return { ok: false, error: `param "${name}": a list needs maxItems 1..500` };
      return { ok: true, value: { type: 'list', description, maxItems: r.maxItems } };
    }
    default: return { ok: false, error: `param "${name}": type must be string, number, boolean, object or list` };
  }
}

function validateAction(raw: unknown, at: number): Checked<AgentAction> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = typeof r.id === 'string' && ACTION_ID.test(r.id) ? r.id : null;
  if (!id) return { ok: false, error: `agentActions[${at}]: id must be camelCase letters and digits, ≤ 40` };
  const summary = text(r.summary, SUMMARY_MAX);
  if (!summary) return { ok: false, error: `${id}: summary is required (≤ ${SUMMARY_MAX} characters)` };
  if (!(AGENT_EFFECTS as readonly unknown[]).includes(r.effect)) return { ok: false, error: `${id}: effect must be read, write or spend` };
  const paramsRaw = r.params === undefined ? {} : r.params;
  if (!paramsRaw || typeof paramsRaw !== 'object' || Array.isArray(paramsRaw)) return { ok: false, error: `${id}: params must be an object` };
  const entries = Object.entries(paramsRaw as Record<string, unknown>);
  if (entries.length > MAX_PARAMS) return { ok: false, error: `${id}: at most ${MAX_PARAMS} params` };
  const params: Record<string, AgentParam> = {};
  for (const [name, p] of entries) {
    if (!PARAM_NAME.test(name)) return { ok: false, error: `${id}: param name "${name}" must be letters and digits` };
    const checked = validateParam(name, p);
    if (!checked.ok) return { ok: false, error: `${id}: ${checked.error}` };
    params[name] = checked.value;
  }
  const required = r.required === undefined ? [] : r.required;
  if (!Array.isArray(required) || !required.every((k) => typeof k === 'string' && own(params, k))) return { ok: false, error: `${id}: required must list declared params` };
  const action: AgentAction = { id, summary, effect: r.effect as AgentEffect, params, required: [...new Set(required as string[])] };
  const details = text(r.details, DETAILS_MAX);
  if (details) action.details = details;
  return { ok: true, value: action };
}

/**
 * A manifest's `agentActions`. Absent = none (most cartridges). Anything
 * malformed refuses the WHOLE block, with the reason: half a declaration
 * would offer an agent a cartridge that does not do what it says.
 */
export function agentActionsFromManifest(manifest: unknown): Checked<AgentAction[]> {
  const raw = manifest && typeof manifest === 'object' ? (manifest as Record<string, unknown>).agentActions : undefined;
  if (raw === undefined) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'agentActions must be a list' };
  if (raw.length > MAX_AGENT_ACTIONS) return { ok: false, error: `at most ${MAX_AGENT_ACTIONS} agentActions` };
  const out: AgentAction[] = [];
  for (let i = 0; i < raw.length; i++) {
    const checked = validateAction(raw[i], i);
    if (!checked.ok) return checked;
    if (out.some((a) => a.id === checked.value.id)) return { ok: false, error: `${checked.value.id}: declared twice` };
    out.push(checked.value);
  }
  return { ok: true, value: out };
}

/**
 * Checks an agent's arguments against the action's closed schema. An unknown
 * key is refused by name with the keys that exist, never ignored; an empty
 * string or null on an OPTIONAL key counts as absent (models send "").
 */
export function checkAgentArgs(action: AgentAction, raw: unknown): Checked<Record<string, unknown>> {
  const args = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const value: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(args)) {
    const schema = own(action.params, key) ? action.params[key] : undefined;
    if (!schema) return { ok: false, error: `UNKNOWN_ARG: "${key}" is not an argument of ${action.id}. Arguments: ${Object.keys(action.params).join(', ') || '(none)'}` };
    if ((v === '' || v === null || v === undefined) && !action.required.includes(key)) continue;
    const verdict = checkArgValue(key, v, schema);
    if (!verdict.ok) return verdict;
    if (verdict.value) value[key] = v;
  }
  const missing = action.required.filter((k) => !own(value, k));
  if (missing.length) return { ok: false, error: `MISSING_ARG: ${action.id} needs ${missing.join(', ')}` };
  return { ok: true, value };
}

/** An argument that passed its schema and is kept. */
const KEEP: Checked<boolean> = { ok: true, value: true };

/** One argument against its schema: refused, kept (`value: true`), or of no known type and left out (`value: false`). */
function checkArgValue(key: string, v: unknown, schema: AgentParam): Checked<boolean> {
  switch (schema.type) {
    case 'string':
      return checkStringArg(key, v, schema);
    case 'number':
      return checkNumberArg(key, v, schema);
    case 'boolean':
      if (typeof v !== 'boolean') return { ok: false, error: `BAD_ARG: "${key}" must be true or false` };
      return KEEP;
    case 'object':
      if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: `BAD_ARG: "${key}" must be a JSON object` };
      return KEEP;
    case 'list':
      if (!Array.isArray(v) || !v.length) return { ok: false, error: `BAD_ARG: "${key}" must be a non-empty list` };
      if (v.length > schema.maxItems) return { ok: false, error: `BAD_ARG: "${key}" holds ${v.length} items, the limit is ${schema.maxItems}` };
      return KEEP;
  }
  return { ok: true, value: false };
}

/** A string argument: non-empty, within its length cap, one of its values when it lists them. */
function checkStringArg(key: string, v: unknown, schema: Extract<AgentParam, { type: 'string' }>): Checked<boolean> {
  if (typeof v !== 'string' || !v.trim()) return { ok: false, error: `BAD_ARG: "${key}" must be a non-empty string` };
  const max = Math.min(schema.maxLength ?? STRING_CAP, STRING_CAP);
  if (v.length > max) return { ok: false, error: `BAD_ARG: "${key}" is ${v.length} characters, the limit is ${max}` };
  if (schema.enum && !schema.enum.includes(v)) return { ok: false, error: `BAD_ARG: "${key}" must be one of ${schema.enum.join(', ')}` };
  return KEEP;
}

/** A number argument: finite, within its bounds. */
function checkNumberArg(key: string, v: unknown, schema: Extract<AgentParam, { type: 'number' }>): Checked<boolean> {
  if (!finite(v)) return { ok: false, error: `BAD_ARG: "${key}" must be a number` };
  if (schema.minimum !== undefined && v < schema.minimum) return { ok: false, error: `BAD_ARG: "${key}" must be at least ${schema.minimum}` };
  if (schema.maximum !== undefined && v > schema.maximum) return { ok: false, error: `BAD_ARG: "${key}" must be at most ${schema.maximum}` };
  return KEEP;
}

/** The longest a cartridge's agent guide may be: read by every agent that looks the app up. */
export const GUIDE_MAX = 1500;

/**
 * A manifest's `agentGuide`: how to drive the app well, in the author's words
 * (« focus, then explode, then rotate, in one cartridge.steps »). A string, or
 * a list of lines. It travels with the app's actions to EVERY agent — Claude
 * Code, Hermes, Alexa — where a skill reaches one harness only (Tony,
 * 2026-10-13: « elle a pas accès au skill »). Unreadable or too long = no
 * guide, never a refused declaration: the actions stand on their own.
 */
export function agentGuideFromManifest(manifest: unknown): string | null {
  const raw = manifest && typeof manifest === 'object' ? (manifest as Record<string, unknown>).agentGuide : undefined;
  const text = typeof raw === 'string' ? raw.trim()
    : Array.isArray(raw) && raw.every((l) => typeof l === 'string') ? (raw as string[]).map((l) => `- ${l.trim()}`).join('\n')
    : '';
  return text && text.length <= GUIDE_MAX ? text : null;
}

/** The messages between a cartridge window and the host (the SDK speaks the same words). */
export const AGENT_MESSAGES = {
  subscribe: 'MNEMO_AGENT_SUBSCRIBE',
  unsubscribe: 'MNEMO_AGENT_UNSUBSCRIBE',
  ready: 'MNEMO_AGENT_READY',
  refused: 'MNEMO_AGENT_REFUSED',
  call: 'MNEMO_AGENT_CALL',
  result: 'MNEMO_AGENT_RESULT',
} as const;

/** How long a window has to answer one call. A long job answers « started » and offers a status action. */
export const AGENT_CALL_MS = 60_000;
