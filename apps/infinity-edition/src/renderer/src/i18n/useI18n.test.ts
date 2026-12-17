// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useI18n.test.ts — unit tests for the translation hook
 *
 * Covers: t(), setLang(), mergeWidgetPack(), the EN fallback, tArray()
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useI18n, setLang, mergeWidgetPack } from '../i18n/useI18n';
import { mockMnemo } from '../../../test/setup';

describe('useI18n', () => {
  beforeEach(() => {
    // Reset to EN before each test
    act(() => setLang('en'));
    localStorage.clear();
  });

  // ── t() ───────────────────────────────────────────────────────────────────
  describe('t()', () => {
    it('retourne la valeur d\'une clé simple', () => {
      const { result } = renderHook(() => useI18n());
      expect(result.current.t('settings.title')).toBe('Settings');
    });

    it('retourne la valeur d\'une clé imbriquée profonde', () => {
      const { result } = renderHook(() => useI18n());
      expect(result.current.t('api.col01.title')).toBe('Vector Memory');
    });

    it('retourne la clé elle-même si introuvable (fallback)', () => {
      const { result } = renderHook(() => useI18n());
      expect(result.current.t('inexistant.key')).toBe('inexistant.key');
    });

    it('retourne la traduction correcte en français', () => {
      act(() => setLang('fr'));
      const { result } = renderHook(() => useI18n());
      expect(result.current.t('settings.title')).toBe('Réglages');
    });

    // ── Interpolation ───────────────────────────────────────────────────────
    // Added for the cloud-route refusal, which has to NAME the protected vault:
    // a guard the user cannot read is indistinguishable from a bug. t() used to
    // take a single argument, so a « {{x}} » would have been shown verbatim.
    describe('interpolation {{param}}', () => {
      it('remplit un placeholder', () => {
        const { result } = renderHook(() => useI18n());
        act(() => mergeWidgetPack({ 'test.hello': 'Bonjour {{name}} !' }));
        expect(result.current.t('test.hello', { name: 'Tony' })).toBe('Bonjour Tony !');
      });

      it('remplit plusieurs placeholders, y compris répétés', () => {
        const { result } = renderHook(() => useI18n());
        act(() => mergeWidgetPack({ 'test.two': '{{a}} et {{b}}, encore {{a}}' }));
        expect(result.current.t('test.two', { a: 'X', b: 'Y' })).toBe('X et Y, encore X');
      });

      it('accepte les nombres', () => {
        const { result } = renderHook(() => useI18n());
        act(() => mergeWidgetPack({ 'test.n': '{{count}} coffres' }));
        expect(result.current.t('test.n', { count: 3 })).toBe('3 coffres');
      });

      it('leaves a valueless placeholder VISIBLE rather than blanking it', () => {
        // A « {{vaults}} » on screen is a bug report; a silent blank reads as a
        // message that had nothing to say there — and a refusal that names no
        // vault is worse than ugly.
        const { result } = renderHook(() => useI18n());
        act(() => mergeWidgetPack({ 'test.missing': 'A {{here}} B' }));
        expect(result.current.t('test.missing', { other: 'z' })).toBe('A {{here}} B');
      });

      it('sans params, la chaîne est rendue telle quelle (rétrocompatibilité)', () => {
        const { result } = renderHook(() => useI18n());
        act(() => mergeWidgetPack({ 'test.raw': 'Garde {{x}} intact' }));
        expect(result.current.t('test.raw')).toBe('Garde {{x}} intact');
        expect(result.current.t('settings.title')).toBe('Settings');
      });

      it('la clé de refus existe dans les 7 locales et porte {{vaults}}', () => {
        for (const lang of ['en', 'fr', 'es', 'de', 'pt', 'ru', 'zh'] as const) {
          act(() => setLang(lang));
          const { result } = renderHook(() => useI18n());
          const msg = result.current.t('chat.errorProtectedVaultCloud', { vaults: 'Journal' });
          expect(msg, `${lang} manque la clé`).not.toBe('chat.errorProtectedVaultCloud');
          expect(msg, `${lang} n'interpole pas`).toContain('Journal');
          expect(msg, `${lang} garde un placeholder`).not.toContain('{{');
        }
      });
    });

    it('retourne la traduction correcte en espagnol', () => {
      act(() => setLang('es'));
      const { result } = renderHook(() => useI18n());
      expect(result.current.t('settings.title')).toBe('Ajustes');
    });
  });

  // ── setLang() ─────────────────────────────────────────────────────────────
  describe('setLang()', () => {
    it('change la langue et met à jour les traductions', () => {
      const { result } = renderHook(() => useI18n());

      act(() => setLang('fr'));
      expect(result.current.t('settings.title')).toBe('Réglages');

      act(() => setLang('en'));
      expect(result.current.t('settings.title')).toBe('Settings');
    });

    it('persiste la langue dans localStorage', () => {
      act(() => setLang('fr'));
      expect(localStorage.getItem('mnemo_lang')).toBe('fr');
    });

    it('notifie les composants abonnés au changement de langue', () => {
      let renderCount = 0;
      const { result } = renderHook(() => {
        renderCount++;
        return useI18n();
      });
      const before = renderCount;

      act(() => setLang('es'));
      expect(renderCount).toBeGreaterThan(before);
      expect(result.current.lang).toBe('es');
    });

    // A throw from localStorage.setItem used to propagate straight out of
    // setLang(), which skipped notify() and the main-process broadcast that
    // sit AFTER the write in source order — a private/sandboxed window (or a
    // full storage quota) would silently break the language switcher: the
    // module-level `_lang` singleton had already flipped, but no mounted
    // component would ever re-render, and main would never learn about it.
    it('still switches and notifies every subscriber when localStorage.setItem throws', () => {
      // NOTE: this app's test/setup.ts installs its own in-memory localStorage
      // object on `window` rather than jsdom's native Storage — spying on
      // `Storage.prototype` is therefore a no-op here and would make this test
      // pass unconditionally regardless of the code under test. Spy on the
      // actual object the app reads/writes.
      mockMnemo.locale.setLanguage.mockClear();
      const setItemSpy = vi
        .spyOn(window.localStorage, 'setItem')
        .mockImplementation(() => { throw new Error('QuotaExceededError'); });

      try {
        const { result } = renderHook(() => useI18n());
        act(() => setLang('fr'));

        expect(result.current.lang).toBe('fr');
        expect(result.current.t('settings.title')).toBe('Réglages');
        expect(mockMnemo.locale.setLanguage).toHaveBeenCalledWith('fr');
      } finally {
        // Restore even on failure — a stuck throwing spy would otherwise take
        // every later test in this file down with it (same shared mock object).
        setItemSpy.mockRestore();
      }
    });
  });

  // ── mergeWidgetPack() ─────────────────────────────────────────────────────
  describe('mergeWidgetPack()', () => {
    it('ajoute des clés personnalisées avec priorité sur les clés de base', () => {
      act(() => mergeWidgetPack({ 'custom.widget.title': 'Mon Widget' }));
      const { result } = renderHook(() => useI18n());
      expect(result.current.t('custom.widget.title')).toBe('Mon Widget');
    });

    it('les clés widget ont priorité sur les clés de base', () => {
      act(() => mergeWidgetPack({ 'settings.title': 'Override Settings' }));
      const { result } = renderHook(() => useI18n());
      expect(result.current.t('settings.title')).toBe('Override Settings');
    });
  });

  // ── tArray() ──────────────────────────────────────────────────────────────
  describe('tArray()', () => {
    it('retourne un tableau de chaînes pour une clé array', () => {
      const { result } = renderHook(() => useI18n());
      const items = result.current.tArray('about.archItems');
      expect(Array.isArray(items)).toBe(true);
      expect(items.length).toBeGreaterThan(0);
      expect(typeof items[0]).toBe('string');
    });

    it('retourne un tableau vide pour une clé inexistante', () => {
      const { result } = renderHook(() => useI18n());
      expect(result.current.tArray('inexistant.array')).toEqual([]);
    });
  });

  // ── Protocol P1 — Titlebar keys ────────────────────────────────────────────
  describe('Clés Protocole P1 (titlebar)', () => {
    it('toutes les clés P1 sont définies en EN', () => {
      act(() => setLang('en'));
      const { result } = renderHook(() => useI18n());
      const { t } = result.current;

      expect(t('titlebar.p1.title')).not.toBe('titlebar.p1.title');
      expect(t('titlebar.p1.confirm')).not.toBe('titlebar.p1.confirm');
      expect(t('titlebar.p1.cancel')).not.toBe('titlebar.p1.cancel');
      expect(t('titlebar.p1.warning')).not.toBe('titlebar.p1.warning');
      expect(t('titlebar.p1.message')).not.toBe('titlebar.p1.message');
    });

    it('toutes les clés P1 sont définies en FR', () => {
      act(() => setLang('fr'));
      const { result } = renderHook(() => useI18n());
      const { t } = result.current;

      expect(t('titlebar.p1.title')).not.toBe('titlebar.p1.title');
      expect(t('titlebar.p1.confirm')).not.toBe('titlebar.p1.confirm');
    });
  });
});
