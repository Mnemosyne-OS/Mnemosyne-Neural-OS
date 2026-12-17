// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MyDayHost — opens the My Day screen (doc 282 lot 1): on its own at the first
 * opening of the day (the app starting, or its window coming back to the front
 * on a new day), and whenever OPEN_MY_DAY_EVENT is fired (the dock's button,
 * the voice, the empty-desk line, through SpatialCanvas).
 *
 * Mounted by AgendaCanvasBridge on the primary window only, in its own chunk:
 * one window opens the screen, and the screen stays out of the boot graph.
 *
 * On mount it also takes the old briefing cards off the cockpit
 * (`retireBriefingCards`): they were snapshots kept on disk, and nothing
 * publishes them any more.
 *
 * @module widgets/agenda/myDay/MyDayHost
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { OPEN_MY_DAY_EVENT, setMyDayBadge } from '../../../../lib/plannerDeepLink';
import { readDailyPrefs, readMyDayShownDay, writeMyDayShownDay } from '../dailyPrefs';
import { dayKey } from '../../todo/todoShared';
import { retireBriefingCards } from '../briefingPublish';
import { useAgendaStore } from '../agendaStore';
import { todaysAppointments } from '../briefingModel';
import { autoOpenDue } from './myDayModel';
import { useMyDayClient } from './myDayClient';
import { useWatchDay } from './watchDay';
import { articlesOf, badgeCount, groupHeadlines, isNew } from './watchModel';
import MyDayScreen from './MyDayScreen';

/** How often the badge is recomputed while the screen is closed (appointments end, the day turns). */
const BADGE_TICK_MS = 60_000;

/**
 * The dock's number while the screen is closed (doc 282 §9): the new articles
 * of the modules marked important, the new groups a verdict says touch a
 * topic, and — until the screen was seen today — the appointments still to
 * come. 0 while the screen is open.
 */
function useBadge(open: boolean, now: () => number): void {
  const client = useMyDayClient();
  const agenda = useAgendaStore();
  const [tick, setTick] = useState(() => now());
  const today = dayKey(tick);
  const watch = useWatchDay(today);

  useEffect(() => {
    const id = window.setInterval(() => setTick(now()), BADGE_TICK_MS);
    return () => window.clearInterval(id);
  }, [now]);

  useEffect(() => {
    if (open) { setMyDayBadge(0); return; }
    const state = client.state.status === 'ready' ? client.state.data : null;
    const feeds = client.feeds.status === 'ready' ? client.feeds.data : null;
    const since = state?.settings.lastVisitAt ?? null;
    let importantNew = 0;
    let touchingNew = 0;
    if (state && feeds) {
      for (const m of state.modules) {
        if (m.hidden) continue;
        if (m.type === 'headlines') {
          const groups = groupHeadlines(articlesOf(feeds.sources, feeds.items, ['rss', 'hn-algolia']), tick);
          for (const g of groups) {
            if (!g.articles.some((a) => isNew(a.item, since))) continue;
            if (watch.verdicts.get(g.key)?.kind === 'touche') touchingNew += 1;
            else if (m.important) importantNew += 1;
          }
        } else if (m.important && m.config.sourceId) {
          importantNew += (feeds.items[m.config.sourceId] ?? []).filter((i) => isNew(i, since)).length;
        }
      }
    }
    const seenToday = readMyDayShownDay() === today || (since !== null && dayKey(Date.parse(since)) === today);
    const upcoming = !seenToday && agenda.status === 'ready' ? todaysAppointments(agenda.data.events, tick).length : 0;
    setMyDayBadge(badgeCount({ importantNew, touchingNew, upcomingAppointments: upcoming }));
  }, [open, client, agenda.status, agenda.data.events, tick, today, watch.verdicts]);

  useEffect(() => () => setMyDayBadge(0), []);
}

/** @param now Test seam for the clock. */
export default function MyDayHost({ now = Date.now }: { now?: () => number }) {
  const [open, setOpen] = useState(false);

  const nowRef = useRef(now);
  nowRef.current = now;
  useBadge(open, now);

  useEffect(() => {
    retireBriefingCards();
    /**
     * The first opening of the day. Checked on mount AND each time the window
     * comes back to the front: an app left open overnight is never mounted
     * again, and without the second check it would never show the next day.
     */
    const check = () => {
      if (document.visibilityState === 'hidden') return;
      const today = dayKey(nowRef.current());
      if (!autoOpenDue(readDailyPrefs().myDayAutoOpen, today, readMyDayShownDay())) return;
      // Written BEFORE it shows: a reload the same day must not open it again.
      writeMyDayShownDay(today);
      setOpen(true);
    };
    check();
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_MY_DAY_EVENT, onOpen);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener(OPEN_MY_DAY_EVENT, onOpen);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(<MyDayScreen onClose={() => setOpen(false)} now={now} />, document.body);
}
