// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WatchModule — the web modules of the My Day screen (doc 282 §4.2, §5, §6):
 *   - `feed`: one RSS/Atom source;
 *   - `hf`: one Hugging Face author, releases folded over their variants;
 *   - `models`: OpenRouter's model list, price and context;
 *   - `headlines`: every RSS source, grouped by subject, sorted by the
 *     verdicts when the person ran them.
 *
 * Three states: the source not read yet, an error said with its reason (the
 * stored articles stay shown under it), the list. It reports what it shows to
 * the screen, which freezes the day (doc 282 §7).
 *
 * @module widgets/agenda/myDay/WatchModule
 */
import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import CostLine from '../../../model/CostLine';
import type { FrozenModule, KeptItem, MyDayModule } from '../../../../../../shared/myDay/myDayTypes';
import type { FeedsView } from './myDayClient';
import { articlesOf, groupHeadlines, isNew, itemKey, keptOf, type WatchArticle } from './watchModel';
import { orderByVerdict, type Verdict } from './judgeModel';
import { useWatchDay, type WatchDayState } from './watchDay';
import { CreditPacksWhen } from '../../wallet/CreditPacks';
import ItemRow from './ItemRow';
import ModuleFrame, { type FrameActions } from './ModuleFrame';

/** Rows shown before « Tout voir ». */
const SHOWN = 8;
const HEADLINE_FORMATS = ['rss', 'hn-algolia'];

/** The judging pass was refused for want of credit and nothing runs now: the packs come once, under the module. */
function judgeRefused(watch: WatchDayState): boolean {
  return watch.credit?.pass === 'judge' && watch.running === null;
}

export interface Gestures {
  liked: ReadonlySet<string>;
  starred: ReadonlySet<string>;
  like: (item: Omit<KeptItem, 'at'>, on: boolean) => void;
  star: (item: Omit<KeptItem, 'at'>, on: boolean) => void;
}

