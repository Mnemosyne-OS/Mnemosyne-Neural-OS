// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * topicStudioModel.ts — the pure half of the topic studio (doc 161 §5).
 *
 * A `.ts` of values and functions on purpose: a module exporting both a
 * component and values is the pair React Fast Refresh refuses.
 *
 * The one rule this file holds: a card's topic has ONE reading, in this order
 * — what the person corrected on screen, what was declared (pin, header, rule),
 * what the model proposed, what an agent proposed, what the geometry proposed,
 * the model's "none fits", nothing.
 *
 * The correction comes first because it is the newest act of the person and it becomes a pin,
 * which outranks any rule: a note a rule caught wrongly must be correctable
 * (doc 161 review, T4). Every surface (card border, counts, "accept") reads it
 * from `cardTopic` so they can never disagree. The model's TOPIC comes before
 * an agent's because the person just asked for it; its "none fits" comes
 * after, because a "none" must not hide a concrete proposal someone left for
 * the person to judge (doc 161 §14).
 */
import type { ErrorTable } from '../../../../lib/ipcErrors';
import { vaultLabel, isKnowledgePack } from '../../../widgets/vaultTypes';

/** How a card's topic is held, from most to least trusted. */
export type CardTopicKind =
  | 'draft'      // corrected on screen, not applied yet
  | 'declared'   // pin, the note's own spine: key, a tag or folder rule
  | 'model'      // the model's proposal
  | 'agent'      // a coding agent's proposal, stored until the person answers (doc 161 §14)
  | 'strong'     // geometry, clear margin
  | 'weak'       // geometry, close call
  | 'model-none' // the model said none of the topics fits
  | 'none';

export interface CardTopic {
  kind: CardTopicKind;
  topic: string | null;
  /** For a declared topic: where it came from (pin / frontmatter / tag / folder). */
  source?: SpineTopicSource;
  /** The tag or folder of a rule. */
  match?: string;
  /** An agent's proposal: who made it, and the topic still to create when it does not exist yet. */
  agent?: SpineTopicAgentProposal;
}

/** Agent proposals for notes, by file key: the newest one per note (the list arrives newest first). */
export type AgentByFile = Readonly<Record<string, SpineTopicAgentProposal>>;

/** Indexes an agent proposal list by note. */
export function agentByFile(proposals: readonly SpineTopicAgentProposal[] | undefined): Record<string, SpineTopicAgentProposal> {
  const out: Record<string, SpineTopicAgentProposal> = {};
  for (const p of proposals ?? []) if (p.kind === 'file' && p.fileKey && !out[p.fileKey]) out[p.fileKey] = p;
  return out;
}

/** Model verdicts by file key: a topic id, or null for "none fits". */
export type ModelVerdicts = Readonly<Record<string, string | null>>;

/** The single reading of a card's topic (see the module comment for the order). */
export function cardTopic(card: SpineTopicCard, verdicts: ModelVerdicts, agents: AgentByFile = {}): CardTopic {
  if (card.draft) return { kind: 'draft', topic: card.draft };
  if (card.declared) {
    return { kind: 'declared', topic: card.declared.spine, source: card.declared.source, ...(card.declared.match ? { match: card.declared.match } : {}) };
  }
  const asked = Object.prototype.hasOwnProperty.call(verdicts, card.fileKey);
  const v = asked ? verdicts[card.fileKey] : undefined;
  if (v) return { kind: 'model', topic: v };
  const agent = agents[card.fileKey];
  if (agent) return { kind: 'agent', topic: agent.topic, agent };
  if (asked) return { kind: 'model-none', topic: null };
  if (card.proposal) return { kind: card.proposal.strength, topic: card.proposal.topic };
  return { kind: 'none', topic: null };
}

/** True when accepting this reading would file the note: an agent's topic still to create is not one yet. */
function acceptableNow(ct: CardTopic): boolean {
  return !!ct.topic && !(ct.kind === 'agent' && ct.agent?.topicLabel);
}

/**
 * The proposals a gesture accepts, as draft entries (file path → topic). Only
 * the kinds the gesture names: "accept the model's" never takes an agent's, nor
 * a geometry proposal (the board has no bulk gesture for those, doc 161 §15.2).
 */
export function acceptable(
  cards: readonly SpineTopicCard[],
  verdicts: ModelVerdicts,
  kinds: ReadonlySet<CardTopicKind>,
  agents: AgentByFile = {},
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of cards) {
    const ct = cardTopic(c, verdicts, agents);
    if (ct.topic && kinds.has(ct.kind) && acceptableNow(ct)) out[c.filePath] = ct.topic;
  }
  return out;
}

