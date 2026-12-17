// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ideTimelineAgentHandlers — the IDE Timeline on the agent door (doc 158 §23):
 * the summary of the coding work in progress, for the orb, Hermes and MCP
 * agents, with the window open or closed.
 *
 * It reads what the window reads (the cockpit's sessions, then `chantier:read`
 * once), builds the same frise with EVERY zone unfolded, and returns the same
 * summary the window's panel shows, in sections, as data; `say` is its spoken
 * form, whole sentences under the orb's 400-character cap (`spokenSummary`).
 * No model, no credit.
 *
 * A read that fails is a refusal that names why, never an empty summary: « no
 * agent at work » said on a read that did not happen is the fabricated quiet.
 *
 * @module components/canvas/builtinApps/ideTimelineAgentHandlers
 */
import type { AgentCallResult } from '../../widgets/cartridgeAgentClients';
import { getCockpitState } from '../cockpit/cockpitStore';
import { cockpitSessions, readChantierOnce, sessionsFromRead } from '../../widgets/chantier/useChantier';
import { buildTimeline } from '../../widgets/chantier/devTimelineModel';
import { lineageFrom } from '../../widgets/chantier/devTimelineFamily';
import { mailFrom } from '../../widgets/chantier/devTimelineMail';
import { viewFrom } from '../../widgets/chantier/devTimelineCustom';
import { laneTitleOf, spokenSummary, summarizeTimeline } from '../../widgets/chantier/devTimelineSummary';
import { fail, type BuiltinHandler } from './todoAgentHandlers';

const done = (result: Record<string, unknown>): AgentCallResult => ({ ok: true, result });

/** The day, as the window opens on it. */
const DAY_HOURS = 24;

export const IDE_TIMELINE_HANDLERS: Record<string, BuiltinHandler> = {
  summary: async (_args, { t }) => {
    const live = cockpitSessions(getCockpitState());
    const read = await readChantierOnce(live, DAY_HOURS);
    if (read.k !== 'ready') return fail(`READ_FAILED: the IDE Timeline could not be read (${read.k === 'error' ? read.code : 'no answer'})`);
    const { sessions } = sessionsFromRead(live, read);
    const settings = viewFrom(read.views);
    const view = buildTimeline({
      commits: read.commits, sessions, docTitles: read.docTitles, now: Date.now(),
      windowMs: (read.windowHours ?? DAY_HOURS) * 3_600_000,
      lineage: lineageFrom(read.lineage),
      custom: settings.k === 'ok' ? settings.view : null,
      // Every zone: a summary of the folded ones too.
      maxLanes: Number.POSITIVE_INFINITY,
    });
    const summary = summarizeTimeline(view, mailFrom(read.mail), lane => laneTitleOf(lane, t));
    return done({ ...summary, say: spokenSummary(summary, t) });
  },
};
