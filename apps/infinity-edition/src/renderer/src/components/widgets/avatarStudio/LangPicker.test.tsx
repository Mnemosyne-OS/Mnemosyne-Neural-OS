// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LangPicker.test.tsx — the language by its flag, and the amber note (doc 181
 * §13.2): a flag drawn for each of the seven, and the note says the language
 * her voice actually reads in when it is not the one chosen.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';
import type { Avatar } from '../../../theme/useAvatars';
import { LangPicker } from './LangPicker';
import { SpokenLangNote } from './SpokenLangNote';

const ana: Avatar = { id: 'avatar-ana', name: 'Ana', face: { ...DEFAULT_AI_FACE, face: 'amara' }, voice: { family: 'local', localEngine: 'piper' }, lang: 'fr' };

describe('LangPicker', () => {
  it('draws a flag for each of the seven, named in its label', () => {
    const { container } = render(<LangPicker compact value="fr" onPick={vi.fn()} />);
    expect([...container.querySelectorAll('svg[data-flag]')].map(s => s.getAttribute('data-flag'))).toEqual(['en', 'fr', 'es', 'de', 'pt', 'ru', 'zh']);
    expect(screen.getByRole('radio', { name: 'Français' })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('SpokenLangNote', () => {
  it('says nothing when her voice reads in the language chosen', () => {
    const { container } = render(<SpokenLangNote avatar={ana} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says the language her voice reads in when it is another', () => {
    // Piper has no German voice: she reads in English.
    render(<SpokenLangNote avatar={{ ...ana, lang: 'de' }} />);
    expect(screen.getByRole('note')).toHaveTextContent('English');
  });

  it('says nothing for the app’s language or a voice that is not local', () => {
    const { container } = render(<>
      <SpokenLangNote avatar={{ ...ana, lang: null }} />
      <SpokenLangNote avatar={{ ...ana, voice: { family: 'system' }, lang: 'de' }} />
    </>);
    expect(container).toBeEmptyDOMElement();
  });
});
