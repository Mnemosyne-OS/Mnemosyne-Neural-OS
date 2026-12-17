// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * brainShapeIds.test.ts — the background setting lists the same figures as the
 * avatar package's generator, minus the faces, which belong to the assistant
 * (Settings › Profile).
 */
import { describe, it, expect } from 'vitest';
import { BRAIN_SHAPES } from '@mnemosyne_os/avatar/brainShapes';
import { isPortraitShape } from '@mnemosyne_os/avatar/portraitIds';
import { BRAIN_SHAPE_IDS } from '../../../theme/useBackground';

describe('the background figures', () => {
  it('the background offers every figure but the faces, which belong to the assistant (Settings › Profile)', () => {
    expect([...BRAIN_SHAPE_IDS]).toEqual(BRAIN_SHAPES.filter(s => !isPortraitShape(s)));
  });
});
