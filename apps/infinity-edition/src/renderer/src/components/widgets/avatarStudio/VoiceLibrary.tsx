// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceLibrary — the Avatar Studio's Voices screen (doc 181 §13.3): every
 * voice made in the studio, laid out like the catalogue. The filters on the
 * left (all, the favorites, each language, with their counts), the voices in
 * the middle (the newest first, or by name, or by language), the voice picked
 * on the right: hear it, star it, rename it, remove it, put it on the avatar
 * picked in the studio, see who wears it. « ✦ Create a voice » opens the forge.
 *
 * The list and its actions are useMadeVoices', shared with the Voice node.
 *
 * @module widgets/avatarStudio/VoiceLibrary
 */
import { useState } from 'react';
import { LANGUAGES, useI18n, type LangCode } from '../../../i18n/useI18n';
import type { Avatar } from '../../../theme/useAvatars';
import { LangFlag } from '../../ui/LangFlag';
import { GlyphGlobe } from '../../ui/Glyphs';
import { mapPrint } from './faceMaps';
import { useMadeVoices } from './useMadeVoices';
import { VoiceRenameField } from './VoiceRenameField';
import { PlayButton, StarButton, TrashButton } from './VoiceActions';
import { madeAt, shownVoices, voiceCounts, voiceFilters, VOICE_SORTS, type VoiceFilter, type VoiceSort } from './voiceLibraryModel';

const isUiLang = (v: string): v is LangCode => Object.prototype.hasOwnProperty.call(LANGUAGES, v);
const BARS = 14;
const SORT_KEY: Record<VoiceSort, string> = {
  recent: 'avatarStudio.voices.sortRecent', name: 'avatarStudio.voices.sortName', lang: 'avatarStudio.voices.sortLang',
};

/** A voice's mark: bars drawn from its name, the same every time; they move while its take plays. */
function VoiceWave({ name, playing }: { name: string; playing: boolean }) {
  let s = parseInt(mapPrint(name), 36) || 1;
  const bars = Array.from({ length: BARS }, () => { s = (s * 1664525 + 1013904223) >>> 0; return 0.25 + 0.75 * (s / 4294967296); });
  return (
    <svg viewBox={`0 0 ${BARS * 4} 24`} className="as-voice-wave" data-playing={playing} aria-hidden>
      {bars.map((h, i) => <rect key={i} x={i * 4 + 1} y={12 - h * 11} width={2} height={h * 22} rx={1} fill="currentColor" style={{ animationDelay: `${(i % 5) * 0.09}s` }} />)}
    </svg>
  );
}

