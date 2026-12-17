// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * synapticP2PModel.ts — the pure half of the Synaptic P2P card.
 *
 * A `.ts` beside the component on purpose (Fast Refresh refuses a module that
 * exports a component AND a value). Everything here is testable without a DOM:
 * how a pasted card is read, how a dial's outcome becomes a sentence key, how
 * a PeerId is shortened for a human eye.
 */

export interface PeerCard {
  peerId: string;
  walletAddress: string;
  addresses: string[];
}

export type CardParseFailure = 'EMPTY' | 'NOT_JSON' | 'MISSING_PEER_ID' | 'MISSING_WALLET' | 'BAD_ADDRESS';

export type CardParse =
  | { ok: true; card: PeerCard }
  | { ok: false; reason: CardParseFailure };

const PEER_ID_RE = /^[1-9A-HJ-NP-Za-km-z]{20,128}$/; // base58btc, what libp2p prints
const WALLET_RE = /^0x[0-9a-fA-F]{40}$/;

/**
 * The invite a human sends: one line, one prefix, the card inside. The prefix
 * lets a person (and a parser) recognise it in the middle of a chat message;
 * the version digit lets a later card shape be told apart from this one.
 */
export const INVITE_PREFIX = 'mnemo-peer:1:';

function toBase64Url(text: string): string {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): string {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  return atob(padded);
}

/** The card as a single invite line. The card is ASCII by construction (base58, hex, multiaddrs). */
export function encodeInvite(card: { peerId: string; walletAddress: string | null; addresses: string[] }): string {
  return INVITE_PREFIX + toBase64Url(cardToText(card));
}

/**
 * Read what a peer pasted: an invite line (`mnemo-peer:1:…`, possibly in the
 * middle of a pasted message) or the raw card JSON. Whitespace is tolerated,
 * nothing else is guessed. Each failure has a name because each has a
 * different fix ("this is not an invite" and "this invite has no key" are not
 * the same next step for the person holding it).
 */
export function parsePeerCard(text: string): CardParse {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, reason: 'EMPTY' };
  let json = trimmed;
  const at = trimmed.indexOf(INVITE_PREFIX);
  if (at >= 0) {
    const token = trimmed.slice(at + INVITE_PREFIX.length).split(/\s/)[0] ?? '';
    try {
      json = fromBase64Url(token);
    } catch {
      return { ok: false, reason: 'NOT_JSON' };
    }
  }
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'NOT_JSON' };
  }
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'NOT_JSON' };
  const obj = raw as Record<string, unknown>;
  const peerId = typeof obj['peerId'] === 'string' ? obj['peerId'].trim() : '';
  if (!PEER_ID_RE.test(peerId)) return { ok: false, reason: 'MISSING_PEER_ID' };
  const walletAddress = typeof obj['walletAddress'] === 'string' ? obj['walletAddress'].trim() : '';
  if (!WALLET_RE.test(walletAddress)) return { ok: false, reason: 'MISSING_WALLET' };
  const rawAddresses = Array.isArray(obj['addresses']) ? obj['addresses'] : [];
  const addresses: string[] = [];
  for (const a of rawAddresses) {
    if (typeof a !== 'string' || !a.startsWith('/') || a.length > 256) return { ok: false, reason: 'BAD_ADDRESS' };
    addresses.push(a);
  }
  return { ok: true, card: { peerId, walletAddress, addresses: addresses.slice(0, 8) } };
}

/**
 * The text a human copies and sends to a peer. An install without a wallet
 * still has a card (identity + addresses); the RECIPIENT's parse is what says
 * "this peer cannot prove itself", with that sentence, at paste time.
 */
export function cardToText(card: { peerId: string; walletAddress: string | null; addresses: string[] }): string {
  return JSON.stringify({ peerId: card.peerId, walletAddress: card.walletAddress, addresses: card.addresses }, null, 2);
}

/** `12D3KooWAbc…xyz12` — enough to recognise, never enough to retype. */
export function shortId(id: string): string {
  if (id.length <= 18) return id;
  return `${id.slice(0, 10)}…${id.slice(-6)}`;
}

/**
 * The sentence key for a dial's outcome. The raw code travels beside the
 * sentence in the UI (doc 92 §14): a code with no known sentence is shown
 * alone rather than dressed as something it is not.
 */
