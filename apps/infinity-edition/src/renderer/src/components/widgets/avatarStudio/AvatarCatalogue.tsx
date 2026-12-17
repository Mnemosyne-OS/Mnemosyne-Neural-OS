// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AvatarCatalogue — the Avatar Studio's first screen (doc 181 §11.1): every
 * avatar and every model in one grid, the only thing that scrolls; the
 * categories with their counts on the left, the card picked on the right.
 *
 * A click picks a card. An avatar opens in the workshop, and its language and
 * its desktops are set right there, one click each (doc 181 §13.2); a model
 * becomes a new avatar wearing its face. Three card sizes,
 * the small one being the overview (the face and its name), remembered here
 * as a comfort (style-cartouche §4).
 *
 * @module widgets/avatarStudio/AvatarCatalogue
 */
import { useMemo, useState } from 'react';
import { useI18n, type LangCode } from '../../../i18n/useI18n';
import { AVATAR_CAP, type Avatar, type AvatarBook } from '../../../theme/useAvatars';
import { FaceThumbById } from './FaceThumb';
import { LangPicker } from './LangPicker';
import { lensOf } from '../chat/mbtiLens';
import { SpokenLangNote } from './SpokenLangNote';
import { DesksPanel } from './DesksPanel';
import { catalogueEntries, categoryCounts, filterCatalogue, shownCategories, type CatalogueCategory, type CatalogueEntry } from './catalogueModel';

type CardSize = 'small' | 'medium' | 'large';
const SIZES: readonly CardSize[] = ['small', 'medium', 'large'];
/** The narrowest card per size; the grid fits as many as the width holds. */
const CARD_MIN_PX: Record<CardSize, number> = { small: 104, medium: 150, large: 220 };
/** The face drawn on a card, per size (points on a canvas: its size is fixed). */
const THUMB_PX: Record<CardSize, [number, number]> = { small: [64, 92], medium: [92, 132], large: [140, 200] };
const LS_SIZE = 'mnemo_avatar_studio_card_size';

function readSize(): CardSize {
  try {
    const v = localStorage.getItem(LS_SIZE);
    return v === 'small' || v === 'large' ? v : 'medium';
  } catch (err) {
    console.warn('[AvatarCatalogue] card size unreadable:', err);
    return 'medium';
  }
}
function keepSize(size: CardSize): void {
  try { localStorage.setItem(LS_SIZE, size); } catch (err) { console.warn('[AvatarCatalogue] card size not remembered:', err); }
}

/** The grid-size icons of a file browser: nine squares, four, one (style-cartouche §3). */
function SizeIcon({ size }: { size: CardSize }) {
  const n = size === 'small' ? 3 : size === 'medium' ? 2 : 1;
  const cell = 14 / n;
  const squares = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    squares.push(<rect key={`${r}-${c}`} x={1 + c * cell + 0.6} y={1 + r * cell + 0.6} width={cell - 1.2} height={cell - 1.2} fill="currentColor" />);
  }
  return <svg viewBox="0 0 16 16" width={16} height={16} aria-hidden>{squares}</svg>;
}

interface AvatarCatalogueProps {
  book: AvatarBook;
  /** The avatar the shown desktop wears. */
  wornId: string;
  /** The avatar picked in the studio: its card is picked first. */
  selectedId: string;
  nameOf: (a: Avatar) => string;
  voiceOf: (a: Avatar) => string;
  onOpen: (avatarId: string) => void;
  onCreateFrom: (face: string) => void;
  onCreate: () => void;
  /** A desktop given to an avatar, or taken back (null: the default avatar). */
  onAssign: (desktopId: string, avatarId: string | null) => void;
  /** The avatar becomes the default one. */
  onMakeDefault: (avatarId: string) => void;
  /** The language an avatar's voice reads in (null: the app's). */
  onLang: (avatarId: string, lang: LangCode | null) => void;
  /** Starred or not: a favorite is offered first when a desktop is given an avatar (doc 181 §13.8). */
  onFavorite: (avatarId: string, favorite: boolean) => void;
  /** To the Voices screen (doc 181 §13.3). */
  onStudio: () => void;
}

