// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { hubExplainerVideo } from './hubExplainerVideo';

describe('hubExplainerVideo', () => {
  it("the video in the person's language, English for the others", () => {
    expect(hubExplainerVideo('fr')).toEqual({ videoId: 'c69xuETxOWM', lang: 'fr' });
    expect(hubExplainerVideo('en')).toEqual({ videoId: '2Rm6lkap1w8', lang: 'en' });
    expect(hubExplainerVideo('es')).toEqual({ videoId: 'bWZOEzxnxiE', lang: 'es' });
    expect(hubExplainerVideo('de')).toEqual({ videoId: '2Rm6lkap1w8', lang: 'en' });
    expect(hubExplainerVideo('zh')).toEqual({ videoId: '2Rm6lkap1w8', lang: 'en' });
  });
});
