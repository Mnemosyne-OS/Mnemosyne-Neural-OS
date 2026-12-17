// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * robotFaces.test.ts — a robot of the avatar package as the assistant's face in
 * the app: the setting keeps its id, and it is never a face of one's own.
 */
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { ROBOT_IDS, isRobotId } from '@mnemosyne_os/avatar/robotRecipes';
import { robotFigure } from '@mnemosyne_os/avatar/robotSpec';
import { coerceAiFace } from '../../../theme/aiFaceConfig';
import { isCustomFaceId, useCustomFaceFigure } from '../../../theme/useCustomFaces';

describe('the robots as faces', () => {
  it('a robot id is a face the setting keeps; an unknown one falls back', () => {
    expect(coerceAiFace({ face: 'robot-pixel' }).face).toBe('robot-pixel');
    expect(coerceAiFace({ face: 'robot-nobody' }).face).toBe('none');
    expect(isRobotId('robot-rouage')).toBe(true);
  });

  it('a robot is never a face of one’s own (no file, no license), and the scene gets its figure', () => {
    for (const id of ROBOT_IDS) expect(isCustomFaceId(id)).toBe(false);
    const { result } = renderHook(() => useCustomFaceFigure('robot-boulon'));
    expect(result.current.status).toBe('ready');
    expect(result.current.figure).toBe(robotFigure('robot-boulon'));
  });
});
