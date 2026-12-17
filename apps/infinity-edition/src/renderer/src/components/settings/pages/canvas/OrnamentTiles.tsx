// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrnamentTiles — Settings → Appearance → Canvas, as tiles instead of a column
 * of loose toggles, inputs and buttons.
 *
 * Each ornament family gets ONE tile: what it is, whether it is on, how many
 * of it there are — and a gear that opens its parameters in a single drawer
 * below the grid. One drawer at a time: the section used to show every control
 * of every family at once, which is how a settings page turns into a pile.
 *
 * The tiles carry state, never a promise: a family that is off says "off", one
 * with nothing in it says "none" — never a count of zero dressed as content.
 *
 * 2026-11-14:
 *  - decor-gear-only-door: the tile was a div with no click, and its only door
 *    was a grey 24 px gear whose name lived in a tooltip. The icon and title
 *    are now the button that opens the drawer (the gear stays beside them),
 *    the photo and sticker tiles say « Add… » in words, every small button is
 *    28 px, and the weather tile says « City to choose » instead of sending
 *    the reader to the page they are on.
 *  - sticker-list-filenames: a row read « noto-1f525.gif ». It shows the
 *    picture (main's thumbnail cache, useLinkThumb), the file name in its
 *    tooltip; the name stays in words while the picture is loading or could
 *    not be read, so a row is never a lone ×.
 */
import { useState, useEffect, useCallback, type ReactNode } from 'react';
import {
  Clock, CloudSun, Globe, Image as ImageIcon, Sticker, Settings2, X,
  ImagePlus, Sparkles, FolderTree, Lock, Unlock,
} from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { HairlineToggle } from '../../../ui/HairlineToggle';
import StickerLibrary from './StickerLibrary';
import StickerFolderLibrary from './StickerFolderLibrary';
import TzPicker from './TzPicker';
import {
  useOrnaments, ITEM_CAPS, setOrnamentItemLocked,
  type ImageKind, type ClockStyle,
} from '../../../canvas/ornaments/useOrnaments';
import { defaultTzLabel } from '../../../canvas/ornaments/tzInfo';
import { useLinkThumb } from '../../../canvas/ornaments/linkIcon';

type TileId = 'clock' | 'weather' | 'tzClocks' | 'photos' | 'stickers';

const ACCENT = 'var(--accent-violet, #7c4dff)';

const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: '8px',
  fontSize: '13px', color: 'var(--text-secondary)',
};

const buttonStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: '6px',
  padding: '7px 10px', borderRadius: '8px', fontSize: '12px',
  color: 'var(--text-secondary)', background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)', cursor: 'pointer',
};

const inputStyle: React.CSSProperties = {
  padding: '7px 10px', borderRadius: '8px', fontSize: '13px',
  color: 'var(--text-primary)', background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)', outline: 'none',
};

function basename(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() || p;
}

function IconButton({ onClick, title, children, active = false }: {
  onClick: () => void;
  title: string;
  children: ReactNode;
  active?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-pressed={active}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: '28px', height: '28px', borderRadius: '7px', flexShrink: 0,
        color: active ? ACCENT : 'var(--text-muted)',
        background: active ? 'var(--bg-surface)' : 'transparent',
        border: '1px solid var(--border-subtle)', cursor: 'pointer',
      }}
    >
      {children}
    </button>
  );
}

// ── One tile ─────────────────────────────────────────────────────────────────

