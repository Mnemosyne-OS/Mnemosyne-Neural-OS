// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * autoScope — "you pick the vaults", asked of the model, question by question.
 *
 * The scope pill's fourth position (doc 77 §8). Instead of every answer being
 * locked to the human's last solo, the model is shown the vaults it MAY read
 * and answers with the ones this question needs. The human declared that it
 * could; nothing here decides on its own.
 *
 * ## What the model is never shown
 *
 * 🚨 A MAXIMUM-protection vault is NOT a candidate. « évidemment protection
 * maxi sur les maximum select » — a private journal is read when the person
 * names it, never because a model thought it fitted. The way in is unchanged:
 * pick it by hand in the picker.
 * 🚨 A muted vault is not a candidate either: the human silenced it, and a
 * mode called "you choose" must not undo a choice they already made.
 * 🚨 Nor is an app sandbox: it is walled off from a federated answer (doc 58),
 * and an automatic pick must not be the door that widens the scope past what
 * asking normally would.
 *
 * ## Fails toward MORE memory, never toward none
 *
 * Every failure — no candidate, model error, timeout, unreadable answer, an
 * answer naming nothing — resolves to FEDERATED. A scope picker that fails
 * closed would silently answer from no memory at all and read exactly like a
 * memory that has forgotten. Reading everything is the state the app is in
 * without this feature.
 *
 * ## A vault the question NAMES is read, whatever the model picks
 *
 * Field 2026-11-05: a question asking about Harbor Legal came back with
 * nothing from Harbor Legal. A name in the question is a choice the person
 * already made; the model may add vaults to it, it may not leave it out. The
 * rule for when a name counts is `main/retrieval/namedVaults.ts` (a one-word
 * name like "Test" needs a possessive, `about`, or the word vault next to it),
 * asked over `memory:vaultsNamedIn` by useAutoScope. Only a CANDIDATE can be
 * named: the exclusions above hold for names too.
 *
 * When the router fails, the turn still reads everything (below), and main
 * places the named vault's memories first in that federated read. So a name
 * never narrows a turn: it only makes sure its vault is in it.
 *
 * Pure: the prompt and the parser take and return data, so what the model may
 * see and what it is allowed to come back with are testable without a model.
 *
 * @module widgets/chat/autoScope
 */
import { MAX_SCOPE_VAULTS } from './chatScopeSelection';
import type { ChatVaultEntry } from './chatTypes';
import { splitThinking } from './thinkingBlocks';

/** A vault the model may be told about. */
export interface AutoScopeCandidate {
  id: string;
  name: string;
  type: string;
}

/**
 * The vaults the model is allowed to choose from.
 *
 * Order is the vault list's own, so the prompt is stable between turns and the
 * model is not given a ranking nobody computed.
 */
export function autoScopeCandidates(vaults: ChatVaultEntry[]): AutoScopeCandidate[] {
  return vaults
    // A Memory Pack is never chosen for the person (doc 135 §6.4): ticking it is the only way in.
    // A server space neither (doc 271 §6.1): the question would leave for the employer's machine.
    .filter(v => v.state === 'ACTIVE' && !v.protected && !v.appSandbox && !v.knowledgePack && !v.orgServer)
    .map(v => ({ id: v.id, name: v.name, type: v.type }));
}

/**
 * The scope of a turn where the model picked: the named vaults first, then
 * the model's picks, each once, capped like every scope.
 *
 * @param named - The candidates main says the question names (`memory:vaultsNamedIn`)
 * @param picked - From {@link parseAutoScope}
 * @returns The vault ids to read
 */
export function mergeAutoScope(named: string[], picked: string[]): string[] {
  return [...new Set([...named, ...picked])].slice(0, MAX_SCOPE_VAULTS);
}

/**
 * The instruction. English on purpose: it is read by the model, not the human.
 *
 * The vaults are listed with their id, their name and their family, and the
 * model answers ids — a name would have to be matched back, and two vaults may
 * share one.
 */
export function buildAutoScopePrompt(
  question: string,
  candidates: AutoScopeCandidate[],
): { systemPrompt: string; prompt: string } {
  const systemPrompt = [
    'You route a question to the memory vaults that can answer it.',
    'Answer with STRICT JSON and nothing else: {"vaults":["<id>", ...]}.',
    `Pick at most ${MAX_SCOPE_VAULTS} vaults, only from the list given, by id, exactly as spelled.`,
    'Pick the vaults whose subject the question is about. Prefer few: two well-chosen vaults beat six.',
    'If you cannot tell, answer {"vaults":[]} — that reads every vault, which is never wrong, only slower.',
    'Never explain, never add prose, never invent an id.',
  ].join('\n');

  const list = candidates.map(c => `- ${c.id} — "${c.name}" (${c.type})`).join('\n');
  const prompt = `VAULTS:\n${list}\n\nQUESTION:\n${question.slice(0, 2000)}\n\nJSON:`;
  return { systemPrompt, prompt };
}

/**
 * Reads the model's answer back into ids that exist.
 *
 * Defensive by construction: models fence their JSON, prepend a sentence, or
 * answer a bare array. A reasoning model writes `<think>…</think>` first, and
 * its thoughts quote the format (`{"vaults":[]}`): the JSON is looked for in
 * the ANSWER only, or the first `{` of a thought would be read as the reply.
 * Field 2026-11-05: the local LFM2.5 spent all 256 tokens of the call inside
 * its thoughts and never reached the JSON.
 *
 * Anything not in `allowed` is DROPPED rather than passed
 * on — a hallucinated id would otherwise reach the core as a scope, and the
 * whole point of the candidate list is that the model cannot widen it.
 *
 * @returns the picked ids (possibly empty = read everything), or null when
 *   nothing JSON-shaped could be found — which the caller reports differently.
 */
export function parseAutoScope(text: string, allowed: string[]): string[] | null {
  const raw = extractJson(splitThinking(text ?? '').answer);
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const list = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { vaults?: unknown }).vaults))
      ? (parsed as { vaults: unknown[] }).vaults
      : null;
  if (!list) return null;

  const known = new Set(allowed);
  const picked: string[] = [];
  for (const entry of list) {
    const id = typeof entry === 'string' ? entry.trim() : '';
    if (!id || !known.has(id) || picked.includes(id)) continue;
    picked.push(id);
    if (picked.length >= MAX_SCOPE_VAULTS) break;
  }
  return picked;
}

/** The first {...} or [...] in the text, fences and prose stripped. */
function extractJson(text: string): string | null {
  const body = (text ?? '').replace(/```(?:json)?/gi, '').trim();
  const starts = [body.indexOf('{'), body.indexOf('[')].filter(i => i >= 0);
  if (starts.length === 0) return null;
  const from = Math.min(...starts);
  const opener = body[from];
  const closer = opener === '{' ? '}' : ']';
  const to = body.lastIndexOf(closer);
  if (to <= from) return null;
  return body.slice(from, to + 1);
}
