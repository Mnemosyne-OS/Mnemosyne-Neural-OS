// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The chat's RAG read scope, as a SET of vaults.
 *
 * The scope used to be one string with three shapes ('' = federated,
 * 'disabled' = no RAG, a vault id = focus one). Main has accepted a SUBSET
 * since the multi-vault scope landed (`vaultIds` in main/ipc/inferRequest.ts:
 * one single-vault query per id, results concatenated), but the chat could
 * never express one — so "answer from these three vaults and nothing else"
 * was reachable from the SDK and not from the app.
 *
 * The value is kept as a string[] with the SAME vocabulary the persisted
 * conversations already use, so an old conversation reads back unchanged and a
 * conversation written here still opens on a build that only knows the string:
 *   []             → federated (every ACTIVE vault)
 *   [SCOPE_OFF]    → no RAG at all
 *   [id, id, …]    → exactly these vaults
 *
 * Pure on purpose: every rule here is a rule about what the next answer will
 * read, and that must be testable without mounting a chat.
 */
import { TYPE_TINT, APP_SANDBOX_TINT, KNOWLEDGE_TINT } from '../vaultTileUtils';
import { VAULT_TYPE_ORDER, vaultGroupKey, splitVaultKinds } from '../vaultTypes';
import type { ChatVaultEntry } from './chatVaultEntry';
import { attentionForAnswering } from '../../../../../shared/vault/vaultAttentionModel';

/** Reserved id meaning "no memory at all" — the value conversations already store. */
export const SCOPE_OFF = 'disabled';

/**
 * Reserved id meaning "let the model pick the vaults, question by question".
 *
 * A MODE, not a selection — like OFF, and for the same reason: no attention can
 * express it, so nothing else could ever restore it. What it resolves to is
 * decided per turn in `autoScope`, and the answer's badge names what was
 * actually read.
 *
 * ⚠️ It has no legacy single-string spelling. Writing 'auto' into
 * `ragScopeVaultId` would make an older build focus a vault that does not
 * exist — empty retrieval, silently. `legacyScopeValue` degrades it to
 * federated instead, which is AUTO's own fallback anyway.
 */
export const SCOPE_AUTO = 'auto';

/**
 * How many vaults one question may be scoped to.
 *
 * Mirrors MAX_SCOPE_VAULTS in main/retrieval/inferRagContext.ts, which silently
 * drops the excess with a console warning nobody reads. The picker refuses the
 * 13th instead and says so — a scope that quietly answers from 12 of the 15
 * vaults the user ticked is worse than a scope that will not take the 13th.
 * chatScopeSelection.drift.test.ts fails if the two numbers stop agreeing.
 */
export const MAX_SCOPE_VAULTS = 12;

/**
 * Above this many vaults the picker offers a filter box; below it, it is noise.
 * Shared with the capture browser's Ask panel, which draws the same picker.
 */
export const SCOPE_FILTER_THRESHOLD = 8;

export type ScopeMode = 'all' | 'focus' | 'off' | 'auto';

/**
 * What the current selection means.
 *
 * OFF outranks everything (it is the stronger claim: no memory at all) and AUTO
 * outranks a list, because a list arriving alongside the marker is the resolved
 * pick of one turn, never a standing selection.
 */
export function scopeModeOf(ids: string[]): ScopeMode {
  if (ids.includes(SCOPE_OFF)) return 'off';
  if (ids.includes(SCOPE_AUTO)) return 'auto';
  return ids.length === 0 ? 'all' : 'focus';
}

/**
 * Adds or removes one vault.
 *
 * Ticking a vault while memory is OFF turns memory back on with that vault —
 * the alternative is a tick that visibly does nothing. Unticking the last one
 * falls back to federated, never to "off": emptying a list is not the same
 * gesture as switching memory off, and the OFF segment is right there.
 * Returns the input untouched when the cap is reached, so the caller can tell
 * a refused tick from an accepted one by identity.
 */