export default function WatchModule({ module, feeds, lastVisitAt, day, now, gestures, frame, first, last, report, onRefresh, onJudge, topicsCount, judgedCount }: {
  module: MyDayModule;
  feeds: FeedsView;
  lastVisitAt: string | null;
  day: string;
  now: number;
  gestures: Gestures;
  frame: FrameActions;
  first: boolean;
  last: boolean;
  report: (frozen: FrozenModule) => void;
  onRefresh: (sourceIds: string[]) => void;
  /** headlines only: run the verdicts. Absent when no topic is written. */
  onJudge?: () => void;
  topicsCount: number;
  /** headlines: how many subjects one sorting pass reads (the rest are said as not read). */
  judgedCount?: number;
}) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const watch = useWatchDay(day);
  const source = module.config.sourceId ? feeds.sources.find((s) => s.id === module.config.sourceId) : undefined;
  const status = source ? feeds.status[source.id] : undefined;

  const rows = useMemo(function rowsImpl() {
    if (module.type === 'headlines') {
      const groups = orderByVerdict(groupHeadlines(articlesOf(feeds.sources, feeds.items, HEADLINE_FORMATS), now), watch.verdicts);
      // A group is born with its first article, so none is ever skipped here.
      return groups.flatMap((g) => {
        const a = g.articles[0];
        if (!a) return [];
        const v = watch.verdicts.get(g.key);
        return [{
          key: g.key, article: a, title: g.title,
          meta: g.sources > 1 ? t('myDay.sources', { count: g.sources }) : a.sourceLabel,
          when: g.latest, fresh: g.articles.some((x) => isNew(x.item, lastVisitAt)), verdict: v,
        }];
      });
    }
    if (!source) return [];
    return (feeds.items[source.id] ?? []).map((item) => {
      const a: WatchArticle = { sourceId: source.id, sourceLabel: source.label, item };
      const m = item.meta ?? {};
      const meta = module.type === 'hf'
        ? [m.task, m.variants, typeof m.downloads === 'number' ? t('myDay.hf.downloads', { count: m.downloads }) : null].filter(Boolean).join(' · ')
        : module.type === 'models'
          ? [m.inPerM !== undefined ? t('myDay.models.price', { in: String(m.inPerM), out: String(m.outPerM ?? '—') }) : null,
            typeof m.context === 'number' ? t('myDay.models.context', { count: Math.round(m.context / 1000) }) : null].filter(Boolean).join(' · ')
          : undefined;
      return { key: itemKey(source.id, item.id), article: a, title: item.title, meta, when: item.published ?? item.seenAt, fresh: isNew(item, lastVisitAt), verdict: undefined as Verdict | undefined };
    });
  }, [module.type, feeds, source, now, lastVisitAt, watch.verdicts, t]);

  // Headlines: groups « aucun » fold under one line (doc 282 §6.2). Once a sort ran,
  // the subjects it did not read fold too, counted apart: shown at the top, they would
  // read as subjects that passed the sort.
  const sorted = module.type === 'headlines' && watch.verdicts.size > 0;
  const visible = module.type === 'headlines'
    ? rows.filter((r) => r.verdict?.kind !== 'aucun' && (!sorted || r.verdict !== undefined))
    : rows;
  const folded = rows.filter((r) => r.verdict?.kind === 'aucun').length;
  const unread = sorted ? rows.filter((r) => r.verdict === undefined).length : 0;
  const shown = all ? visible : visible.slice(0, SHOWN);
  const touching = rows.filter((r) => r.verdict?.kind === 'touche').length;

  const title = titleOf(module, source, t);

  useEffect(function reportRows() {
    report({
      id: module.id, type: module.type, title,
      lines: rows.slice(0, 60).map((r) => ({
        text: r.title, key: r.key, ...(r.article.item.link ? { link: r.article.item.link } : {}),
        ...(r.meta ? { note: r.meta } : {}),
        ...(r.verdict ? { verdict: r.verdict.kind, ...(r.verdict.kind === 'touche' ? { topic: r.verdict.topic, quote: r.verdict.quote } : {}) } : {}),
      })),
    });
  }, [rows, module.id, module.type, title, report]);

  const refreshIds = module.type === 'headlines'
    ? feeds.sources.filter((s) => s.enabled && HEADLINE_FORMATS.includes(s.format)).map((s) => s.id)
    : source ? [source.id] : [];

  const count = countOf(module.type, touching, rows, t);

  let body: React.ReactNode;
  if (module.type !== 'headlines' && !source) {
    body = <p className="my-day-note" data-testid="my-day-source-missing">{t('myDay.sourceMissing')}</p>;
  } else if (module.type === 'headlines' && refreshIds.length === 0) {
    body = <p className="my-day-note" data-testid="my-day-no-feeds">{t('myDay.noFeeds')}</p>;
  } else if (rows.length === 0 && (!status || !status.lastRunAt) && module.type !== 'headlines') {
    body = <p className="my-day-note" data-testid="my-day-reading">{t('myDay.reading')}</p>;
  } else {
    body = (
      <WatchBody module={module} status={status} rows={rows} visible={visible} shown={shown} folded={folded} unread={unread}
        judgedCount={judgedCount} all={all} setAll={setAll} watch={watch} gestures={gestures} t={t} />
    );
  }

  return (
    <ModuleFrame module={module} title={title} count={count} frame={frame} first={first} last={last}
      actions={<WatchActions module={module} watch={watch} rows={rows} refreshIds={refreshIds} topicsCount={topicsCount}
        onJudge={onJudge} onRefresh={onRefresh} t={t} />}>
      {body}
    </ModuleFrame>
  );
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** One row of a watch module, whichever source it came from. */
interface WatchRow {
  key: string;
  article: WatchArticle;
  title: string;
  meta: string | undefined;
  when: string;
  fresh: boolean;
  verdict: Verdict | undefined;
}

/** The module's name: the headlines, the models, an author's releases, or the source's own label. */
function titleOf(module: MyDayModule, source: FeedsView['sources'][number] | undefined, t: Translate): string {
  return module.type === 'headlines' ? t('myDay.mod.headlines')
    : module.type === 'models' ? t('myDay.mod.models')
      : module.type === 'hf' ? t('myDay.mod.hfTitle', { author: module.config.author ?? source?.label ?? '' })
        : source?.label ?? t('myDay.mod.feed');
}

/** What the module's head counts: the subjects that touch a topic among all of them, or the rows. */
function countOf(type: MyDayModule['type'], touching: number, rows: readonly WatchRow[], t: Translate): string | null {
  return type === 'headlines'
    ? (touching > 0 ? t('myDay.headlines.count', { touching, total: rows.length }) : t('myDay.headlines.total', { count: rows.length }))
    : rows.length > 0 ? String(rows.length) : null;
}

/**
 * The rows and what is said around them: the source's error, nothing yet, the
 * subjects not sorted, what the read left out or cut, « Tout voir » and the
 * folded ones, the sort's cost, its error, the credit packs.
 */
