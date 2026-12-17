// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The help card quotes commands in the card's own language, in all seven
 * (doc 31 §14.14, doc 121 §10): the router has command words in each of them,
 * so no card quotes the English commands and none needs a line saying so.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';
import de from '../../../i18n/locales/de.json';
import pt from '../../../i18n/locales/pt.json';
import ru from '../../../i18n/locales/ru.json';
import zh from '../../../i18n/locales/zh.json';
import { currentLang, setLang, type LangCode } from '../../../i18n/useI18n';
import OrbHelpCard from './OrbHelpCard';

const LOCALES = { en, fr, es, de, pt, ru, zh } as const;
const before: LangCode = currentLang();
afterEach(() => { act(() => { setLang(before); }); });

const card = () => render(<OrbHelpCard atRest micOff={false} onClose={() => {}} onNever={() => {}} />);

describe('OrbHelpCard — the languages of the commands', () => {
  it.each(Object.keys(LOCALES) as LangCode[])('in %s the examples are sentences of that language', (lang) => {
    act(() => { setLang(lang); });
    card();
    const text = screen.getByTestId('orb-help').textContent ?? '';
    expect(text).toContain(LOCALES[lang].voice.help.openNotes);
    if (lang !== 'en') expect(text).not.toContain(en.voice.help.openNotes);
  });
});
