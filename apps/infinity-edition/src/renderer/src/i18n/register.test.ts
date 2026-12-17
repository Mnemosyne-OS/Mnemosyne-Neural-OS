// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * register.test.ts — « tu / vous » (Settings › Profile, profile `address`).
 *
 * The base locales keep the tone they were written in; the overlays under
 * `locales/register/<formal|informal>/` hold only the keys whose wording
 * changes. This pins:
 *  - every overlay key exists in its base locale, as a string, with the same
 *    placeholders (an overlay that drops `{{count}}` would say « {{count}} » nowhere);
 *  - every string of the orb that addresses the person in the OTHER register
 *    has its overlay entry, and no overlay entry still uses the other register.
 *    A string added to the orb in « tu » without its « vous » turns this red;
 *  - `t()` / `translate()` / `tArray()` read the overlay of the chosen register,
 *    and only that one;
 *  - the sentence the orb's and the chat's prompts carry.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { act } from '@testing-library/react';
import en from './locales/en.json';
import fr from './locales/fr.json';
import es from './locales/es.json';
import de from './locales/de.json';
import ru from './locales/ru.json';
import {
  REGISTER_BUNDLES, BASE_REGISTER, REGISTER_LANGS, setLang, setRegister, currentRegister, translate,
  type LangCode, type Register,
} from './useI18n';
import { addressInstruction } from './addressInstruction';
import { buildSystemPrompt as buildSpokenPrompt } from '../components/shell/voice/voiceTurnText';
import { buildSpokenRequest } from '../components/shell/voice/spokenRequest';
import { buildSystemPrompt as buildChatPrompt } from '../components/widgets/chat/promptBuilders';

const BASES: Partial<Record<LangCode, Record<string, unknown>>> = { fr, es, de, ru };

/** The namespaces the orb speaks or shows (and the future consent modal, `voice.consent.*`). */
const ORB_NAMESPACES = ['voice', 'voiceAgent', 'assistant', 'orbReading', 'voiceMemory', 'guide'];

/** A whole word, for scripts JS's ASCII-only `\b` cannot see (accents, Cyrillic). */
const words = (list: string, flags = 'iu') => new RegExp(`(?<![\\p{L}])(?:${list})(?![\\p{L}])`, flags);

/** The pronouns of each register, per language: what an overlay of the OTHER register must remove. */
const PRONOUNS: Record<Register, Partial<Record<LangCode, RegExp>>> = {
  informal: {
    // « t' » is followed by a letter (« t'entends »), so it gets its own lookbehind-only alternative.
    fr: new RegExp(`${words('tu|ta|ton|tes|te|toi').source}|(?<![\\p{L}])t['’]`, 'iu'),
    es: words('tú|tu|tus|te|ti|contigo|puedes|estás|tienes'),
    de: words('du|dein|deine|deiner|deinen|deinem|dir|dich'),
    ru: words('ты|твой|твоя|твоё|твои|твоего|твоей|твою|твоим|твоих|тебя|тебе|тобой'),
  },
  formal: {
    fr: words('vous|votre|vos'),
    es: words('usted|ustedes|le|su|sus'),
    // Case-sensitive: lowercase « sie » is « she / they ».
    de: words('Sie|Ihr|Ihre|Ihrem|Ihren|Ihrer|Ihnen', 'u'),
    ru: words('вы|ваш|ваша|ваше|ваши|вашего|вашим|вашей|вашу|ваших|вас|вам|вами'),
  },
};

/**
 * Strings that match a pronoun without addressing anyone: « ton » is also
 * « tone », and the cloning script is read aloud BY the person.
 */
const NOT_ADDRESSING: Partial<Record<LangCode, string[]>> = {
  fr: ['voice.freeTone', 'voice.ringTools.openMindFree', 'voice.floatOrb.freeToneOff', 'voice.cloneScript'],
  ru: ['voice.cloneScript'],
};

function leaves(obj: Record<string, unknown>, prefix = ''): [string, unknown][] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === 'object' && !Array.isArray(v) ? leaves(v as Record<string, unknown>, path) : [[path, v]];
  });
}

function resolve(obj: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, k) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined), obj);
}

const placeholders = (s: string) => [...s.matchAll(/\{\{?\w+\}\}?/g)].map(m => m[0]).sort();
const text = (v: unknown) => (Array.isArray(v) ? v.join(' ') : String(v));

const OVERLAYS = (Object.entries(REGISTER_BUNDLES) as [Register, Partial<Record<LangCode, Record<string, unknown>>>][])
  .flatMap(([register, byLang]) => Object.entries(byLang).map(([lang, overlay]) => ({ register, lang: lang as LangCode, overlay: overlay! })));

