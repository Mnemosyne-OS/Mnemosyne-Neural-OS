// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * brandKit — the pictures from memory a generation is told to honour.
 *
 * A kit is a DECLARATION, not a search. The human names one ("Mnemosyne OS"),
 * says which vault it lives in, and ticks the pictures that belong to it — a
 * logo, a palette board, a typographic plate. Those exact files ride into every
 * generation while the kit is on, and nothing else ever does.
 *
 * 🚨 It is deliberately NOT a live filter. "Every pinned image in this vault"
 * reads well and drifts: pinning a picture next Tuesday would silently change
 * what every generation is built from, and a charter that changed under you is
 * worse than no charter. The vault, the category and the pinned flag are kept
 * here only as the BROWSING position — where the picker was last looking — and
 * they never decide what rides.
 *
 * ⛔ Nothing here reads a file. A kit holds paths and names; resolving them into
 * bytes happens at generation time, where a picture that has moved or been
 * deleted becomes a REFUSAL rather than a shorter list (a kit that quietly
 * shrinks produces an image missing a piece of its brand, and it looks fine).
 *
 * @module studio/brandKit
 */

/** One picture that belongs to a kit. */
export interface KitPick {
  /** The file, as the gallery reported it. The identity of the reference. */
  filePath: string;
  /** What to call it in the strip. The file name, or the human's own label. */
  name: string;
  /**
   * The vault it was taken from.
   *
   * Per PICK and not per kit, because the browsing position is not the source:
   * someone who switches vault while ticking builds a kit that spans two, and
   * naming the last-browsed vault as "the" source would be a plausible lie.
   * Empty on a kit stored before this existed, which is shown as nothing.
   */
  workspaceId?: string;
}

/** Where the picker was last looking. Never what rides — see the module note. */
export interface KitBrowse {
  workspaceId: string;
  /** An emergent image category (a Theia spine), or empty for all of them. */
  spine: string;
  pinnedOnly: boolean;
}

export interface BrandKit {
  id: string;
  name: string;
  picks: KitPick[];
  browse: KitBrowse;
  /**
   * The vault holding the WRITTEN charter: hex codes, typography, tone, what
   * this brand refuses to say.
   *
   * On the kit rather than on the studio, because a kit IS a brand: switching
   * kit switches the pictures and the words together. Empty means the studio
   * sends what the human typed, untouched.
   */
  charterVaultId?: string;
  /** The agent that pushed this kit (doc 244 §9), said where it is offered. Absent for a kit the person made. */
  by?: string;
}

export interface KitState {
  kits: BrandKit[];
  /**
   * What Mnemosyne is told before it writes an image prompt from memory.
   *
   * One for the whole studio rather than one per kit: it is a way of WRITING,
   * not a property of a brand. Empty means the shipped default is in force,
   * which is why it is stored empty rather than as a copy that would silently
   * stop tracking improvements to it.
   */
  composerSystemPrompt?: string;
  /** The kit whose pictures ride. Empty = none, which is the default. */
  activeId: string;
  /**
   * Whether the active kit is switched ON for the next generation.
   *
   * Separate from `activeId` on purpose: turning the charter off for one
   * experiment must not make the human rebuild it afterwards.
   */
  enabled: boolean;
  /**
   * The pushes already merged, kit id → push time (doc 244 §9). A kit the
   * person deleted comes back only when an agent pushes it AGAIN, never on
   * the next read of the list.
   */
  pushedSeen?: Record<string, number>;
}

export const KIT_STORAGE_KEY = 'mnemo:studio_brand_kits';

/**
 * Fired on this window each time the studio saves its kits, so another window
 * that offers them (the review's thumbnail generator) shows a kit made a
 * moment ago. The browser's own `storage` event never fires in the document
 * that wrote the value.
 */
export const KITS_CHANGED_EVENT = 'mnemo:brand-kits-changed';

/** Asks the Image Studio to show its brand kit panel (taken out of the palette, doc 92 §30). */
export const SHOW_KITS_EVENT = 'mnemo:image-studio-show-kits';

/**
 * The most pictures one kit may carry.
 *
 * Mirrors REF_MAX on the main side, which is the wall that actually enforces
 * it. Here it stops a human from building a kit the routes would then refuse —
 * a limit met while choosing is guidance, the same limit met at send time is a
 * dead end.
 */
export const KIT_MAX_PICKS = 4;

export const EMPTY_KIT_STATE: KitState = { kits: [], activeId: '', enabled: true };

