// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The purge confirmation's line about the app's pictures (2026-10-17): the
 * purge sends them to the trash, and the person is told how many.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { purgeRefusalText, sandboxImagesLine } from './sandboxImagesLine';
import { UninstallMemoryDialog } from '../components/widgets/mnemohub/UninstallMemoryDialog';
import en from '../i18n/locales/en.json';

const hub = (en as { hub: { sandboxImages: { toTrash: string; toTrashUnknown: string; trashFailed: string } } }).hub.sandboxImages;
const t = (k: string) => (k === 'hub.sandboxImages.toTrash' ? hub.toTrash : k === 'hub.sandboxImages.toTrashUnknown' ? hub.toTrashUnknown
  : k === 'hub.sandboxImages.trashFailed' ? hub.trashFailed : k);

describe('sandboxImagesLine', () => {
  it('says the count, and nothing when there is nothing to lose', () => {
    expect(sandboxImagesLine(t, 67)).toContain('67');
    expect(sandboxImagesLine(t, 67)).not.toContain('{n}');
    expect(sandboxImagesLine(t, 0)).toBeNull();
    expect(sandboxImagesLine(t, undefined)).toBeNull();
  });

  it('an unreadable count is said as "the images", never as a number', () => {
    expect(sandboxImagesLine(t, -1)).toBe(hub.toTrashUnknown);
  });

  it('🚨 the uninstall confirmation shows it', () => {
    const noop = () => {};
    render(createElement(UninstallMemoryDialog, { t, name: 'Vitrine', chronicles: 3, images: 67, onKeep: noop, onPurge: noop, onCancel: noop }));
    expect(screen.getByText(hub.toTrash.replace('{n}', '67'))).toBeTruthy();
  });
});

describe('purgeRefusalText', () => {
  it('a refused trash gets its own sentence, any other error keeps its wording', () => {
    expect(purgeRefusalText(t, 'IMAGES_TRASH_FAILED')).toBe(hub.trashFailed);
    expect(purgeRefusalText(t, 'SANDBOX_NOT_FOUND')).toBeNull();
    expect(purgeRefusalText(t, undefined)).toBeNull();
  });
});
