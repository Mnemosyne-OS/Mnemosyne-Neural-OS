// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AvatarCard.test.tsx — Settings › Profile › Assistants by desktop (doc 181
 * §13.7): each desktop says the avatar it wears, the principal one marked,
 * with its personality; before the board says its desktops, the principal
 * assistant alone.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, within, fireEvent } from '@testing-library/react';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';
import { addAvatar, assignDesktop, patchAvatar, readAvatarBook, writeAvatarBook } from '../../../theme/useAvatars';
import { publishActiveDesktop, __resetActiveDesktopForTests } from '../../../lib/activeDesktop';

vi.mock('../../../i18n/useI18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../i18n/useI18n')>();
  const t = (k: string) => k;
  return { ...actual, useI18n: () => ({ t, lang: 'en' }) };
});
vi.mock('../../../hooks/useAssistantName', () => ({ useAssistantName: () => 'Irina' }));
vi.mock('../../widgets/avatarStudio/FaceThumb', () => ({ FaceThumbById: ({ face }: { face: string }) => <span data-face={face} /> }));

import { AvatarCard } from './AvatarCard';

beforeEach(() => {
  localStorage.clear();
  __resetActiveDesktopForTests();
  const justin = { id: 'avatar-justin', name: 'Justin', face: { ...DEFAULT_AI_FACE, face: 'man' as const }, voice: null, lang: null, lens: 'ENTJ' as const };
  writeAvatarBook(assignDesktop(addAvatar(readAvatarBook(), justin), 'dev', justin.id));
});
afterEach(() => cleanup());

describe('assistants by desktop', () => {
  it('each desktop says who answers on it, the principal assistant marked', () => {
    publishActiveDesktop({ id: 'main', desktops: [{ id: 'main', name: '' }, { id: 'dev', name: 'Dev' }] });
    render(<AvatarCard />);
    const rows = within(screen.getByRole('list', { name: 'avatarStudio.byDesk' })).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('avatarStudio.desktopN · avatarStudio.shown');
    expect(rows[0]).toHaveTextContent('Irina');
    expect(rows[0]).toHaveTextContent('avatarStudio.principal');
    expect(rows[0]).toHaveTextContent('chat.lensOff');
    expect(rows[1]).toHaveTextContent('Dev');
    expect(rows[1]).toHaveTextContent('Justin');
    expect(rows[1]).not.toHaveTextContent('avatarStudio.principal');
    expect(rows[1]).toHaveTextContent('ENTJ');
    expect(rows[1]?.querySelector('[data-face]')?.getAttribute('data-face')).toBe('man');
  });

  it('the principal mark is a word ON the accent, never the accent as the colour of small text (contrast, 2026-11-14)', () => {
    publishActiveDesktop({ id: 'main', desktops: [{ id: 'main', name: '' }] });
    render(<AvatarCard />);
    const tag = screen.getByTestId('avatar-principal');
    expect(tag.style.color).toBe('var(--text-on-accent)');
    expect(tag.style.background).toBe('var(--accent)');
    expect(parseFloat(tag.style.fontSize)).toBeGreaterThanOrEqual(11);
  });

  it('before the board says its desktops, the principal assistant alone', () => {
    render(<AvatarCard />);
    const rows = within(screen.getByRole('list', { name: 'avatarStudio.byDesk' })).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Irina');
    expect(screen.getByRole('button', { name: /avatarStudio\.open/ })).toBeTruthy();
    // No desktop to give anything to: no pencil.
    expect(screen.queryByRole('button', { name: 'avatarStudio.deskPick.change' })).toBeNull();
  });
});

describe('the pencil of a desktop (doc 181 §13.8)', () => {
  const PENCIL = 'avatarStudio.deskPick.change';
  const rowsOf = () => within(screen.getByRole('list', { name: 'avatarStudio.byDesk' })).getAllByRole('listitem');
  const openPick = (row: number) => {
    fireEvent.click(within(rowsOf()[row]!).getByRole('button', { name: PENCIL }));
    return within(rowsOf()[row]!).getByRole('group', { name: PENCIL });
  };
  beforeEach(() => publishActiveDesktop({ id: 'main', desktops: [{ id: 'main', name: '' }, { id: 'dev', name: 'Dev' }] }));

  it('one click gives the desktop another avatar, and the list closes', () => {
    render(<AvatarCard />);
    const pick = openPick(0);
    expect(within(rowsOf()[0]!).getByRole('button', { name: PENCIL }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(within(pick).getByRole('button', { name: /Justin/ }));
    expect(readAvatarBook().byDesktop.main).toBe('avatar-justin');
    expect(rowsOf()[0]).toHaveTextContent('Justin');
    expect(screen.queryByRole('group', { name: PENCIL })).toBeNull();
  });

  it('the avatar the desktop wears is the chosen one; the principal takes it back to the default', () => {
    render(<AvatarCard />);
    const pick = openPick(1);
    expect(within(pick).getByRole('button', { name: /Justin/ }).getAttribute('aria-pressed')).toBe('true');
    expect(within(pick).getByRole('button', { name: /Irina/ }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(within(pick).getByRole('button', { name: /Irina/ }));
    expect(readAvatarBook().byDesktop).toEqual({});
    expect(rowsOf()[1]).toHaveTextContent('Irina');
  });

  it('Escape or a press outside closes the list; a press inside keeps it', () => {
    render(<AvatarCard />);
    const pick = openPick(0);
    fireEvent.pointerDown(within(pick).getByRole('button', { name: /Justin/ }));
    expect(screen.queryByRole('group', { name: PENCIL })).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: PENCIL })).toBeNull();
    openPick(0);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('group', { name: PENCIL })).toBeNull();
    expect(readAvatarBook().byDesktop.main).toBeUndefined();
  });

  it('keeps its Escape: a window listener (the board leaving its solo view) never hears it (review, 2026-11-14)', () => {
    const board = vi.fn();
    window.addEventListener('keydown', board);
    try {
      render(<AvatarCard />);
      openPick(0);
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('group', { name: PENCIL })).toBeNull();
      expect(board).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', board);
    }
  });

  it('with a favorite, the others wait behind « all »', () => {
    const zoe = { id: 'avatar-zoe', name: 'Zoe', face: { ...DEFAULT_AI_FACE, face: 'mei' as const }, voice: null, lang: null };
    writeAvatarBook(patchAvatar(addAvatar(readAvatarBook(), zoe), 'avatar-justin', { favorite: true }));
    render(<AvatarCard />);
    const pick = openPick(0);
    expect(within(pick).getByRole('button', { name: /★ Justin/ })).toBeTruthy();
    expect(within(pick).queryByRole('button', { name: /Zoe/ })).toBeNull();
    fireEvent.click(within(pick).getByRole('button', { name: 'avatarStudio.deskPick.all' }));
    fireEvent.click(within(pick).getByRole('button', { name: /Zoe/ }));
    expect(readAvatarBook().byDesktop.main).toBe('avatar-zoe');
  });

  it('a book of one avatar says where the others are made', () => {
    localStorage.clear();
    render(<AvatarCard />);
    const pick = openPick(0);
    expect(within(pick).getAllByRole('button')).toHaveLength(1);
    expect(pick).toHaveTextContent('avatarStudio.deskPick.onlyOne');
  });
});