export function dialVerdictKey(result: { success: boolean; error?: string }): { key: string; raw: string | null } {
  if (result.success) return { key: 'p2p.verdict.ok', raw: null };
  const code = result.error ?? '';
  const known: Record<string, string> = {
    NOT_TRUSTED_BY_PEER: 'p2p.verdict.notTrustedByPeer',
    REFUSED_BY_PEER: 'p2p.verdict.refusedByPeer',
    PEER_NOT_TRUSTED: 'p2p.verdict.notInMyList',
    ADDRESS_MISMATCH: 'p2p.verdict.walletMismatch',
    INVALID_SIGNATURE: 'p2p.verdict.walletMismatch',
    PEER_MISMATCH: 'p2p.verdict.peerMismatch',
    PEER_BANNED: 'p2p.verdict.banned',
    NO_WALLET: 'p2p.verdict.noWallet',
    NO_ADDRESS: 'p2p.verdict.noAddress',
    NODE_OFFLINE: 'p2p.verdict.offline',
    TIMEOUT: 'p2p.verdict.timeout',
  };
  const sentence = known[code];
  if (sentence) return { key: sentence, raw: code };
  if (code.startsWith('DIAL_FAILED')) return { key: 'p2p.verdict.unreachable', raw: code };
  return { key: 'p2p.verdict.failed', raw: code || null };
}

export type P2PScreenMode = 'simple' | 'pro';

const MODE_KEY = 'mnemo:p2p_mode';

/** A per-viewer convenience, never a fact: unreadable storage means "simple". */
export function readScreenMode(): P2PScreenMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'pro' ? 'pro' : 'simple';
  } catch {
    return 'simple';
  }
}

export function writeScreenMode(mode: P2PScreenMode): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // storage refused (private window, blocked site data): the choice lives for this page only
  }
}

/** The sentence key for a node state. */
export function stateKey(status: 'OFFLINE' | 'BOOTING' | 'ONLINE' | 'SHUTTING_DOWN'): string {
  switch (status) {
    case 'ONLINE': return 'p2p.state.online';
    case 'BOOTING': return 'p2p.state.booting';
    case 'SHUTTING_DOWN': return 'p2p.state.stopping';
    default: return 'p2p.state.offline';
  }
}

export const PUBLIC_CATEGORIES = ['ARCHITECTURE_DECISION', 'API_CONTRACT', 'DEPENDENCY_POLICY', 'TEAM_CHRONICLE'] as const;
export type PublicCategory = typeof PUBLIC_CATEGORIES[number];

/**
 * 🪤 `p2p.categories.*`, NOT `p2p.category.*`: the field label lives at
 * `p2p.categoryLabel`, and a leaf string at `p2p.category` would shadow the
 * whole subtree — every label on screen came out as its raw key on the
 * first pass (reviewed 2026-09-15). The model test resolves each key
 * against en.json so the collision cannot come back.
 */
export function categoryKey(category: string): string {
  switch (category) {
    case 'ARCHITECTURE_DECISION': return 'p2p.categories.architectureDecision';
    case 'API_CONTRACT': return 'p2p.categories.apiContract';
    case 'DEPENDENCY_POLICY': return 'p2p.categories.dependencyPolicy';
    case 'TEAM_CHRONICLE': return 'p2p.categories.teamChronicle';
    default: return 'p2p.categories.unknown';
  }
}

// ── Sharing a vault (doc 107 lot 1) ──────────────────────────────────────────

/**
 * 🪤 Same trap as the categories above: the subtree is `p2p.share.*` and every
 * leaf under it is spelled out here, never built by string concatenation in a
 * component. The model test resolves each of these against en.json.
 */
export function vaultBlockReasonKey(reason: string | null): string {
  switch (reason) {
    case 'MAXIMUM': return 'p2p.share.reason.maximum';
    case 'SANDBOX': return 'p2p.share.reason.sandbox';
    case 'NOT_ACTIVE': return 'p2p.share.reason.notActive';
    default: return 'p2p.share.reason.unknown';
  }
}

/**
 * The ONE-WORD form of a refusal, for the chip on the row; the full sentence
 * (`vaultBlockReasonKey`) rides as its title. Field 2026-09-15: fourteen
 * blocked vaults each carrying a two-line sentence were a wall.
 */
export function vaultBlockReasonShortKey(reason: string | null): string {
  switch (reason) {
    case 'MAXIMUM': return 'p2p.share.reasonShort.maximum';
    case 'SANDBOX': return 'p2p.share.reasonShort.sandbox';
    case 'NOT_ACTIVE': return 'p2p.share.reasonShort.notActive';
    default: return 'p2p.share.reasonShort.unknown';
  }
}

/** Past this many blocked vaults the group is folded behind its count and a reason summary. */
export const BLOCKED_FOLD_THRESHOLD = 3;

/** How many blocked vaults per reason, most frequent first — the folded group's one line. */
export function blockedSummary(vaults: readonly P2PShareableVault[]): Array<{ reason: string | null; n: number }> {
  const counts = new Map<string | null, number>();
  for (const v of vaults) counts.set(v.reason, (counts.get(v.reason) ?? 0) + 1);
  return [...counts].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n);
}

