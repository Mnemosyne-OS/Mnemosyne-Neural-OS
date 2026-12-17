// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Shared option lists and keyboard helpers for the Neural Graph controls.
 */

/** All selectable graph topologies, in display order. */
export const TOPOLOGY_OPTIONS = ['brain', 'cylindrical', 'spherical', 'toroidal', 'flat', 'mobius', 'klein', 'lorenz', 'double_helix', 'trefoil', 'rossler', 'dini', 'seashell', 'torus_knot', 'borromean', 'astroid', 'enneper', 'saddle', 'catenoid', 'clifford'];

/** All selectable prime modulation families, in display order. */
export const PRIME_FAMILY_OPTIONS = ['standard', 'twin', 'sophie', 'mersenne', 'euler', 'icard', 'trochet', 'nieman'];

/**
 * Cycles a <select> through its options with Up/Down arrow keys.
 * Prevents the keypress from bubbling to graph camera controls.
 *
 * @param e - Keyboard event from the select element
 * @param options - Option values in display order
 * @param currentValue - Currently selected value
 * @param onChange - Callback fired with the next value
 */
export function handleSelectArrowKeys(
  e: React.KeyboardEvent<HTMLSelectElement>,
  options: string[],
  currentValue: string,
  onChange: (val: string) => void
): void {
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    e.stopPropagation();
    const currentIndex = options.indexOf(currentValue);
    if (currentIndex === -1) return;

    let nextIndex = currentIndex;
    if (e.key === 'ArrowDown') {
      nextIndex = Math.min(currentIndex + 1, options.length - 1);
    } else if (e.key === 'ArrowUp') {
      nextIndex = Math.max(currentIndex - 1, 0);
    }
    const next = options[nextIndex];
    if (next !== undefined) onChange(next);
  }
}
