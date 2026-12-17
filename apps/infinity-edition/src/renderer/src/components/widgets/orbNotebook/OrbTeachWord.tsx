// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbTeachWord — on a line answered « command », the person chooses the window
 * the sentence wanted and clicks the word that names it (doc 207 §14.2). The
 * click is the only yes: the guards of lib/learnedVocabulary run first, a
 * refusal is written on the word's button, and only a word that passed goes
 * to main.
 *
 * @module widgets/orbNotebook/OrbTeachWord
 */
import { useMemo, useState } from 'react';
import { asLangCode, useIntentCatalogue } from '../../../hooks/useIntentCatalogue';
import { candidateWords, checkLearnedWord, type LearnRefusal } from '../../../lib/learnedVocabulary';
import type { LearnedWord } from '../../../lib/intentCatalogue';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import { withDeadline } from '../review/reviewPanelModel';
import type { NotebookEntryView } from './orbNotebookModel';

const DOCK = ALL_BUILTIN_ITEMS.map((a) => ({ id: a.id, label: a.label }));
const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

interface Props {
  entry: NotebookEntryView;
  learned: readonly LearnedWord[];
  /** The sentences answered « no », in any language: the guard keeps them questions. */
  noSentences: readonly string[];
  t: (key: string, vars?: Record<string, string | number>) => string;
}

/** The teaching row under one confirmed line. */
export default function OrbTeachWord({ entry, learned, noSentences, t }: Props) {
  const lang = asLangCode(entry.lang);
  const base = useIntentCatalogue(lang, { withLearned: false });
  const withLearned = useIntentCatalogue(lang);
  const [target, setTarget] = useState('');
  const [refused, setRefused] = useState<Record<string, { why: LearnRefusal; by?: string }>>({});
  const [done, setDone] = useState<{ word: string; window: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const windows = useMemo(() => [...base].sort((a, b) => a.label.localeCompare(b.label)), [base]);
  const words = useMemo(() => candidateWords(entry.text, lang, withLearned), [entry.text, lang, withLearned]);
  const sameLang = useMemo(() => learned.filter((w) => w.lang === lang), [learned, lang]);

  const teach = async (word: string) => {
    setError(null);
    setDone(null);
    const check = checkLearnedWord({ word, lang, target, base, learned: sameLang, widgets: DOCK, noSentences });
    if (!check.ok) { setRefused((r) => ({ ...r, [word]: { why: check.why, ...(check.by ? { by: check.by } : {}) } })); return; }
    const label = base.find((e) => e.id === target)?.label ?? target;
    setBusy(true);
    try {
      const r = await withDeadline(window.mnemo.orbNotebook.learn({ entryId: entry.id, word, term: check.term, lang, target, targetLabel: label }));
      if (r.success) setDone({ word, window: label });
      else setError(r.error ?? 'UNKNOWN');
    } catch (err) {
      setError(errorOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="on-teach" data-testid="orb-teach">
      <span className="lab">{t('orbNotebook.teach.title')}</span>
      <select aria-label={t('orbNotebook.teach.window')} value={target} onChange={(ev) => { setTarget(ev.target.value); setRefused({}); setDone(null); }}>
        <option value="">{t('orbNotebook.teach.pick')}</option>
        {windows.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
      </select>
      {target && words.length === 0 && <p className="on-muted">{t('orbNotebook.teach.noWords')}</p>}
      {target && words.length > 0 && (
        <div className="on-actions">
          <span className="on-muted">{t('orbNotebook.teach.words')}</span>
          {words.map((w) => {
            const no = refused[w.word];
            return (
              <button key={w.term} disabled={busy || Boolean(no)} onClick={() => void teach(w.word)}>
                {w.word}{no ? ` · ${t(`orbNotebook.teach.why.${no.why}`, no.by ? { by: no.by } : undefined)}` : ''}
              </button>
            );
          })}
        </div>
      )}
      {done && <p className="on-ok" role="status">{t('orbNotebook.teach.done', done)}</p>}
      {error && <p className="on-error" role="alert">{t('orbNotebook.error', { error })}</p>}
    </div>
  );
}