function WatchBody({ module, status, rows, visible, shown, folded, unread, judgedCount, all, setAll, watch, gestures, t }: {
  module: MyDayModule;
  status: FeedsView['status'][string] | undefined;
  rows: readonly WatchRow[];
  visible: readonly WatchRow[];
  shown: readonly WatchRow[];
  folded: number;
  unread: number;
  judgedCount?: number;
  all: boolean;
  setAll: (update: (v: boolean) => boolean) => void;
  watch: WatchDayState;
  gestures: Gestures;
  t: Translate;
}) {
  return (
    <>
      {status?.lastError && (
        <p className="my-day-error" data-testid="my-day-source-error">{t('myDay.sourceError', { error: status.lastError })}</p>
      )}
      {rows.length === 0 && !status?.lastError && <p className="my-day-note">{t('myDay.nothingYet')}</p>}
      <ul className="my-day-items">
        {shown.map((r) => {
          const kept = keptOf(r.article, r.verdict?.kind === 'touche' ? { topic: r.verdict.topic, quote: r.verdict.quote } : undefined);
          const key = module.type === 'headlines' ? r.key : kept.key;
          const k = { ...kept, key };
          return (
            <ItemRow key={r.key} itemKey={key} title={r.title} link={r.article.item.link} image={r.article.item.image} summary={r.article.item.summary} meta={r.meta} when={r.when}
              isNew={r.fresh} verdict={r.verdict}
              liked={gestures.liked.has(key)} starred={gestures.starred.has(key)}
              onLike={() => gestures.like(k, !gestures.liked.has(key))}
              onStar={() => gestures.star(k, !gestures.starred.has(key))} />
          );
        })}
      </ul>
      {unread > 0 && <p className="my-day-more" data-testid="my-day-unjudged">{t('myDay.headlines.unjudged', { count: unread, max: judgedCount ?? 0 })}</p>}
      {status?.lastLeftOut ? <p className="my-day-more" data-testid="my-day-left-out">{t('myDay.leftOut', { count: status.lastLeftOut })}</p> : null}
      {status?.lastCut ? <p className="my-day-more" data-testid="my-day-cut">{t('myDay.bodyCut')}</p> : null}
      {(visible.length > SHOWN || folded > 0) && (
        <div className="my-day-more-row">
          {visible.length > SHOWN && (
            <button type="button" className="my-day-link" onClick={() => setAll((v) => !v)} data-testid="my-day-all">
              {all ? t('myDay.less') : t('briefing.more', { count: visible.length - SHOWN })}
            </button>
          )}
          {folded > 0 && <span className="my-day-more" data-testid="my-day-folded">{t('myDay.headlines.folded', { count: folded })}</span>}
        </div>
      )}
      {module.type === 'headlines' && watch.judgeCost && <CostLine cost={watch.judgeCost} testId="my-day-judge-cost" />}
      {module.type === 'headlines' && watch.error && watch.running === null && <p className="my-day-error">{watch.error}</p>}
      {/* The verdicts were refused for want of credit: the rows say « non
          vérifié » one by one, the packs come once, under the module. */}
      <CreditPacksWhen when={[module.type === 'headlines', judgeRefused(watch)]} testId="my-day-credit-packs" />
    </>
  );
}

/** The head's buttons: run the sort (headlines), read the sources again. */
function WatchActions({ module, watch, rows, refreshIds, topicsCount, onJudge, onRefresh, t }: {
  module: MyDayModule;
  watch: WatchDayState;
  rows: readonly WatchRow[];
  refreshIds: string[];
  topicsCount: number;
  onJudge?: () => void;
  onRefresh: (sourceIds: string[]) => void;
  t: Translate;
}) {
  return (
    <>
      {module.type === 'headlines' && (
        <button type="button" className="my-day-icon-btn" disabled={!onJudge || watch.running !== null || rows.length === 0}
          aria-label={topicsCount > 0 ? t('myDay.judge.run') : t('myDay.judge.noTopics')}
          title={topicsCount > 0 ? t('myDay.judge.run') : t('myDay.judge.noTopics')}
          data-testid="my-day-judge" onClick={() => onJudge?.()}>
          <Sparkles size={16} aria-hidden="true" className={watch.running === 'judge' ? 'my-day-spin' : undefined} />
        </button>
      )}
      {refreshIds.length > 0 && (
        <button type="button" className="my-day-icon-btn" aria-label={t('myDay.refresh')} title={t('myDay.refresh')}
          data-testid={`my-day-refresh-${module.id}`} onClick={() => onRefresh(refreshIds)}>
          <RefreshCw size={16} aria-hidden="true" />
        </button>
      )}
    </>
  );
}
