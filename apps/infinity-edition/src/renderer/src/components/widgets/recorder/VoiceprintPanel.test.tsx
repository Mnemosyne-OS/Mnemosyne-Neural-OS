// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceprintPanel.test — what the screen is allowed to claim.
 *
 * The panel's job is to be honest about a measurement: it shows the floor it
 * measured, it names WHICH calibration gap is in the way, and it never asks
 * for a code to delete something.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import VoiceprintPanel from './VoiceprintPanel';

const SESSION_WITH_MIC = {
  id: 'abc123',
  startedAt: '2026-09-16T10:30:00.000Z',
  endedAt: '2026-09-16T10:31:00.000Z',
  systemAudio: false,
  tracks: { me: { file: 'me.wav', bytes: 1_000_044, durationMs: 60_000 } },
  dir: '/recordings/abc123',
  label: 'Standup',
} as unknown as RecordingSession;

const IMPORTED_ONLY = {
  ...SESSION_WITH_MIC,
  id: 'imported',
  tracks: { solo: { file: 'audio.wav', bytes: 500_044, durationMs: 60_000 } },
} as unknown as RecordingSession;

const NOT_CALIBRATED: VoiceCalibration = {
  measured: false, gap: 'too-few-samples', floor: null,
  worstAgreement: null, samples: 1, days: 1,
};

function status(over: Partial<VoiceprintStatus> = {}): VoiceprintStatus {
  return {
    samples: [], nearMisses: [], calibration: NOT_CALIBRATED,
    guardActive: false, recoveryLeft: 0, modelReady: true,
    modelBytes: 26_535_549, download: null,
    ...over,
  };
}