export function AvatarCatalogue({ book, wornId, selectedId, nameOf, voiceOf, onOpen, onCreateFrom, onCreate, onAssign, onMakeDefault, onLang, onFavorite, onStudio }: AvatarCatalogueProps) {
  const { t } = useI18n();
  const [category, setCategory] = useState<CatalogueCategory>('all');
  const [query, setQuery] = useState('');
  const [size, setSize] = useState<CardSize>(readSize);
  const [picked, setPicked] = useState(`avatar:${selectedId}`);

  const entries = useMemo(() => catalogueEntries(book), [book]);
  const avatarOf = (e: CatalogueEntry) => (e.kind === 'avatar' ? book.avatars.find(a => a.id === e.id) ?? null : null);
  const nameOfEntry = (e: CatalogueEntry) => {
    const a = avatarOf(e);
    return a ? nameOf(a) : t(`profile.face.${e.face}`);
  };
  const cats = shownCategories(entries);
  // A category gone (the last animal is never gone, but the rule is the rule): back to all.
  const shownCategory = cats.includes(category) ? category : 'all';
  const counts = categoryCounts(entries, query, nameOfEntry);
  const shown = filterCatalogue(entries, shownCategory, query, nameOfEntry);
  // The models are always there, so a book never makes an empty catalogue; the guard is for the type.
  const pickedEntry: CatalogueEntry | undefined = entries.find(e => e.key === picked) ?? entries[0];
  if (!pickedEntry) return null;
  const pickedAvatar = avatarOf(pickedEntry);
  const full = book.avatars.length >= AVATAR_CAP;
  const [tw, th] = THUMB_PX[size];

  const badgeOf = (e: CatalogueEntry) => {
    const a = avatarOf(e);
    if (!a) return { text: t('avatarStudio.model'), cls: 'as-badge-model' };
    if (a.id === wornId) return { text: t('avatarStudio.worn'), cls: 'as-badge-worn' };
    return { text: a.id === book.defaultId ? t('avatarStudio.isDefault') : t('avatarStudio.mine'), cls: 'as-badge-mine' };
  };
  const subOf = (e: CatalogueEntry) => {
    const a = avatarOf(e);
    return a ? voiceOf(a) : t(`avatarStudio.cat.${e.category}`);
  };

  return (
    <div className="as-cat">
      <aside className="as-panel as-cat-side" aria-label={t('avatarStudio.categories')}>
        <span className="as-label">{t('avatarStudio.categories')}</span>
        <div role="group" aria-label={t('avatarStudio.categories')} className="as-cats">
          {cats.map(c => (
            <button key={c} className="as-cat-btn" aria-pressed={shownCategory === c} onClick={() => setCategory(c)}>
              <span>{t(`avatarStudio.cat.${c}`)}</span>
              <span className="as-cat-n">{counts[c]}</span>
            </button>
          ))}
        </div>
        <button className="as-made-new" onClick={onCreate} disabled={full} title={t('avatarStudio.new')}>＋ {t('avatarStudio.new')}</button>
        <button className="as-made-new" onClick={onStudio}>✦ {t('avatarStudio.voices.studio')}</button>
      </aside>

      <section className="as-cat-main" aria-label={t('avatarStudio.catalogue')}>
        <div className="as-cat-head">
          <label className="as-search">
            <svg viewBox="0 0 16 16" width={15} height={15} aria-hidden>
              <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth={1.5} />
              <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
            </svg>
            <input type="search" value={query} maxLength={60} onChange={e => setQuery(e.target.value)} placeholder={t('avatarStudio.search')} aria-label={t('avatarStudio.search')} />
          </label>
          <div role="group" aria-label={t('avatarStudio.sizes')} className="as-sizes">
            {SIZES.map(s => (
              <button
                key={s} className="as-icon-btn" aria-pressed={size === s}
                title={t(`avatarStudio.size.${s}`)} aria-label={t(`avatarStudio.size.${s}`)}
                onClick={() => { setSize(s); keepSize(s); }}
              >
                <SizeIcon size={s} />
              </button>
            ))}
          </div>
          <span className="as-count">{t('avatarStudio.count', { shown: shown.length, total: entries.length })}</span>
        </div>
        {shown.length === 0 ? (
          <div className="as-cat-empty">{t('avatarStudio.noMatch')}</div>
        ) : (
          <div
            role="listbox" aria-label={t('avatarStudio.catalogue')} className={`as-grid as-grid-${size}`}
            style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${CARD_MIN_PX[size]}px, 1fr))` }}
          >
            {shown.map(e => {
              const badge = badgeOf(e);
              return (
                <button
                  key={e.key} role="option" aria-selected={pickedEntry.key === e.key} className="as-tile as-card" title={t('avatarStudio.dblOpen')}
                  onClick={() => setPicked(e.key)}
                  // A double click opens it: an avatar in the workshop, a model as a new avatar there.
                  onDoubleClick={() => { if (e.kind === 'avatar') onOpen(e.id); else if (!full) onCreateFrom(e.face); }}
                >
                  <span className="as-card-art">
                    <FaceThumbById face={e.face} photoColors={e.kind === 'model' || e.photoColors} w={tw} h={th} />
                    <span className={`as-badge ${badge.cls}`}>{badge.text}</span>
                  </span>
                  <span className="as-card-name">{avatarOf(e)?.favorite ? '★ ' : ''}{nameOfEntry(e)}</span>
                  {size !== 'small' && <span className="as-card-sub">{subOf(e)}</span>}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <aside className="as-panel as-cat-detail" aria-label={t('avatarStudio.selection')}>
        <span className="as-label">{t('avatarStudio.selection')}</span>
        <div className="as-cat-preview">
          <FaceThumbById face={pickedEntry.face} photoColors={pickedEntry.kind === 'model' || pickedEntry.photoColors} w={150} h={216} />
        </div>
        <div className="as-cat-title">{nameOfEntry(pickedEntry)}</div>
        <span className="as-avatar-sub">{badgeOf(pickedEntry).text}</span>
        {pickedAvatar ? (
          <>
            {/* The action first, then what it wears, then where it goes. */}
            <div className="as-cat-acts as-cat-acts-row">
              <button className="as-primary" onClick={() => onOpen(pickedAvatar.id)}>{t('avatarStudio.openAtelier')}</button>
              <button
                type="button" className={`as-icon-btn${pickedAvatar.favorite ? ' as-made-star' : ''}`} aria-pressed={!!pickedAvatar.favorite}
                aria-label={t(pickedAvatar.favorite ? 'avatarStudio.forge.unfavorite' : 'avatarStudio.forge.favorite')}
                title={t(pickedAvatar.favorite ? 'avatarStudio.forge.unfavorite' : 'avatarStudio.forge.favorite')}
                onClick={() => onFavorite(pickedAvatar.id, !pickedAvatar.favorite)}
              >
                {pickedAvatar.favorite ? '★' : '☆'}
              </button>
            </div>
            <dl className="as-rows">
              <div><dt>{t('avatarStudio.voice')}</dt><dd>{voiceOf(pickedAvatar)}</dd></div>
              <div><dt>{t('avatarStudio.tab.personality')}</dt><dd>{lensOf(pickedAvatar) === 'off' ? t('chat.lensOff') : lensOf(pickedAvatar)}</dd></div>
            </dl>
            <span className="as-label">{t('avatarStudio.lang')}</span>
            <LangPicker compact value={pickedAvatar.lang} onPick={lang => onLang(pickedAvatar.id, lang)} />
            <SpokenLangNote avatar={pickedAvatar} />
            <span className="as-label">{t('avatarStudio.tab.desks')}</span>
            <DesksPanel book={book} avatar={pickedAvatar} nameOf={nameOf} onAssign={onAssign} onMakeDefault={onMakeDefault} />
          </>
        ) : (
          <div className="as-cat-acts">
            <button className="as-primary" onClick={() => onCreateFrom(pickedEntry.face)} disabled={full}>{t('avatarStudio.createFrom')}</button>
          </div>
        )}
      </aside>
    </div>
  );
}
