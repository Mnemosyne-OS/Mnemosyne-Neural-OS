// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Settings › Mail (doc 154 lot 8): the password goes in and never comes back,
 * a preset fills hosts and ports, « Vérifier » checks what is on screen, and
 * « dans le briefing » is off until ticked. Nothing connects: the bridge is
 * the shared mock.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import MailSettings from './MailSettings';
import en from '../../../i18n/locales/en.json';

const m = () => window.mnemo as unknown as { mail: Record<'status' | 'save' | 'verify', ReturnType<typeof vi.fn>> };

beforeEach(() => {
  vi.clearAllMocks();
  m().mail.status.mockResolvedValue({ success: true, data: { state: 'none', hasPassword: false } });
  m().mail.save.mockResolvedValue({ success: true });
  m().mail.verify.mockResolvedValue({ success: true, data: { imap: 'ok', smtp: 'AUTH_FAILED' } });
});

// MAIL-1 (2026-11-14): « In the morning briefing » was a box of the « Servers »
// card, under the IMAP and SMTP ports, where nobody looking for the briefing went.
describe('MailSettings — the briefing box has its own card (MAIL-1)', () => {
  it('sits in the « Morning briefing » card, not under the servers', async () => {
    render(<MailSettings />);
    const servers = await screen.findByRole('region', { name: en.mail.settings.card.servers });
    expect(within(servers).queryByTestId('mail-in-briefing')).toBeNull();
    const briefing = screen.getByRole('region', { name: en.settings.briefing.title });
    expect(within(briefing).getByTestId('mail-in-briefing')).toBeTruthy();
  });
});

describe('MailSettings', () => {
  it('starts on Gmail, « in the briefing » unticked, the password field empty', async () => {
    render(<MailSettings />);
    expect((await screen.findByTestId('mail-imap-host') as HTMLInputElement).value).toBe('imap.gmail.com');
    expect((screen.getByTestId('mail-smtp-port') as HTMLInputElement).value).toBe('465');
    expect((screen.getByTestId('mail-in-briefing') as HTMLInputElement).checked).toBe(false);
    expect((screen.getByTestId('mail-password') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('mail-password') as HTMLInputElement).type).toBe('password');
  });

  it('a preset fills hosts and ports; Outlook says what Microsoft refuses', async () => {
    render(<MailSettings />);
    fireEvent.click(await screen.findByTestId('mail-preset-icloud'));
    expect((screen.getByTestId('mail-smtp-host') as HTMLInputElement).value).toBe('smtp.mail.me.com');
    expect((screen.getByTestId('mail-smtp-security') as HTMLSelectElement).value).toBe('starttls');
    fireEvent.click(screen.getByTestId('mail-preset-outlook'));
    expect(screen.getByTestId('mail-note-outlook')).toBeTruthy();
    expect(screen.getByTestId('mail-preset-outlook').getAttribute('aria-pressed')).toBe('true');
  });

  it('a stored account comes back WITHOUT its password; saving without typing keeps it', async () => {
    m().mail.status.mockResolvedValue({ success: true, data: { state: 'ok', hasPassword: true, account: {
      preset: 'gmail', imap: { host: 'imap.gmail.com', port: 993, security: 'tls' }, smtp: { host: 'smtp.gmail.com', port: 465, security: 'tls' },
      user: 'tony@ex.com', inBriefing: true,
    } } });
    render(<MailSettings />);
    const pw = await screen.findByTestId('mail-password') as HTMLInputElement;
    await waitFor(() => expect((screen.getByTestId('mail-user') as HTMLInputElement).value).toBe('tony@ex.com'));
    expect(pw.value).toBe('');
    expect(pw.placeholder).toMatch(/Enregistré|Saved/);
    fireEvent.change(screen.getByTestId('mail-from-name'), { target: { value: 'Tony' } });
    fireEvent.click(screen.getByTestId('mail-save'));
    await waitFor(() => expect(m().mail.save).toHaveBeenCalled());
    expect(m().mail.save.mock.calls[0]![0]).not.toHaveProperty('password');
  });

  it('a typed password is sent once and the field empties', async () => {
    render(<MailSettings />);
    fireEvent.change(await screen.findByTestId('mail-user'), { target: { value: 'tony@ex.com' } });
    fireEvent.change(screen.getByTestId('mail-password'), { target: { value: 'abcd efgh ijkl mnop' } });
    fireEvent.click(screen.getByTestId('mail-in-briefing'));
    fireEvent.click(screen.getByTestId('mail-save'));
    await waitFor(() => expect(m().mail.save).toHaveBeenCalledTimes(1));
    const req = m().mail.save.mock.calls[0]![0] as { password: string; account: { user: string; inBriefing: boolean } };
    expect(req.password).toBe('abcd efgh ijkl mnop');
    expect(req.account).toMatchObject({ user: 'tony@ex.com', inBriefing: true });
    await waitFor(() => expect((screen.getByTestId('mail-password') as HTMLInputElement).value).toBe(''));
  });

  it('« Vérifier » checks what is on screen and says each server', async () => {
    render(<MailSettings />);
    fireEvent.change(await screen.findByTestId('mail-password'), { target: { value: 'typed' } });
    fireEvent.click(screen.getByTestId('mail-verify'));
    expect((await screen.findByTestId('mail-verdict-imap')).textContent).toMatch(/IMAP/);
    expect(screen.getByTestId('mail-verdict-smtp').textContent).toMatch(/refus|refused/i);
    expect(m().mail.verify.mock.calls[0]![0]).toMatchObject({ password: 'typed', account: { imap: { host: 'imap.gmail.com' } } });
  });

  it('an unreadable stored account is said', async () => {
    m().mail.status.mockResolvedValue({ success: true, data: { state: 'unreadable', hasPassword: false } });
    render(<MailSettings />);
    expect(await screen.findByTestId('mail-unreadable')).toBeTruthy();
  });

  it('forgetting takes two presses', async () => {
    m().mail.status.mockResolvedValue({ success: true, data: { state: 'ok', hasPassword: true } });
    render(<MailSettings />);
    fireEvent.click(await screen.findByTestId('mail-forget'));
    expect(m().mail.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('mail-forget'));
    await waitFor(() => expect(m().mail.save).toHaveBeenCalledWith({ forget: true }));
  });
});