function asPick(raw: unknown): KitPick | null {
  const r = raw as { filePath?: unknown; name?: unknown };
  if (typeof r?.filePath !== 'string' || !r.filePath.trim()) return null;
  const raw2 = raw as { workspaceId?: unknown };
  return {
    filePath: r.filePath,
    name: typeof r?.name === 'string' && r.name.trim() ? r.name : baseName(r.filePath),
    // Absent on a kit stored before picks carried it: an UNKNOWN vault, never
    // the browsing one, which would be a guess rendered as a fact.
    ...(typeof raw2.workspaceId === 'string' && raw2.workspaceId ? { workspaceId: raw2.workspaceId } : {}),
  };
}

/** The file's own name, both separators, because a kit built on Windows can be
 *  read on a machine that writes paths the other way. */
export function baseName(filePath: string): string {
  const cut = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return cut >= 0 ? filePath.slice(cut + 1) : filePath;
}

/**
 * Reads the stored state, keeping whatever survives.
 *
 * A stored blob that has rotted gives EMPTY_KIT_STATE — never a half-kit whose
 * missing halves would be invisible.
 */
export function parseKits(raw: string | null): KitState {
  if (!raw) return EMPTY_KIT_STATE;
  try {
    const j = JSON.parse(raw) as { kits?: unknown; activeId?: unknown; enabled?: unknown };
    const rows = Array.isArray(j?.kits) ? j.kits : [];
    const kits: BrandKit[] = [];
    for (const row of rows) {
      const kit = readKit(row);
      if (kit) kits.push(kit);
    }
    const activeId = typeof j?.activeId === 'string' && kits.some(k => k.id === j.activeId)
      ? j.activeId
      : (kits[0]?.id ?? '');
    const sys = (j as { composerSystemPrompt?: unknown }).composerSystemPrompt;
    const seenRaw = (j as { pushedSeen?: unknown }).pushedSeen;
    const seen = readPushedSeen(seenRaw);
    return {
      kits,
      activeId,
      enabled: j?.enabled !== false,
      ...(typeof sys === 'string' && sys.trim() ? { composerSystemPrompt: sys } : {}),
      ...(Object.keys(seen).length > 0 ? { pushedSeen: seen } : {}),
    };
  } catch {
    // A rotted blob is not an error the human can act on; it is a fresh start.
    return EMPTY_KIT_STATE;
  }
}

/** One stored kit, or null when it has no id. */
function readKit(row: unknown): BrandKit | null {
  const r = row as { id?: unknown; name?: unknown; picks?: unknown; browse?: unknown };
  if (typeof r?.id !== 'string' || !r.id) return null;
  const b = r.browse as { workspaceId?: unknown; spine?: unknown; pinnedOnly?: unknown } | undefined;
  return {
    id: r.id,
    name: typeof r?.name === 'string' && r.name.trim() ? r.name : r.id,
    picks: (Array.isArray(r?.picks) ? r.picks : [])
      .map(asPick)
      .filter((p): p is KitPick => p !== null)
      .slice(0, KIT_MAX_PICKS),
    browse: {
      workspaceId: typeof b?.workspaceId === 'string' ? b.workspaceId : '',
      spine: typeof b?.spine === 'string' ? b.spine : '',
      pinnedOnly: b?.pinnedOnly === true,
    },
    ...(typeof (r as { charterVaultId?: unknown }).charterVaultId === 'string'
      && (r as { charterVaultId?: string }).charterVaultId
      ? { charterVaultId: (r as { charterVaultId: string }).charterVaultId }
      : {}),
    ...(typeof (r as { by?: unknown }).by === 'string' && (r as { by: string }).by ? { by: (r as { by: string }).by } : {}),
  };
}

/** The pushes already merged: kit id → push time, numbers only. */
function readPushedSeen(seenRaw: unknown): Record<string, number> {
  const seen: Record<string, number> = {};
  if (seenRaw && typeof seenRaw === 'object' && !Array.isArray(seenRaw)) {
    for (const [id, at] of Object.entries(seenRaw as Record<string, unknown>)) if (typeof at === 'number') seen[id] = at;
  }
  return seen;
}

export function serializeKits(state: KitState): string {
  return JSON.stringify(state);
}

/** A new, empty kit. The clock is the caller's, so a test can hold it still. */
export function makeKit(name: string, stamp: number, browse?: Partial<KitBrowse>): BrandKit {
  return {
    id: `kit-${stamp.toString(36)}`,
    name: name.trim() || 'kit',
    picks: [],
    browse: {
      workspaceId: browse?.workspaceId ?? '',
      spine: browse?.spine ?? '',
      pinnedOnly: browse?.pinnedOnly === true,
    },
  };
}

