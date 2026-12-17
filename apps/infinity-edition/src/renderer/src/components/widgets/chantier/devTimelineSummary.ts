// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devTimelineSummary — the IDE Timeline as a structured summary (doc 158 §23).
 *
 * Tony, in front of the frise: « ça reste fouillis ; ce qui serait bien c'est
 * que Mnemosyne OS puisse me faire un résumé des tâches en cours », then, the
 * first summary heard: « faudrait un résumé qui soit structuré ». The summary
 * is COMPUTED from the frise's own data, with no model and no cost, and comes
 * in sections: who waits for the person; per zone where agents work, WHICH
 * agents (their session titles say what they do) and the last commit there;
 * the sessions that saw a red test; the mail that waits; the declared plans;
 * the activity of the window.
 *
 * Two renderings of one summary. The window draws the sections (ChantierSummary).
 * The voice gets `spokenSummary`: the orb reads an action's `say` word for word
 * and cuts it at 400 characters (orbDrive SPOKEN_MAX), so the spoken text is
 * built sentence by sentence, most urgent first, and STOPS at the last whole
 * sentence that fits, never mid-word. The agent door also returns the sections
 * as data, for Hermes and MCP agents.
 *
 * Three rules it keeps:
 * - A fact not read is NOT a zero: no mailbox read says nothing about mail,
 *   never « no message ».
 * - « Saw a red test » stays « saw », never « broke » (§22).
 * - A plan is DECLARED by an agent (§21.3): it is said as declared.
 *
 * Pure: the window, the door and the tests call it.
 *
 * @module widgets/chantier/devTimelineSummary
 */
import { planProgress } from './devTimelineCustom';
import { pendingFor, type MailItem } from './devTimelineMail';
import type { Lane, LaneSession, TimelineView } from './devTimelineModel';
import { lastRun } from './devTimelineTestRuns';

export interface SummaryAgent {
  session: string;
  title: string;
  status: 'waiting' | 'live';
  seenAt: number | null;
}

export interface SummaryZone {
  key: string;
  name: string;
  /** The agents that wait or were seen in the last minutes, waiting first. */
  agents: SummaryAgent[];
  /** The newest commit of the zone in the window; null when none. */
  lastCommit: { subject: string; at: number } | null;
  commits: number;
  /** The declared plan's progress; null when no plan. */
  plan: { done: number; total: number } | null;
}

export interface SummaryPerson {
  session: string;
  title: string;
  zone: string;
}

export interface TimelineSummary {
  /** The window the frise read, in hours. */
  windowHours: number;
  commits: number;
  /** Agents that ask for the person. */
  waiting: Array<SummaryPerson & { seenAt: number | null }>;
  /** Zones where an agent waits or was seen in the last minutes, busiest first. */
  active: SummaryZone[];
  /** The zones with the most commits in the window, at most three. */
  busiest: Array<{ name: string; commits: number }>;
  /** Sessions whose LAST test run is red. */
  red: Array<SummaryPerson & { failed: number | null; failing: string[] }>;
  /** Messages addressed to a robot on the frise and not delivered yet; null = the mailbox was not read. */
  mailWaiting: number | null;
  /** The declared plans, by zone. */
  plans: Array<{ zone: string; done: number; total: number }>;
}

/** A robot's name: its title, else the start of its id. */
const titleOf = (s: LaneSession) => s.input.title || s.input.session.slice(0, 8);
const MAX_SUBJECT = 90;
const BUSIEST = 3;

/**
 * The summary of a frise. `zoneName` is the window's own lane title (doc
 * title, folder, or the agents' name for it), so the summary says what the
 * frise shows.
 */
