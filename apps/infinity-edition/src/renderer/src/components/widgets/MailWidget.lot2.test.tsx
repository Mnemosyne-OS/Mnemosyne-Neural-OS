// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Mail window, lot 2 (doc 157): the HTML view (sanitized, sandboxed, no
 * request on opening, images on a gesture), Cc / Bcc and « répondre à tous »,
 * a draft resumed then replaced (the old one MOVED to the Trash, never
 * deleted), the copy in Sent said, a server without UIDVALIDITY said.
 * Mounted over the shared bridge mock. Nothing connects.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { createRef } from 'react';

vi.mock('../../hooks/useFarView', () => ({ useFarView: () => false }));

import MailWidget from './MailWidget';
import { IMAGE_TRUST_KEY } from './mail/mailImageTrust';

type Fn = ReturnType<typeof vi.fn>;
const m = () => window.mnemo as unknown as {
  mail: Record<'status' | 'folders' | 'list' | 'get' | 'move' | 'send' | 'saveDraft' | 'images', Fn>;
  openExternal: Fn;
};

const PNG_URL = 'data:image/png;base64,iVBORw0KGgo=';
const item = (uid: number) => ({ uid, from: { name: `P${uid}`, address: `p${uid}@ex.com` }, to: { address: 'a@ex.com' }, subject: `S${uid}`, date: '2026-10-10T09:00:00.000Z', unread: false, hasAttachment: false });
const PAGE = { role: 'inbox', uidValidity: '42', items: [item(12)], hasMore: false, unread: 0 };
const BASE = {
  uid: 12, from: { name: 'Léa', address: 'lea@ex.com' }, to: [{ name: 'Tony', address: 'tony@ex.com' }, { address: 'bob@ex.com' }],
  cc: [{ address: 'TONY+news@ex.com' }, { address: 'cid@ex.com' }], bcc: [], replyTo: null, subject: 'Devis', date: '2026-10-10T09:00:00.000Z',
  messageId: '<m12@ex.com>', bodyKind: 'text', body: 'Bonjour', truncated: false, html: null, htmlTruncated: false, inline: [], attachments: [], seen: 'already',
};
const HTML = [
  '<style>body{background:url(https://track.example/bg.png)}</style>',
  '<p style="background-image:url(\'https://track.example/s.png\')">Bonjour</p>',
  '<img src="https://track.example/p.gif" alt="pixel" srcset="https://track.example/2x.gif 2x">',
  '<img src="cid:logo@x" alt="logo">',
  '<a href="https://evil.example/login">votre banque</a>',
  '<script>parent.mnemo.mail.send({})</script>',
  '<form action="https://evil.example"><input name="pw"></form>',
].join('');

function mount() {
  return render(
    <MailWidget id="mail" initialX={0} initialY={0} zIndex={1} canvasRef={createRef<HTMLDivElement>()} others={[]}
      onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()} />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem(IMAGE_TRUST_KEY);
  const b = m();
  b.mail.status.mockResolvedValue({ success: true, data: { state: 'ok', hasPassword: true, account: { user: 'tony@ex.com', fromName: 'Tony' } } });
  b.mail.folders.mockResolvedValue({ success: true, data: { roles: ['inbox', 'sent', 'drafts', 'archive', 'trash'] } });
  b.mail.list.mockResolvedValue({ success: true, data: PAGE });
  b.mail.get.mockResolvedValue({ success: true, data: BASE });
  b.mail.move.mockResolvedValue({ success: true, data: { folder: 'Trash' } });
  b.mail.send.mockResolvedValue({ success: true, data: { sent: 1, refused: 0, copy: 'server' } });
  b.mail.saveDraft.mockResolvedValue({ success: true, data: { mailbox: 'Drafts', draft: { uidValidity: '7', uid: 300 } } });
  b.mail.images.mockImplementation(async (req: { kind: string; urls?: string[]; cids?: string[] }) => (req.kind === 'inline'
    ? { success: true, data: { images: Object.fromEntries((req.cids ?? []).map((c) => [c, PNG_URL])), failed: 0 } }
    : { success: true, data: { images: Object.fromEntries((req.urls ?? []).map((u) => [u, PNG_URL])), failed: 0 } }));
  b.openExternal.mockResolvedValue({ success: true });
});
afterEach(() => { cleanup(); });

