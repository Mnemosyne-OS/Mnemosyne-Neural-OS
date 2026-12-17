// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AvatarCard — Settings › Profile › Assistants by desktop (doc 181 §4,
 * §13.7, §13.8). There is no single assistant any more: each desktop shows the
 * avatar it wears, as points, with its name and its personality, the
 * principal one marked (the default avatar, named in the card beside). Then
 * the way into the Avatar Studio, where faces, voices, personalities and
 * desktops are set. The Studio is a window of the board, never a page here.
 *
 * The pencil on a desktop gives it another avatar from a short list (the
 * principal one, the favorites, then « all »): one click, no Studio to open.
 * It changes who wears the desktop, never the avatar itself.
 *
 * Before the board has published its desktops, the principal assistant
 * alone, with no pencil: there is no desktop to give anything to.
 *
 * @module settings/AvatarCard
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { avatarDisplayName, avatarForDesktop, useAvatarBook, type Avatar, type AvatarBook } from '../../../theme/useAvatars';
import { useActiveDesktop } from '../../../lib/useActiveDesktop';
import { useAssistantName } from '../../../hooks/useAssistantName';
import { lensOf } from '../../widgets/chat/mbtiLens';
import { SettingsCard } from '../SettingsCard';
import { FaceThumbById } from '../../widgets/avatarStudio/FaceThumb';
import { deskChoices, giveDesktop } from '../../widgets/avatarStudio/catalogueModel';
import { GlyphPencil } from '../../ui/Glyphs';

// 2026-11-14 (chosen-state-invisible): the principal mark, the open pencil,
// the worn avatar and the Studio button were a success green; what is chosen
// wears the app accent on every Settings page (style-cartouche §2).
const CHOSEN = 'var(--accent)';
/**
 * The « principal » mark. The accent as the colour of 10 px text measured
 * about 3.7:1 on the dark theme, under the 4.5:1 floor: the word sits ON the
 * accent instead, in the colour each theme writes for that (§2's ✓ badge).
 */
const PRINCIPAL_TAG: React.CSSProperties = {
  fontSize: 11, fontWeight: 600, lineHeight: '16px', padding: '0 6px', borderRadius: 999,
  background: CHOSEN, color: 'var(--text-on-accent)', whiteSpace: 'nowrap',
};
const EDGE = 'color-mix(in srgb, var(--text-primary) 16%, transparent)';
const FILL = 'color-mix(in srgb, var(--text-primary) 7%, transparent)';

export function AvatarCard() {
  const { t } = useI18n();
  const [book, changeBook] = useAvatarBook();
  const board = useActiveDesktop();
  const principalName = useAssistantName();
  const [openDesk, setOpenDesk] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const openRow = useRef<HTMLLIElement | null>(null);
  const nameOf = (a: Avatar) => avatarDisplayName(a, book, principalName) || t('avatarStudio.unnamed');
  const rows = board && board.desktops.length > 0
    ? board.desktops.map((d, i) => {
      const name = d.name || t('avatarStudio.desktopN', { n: i + 1 });
      return { key: d.id, deskId: d.id as string | null, name, desk: `${name}${d.id === board.id ? ` · ${t('avatarStudio.shown')}` : ''}`, avatar: avatarForDesktop(book, d.id) };
    })
    : [{ key: 'principal', deskId: null, name: '', desk: '', avatar: avatarForDesktop(book, null) }];

  // The list closes on Escape and on a press outside its row; the pencil inside the row toggles it.
  // Escape is heard in the CAPTURE phase and kept: the board's solo view listens
  // on window too, and closing this list also left the solo view (review of the
  // UX pass, 2026-11-14, the same family as the confirm dialogs).
  useEffect(() => {
    if (!openDesk) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpenDesk(null);
    };
    const onDown = (e: PointerEvent) => { if (!(e.target instanceof Node && openRow.current?.contains(e.target))) setOpenDesk(null); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [openDesk]);

  const toggle = (deskId: string) => { setShowAll(false); setOpenDesk(o => (o === deskId ? null : deskId)); };
  const give = (deskId: string, avatarId: string) => { changeBook(b => giveDesktop(b, deskId, avatarId)); setOpenDesk(null); };

  return (
    <SettingsCard title={t('avatarStudio.byDesk')}>
      <ul
        aria-label={t('avatarStudio.byDesk')}
        style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))' }}
      >
        {rows.map(({ key, deskId, name, desk, avatar }) => {
          const lens = lensOf(avatar);
          const open = deskId !== null && openDesk === deskId;
          const label = t('avatarStudio.deskPick.change', { desk: name });
          return (
            <li key={key} ref={open ? openRow : undefined} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              <FaceThumbById face={avatar.face.face} photoColors={avatar.face.colors === 'photo'} w={36} h={52} />
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                {desk && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{desk}</span>}
                <span style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 600 }}>
                  {nameOf(avatar)}
                  {avatar.id === book.defaultId && (
                    <span data-testid="avatar-principal" style={{ ...PRINCIPAL_TAG, marginLeft: 8 }}>{t('avatarStudio.principal')}</span>
                  )}
                </span>
                <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{lens === 'off' ? t('chat.lensOff') : lens}</span>
              </span>
              {deskId !== null && (
                <button
                  type="button" aria-label={label} title={label} aria-expanded={open} onClick={() => toggle(deskId)}
                  style={{
                    marginLeft: 'auto', flexShrink: 0, width: 30, height: 30, display: 'grid', placeItems: 'center', borderRadius: 8, cursor: 'pointer',
                    color: open ? 'var(--text-primary)' : 'var(--text-secondary)',
                    background: open ? `color-mix(in srgb, ${CHOSEN} 20%, ${FILL})` : FILL,
                    border: `1px solid ${open ? `color-mix(in srgb, ${CHOSEN} 60%, transparent)` : EDGE}`,
                  }}
                >
                  <GlyphPencil size={14} />
                </button>
              )}
              {open && deskId !== null && (
                <DeskPick
                  book={book} deskId={deskId} label={label} wornId={avatar.id} showAll={showAll} nameOf={nameOf}
                  onAll={() => setShowAll(true)} onPick={id => give(deskId, id)}
                />
              )}
            </li>
          );
        })}
      </ul>
      <button
        onClick={() => window.dispatchEvent(new CustomEvent('mnemo:open-avatar-studio'))}
        style={{
          marginTop: 12, padding: '9px 16px', borderRadius: 10, fontSize: 13, cursor: 'pointer', color: 'var(--text-primary)',
          background: `color-mix(in srgb, ${CHOSEN} 24%, ${FILL})`,
          border: `1px solid color-mix(in srgb, ${CHOSEN} 60%, transparent)`,
          backdropFilter: 'blur(16px) saturate(170%)',
          boxShadow: 'inset 0 1px 0 color-mix(in srgb, #fff 22%, transparent)',
        }}
      >
        ◉ {t('avatarStudio.open')}
      </button>
    </SettingsCard>
  );
}

