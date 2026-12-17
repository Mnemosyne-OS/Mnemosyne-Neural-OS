// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The once-per-language notice of the orb (doc 121 §10.7): which languages
 * get it, and how « once » survives a store that cannot be read or written.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { noticeLang, noticeDue, markNoticeSeen, orbNoticeKey, forgetSessionDismissals, type NoticeStore } from './orbLanguageNoticeModel';

function memoryStore(): NoticeStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
}

beforeEach(() => forgetSessionDismissals());

describe('orb language notice: which languages', () => {
  it('only the four languages the router learned on 2026-10-16', () => {
    expect(['de', 'pt', 'ru', 'zh'].map(noticeLang)).toEqual(['de', 'pt', 'ru', 'zh']);
    expect(['fr', 'en', 'es', '', undefined].map(noticeLang)).toEqual([null, null, null, null, null]);
  });

  it('a region or a capital still names the language', () => {
    expect(noticeLang('pt-BR')).toBe('pt');
    expect(noticeLang('zh_CN')).toBe('zh');
    expect(noticeLang('DE')).toBe('de');
  });
});

describe('orb language notice: once per language', () => {
  it('is due until seen, then never again for that language', () => {
    const s = memoryStore();
    expect(noticeDue('ru', s)).toBe('ru');
    expect(markNoticeSeen('ru', s)).toBe(true);
    expect(s.data.get(orbNoticeKey('ru'))).toBe('1');
    expect(noticeDue('ru', s)).toBeNull();
  });

  it('each language has its own « once »', () => {
    const s = memoryStore();
    markNoticeSeen('de', s);
    expect(noticeDue('de', s)).toBeNull();
    expect(noticeDue('zh', s)).toBe('zh');
  });

  it('a language without the notice is never due and writes nothing', () => {
    const s = memoryStore();
    expect(noticeDue('fr', s)).toBeNull();
    expect(markNoticeSeen('fr', s)).toBe(false);
    expect(s.data.size).toBe(0);
  });

  it('an unreadable store is not « seen »: the notice is due', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken: NoticeStore = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(noticeDue('pt', broken)).toBe('pt');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a write that fails is said, and the notice stays closed for the rest of the session', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const readOnly: NoticeStore = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    expect(markNoticeSeen('de', readOnly)).toBe(false);
    expect(warn).toHaveBeenCalled();
    // Without the session memory it would come back on every opening of the orb.
    expect(noticeDue('de', readOnly)).toBeNull();
    warn.mockRestore();
  });
});