const STORED = {
  preset: 'gmail' as const, imap: { host: 'imap.gmail.com', port: 993, security: 'tls' as const }, smtp: { host: 'smtp.gmail.com', port: 465, security: 'tls' as const },
  user: 'tony@ex.com', inBriefing: false,
};
const storedStatus = () => ({ success: true, data: { state: 'ok', hasPassword: true, account: STORED } });
const saveBtn = () => screen.getByTestId('mail-save') as HTMLButtonElement;

describe('MailSettings › « Enregistrer » follows the values (doc 154 §8.1)', () => {
  it('is off on a saved account, on for each kind of change, off again when the value comes back', async () => {
    m().mail.status.mockResolvedValue(storedStatus());
    render(<MailSettings />);
    await waitFor(() => expect((screen.getByTestId('mail-user') as HTMLInputElement).value).toBe('tony@ex.com'));
    expect(saveBtn().disabled).toBe(true);

    const flip = (label: string, on: () => void, off: () => void) => {
      on(); expect(saveBtn().disabled, `${label} changed`).toBe(false);
      off(); expect(saveBtn().disabled, `${label} back`).toBe(true);
    };
    const gmail = () => fireEvent.click(screen.getByTestId('mail-preset-gmail'));
    const user = screen.getByTestId('mail-user');
    flip('user', () => fireEvent.change(user, { target: { value: 'other@ex.com' } }), () => fireEvent.change(user, { target: { value: 'tony@ex.com' } }));
    // A display name typed then cleared is the saved « none ».
    const name = screen.getByTestId('mail-from-name');
    flip('fromName', () => fireEvent.change(name, { target: { value: 'Tony' } }), () => fireEvent.change(name, { target: { value: '' } }));
    const pw = screen.getByTestId('mail-password');
    flip('password', () => fireEvent.change(pw, { target: { value: 'abcd' } }), () => fireEvent.change(pw, { target: { value: '' } }));
    // Editing a server turns the preset to « custom », so going back means the preset too.
    const port = screen.getByTestId('mail-imap-port');
    flip('port', () => fireEvent.change(port, { target: { value: '994' } }), () => { fireEvent.change(port, { target: { value: '993' } }); gmail(); });
    const sec = screen.getByTestId('mail-smtp-security');
    flip('security', () => fireEvent.change(sec, { target: { value: 'starttls' } }), gmail);
    const host = screen.getByTestId('mail-smtp-host');
    flip('host', () => fireEvent.change(host, { target: { value: 'smtp.ex.com' } }), gmail);
    flip('preset', () => fireEvent.click(screen.getByTestId('mail-preset-icloud')), gmail);
    const brief = screen.getByTestId('mail-in-briefing');
    flip('inBriefing', () => fireEvent.click(brief), () => fireEvent.click(brief));
  });

  it('a fresh install starts off, lights when an address is typed, and goes off once saved', async () => {
    render(<MailSettings />);
    await screen.findByTestId('mail-user');
    expect(saveBtn().disabled).toBe(true);
    fireEvent.change(screen.getByTestId('mail-user'), { target: { value: 'tony@ex.com' } });
    fireEvent.change(screen.getByTestId('mail-password'), { target: { value: 'abcd efgh ijkl mnop' } });
    expect(saveBtn().disabled).toBe(false);
    // From now on main answers with what it stored, as it does for real.
    m().mail.status.mockResolvedValue(storedStatus());
    fireEvent.click(saveBtn());
    await waitFor(() => expect(screen.getByTestId('mail-saved').textContent).toMatch(/Enregistré|Saved/));
    await waitFor(() => expect(saveBtn().disabled).toBe(true));
  });

  it('on a custom account, a port alone lights it (the preset does not move)', async () => {
    m().mail.status.mockResolvedValue({ success: true, data: { state: 'ok', hasPassword: true, account: { ...STORED, preset: 'custom' } } });
    render(<MailSettings />);
    await waitFor(() => expect((screen.getByTestId('mail-user') as HTMLInputElement).value).toBe('tony@ex.com'));
    const port = screen.getByTestId('mail-smtp-port');
    fireEvent.change(port, { target: { value: '587' } });
    expect(saveBtn().disabled).toBe(false);
    fireEvent.change(port, { target: { value: '465' } });
    expect(saveBtn().disabled).toBe(true);
  });

  it('stays off while the reload after a save runs', async () => {
    m().mail.status.mockResolvedValue(storedStatus());
    render(<MailSettings />);
    await waitFor(() => expect((screen.getByTestId('mail-user') as HTMLInputElement).value).toBe('tony@ex.com'));
    fireEvent.click(screen.getByTestId('mail-in-briefing'));
    // The reload after the save never answers: the button must go off on the save's own word.
    m().mail.status.mockReturnValue(new Promise(() => {}));
    fireEvent.click(saveBtn());
    await waitFor(() => expect(screen.getByTestId('mail-saved')).toBeTruthy());
    expect(saveBtn().disabled).toBe(true);
  });

  it('a refused save keeps the button on and says why', async () => {
    m().mail.save.mockResolvedValue({ success: false, error: 'BAD_IMAP' });
    render(<MailSettings />);
    fireEvent.change(await screen.findByTestId('mail-user'), { target: { value: 'tony@ex.com' } });
    fireEvent.click(saveBtn());
    await waitFor(() => expect(screen.getByTestId('mail-saved').textContent).not.toBe(''));
    await waitFor(() => expect(saveBtn().disabled).toBe(false));
  });
});

