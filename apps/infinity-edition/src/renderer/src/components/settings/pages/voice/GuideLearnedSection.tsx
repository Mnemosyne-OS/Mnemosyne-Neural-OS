// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuideLearnedSection — « Ce que j'ai retenu » (doc 183 §5): what the orb's
 * guided paths learned from the person's answers, one line each, and a × to
 * forget it.
 *
 * A refusal said on a tired day must not hide an app for ever without the
 * person knowing why: every line the paths act on is here. A preference shows
 * once it changes something (PREFERRED_AFTER), never before.
 *
 * @module components/settings/pages/voice/GuideLearnedSection
 */
import { useEffect, useState } from 'react';
import { treesFor } from '../../../shell/voice/guidedDoors';
import {
  GUIDE_LEARNED_EVENT, forget, has, learnedLine, readLearned, shownEntries, type LearnedEntry,
} from '../../../shell/voice/guideLearned';
import type { DoorsTree } from '../../../../../../shared/types/manual/manualDoors';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** The card « Ce que j'ai retenu »: one line per learned entry of each path of this language. */
export function GuideLearnedSection({ t, lang }: { t: T; lang: string | undefined }) {
  const trees = treesFor(lang);
  const read = () => trees.map(tree => ({ tree, entries: shownEntries(readLearned(tree.guide)) }));
  const [paths, setPaths] = useState(read);
  const [notSaved, setNotSaved] = useState(false);

  // The orb learns while this page is open; the pinned orb is another window,
  // whose writes arrive as a storage event.
  useEffect(() => {
    const onChange = () => setPaths(trees.map(tree => ({ tree, entries: shownEntries(readLearned(tree.guide)) })));
    onChange();
    window.addEventListener(GUIDE_LEARNED_EVENT, onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener(GUIDE_LEARNED_EVENT, onChange);
      window.removeEventListener('storage', onChange);
    };
    // `trees` is a constant of the language: re-read when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const drop = (tree: DoorsTree, e: LearnedEntry) => {
    const ok = forget(tree.guide, e.kind, e.key);
    // Gone already (forgotten from the other window) is not a refused write.
    setNotSaved(!ok && has(readLearned(tree.guide), e.kind, e.key));
    if (!ok) setPaths(read());
  };

  const hint: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', marginTop: -2, marginBottom: 8 };
  const empty = paths.every(p => p.entries.length === 0);

  return (
    <div data-testid="guide-learned">
      <p style={hint}>{t('guide.learned.hint')}</p>
      {empty && <p style={{ ...hint, marginTop: 0 }}>{t('guide.learned.empty')}</p>}
      {paths.filter(p => p.entries.length > 0).map(({ tree, entries }) => (
        <div key={tree.guide} style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
          <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>{tree.title}</p>
          {entries.map(e => (
            <div key={`${e.kind}:${e.key}`} data-testid="guide-learned-row" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ flex: 1, fontSize: 12, color: 'var(--text-primary)' }}>{learnedLine(tree, e, t)}</span>
              <button type="button" onClick={() => drop(tree, e)} title={t('guide.learned.forget')} aria-label={t('guide.learned.forget')}
                style={{ flexShrink: 0, width: 30, height: 30, borderRadius: 8, cursor: 'pointer', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)', fontSize: 14 }}
              >×</button>
            </div>
          ))}
        </div>
      ))}
      {notSaved && <p role="status" style={{ ...hint, marginTop: 6, color: 'var(--accent-danger)' }}>{t('guide.learned.notSaved')}</p>}
    </div>
  );
}