export function summarizeTimeline(view: TimelineView, mail: readonly MailItem[] | null, zoneName: (l: Lane) => string): TimelineSummary {
  const waiting: TimelineSummary['waiting'] = [];
  const red: TimelineSummary['red'] = [];
  const active: SummaryZone[] = [];
  const plans: TimelineSummary['plans'] = [];
  const byCommits: Array<{ name: string; commits: number }> = [];
  let mailWaiting: number | null = mail === null ? null : 0;

  for (const lane of view.lanes) {
    const name = zoneName(lane);
    const agents: SummaryAgent[] = [];
    for (const s of lane.sessions) {
      if (s.status === 'waiting' || s.status === 'live') {
        agents.push({ session: s.input.session, title: titleOf(s), status: s.status, seenAt: s.input.seenAt });
        if (s.status === 'waiting') waiting.push({ session: s.input.session, title: titleOf(s), zone: name, seenAt: s.input.seenAt });
      }
      const run = lastRun(s.input.read?.tests);
      if (run?.outcome === 'red') red.push({ session: s.input.session, title: titleOf(s), zone: name, failed: run.failed, failing: run.failing });
      if (mail !== null && mailWaiting !== null) mailWaiting += pendingFor(mail, { session: s.input.session, title: s.input.title }).length;
    }
    const newest = lane.commits.reduce<Lane['commits'][number] | null>((a, c) => (a === null || c.at > a.at ? c : a), null);
    const plan = planProgress(lane.custom?.plan ?? []);
    if (plan) plans.push({ zone: name, ...plan });
    if (lane.commits.length > 0) byCommits.push({ name, commits: lane.commits.length });
    if (agents.length > 0) {
      agents.sort((a, b) => (a.status === b.status ? 0 : a.status === 'waiting' ? -1 : 1));
      active.push({
        key: lane.zone.key, name, agents,
        lastCommit: newest ? { subject: newest.subject.slice(0, MAX_SUBJECT), at: newest.at } : null,
        commits: lane.commits.length, plan,
      });
    }
  }
  const waitingIn = (z: SummaryZone) => z.agents.filter(a => a.status === 'waiting').length;
  active.sort((a, b) => waitingIn(b) - waitingIn(a) || b.agents.length - a.agents.length);
  byCommits.sort((a, b) => b.commits - a.commits);
  return {
    windowHours: Math.round((view.to - view.from) / 3_600_000),
    commits: view.commitCount,
    waiting, active, busiest: byCommits.slice(0, BUSIEST), red, mailWaiting, plans,
  };
}

type T = (key: string, vars?: Record<string, string | number>) => string;

/** A lane's name as the frise writes it: the window and the door say the same one. */
export function laneTitleOf(lane: Lane, t: T): string {
  if (lane.zone.kind === 'none') return t('chantier.laneNone');
  if (lane.zone.kind === 'doc') return lane.zone.name || t('chantier.laneDoc', { n: lane.zone.doc ?? 0 });
  return lane.zone.name;
}

/** `a, b and N more`: at most `limit` names said, the rest is a count. */
export function namesOf(list: readonly string[], t: T, limit = 3): string {
  const shown = list.slice(0, limit).join(', ');
  return list.length > limit ? t('chantier.summary.andMore', { names: shown, n: list.length - limit }) : shown;
}

/** What the orb may say at most: its own cap (orbDrive SPOKEN_MAX, 400) with room to spare. */
export const SPOKEN_BUDGET = 380;

/**
 * The summary for the ear: most urgent first, short names, and only whole
 * sentences, the last one that fits `budget` ending the text. Nothing moving
 * is said as such, never silence.
 */
export function spokenSummary(s: TimelineSummary, t: T, budget = SPOKEN_BUDGET): string {
  const tn = (key: string, n: number, vars: Record<string, string | number> = {}) => t(n === 1 ? `${key}One` : key, { ...vars, n });
  const sentences: string[] = [];
  if (s.waiting.length > 0) sentences.push(tn('chantier.summary.waiting', s.waiting.length, { names: namesOf(s.waiting.map(w => w.title), t, 2) }));
  sentences.push(s.active.length > 0
    ? t('chantier.summary.active', { zones: namesOf(s.active.map(z => tn('chantier.summary.zoneAgents', z.agents.length, { zone: z.name })), t, 3) })
    : t('chantier.summary.quiet'));
  if (s.red.length > 0) sentences.push(tn('chantier.summary.red', s.red.length, { names: namesOf(s.red.map(r => r.title), t, 1) }));
  if (s.mailWaiting !== null && s.mailWaiting > 0) sentences.push(tn('chantier.summary.mail', s.mailWaiting));
  sentences.push(tn('chantier.summary.commits', s.commits, { hours: s.windowHours }));
  let out = '';
  for (const sentence of sentences) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (next.length > budget) break;
    out = next;
  }
  // A first sentence longer than the budget is cut at a word, never left out: silence is worse.
  return out || (sentences[0] ?? '').slice(0, budget).replace(/\s+\S*$/, '…');
}