export function toggleScopeVault(ids: string[], id: string): string[] {
  if (!id || id === SCOPE_OFF || id === SCOPE_AUTO) return ids;
  // Ticking a vault leaves both modes: naming one is choosing, which is the
  // opposite of both "no memory" and "you choose for me".
  const current = ids.filter(v => v !== SCOPE_OFF && v !== SCOPE_AUTO);
  if (current.includes(id)) return current.filter(v => v !== id);
  if (current.length >= MAX_SCOPE_VAULTS) return ids;
  return [...current, id];
}

/** The sub-vaults directly under `parentId`, as the tree has them (doc 164 §5.0). */
export function childVaultIds(vaults: readonly ChatVaultEntry[], parentId: string): string[] {
  return vaults.filter(v => v.parentId === parentId).map(v => v.id);
}

/**
 * Ticks a parent's sub-vaults at once (« all COURS »), or unticks them when
 * they are all ticked already.
 *
 * 🚨 Refused whole (the input returned, by identity) when the result would go
 * past MAX_SCOPE_VAULTS: ticking 9 of 13 subjects and calling it « all » is
 * the silent truncation the cap exists to prevent. The parent itself is not
 * ticked: a parent like COURS watches no folder and answers nothing.
 */
export function toggleScopeVaults(ids: string[], group: readonly string[]): string[] {
  const wanted = group.filter(id => id && id !== SCOPE_OFF && id !== SCOPE_AUTO);
  if (wanted.length === 0) return ids;
  const current = ids.filter(v => v !== SCOPE_OFF && v !== SCOPE_AUTO);
  if (wanted.every(id => current.includes(id))) return current.filter(v => !wanted.includes(v));
  const next = [...current, ...wanted.filter(id => !current.includes(id))];
  return next.length > MAX_SCOPE_VAULTS ? ids : next;
}

/**
 * The single-string value older builds (and the message badge) understand.
 *
 * A subset degrades to its FIRST vault rather than to '' — a build that cannot
 * read the list would otherwise reopen a deliberately narrowed conversation on
 * the whole memory, which is the one direction that must not happen silently.
 */
export function legacyScopeValue(ids: string[]): string {
  const mode = scopeModeOf(ids);
  if (mode === 'off') return SCOPE_OFF;
  // AUTO degrades to federated, not to the word: a build that cannot resolve it
  // would otherwise focus a vault called "auto" and answer from nothing. Reading
  // everything is what AUTO itself falls back to.
  if (mode === 'all' || mode === 'auto') return '';
  return ids[0] ?? '';
}

/**
 * Whether the scope needs the LIST form to survive a reload.
 *
 * A single vault rides `ragScopeVaultId` and needs no list. AUTO does: it has no
 * legacy spelling, so without the list it would silently reopen as federated.
 */
export function needsListForm(ids: string[]): boolean {
  return ids.length > 1 || scopeModeOf(ids) === 'auto';
}

/** Reads a stored conversation's scope: the list when present, the old string otherwise. */
export function scopeFromStored(stored: string[] | undefined, legacy: string | undefined): string[] {
  if (Array.isArray(stored) && stored.length > 0) {
    if (stored.includes(SCOPE_OFF)) return [SCOPE_OFF];
    if (stored.includes(SCOPE_AUTO)) return [SCOPE_AUTO];
    return [...new Set(stored)].slice(0, MAX_SCOPE_VAULTS);
  }
  if (legacy === SCOPE_OFF) return [SCOPE_OFF];
  return legacy ? [legacy] : [];
}

/**
 * Drops vaults that no longer exist.
 *
 * A deleted vault left in the scope makes every following answer query a
 * workspace that is not there — retrieval comes back empty and the chat has no
 * way to say why. Kept as-is while the list is still loading (empty `known`):
 * "the vault list has not arrived" is not "your vaults are gone".
 */
export function pruneScope(ids: string[], known: string[]): string[] {
  if (known.length === 0) return ids;
  if (scopeModeOf(ids) !== 'focus') return ids;
  const kept = ids.filter(id => known.includes(id));
  return kept.length === ids.length ? ids : kept;
}

