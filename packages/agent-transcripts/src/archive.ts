/**
 * Reading a provider's data-export archive. Doc 118.
 *
 * Shares the package's rules: connectors are data (never code), absent stays
 * absent, and nothing is dropped in silence.
 */

import { pick, asString, type Connector, type KeyedSide } from './connector';
import {
  RECORD_LEVEL_REASONS,
  Skips,
  accountedFor,
  htmlToText,
  pickFirst,
  pickList,
  stripPrefix,
  toIso,
  walkOpenAiPath,
  type ArchiveState,
  type ConversationState,
  type Role,
  type SkipReason,
  type Turn,
} from './archiveHelpers';

export {
  RECORD_LEVEL_REASONS,
  accountedFor,
  htmlToText,
  pickFirst,
  pickList,
  stripPrefix,
  toIso,
  walkOpenAiPath,
  type ArchiveState,
  type ConversationState,
  type Role,
  type SkipReason,
  type Turn,
};

/** Text of a turn, from a plain field or from an array of content parts. */
function textOf(
  node: unknown,
  spec: { text?: string; parts?: string } | undefined,
  skips: Skips,
): string {
  if (!spec) return '';
  const direct = pick(node, spec.text);
  if (typeof direct === 'string' && direct.trim()) return direct;

  const parts = pick(node, spec.parts);
  if (!Array.isArray(parts)) return typeof direct === 'string' ? direct : '';

  const kept: string[] = [];
  let dropped = 0;
  for (const p of parts) {
    if (typeof p === 'string') { if (p) kept.push(p); continue; }
    if (p && typeof p === 'object') {
      const t = (p as { type?: unknown; text?: unknown });
      if (t.type === 'text' && typeof t.text === 'string') { if (t.text) kept.push(t.text); continue; }
      dropped++;
      continue;
    }
    dropped++;
  }
  skips.add('non-text-part', dropped);
  return kept.join('\n');
}

/** Why a turn that has a role is still not part of the conversation, or null. */
function offConversation(node: unknown, spec: NonNullable<Connector['archive']>): 'hidden' | 'tool-call' | null {
  if (spec.turn?.hidden && pick(node, spec.turn.hidden) === true) return 'hidden';
  if (spec.turn?.recipient && spec.speakTo?.length) {
    const to = asString(pick(node, spec.turn.recipient));
    if (to && !spec.speakTo.includes(to)) return 'tool-call';
  }
  return null;
}

/** Which side of the conversation a role value names. Declared, never guessed. */
function roleOf(raw: unknown, roles: { human: string[]; assistant: string[] } | undefined): Role | null {
  const v = asString(raw);
  if (!v) return null;
  const lower = v.toLowerCase();
  const human = (roles?.human ?? ['user', 'human']).map(r => r.toLowerCase());
  const assistant = (roles?.assistant ?? ['assistant', 'model']).map(r => r.toLowerCase());
  if (human.includes(lower)) return 'human';
  if (assistant.includes(lower)) return 'assistant';
  return null;
}

/** Push a turn, unless it has no text once non-text parts are set aside. */
function pushTurn(conv: ConversationState, role: Role | null, text: string, at: string | null, skips: Skips): void {
  if (!role) { skips.add('unknown-role'); return; }
  const clean = text.trim();
  if (!clean) { skips.add('empty'); return; }
  conv.turns.push({ role, text: clean, at });
}

/** First and last timestamps actually present on the kept turns. */
function stampConversation(conv: ConversationState, declaredStart: string | null): void {
  const times = conv.turns.map(t => t.at).filter((t): t is string => !!t);
  conv.startedAt = declaredStart ?? times[0] ?? null;
  conv.endedAt = times[times.length - 1] ?? null;
}

function newConversation(): ConversationState {
  return { id: null, title: null, startedAt: null, endedAt: null, turns: [], abandonedTurns: 0, attachments: [] };
}

/**
 * Read one export file.
 * Returns null only when the document is not JSON at all.
 */
