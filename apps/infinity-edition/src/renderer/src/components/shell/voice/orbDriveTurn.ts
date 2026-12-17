// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbDriveTurn — what the orb does with main's answer to `orb:drive` (doc 149
 * §19): say a line, or give the sentence back to its old route. Out of
 * VoiceAssistant so the rule is tested and the orb gains no hook.
 *
 * @module components/shell/voice/orbDriveTurn
 */
import { DRIVE_TOTAL_MS } from '../../../../../shared/orb/orbDrive';

type DriveData = NonNullable<Awaited<ReturnType<Window['mnemo']['orb']['drive']>>['data']>;
export interface DriveReply { success: boolean; error?: string; data?: DriveData }
type Searched = NonNullable<DriveData['searched']>;
type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** At most this many tracks are said: the best of the program, the Hub, the Music folder. */
export const SPOKEN_TRACKS = 2;

/** « A, B et C » in the person's language; a language Intl cannot format gets commas. */
function spokenList(items: readonly string[], lang: string): string {
  if (items.length <= 1) return items[0] ?? '';
  try {
    return new Intl.ListFormat(lang, { type: 'conjunction' }).format(items);
  } catch (err) {
    console.warn('[voice] no list format for', lang, err);
    return items.join(', ');
  }
}

/**
 * What the orb says when no app can take the request (doc 149 §19.5): where it
 * searched, then the best tracks it can NAME but not drive (a program, an app
 * of the Hub, songs of the Music folder). A source not read is said as such,
 * never counted as empty.
 */
export function capabilityLine(s: Searched, t: Translate, lang = 'fr'): string {
  const searched = [t('voiceAgent.capability.apps', { count: s.apps })];
  const unread: string[] = [];
  if (s.programs !== null) searched.push(t('voiceAgent.capability.programs', { count: s.programs }));
  else unread.push(t('voiceAgent.capability.programsUnread'));
  if (s.hub !== null) searched.push(t('voiceAgent.capability.hub', { count: s.hub }));
  else unread.push(t('voiceAgent.capability.hubUnread'));
  if (s.music !== null) searched.push(t('voiceAgent.capability.music', { count: s.music }));
  else unread.push(t('voiceAgent.capability.musicUnread'));
  const program = s.tracks.find((x) => x.kind === 'program');
  const hub = s.tracks.find((x) => x.kind === 'hub');
  const songs = s.tracks.filter((x) => x.kind === 'music').map((x) => x.name);
  const tracks = [
    ...(program ? [t('voiceAgent.capability.trackProgram', { name: program.name })] : []),
    ...(hub ? [t('voiceAgent.capability.trackHub', { name: hub.name })] : []),
    ...(songs.length ? [t('voiceAgent.capability.trackMusic', { names: spokenList(songs, lang) })] : []),
  ].slice(0, SPOKEN_TRACKS);
  return [
    t(tracks.length ? 'voiceAgent.capability.searched' : 'voiceAgent.capability.none', { searched: spokenList(searched, lang) }),
    ...tracks,
    ...(unread.length ? [t('voiceAgent.capability.unread', { list: spokenList(unread, lang) })] : []),
  ].join(' ');
}

/** How long the orb waits for main's drive: its whole budget, and a margin for the round trip (rule 9). */
export const ORB_DRIVE_CEILING_MS = DRIVE_TOTAL_MS + 5_000;

/**
 * What the orb says when a correction could apply to several appointments just
 * written and names none of them (doc 168 §12.7): the titles, and the question.
 * Said by the orb itself, no model call: a guess here moves the wrong one.
 */
export function correctionRefusalLine(titles: readonly string[], t: Translate, lang = 'fr'): string {
  return t('voiceAgent.drive.correctionAmbiguous', { titles: spokenList(titles, lang) });
}

