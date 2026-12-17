// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbCapabilities — what this machine can do, searched BEFORE the orb says it
 * cannot (doc 149 §19.5).
 *
 * Field, 2026-10-16 03:04: « mets de la musique relaxante » with MnemoPlayer
 * installed and closed. The router took it for a question (the chat talked
 * back), then « Irina, mets de la musique relaxante » reached the drive, which
 * answered NOT_DRIVABLE (no app NAMED, none open) and the local agent spent
 * 50 s and five tool calls on `completed (0 file(s))`. MnemoPlayer declares
 * `playMusic`, `search` and the sentence « joue ma musique »: the machine knew,
 * nobody asked it.
 *
 * Two halves, both lexical, no model:
 *
 *   1. capabilityApps — the INSTALLED apps (closed ones included) whose own
 *      declarations hold the words of the request. Found apps join the
 *      planner's scope, and the drive runs as for a named app.
 *   2. searchElsewhere — what the orb cannot drive by voice but can NAME: a
 *      program of the OS shelf, an app of the Hub that is not installed, a file
 *      of the Music folder. Said with what was searched when nothing drives.
 *
 * 🚨 The vocabulary is CLOSED, as on the empty-desktop line (doc 113): only
 *    words an app DECLARES can match, which is what makes silence possible.
 *    Declared = its keywords, the sentences of its « À dire » card
 *    (`voiceCommands`, every language: the only place « musique » exists for
 *    MnemoPlayer in French) and the words of its action ids. Its descriptions
 *    and action summaries are prose: they rank, they never bring an app into
 *    the scope alone (doc 113 §15.2, a single word of someone's prose).
 * 🚨 Matched by intentMatch, the line's own brick: the noise cap (a word that
 *    reaches more than three apps stops counting) and the declared/prose weights
 *    are the ones measured there.
 * 🪤 A voice sentence carries EXAMPLE values (« prépare une réponse à Léa :
 *    merci beaucoup », « note que Léa adore le jazz »): what follows a colon, a
 *    quote or the first capitalised word after the first is the example, not
 *    the app's domain. Measured: « merci » proposed MnemoPlayer, and « mets du
 *    jazz » proposed L'Archipel CRM next to it.
 * 🎭 A source that could not be read is `null` — « not read », never zero.
 *
 * Pure. Imports the line's pure modules (no window, no React).
 *
 * @module shared/orb/orbCapabilities
 */
import { buildEntry, foldVocabulary, matchIntent } from '../../renderer/src/lib/intentMatch';
import { descriptionVocabulary, keywordVocabulary, lendableTerms } from '../../renderer/src/lib/intentDescription';
import { fold } from './orbText';
import type { DriveApp } from './orbDrive';

/** An app's search words, folded and space-joined (the shape buildEntry takes). */
export interface CapabilityVocabulary {
  /** Keywords, voice sentences, action ids: what the author DECLARED the app does. */
  declared: string;
  /** Descriptions and action summaries: ranks, never enough alone. */
  prose: string;
}

/** At most this many apps join the scope from one search. */
export const MAX_FOUND = 2;
/** At most this many tracks of each source are said. */
export const MAX_TRACKS = 2;
/** The languages a voice sentence lends words in: the ones lendableTerms filters. */
const VOICE_LANGS = new Set(['fr', 'en', 'es']);

/**
 * Words a voice sentence is built from and that say nothing of the app: the
 * imperative it starts with, politeness, the first person of a report. Folded
 * as foldTerm folds (plural « s » off). The description filter holds the
 * grammar and the ecosystem's filler; these are the voice card's own.
 */
const VOICE_FILLER = new Set(foldVocabulary([
  'joue jouer lance lancer affiche afficher ajoute ajouter rajoute passe passer coupe couper monte monter baisse baisser',
  'prepare preparer change changer active activer desactive desactiver enleve enlever retire retirer remets remettre',
  'fais faire efface supprime demande montre-moi dis-moi merci beaucoup suis etais etait avais avait avons avez vais',
  'voudrais aimerais faut quelque chose note noter',
  'play plays add adds turn turns tell prepare change switch move mark please thanks thank what whats',
  'pon pone reproduce reproducir anade anadir agrega agregar sube subir baja bajar cambia cambiar apaga apagar',
  'enciende encender prepara preparar quita quitar marca marcar dime cuantos cuantas gracias favor anota anotar',
].join(' ')));

/** The words of a sentence the search compares, folded (« cœur » → « coeur ») and filtered. */
export function contentTerms(text: string): string[] {
  return lendableTerms(fold(text)).filter((t) => !VOICE_FILLER.has(t));
}

/** The same, down to three letters: a program is often called by a short name (« VLC », « OBS »). */
export function nameTerms(text: string): string[] {
  return lendableTerms(fold(text), 3).filter((t) => !VOICE_FILLER.has(t));
}

