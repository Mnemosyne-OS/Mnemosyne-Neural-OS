// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TopicPicker — choosing a card's topic by typing, not by scanning a row of
 * every topic the person has (doc 161 §15).
 *
 * On 18/10 each card drew all 200 topics as buttons and only the first two
 * fitted ("Academic Program Search", "Adoption Info" on every card). Focused
 * and empty, the field lists the topics that live in this vault; typing
 * searches all of them. Enter takes the first match, Escape closes.
 *
 * Strings via t(); topic colours are taxonomy data (derived when still grey).
 */
import { useState } from 'react';
import { pickerOptions, topicColor } from './topicDashboardModel';

/** A card's topic field: the vault's topics on focus, every topic once something is typed. */
export function TopicPicker({ t, here, all, onPick }: {
  t: (k: string, p?: Record<string, string | number>) => string;
  /** Topics with a note or a rule in this vault, most used first. */
  here: readonly SpineTopicDTO[];
  all: readonly SpineTopicDTO[];
  onPick: (topicId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const options = open ? pickerOptions(query, here, all) : [];
  const pick = (id: string) => { onPick(id); setQuery(''); setOpen(false); };
  return (
    <div className="ts-picker">
      <input
        className="ts-glass"
        value={query}
        placeholder={t('spineTopics.picker.placeholder')}
        aria-label={t('spineTopics.card.pick')}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={e => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={e => {
          if (e.key === 'Escape') { setOpen(false); return; }
          if (e.key === 'Enter') {
            e.preventDefault();
            const first = pickerOptions(query, here, all)[0];
            if (first) pick(first.id);
          }
        }}
      />
      {open && (
        <div className="ts-picker-list" role="listbox" aria-label={t('spineTopics.card.pick')}>
          {options.map(o => (
            <button
              key={o.id}
              type="button"
              role="option"
              aria-selected={false}
              className="ts-glass ts-chip"
              style={{ ['--ts-topic' as string]: topicColor(o) }}
              // Kept before the blur closes the list: a click must land.
              onMouseDown={e => e.preventDefault()}
              onClick={() => pick(o.id)}
            ><span className="ts-dot" aria-hidden />{o.label}</button>
          ))}
          {options.length === 0 && query.trim() && <span className="ts-muted">{t('spineTopics.picker.none')}</span>}
          {/* Nothing typed: the list shows a few of the vault's topics; the others are found by typing. */}
          {!query.trim() && all.length > options.length && <span className="ts-muted">{t('spineTopics.picker.type')}</span>}
        </div>
      )}
    </div>
  );
}
