// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * avatarFamilies — the faces offered on the onboarding's last step, by family,
 * and where each sits on the ring around the brain (doc 192 §16). Apart from
 * the components so they export a component only (Fast Refresh). A family label
 * sits just inside its run, between the faces and the brain.
 *
 * @module components/onboarding/avatarFamilies
 */
import { ANIMAL_SHAPES, PORTRAIT_SHAPES } from '@mnemosyne_os/avatar/portraitIds';
import { ROBOT_IDS } from '@mnemosyne_os/avatar/robotRecipes';

export type FamilyId = 'humans' | 'animals' | 'robots';

export const AVATAR_FAMILIES: ReadonlyArray<{ id: FamilyId; faces: readonly string[] }> = [
  { id: 'humans', faces: PORTRAIT_SHAPES.filter(f => !ANIMAL_SHAPES.includes(f)) },
  { id: 'animals', faces: ANIMAL_SHAPES },
  { id: 'robots', faces: ROBOT_IDS },
];

export interface RingSpot { id: string; family: FamilyId; x: number; y: number; order: number }
export interface FamilyLabelSpot { family: FamilyId; x: number; y: number }

/**
 * The faces on an ellipse around the stage's centre, each family in one run with
 * an empty slot between families, the first family centred at the top.
 * `x`/`y` are percents of the stage; `order` is the face's place in the reveal.
 */
export function ringLayout(rx = 38, ry = 38, cx = 50, cy = 48, labelOut = -10): { faces: RingSpot[]; labels: FamilyLabelSpot[] } {
  const slots = AVATAR_FAMILIES.reduce((n, f) => n + f.faces.length + 1, 0);
  const step = (Math.PI * 2) / slots;
  const first = AVATAR_FAMILIES[0]?.faces.length ?? 0;
  // Slot 0 sits so the first family's middle is straight up.
  const angleOf = (slot: number) => -Math.PI / 2 + (slot - (first - 1) / 2) * step;
  const at = (a: number, out = 0) => ({ x: cx + Math.cos(a) * (rx + out), y: cy + Math.sin(a) * (ry + out) });
  const faces: RingSpot[] = [];
  const labels: FamilyLabelSpot[] = [];
  let slot = 0, order = 0;
  for (const fam of AVATAR_FAMILIES) {
    const start = slot;
    for (const id of fam.faces) faces.push({ id, family: fam.id, ...at(angleOf(slot++)), order: order++ });
    labels.push({ family: fam.id, ...at(angleOf(start + (fam.faces.length - 1) / 2), labelOut) });
    slot++; // the gap after the family
  }
  return { faces, labels };
}