async function open(data: Record<string, unknown> = {}) {
  m().mail.get.mockResolvedValue({ success: true, data: { ...BASE, ...data } });
  mount();
  fireEvent.click((await screen.findAllByTestId('mail-row'))[0]!);
  await screen.findByTestId('mail-subject');
}
const frameDoc = () => (screen.getByTestId('mail-html-frame') as HTMLIFrameElement).getAttribute('srcdoc') ?? '';

describe('the HTML view (doc 157)', () => {
  it('🚨 opening an HTML mail makes no request: sandboxed frame, CSP, no remote address left, links inert', async () => {
    const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(() => Promise.reject(new Error('no network in a test')));
    const xhrSpy = vi.spyOn(XMLHttpRequest.prototype, 'open');
    try {
      await open({ html: HTML, inline: [{ cid: 'logo@x', part: '2', type: 'image/png' }] });
      const frame = await screen.findByTestId('mail-html-frame') as HTMLIFrameElement;
      expect(frame.getAttribute('sandbox')).toBe('');
      expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
      const doc = frameDoc();
      expect(doc).toContain("default-src 'none'; img-src data:");
      expect(doc).not.toMatch(/src="https?:/i);
      expect(doc).not.toMatch(/url\(\s*['"]?https?:/i);
      expect(doc).not.toMatch(/srcset|href=|<script|<form|<input|action=/i);
      // The only call: the person's own IMAP server, for the cid: image.
      await waitFor(() => expect(m().mail.images).toHaveBeenCalledWith({ kind: 'inline', role: 'inbox', uidValidity: '42', uid: 12, cids: ['logo@x'] }));
      expect(m().mail.images.mock.calls.some((c) => (c[0] as { kind: string }).kind === 'remote')).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(xhrSpy).not.toHaveBeenCalled();
      expect(m().openExternal).not.toHaveBeenCalled();
      // The cid: image is drawn from its data URL; the remote ones stay blocked and are counted.
      await waitFor(() => expect(frameDoc()).toContain(`src="${PNG_URL}"`));
      expect(screen.getByTestId('mail-images-blocked').textContent).toContain('1');
    } finally {
      fetchSpy.mockRestore();
      xhrSpy.mockRestore();
    }
  });

  it('« Afficher les images » is the gesture that fetches them, through main, as data URLs', async () => {
    await open({ html: HTML });
    await screen.findByTestId('mail-html-frame');
    fireEvent.click(screen.getByTestId('mail-images-show'));
    await waitFor(() => expect(m().mail.images).toHaveBeenCalledWith({ kind: 'remote', urls: ['https://track.example/p.gif'] }));
    await waitFor(() => expect(frameDoc().match(/src="data:image\/png/g)).toHaveLength(1));
    expect(frameDoc()).not.toMatch(/src="https?:/i);
    // A cid: the structure does not list is never asked for.
    expect(m().mail.images.mock.calls.some((c) => (c[0] as { kind: string }).kind === 'inline')).toBe(false);
    expect(localStorage.getItem(IMAGE_TRUST_KEY)).toBeNull();
  });

  it('remote images go 8 per call, and the ones that failed are said', async () => {
    const many = Array.from({ length: 10 }, (_, i) => `<img src="https://cdn.example/${i}.png">`).join('');
    m().mail.images.mockImplementation(async (req: { urls: string[] }) => ({ success: true, data: { images: {}, failed: req.urls.length } }));
    await open({ html: many });
    fireEvent.click(await screen.findByTestId('mail-images-show'));
    await screen.findByTestId('mail-images-failed');
    const sizes = m().mail.images.mock.calls.map((c) => (c[0] as { urls: string[] }).urls.length);
    expect(sizes).toEqual([8, 2]);
    expect(screen.getByTestId('mail-images-failed').textContent).toContain('10');
  });

  it('« toujours pour cet expéditeur »: a tick, stored; the next mail of that sender comes with its images, « retirer » undoes it', async () => {
    await open({ html: HTML });
    fireEvent.click(await screen.findByTestId('mail-images-always'));
    fireEvent.click(screen.getByTestId('mail-images-show'));
    await waitFor(() => expect(localStorage.getItem(IMAGE_TRUST_KEY)).toContain('lea@ex.com'));
    cleanup();
    m().mail.images.mockClear();
    await open({ html: HTML });
    await waitFor(() => expect(m().mail.images).toHaveBeenCalledWith({ kind: 'remote', urls: ['https://track.example/p.gif'] }));
    fireEvent.click(await screen.findByTestId('mail-images-untrust'));
    expect(localStorage.getItem(IMAGE_TRUST_KEY)).not.toContain('lea@ex.com');
  });

  it('a link in the frame is inert; the list under it shows the REAL address and opens it on a click', async () => {
    await open({ html: HTML });
    await screen.findByTestId('mail-html-frame');
    expect(frameDoc()).toContain('title="https://evil.example/login"');
    const link = screen.getByTestId('mail-html-link');
    expect(link.textContent).toContain('votre banque');
    expect(link.textContent).toContain('https://evil.example/login');
    fireEvent.click(link);
    await waitFor(() => expect(m().openExternal).toHaveBeenCalledWith('https://evil.example/login'));
  });

  it('« Texte / HTML »: the text view stays, and a text-only mail offers no toggle', async () => {
    await open({ html: '<p>riche</p>' });
    await screen.findByTestId('mail-html-frame');
    fireEvent.click(screen.getByTestId('mail-view-text'));
    expect(screen.getByTestId('mail-body').textContent).toBe('Bonjour');
    expect(screen.queryByTestId('mail-html-frame')).toBeNull();
    fireEvent.click(screen.getByTestId('mail-view-html'));
    await screen.findByTestId('mail-html-frame');
    cleanup();
    await open();
    expect(screen.queryByTestId('mail-view-html')).toBeNull();
    expect(screen.getByTestId('mail-body')).toBeTruthy();
  });
});

describe('Cc, Bcc and « répondre à tous » (doc 157)', () => {
  it('reply-all: To = the sender, Cc = everyone else minus the account (and its +tag)', async () => {
    await open();
    fireEvent.click(screen.getByTestId('mail-reply-all'));
    await screen.findByTestId('mail-composer');
    expect((screen.getByTestId('mail-to') as HTMLInputElement).value).toBe('lea@ex.com');
    expect((screen.getByTestId('mail-cc') as HTMLInputElement).value).toBe('bob@ex.com, cid@ex.com');
  });

  it('the confirmation lists To, Cc and Bcc apart; the send carries the three', async () => {
    await open();
    fireEvent.click(screen.getByTestId('mail-reply'));
    await screen.findByTestId('mail-composer');
    expect(screen.queryByTestId('mail-cc')).toBeNull();
    fireEvent.click(screen.getByTestId('mail-copies-toggle'));
    fireEvent.change(screen.getByTestId('mail-cc'), { target: { value: 'c@ex.com, LEA@ex.com' } });
    fireEvent.change(screen.getByTestId('mail-bcc'), { target: { value: 'b@ex.com' } });
    fireEvent.click(screen.getByTestId('mail-send'));
    expect(screen.getByTestId('mail-confirm-to').textContent).toContain('lea@ex.com');
    expect(screen.getByTestId('mail-confirm-cc').textContent).toContain('c@ex.com');
    expect(screen.getByTestId('mail-confirm-cc').textContent).not.toContain('lea@ex.com');
    expect(screen.getByTestId('mail-confirm-bcc').textContent).toContain('b@ex.com');
    expect(m().mail.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('mail-confirm-send'));
    await waitFor(() => expect(m().mail.send).toHaveBeenCalledWith(expect.objectContaining({ to: ['lea@ex.com'], cc: ['c@ex.com'], bcc: ['b@ex.com'] })));
    await screen.findByTestId('mail-sent');
    // Gmail filed it itself: nothing to say about a copy.
    expect(screen.queryByTestId('mail-sent-copy')).toBeNull();
  });

  it('« répondre à tous » is offered only when it reaches somebody a reply does not', async () => {
    await open({ to: [{ address: 'tony@ex.com' }], cc: [] });
    expect(screen.getByTestId('mail-reply')).toBeTruthy();
    expect(screen.queryByTestId('mail-reply-all')).toBeNull();
  });

  it('an unreadable Cc stops the send, named', async () => {
    await open();
    fireEvent.click(screen.getByTestId('mail-reply'));
    fireEvent.click(await screen.findByTestId('mail-copies-toggle'));
    fireEvent.change(screen.getByTestId('mail-cc'), { target: { value: 'pas-une-adresse' } });
    expect(screen.getByTestId('mail-to-bad').textContent).toContain('pas-une-adresse');
    expect((screen.getByTestId('mail-send') as HTMLButtonElement).disabled).toBe(true);
  });

  it('after a send the copy in Sent is said when the app filed it, or could not', async () => {
    m().mail.send.mockResolvedValue({ success: true, data: { sent: 1, refused: 0, copy: 'failed' } });
    await open();
    fireEvent.click(screen.getByTestId('mail-reply'));
    fireEvent.click(await screen.findByTestId('mail-send'));
    fireEvent.click(screen.getByTestId('mail-confirm-send'));
    await screen.findByTestId('mail-sent');
    expect(screen.getByTestId('mail-sent-copy')).toBeTruthy();
  });
});

describe('a draft resumed (doc 157)', () => {
  const DRAFT = { ...BASE, from: { address: 'tony@ex.com' }, to: [{ address: 'a@ex.com' }], cc: [{ address: 'c@ex.com' }], bcc: [{ address: 'b@ex.com' }], subject: 'Re: Devis', body: 'Mon brouillon', inReplyTo: '<orig@ex.com>' };
  async function openDraft(data: Record<string, unknown> = {}, page: Record<string, unknown> = {}) {
    m().mail.list.mockResolvedValue({ success: true, data: { ...PAGE, role: 'drafts', ...page } });
    m().mail.get.mockResolvedValue({ success: true, data: { ...DRAFT, ...data } });
    mount();
    fireEvent.click(await screen.findByTestId('mail-folder-drafts'));
    fireEvent.click((await screen.findAllByTestId('mail-row'))[0]!);
    await screen.findByTestId('mail-continue');
  }

  it('« Continuer » opens it whole: recipients, Cc, Bcc, subject, text, thread', async () => {
    await openDraft();
    expect(screen.queryByTestId('mail-reply')).toBeNull();
    fireEvent.click(screen.getByTestId('mail-continue'));
    await screen.findByTestId('mail-composer');
    expect((screen.getByTestId('mail-to') as HTMLInputElement).value).toBe('a@ex.com');
    expect((screen.getByTestId('mail-cc') as HTMLInputElement).value).toBe('c@ex.com');
    expect((screen.getByTestId('mail-bcc') as HTMLInputElement).value).toBe('b@ex.com');
    expect((screen.getByTestId('mail-subject-input') as HTMLInputElement).value).toBe('Re: Devis');
    expect((screen.getByTestId('mail-body-input') as HTMLTextAreaElement).value).toBe('Mon brouillon');
    fireEvent.click(screen.getByTestId('mail-save-draft'));
    await waitFor(() => expect(m().mail.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ cc: ['c@ex.com'], bcc: ['b@ex.com'], inReplyTo: '<orig@ex.com>', references: ['<orig@ex.com>'] })));
  });

  it('⛔ saved again: the new one first, THEN the old one MOVED to the Trash; the next save replaces the new one', async () => {
    await openDraft();
    fireEvent.click(screen.getByTestId('mail-continue'));
    fireEvent.click(await screen.findByTestId('mail-save-draft'));
    await waitFor(() => expect(m().mail.move).toHaveBeenCalledWith({ role: 'drafts', uidValidity: '42', uid: 12, to: 'trash' }));
    expect(m().mail.saveDraft.mock.invocationCallOrder[0]!).toBeLessThan(m().mail.move.mock.invocationCallOrder[0]!);
    await screen.findByTestId('mail-retired');
    fireEvent.change(screen.getByTestId('mail-body-input'), { target: { value: 'Mon brouillon, suite' } });
    fireEvent.click(screen.getByTestId('mail-save-draft'));
    await waitFor(() => expect(m().mail.move).toHaveBeenCalledWith({ role: 'drafts', uidValidity: '7', uid: 300, to: 'trash' }));
  });

  it('a save that failed retires nothing', async () => {
    m().mail.saveDraft.mockResolvedValue({ success: false, error: 'UNREACHABLE' });
    await openDraft();
    fireEvent.click(screen.getByTestId('mail-continue'));
    fireEvent.click(await screen.findByTestId('mail-save-draft'));
    await screen.findByTestId('mail-compose-error');
    expect(m().mail.move).not.toHaveBeenCalled();
  });

  it('the old draft that cannot be moved is SAID, never a failed save', async () => {
    m().mail.move.mockResolvedValue({ success: false, error: 'NO_TRASH_FOLDER' });
    await openDraft();
    fireEvent.click(screen.getByTestId('mail-continue'));
    fireEvent.click(await screen.findByTestId('mail-save-draft'));
    await screen.findByTestId('mail-drafted');
    expect((await screen.findByTestId('mail-retired')).getAttribute('role')).toBe('status');
    expect(screen.queryByTestId('mail-compose-error')).toBeNull();
  });

  it('a server that does not say the new draft\'s UID: a second save is stopped, said', async () => {
    m().mail.saveDraft.mockResolvedValue({ success: true, data: { mailbox: 'Drafts' } });
    await openDraft();
    fireEvent.click(screen.getByTestId('mail-continue'));
    fireEvent.click(await screen.findByTestId('mail-save-draft'));
    await screen.findByTestId('mail-save-spent');
    expect((screen.getByTestId('mail-save-draft') as HTMLButtonElement).disabled).toBe(true);
  });

  it('sent: then the draft goes to the Trash, and back leads to the list without it', async () => {
    await openDraft();
    fireEvent.click(screen.getByTestId('mail-continue'));
    fireEvent.click(await screen.findByTestId('mail-send'));
    fireEvent.click(screen.getByTestId('mail-confirm-send'));
    await waitFor(() => expect(m().mail.move).toHaveBeenCalledWith({ role: 'drafts', uidValidity: '42', uid: 12, to: 'trash' }));
    expect(m().mail.send.mock.invocationCallOrder[0]!).toBeLessThan(m().mail.move.mock.invocationCallOrder[0]!);
    await screen.findByTestId('mail-retired');
    fireEvent.click(screen.getByTestId('mail-compose-close'));
    await screen.findByTestId('mail-empty');
  });

  it('🚨 a send whose answer was lost leaves the draft where it is', async () => {
    m().mail.send.mockResolvedValue({ success: false, error: 'SEND_UNKNOWN' });
    await openDraft();
    fireEvent.click(screen.getByTestId('mail-continue'));
    fireEvent.click(await screen.findByTestId('mail-send'));
    fireEvent.click(screen.getByTestId('mail-confirm-send'));
    await screen.findByTestId('mail-compose-error');
    expect(m().mail.move).not.toHaveBeenCalled();
  });
});

describe('a server without UIDVALIDITY (doc 157)', () => {
  it('the folder says it in a sentence, and a mail still opens', async () => {
    m().mail.list.mockResolvedValue({ success: true, data: { ...PAGE, uidValidity: '' } });
    mount();
    expect((await screen.findByTestId('mail-no-uidvalidity')).textContent?.length).toBeGreaterThan(20);
    fireEvent.click((await screen.findAllByTestId('mail-row'))[0]!);
    await screen.findByTestId('mail-subject');
    expect(m().mail.get).toHaveBeenCalledWith({ role: 'inbox', uidValidity: '', uid: 12 });
  });
});