/**
 * [ORG-SERVER] The chat window's server-space selection after the list changed
 * (doc 271 §6.1). Disconnected: empty. Connected with a list: only listed spaces.
 * Connected with no list yet (server unreachable at start): kept as is.
 */
export function pruneOrgSelection(ids: string[], listed: string[], connected: boolean): string[] {
  if (!connected) return ids.length === 0 ? ids : [];
  if (listed.length === 0) return ids;
  const kept = ids.filter(id => listed.includes(id));
  return kept.length === ids.length ? ids : kept;
}

/** What the pill has to say about the current selection. */
export interface ScopeSummary {
  mode: ScopeMode;
  /** Vaults in the scope. 0 for federated and for off — neither names a vault. */
  count: number;
  /** Their names, in selection order; an id still unknown to the list stands for itself. */
  names: string[];
}

/**
 * Resolves the selection against the vault list.
 *
 * An id with no match falls back to the id rather than disappearing: the list
 * arrives asynchronously, and a scope that renders as one name while it holds
 * two would understate what the answer reads.
 */
export function scopeSummary(ids: string[], vaults: Array<{ id: string; name: string }>): ScopeSummary {
  const mode = scopeModeOf(ids);
  if (mode !== 'focus') return { mode, count: 0, names: [] };
  const names = ids.map(id => vaults.find(v => v.id === id)?.name ?? id);
  return { mode, count: ids.length, names };
}

/** One family of vaults in the picker, in the order the Vaults pad lists them. */
/** Family colour of the organisation server's spaces: the app's accent, not a fourth palette. */
const ORG_SERVER_TINT = 'var(--accent)';

export interface ScopeGroup {
  /** 'apps', 'knowledge' or a VAULT_TYPE_ORDER family — the key the fold state is stored under. */
  key: string;
  /** Family colour, same palette the tiles and panels use. */
  tint: string;
  vaults: ChatVaultEntry[];
}

/**
 * Groups the vaults into foldable families.
 *
 * Same rule as the Vaults pad and the Settings list (`vaultGroupKey`), because
 * a third copy would drift the day a family is added and this picker would then
 * file a vault under a heading the rest of the app does not use. Empty families
 * are not returned: a heading with nothing under it is a vault the user cannot
 * find, dressed up as a category.
 */
export function groupScopeVaults(all: ChatVaultEntry[]): ScopeGroup[] {
  // [ORG-SERVER] The organisation server's spaces are a family of their own, listed first.
  const org = all.filter(v => v.orgServer);
  const vaults = all.filter(v => !v.orgServer);
  // The entry carries flags, not the manifest blocks: rebuilt for the split.
  const { apps, knowledge, human } = splitVaultKinds(vaults, v => ({
    appSandbox: v.appSandbox || undefined,
    knowledgePack: v.knowledgePack ? { appId: '', pack: '' } : undefined,
  }));
  const byType = new Map<string, ChatVaultEntry[]>();
  for (const v of human) {
    const key = vaultGroupKey({ type: v.type });
    const bucket = byType.get(key);
    if (bucket) bucket.push(v); else byType.set(key, [v]);
  }

  const groups: ScopeGroup[] = [];
  if (org.length > 0) groups.push({ key: 'orgServer', tint: ORG_SERVER_TINT, vaults: org });
  // Knowledge first, like the pad and Settings.
  if (knowledge.length > 0) groups.push({ key: 'knowledge', tint: KNOWLEDGE_TINT, vaults: knowledge });
  if (apps.length > 0) groups.push({ key: 'apps', tint: APP_SANDBOX_TINT, vaults: apps });
  for (const type of VAULT_TYPE_ORDER) {
    const list = byType.get(type);
    if (list && list.length > 0) {
      groups.push({ key: type, tint: TYPE_TINT[type] ?? TYPE_TINT['CUSTOM'] ?? 'rgba(142,142,147,1)', vaults: list });
    }
  }
  return groups;
}