/** True when a card's proposal can be accepted by its ✓ now (a topic to create first cannot). */
export function canAccept(ct: CardTopic): boolean {
  return (ct.kind === 'strong' || ct.kind === 'weak' || ct.kind === 'model' || ct.kind === 'agent') && acceptableNow(ct);
}

/** Cards a model run would read: the ones nothing has decided yet. */
export function undecidedPaths(cards: readonly SpineTopicCard[]): string[] {
  return cards.filter(c => !c.declared && !c.draft).map(c => c.filePath);
}

/** Counts per kind, for the action bar. */
export function countKinds(cards: readonly SpineTopicCard[], verdicts: ModelVerdicts, agents: AgentByFile = {}): Record<CardTopicKind, number> {
  const out: Record<CardTopicKind, number> = { declared: 0, draft: 0, model: 0, agent: 0, strong: 0, weak: 0, 'model-none': 0, none: 0 };
  for (const c of cards) out[cardTopic(c, verdicts, agents).kind]++;
  return out;
}

/** Agent proposals the "accept the agent's" gesture would take now (a topic still to create is left). */
export function acceptableAgentCount(cards: readonly SpineTopicCard[], verdicts: ModelVerdicts, agents: AgentByFile): number {
  return Object.keys(acceptable(cards, verdicts, new Set(['agent']), agents)).length;
}

/** Refusal codes of `spine:topics:*` → locale keys. */
export const TOPIC_ERRORS: ErrorTable = {
  VAULT_REQUIRED: 'spineTopics.err.vault',
  VAULT_NOT_FOUND: 'spineTopics.err.vault',
  VAULT_NOT_ACTIVE: 'spineTopics.err.vaultInactive',
  NO_DB: 'spineTopics.err.vaultInactive',
  NO_TAXONOMY: 'spineTopics.err.noTaxonomy',
  TOPIC_NAME_INVALID: 'spineTopics.err.nameInvalid',
  TOPIC_EXISTS: 'spineTopics.err.exists',
  TOPIC_UNKNOWN: 'spineTopics.err.unknownTopic',
  RULE_MATCH_INVALID: 'spineTopics.err.ruleInvalid',
  RULE_NOT_FOUND: 'spineTopics.err.ruleGone',
  NOTHING_TO_APPLY: 'spineTopics.err.nothing',
  NO_TOPICS: 'spineTopics.err.noTopics',
  NOTHING_TO_ASK: 'spineTopics.err.nothing',
  MODEL_BUSY: 'spineTopics.err.modelBusy',
  RUN_REQUIRED: 'spineTopics.err.request',
  RULE_REQUIRED: 'spineTopics.err.request',
  OP_UNKNOWN: 'spineTopics.err.request',
  TOPIC_TIMEOUT: 'spineTopics.err.timeout',
  NOTHING_TO_DISMISS: 'spineTopics.err.nothing',
  // The archive (doc 161 §15).
  CORE_REBUILD_NEEDED: 'spineTopics.err.coreRebuild',
  NOTHING_TO_ARCHIVE: 'spineTopics.err.nothingToArchive',
  NOTHING_TO_RESTORE: 'spineTopics.err.nothingToRestore',
  NO_VAULT_READ: 'spineTopics.err.noVaultRead',
};

/** Draft entries are keyed by file path; the core compares them case- and slash-blind. */
export function withDraft(draft: Readonly<Record<string, string>>, filePath: string, topic: string | null): Record<string, string> {
  const next = { ...draft };
  if (topic) next[filePath] = topic;
  else delete next[filePath];
  return next;
}

/**
 * A vault row as `conversation:listVaults` gives it. `name` is the manifest's
 * displayName and is sent back as a key; an app's sandbox or a Memory Pack
 * carries its marker, which is what names it on screen.
 */
export interface VaultRow {
  id: string;
  name: string;
  state: string;
  chronicleCount?: number;
  appSandbox?: { appId: string };
  knowledgePack?: { appId: string; pack: string };
}

/** An app's sandbox vault (doc 58) by its folder name: the rule for a row main could not mark. */
export const isAppVault = (v: Pick<VaultRow, 'id' | 'name'>): boolean => /^app-/i.test(v.name) || /[\\/]app-[^\\/]*$/i.test(v.id);

/** The three groups of a vault selector, in this order (Tony, 18/10). */
export type VaultKind = 'mine' | 'apps' | 'packs';
export const VAULT_KINDS: readonly VaultKind[] = ['mine', 'apps', 'packs'];

/**
 * A vault's group. The markers decide. A row without them (a manifest main
 * could not read) keeps the folder-name rule this list had, so an `app-…`
 * folder still files under Apps; no such rule is guessed for a pack.
 */
