// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * assistantDelegate — handing a request to the person's assistant (doc 123 §10,
 * 2026-10-01: « chacun donne un nom à son assistant… et là on donne un ordre »).
 *
 * Three things live here, shared by the orb and the written chat:
 *   1. what KIND of action a request is, from a closed word list (never a model);
 *   2. which kinds the person said « ne plus demander » for (per kind, never
 *      global, and never for an action that leaves the machine);
 *   3. the start chain: installed? gateway up? then the run.
 *
 * Hermes is the engine under the hood; the person talks to the name they chose.
 */

/** What a request does, decided by a closed word list (FR/EN/ES). */
export type AssistantActionKind = 'web' | 'summary' | 'image' | 'external' | 'app' | 'other';
/** The kinds « ne plus demander » may be ticked for. */
export type TrustableKind = 'web' | 'summary' | 'image';
export const TRUSTABLE_KINDS: readonly TrustableKind[] = ['web', 'summary', 'image'];

/** Strip accents + lowercase, so « résume » and « resume » read alike. */
function fold(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Anything that leaves the machine or cannot be taken back. Read FIRST: « cherche
 * un hôtel et réserve-le » is external, whatever else it asks. A false hit here
 * only costs one more question, a miss would skip it — so the list is wide.
 */
const EXTERNAL_RE = /\b(?:envoie\w*|envoy\w*|publie\w*|publi\w*|post\w*|partage\w*|supprim\w*|efface\w*|paie\w*|pay\w*|achete\w*|achat|commande\w*|reserve\w*|mail\w*|e-mail\w*|courriel\w*|tweet\w*|send\w*|sent|publish\w*|share\w*|delete\w*|remove\w*|erase\w*|buy\w*|purchas\w*|order\w*|book\w*|envia\w*|publica\w*|comparte\w*|borra\w*|elimina\w*|paga\w*|compra\w*|reserva\w*|correo\w*)\b/;
const IMAGE_RE = /\b(?:image\w*|imagen\w*|dessin\w*|dessine\w*|illustration\w*|logo\w*|photo\w*|picture\w*|draw\w*|drawing\w*|dibuj\w*|foto\w*|ilustracion\w*)\b/;
const SUMMARY_RE = /\b(?:resum\w*|synthes\w*|summar\w*|recap\w*|tl;?dr)\b/;
/**
 * Driving Mnemosyne's own board and apps: open, show, turn, arrange (doc 149).
 * It is what the person's click does, on this machine, through the agent door
 * that already refuses a licence, a deletion and an unsaid spend — so it never
 * asks (Tony, 2026-10-13: « elle demande de valider à chaque fois, ça sert à
 * rien »). Read AFTER external, image, summary and web: « ouvre Atlas et
 * supprime… » is external, « montre-moi une image » is an image.
 */
// The second line: changing what an app holds (doc 149 §19, Vitrine by voice, 2026-10-13) — « le vase bleu est vendu », « change le prix ».
// ⛔ Never « mets » alone: « mets-moi de la musique » is not an app gesture (journal, 2026-10-13); the noun after it carries it.
const APP_RE = new RegExp(String.raw`\b(?:ouvr\w*|ouvre|ferm\w*|affich\w*|montr\w*|tourn\w*|zoom\w*|range\w*|ranger|eclat\w*|isol\w*|bureau\w*|fenetre\w*|cadre\w*|open\w*|close\w*|show\w*|rotat\w*|turn\w*|arrang\w*|explod\w*|isolat\w*|desktop\w*|window\w*|abr\w*|cierr\w*|muestr\w*|gir\w*|escritorio\w*|ventana\w*`
  + String.raw`|change\w*|modifi\w*|renomm\w*|vendu\w*|disponible\w*|prix|retourn\w*|apercu\w*|previsualis\w*|valid\w*|deplac\w*|edit\w*|renam\w*|preview\w*|sold|available|price\w*|cambi\w*|renombr\w*|vendid\w*|precio\w*|muev\w*`
  // The third line: what the nine cartridges by voice take (2026-10-13) — hide, select, filter, fold, reopen, zoom out, stock.
  // ⛔ Never « libre », « table », « interroge », « relance » alone: « je suis libre ce soir » and « interroge ma mémoire » are not app gestures.
  + String.raw`|cach\w*|masqu\w*|selectionn\w*|filtr\w*|reaffich\w*|coch\w*|decoch\w*|depli\w*|repli\w*|rouvr\w*|dezoom\w*|stock\w*|devis|frise\w*|hasard|pause|revis\w*|quiz\w*|superpos\w*|scene\w*|escena\w*|eclatement\w*|reduis\w*|reduit|diminu\w*|agrandi\w*|recentr\w*|interroge-moi|interroge moi|hide\w*|select\w*|filter\w*|reopen\w*|unzoom\w*|ocult\w*|seleccion\w*`
  // The fourth line: switching a view on or off and moving the camera (God's Eye View by voice, 2026-10-19).
  // ⛔ Never « passe » alone (« qu'est-ce qui se passe ») nor « vol… » (« volume »). ⛔ No « activ… » at all
  // and « emmène » only as « emmène-moi » (verifier, 2026-10-20, on 747 sentences heard this month:
  // « active la webcam » is the gesture camera, « je t'ai activé » and « je vais t'emmener » are conversation).
  + String.raw`|allum\w*|eteins|eteindre|eteign\w*|vole|volez|voler|survol\w*|emmenez?[- ]?moi|passe en|passe au|bascul\w*|enable\w*|disable\w*|fly|flies|flying|switch\w*|enciend\w*|apag\w*|vuela)\b`);
/**
 * Music is an app now (MnemoPlayer, 2026-10-13): « trouve-moi une musique jazzy », « lance une chanson »
 * went to the web search or the chat. Read BEFORE web: a song asked for is played, not searched on the web.
 */
const MUSIC_RE = /\b(?:musique\w*|chanson\w*|playlist\w*|morceau\w*|morceaux|music|song\w*|track\w*|cancion\w*|musica\w*)\b/;
const WEB_RE = /\b(?:cherche\w*|recherche\w*|trouve\w*|google\w*|internet|web|en ligne|search\w*|look\s+up|find\w*|online|busca\w*|investiga\w*)\b/;

export function classifyAssistantAction(request: string): AssistantActionKind {
  const s = fold(request);
  if (EXTERNAL_RE.test(s)) return 'external';
  if (IMAGE_RE.test(s)) return 'image';
  if (SUMMARY_RE.test(s)) return 'summary';
  if (MUSIC_RE.test(s)) return 'app';
  if (WEB_RE.test(s)) return 'web';
  if (APP_RE.test(s)) return 'app';
  return 'other';
}

/** Whether « ne plus demander » may be offered for this kind. */
export function isTrustable(kind: AssistantActionKind): kind is TrustableKind {
  return (TRUSTABLE_KINDS as readonly string[]).includes(kind);
}

// ── « Ne plus demander » — per kind, in this window's storage ──────────────

export const TRUST_STORAGE_KEY = 'mnemo:assistant-trust';
/** Fired on this window when a kind is trusted or asked again. */
export const ASSISTANT_TRUST_EVENT = 'mnemo:assistant-trust-changed';

/**
 * The kinds the person trusted. Anything unreadable (no storage, torn JSON,
 * an unknown kind) trusts NOTHING: a lost choice asks again, never skips.
 */
export function readTrustedKinds(): Set<TrustableKind> {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(TRUST_STORAGE_KEY);
  } catch (err) {
    console.warn('[assistant] trust choices unreadable, every kind asks:', err);
    return new Set();
  }
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((k): k is TrustableKind => typeof k === 'string' && isTrustable(k as AssistantActionKind)));
  } catch (err) {
    console.warn('[assistant] trust choices unreadable, every kind asks:', err);
    return new Set();
  }
}