interface DeskPickProps {
  book: AvatarBook;
  deskId: string;
  label: string;
  /** The avatar the desktop wears now: in the accent. */
  wornId: string;
  showAll: boolean;
  nameOf: (a: Avatar) => string;
  onAll: () => void;
  onPick: (avatarId: string) => void;
}

/** The short list under a desktop's pencil (doc 181 §13.8): one click gives the desktop that avatar. */
function DeskPick({ book, deskId, label, wornId, showAll, nameOf, onAll, onPick }: DeskPickProps) {
  const { t } = useI18n();
  const { choices, hidden } = deskChoices(book, deskId, showAll);
  const chip = {
    display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '4px 8px', borderRadius: 8, cursor: 'pointer',
    fontSize: 13, textAlign: 'left' as const, color: 'var(--text-primary)',
  };
  return (
    <div
      role="group" aria-label={label}
      style={{
        position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 30, display: 'flex', flexDirection: 'column', gap: 4,
        maxHeight: 320, overflowY: 'auto', padding: 6, borderRadius: 12, background: 'var(--bg-menu)', border: `1px solid ${EDGE}`,
        boxShadow: '0 14px 32px -12px color-mix(in srgb, #000 60%, transparent)',
      }}
    >
      {choices.map(a => {
        const chosen = a.id === wornId;
        return (
          <button
            key={a.id} type="button" aria-pressed={chosen} onClick={() => onPick(a.id)}
            style={{
              ...chip,
              background: chosen ? `color-mix(in srgb, ${CHOSEN} 22%, ${FILL})` : 'transparent',
              border: `1px solid ${chosen ? `color-mix(in srgb, ${CHOSEN} 60%, transparent)` : 'transparent'}`,
            }}
          >
            <FaceThumbById face={a.face.face} photoColors={a.face.colors === 'photo'} w={22} h={32} />
            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {a.favorite ? '★ ' : ''}{nameOf(a)}
            </span>
            {a.id === book.defaultId && <span style={PRINCIPAL_TAG}>{t('avatarStudio.principal')}</span>}
          </button>
        );
      })}
      {hidden > 0 && (
        <button type="button" onClick={onAll} style={{ ...chip, background: 'transparent', border: '1px solid transparent', color: 'var(--text-secondary)' }}>
          {t('avatarStudio.deskPick.all', { n: hidden })}
        </button>
      )}
      {book.avatars.length === 1 && (
        <span style={{ padding: '4px 8px', fontSize: 11, color: 'var(--text-muted)' }}>{t('avatarStudio.deskPick.onlyOne')}</span>
      )}
    </div>
  );
}