/**
 * The sentence a scan finding gets. What matters to a reader is WHAT was
 * found, not the regexp that found it, so every provider token collapses onto
 * one key and the raw kind is shown beside it in pro mode.
 */
export function secretKindKey(kind: string): string {
  switch (kind) {
    case 'PRIVATE_KEY_BLOCK': return 'p2p.share.secret.privateKey';
    case 'HEX_PRIVATE_KEY': return 'p2p.share.secret.hexKey';
    case 'JWT':
    case 'BEARER_TOKEN': return 'p2p.share.secret.token';
    case 'PASSWORD_ASSIGNMENT': return 'p2p.share.secret.password';
    case 'ENV_SECRET_ASSIGNMENT': return 'p2p.share.secret.envSecret';
    case 'AWS_ACCESS_KEY':
    case 'OPENAI_KEY':
    case 'ANTHROPIC_KEY':
    case 'GITHUB_TOKEN':
    case 'SLACK_TOKEN':
    case 'GOOGLE_API_KEY':
    case 'STRIPE_KEY': return 'p2p.share.secret.apiKey';
    default: return 'p2p.share.secret.unknown';
  }
}

/**
 * A blocklist is typed as free text — one word per line, or comma-separated,
 * because both are what people actually do. Splitting here (and not in a
 * component) is what makes it testable; main normalizes and returns what it
 * will really enforce, which is what gets shown back.
 */
export function parseBlocklistInput(text: string): string[] {
  return text.split(/[\n,;]+/).map((w) => w.trim()).filter((w) => w.length > 0);
}

/** The editor's text for a list that came back from main. One per line. */
export function blocklistToInput(words: readonly string[]): string {
  return words.join('\n');
}

/**
 * 🎭 The three answers a scan can give, kept apart on purpose. "Nothing found"
 * is only sayable when the scan covered the whole vault: a PARTIAL scan that
 * found nothing has not earned that sentence, and an empty vault is a third
 * thing again.
 */
export type ScanVerdict = 'CLEAN' | 'CLEAN_PARTIAL' | 'EMPTY' | 'FOUND';

export function scanVerdict(report: { scanned: number; held: number; partial: boolean }): ScanVerdict {
  if (report.held > 0) return 'FOUND';
  if (report.scanned === 0) return 'EMPTY';
  return report.partial ? 'CLEAN_PARTIAL' : 'CLEAN';
}

export function scanVerdictKey(verdict: ScanVerdict): string {
  switch (verdict) {
    case 'FOUND': return 'p2p.share.scanFound';
    case 'EMPTY': return 'p2p.share.scanEmpty';
    case 'CLEAN_PARTIAL': return 'p2p.share.scanCleanPartial';
    default: return 'p2p.share.scanClean';
  }
}

/**
 * A grant is (peer, vault); the screen asks both ways. Kept pure so the
 * component never rebuilds the same filter twice with a different spelling.
 */
export function peersWithAccess(grants: readonly { peerId: string; workspaceId: string }[], workspaceId: string): string[] {
  return grants.filter((g) => g.workspaceId === workspaceId).map((g) => g.peerId);
}

/**
 * What a received entry is keyed by in a list. 🪤 NOT the id: a chronicle id
 * and a public-shelf id are two counters, and two entries of one reply can
 * carry the same number. The hash is what is unique per entry.
 */
export function entryKey(entry: { shared_by: string; hash_sha256: string; id: number }): string {
  return `${entry.shared_by}:${entry.hash_sha256}:${entry.id}`;
}

/**
 * How the vault list is laid out once an install has dozens of them.
 *
 * Field, 2026-09-15, on a real install: thirty-odd vaults, each a two-line
 * card whose second line said "Personne ne lit ce coffre" — a sentence
 * repeated thirty times says nothing, and the app sandboxes sat first under
 * names derived from their app ids ("les clefs"). Four groups, in the order a
 * person needs them:
 *
 *   shared   the ones someone already reads — the answer to "who has what"
 *   mine     the person's own vaults, ready to give
 *   app      an app's own sandbox: theirs to share, but not what they came for
 *   blocked  what cannot be shared, kept WITH its reason (never a shorter list)
 */
export type VaultGroupId = 'shared' | 'mine' | 'app' | 'blocked';

export interface VaultGroup {
  id: VaultGroupId;
  vaults: P2PShareableVault[];
}

