// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAiFace — the face the assistant wears on the board now (doc 180 §10): the
 * face of the avatar of the desktop shown (doc 181 §2), or of the default
 * avatar.
 *
 * When a face is set, the board draws it in the particle layer's place
 * (BackgroundLayer): a single particle scene at a time. Changing it changes
 * that avatar's face, in every window that reads it.
 *
 * @module theme/useAiFace
 */
import { useState, useEffect, useCallback } from 'react';
import { getActiveDesktop, onActiveDesktopChange } from '../lib/activeDesktop';
import { avatarForDesktop, onAvatarBookChange, patchAvatar, readAvatarBook, writeAvatarBook } from './useAvatars';
import type { AiFaceConfig } from './aiFaceConfig';

export { AI_FACE_IDS, DEFAULT_AI_FACE, coerceAiFace, type AiFaceConfig, type AiFaceId } from './aiFaceConfig';

/** The face worn now: the shown desktop's avatar's, or the default avatar's. */
export function readAiFace(): AiFaceConfig {
  return avatarForDesktop(readAvatarBook(), getActiveDesktop()?.id ?? null).face;
}

/** The face worn now and its setter (it changes the wearing avatar's face). */
export function useAiFace(): [AiFaceConfig, (patch: Partial<AiFaceConfig>) => void] {
  const [cfg, setCfg] = useState<AiFaceConfig>(readAiFace);

  useEffect(() => {
    const reread = () => setCfg(readAiFace());
    const offBook = onAvatarBookChange(reread);
    const offDesk = onActiveDesktopChange(reread);
    return () => { offBook(); offDesk(); };
  }, []);

  const update = useCallback((patch: Partial<AiFaceConfig>) => {
    const book = readAvatarBook();
    const wearer = avatarForDesktop(book, getActiveDesktop()?.id ?? null);
    const next = patchAvatar(book, wearer.id, { face: patch });
    writeAvatarBook(next);
    setCfg(avatarForDesktop(next, getActiveDesktop()?.id ?? null).face);
  }, []);

  return [cfg, update];
}
