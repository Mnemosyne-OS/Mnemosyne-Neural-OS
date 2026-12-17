// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AvatarCatalogue.test.tsx — the star of an avatar in the Studio's catalogue
 * (doc 181 §13.8): the Selection panel stars the picked avatar or takes the
 * star back, and a starred avatar says so on its card.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, within, fireEvent } from '@testing-library/react';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';
import type { Avatar, AvatarBook } from '../../../theme/useAvatars';

vi.mock('../../../i18n/useI18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../i18n/useI18n')>();
  const t = (k: string) => k;
  return { ...actual, useI18n: () => ({ t, lang: 'en' }) };
});
vi.mock('./FaceThumb', () => ({ FaceThumbById: ({ face }: { face: string }) => <span data-face={face} /> }));
vi.mock('./SpokenLangNote', () => ({ SpokenLangNote: () => null }));

import { AvatarCatalogue } from './AvatarCatalogue';

afterEach(() => cleanup());

const av = (id: string, name: string, over: Partial<Avatar> = {}): Avatar => ({ id, name, face: { ...DEFAULT_AI_FACE, face: 'woman' }, voice: null, lang: null, ...over });

function renderWith(book: AvatarBook, onFavorite = vi.fn()) {
  render(
    <AvatarCatalogue
      book={book} wornId={book.defaultId} selectedId="avatar-bea" nameOf={a => a.name} voiceOf={() => ''}
      onOpen={vi.fn()} onCreateFrom={vi.fn()} onCreate={vi.fn()} onAssign={vi.fn()} onMakeDefault={vi.fn()} onLang={vi.fn()}
      onFavorite={onFavorite} onStudio={vi.fn()}
    />,
  );
  return onFavorite;
}

describe('the star of an avatar (doc 181 §13.8)', () => {
  it('the picked avatar is starred from the Selection panel', () => {
    const onFavorite = renderWith({ avatars: [av('avatar-irina', 'Irina'), av('avatar-bea', 'Bea')], defaultId: 'avatar-irina', byDesktop: {} });
    const panel = screen.getByRole('complementary', { name: 'avatarStudio.selection' });
    const star = within(panel).getByRole('button', { name: 'avatarStudio.forge.favorite' });
    expect(star.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(star);
    expect(onFavorite).toHaveBeenCalledWith('avatar-bea', true);
  });

  it('a starred avatar takes its star back, and its card says it is a favorite', () => {
    const onFavorite = renderWith({ avatars: [av('avatar-irina', 'Irina'), av('avatar-bea', 'Bea', { favorite: true })], defaultId: 'avatar-irina', byDesktop: {} });
    const panel = screen.getByRole('complementary', { name: 'avatarStudio.selection' });
    const star = within(panel).getByRole('button', { name: 'avatarStudio.forge.unfavorite' });
    expect(star.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(star);
    expect(onFavorite).toHaveBeenCalledWith('avatar-bea', false);
    const grid = screen.getByRole('listbox', { name: 'avatarStudio.catalogue' });
    expect(within(grid).getByRole('option', { name: /★ Bea/ })).toBeTruthy();
    expect(within(grid).queryByRole('option', { name: /★ Irina/ })).toBeNull();
  });
});