/** The heading each group gets. Spelled out, never built by concatenation. */
export function vaultGroupKey(id: VaultGroupId): string {
  switch (id) {
    case 'shared': return 'p2p.share.groupShared';
    case 'app': return 'p2p.share.groupApp';
    case 'blocked': return 'p2p.share.groupBlocked';
    default: return 'p2p.share.groupMine';
  }
}

/**
 * Groups that CARRY something, in order. An empty group is left out entirely:
 * a heading over nothing is a section the eye has to rule out.
 *
 * 🚨 "shared" wins over every other group, app sandboxes included. A vault
 * someone reads must never be filed under a heading the human skips.
 */
export function groupVaults(
  vaults: readonly P2PShareableVault[],
  grants: readonly { peerId: string; workspaceId: string }[],
): VaultGroup[] {
  const shared = new Set(grants.map((g) => g.workspaceId));
  const buckets: Record<VaultGroupId, P2PShareableVault[]> = { shared: [], mine: [], app: [], blocked: [] };
  for (const v of vaults) {
    if (shared.has(v.workspaceId)) buckets.shared.push(v);
    else if (!v.eligible) buckets.blocked.push(v);
    else if (v.kind === 'APP') buckets.app.push(v);
    else buckets.mine.push(v);
  }
  return (['shared', 'mine', 'app', 'blocked'] as const)
    .filter((id) => buckets[id].length > 0)
    .map((id) => ({ id, vaults: buckets[id] }));
}

/**
 * What a vault row is called. A person's vault: its name. An app's sandbox:
 * the cartridge's human name first, the vault's own slug beside it — the row
 * reads as a name AND still matches what the Vault Pad calls it (field
 * 2026-09-14, the slug alone read as "a key problem" twice). 🎭 An app id no
 * installed cartridge answers to gets NO invented name: the slug stands alone.
 */
export function vaultLabel(v: Pick<P2PShareableVault, 'displayName' | 'app'>): { primary: string; secondary: string | null } {
  const name = v.app?.name?.trim();
  if (name) return { primary: name, secondary: v.displayName };
  return { primary: v.displayName, secondary: null };
}

/** Past this many vaults the list gets a filter box: below it, one is noise. */
export const VAULT_FILTER_THRESHOLD = 8;

/** Case- and accent-insensitive name match. Empty query keeps everything. */
export function filterVaults(vaults: readonly P2PShareableVault[], query: string): P2PShareableVault[] {
  const q = fold(query);
  // ⚠️ An EQUIVALENT mutant lives here, and it is left in on purpose: removing
  // this line changes nothing observable, because `''.includes('')` is true of
  // every name. It stays for what it costs — folding thirty names on every
  // keystroke of a box that is empty — and because the intent is worth saying.
  if (!q) return [...vaults];
  // Both halves of the label: typing the cartridge's name must find its vault.
  return vaults.filter((v) => fold(v.displayName).includes(q) || fold(v.app?.name ?? '').includes(q));
}

/**
 * 🪤 Folds accents, so typing "creations" finds "Créations". Without it the
 * filter is useless on exactly the French vault names this install has.
 */
function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
}

// ── Tailscale (another network, doc 107) ────────────────────────────────────

/**
 * True when one of the card's addresses is in 100.64.0.0/10, the range
 * Tailscale hands out. Mirrors `main/network/p2p/cardAddresses.ts` — the
 * renderer cannot import main.
 */
export function tailscaleOnCard(addresses: readonly string[]): boolean {
  return addresses.some((a) => {
    const m = /^\/ip4\/(\d{1,3})\.(\d{1,3})\./.exec(a);
    if (!m) return false;
    const b = Number(m[2]);
    return Number(m[1]) === 100 && b >= 64 && b <= 127;
  });
}

/** A Tailscale refusal → the sentence a person can act on; the raw code stays beside it in pro mode. */
export function tailscaleErrorKey(error: string): string {
  if (/^(SIGNATURE_|SIGNER_NOT_TAILSCALE)/.test(error)) return 'p2p.tailscale.signatureRefused';
  if (/^DOWNLOAD_/.test(error) || /fetch failed|timeout|aborted/i.test(error)) return 'p2p.tailscale.downloadFailed';
  if (/^LAUNCH_FAILED/.test(error)) return 'p2p.tailscale.launchFailed';
  if (/^CONNECT_NO_ANSWER/.test(error)) return 'p2p.tailscale.connectNoAnswer';
  // `tailscale up` cannot start a stopped service: the sentence that names the fix.
  if (/failed to connect to local tailscaled|is Tailscale running/i.test(error)) return 'p2p.tailscale.state.daemon-down';
  if (/^NOT_INSTALLED$/.test(error)) return 'p2p.tailscale.state.not-installed';
  return 'p2p.tailscale.failed';
}