/** The sort icons: a clock (newest first), A-Z (by name), a globe (by language). */
function SortIcon({ sort }: { sort: VoiceSort }) {
  if (sort === 'lang') return <GlyphGlobe size={15} />;
  if (sort === 'name') {
    return (
      <svg viewBox="0 0 16 16" width={15} height={15} aria-hidden>
        <text x="1" y="7" fontSize="7" fontFamily="monospace" fill="currentColor">A</text>
        <text x="1" y="15" fontSize="7" fontFamily="monospace" fill="currentColor">Z</text>
        <path d="M12 2v11M9.5 10.5L12 13l2.5-2.5" stroke="currentColor" strokeWidth={1.3} fill="none" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" width={15} height={15} aria-hidden>
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth={1.4} />
      <path d="M8 4.5V8l2.5 1.5" stroke="currentColor" strokeWidth={1.4} fill="none" strokeLinecap="round" />
    </svg>
  );
}

interface VoiceLibraryProps {
  /** The avatar a voice goes on: the one picked in the studio. */
  avatar: Avatar;
  avatarName: string;
  /** The names of the avatars that wear a voice, by its clone name. */
  wearers: (clone: string) => string[];
  /** Qwen3 runs here: without it no voice is made or spoken. */
  canDesign: boolean;
  /** Changes when a voice is kept elsewhere, so the list is read again. */
  version: number;
  onWear: (v: DesignedVoice) => void;
  onRemoved: (name: string) => void;
  onCreate: () => void;
}

export function VoiceLibrary({ avatar, avatarName, wearers, canDesign, version, onWear, onRemoved, onCreate }: VoiceLibraryProps) {
  const { t, lang } = useI18n();
  const made = useMadeVoices({ version, onRemoved });
  const [filter, setFilter] = useState<VoiceFilter>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<VoiceSort>('recent');
  const [picked, setPicked] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);

  if (!canDesign) {
    return <div className="as-cat"><div className="as-cat-empty">{t('avatarStudio.forge.err.QWEN3_WINDOWS_ONLY')}</div></div>;
  }

  const voices = made.list.state === 'ready' ? made.list.voices : [];
  const filters = voiceFilters(voices);
  // A tile gone (its last voice removed): back to all.
  const shownFilter = filters.includes(filter) ? filter : 'all';
  const counts = voiceCounts(voices, query);
  const shown = shownVoices(voices, shownFilter, query, sort);
  const pickedVoice = voices.find(v => v.name === picked) ?? shown[0] ?? null;
  const dateOf = (v: DesignedVoice) => {
    const ms = madeAt(v);
    return Number.isFinite(ms) ? new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(ms) : '—';
  };
  const filterLabel = (f: VoiceFilter) => (f === 'all' ? t('avatarStudio.voices.all') : f === 'favorites' ? `★ ${t('avatarStudio.voices.favorites')}` : LANGUAGES[f].label);

  return (
    <div className="as-cat">
      <aside className="as-panel as-cat-side" aria-label={t('avatarStudio.forge.made')}>
        <span className="as-label">{t('avatarStudio.forge.made')}</span>
        <div role="group" aria-label={t('avatarStudio.forge.made')} className="as-cats">
          {filters.map(f => (
            <button key={f} className="as-cat-btn" aria-pressed={shownFilter === f} onClick={() => setFilter(f)}>
              <span className="as-voice-filter">{f !== 'all' && f !== 'favorites' && <LangFlag code={f} />}{filterLabel(f)}</span>
              <span className="as-cat-n">{counts[f]}</span>
            </button>
          ))}
        </div>
        <button className="as-made-new" onClick={onCreate}>✦ {t('avatarStudio.forge.create')}</button>
      </aside>

      <section className="as-cat-main" aria-label={t('avatarStudio.view.voices')}>
        <div className="as-cat-head">
          <label className="as-search">
            <svg viewBox="0 0 16 16" width={15} height={15} aria-hidden>
              <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth={1.5} />
              <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
            </svg>
            <input type="search" value={query} maxLength={60} onChange={e => setQuery(e.target.value)} placeholder={t('avatarStudio.voices.search')} aria-label={t('avatarStudio.voices.search')} />
          </label>
          <div role="group" aria-label={t('avatarStudio.voices.sort')} className="as-sizes">
            {VOICE_SORTS.map(s => {
              const label = t(SORT_KEY[s]);
              return (
                <button key={s} className="as-icon-btn" aria-pressed={sort === s} title={label} aria-label={label} onClick={() => setSort(s)}>
                  <SortIcon sort={s} />
                </button>
              );
            })}
          </div>
          <span className="as-count">{t('avatarStudio.count', { shown: shown.length, total: voices.length })}</span>
        </div>
        {made.list.state === 'loading' && <div role="status" className="as-cat-empty">…</div>}
        {made.list.state === 'error' && <div role="alert" className="as-cat-empty">{t('avatarStudio.forge.listError')}</div>}
        {made.list.state === 'ready' && (voices.length === 0 ? (
          <div className="as-cat-empty">{t('avatarStudio.forge.noneYet')}</div>
        ) : shown.length === 0 ? (
          <div className="as-cat-empty">{t('avatarStudio.voices.noMatch')}</div>
        ) : (
          <div role="listbox" aria-label={t('avatarStudio.view.voices')} className="as-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}>
            {shown.map(v => (
              // The tile's buttons sit beside the card, never inside it: a button holds no button.
              // They show under the pointer, and stay while the take plays or the bin asks.
              <div key={v.name} className="as-voice-tile" data-live={made.playing === v.name || made.confirm === v.name}>
                <button role="option" aria-selected={pickedVoice?.name === v.name} className="as-tile as-card as-voice-card" onClick={() => { setPicked(v.name); setRenaming(false); }}>
                  <span className="as-voice-art">
                    <VoiceWave name={v.name} playing={made.playing === v.name} />
                    {isUiLang(v.lang) && <LangFlag code={v.lang} size={22} />}
                    {v.favorite && <span className="as-badge as-badge-mine">★</span>}
                  </span>
                  <span className="as-card-name">{v.label}</span>
                  <span className="as-card-sub">{dateOf(v)}</span>
                </button>
                <div className="as-voice-hover">
                  <PlayButton made={made} v={v} className="as-voice-play" />
                  <span className="as-voice-corner">
                    <StarButton made={made} v={v} />
                    <TrashButton made={made} v={v} />
                  </span>
                </div>
              </div>
            ))}
          </div>
        ))}
      </section>

      <aside className="as-panel as-cat-detail" aria-label={t('avatarStudio.selection')}>
        <span className="as-label">{t('avatarStudio.selection')}</span>
        {pickedVoice && (
          <>
            <div className="as-voice-preview"><VoiceWave name={pickedVoice.name} playing={made.playing === pickedVoice.name} /></div>
            {renaming ? (
              <VoiceRenameField initial={pickedVoice.label} onDone={label => { setRenaming(false); if (label) made.rename(pickedVoice.name, label); }} />
            ) : (
              <div className="as-cat-title">{pickedVoice.favorite ? '★ ' : ''}{pickedVoice.label}</div>
            )}
            <dl className="as-rows">
              <div>
                <dt>{t('avatarStudio.forge.lang')}</dt>
                <dd className="as-voice-lang">{isUiLang(pickedVoice.lang) ? <><LangFlag code={pickedVoice.lang} /> {LANGUAGES[pickedVoice.lang].label}</> : pickedVoice.lang}</dd>
              </div>
              <div><dt>{t('avatarStudio.voices.madeOn')}</dt><dd>{dateOf(pickedVoice)}</dd></div>
              {pickedVoice.seconds !== null && <div><dt>{t('avatarStudio.voices.length')}</dt><dd>{t('avatarStudio.forge.seconds', { s: Math.round(pickedVoice.seconds) })}</dd></div>}
              <div><dt>{t('avatarStudio.voices.wornBy')}</dt><dd>{wearers(pickedVoice.name).join(', ') || t('avatarStudio.voices.nobody')}</dd></div>
            </dl>
            {pickedVoice.instruct && (
              <>
                <span className="as-label">{t('avatarStudio.forge.instructTitle')}</span>
                <p className="as-voice-instruct">{pickedVoice.instruct}</p>
              </>
            )}
            <div className="as-row">
              <PlayButton made={made} v={pickedVoice} />
              <StarButton made={made} v={pickedVoice} />
              <button type="button" className="as-icon-btn" onClick={() => setRenaming(true)} aria-label={t('avatarStudio.forge.rename')} title={t('avatarStudio.forge.rename')}>✎</button>
              <TrashButton made={made} v={pickedVoice} />
            </div>
            <div className="as-cat-acts">
              {avatar.voice?.clone === pickedVoice.name ? (
                <button disabled aria-pressed>✓ {t('avatarStudio.voices.wornOn', { name: avatarName })}</button>
              ) : (
                <button className="as-primary" onClick={() => onWear(pickedVoice)}>{t('avatarStudio.voices.wearOn', { name: avatarName })}</button>
              )}
            </div>
          </>
        )}
        {made.failed && <span role="alert" className="as-forge-error">{t(`avatarStudio.forge.err.${made.failKey}`)}</span>}
      </aside>
    </div>
  );
}