/**
 * The sentence goes back to its old route when no app could take it
 * (NOT_DRIVABLE), and — for a sentence the router had sent to the chat —
 * when the planner did not make it a gesture: the apps cannot do it
 * (NO_STEPS), the planner failed, or the door failed. It is then answered as
 * before, nothing said in between: « montre-moi comment faire une tarte » with
 * Atlas open is a question, and « je n'ai pas réussi » would be the wrong
 * answer to it (three of them on 2026-10-13, 10 s each).
 *
 * A plan the app REFUSED is a gesture that failed, never a question: given to
 * the chat, « affiche les poumons » came back « c'est affiché » with nothing on
 * screen (field 2026-10-13, the chat reading the gestures before it). The orb
 * says the failure. Otherwise it says the planner's line.
 *
 * A gesture missing a required detail (NEEDS_DETAIL) is never given back
 * either: the orb asks the planner's question, and the next sentence answers
 * it (orbDriveRoute, notePendingDetail). Given to the chat, « crée une
 * nouvelle scène dans Jardin » was answered « dis Irina… » (2026-10-13/15).
 */
export function driveOutcome(
  r: DriveReply, fromAsk: boolean, t: Translate,
  opts: { viaName?: boolean; lang?: string } = {},
): { givenBack: true } | { givenBack: false; spoken: string } {
  const d = r.success ? r.data : undefined;
  const changedSomething = !!d && d.steps.some((s) => s.ok);
  const planned = d?.error === 'STEP_REFUSED' || d?.error === 'SPEND_REFUSED' || d?.error === 'TIMEOUT' || d?.error === 'NEEDS_DETAIL';
  // Apps FOUND by the words of the request that planned nothing: the search came back empty after all.
  const foundNothing = !!d?.found?.length && d.error === 'NO_STEPS';
  const nothingTakes = d?.error === 'NOT_DRIVABLE' || foundNothing;
  // 🚨 Said with what was searched on the NAME route only (« Irina, … »): the sentence asked her to DO
  // something, and the local agent spent 50 s on nothing (field 2026-10-16). A sentence the router took
  // for a question still goes back to the chat: « montre-moi comment faire une tarte » is a question.
  if (nothingTakes && opts.viaName && !fromAsk && d?.searched) {
    return { givenBack: false, spoken: capabilityLine(d.searched, t, opts.lang) };
  }
  const givenBack = nothingTakes || (fromAsk && !changedSomething && !planned && !d?.ok);
  if (givenBack) return { givenBack: true };
  // The app's own line first: the verdict and the next question of a review are the app's state, never the planner's guess.
  const spoken = d?.spoken ? d.spoken
    : d?.ok ? (d.say || t('voiceAgent.drive.done'))
    : d?.error === 'NEEDS_DETAIL' ? (d.ask || t('voiceAgent.drive.cannot'))
    : d?.error === 'NO_STEPS' ? (d.say || t('voiceAgent.drive.cannot'))
    : t('voiceAgent.drive.failed');
  return { givenBack: false, spoken };
}

/** The app journal's line for one drive: outcome, recipe or not, times, each step, the reason. */
export function driveLogLine(r: DriveReply): string {
  const d = r.success ? r.data : undefined;
  if (!d) return `[voice] drive door failed: ${r.error ?? 'unknown'}`;
  const steps = d.steps.map((s) => `${s.action}${s.ok ? '' : `✗${s.error ?? ''}`}`).join(',') || '-';
  const found = d.found?.length ? ` found=${d.found.join(',')}` : '';
  const n = (v: number | null) => (v === null ? 'unread' : String(v));
  const searched = d.searched
    ? ` · searched apps=${d.searched.apps} programs=${n(d.searched.programs)} hub=${n(d.searched.hub)} music=${n(d.searched.music)} tracks=${d.searched.tracks.map((x) => `${x.kind}:${x.name}`).join(',') || 'none'}`
    : '';
  return `[voice] drive ${d.ok ? 'ok' : d.error}${d.replayed ? ' (recipe)' : ''}${d.repaired ? ' (repaired)' : ''}${found} plan=${d.planMs}ms run=${d.runMs}ms steps=${steps}${d.detail ? ` — ${d.detail.slice(0, 200)}` : ''}${searched}`;
}