function Tile({ id, icon, title, state, open, onOpen, toggle, add }: {
  id: TileId;
  icon: ReactNode;
  title: string;
  state: string;
  open: boolean;
  onOpen: () => void;
  toggle?: { on: boolean; onToggle: () => void };
  /** A family of pictures: its « Add… » in words, on the tile itself. */
  add?: { label: string; onAdd: () => void; disabled: boolean };
}) {
  const { t } = useI18n();
  return (
    <div
      data-ornament-tile={id}
      style={{
        flex: '1 1 210px', minWidth: '190px',
        display: 'flex', flexDirection: 'column', gap: '8px',
        padding: '10px 12px', borderRadius: '12px',
        background: 'var(--bg-surface)',
        border: `1px solid ${open ? ACCENT : 'var(--border-subtle)'}`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        {/* The icon and the title open the drawer, like the gear beside them:
            a click on the tile's name is the first thing a person tries. Never
            wrapped around the switch or the gear, which keep their own click. */}
        <button
          type="button"
          onClick={onOpen}
          aria-expanded={open}
          style={{
            flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px',
            padding: 0, margin: 0, background: 'none', border: 'none', cursor: 'pointer',
            textAlign: 'left', font: 'inherit',
          }}
        >
          <span style={{ display: 'flex', color: open ? ACCENT : 'var(--text-muted)' }}>{icon}</span>
          <span style={{ flex: 1, fontSize: '13px', color: 'var(--text-primary)' }}>{title}</span>
        </button>
        <IconButton onClick={onOpen} title={t('appearance.ornamentConfigure')} active={open}>
          <Settings2 size={13} strokeWidth={1.8} />
        </IconButton>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        {toggle && <HairlineToggle on={toggle.on} onToggle={toggle.onToggle} />}
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{state}</span>
        {add && (
          <button
            type="button"
            onClick={add.onAdd}
            disabled={add.disabled}
            style={{ ...buttonStyle, marginLeft: 'auto', padding: '5px 10px', opacity: add.disabled ? 0.5 : 1, cursor: add.disabled ? 'default' : 'pointer' }}
          >
            <ImagePlus size={13} strokeWidth={1.8} />
            {add.label}
          </button>
        )}
      </div>
    </div>
  );
}

// ── One picture of a family (photo frame, sticker) ───────────────────────────

/** The picture itself, through main's thumbnail cache; the file name in the tooltip. */
function ImageItemRow({ path, locked, onLock, onRemove }: {
  path: string;
  locked: boolean;
  onLock: () => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const thumb = useLinkThumb(path);
  const name = basename(path);
  return (
    <div style={rowStyle} title={path} data-ornament-item={path}>
      <span style={{
        width: '32px', height: '32px', flexShrink: 0, borderRadius: '6px', overflow: 'hidden',
        display: 'grid', placeItems: 'center',
        background: 'var(--bg-void)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
      }}>
        {thumb.kind === 'ok'
          ? <img src={thumb.url} alt={name} draggable={false} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          : <ImageIcon size={14} strokeWidth={1.7} aria-hidden />}
      </span>
      {/* While the picture loads, or when it could not be read, the name is
          what tells one row from another. */}
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {thumb.kind === 'ok' ? null : name}
      </span>
      <IconButton
        onClick={onLock}
        title={locked ? t('appearance.ornamentUnfreeze') : t('appearance.ornamentFreeze')}
        active={locked}
      >
        {locked ? <Lock size={12} strokeWidth={1.8} /> : <Unlock size={12} strokeWidth={1.8} />}
      </IconButton>
      <IconButton onClick={onRemove} title={t('appearance.ornamentRemove')}>
        <X size={12} strokeWidth={1.8} />
      </IconButton>
    </div>
  );
}

// ── The section ──────────────────────────────────────────────────────────────

export default function OrnamentTiles() {
  const { t } = useI18n();
  const {
    prefs, setOn, setClockStyle, setWeatherCity,
    addTzClock, addImageItem, removeOrnamentItem,
  } = useOrnaments();

  const [open, setOpen] = useState<TileId | null>(null);
  const [cityDraft, setCityDraft] = useState(prefs.weather.city);
  // Adopt a city set elsewhere (another window, a reset) without clobbering
  // what is being typed here.
  useEffect(() => { setCityDraft(prefs.weather.city); }, [prefs.weather.city]);
  const toggleOpen = (id: TileId) => setOpen(cur => (cur === id ? null : id));

  const commitCity = () => {
    // One commit per edit, not per keystroke: each one is a provider lookup.
    if (cityDraft.trim() !== prefs.weather.city) setWeatherCity(cityDraft);
  };

  const pickImage = useCallback(async (kind: ImageKind) => {
    try {
      const path = await window.mnemo.dialog.selectFile(
        kind === 'photos'
          ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
          : [{ name: 'Stickers', extensions: ['png', 'webp', 'svg', 'gif', 'jpg', 'jpeg', 'apng', 'avif', 'bmp'] }],
      );
      if (path) addImageItem(kind, path);
    } catch (err) {
      // A cancelled or broken native dialog is not silent.
      console.warn('[ORNAMENT] image pick failed:', err);
    }
  }, [addImageItem]);

  const count = (n: number, key: string) => (n === 0 ? t('appearance.ornamentNone') : t(key, { n }));

  const imagePanel = (kind: ImageKind, addLabel: string) => {
    const items = prefs[kind];
    const atCap = items.length >= ITEM_CAPS[kind];
    return (
      <>
        {items.map(it => (
          <ImageItemRow
            key={it.id}
            path={it.path}
            locked={!!it.locked}
            onLock={() => setOrnamentItemLocked(kind, it.id, !it.locked)}
            onRemove={() => removeOrnamentItem(kind, it.id)}
          />
        ))}
        <div style={rowStyle}>
          <button
            onClick={() => { void pickImage(kind); }}
            disabled={atCap}
            style={{ ...buttonStyle, opacity: atCap ? 0.5 : 1, cursor: atCap ? 'default' : 'pointer' }}
          >
            <ImagePlus size={13} strokeWidth={1.8} />
            {addLabel}
          </button>
          {atCap && <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('appearance.ornamentLimit')}</span>}
        </div>
      </>
    );
  };

  const styleButton = (style: ClockStyle, label: string) => (
    <button
      onClick={() => setClockStyle(style)}
      aria-pressed={prefs.clockStyle === style}
      style={{
        ...buttonStyle,
        color: prefs.clockStyle === style ? 'var(--text-primary)' : 'var(--text-secondary)',
        border: `1px solid ${prefs.clockStyle === style ? ACCENT : 'var(--border-subtle)'}`,
      }}
    >
      {label}
    </button>
  );

  const panels: Record<TileId, ReactNode> = {
    clock: (
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {styleButton('digital', t('appearance.clockStyleDigital'))}
        {styleButton('analog', t('appearance.clockStyleAnalog'))}
      </div>
    ),
    weather: (
      <div style={{ ...rowStyle, flexWrap: 'wrap' }}>
        <span style={{ flex: 1 }}>{t('appearance.weatherCity')}</span>
        <input
          type="text"
          value={cityDraft}
          placeholder={t('appearance.weatherCityPlaceholder')}
          onChange={e => setCityDraft(e.target.value)}
          onBlur={commitCity}
          onKeyDown={e => { if (e.key === 'Enter') commitCity(); }}
          style={{ ...inputStyle, width: '180px' }}
        />
      </div>
    ),
    tzClocks: (
      <>
        {prefs.tzClocks.map(c => (
          <div key={c.id} style={rowStyle}>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {c.label || defaultTzLabel(c.tz)}
              <span style={{ color: 'var(--text-muted)', marginLeft: 6, fontSize: '11px' }}>{c.tz}</span>
            </span>
            <IconButton onClick={() => removeOrnamentItem('tzClocks', c.id)} title={t('appearance.ornamentRemove')}>
              <X size={12} strokeWidth={1.8} />
            </IconButton>
          </div>
        ))}
        {prefs.tzClocks.length >= ITEM_CAPS.tzClocks ? (
          <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
            {t('appearance.ornamentLimit')}
          </p>
        ) : (
          <TzPicker onAdd={(tz, label) => addTzClock(tz, label)} />
        )}
      </>
    ),
    photos: imagePanel('photos', t('appearance.photoAdd')),
    stickers: (
      <>
        {imagePanel('stickers', t('appearance.stickerAdd'))}
        <StickerSubLibraries />
      </>
    ),
  };

  const titles: Record<TileId, string> = {
    clock: t('appearance.ornamentClock'),
    weather: t('appearance.ornamentWeather'),
    tzClocks: t('appearance.ornamentTzTitle'),
    photos: t('appearance.ornamentPhotosTitle'),
    stickers: t('appearance.ornamentStickersTitle'),
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
        {t('appearance.ornamentsDesc')}
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        <Tile
          id="clock"
          icon={<Clock size={15} strokeWidth={1.7} />}
          title={titles.clock}
          state={prefs.clock.on
            ? t(prefs.clockStyle === 'analog' ? 'appearance.clockStyleAnalog' : 'appearance.clockStyleDigital')
            : t('appearance.ornamentOff')}
          open={open === 'clock'}
          onOpen={() => toggleOpen('clock')}
          toggle={{ on: prefs.clock.on, onToggle: () => setOn('clock', !prefs.clock.on) }}
        />
        <Tile
          id="weather"
          icon={<CloudSun size={15} strokeWidth={1.7} />}
          title={titles.weather}
          state={!prefs.weather.on
            ? t('appearance.ornamentOff')
            // Two words on the tile: the long sentence, which sends the reader
            // here, is for the weather ornament on the board.
            : prefs.weather.city || t('appearance.weatherNoCityShort')}
          open={open === 'weather'}
          onOpen={() => toggleOpen('weather')}
          toggle={{ on: prefs.weather.on, onToggle: () => setOn('weather', !prefs.weather.on) }}
        />
        <Tile
          id="tzClocks"
          icon={<Globe size={15} strokeWidth={1.7} />}
          title={titles.tzClocks}
          state={count(prefs.tzClocks.length, 'appearance.ornamentCountClocks')}
          open={open === 'tzClocks'}
          onOpen={() => toggleOpen('tzClocks')}
        />
        <Tile
          id="photos"
          icon={<ImageIcon size={15} strokeWidth={1.7} />}
          title={titles.photos}
          state={count(prefs.photos.length, 'appearance.ornamentCountPhotos')}
          open={open === 'photos'}
          onOpen={() => toggleOpen('photos')}
          add={{ label: t('appearance.photoAdd'), onAdd: () => { void pickImage('photos'); }, disabled: prefs.photos.length >= ITEM_CAPS.photos }}
        />
        <Tile
          id="stickers"
          icon={<Sticker size={15} strokeWidth={1.7} />}
          title={titles.stickers}
          state={count(prefs.stickers.length, 'appearance.ornamentCountStickers')}
          open={open === 'stickers'}
          onOpen={() => toggleOpen('stickers')}
          add={{ label: t('appearance.stickerAdd'), onAdd: () => { void pickImage('stickers'); }, disabled: prefs.stickers.length >= ITEM_CAPS.stickers }}
        />
      </div>

      {open && (
        <div style={{
          display: 'flex', flexDirection: 'column', gap: '8px',
          padding: '12px', borderRadius: '12px',
          background: 'var(--bg-surface)',
          border: `1px solid ${ACCENT}`,
        }}>
          <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
            {titles[open]}
          </p>
          {panels[open]}
        </div>
      )}
    </div>
  );
}

/** The two sticker sources, each behind its own switch inside the drawer. */
function StickerSubLibraries() {
  const { t } = useI18n();
  const { prefs } = useOrnaments();
  const [which, setWhich] = useState<'none' | 'builtin' | 'folders'>('none');
  const atCap = prefs.stickers.length >= ITEM_CAPS.stickers;

  return (
    <>
      <div style={{ ...rowStyle, flexWrap: 'wrap' }}>
        <button
          onClick={() => setWhich(w => (w === 'builtin' ? 'none' : 'builtin'))}
          style={{ ...buttonStyle, border: `1px solid ${which === 'builtin' ? ACCENT : 'var(--border-subtle)'}` }}
        >
          <Sparkles size={13} strokeWidth={1.8} />
          {t('appearance.stickerLibrary')}
        </button>
        <button
          onClick={() => setWhich(w => (w === 'folders' ? 'none' : 'folders'))}
          style={{ ...buttonStyle, border: `1px solid ${which === 'folders' ? ACCENT : 'var(--border-subtle)'}` }}
        >
          <FolderTree size={13} strokeWidth={1.8} />
          {t('appearance.stickerFolders')}
        </button>
      </div>
      {which === 'builtin' && <StickerLibrary atCap={atCap} />}
      {which === 'folders' && <StickerFolderLibrary atCap={atCap} />}
    </>
  );
}