const done = (n: number) => screen.getByTestId(`mail-gmail-step-${n}`).getAttribute('data-done');
const doneList = () => [1, 2, 3, 4, 5, 6].map((n) => done(n) === 'true');

describe('MailSettings › the Gmail guide (doc 154 §8.1)', () => {
  it('replaces the hint on Gmail only, with nothing green the app has not seen', async () => {
    render(<MailSettings />);
    expect(await screen.findByTestId('mail-gmail-guide')).toBeTruthy();
    expect(doneList()).toEqual([false, false, false, false, false, false]);
    fireEvent.click(screen.getByTestId('mail-preset-icloud'));
    expect(screen.queryByTestId('mail-gmail-guide')).toBeNull();
  });

  it('step 4 needs the address AND a password; steps 1-3 stay grey until a verification succeeds', async () => {
    render(<MailSettings />);
    fireEvent.change(await screen.findByTestId('mail-user'), { target: { value: 'tony@ex.com' } });
    expect(done(4)).toBe('false');
    fireEvent.change(screen.getByTestId('mail-password'), { target: { value: 'abcd' } });
    expect(doneList()).toEqual([false, false, false, true, false, false]);
  });

  it('a verification with one server refused proves nothing', async () => {
    render(<MailSettings />);
    fireEvent.change(await screen.findByTestId('mail-password'), { target: { value: 'abcd' } });
    fireEvent.click(screen.getByTestId('mail-verify'));
    await screen.findByTestId('mail-verdict-smtp');
    expect(done(1)).toBe('false');
    expect(done(5)).toBe('false');
  });

  it('a verification that succeeds on both servers turns 1, 2, 3 and 5 green', async () => {
    m().mail.verify.mockResolvedValue({ success: true, data: { imap: 'ok', smtp: 'ok' } });
    render(<MailSettings />);
    fireEvent.change(await screen.findByTestId('mail-user'), { target: { value: 'tony@ex.com' } });
    fireEvent.change(screen.getByTestId('mail-password'), { target: { value: 'abcd' } });
    fireEvent.click(screen.getByTestId('mail-verify'));
    await screen.findByTestId('mail-verdict-smtp');
    expect(doneList()).toEqual([true, true, true, true, true, false]);
  });

  it('step 6 is green on a saved account, and grey again once the form differs', async () => {
    m().mail.status.mockResolvedValue(storedStatus());
    render(<MailSettings />);
    await waitFor(() => expect(done(6)).toBe('true'));
    expect(done(4)).toBe('true');
    expect(done(1)).toBe('false');
    fireEvent.click(screen.getByTestId('mail-in-briefing'));
    expect(done(6)).toBe('false');
  });

  it('the two Google pages open through the external door, and a refusal is said', async () => {
    const open = window.mnemo.openExternal as unknown as ReturnType<typeof vi.fn>;
    render(<MailSettings />);
    fireEvent.click(await screen.findByTestId('mail-gmail-link-1'));
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://myaccount.google.com/security'));
    expect(screen.queryByTestId('mail-gmail-link-failed')).toBeNull();
    open.mockResolvedValueOnce({ success: false, error: 'BLOCKED' });
    fireEvent.click(screen.getByTestId('mail-gmail-link-2'));
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://myaccount.google.com/apppasswords'));
    expect(await screen.findByTestId('mail-gmail-link-failed')).toBeTruthy();
  });
});