/**
 * What one voice sentence lends: the part before a colon, a quote or the
 * first capitalised word after the first, where the example value starts
 * (« note que Léa adore le jazz » lends nothing, « mets ma playlist Jazz du
 * dimanche » lends « playlist »). English « I » is a pronoun, not a name.
 */
export function voiceSentenceTerms(sentence: string): string[] {
  const head = sentence.split(/[:«»"“”]/)[0] ?? '';
  const toks = head.split(/\s+/).filter(Boolean);
  const cut = toks.findIndex((tok, i) => i > 0 && tok !== 'I' && /^\p{Lu}/u.test(tok));
  return contentTerms((cut < 0 ? toks : toks.slice(0, cut)).join(' '));
}

function voiceTerms(manifest: Record<string, unknown>): string[] {
  const table = manifest.voiceCommands;
  if (!table || typeof table !== 'object' || Array.isArray(table)) return [];
  const out: string[] = [];
  for (const [lang, list] of Object.entries(table as Record<string, unknown>)) {
    if (!VOICE_LANGS.has(lang) || !Array.isArray(list)) continue;
    for (const s of list) if (typeof s === 'string') out.push(...voiceSentenceTerms(s));
  }
  return out;
}

function actionList(manifest: Record<string, unknown>): Array<{ id: string; summary: string }> {
  const raw = manifest.agentActions;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((a) => {
    const o = (a && typeof a === 'object' ? a : {}) as { id?: unknown; summary?: unknown };
    return typeof o.id === 'string' ? [{ id: o.id, summary: typeof o.summary === 'string' ? o.summary : '' }] : [];
  });
}

/**
 * An app's search words, from its manifest only — never a row written by hand
 * for someone else's app (doc 113: inventing keywords for a third party's
 * cartridge is how the search would confidently pick the wrong one).
 */
export function capabilityVocabulary(manifest: Record<string, unknown> | undefined): CapabilityVocabulary {
  const m = manifest ?? {};
  const declared = new Set<string>();
  for (const t of keywordVocabulary(m).split(' ')) if (t) declared.add(fold(t));
  for (const t of voiceTerms(m)) declared.add(t);
  const actions = actionList(m);
  // The id is camelCase: « playMusic » declares « music ».
  for (const a of actions) for (const t of contentTerms(a.id.replace(/([a-z])([A-Z])/g, '$1 $2'))) declared.add(t);
  const prose = new Set<string>();
  for (const lang of VOICE_LANGS) for (const t of descriptionVocabulary(m, lang).split(' ')) if (t && !VOICE_FILLER.has(fold(t))) prose.add(fold(t));
  for (const a of actions) for (const t of contentTerms(a.summary)) prose.add(t);
  for (const t of declared) prose.delete(t);
  return { declared: [...declared].join(' '), prose: [...prose].join(' ') };
}

/** Built-ins are never found: the To-do, the Agenda and Notes have their own words (DOMAIN_WORDS), and the board is not an app. */
const BUILT_IN = /^@mnemosyne\//;

export interface FoundApps {
  /** Apps whose DECLARED words hold the request: they join the planner's scope. */
  found: DriveApp[];
  /** Per found app, the words of the request that put it there. */
  because: Record<string, string[]>;
  /** Apps only their prose matched: named in the journal, never driven. */
  weak: Array<{ cartridgeId: string; because: string[] }>;
}

/**
 * The apps whose own declarations hold the request. An OPEN app the words
 * match is already in front of the planner (driveScope shows the open ones):
 * a closed app is never added beside it, so « fais tourner le cœur » with
 * Atlas open does not bring Molecule (« tourner ») in.
 */
export function capabilityApps(text: string, apps: readonly DriveApp[]): FoundApps {
  const none: FoundApps = { found: [], because: {}, weak: [] };
  const usable = apps.filter((a) => !a.error && (a.actions ?? []).length > 0 && a.vocabulary && !BUILT_IN.test(a.cartridgeId));
  if (!usable.length) return none;
  // No label: the app's NAME is namedApps' job, with its own rules (« Parts » is « part », a word of every sentence).
  const entries = usable.map((a) => buildEntry({
    id: a.cartridgeId, label: '', icon: '', kind: 'installed', appId: a.cartridgeId,
    vocabulary: a.vocabulary!.declared, description: a.vocabulary!.prose,
  }));
  const out = matchIntent(fold(text), entries, { limit: entries.length });
  if (out.state !== 'searched' || !out.matches.length) return none;
  const byId = new Map(usable.map((a) => [a.cartridgeId, a]));
  const declared = out.matches.filter((m) => m.declared);
  const weak = out.matches.filter((m) => !m.declared).map((m) => ({ cartridgeId: m.entry.id, because: m.because }));
  if (declared.some((m) => byId.get(m.entry.id)?.open)) return { ...none, weak };
  const best = declared[0]?.score ?? 0;
  const top = declared.filter((m) => m.score === best).slice(0, MAX_FOUND);
  return {
    found: top.map((m) => byId.get(m.entry.id)!).filter(Boolean),
    because: Object.fromEntries(top.map((m) => [m.entry.id, m.because])),
    weak,
  };
}

// ── What the orb cannot drive, but can name ────────────────────────────────

/** A program of the OS shelf (main/externalApps). */
export interface ProgramSource { name: string }
/** An app of the Hub catalogue (main/license/catalogClient). */
export interface HubSource { id: string; name: string; displayName?: string; description?: string }
/** The Music folder: how many songs, and their names (file and folder names, no extension). */
export interface MusicSource { total: number; names: readonly string[] }

/** The three sources; `null` = not read (failed, or not read yet). */
export interface CapabilitySources {
  programs: readonly ProgramSource[] | null;
  hub: readonly HubSource[] | null;
  music: MusicSource | null;
}

export interface Track {
  kind: 'program' | 'hub' | 'music';
  name: string;
  because: string[];
}

/** What was searched, and what was found there. A count of `null` is a source not read. */
export interface CapabilitySearch {
  /** Installed apps whose actions were searched (built-ins aside). */
  apps: number;
  programs: number | null;
  hub: number | null;
  music: number | null;
  tracks: Track[];
}

/** Past this many programs or Hub apps, a word stops telling them apart (« microsoft », « windows »). */
const NOISE = 3;

/**
 * Entries of one source whose name (or description) holds a word of the
 * request: name words count 2, description words 1, a word reaching more than
 * `noise` entries counts nothing. Best first, at most MAX_TRACKS.
 */
function rank<T>(
  terms: readonly string[], items: readonly T[], nameOf: (x: T) => string, proseOf: (x: T) => string = () => '', noise = NOISE,
): Array<{ item: T; because: string[] }> {
  const want = new Set(terms);
  if (!want.size) return [];
  const rows = items.map((item) => {
    const name = new Set(foldVocabulary(fold(nameOf(item))));
    const prose = new Set(lendableTerms(fold(proseOf(item))));
    return { item, name, prose };
  });
  const reach = new Map<string, number>();
  for (const r of rows) for (const t of want) if (r.name.has(t) || r.prose.has(t)) reach.set(t, (reach.get(t) ?? 0) + 1);
  const scored: Array<{ item: T; because: string[]; score: number }> = [];
  for (const r of rows) {
    let score = 0;
    const because: string[] = [];
    for (const t of want) {
      if ((reach.get(t) ?? 0) > noise) continue;
      if (r.name.has(t)) { score += 2; because.push(t); } else if (r.prose.has(t)) { score += 1; because.push(t); }
    }
    if (score > 0) scored.push({ item: r.item, because, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, MAX_TRACKS).map(({ item, because }) => ({ item, because }));
}

/**
 * The wider search: programs by their name, the Hub's apps that are NOT
 * installed by their name and description, the Music folder by its file names.
 * `installed` holds the ids AND names of what is installed, so the Hub never
 * proposes what is already here.
 */
export function searchElsewhere(text: string, apps: number, sources: CapabilitySources, installed: ReadonlySet<string>): CapabilitySearch {
  const terms = nameTerms(text);
  const tracks: Track[] = [];
  if (sources.programs) {
    for (const { item, because } of rank(terms, sources.programs, (p) => p.name)) tracks.push({ kind: 'program', name: item.name, because });
  }
  if (sources.hub) {
    const notHere = sources.hub.filter((h) => !installed.has(h.id) && !installed.has(fold(h.name)) && !installed.has(fold(h.displayName ?? '')));
    for (const { item, because } of rank(terms, notHere, (h) => h.displayName || h.name, (h) => h.description ?? '')) {
      tracks.push({ kind: 'hub', name: item.displayName || item.name, because });
    }
  }
  if (sources.music) {
    // No noise cap here: a word that names eight songs (« Kill Bill », eight renders) names what was asked.
    for (const { item, because } of rank(terms, sources.music.names, (n) => n, () => '', Infinity)) tracks.push({ kind: 'music', name: item, because });
  }
  return {
    apps,
    programs: sources.programs ? sources.programs.length : null,
    hub: sources.hub ? sources.hub.length : null,
    music: sources.music ? sources.music.total : null,
    tracks,
  };
}

/** The journal's summary of a search: counts, and each track with its words. */
export function searchLogLine(s: CapabilitySearch): string {
  const n = (v: number | null) => (v === null ? 'unread' : String(v));
  const tracks = s.tracks.map((t) => `${t.kind}:${t.name.slice(0, 60)}(${t.because.join('+')})`).join(' ') || 'none';
  return `searched apps=${s.apps} programs=${n(s.programs)} hub=${n(s.hub)} music=${n(s.music)} tracks=${tracks}`;
}