/**
 * Ticks a picture in or out of a kit.
 *
 * At the cap, adding is a NO-OP that the caller can see (the returned kit is
 * unchanged, identity included): the panel says the kit is full instead of
 * quietly evicting a picture the human chose earlier.
 */
export function togglePick(kit: BrandKit, pick: KitPick): BrandKit {
  const has = kit.picks.some(p => p.filePath === pick.filePath);
  if (has) return { ...kit, picks: kit.picks.filter(p => p.filePath !== pick.filePath) };
  if (kit.picks.length >= KIT_MAX_PICKS) return kit;
  return { ...kit, picks: [...kit.picks, pick] };
}

/** Replaces one kit in the state, leaving the rest exactly as they were. */
export function updateKit(state: KitState, kit: BrandKit): KitState {
  return { ...state, kits: state.kits.map(k => (k.id === kit.id ? kit : k)) };
}

export function removeKit(state: KitState, id: string): KitState {
  const kits = state.kits.filter(k => k.id !== id);
  return {
    ...state,
    kits,
    activeId: state.activeId === id ? (kits[0]?.id ?? '') : state.activeId,
  };
}

export function activeKit(state: KitState): BrandKit | null {
  return state.kits.find(k => k.id === state.activeId) ?? null;
}

/**
 * The kit that will actually ride, or null.
 *
 * Three things must all be true — a kit is selected, it is switched on, and it
 * holds pictures. An empty kit switched on is NOT a charter: it must not make
 * the studio behave as if one were being applied.
 */
/**
 * The vaults a kit draws from, named, in the order they first appear.
 *
 * Picks whose vault is unknown (stored before it was recorded) contribute
 * nothing rather than a guess, so a kit can legitimately answer with fewer
 * names than it has pictures.
 */
export function kitVaultNames(
  kit: BrandKit,
  vaults: Array<{ workspaceId: string; name: string }>,
): string[] {
  const out: string[] = [];
  for (const pick of kit.picks) {
    if (!pick.workspaceId) continue;
    const name = vaults.find(v => v.workspaceId === pick.workspaceId)?.name;
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

export function ridingKit(state: KitState): BrandKit | null {
  const kit = activeKit(state);
  if (!kit || !state.enabled || kit.picks.length === 0) return null;
  return kit;
}

/**
 * The vault whose WRITTEN charter feeds the prompt this turn, or empty.
 *
 * Deliberately a separate question from `ridingKit`: a kit may carry words
 * and no pictures, or pictures and no words, and merging the two would make a
 * kit with an empty picture list silently stop composing too.
 */
export function charterVaultOf(state: KitState): string {
  const kit = activeKit(state);
  if (!kit || !state.enabled) return '';
  return kit.charterVaultId ?? '';
}

/** A kit as an agent pushed it (`theia.pushedKits()`, doc 244 §9). */
export interface PushedKitRow {
  id: string;
  name: string;
  by: string;
  at: number;
  picks: Array<{ filePath: string; name: string }>;
}

/**
 * Merges the kits agents pushed into the person's kits, each push once.
 *
 * A push newer than the one last merged adds the kit, or replaces its name and
 * pictures (its written charter, a choice of the person, stays). A push already
 * merged is skipped: a kit the person deleted stays deleted until an agent
 * pushes it again.
 *
 * 🚨 It never chooses the active kit, which rides into every paid generation.
 * And when the person had no active kit, the kits are switched OFF: the parse
 * makes the first kit active when none is, and a pushed kit would otherwise
 * start riding with nobody having picked it.
 *
 * Returns the same object when nothing was merged, so a React state set with
 * it does not re-render (and the studio does not save) for nothing.
 */
export function mergePushedKits(state: KitState, pushed: readonly PushedKitRow[]): KitState {
  const seen = { ...(state.pushedSeen ?? {}) };
  let kits = state.kits;
  let merged = false;
  for (const p of pushed) {
    if ((seen[p.id] ?? -Infinity) >= p.at) continue;
    seen[p.id] = p.at;
    merged = true;
    const picks = p.picks.slice(0, KIT_MAX_PICKS).map(pick => ({ filePath: pick.filePath, name: pick.name }));
    const old = kits.find(k => k.id === p.id);
    const kit: BrandKit = old
      ? { ...old, name: p.name, picks, by: p.by }
      : { id: p.id, name: p.name, picks, browse: { workspaceId: '', spine: '', pinnedOnly: false }, by: p.by };
    kits = old ? kits.map(k => (k.id === p.id ? kit : k)) : [...kits, kit];
  }
  if (!merged) return state;
  const hadActive = activeKit(state) !== null;
  return { ...state, kits, pushedSeen: seen, ...(hadActive ? {} : { enabled: false }) };
}
