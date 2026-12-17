// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useI18n — Minimal JSON-file based translation hook
 *
 * Design:
 * - JSON locale files are imported statically (Vite bundle)
 * - Selected language is persisted to localStorage
 * - Widgets can import and merge their own packs via mergeWidgetPack()
 *
 * Language resolution order:
 *   1. localStorage key 'mnemo_lang'
 *   2. Browser navigator.language prefix
 *   3. Fallback to 'en'
 */

import { useState, useEffect, useCallback } from 'react';
import en from './locales/en.json';
import fr from './locales/fr.json';
import es from './locales/es.json';
import de from './locales/de.json';
import pt from './locales/pt.json';
import ru from './locales/ru.json';
import zh from './locales/zh.json';
import frFormal from './locales/register/formal/fr.json';
import esFormal from './locales/register/formal/es.json';
import deFormal from './locales/register/formal/de.json';
import ruFormal from './locales/register/formal/ru.json';
import ruInformal from './locales/register/informal/ru.json';

export type LangCode = 'en' | 'fr' | 'es' | 'de' | 'pt' | 'ru' | 'zh';

// `beta` languages ship complete but young: the badge in Settings says so, and
// invites native speakers to send corrections rather than promising perfection.
export const LANGUAGES: Record<LangCode, { label: string; flag: string; beta?: boolean }> = {
  en: { label: 'English',   flag: '🇬🇧' },
  fr: { label: 'Français',  flag: '🇫🇷' },
  es: { label: 'Español',   flag: '🇪🇸' },
  de: { label: 'Deutsch',   flag: '🇩🇪', beta: true },
  pt: { label: 'Português', flag: '🇧🇷', beta: true },
  ru: { label: 'Русский',   flag: '🇷🇺', beta: true },
  zh: { label: '中文',       flag: '🇨🇳', beta: true },
};

const BUNDLES: Record<LangCode, Record<string, unknown>> = { en, fr, es, de, pt, ru, zh };

const LS_KEY = 'mnemo_lang';

/**
 * How the app addresses the person: « tu » or « vous » (Settings › Profile,
 * profile `address`). Only some languages make the distinction; en, zh and pt
 * (Brazilian « você » is already the neutral form) have no overlay.
 */
export type Register = 'informal' | 'formal';

/**
 * The tone each base locale was written in, for the languages Settings ›
 * Profile offers the choice for: what is shown as chosen while the person
 * never chose. Measured 2026-10-27 on the orb's strings (ru mixes both, mostly вы).
 */
export const BASE_REGISTER: Partial<Record<LangCode, Register>> = {
  fr: 'informal', es: 'informal', de: 'informal', ru: 'formal',
};

/** The languages Settings › Profile offers the choice for. */
export const REGISTER_LANGS = Object.keys(BASE_REGISTER) as readonly LangCode[];

/**
 * Register overlays: only the keys whose wording changes, nested like the
 * locale. The base locales keep the tone they were written in (fr/es/de
 * informal, ru mostly formal), so an absent preference changes nothing; the
 * overlay of the CHOSEN register is read over the base. Kept out of the base
 * files so the 7-locale parity tests stay as they are (register.test.ts guards these).
 */
export const REGISTER_BUNDLES: Record<Register, Partial<Record<LangCode, Record<string, unknown>>>> = {
  formal: { fr: frFormal, es: esFormal, de: deFormal, ru: ruFormal },
  informal: { ru: ruInformal },
};

const LS_REGISTER_KEY = 'mnemo_address';

function parseRegister(value: string | null | undefined): Register | null {
  return value === 'formal' || value === 'informal' ? value : null;
}

function getRegister(): Register | null {
  // Same reason as getLang: this runs at module evaluation, a throw must not fail the import.
  try {
    return parseRegister(localStorage.getItem(LS_REGISTER_KEY));
  } catch (err) {
    console.warn('[useI18n] failed to read address preference:', err);
    return null;
  }
}

/** The language this window shows right now (the live value, not the stored one). */
export function currentLang(): LangCode { return _lang; }

function getLang(): LangCode {
  // localStorage can throw (quota exceeded, private/sandboxed context — a
  // cartridge's own standalone window, see setLang below) and this runs at
  // MODULE EVALUATION time (`let _lang = getLang()` below): an uncaught throw
  // here would fail the import of a module every component in the renderer
  // depends on, not just this one hook.
  try {
    const saved = localStorage.getItem(LS_KEY);
    if (saved && saved in BUNDLES) return saved as LangCode;
  } catch (err) {
    console.warn('[useI18n] failed to read language preference:', err);
  }
  const browser = navigator.language.slice(0, 2) as LangCode;
  return browser in BUNDLES ? browser : 'en';
}