export function readArchive(conn: Connector, text: string): ArchiveState | null {
  const spec = conn.archive;
  if (!spec) return null;

  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }

  const rootVal = spec.root ? pick(doc, spec.root) : doc;
  const single = !spec.root && rootVal !== null && typeof rootVal === 'object' && !Array.isArray(rootVal)
    && pickFirst(rootVal, spec.conversation?.turns ?? spec.conversation?.nodes) !== undefined;
  const records = Array.isArray(rootVal) ? rootVal : single ? [rootVal] : null;
  const skips = new Skips();
  const state: ArchiveState = {
    source: conn.id,
    conversations: [],
    skipped: [],
    turnsOnly: spec.grouping === 'none',
    rootFound: records !== null,
    recordsSeen: records?.length ?? 0,
  };
  if (!records) { state.skipped = skips.list(); return state; }

  for (const rec of records) {
    if (!rec || typeof rec !== 'object') { skips.add('malformed'); continue; }
    if (spec.grouping === 'none') readActivityRecord(spec, rec, state, skips);
    else if (spec.grouping === 'openai-mapping') readMappedConversation(spec, rec, state, skips);
    else if (spec.grouping === 'keyed-turns') readKeyedConversation(spec, rec, state, skips);
    else readFlatConversation(spec, rec, state, skips);
  }

  state.skipped = skips.list();
  return state;
}

/** One row of a flat activity log: a prompt and, usually, the reply. */
function readActivityRecord(
  spec: NonNullable<Connector['archive']>,
  rec: object,
  state: ArchiveState,
  skips: Skips,
): void {
  const r = spec.record ?? {};
  const raw = asString(pick(rec, r.humanText));
  if (!raw) { skips.add('empty-prompt'); return; }

  const { text, matched } = stripPrefix(raw, spec.humanPrefixes);
  if (!matched && spec.requirePrefix) { skips.add('no-prefix'); return; }
  if (!text.trim()) { skips.add('empty-prompt'); return; }

  const at = toIso(pick(rec, r.time));
  const conv = newConversation();
  conv.title = (text.split('\n')[0] ?? '').slice(0, 80) || null;
  conv.turns.push({ role: 'human', text: text.trim(), at });

  let reply = pickList(rec, r.assistantHtml)
    .map(asString)
    .filter((h): h is string => !!h)
    .map(htmlToText)
    .filter(Boolean)
    .join('\n\n');
  if (!reply) reply = asString(pick(rec, r.assistantText)) ?? '';
  if (reply.trim()) conv.turns.push({ role: 'assistant', text: reply.trim(), at });

  for (const f of pickList(rec, r.attachments)) {
    const n = asString(f);
    if (n) conv.attachments.push(n);
  }

  stampConversation(conv, at);
  state.conversations.push(conv);
}

/** A conversation holding an ordered array of turns. */
function readFlatConversation(
  spec: NonNullable<Connector['archive']>,
  rec: object,
  state: ArchiveState,
  skips: Skips,
): void {
  const c = spec.conversation ?? {};
  const conv = newConversation();
  conv.id = asString(pick(rec, c.id));
  conv.title = asString(pick(rec, c.title));

  const turns = pickFirst(rec, c.turns);
  if (!Array.isArray(turns)) { skips.add('malformed'); return; }

  for (const t of turns) {
    if (!t || typeof t !== 'object') { skips.add('malformed'); continue; }
    const off = offConversation(t, spec);
    if (off) { skips.add(off); continue; }
    const role = roleOf(pickFirst(t, spec.turn?.role), spec.roles);
    pushTurn(conv, role, textOf(t, spec.turn, skips), toIso(pick(t, spec.turn?.time)), skips);
  }

  if (!conv.turns.length) { skips.add('no-turns'); return; }
  stampConversation(conv, toIso(pick(rec, c.createdAt)));
  state.conversations.push(conv);
}