/**
 * Case- and accent-insensitive name filter.
 *
 * Folded on both sides: a French vault list where "Créations" cannot be found
 * by typing "creations" is a search box that makes the pile feel bigger.
 */
export function filterScopeVaults(vaults: ChatVaultEntry[], query: string): ChatVaultEntry[] {
  const q = fold(query);
  if (!q) return vaults;
  return vaults.filter(v => fold(v.name).includes(q));
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/**
 * Which groups open when the picker opens.
 *
 * Everything folded, except the families holding what is already selected —
 * a picker that hides the current selection behind a fold reads as "nothing is
 * selected". With no selection, the first family opens so the panel is not a
 * wall of closed headings.
 */
export function initialOpenGroups(groups: ScopeGroup[], selected: string[]): string[] {
  const withSelection = groups.filter(g => g.vaults.some(v => selected.includes(v.id))).map(g => g.key);
  if (withSelection.length > 0) return withSelection;
  const first = groups[0];
  return first ? [first.key] : [];
}

// ── The attention and the scope are ONE fact ─────────────────────────────────
//
// Which vaults answer was expressed in two places that never spoke: the Vaults
// pad's attention (weight 0 = muted, and the core has excluded muted vaults
// from retrieval since doc 77 §7) and this scope. So soloing a vault in the pad
// DID narrow every following answer, and the pill went on saying « Tous » —
// « le vault select n'a pas suivi ».
//
// 🚨 The rule the human gave: neither surface owns the truth, the one they
// touched LAST does. That is only enforceable with a single stored fact, so the
// attention is it: this scope is a PROJECTION of it (below), and an edit made
// here writes it back (`attentionFromScope`). Two editors, one number — they
// cannot disagree, whichever one was touched last.

/** The vaults the attention lets answer. `state` is derived from the weight. */
export function answeringVaultIds(vaults: Array<{ id: string; state: string }>): string[] {
  return vaults.filter(v => v.state === 'ACTIVE').map(v => v.id);
}

/**
 * The scope that says what the current attention will read.
 *
 * Federated ([]) is returned for three DIFFERENT situations, and that is
 * deliberate — it is the only value that stays true in all three:
 *   - every vault answers: "all" is the shorter way to say the same list;
 *   - more answer than a focus can hold (MAX_SCOPE_VAULTS): main's federated
 *     path already skips the muted ones, so [] runs the right set where a
 *     truncated focus list would run the wrong one;
 *   - none answers (mute-all): a focus of zero vaults is not expressible.
 * The last two are not "all" to a reader, so the pill does NOT get to say
 * « Tous » on its own — it asks `attentionNotice` and names the state.
 *
 * An empty list means the vaults have not arrived yet, never that none answers.
 */
export function scopeFromAttention(vaults: Array<{ id: string; state: string }>): string[] {
  if (vaults.length === 0) return [];
  const answering = answeringVaultIds(vaults);
  if (answering.length === 0) return [];
  if (answering.length === vaults.length) return [];
  if (answering.length > MAX_SCOPE_VAULTS) return [];
  return answering;
}

/** What a federated scope is actually reading right now. */
export interface AttentionNotice {
  total: number;
  answering: number;
  muted: number;
  /** Nothing is muted — "all" means all, and the pill can say so plainly. */
  whole: boolean;
}

/**
 * Counts, never names.
 *
 * 🚨 An install with 1200 vaults must not put 1197 names in a tooltip to say
 * that three are muted. The count is the whole message; the names are one
 * window away, in the pad that owns them.
 */
export function attentionNotice(vaults: Array<{ id: string; state: string }>): AttentionNotice {
  const total = vaults.length;
  const answering = answeringVaultIds(vaults).length;
  return { total, answering, muted: total - answering, whole: total === answering };
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * The word for « all » — what it is allowed to claim.
 *
 * Federated does NOT mean every vault: the core skips the ones the human
 * muted in the Vaults pad (doc 77 §7). Most of the time the projection turns
 * that into a focus and the plain word is not shown — but two attentions have
 * no focus that can hold them, and on those « Tous » would be a lie: more
 * answering vaults than a scope may name, and none answering at all.
 * Shared by the scope pill and the chat's far view (doc 59 §6.11): two
 * surfaces naming the same scope must name it the same way.
 *
 * 🚨 A count, never a list. An install with 1200 vaults must not print 1197
 * names to say that three are silent — the names are one window away, in the
 * pad that owns them.
 *
 * @param mode - The current scope; the honest word only matters while it is « all »
 */
export function allScopeLabel(mode: ScopeMode, vaults: Array<{ id: string; state: string }>, t: Translate): string {
  const attention = attentionNotice(vaults);
  if (attention.whole || mode !== 'all') return t('chat.scopeAll') || 'Tous';
  return attention.answering === 0 ? t('chat.scopeNoneAnswering') : t('chat.scopeAllBut', { n: attention.muted });
}

/**
 * The word for a hand-picked scope. One vault: its name. Several: how many,
 * because three names do not fit in a segment and a truncated list would hide
 * which vaults answer.
 */
export function focusScopeLabel(summary: ScopeSummary, t: Translate): string {
  const generic = t('chat.scopeFocus') || 'Vault';
  if (summary.mode !== 'focus') return generic;
  return summary.count === 1 ? (summary.names[0] ?? generic) : t('chat.scopeMulti', { n: summary.count });
}

/**
 * The attention one scope means, written over the attention that exists.
 *
 * ⚠️ The FULL map is returned on purpose: `vault:setWeights` REPLACES the
 * persisted file, so a partial map would drop every vault it does not mention
 * and they would come back at 100 on the next boot.
 *
 * A ticked vault keeps its own value when it already answers — a hand-tuned
 * 70/30 survives a third vault joining the scope, which `resetAll` (flat 100)
 * does not. A muted one comes back at 100: it was ticked, it has to answer, and
 * there is no other number to give it.
 */
export function attentionFromScope(
  ids: string[],
  vaults: Array<{ id: string }>,
  weights: Record<string, number>,
): Record<string, number> {
  const mode = scopeModeOf(ids);
  // OFF and AUTO mute nothing: both are properties of this conversation, not of
  // the vaults. Letting the model pick must not silence anything for the app.
  if (mode === 'off' || mode === 'auto') return { ...weights };
  // The arithmetic itself lives in shared/vault/vaultAttentionModel: the capture
  // browser's Ask panel is a fourth editor of this one number and main cannot
  // import a renderer module. What stays HERE is the part that is the chat's
  // own — the off/auto sentinels, which no other surface has.
  return attentionForAnswering(mode === 'focus' ? new Set(ids) : null, vaults, weights);
}

/** Whether two scopes name the same vaults, in any order. */
export function sameScope(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every(id => set.has(id));
}

/** The scope stamped on ONE answer — what the badge under it reads. */
export interface TurnScopeStamp {
  vaultId?: string;
  vaultIds?: string[];
  activeVaultIds?: string[];
  auto?: boolean;
}

/**
 * Stamps a turn with the scope it was actually asked under.
 *
 * The badge is the receipt: it has to name the vaults that were read, and say
 * when nobody typed them. Kept here, and pure, because the widget rebuilds it
 * mid-turn (an AUTO pick lands after the bubble is already on screen) and the
 * two calls must produce the same shape.
 *
 * 🎭 `auto` is only set when it is TRUE: an absent flag is "a human chose",
 * which is what every stamp written before this existed means.
 */
export function turnScopeStamp(
  ids: string[],
  opts: { disableRAG: boolean; activeVaultIds: string[]; auto: boolean },
): TurnScopeStamp {
  return {
    vaultId: opts.disableRAG ? SCOPE_OFF : ids[0],
    // One vault is already named by `vaultId`; the list exists for the case a
    // single name would under-report, and only for that case.
    vaultIds: ids.length > 1 ? ids : undefined,
    activeVaultIds: opts.activeVaultIds,
    auto: opts.auto ? true : undefined,
  };
}
