// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The dialog the orb shows once per language it learned on 2026-10-16
 * (doc 121 §10.7): when it shows, what each control does, and that a press
 * or an Escape meant for it never reaches the orb behind it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import OrbLanguageNotice from './OrbLanguageNotice';
import { BugReportContext, type BugReportApi } from '../../feedback/bugReportContext';
import { forgetSessionDismissals, orbNoticeKey } from './orbLanguageNoticeModel';
import { setLang } from '../../../i18n/useI18n';
import ru from '../../../i18n/locales/ru.json';
import de from '../../../i18n/locales/de.json';

function mount(lang: string, bug: BugReportApi = { available: true, open: vi.fn() }, onLeaveOrb = vi.fn(), onParentClick = vi.fn()) {
  const view = render(
    <BugReportContext.Provider value={bug}>
      <div onClick={onParentClick}>
        <OrbLanguageNotice lang={lang} onLeaveOrb={onLeaveOrb} />
      </div>
    </BugReportContext.Provider>,
  );
  return { ...view, bug, onLeaveOrb, onParentClick };
}

beforeEach(() => {
  forgetSessionDismissals();
  localStorage.clear();
});
afterEach(() => setLang('fr'));

describe('OrbLanguageNotice', () => {
  it('shows in Russian the first time, and « Понятно » closes it for good', () => {
    setLang('ru');
    const { unmount } = mount('ru');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText(ru.voice.langNotice.title)).toBeTruthy();
    fireEvent.click(screen.getByTestId('orb-lang-notice-ok'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(orbNoticeKey('ru'))).toBe('1');
    unmount();
    // The orb opens again, even in a new session: nothing.
    forgetSessionDismissals();
    mount('ru');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('each language has its own once: German after Russian', () => {
    localStorage.setItem(orbNoticeKey('ru'), '1');
    setLang('de');
    mount('de');
    expect(screen.getByText(de.voice.langNotice.title)).toBeTruthy();
  });

  it('French, English and Spanish never see it', () => {
    for (const lang of ['fr', 'en', 'es']) {
      const { unmount } = mount(lang);
      expect(screen.queryByRole('dialog')).toBeNull();
      unmount();
    }
  });

  it('a window without the bug report (the pinned orb) shows nothing and records nothing', () => {
    mount('zh', { available: false, open: vi.fn() });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(orbNoticeKey('zh'))).toBeNull();
  });

  it('« report » leaves the orb, then opens the bug report for this language', () => {
    setLang('ru');
    const { bug, onLeaveOrb } = mount('ru');
    fireEvent.click(screen.getByTestId('orb-lang-notice-report'));
    expect(onLeaveOrb).toHaveBeenCalledTimes(1);
    expect(bug.open).toHaveBeenCalledWith({ surface: 'orb-ru', title: ru.voice.langNotice.reportTitle });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(orbNoticeKey('ru'))).toBe('1');
  });

  it('the cross closes it like « got it »', () => {
    mount('pt');
    fireEvent.click(screen.getByTestId('orb-lang-notice-close'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(orbNoticeKey('pt'))).toBe('1');
  });

  it('Escape closes it and never reaches the orb, which closes on Escape too', () => {
    const orbEscape = vi.fn();
    document.addEventListener('keydown', orbEscape);
    try {
      mount('de');
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(orbEscape).not.toHaveBeenCalled();
      // Once it is closed, Escape is the orb's again.
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(orbEscape).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('keydown', orbEscape);
    }
  });

  it('a press on the backdrop does nothing: no close, and the orb behind never sees it', () => {
    const { onParentClick } = mount('zh');
    fireEvent.click(screen.getByTestId('orb-lang-notice-backdrop'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(onParentClick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('orb-lang-notice-ok'));
    expect(onParentClick).not.toHaveBeenCalled();
  });
});