export function vaultKind(v: Pick<VaultRow, 'id' | 'name' | 'appSandbox' | 'knowledgePack'>): VaultKind {
  if (v.appSandbox) return 'apps';
  if (isKnowledgePack(v)) return 'packs';
  return isAppVault(v) ? 'apps' : 'mine';
}

/**
 * The name a vault is shown under: the app's name, « app · pack » for a Memory
 * Pack, the vault's own name otherwise. Through `vaultLabel`, the rule of the
 * Vaults pad and the chat's scope. A row with no marker keeps its raw name: a
 * name that cannot be resolved is shown as it is, never made up.
 */
export function vaultRowLabel(v: Pick<VaultRow, 'name' | 'appSandbox' | 'knowledgePack'>, appNames?: Record<string, string>): string {
  return vaultLabel({ displayName: v.name, appSandbox: v.appSandbox, knowledgePack: v.knowledgePack }, appNames);
}

/** A vault with the name and group it is shown under. */
export interface LabeledVault<V> { vault: V; label: string; kind: VaultKind }

/** The vaults as a selector lists them: by group, then by the name shown. */
export function labelVaults<V extends VaultRow>(vaults: readonly V[], appNames?: Record<string, string>): LabeledVault<V>[] {
  return vaults
    .map(v => ({ vault: v, label: vaultRowLabel(v, appNames), kind: vaultKind(v) }))
    .sort((a, b) => VAULT_KINDS.indexOf(a.kind) - VAULT_KINDS.indexOf(b.kind) || a.label.localeCompare(b.label));
}

/** Labeled vaults cut into their groups, in order; a group with no vault is left out. */
export function groupVaults<V>(labeled: readonly LabeledVault<V>[]): { kind: VaultKind; vaults: LabeledVault<V>[] }[] {
  return VAULT_KINDS
    .map(kind => ({ kind, vaults: labeled.filter(l => l.kind === kind) }))
    .filter(g => g.vaults.length > 0);
}

/** Whether a vault list needs the apps' declared names: only an app or a pack is named from them. */
export const needsAppNames = (vaults: readonly Pick<VaultRow, 'name' | 'appSandbox' | 'knowledgePack'>[]): boolean =>
  vaults.some(v => Boolean(v.appSandbox) || isKnowledgePack(v));

// ── Property tiles (doc 213) ─────────────────────────────────────────────────

/**
 * The id `spine:topics:create` would fold a name to, or '' when it refuses it:
 * the same fold as the core's `normalizeProposedId` (accents off, upper case,
 * non-alphanumerics to `_`, a letter first, 2 to 48 characters). Mirrored so
 * every name of a « sort for me » act is checked BEFORE the first topic is
 * created: a refusal half-way left topics behind with no rule and no run.
 */
export function topicIdOf(name: string): string {
  const id = name.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().trim()
    .replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
  return /^[A-Z][A-Z0-9_]{1,47}$/.test(id) ? id : '';
}

/**
 * The topic name a property value is offered under. The value as written when
 * it makes a topic (« Read »); otherwise the key in front (« Rating 5 »); and
 * a value with no letter or digit, a row of stars, counts its marks
 * (« ⭐⭐⭐⭐ » → « Rating 4 »), or every star rating would fold to one topic.
 */
export function defaultTopicName(keyLabel: string, valueLabel: string): string {
  if (topicIdOf(valueLabel)) return valueLabel;
  const marks = /[\p{L}\p{N}]/u.test(valueLabel) ? valueLabel : String([...valueLabel.replace(/\s+/g, '')].length);
  return `${keyLabel} ${marks}`;
}

/**
 * A rule as the screen writes it: `#jardin`, `compta/`, or `status = read` for
 * a property rule (doc 213). One function, so a property rule is never shown
 * as a folder (`status=read/`, review F2).
 */
export function ruleText(kind: 'tag' | 'folder' | 'property', match: string): string {
  if (kind === 'tag') return `#${match}`;
  if (kind === 'property') {
    const at = match.indexOf('=');
    return at > 0 ? `${match.slice(0, at)} = ${match.slice(at + 1)}` : match;
  }
  return `${match}/`;
}

/**
 * Vaults whose property offer the studio's dashboard already read this
 * session. The offer reads every note of the vault: once per session, not per
 * opening of Settings (doc 213 review F5). Recorded when the answer ARRIVES,
 * so leaving the page before it lets the next visit ask again. Here, not in
 * the panel: a component module that exports state breaks Fast Refresh.
 */
export const OFFER_READ_THIS_SESSION = new Set<string>();
