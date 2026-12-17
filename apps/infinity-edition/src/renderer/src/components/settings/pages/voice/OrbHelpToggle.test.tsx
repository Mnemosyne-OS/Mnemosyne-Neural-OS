// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * « Afficher l'aide de l'orbe » in Settings › Voice (doc 31 §14.14, Tony
 * 2026-10-16: « fais un toggle afficher l'aide, c'est ça qui manque »). It
 * drives the very facts the card and the ring's « ? » read.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { OrbHelpToggle } from './OrbHelpToggle';
import { readOrbHelpHidden, writeOrbHelpHidden, writeOrbHelpClosed, readOrbHelpClosed } from '../../../shell/floatingOrb/orbHelpStore';

const t = (k: string, p?: Record<string, string>) => (p ? `${k} ${JSON.stringify(p)}` : k);

beforeEach(() => { writeOrbHelpHidden(false); writeOrbHelpClosed(false); });

describe('OrbHelpToggle', () => {
  it('turns « Ne plus afficher » off and on, and is on when the card shows', () => {
    writeOrbHelpHidden(true);
    render(<OrbHelpToggle t={t} />);
    const sw = screen.getByRole('switch');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    expect(readOrbHelpHidden()).toBe(false);
    expect(sw.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sw);
    expect(readOrbHelpHidden()).toBe(true);
    expect(sw.getAttribute('aria-checked')).toBe('false');
  });

  it('brings back a card closed for this session too', () => {
    writeOrbHelpClosed(true);
    render(<OrbHelpToggle t={t} />);
    fireEvent.click(screen.getByRole('switch'));
    expect(readOrbHelpClosed()).toBe(false);
    expect(readOrbHelpHidden()).toBe(false);
  });

  it('names the card by its own title', () => {
    render(<OrbHelpToggle t={t} />);
    expect(screen.getByRole('switch').textContent).toContain('"title":"voice.help.title"');
  });
});
