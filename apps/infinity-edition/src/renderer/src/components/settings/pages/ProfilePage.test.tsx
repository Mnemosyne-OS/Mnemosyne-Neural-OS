// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ProfilePage.test.tsx — the two names, and the save nobody was watching.
 *
 * The page had no loading state: `if (!profile && profile !== null) return null`
 * is unreachable for the `null` this component starts on, so the fields
 * rendered EMPTY while the profile was still in flight — inviting a rename of a
 * name that had not been read yet. And `profile:save` REJECTS when it cannot
 * write, with no catch anywhere: the rejection escaped the component, the
 * button went quietly back to "Save", and the only trace of a profile that was
 * never written was in the console.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProfilePage from './ProfilePage';
import { setLang, setRegister, currentRegister } from '../../../i18n/useI18n';
import { ONBOARDING_TOUR_EVENT } from '../../../lib/onboardingTour';
import { SettingsLeaveGuardContext, createLeaveGuardRegistry } from '../settingsLeaveGuard';

const profileGet = vi.mocked(window.mnemo.profile.get);
const profileSave = vi.mocked(window.mnemo.profile.save);

afterEach(() => { cleanup(); vi.clearAllMocks(); act(() => { setRegister(null); setLang('en'); }); });

describe('ProfilePage', () => {
  it('shows no editable field until the profile has been read', async () => {
    let resolve: ((v: unknown) => void) | null = null;
    profileGet.mockImplementation(() => new Promise(res => { resolve = res; }));
    render(<ProfilePage />);

    // Nothing to type into, so nothing to save over a name nobody has read.
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

    await waitFor(() => expect(resolve).not.toBeNull());
    await waitFor(async () => { resolve?.({ userName: 'Tony' }); });
    await waitFor(() => expect(screen.getByDisplayValue('Tony')).toBeInTheDocument());
  });

  it('says the profile could not be read instead of offering an empty form', async () => {
    profileGet.mockRejectedValue(new Error('profile.json is gibberish'));
    render(<ProfilePage />);

    await waitFor(() => expect(screen.getByText(/Could not load/i)).toBeInTheDocument());
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('does not say "Saved" over a write that was refused', async () => {
    profileGet.mockResolvedValue({ userName: 'Tony' });
    profileSave.mockRejectedValue(new Error('EACCES'));
    const user = userEvent.setup();
    render(<ProfilePage />);
    await waitFor(() => expect(screen.getByDisplayValue('Tony')).toBeInTheDocument());

    await user.type(screen.getByDisplayValue('Tony'), 'x');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByTestId('profile-save-error')).toHaveTextContent('EACCES'));
    // The button reads « ✓ Saved »: an anchored /^Saved$/ could never match it.
    expect(screen.queryByRole('button', { name: /Saved/ })).not.toBeInTheDocument();
    // Still dirty, so the button is still the way to try again.
    expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled();
  });

  it('shows the usage profile by its labels, and an unknown id as itself', async () => {
    // The profile stores the onboarding's ids. The page printed them raw, so a
    // French screen read « student » under « Rôles d'identité ».
    profileGet.mockResolvedValue({ userName: 'Tony', identity: ['student', 'pilot'] });
    render(<ProfilePage />);

    const card = await screen.findByRole('region', { name: 'Usage profile' });
    expect(card).toHaveTextContent('1.Student');
    expect(card).not.toHaveTextContent('student');
    // `t` answers a missing key with its path: the id, never that path.
    expect(card).toHaveTextContent('2.pilot');
    expect(card).not.toHaveTextContent('onboarding.identity');
  });

  it('confirms a save that really landed', async () => {
    profileGet.mockResolvedValue({ userName: 'Tony' });
    profileSave.mockResolvedValue(true);
    const user = userEvent.setup();
    render(<ProfilePage />);
    await waitFor(() => expect(screen.getByDisplayValue('Tony')).toBeInTheDocument());

    await user.type(screen.getByDisplayValue('Tony'), 'x');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(profileSave).toHaveBeenCalledWith({
      userName: 'Tonyx', ai: { name: 'Mnemosyne' },
    }));
    expect(screen.queryByTestId('profile-save-error')).not.toBeInTheDocument();
  });

  /**
   * 2026-11-14, profile-unsaved-lost: a name typed here, then a click in the
   * rail, and the name was gone without a word. The page declared nothing to
   * the Settings container, and Enter in a field did nothing.
   */
  describe('a typed name is not lost', () => {
    const renderGuarded = () => {
      const guards = createLeaveGuardRegistry();
      render(
        <SettingsLeaveGuardContext.Provider value={guards.registry}>
          <ProfilePage />
        </SettingsLeaveGuardContext.Provider>,
      );
      return guards;
    };

    it('declares the typed name to the Settings container, whose save writes it', async () => {
      profileGet.mockResolvedValue({ userName: 'Tony' });
      profileSave.mockResolvedValue(true);
      const user = userEvent.setup();
      const guards = renderGuarded();
      await waitFor(() => expect(screen.getByDisplayValue('Tony')).toBeInTheDocument());
      expect(guards.current()?.dirty).toBe(false);

      await user.type(screen.getByDisplayValue('Tony'), 'x');
      await waitFor(() => expect(guards.current()?.dirty).toBe(true));

      let landed: boolean | undefined;
      await act(async () => { landed = await guards.current()?.save(); });
      expect(landed).toBe(true);
      expect(profileSave).toHaveBeenCalledWith({ userName: 'Tonyx', ai: { name: 'Mnemosyne' } });
    });

    it('keeps the person on the page when the write is refused', async () => {
      profileGet.mockResolvedValue({ userName: 'Tony' });
      profileSave.mockRejectedValue(new Error('EACCES'));
      const user = userEvent.setup();
      const guards = renderGuarded();
      await waitFor(() => expect(screen.getByDisplayValue('Tony')).toBeInTheDocument());
      await user.type(screen.getByDisplayValue('Tony'), 'x');

      let landed: boolean | undefined;
      await act(async () => { landed = await guards.current()?.save(); });
      expect(landed).toBe(false);
      expect(screen.getByTestId('profile-save-error')).toHaveTextContent('EACCES');
    });

    it('saves on Enter in a name field', async () => {
      profileGet.mockResolvedValue({ userName: 'Tony' });
      profileSave.mockResolvedValue(true);
      const user = userEvent.setup();
      render(<ProfilePage />);
      await waitFor(() => expect(screen.getByDisplayValue('Tony')).toBeInTheDocument());

      await user.type(screen.getByDisplayValue('Tony'), 'x{Enter}');

      await waitFor(() => expect(profileSave).toHaveBeenCalledWith({ userName: 'Tonyx', ai: { name: 'Mnemosyne' } }));
    });

    /**
     * Second pass, 2026-11-14: the answer of profile.save cleared « unsaved »
     * whatever the field held by then. A letter typed while the write was on
     * its way was declared saved, the button said « Saved », and the leave
     * guard let the person go without it.
     */
    it('keeps the letters typed during the save unsaved, and the guard asking', async () => {
      profileGet.mockResolvedValue({ userName: 'To' });
      let land: ((ok: boolean) => void) | null = null;
      profileSave.mockImplementation(() => new Promise<boolean>(res => { land = res; }));
      const user = userEvent.setup();
      const guards = renderGuarded();
      const field = await screen.findByDisplayValue('To');

      await user.type(field, 'n{Enter}');
      await waitFor(() => expect(profileSave).toHaveBeenCalledWith({ userName: 'Ton', ai: { name: 'Mnemosyne' } }));
      // The write of « Ton » is on its way; the last letter comes now.
      await user.type(field, 'y');
      await act(async () => { land?.(true); });

      expect(field).toHaveValue('Tony');
      expect(screen.queryByRole('button', { name: /Saved/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled();
      expect(guards.current()?.dirty).toBe(true);
    });

    it('says « Saved » and lets the person go when the field still holds what was written', async () => {
      profileGet.mockResolvedValue({ userName: 'To' });
      profileSave.mockResolvedValue(true);
      const user = userEvent.setup();
      const guards = renderGuarded();

      await user.type(await screen.findByDisplayValue('To'), 'n{Enter}');

      expect(await screen.findByRole('button', { name: /Saved/ })).toBeDisabled();
      expect(guards.current()?.dirty).toBe(false);
    });

    it('does the same for the assistant\'s name: saved when it still holds what went', async () => {
      profileGet.mockResolvedValue({ userName: 'Tony', ai: { name: 'Iri' } });
      profileSave.mockResolvedValue(true);
      const user = userEvent.setup();
      const guards = renderGuarded();

      await user.type(await screen.findByDisplayValue('Iri'), 'n{Enter}');

      expect(await screen.findByRole('button', { name: /Saved/ })).toBeDisabled();
      expect(profileSave).toHaveBeenCalledWith({ userName: 'Tony', ai: { name: 'Irin' } });
      expect(guards.current()?.dirty).toBe(false);
    });

    it('…and unsaved when a letter of it came during the write', async () => {
      profileGet.mockResolvedValue({ userName: 'Tony', ai: { name: 'Iri' } });
      let land: ((ok: boolean) => void) | null = null;
      profileSave.mockImplementation(() => new Promise<boolean>(res => { land = res; }));
      const user = userEvent.setup();
      const guards = renderGuarded();
      const field = await screen.findByDisplayValue('Iri');

      await user.type(field, 'n{Enter}');
      await waitFor(() => expect(profileSave).toHaveBeenCalledWith({ userName: 'Tony', ai: { name: 'Irin' } }));
      await user.type(field, 'a');
      await act(async () => { land?.(true); });

      expect(field).toHaveValue('Irina');
      expect(screen.queryByRole('button', { name: /Saved/ })).not.toBeInTheDocument();
      expect(guards.current()?.dirty).toBe(true);
    });

    it('answers the leave guard « not saved » when the field changed during its save', async () => {
      // The guard leaves the page on `true`: a save whose answer no longer
      // matches the field must not say it saved what is on screen.
      profileGet.mockResolvedValue({ userName: 'To' });
      let land: ((ok: boolean) => void) | null = null;
      profileSave.mockImplementation(() => new Promise<boolean>(res => { land = res; }));
      const user = userEvent.setup();
      const guards = renderGuarded();
      const field = await screen.findByDisplayValue('To');
      await user.type(field, 'n');

      let landed: boolean | undefined;
      let saving: Promise<boolean> | undefined;
      act(() => { saving = guards.current()?.save(); });
      await user.type(field, 'y');
      await act(async () => { land?.(true); landed = await saving; });

      expect(landed).toBe(false);
      expect(guards.current()?.dirty).toBe(true);
    });
  });

  describe('« tu / vous »', () => {
    it('is not offered in a language without the distinction', async () => {
      profileGet.mockResolvedValue({ userName: 'Tony' });
      render(<ProfilePage />);
      await waitFor(() => expect(screen.getByDisplayValue('Tony')).toBeInTheDocument());
      expect(screen.queryByTestId('profile-address')).not.toBeInTheDocument();
    });

    it('shows the base tone while nothing was chosen, and saves a choice on the click', async () => {
      act(() => setLang('fr'));
      profileGet.mockResolvedValue({ userName: 'Tony' });
      profileSave.mockResolvedValue(true);
      const user = userEvent.setup();
      render(<ProfilePage />);

      const informal = await screen.findByRole('radio', { name: 'Tutoiement' });
      expect(informal).toHaveAttribute('aria-checked', 'true');
      await user.click(screen.getByRole('radio', { name: 'Vouvoiement' }));

      await waitFor(() => expect(profileSave).toHaveBeenCalledWith({ address: 'formal' }));
      expect(currentRegister()).toBe('formal');
      expect(screen.getByRole('radio', { name: 'Vouvoiement' })).toHaveAttribute('aria-checked', 'true');
    });

    it('goes back to what the profile holds when the write is refused', async () => {
      act(() => setLang('fr'));
      profileGet.mockResolvedValue({ userName: 'Tony' });
      profileSave.mockRejectedValue(new Error('EACCES'));
      const user = userEvent.setup();
      render(<ProfilePage />);

      await user.click(await screen.findByRole('radio', { name: 'Vouvoiement' }));

      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('EACCES'));
      expect(currentRegister()).toBeNull();
      expect(screen.getByRole('radio', { name: 'Tutoiement' })).toHaveAttribute('aria-checked', 'true');
    });

    it('russian: the tone shown checked while nothing was chosen still applies on the click', async () => {
      // The ru base mixes ты and вы: « на вы » is shown checked, and clicking it
      // must apply the formal overlay, not be ignored as already chosen.
      act(() => setLang('ru'));
      profileGet.mockResolvedValue({ userName: 'Tony' });
      profileSave.mockResolvedValue(true);
      const user = userEvent.setup();
      render(<ProfilePage />);

      const formal = await screen.findByRole('radio', { name: 'На «вы»' });
      expect(formal).toHaveAttribute('aria-checked', 'true');
      await user.click(formal);

      await waitFor(() => expect(profileSave).toHaveBeenCalledWith({ address: 'formal' }));
      expect(currentRegister()).toBe('formal');
    });

    it('takes the choice back from the profile when this window lost it', async () => {
      act(() => setLang('fr'));
      profileGet.mockResolvedValue({ userName: 'Tony', address: 'formal' });
      render(<ProfilePage />);
      await waitFor(() => expect(currentRegister()).toBe('formal'));
      expect(await screen.findByRole('radio', { name: 'Vouvoiement' })).toHaveAttribute('aria-checked', 'true');
    });
  });

  describe('the onboarding tour button', () => {
    afterEach(() => { window.history.replaceState(null, '', '/'); });

    it('opens the tour from the main window', async () => {
      profileGet.mockResolvedValue({ userName: 'Tony' });
      const heard = vi.fn();
      window.addEventListener(ONBOARDING_TOUR_EVENT, heard);
      try {
        render(<ProfilePage />);
        await userEvent.setup().click(await screen.findByTestId('profile-onboarding-tour'));
        expect(heard).toHaveBeenCalledTimes(1);
      } finally {
        window.removeEventListener(ONBOARDING_TOUR_EVENT, heard);
      }
    });

    it('says where it works on a second screen, where no window listens for the tour', async () => {
      window.history.replaceState(null, '', '/?display=1');
      profileGet.mockResolvedValue({ userName: 'Tony' });
      render(<ProfilePage />);
      expect(await screen.findByTestId('profile-onboarding-tour-main-only')).toHaveTextContent(/main screen/i);
      expect(screen.queryByTestId('profile-onboarding-tour')).not.toBeInTheDocument();
    });
  });
});