describe('register overlays', () => {
  it('exist only for the languages Settings › Profile offers the choice for', () => {
    for (const { lang } of OVERLAYS) expect(REGISTER_LANGS).toContain(lang);
    expect([...REGISTER_LANGS].sort()).toEqual(['de', 'es', 'fr', 'ru']);
  });

  it.each(OVERLAYS.map(o => [`${o.register}/${o.lang}`, o] as const))('%s: every key exists in the base, same placeholders', (_, { lang, overlay }) => {
    const base = BASES[lang]!;
    const wrong: string[] = [];
    for (const [key, value] of leaves(overlay)) {
      const original = resolve(base, key);
      if (typeof original !== 'string' || typeof value !== 'string') { wrong.push(`${key}: not a string in both`); continue; }
      if (placeholders(original).join() !== placeholders(value).join()) wrong.push(`${key}: placeholders differ`);
    }
    expect(wrong).toEqual([]);
  });

  it.each(OVERLAYS.map(o => [`${o.register}/${o.lang}`, o] as const))('%s: covers every orb string in the other register, and keeps none', (_, { register, lang, overlay }) => {
    const other = PRONOUNS[register === 'formal' ? 'informal' : 'formal'][lang]!;
    const skip = new Set(NOT_ADDRESSING[lang] ?? []);
    const uncovered = leaves(BASES[lang]!)
      .filter(([key]) => ORB_NAMESPACES.includes(key.split('.')[0]!) && !skip.has(key))
      .filter(([key, value]) => other.test(text(value)) && resolve(overlay, key) === undefined)
      .map(([key]) => key);
    const leftovers = leaves(overlay).filter(([, value]) => other.test(text(value))).map(([key]) => key);
    expect(uncovered, `orb strings with no ${register} overlay in ${lang}`).toEqual([]);
    expect(leftovers, `${register} overlay entries still in the other register (${lang})`).toEqual([]);
  });

  it('a language whose base is informal has a formal overlay, and the reverse', () => {
    for (const lang of REGISTER_LANGS) {
      const other: Register = BASE_REGISTER[lang] === 'formal' ? 'informal' : 'formal';
      expect(REGISTER_BUNDLES[other][lang], `${lang} needs a ${other} overlay`).toBeDefined();
    }
  });
});

describe('t() reads the chosen register', () => {
  beforeEach(() => { act(() => { setLang('fr'); setRegister(null); }); });
  afterAll(() => { act(() => { setRegister(null); setLang('en'); }); });

  it('no choice: the base locale, word for word', () => {
    expect(translate('voiceAgent.greetingShort')).toBe(fr.voiceAgent.greetingShort);
  });

  it('formal: the overlay, with the placeholders filled', () => {
    act(() => setRegister('formal'));
    expect(translate('voiceAgent.greetingShort')).toBe('Je vous écoute.');
    expect(translate('voiceAgent.builtin.todoRemaining', { count: 3, tasks: 'a, b, c' })).toBe('Il vous reste 3 tâches : a, b, c');
  });

  it('formal: a key the overlay does not hold falls back on the base', () => {
    act(() => setRegister('formal'));
    expect(translate('settings.title')).toBe((fr as { settings: { title: string } }).settings.title);
  });

  it('informal on French: there is no informal overlay, the base stands', () => {
    act(() => setRegister('informal'));
    expect(translate('voiceAgent.greetingShort')).toBe(fr.voiceAgent.greetingShort);
  });

  it('a language with no overlay is untouched by the choice', () => {
    act(() => { setLang('en'); setRegister('formal'); });
    expect(translate('voiceAgent.greetingShort')).toBe(en.voiceAgent.greetingShort);
  });

  it('russian goes both ways: ты under informal, вы under formal', () => {
    act(() => { setLang('ru'); setRegister('informal'); });
    expect(translate('voice.langNotice.title')).toBe('Орб изучает твой язык');
    act(() => setRegister('formal'));
    expect(translate('voice.welcome.hearing_ready')).toBe('Я вас слышу.');
  });

  it('the choice survives the next window: written to localStorage, read back', () => {
    act(() => setRegister('formal'));
    expect(localStorage.getItem('mnemo_address')).toBe('formal');
    act(() => setRegister(null));
    expect(localStorage.getItem('mnemo_address')).toBeNull();
  });

  it('another window writing the choice reaches this one', () => {
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'mnemo_address', newValue: 'formal' }));
    });
    expect(currentRegister()).toBe('formal');
    expect(translate('voiceAgent.greetingShort')).toBe('Je vous écoute.');
  });
});

describe('the prompts carry the choice', () => {
  it('addressInstruction says nothing without a choice or without the distinction', () => {
    expect(addressInstruction(null, 'fr')).toBe('');
    expect(addressInstruction('formal', 'en')).toBe('');
    expect(addressInstruction('formal', 'pt')).toBe('');
    expect(addressInstruction('formal', 'fr')).toContain('« vous », never « tu »');
    expect(addressInstruction('informal', 'de')).toContain('« du », never « Sie »');
  });

  it('the orb: next to the name, and the language line stays last', () => {
    const prompt = buildSpokenPrompt('Tony', 'fr', false, 'Irina', { address: 'formal' });
    const at = prompt.indexOf('« vous »');
    expect(at).toBeGreaterThan(prompt.indexOf("The user's name is Tony;"));
    expect(at).toBeLessThan(prompt.indexOf('Always answer in'));
    expect(prompt.trimEnd().endsWith('in another language.')).toBe(true);
    expect(buildSpokenPrompt('Tony', 'fr', false, 'Irina', {})).not.toContain('« vous »');
  });

  it('the orb request reads the live choice when the caller passes none', () => {
    const inputs = {
      text: 'quelle heure est-il', history: [], userName: 'Tony', assistantName: 'Irina', lang: 'fr',
      freeTone: false, modelIdentity: null, openMind: true, commandLabels: [], customPhrases: [], dayBlock: '',
    } as unknown as Parameters<typeof buildSpokenRequest>[0];
    act(() => setRegister('formal'));
    expect(buildSpokenRequest(inputs).systemPrompt).toContain('« vous »');
    act(() => setRegister(null));
    expect(buildSpokenRequest(inputs).systemPrompt).not.toContain('« vous »');
  });

  it('the chat: read from the profile', () => {
    expect(buildChatPrompt({ userName: 'Tony', address: 'formal' }, 'fr')).toContain('« vous », never « tu »');
    expect(buildChatPrompt({ userName: 'Tony' }, 'fr')).not.toContain('Address the user');
  });
});