/** Whether this request may start without the card. External and unknown never do; driving the apps always does. */
export function skipsConfirm(kind: AssistantActionKind, trusted: ReadonlySet<TrustableKind> = readTrustedKinds()): boolean {
  if (kind === 'app') return true;
  return isTrustable(kind) && trusted.has(kind);
}

/** Trust or un-trust one kind. Returns false when the choice could not be written (say it). */
export function setKindTrusted(kind: TrustableKind, on: boolean): boolean {
  const next = readTrustedKinds();
  if (on) next.add(kind); else next.delete(kind);
  try {
    window.localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify([...next]));
  } catch (err) {
    console.warn('[assistant] trust choice not saved:', err);
    return false;
  }
  window.dispatchEvent(new CustomEvent(ASSISTANT_TRUST_EVENT));
  return true;
}

// ── The start chain ──────────────────────────────────────────────────────

/** The doors the chain uses — `window.mnemo.hermes`, narrowed so a test can fake them. */
export interface AssistantDoors {
  status(): Promise<{ success: boolean; data?: { installed: boolean; gatewayRunning: boolean | null }; error?: string }>;
  gatewayStart(req?: { locale?: string }): Promise<{ success: boolean; error?: string }>;
  runStart(req: { input: string; memory?: boolean }): Promise<{ success: boolean; data?: unknown; error?: string }>;
}

/** How long a freshly started gateway may take to answer before it is said not to. */
export const GATEWAY_READY_MS = 45_000;
export const GATEWAY_POLL_MS = 1_000;

export type ReadyResult =
  | { ok: true; started: boolean }
  | { ok: false; error: 'NOT_INSTALLED' | 'STATUS_FAILED' | 'GATEWAY_TIMEOUT' | string };

export type ReadyPhase = 'checking' | 'starting';

/**
 * Make sure the assistant can take a run: installed, gateway answering. Starts
 * the gateway when it sleeps and waits for it, bounded. Never installs: that is
 * a choice the card asks for (« jamais en silence »).
 */
export async function ensureAssistantReady(
  doors: AssistantDoors,
  opts: { locale?: string; onPhase?: (p: ReadyPhase) => void; sleep?: (ms: number) => Promise<void>; now?: () => number } = {},
): Promise<ReadyResult> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  opts.onPhase?.('checking');
  const st = await doors.status();
  if (!st.success || !st.data) return { ok: false, error: 'STATUS_FAILED' };
  if (!st.data.installed) return { ok: false, error: 'NOT_INSTALLED' };
  if (st.data.gatewayRunning === true) return { ok: true, started: false };

  opts.onPhase?.('starting');
  const start = await doors.gatewayStart({ locale: opts.locale });
  // Someone else started it meanwhile: fine, wait for it like ours.
  if (!start.success && start.error !== 'ALREADY_RUNNING' && start.error !== 'ALREADY_MANAGED') {
    return { ok: false, error: start.error ?? 'START_FAILED' };
  }
  const deadline = now() + GATEWAY_READY_MS;
  while (now() < deadline) {
    await sleep(GATEWAY_POLL_MS);
    const again = await doors.status();
    if (again.success && again.data?.gatewayRunning === true) return { ok: true, started: true };
  }
  return { ok: false, error: 'GATEWAY_TIMEOUT' };
}

/** The sentence for a chain that did not reach a run. */
export function failureLine(error: string, name: string, t: (key: string, vars?: Record<string, string | number>) => string): string {
  if (error === 'GATEWAY_TIMEOUT') return t('assistant.failed.timeout', { name });
  return t('assistant.failed.other', { name, error });
}
