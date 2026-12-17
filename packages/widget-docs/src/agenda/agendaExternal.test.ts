// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The external door's first pass (doc 153): a source an agent or a cartridge
 * CLAIMS is never carried. Only the app sets `sourceId` (Google import, or the
 * after-meeting dialog after Google answered), so a caller cannot dress an
 * appointment up as one a sync will « update » or point its links anywhere.
 */
import { describe, it, expect } from 'vitest';
import { cleanExternalEvents } from './agendaExternal';

describe('cleanExternalEvents — sources', () => {
  it('drops sourceId, sourceUrl and meetUrl from an external caller', () => {
    const [event] = cleanExternalEvents([{
      title: 'x', start: '2026-09-10T14:00:00',
      sourceId: 'google:primary:spoofed', sourceUrl: 'https://evil.example', meetUrl: 'https://evil.example/meet',
    }]);
    expect(event).toEqual({ title: 'x', start: '2026-09-10T14:00:00' });
  });
});