function show(data: VoiceprintStatus, sessions: RecordingSession[] = [SESSION_WITH_MIC]) {
  window.mnemo.voiceprint.status = vi.fn().mockResolvedValue({ success: true, data });
  return render(<VoiceprintPanel sessions={sessions} />);
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(cleanup);

describe('what it says about the measurement', () => {
  it('names the gap as "not enough samples" when that is the gap', async () => {
    show(status());
    await screen.findByTestId('voiceprint-calibration');
    expect(screen.getByText(/samples missing: 1 out of 3/i)).toBeTruthy();
    // 🚨 And it says the consequence, which is the part people need: until it
    // is measured, no line is labelled at all.
    // The line carries ONE fact. It used to add that nothing was labelled,
    // which is true, unrelated, and meaningless to the person reading.
    expect(screen.queryByText(/labelled/i)).toBeNull();
  });

  it('names the ONE-DAY gap differently — it is a different thing to do', async () => {
    // 🚨 "Record more" and "come back another day" must never be one sentence:
    // somebody with three samples from one afternoon would keep recording a
    // fourth in the same afternoon forever.
    show(status({
      calibration: {
        measured: false, gap: 'one-day-only', floor: null,
        worstAgreement: 0.97, samples: 3, days: 1,
      },
    }));
    await screen.findByTestId('voiceprint-calibration');
    expect(screen.getByText(/same day/i)).toBeTruthy();
    expect(screen.queryByText(/of 3 samples/i)).toBeNull();
  });

  it('shows the floor it measured, as a number', async () => {
    // 🎭 A threshold nobody can see is a threshold nobody can argue with, and
    // this one was measured on this person rather than shipped from a bench.
    show(status({
      calibration: {
        measured: true, gap: null, floor: 0.62, worstAgreement: 0.71, samples: 4, days: 3,
      },
    }));
    await screen.findByTestId('voiceprint-calibration');
    expect(screen.getByText(/0\.62/)).toBeTruthy();
    expect(screen.getByText(/4 samples over 3 days/i)).toBeTruthy();
  });
});

describe('adding a voice', () => {
  it('says there is nothing to enrol from, rather than greying a button', async () => {
    // 🎭 An imported file is not the owner by construction, so it is not
    // offered — and nothing is WRONG here, so nothing looks broken.
    show(status(), [IMPORTED_ONLY]);
    expect(await screen.findByText(/no microphone recording yet/i)).toBeTruthy();
    expect(screen.queryByTestId('voiceprint-enrol')).toBeNull();
  });

  it('offers the microphone recordings and enrols from the one picked', async () => {
    const enrol = vi.fn().mockResolvedValue({ success: true, data: { sample: {} } });
    window.mnemo.voiceprint.enrolFromSession = enrol;
    show(status(), [SESSION_WITH_MIC, IMPORTED_ONLY]);
    const select = await screen.findByLabelText(/pick a recording/i);
    // Only the one with a microphone track.
    expect(select.querySelectorAll('option')).toHaveLength(2); // placeholder + one
    fireEvent.change(select, { target: { value: 'abc123' } });
    fireEvent.click(screen.getByTestId('voiceprint-enrol'));
    await waitFor(() => expect(enrol).toHaveBeenCalled());
    expect(enrol.mock.calls[0]![0]).toMatchObject({ sessionId: 'abc123' });
  });

  it('never offers a music take, even one whose manifest names a microphone track (doc 249 §6)', async () => {
    // The panel lists the recordings itself when it is given none. A take
    // holds the computer's sound: nobody's voice is enrolled from it.
    window.mnemo.voiceprint.status = vi.fn().mockResolvedValue({ success: true, data: status() });
    window.mnemo.recorder.list = vi.fn().mockResolvedValue({ success: true, data: { sessions: [
      SESSION_WITH_MIC,
      { ...SESSION_WITH_MIC, id: 'take01', kind: 'music', label: 'A take' },
    ], active: null } });
    render(<VoiceprintPanel />);
    const select = await screen.findByLabelText(/pick a recording/i);
    await waitFor(() => expect(select.querySelectorAll('option')).toHaveLength(2)); // placeholder + the conversation
    expect([...select.querySelectorAll('option')].map((o) => o.value)).not.toContain('take01');
  });

  it('cannot enrol before the fingerprint model is installed', async () => {
    show(status({ modelReady: false }));
    await screen.findByTestId('voiceprint-install');
    expect(screen.getByTestId('voiceprint-enrol').hasAttribute('disabled')).toBe(true);
  });
});

describe('the model, as a state rather than a paragraph', () => {
  it('offers to install it, and says nothing else', async () => {
    show(status({ modelReady: false }));
    expect(await screen.findByTestId('voiceprint-install')).toBeTruthy();
    expect(screen.queryByTestId('voiceprint-pause')).toBeNull();
    expect(screen.queryByTestId('voiceprint-bar')).toBeNull();
  });

  it('shows how far it got, and offers to stop', async () => {
    show(status({ modelReady: false, download: { have: 12_000_000, total: 26_535_549 } }));
    expect(await screen.findByTestId('voiceprint-pause')).toBeTruthy();
    expect(screen.getByTestId('voiceprint-bar').style.width).toBe('45%');
    // The install button is gone while it runs: pressing it again would be a
    // second download into the same file.
    expect(screen.queryByTestId('voiceprint-install')).toBeNull();
  });

  it('offers to RESUME once it stopped, because the bytes are still there', async () => {
    // 🚨 A pause is not a failure. The partial file is what makes this true,
    // and the word on the button has to say so.
    show(status({
      modelReady: false,
      download: { have: 12_000_000, total: 26_535_549, stoppedAt: Date.now() },
    }));
    const btn = await screen.findByTestId('voiceprint-install');
    expect(btn.textContent).toMatch(/resume/i);
    expect(screen.queryByTestId('voiceprint-pause')).toBeNull();
  });

  it('draws NO bar when the size was never learned', async () => {
    // 🎭 A bar is a very convincing way of showing a number nobody measured.
    show(status({ modelReady: false, download: { have: 5_000_000, total: 0 } }));
    await screen.findByTestId('voiceprint-pause');
    expect(screen.queryByTestId('voiceprint-bar')).toBeNull();
  });

  it('lets the model be deleted once it is installed, after asking', async () => {
    const del = vi.fn().mockResolvedValue({ success: true, data: { ready: false } });
    window.mnemo.voiceprint.deleteModel = del;
    show(status({ modelReady: true }));
    fireEvent.click(await screen.findByTestId('voiceprint-delete-model'));
    expect(del).not.toHaveBeenCalled();          // asked, not done
    // 🚨 The confirm says something ELSE than the button that opened it:
    // two "Delete" side by side leave the person guessing.
    fireEvent.click(screen.getByText(/^yes, delete$/i));
    await waitFor(() => expect(del).toHaveBeenCalled());
  });
});

describe('the second factor', () => {
  it('asks for nothing at all while it is off', async () => {
    show(status());
    await screen.findByTestId('voiceprint-guard');
    expect(screen.queryByLabelText(/^code$/i)).toBeNull();
  });

  it('asks for nothing until a gesture needs it', async () => {
    // 🚨 The field used to stand at the top of the panel, above everything,
    // with the count of recovery codes beside it: six digits nobody had been
    // asked for, and an answer to a question nobody had asked. Field report:
    // « les codes de secours pourquoi c'est en haut ? et pourquoi visible si
    // j'ai pas besoin ».
    show(status({ guardActive: true, recoveryLeft: 7 }));
    await screen.findByTestId('voiceprint-guard');
    expect(screen.queryByTestId('voiceprint-code-prompt')).toBeNull();
    expect(screen.queryByText(/recovery codes left/i)).toBeNull();
  });

  it('asks for the code when the guard is turned OFF', async () => {
    // 🚨 « désactiver doit demander le 2FA ». It used to send whatever was in
    // the field at the top, which was nothing, and main answered
    // CODE_REQUIRED — a button that looked broken.
    const disable = vi.fn().mockResolvedValue({ success: true, data: { active: false } });
    window.mnemo.voiceprint.guardDisable = disable;
    show(status({ guardActive: true, recoveryLeft: 7 }));
    fireEvent.click(await screen.findByTestId('voiceprint-guard-off'));

    const prompt = await screen.findByTestId('voiceprint-code-prompt');
    expect(prompt.textContent).toMatch(/six-digit code/i);
    expect(disable).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('voiceprint-code-input'), { target: { value: '123456' } });
    fireEvent.click(screen.getByTestId('voiceprint-code-go'));
    await waitFor(() => expect(disable).toHaveBeenCalledWith('123456'));
  });

  it('keeps the recovery codes behind a door somebody has to open', async () => {
    // ⚖️ « faut que ce soit un truc à part, pas posé comme ça. »
    show(status({ guardActive: true, recoveryLeft: 7 }));
    fireEvent.click(await screen.findByTestId('voiceprint-guard-off'));
    expect(screen.queryByText(/recovery codes left: 7/i)).toBeNull();

    fireEvent.click(screen.getByTestId('voiceprint-no-phone'));
    expect(screen.getByText(/recovery codes left: 7/i)).toBeTruthy();
    // And it says what using one costs.
    expect(screen.getByTestId('voiceprint-code-prompt').textContent).toMatch(/works once/i);
  });

  it('runs a gesture straight away when the guard is off', async () => {
    const disable = vi.fn().mockResolvedValue({ success: true });
    window.mnemo.voiceprint.guardDisable = disable;
    show(status({ guardActive: false }));
    await screen.findByTestId('voiceprint-guard');
    // Nothing to ask for: there is no second factor to prove.
    expect(screen.queryByTestId('voiceprint-guard-off')).toBeNull();
  });

  it('shows the recovery codes while setting up, and says they come once', async () => {
    window.mnemo.voiceprint.guardSetup = vi.fn().mockResolvedValue({
      success: true, data: { secret: 'JBSWY3DP', uri: 'otpauth://x', recoveryCodes: ['ABCD-1234', 'EFGH-5678'] },
    });
    show(status());
    fireEvent.click(await screen.findByTestId('voiceprint-guard-on'));
    const codes = await screen.findByTestId('voiceprint-recovery');
    expect(codes.textContent).toContain('ABCD-1234');
    expect(codes.textContent).toContain('EFGH-5678');
    expect(screen.getByText(/will not show them again/i)).toBeTruthy();
    // 🚨 The shared secret is typed in by hand. The CSP allows an external
    // image host for QR codes, and rendering this one through it would publish
    // the secret to a third party.
    expect(screen.getByText('JBSWY3DP')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });

  it('never asks for a code to REMOVE a sample, even with the guard on', async () => {
    // 🚨 The anti-lockout rule, visible at the screen: deleting grants nothing
    // and it is the way back from a lost phone.
    const remove = vi.fn().mockResolvedValue({ success: true, data: { removed: true } });
    window.mnemo.voiceprint.removeSample = remove;
    show(status({
      guardActive: true,
      samples: [{
        id: 's1', addedAt: '2026-09-01T10:00:00.000Z', label: 'quiet room',
        durationMs: 30_000, source: 'enrolled',
      }],
    }));
    const list = await screen.findByTestId('voiceprint-samples');
    fireEvent.click(list.querySelector('button')!);
    await waitFor(() => expect(remove).toHaveBeenCalledWith('s1'));
    // One argument, and it is the id: there is nowhere for a code to go.
    expect(remove.mock.calls[0]).toHaveLength(1);
  });

  it('promises out loud that deleting never asks', async () => {
    show(status({
      guardActive: true,
      samples: [{
        id: 's1', addedAt: '2026-09-01T10:00:00.000Z', label: '',
        durationMs: 30_000, source: 'enrolled',
      }],
    }));
    expect(await screen.findByText(/never asks for it/i)).toBeTruthy();
  });
});

describe('the voices that almost passed', () => {
  const NEAR = {
    id: 'n1', seenAt: '2026-09-16T10:00:00.000Z', score: 0.55,
    durationMs: 4_000, sessionId: 'abc123', text: 'je crois que oui',
  };

  it('shows what was said, so the moment can be recognised', async () => {
    show(status({ nearMisses: [NEAR] }));
    const list = await screen.findByTestId('voiceprint-near');
    expect(list.textContent).toContain('je crois que oui');
    expect(list.textContent).toContain('0.55');
  });

  it('turns one into part of the voice only when a human says so', async () => {
    const promote = vi.fn().mockResolvedValue({ success: true, data: { sample: {} } });
    window.mnemo.voiceprint.promote = promote;
    show(status({ nearMisses: [NEAR] }));
    const list = await screen.findByTestId('voiceprint-near');
    fireEvent.click(screen.getByText(/that was me/i));
    await waitFor(() => expect(promote).toHaveBeenCalled());
    expect(promote.mock.calls[0]![0]).toMatchObject({ id: 'n1' });
    expect(list).toBeTruthy();
  });
});

describe('when it cannot read the enrolment', () => {
  it('says so instead of drawing an empty one', async () => {
    // 🎭 Rule 11. An empty panel would read as "nobody is enrolled", which is
    // a different fact from "this could not be read".
    window.mnemo.voiceprint.status = vi.fn().mockResolvedValue({ success: false, error: 'EACCES' });
    render(<VoiceprintPanel sessions={[]} />);
    const line = await screen.findByTestId('voiceprint-error');
    expect(line.textContent).toContain('EACCES');
    expect(screen.queryByTestId('voiceprint-calibration')).toBeNull();
  });
});

describe('which of the three voice screens this is', () => {
  it('says it is not the cloned voice, and names where that one lives', async () => {
    // Three screens in this app are named after a voice: this one learns to
    // RECOGNISE the owner, Settings › Voice takes a reference clip so the app
    // can SPEAK with their voice, and the speaker verification reads that same
    // clip. All three record you. Field report: « ça crée je sais pas quoi ».
    show(status());
    const line = await screen.findByText(/not a password/i);
    // It says what THIS screen does, and where the other one is. The earlier
    // version said what it was not, which is the shape Tony reads twice.
    expect(line.textContent).toMatch(/recognise the voice/i);
    expect(line.textContent).toMatch(/Speaking with that voice/);
    // The panel lives in Settings › Voice now: it names the tab next door,
    // never « go to Settings » from inside Settings.
    expect(line.textContent).toMatch(/Read aloud tab/);
    expect(line.textContent).not.toMatch(/settings/i);
  });
});

describe('calibrating, which is what people came here to do', () => {
  it('opens a dialog with something to read', async () => {
    // « je veux pas récupérer un enregistrement, je veux calibrer ma voix,
    // alors une modale apparaît, bouton record et le texte dans la langue ».
    show(status());
    fireEvent.click(await screen.findByTestId('voiceprint-calibrate'));
    const dialog = await screen.findByTestId('calibrate-dialog', {}, { timeout: 5000 });
    expect(dialog.textContent).toMatch(/read the text aloud/i);
  });

  it('asks for the code BEFORE the reading, never after it', async () => {
    // 🚨 The alternative is reading four sentences out loud for thirty seconds
    // and then being told a code was needed.
    show(status({ guardActive: true, recoveryLeft: 5 }));
    fireEvent.click(await screen.findByTestId('voiceprint-calibrate'));
    expect(await screen.findByTestId('voiceprint-code-prompt')).toBeTruthy();
    expect(screen.queryByTestId('calibrate-dialog')).toBeNull();

    fireEvent.change(screen.getByTestId('voiceprint-code-input'), { target: { value: '424242' } });
    fireEvent.click(screen.getByTestId('voiceprint-code-go'));
    await screen.findByTestId('calibrate-dialog', {}, { timeout: 5000 });
  });

  it('still offers the older way, out of a recording', async () => {
    show(status());
    expect(await screen.findByText(/from an existing recording/i)).toBeTruthy();
  });
});

describe('the way out of the code setup', () => {
  async function openSetup() {
    window.mnemo.voiceprint.guardSetup = vi.fn().mockResolvedValue({
      success: true,
      data: { secret: 'JBSWY3DP', uri: 'otpauth://totp/x', recoveryCodes: ['ABCD-1234'] },
    });
    show(status({ guardActive: false }));
    fireEvent.click(await screen.findByTestId('voiceprint-guard-on'));
    return screen.findByTestId('voiceprint-recovery');
  }

  it('offers one, and it closes the setup', async () => {
    // 🚨 The screen had none. Once the setup was open it held the panel, and
    // the only readings left were "type a code" or "close the window".
    // Field report: « et là je vais comment pour annuler ? »
    await openSetup();
    fireEvent.click(screen.getByTestId('voiceprint-guard-cancel'));
    await waitFor(() => expect(screen.queryByTestId('voiceprint-recovery')).toBeNull());
    // And Turn on is offered again, so the way back in is the way in.
    expect(screen.getByTestId('voiceprint-guard-on')).toBeTruthy();
  });

  it('arms nothing on the way out', async () => {
    const confirm = vi.fn();
    window.mnemo.voiceprint.guardConfirm = confirm;
    await openSetup();
    fireEvent.click(screen.getByTestId('voiceprint-guard-cancel'));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('shows a QR code built from the otpauth URI', async () => {
    // « faut le QR code voyons, personne rentre à la main ». The panel printed
    // a 32-character base32 secret and asked people to type it into a phone.
    await openSetup();
    const qr = screen.getByTestId('voiceprint-qr');
    expect(qr.querySelectorAll('rect').length).toBeGreaterThan(10);
    // 🚨 Drawn here. The secret never goes to a QR service.
    expect(qr.outerHTML).not.toMatch(/https?:/);
    // And the key stays on screen, because a phone that cannot scan is a
    // phone somebody still has to set up.
    expect(screen.getByText('JBSWY3DP')).toBeTruthy();
  });

  it('says where the six digits come from', async () => {
    // The field was six empty boxes under a wall of codes, with nothing
    // saying what to put in them.
    await openSetup();
    expect(screen.getByText(/six-digit code shown by the authenticator app/i)).toBeTruthy();
  });

  it('says what to do when the phone cannot scan the code', async () => {
    await openSetup();
    expect(screen.getByText(/type this key in by hand/i)).toBeTruthy();
  });
});

describe('the page it is read on', () => {
  it('scrolls, and leaves the way back above it', async () => {
    // Six cards tall with samples and a QR code, in a window 380 px wide. It
    // ran off the bottom: the QR was cut in half and the Confirm button under
    // it did not exist. ⚠️ Read off the style — jsdom lays nothing out.
    show(status());
    const page = await screen.findByTestId('voiceprint-scroll');
    expect(page.style.overflowY).toBe('auto');
    expect(page.style.minHeight).toBe('0px');
    expect(page.style.flex).toContain('1');
    // 🚨 And the panel itself is bounded. `flex: 1` inside a box with no
    // height is a box that grows instead of scrolling, which is what it did.
    const root = page.parentElement!;
    expect(root.style.height).toBe('100%');
    expect(root.style.minHeight).toBe('0px');
    // The back arrow is a sibling of the scroll region, never inside it.
    expect(page.querySelector('[aria-label]')?.getAttribute('aria-label')).not.toMatch(/back/i);
  });
});

describe('every line on this screen is a sentence somebody wrote', () => {
  it('never renders a translation key', async () => {
    // 🪤 The cheap way to ship `voiceprint.nothingLabelled` on screen is to
    // delete the key and leave the render. This panel has thirty strings and
    // the person reading is the only one who would notice.
    show(status({
      calibration: { measured: true, gap: null, floor: 0.62, worstAgreement: 0.7, samples: 4, days: 3 },
      samples: [{ id: 's1', addedAt: '2026-09-16T10:00:00.000Z', label: '', source: 'recorded' }],
      nearMisses: [{ id: 'n1', seenAt: '2026-09-16T11:00:00.000Z', score: 0.55, text: 'bonjour' }],
      guardActive: true, recoveryLeft: 8,
    } as unknown as Partial<VoiceprintStatus>));
    const panel = await screen.findByTestId('voiceprint-calibration');
    const root = panel.parentElement!;
    expect(root.textContent).not.toMatch(/voiceprint\./);
    expect(root.textContent).not.toMatch(/recorder\./);
  });
});

describe('mounted in Settings › Voice — the same enrolment, not a second one', () => {
  // Field report 2026-09-23: Settings ran its own enrolment and the recorder
  // another, "link it so I don't do it 10 times in 10 places". Since
  // 2026-10-23 Settings › Voice › My voice is the panel's one home, mounted
  // with no props: it lists the recordings itself, and the settings card
  // carries the title (no title row, no back arrow).
  it('lists the recordings itself when none are handed to it, and draws no back arrow', async () => {
    window.mnemo.voiceprint.status = vi.fn().mockResolvedValue({ success: true, data: status() });
    window.mnemo.recorder.list = vi.fn().mockResolvedValue({
      success: true,
      data: { sessions: [SESSION_WITH_MIC, IMPORTED_ONLY], active: null, transcribing: null, readiness: null },
    });
    render(<VoiceprintPanel />);
    const select = await screen.findByLabelText(/pick a recording/i);
    await waitFor(() => expect(select.querySelectorAll('option')).toHaveLength(2));
    expect(screen.queryByLabelText(/back/i)).toBeNull();
  });

  it('does not ask main when a list is handed to it', async () => {
    const list = vi.fn();
    window.mnemo.recorder.list = list;
    show(status());
    await screen.findByLabelText(/pick a recording/i);
    expect(list).not.toHaveBeenCalled();
  });
});
