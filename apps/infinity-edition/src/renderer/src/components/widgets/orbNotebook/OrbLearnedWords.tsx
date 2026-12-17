// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbLearnedWords — the words the person taught the orb, visible and
 * removable (doc 207 §14.4). A word another window now declares, or whose
 * window is gone, is shown PAUSED with the reason, never hidden: removing it
 * stays the person's click.
 *
 * @module widgets/orbNotebook/OrbLearnedWords
 */
import { useMemo } from 'react';
import { asLangCode, useIntentCatalogue } from '../../../hooks/useIntentCatalogue';
import { withLearnedWords, type LearnedWord } from '../../../lib/intentCatalogue';

interface Props {
  learned: readonly LearnedWord[];
  /** The interface language: the pause is computed against its catalogue. */
  lang: string;
  onRemove: (id: string) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

/** The « Learned words » card. */
export default function OrbLearnedWords({ learned, lang, onRemove, t }: Props) {
  const code = asLangCode(lang);
  const base = useIntentCatalogue(code, { withLearned: false });
  const suspended = useMemo(() => withLearnedWords(base, learned, code).suspended, [base, learned, code]);

  return (
    <section className="on-learned card" aria-label={t('orbNotebook.learned.title')}>
      <h3>{t('orbNotebook.learned.title')}</h3>
      {learned.length === 0 && <p className="on-muted">{t('orbNotebook.learned.empty')}</p>}
      {learned.length > 0 && (
        <ul>
          {learned.map((w) => {
            const pause = w.lang === code ? suspended.get(w.id) : undefined;
            return (
              <li key={w.id} data-testid="orb-learned-word">
                <span>{t('orbNotebook.learned.opens', { word: w.word, window: w.targetLabel })}</span>
                {w.lang !== code && <span className="lab"> · {w.lang}</span>}
                {pause && (
                  <span className="on-warn" role="status">
                    {' '}{'by' in pause ? t('orbNotebook.learned.suspended', { by: pause.by }) : t('orbNotebook.learned.missing')}
                  </span>
                )}
                <button onClick={() => onRemove(w.id)}>{t('orbNotebook.learned.remove')}</button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