/** A conversation whose turns each carry ONE key naming their side (Gemini in Workspace). */
function readKeyedConversation(
  spec: NonNullable<Connector['archive']>,
  rec: object,
  state: ArchiveState,
  skips: Skips,
): void {
  const c = spec.conversation ?? {};
  const sides = spec.keyed;
  const turns = pickFirst(rec, c.turns);
  if (!sides || !Array.isArray(turns)) { skips.add('malformed'); return; }
  const conv = newConversation();
  conv.id = asString(pick(rec, c.id));
  conv.title = asString(pick(rec, c.title));

  for (const t of turns) {
    if (!t || typeof t !== 'object') { skips.add('malformed'); continue; }
    const role: Role | null = sides.human.key in t ? 'human' : sides.assistant.key in t ? 'assistant' : null;
    if (!role) { skips.add('unknown-role'); continue; }
    const side = role === 'human' ? sides.human : sides.assistant;
    const body = (t as Record<string, unknown>)[side.key];
    for (const f of side.skipped ?? []) skips.add('thoughts', pickList(body, f).length);
    pushTurn(conv, role, keyedText(body, side), toIso(pick(body, side.time)), skips);
  }

  if (!conv.turns.length) { skips.add('no-turns'); return; }
  stampConversation(conv, toIso(pick(rec, c.createdAt)));
  state.conversations.push(conv);
}

/** The words of one keyed side: its plain field, else its parts joined. */
function keyedText(body: unknown, side: KeyedSide): string {
  const direct = side.text ? asString(pick(body, side.text)) : null;
  if (direct && direct.trim()) return direct;
  const parts = side.parts ? pickList(body, side.parts) : [];
  return parts
    .map(p => {
      for (const f of side.partText ?? []) {
        const s = asString(pick(p, f));
        if (s && s.trim()) return s;
      }
      return '';
    })
    .filter(Boolean)
    .join('\n\n');
}

/** A conversation holding a node map with parent pointers (see walkOpenAiPath). */
function readMappedConversation(
  spec: NonNullable<Connector['archive']>,
  rec: object,
  state: ArchiveState,
  skips: Skips,
): void {
  const c = spec.conversation ?? {};
  const nodesVal = pick(rec, c.nodes);
  if (!nodesVal || typeof nodesVal !== 'object' || Array.isArray(nodesVal)) { skips.add('malformed'); return; }
  const nodes = nodesVal as Record<string, unknown>;

  const path = walkOpenAiPath(nodes, asString(pick(rec, c.current)), spec.turn?.parent ?? 'parent');
  if (!path) { skips.add('no-live-path'); return; }

  const conv = newConversation();
  conv.id = asString(pick(rec, c.id));
  conv.title = asString(pick(rec, c.title));

  const onPath = new Set(path);
  for (const node of path) {
    const role = roleOf(pickFirst(node, spec.turn?.role), spec.roles);
    if (!role) continue;
    const off = offConversation(node, spec);
    if (off) { skips.add(off); continue; }
    pushTurn(conv, role, textOf(node, spec.turn, skips), toIso(pick(node, spec.turn?.time)), skips);
  }

  for (const id of Object.keys(nodes)) {
    const node = nodes[id];
    if (onPath.has(node)) continue;
    if (roleOf(pickFirst(node, spec.turn?.role), spec.roles) && !offConversation(node, spec)) conv.abandonedTurns++;
  }

  if (!conv.turns.length) { skips.add('no-turns'); return; }
  stampConversation(conv, toIso(pick(rec, c.createdAt)));
  state.conversations.push(conv);
}

/** The consent sentence for an archive connector, derived from its declaration. */
export function describeArchive(conn: Connector): string[] {
  const spec = conn.archive;
  if (!spec) return [];
  const out: string[] = [];
  if (spec.grouping === 'none') {
    if (spec.record?.humanText) out.push('what you typed');
    if (spec.record?.assistantHtml || spec.record?.assistantText) out.push("the model's replies");
    if (spec.record?.time) out.push('when');
    if (spec.record?.attachments) out.push('the names of files you attached');
    return out;
  }
  if (spec.conversation?.title) out.push('conversation titles');
  out.push('what you typed', "the model's replies");
  if (spec.turn?.time) out.push('when');
  return out;
}
