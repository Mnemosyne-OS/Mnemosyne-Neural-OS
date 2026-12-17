// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WhatsNewModal.test.tsx — what the modal shows, and what it reports on close.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import WhatsNewModal from './WhatsNewModal';
import { OPEN_MESSAGES_EVENT, type OpenMessagesDetail } from '../../lib/founderMessages';

const page: WhatsNewPage = {
  version: '1.4.4', locale: 'en', date: '2026-09-02', title: 'The Whole Document',
  intro: 'For anyone who drops real documents into a vault.',
  sections: [
    { category: 'added', heading: 'Added', items: [
      { lead: 'Your own model server.', text: 'Any endpoint becomes a route.' },
      { lead: 'Chat scope.', text: 'Several vaults at once.' },
    ] },
    { category: 'fixed', heading: 'Fixed', items: [{ lead: '', text: 'A long document enters memory whole.' }] },
    { category: 'notes', heading: 'Notes', items: [{ lead: 'Only a lead.', text: '' }] },
  ],
};

function renderModal(over: Partial<React.ComponentProps<typeof WhatsNewModal>> = {}) {
  const onClose = vi.fn();
  render(
    <WhatsNewModal
      page={page} pageLocale="en" askedLocale="en" folder="C:/notes" onClose={onClose}
      {...over}
    />,
  );
  return { onClose };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('WhatsNewModal — what it shows', () => {
  it('names the version, the release, the date and every section with its count', () => {
    renderModal();
    const dialog = screen.getByTestId('whats-new-modal');
    expect(dialog.textContent).toContain('Version 1.4.4');
    expect(dialog.textContent).toContain('The Whole Document');
    expect(dialog.textContent).toContain('September 2, 2026');
    expect(dialog.textContent).toContain('4 changes');
    expect(screen.getByTestId('whats-new-section-added').textContent).toContain('Your own model server.');
    expect(screen.getByTestId('whats-new-section-added').textContent).toContain('Any endpoint becomes a route.');
    expect(screen.getByTestId('whats-new-section-fixed').textContent).toContain('A long document enters memory whole.');
    expect(screen.getByTestId('whats-new-section-notes').textContent).toContain('Only a lead.');
    // Chips: one per section, with the localised label and the count.
    const chips = screen.getByTestId('whats-new-chips');
    expect(chips.textContent).toContain('New');
    expect(chips.textContent).toContain('2');
    expect(chips.querySelectorAll('a')).toHaveLength(3);
  });

  it('shows the on-disk folder and says what it is for', () => {
    renderModal();
    expect(screen.getByTestId('whats-new-modal').textContent).toContain('C:/notes');
    expect(screen.getByTestId('whats-new-open-folder')).toBeTruthy();
  });

  it('says nothing about a folder that was never written', () => {
    // The folder block claims a document exists on this machine — only true
    // once one has actually been written there.
    renderModal({ folder: null });
    expect(screen.queryByTestId('whats-new-open-folder')).toBeNull();
    expect(screen.getByTestId('whats-new-modal').textContent).not.toContain('C:/notes');
  });

  it('says when the notes are not in the asked language', () => {
    renderModal({ pageLocale: 'en', askedLocale: 'de' });
    expect(screen.getByTestId('whats-new-fallback')).toBeTruthy();
  });

  it('says nothing about language when they are', () => {
    renderModal();
    expect(screen.queryByTestId('whats-new-fallback')).toBeNull();
  });
});

describe('WhatsNewModal — how it closes', () => {
  it('the cross closes', () => {
    const { onClose } = renderModal();
    fireEvent.click(screen.getByTestId('whats-new-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('"got it" closes', () => {
    const { onClose } = renderModal();
    fireEvent.click(screen.getByTestId('whats-new-got-it'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape closes', () => {
    const { onClose } = renderModal();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // Tony, 2026-10-23: the notes come back at every update, so there is no
  // standing "do not show again" to offer.
  it('draws no "do not show again" box', () => {
    renderModal();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('a click on the backdrop does NOT close (the notes are long, a stray press must not lose the place)', () => {
    const { onClose } = renderModal();
    fireEvent.pointerDown(screen.getByTestId('whats-new-backdrop'));
    fireEvent.click(screen.getByTestId('whats-new-backdrop'));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('WhatsNewModal — dev preview', () => {
  it('says nothing is written, and closes', () => {
    const { onClose } = renderModal({ forced: true });
    expect(screen.getByTestId('whats-new-dev-note')).toBeTruthy();
    fireEvent.click(screen.getByTestId('whats-new-got-it'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('WhatsNewModal — the folder button', () => {
  it('asks main to open the folder', async () => {
    renderModal();
    fireEvent.click(screen.getByTestId('whats-new-open-folder'));
    await waitFor(() => expect(window.mnemo.whatsNew.openFolder).toHaveBeenCalled());
    expect(screen.queryByTestId('whats-new-folder-error')).toBeNull();
  });

  it("shows the OS's refusal in the modal rather than swallowing it", async () => {
    window.mnemo.whatsNew.openFolder = vi.fn().mockResolvedValue({ success: false, error: 'No application found' });
    renderModal();
    fireEvent.click(screen.getByTestId('whats-new-open-folder'));
    const err = await screen.findByTestId('whats-new-folder-error');
    expect(err.textContent).toContain('No application found');
  });
});

describe('WhatsNewModal — inline marks, as the shipped notes write them', () => {
  it('🚨 « Lead: text » with no space before the colon, and code drawn as code', () => {
    // 174 of 770 shipped bullets are `**Lead**: text`; they printed « Lead : text ».
    renderModal({ page: { ...page, sections: [{ category: 'added', heading: 'Added', items: [
      { lead: 'Watched folders', text: ': a rule for `docs/` folders.' },
    ] }] } });
    const item = screen.getByText('Watched folders').closest('li');
    expect(item?.textContent).toContain('Watched folders: a rule for docs/ folders.');
    expect(item?.textContent).not.toContain('`');
    expect(item?.querySelector('code')?.textContent).toBe('docs/');
  });
});

describe('WhatsNewModal — an app action in a bullet (2.4.5: become a partner)', () => {
  it('opens the Messages window on a prepared message, and closes the notes', () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_MESSAGES_EVENT, opened);
    const { onClose } = renderModal({ page: { ...page, sections: [{ category: 'added', heading: 'Added', items: [
      { lead: 'Managed service providers.', text: 'One console for all your clients. [Become a partner](app:partner-contact)' },
    ] }] } });
    fireEvent.click(screen.getByRole('button', { name: 'Become a partner' }));
    window.removeEventListener(OPEN_MESSAGES_EVENT, opened);
    expect(opened).toHaveBeenCalledTimes(1);
    const detail = (opened.mock.calls[0]?.[0] as CustomEvent<OpenMessagesDetail>).detail;
    expect(detail.compose?.subject).toBe('Managed service provider partnership');
    expect(detail.compose?.draft).toContain('Number of clients:');
    expect(onClose).toHaveBeenCalledTimes(1);
    // The close says why, so the licence offer waiting for it stays down.
    expect(onClose).toHaveBeenCalledWith('action');
    // Nothing leaves for the web.
    expect(window.mnemo.openExternal).not.toHaveBeenCalled();
  });

  it.each([
    ['banner', 'whats-new-banner'],
    ['banner2', 'whats-new-banner'],
    ['tip', 'whats-new-tip'],
  ] as const)('an action written in the %s is a button too', (field, testId) => {
    const opened = vi.fn();
    window.addEventListener(OPEN_MESSAGES_EVENT, opened);
    renderModal({ page: { ...page, [field]: '**Partners.** [Become a partner](app:partner-contact)' } });
    const boxes = screen.getAllByTestId(testId);
    const button = boxes.map((b) => b.querySelector('button[data-app-action="partner-contact"]')).find(Boolean);
    expect(button).toBeTruthy();
    fireEvent.click(button as HTMLButtonElement);
    window.removeEventListener(OPEN_MESSAGES_EVENT, opened);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('an unknown app: id stays text: no button, nothing opens', () => {
    renderModal({ page: { ...page, sections: [{ category: 'added', heading: 'Added', items: [
      { lead: 'Partners.', text: '[Become a partner](app:partner-contat)' },
    ] }] } });
    expect(document.querySelector('[data-app-action]')).toBeNull();
  });
});

describe('WhatsNewModal — the spotlight', () => {
  it('draws the box with the splash art, its title and its text', () => {
    renderModal({ page: { ...page, spotlight: { art: 'hands', title: 'Gestures are out of beta', text: 'Pinch to move the board.' } } });
    const box = screen.getByTestId('whats-new-spotlight');
    expect(box.textContent).toContain('Gestures are out of beta');
    expect(box.textContent).toContain('Pinch to move the board.');
    expect(box.querySelectorAll('svg').length).toBe(2);
  });

  it('draws no box when the page has none', () => {
    renderModal();
    expect(screen.queryByTestId('whats-new-spotlight')).toBeNull();
  });
});

describe('WhatsNewModal — the release banner', () => {
  it('draws the release splash art, animated, with its name, for a version the splash table names', () => {
    renderModal({ page: { ...page, version: '1.8.0', title: 'The Library' } });
    const banner = screen.getByTestId('whats-new-banner');
    expect(banner.textContent).toContain('The Library');
    expect(banner.querySelectorAll('svg').length).toBe(2);
    expect(banner.querySelector('animateTransform, animate')).not.toBeNull();
  });

  it('draws no banner for a version without splash art', () => {
    renderModal();
    expect(screen.queryByTestId('whats-new-banner')).toBeNull();
  });
});

describe('WhatsNewModal — the onboarding tour offer', () => {
  it('offers the tour on a release that changed the onboarding, closes, and asks for it', () => {
    const asked = vi.fn();
    window.addEventListener('mnemo:onboarding-tour', asked);
    const { onClose } = renderModal({ page: { ...page, version: '2.0.0' } });
    expect(screen.getByTestId('whats-new-modal').textContent).toContain('No setting is removed');
    fireEvent.click(screen.getByTestId('whats-new-tour'));
    expect(onClose).toHaveBeenCalled();
    expect(asked).toHaveBeenCalledTimes(1);
    window.removeEventListener('mnemo:onboarding-tour', asked);
  });

  it('offers nothing on another release, nor in the dev preview', () => {
    renderModal();
    expect(screen.queryByTestId('whats-new-tour')).toBeNull();
    cleanup();
    renderModal({ page: { ...page, version: '2.0.0' }, forced: true });
    expect(screen.queryByTestId('whats-new-tour')).toBeNull();
  });
});


describe('WhatsNewModal — links to YouTube and GitHub (2.3.0)', () => {
  const YT = 'https://www.youtube.com/@MNEMOSYNE-OS';
  const GH = 'https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS';

  it('a banner that links to YouTube is clickable, opens outside the app, and leads with the YouTube mark', () => {
    const openExternal = vi.fn().mockResolvedValue(undefined);
    (window as unknown as { mnemo: { openExternal: typeof openExternal } }).mnemo.openExternal = openExternal;
    renderModal({ page: { ...page, banner: `**Follow us.** Videos on [youtube.com/@MNEMOSYNE-OS](${YT}).` } });
    const banner = screen.getByTestId('whats-new-banner');
    const link = banner.querySelector('a');
    expect(link?.getAttribute('href')).toBe(YT);
    expect(link?.getAttribute('data-brand')).toBe('youtube');
    expect(link?.querySelector('svg')).not.toBeNull();
    // The leading picture is the brand mark (a filled 24-box glyph), not the flask (a stroked lucide icon).
    const lead = screen.getByTestId('whats-new-banner-icon').querySelector('svg');
    expect(lead?.getAttribute('fill')).toBe('currentColor');
    fireEvent.click(link!);
    expect(openExternal).toHaveBeenCalledWith(YT);
  });

  it('a banner with no link keeps the flask', () => {
    renderModal({ page: { ...page, banner: '**Back up now.** In Settings.' } });
    const lead = screen.getByTestId('whats-new-banner-icon').querySelector('svg');
    expect(lead?.getAttribute('fill')).not.toBe('currentColor');
    expect(screen.getByTestId('whats-new-banner').querySelector('a')).toBeNull();
  });

  it('a bullet that links to GitHub wears the GitHub mark, and any other link wears none', () => {
    renderModal({ page: { ...page, sections: [
      { category: 'notes', heading: 'Notes', items: [
        { lead: 'A star on GitHub.', text: `[give the project a star](${GH})` },
        { lead: 'Elsewhere.', text: '[the site](https://mnemosyne-os.io)' },
      ] },
    ] } });
    const links = screen.getByTestId('whats-new-section-notes').querySelectorAll('a');
    expect(links[0]?.getAttribute('data-brand')).toBe('github');
    expect(links[0]?.querySelector('svg')).not.toBeNull();
    expect(links[1]?.getAttribute('data-brand')).toBeNull();
    expect(links[1]?.querySelector('svg')).toBeNull();
  });
});

describe('WhatsNewModal — two strips (2.3.0: GitHub above YouTube)', () => {
  it('draws the second strip under the first, each with its own mark and its own link', () => {
    const GH = 'https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS';
    const YT = 'https://www.youtube.com/@MNEMOSYNE-OS';
    renderModal({ page: { ...page, banner: `**A star.** [star the project](${GH})`, banner2: `**Follow us.** [the channel](${YT})` } });
    const first = screen.getByTestId('whats-new-banner');
    const second = screen.getByTestId('whats-new-banner-2');
    expect(first.querySelector('a')?.getAttribute('data-brand')).toBe('github');
    expect(second.querySelector('a')?.getAttribute('data-brand')).toBe('youtube');
    // Document order is reading order: the first strip comes before the second.
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('whats-new-banner-icon-2').querySelector('svg')?.getAttribute('fill')).toBe('currentColor');
  });

  it('one strip draws one strip', () => {
    renderModal({ page: { ...page, banner: '**Back up now.**' } });
    expect(screen.queryByTestId('whats-new-banner-2')).toBeNull();
  });
});

describe('WhatsNewModal — "Did you know?" (2.4.0)', () => {
  it('boxes the tip after the changes, under its own heading, with the YouTube mark of its link', () => {
    const YT = 'https://www.youtube.com/@MNEMOSYNE-OS';
    renderModal({ page: { ...page, tip: `**Atlas** draws your memory. [Watch it](${YT})` } });
    const box = screen.getByTestId('whats-new-tip');
    expect(box.textContent).toContain('Did you know?');
    expect(box.querySelector('a')?.getAttribute('data-brand')).toBe('youtube');
    expect(screen.getByTestId('whats-new-tip-icon').querySelector('svg')?.getAttribute('fill')).toBe('currentColor');
    // After the sections: the changes are read first.
    const lastSection = document.querySelectorAll('section');
    const last = lastSection[lastSection.length - 1];
    expect(last && (last.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
  });

  it('a tip without a brand link gets the bulb', () => {
    renderModal({ page: { ...page, tip: 'Drop a file on the board to open it.' } });
    expect(screen.getByTestId('whats-new-tip-icon').querySelector('svg')?.getAttribute('fill')).not.toBe('currentColor');
  });

  it('no tip, no box', () => {
    renderModal({ page });
    expect(screen.queryByTestId('whats-new-tip')).toBeNull();
  });
});