/** Resolve a dot-notation key "a.b.c" into a nested object, undefined when absent. */
function findNested(obj: Record<string, unknown>, path: string): unknown {
  let current: unknown = obj;
  for (const p of path.split('.')) {
    if (current == null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[p];
  }
  return current;
}

/** The overlay of the chosen register for the live language, null when there is none. */
function activeOverlay(): Record<string, unknown> | null {
  return _register ? (REGISTER_BUNDLES[_register][_lang] ?? null) : null;
}

/** A key in the live language: the register overlay first, then the base locale. */
function lookup(key: string): unknown {
  const overlay = activeOverlay();
  const fromOverlay = overlay ? findNested(overlay, key) : undefined;
  return fromOverlay !== undefined ? fromOverlay : findNested(BUNDLES[_lang] as Record<string, unknown>, key);
}

/**
 * Fills `{{name}}` placeholders from `params`.
 *
 * A placeholder with no matching param is left ALONE rather than blanked: a visible
 * "{{vaults}}" is a bug report, while a silent blank reads as a message that meant to
 * say nothing there — and a governance message that names no vault is worse than an
 * ugly one. Values are inserted verbatim; callers pass display names, not markup.
 *
 * @param template - The raw translated string
 * @param params - Placeholder values
 * @returns The filled string
 */
function interpolate(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}

// Language singleton — shared across all components without a Context overhead
let _lang: LangCode = getLang();
let _register: Register | null = getRegister();
let _extra: Record<string, string> = {}; // widget pack overrides
const _listeners = new Set<() => void>();

/** The page says the language it is in: speech synthesis without a voice,
 *  screen readers and spellcheck all read <html lang>. index.html shipped
 *  `lang="fr"` for everyone and nothing ever changed it (field 2026-10-21). */
function applyDocumentLang() {
  if (typeof document !== 'undefined') document.documentElement.lang = _lang;
}
applyDocumentLang();

function notify() { applyDocumentLang(); _listeners.forEach(fn => fn()); }

export function setLang(lang: LangCode) {
  _lang = lang;
  // A throw here must not skip notify()/the main-process broadcast below — a
  // failed WRITE is not a reason to also fail the in-memory switch that every
  // mounted component is about to re-render against.
  try {
    localStorage.setItem(LS_KEY, lang);
  } catch (err) {
    console.warn('[useI18n] failed to persist language preference:', err);
  }
  notify();
  // Cross-window: _lang is a per-window singleton (each BrowserWindow — a
  // secondary display, or a cartridge's own standalone window from
  // plugins:launchWindow — evaluates its own copy of this module and reads
  // localStorage once, at that window's own boot). Without this, a language
  // change here writes localStorage for the NEXT window to read, but any
  // window already open keeps showing its stale boot-time language for the
  // rest of the session.
  window.mnemo?.locale?.setLanguage?.(lang);
}

// Announce the boot language once, so the MAIN process knows it too. Main draws
// native dialogs (the update prompt) that cannot call t(), and until this it
// only ever learned the language when the user CHANGED it — so someone who
// picked French months ago and never touched the setting again got an English
// update dialog. Other windows receiving this no-op (same language).
if (typeof window !== 'undefined') {
  window.mnemo?.locale?.setLanguage?.(_lang);
}

// Apply a language change broadcast by another window. Deliberately bypasses
// setLang() above — going through it would re-broadcast and ping-pong the
// change across every open window forever.
if (typeof window !== 'undefined') {
  window.mnemo?.locale?.onLanguageChanged?.((lang: string) => {
    if (lang === _lang || !(lang in BUNDLES)) return;
    _lang = lang as LangCode;
    try {
      localStorage.setItem(LS_KEY, lang);
    } catch (err) {
      console.warn('[useI18n] failed to persist broadcast language change:', err);
    }
    notify();
  });
}

/** The register the person chose, null when they never chose (the base tone stands). */
export function currentRegister(): Register | null { return _register; }

/**
 * Set how the app addresses the person. Settings › Profile also writes it to
 * the profile (`address`), the durable copy the chat prompt reads; this is the
 * synchronous copy `t()` reads.
 */
export function setRegister(register: Register | null) {
  _register = register;
  try {
    if (register) localStorage.setItem(LS_REGISTER_KEY, register);
    else localStorage.removeItem(LS_REGISTER_KEY);
  } catch (err) {
    console.warn('[useI18n] failed to persist address preference:', err);
  }
  notify();
}

// Cross-window: the other windows of the board share this origin's
// localStorage, and the browser tells them when another window writes it.
// A cartridge's own window has another origin and shows none of the
// register-dependent strings.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key !== LS_REGISTER_KEY) return;
    const next = parseRegister(e.newValue);
    if (next === _register) return;
    _register = next;
    notify();
  });
}

/** Allow widgets to merge their own language pack into the global bundle */
export function mergeWidgetPack(pack: Record<string, string>) {
  _extra = { ..._extra, ...pack };
  notify();
}

/**
 * Translate outside a component (a cartridge action writing a note, doc 163
 * §10): the same lookup as the hook's `t`, in the language this window shows
 * right now.
 */
export function translate(key: string, params?: Record<string, string | number>): string {
  const found = lookup(key);
  const resolved = typeof found === 'string' ? found : key;
  const raw = key in _extra ? (_extra[key] ?? resolved) : resolved;
  return params ? interpolate(raw, params) : raw;
}

/** Primary translation hook */
export function useI18n() {
  const [version, forceRender] = useState(0);

  // Subscribe to language change notifications — proper lifecycle with cleanup
  useEffect(() => {
    const fn = () => forceRender(n => n + 1);
    _listeners.add(fn);
    return () => { _listeners.delete(fn); };
  }, []);

  // t/tArray are memoized on the notification version so their identity is
  // stable across renders — safe to list in useEffect/useCallback deps —
  // and refreshes exactly when the language or a widget pack changes.

  /**
   * Translate a dot-notation key; widget overrides take priority.
   *
   * `params` fills `{{name}}` placeholders. Optional, so every existing one-argument
   * call is untouched — but a message that NEEDS a value must pass it, because an
   * unfilled placeholder renders as the literal "{{name}}" on screen.
   */
  const t = useCallback((key: string, params?: Record<string, string | number>): string => translate(key, params), [version]); // eslint-disable-line react-hooks/exhaustive-deps -- version mirrors the module-level _lang/_extra state

  /** Translate a key that resolves to a string array (e.g. "chat.greetings") */
  const tArray = useCallback((key: string): string[] => {
    const current = lookup(key);
    return Array.isArray(current) ? (current as string[]) : [];
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps -- version mirrors the module-level _lang/_extra state

  return {
    t,
    tArray,
    lang: _lang,
    setLang,
    languages: LANGUAGES,
    register: _register,
    setRegister,
  };
}
