// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BuildHero: the creator card's beta button opens the Création screen.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BuildHero } from './BuildHero';
import { CREATION_OPEN_EVENT } from '../../../lib/creationOpen';

describe('BuildHero', () => {
  it('opens the Création screen from the creator card, with no request', () => {
    const heard = vi.fn();
    const listener = (e: Event) => heard((e as CustomEvent).detail);
    window.addEventListener(CREATION_OPEN_EVENT, listener);
    try {
      render(
        <BuildHero
          t={(k) => k}
          onCreate={() => {}}
          onLearn={() => {}}
          onAddExternal={() => {}}
          slot="unknown"
          externalCount={null}
        />,
      );
      const button = screen.getByTestId('build-hero-try-creation');
      expect(button.textContent).toContain('hub.buildHero.tryCreation');
      fireEvent.click(button);
      expect(heard).toHaveBeenCalledWith({});
    } finally {
      window.removeEventListener(CREATION_OPEN_EVENT, listener);
    }
  });
});
