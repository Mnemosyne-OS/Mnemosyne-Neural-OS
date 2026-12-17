// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FeedbackNudge.test.tsx — the wiring, not the model.
 *
 * feedbackNudgeModel.test.ts already holds WHEN it may appear. What is exercised
 * here is what the component does with a real press: which payload it sends,
 * what it says about each outcome, and that it never comes back afterwards.
 * The pieces were right in an earlier pass and nobody had pressed the button.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import FeedbackNudge from './FeedbackNudge';
import { DISCORD_URL, GITHUB_URL, BOTTOM_PX } from './feedbackNudgeModel';
import {
  NUDGE_RETIRED_KEY, NUDGE_FIRST_SEEN_KEY, NUDGE_LAUNCHES_KEY, MIN_LAUNCHES, MIN_AGE_MS,
} from './feedbackNudgeModel';
import { LICENSE_STATUS_KEY } from '../widgets/wallet/walletShared';
import { setDevMode, setDevFlag, DEV_FLAG_FEEDBACK_NUDGE } from '../../lib/devMode';

const CONSENT_LABEL = 'You may quote this on the website';

/** Put the install past both conditions: enough launches, and old enough. */
function makeEligible(): void {
  localStorage.setItem(NUDGE_FIRST_SEEN_KEY, new Date(Date.now() - MIN_AGE_MS - 1000).toISOString());
  // The component's own mount counts one, so seed one short of the threshold.
  localStorage.setItem(NUDGE_LAUNCHES_KEY, String(MIN_LAUNCHES - 1));
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: true, data: { status: 'sent' } });
  window.mnemo.openExternal = vi.fn().mockResolvedValue(undefined);
});

describe('FeedbackNudge — when it is on screen', () => {
  it('shows for someone who has been using it a while', () => {
    makeEligible();
    render(<FeedbackNudge />);
    expect(screen.getByTestId('feedback-nudge')).toBeTruthy();
  });

  it('stands clear of the two things that already live in that corner', () => {
    // ⚠️ `CanvasViewControls` is a 34 px row at bottom 16 with a HIGHER z-index,
    // and the shell toasts are ~85 px tall at bottom 24. In the corner this
    // panel was under both, which is the defect ShellCardStack exists to end.
    makeEligible();
    render(<FeedbackNudge />);
    const panel = screen.getByTestId('feedback-nudge');
    expect(panel.style.right).toBe('16px');
    expect(Number.parseInt(panel.style.bottom, 10)).toBeGreaterThanOrEqual(110);
    expect(BOTTOM_PX).toBeGreaterThanOrEqual(110);
  });

  it('stays away on a fresh install', () => {
    render(<FeedbackNudge />);
    expect(screen.queryByTestId('feedback-nudge')).toBeNull();
  });

  it('stays away from a licence holder, and retires without ever showing', () => {
    makeEligible();
    localStorage.setItem(LICENSE_STATUS_KEY, 'active');
    render(<FeedbackNudge />);
    expect(screen.queryByTestId('feedback-nudge')).toBeNull();
    // Retired even though nothing was shown: the verdict can go quiet later, and
    // the ask must not come back for someone who paid.
    expect(localStorage.getItem(NUDGE_RETIRED_KEY)).toBe('1');
  });

  it('closing it is final', () => {
    makeEligible();
    const { rerender } = render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('Close'));
    expect(screen.queryByTestId('feedback-nudge')).toBeNull();
    expect(localStorage.getItem(NUDGE_RETIRED_KEY)).toBe('1');
    rerender(<FeedbackNudge />);
    expect(screen.queryByTestId('feedback-nudge')).toBeNull();
  });
});

describe('FeedbackNudge — the dev preview', () => {
  /** Dev mode ON and the flag ON, which is what the Developer page sets. */
  function preview(): void {
    setDevMode(true);
    setDevFlag(DEV_FLAG_FEEDBACK_NUDGE, true);
  }

  it('shows the panel on a machine that fails every condition', () => {
    // No launches, no age, and a retirement already on disk: the three reasons
    // no developer can ever see this panel.
    localStorage.setItem(NUDGE_RETIRED_KEY, '1');
    preview();
    render(<FeedbackNudge />);
    expect(screen.getByTestId('feedback-nudge')).toBeTruthy();
  });

  it('shows it even to a licence holder, and writes nothing', () => {
    localStorage.setItem(LICENSE_STATUS_KEY, 'active');
    preview();
    render(<FeedbackNudge />);
    expect(screen.getByTestId('feedback-nudge')).toBeTruthy();
    expect(localStorage.getItem(NUDGE_RETIRED_KEY)).toBeNull();
  });

  it('still closes when the human closes it', () => {
    // 🚨 The trap the beta quest HUD paid for: the flag overrides what
    // localStorage REMEMBERS, never what the human just did. A panel that
    // cannot be dismissed while being previewed is worse than not seeing it.
    preview();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('Close'));
    expect(screen.queryByTestId('feedback-nudge')).toBeNull();
  });

  it('does not persist that close, so the toggle brings it back', () => {
    preview();
    const { unmount } = render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('Close'));
    expect(localStorage.getItem(NUDGE_RETIRED_KEY)).toBeNull();
    unmount();
    render(<FeedbackNudge />);
    expect(screen.getByTestId('feedback-nudge')).toBeTruthy();
  });

  it('sends for real, and still writes no retirement', async () => {
    // The message really goes out. The retirement it would have earned is
    // exactly what the toggle exists to replay.
    preview();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('5 out of 5'));
    fireEvent.click(screen.getByText('Send'));
    await screen.findByText('Your message arrived.');
    expect(window.mnemo.feedback.submit).toHaveBeenCalled();
    expect(localStorage.getItem(NUDGE_RETIRED_KEY)).toBeNull();
  });

  it('does nothing while dev mode itself is off', () => {
    // The flag is a dev-mode affordance, not a second way in.
    setDevMode(false);
    setDevFlag(DEV_FLAG_FEEDBACK_NUDGE, true);
    render(<FeedbackNudge />);
    expect(screen.queryByTestId('feedback-nudge')).toBeNull();
  });
});

describe('FeedbackNudge — what a press actually sends', () => {
  it('asks for words only once a rating exists', () => {
    makeEligible();
    render(<FeedbackNudge />);
    expect(screen.queryByPlaceholderText(/What you like/)).toBeNull();
    fireEvent.click(screen.getByLabelText('4 out of 5'));
    expect(screen.getByPlaceholderText(/What you like/)).toBeTruthy();
  });

  it('sends the rating, the words, and the consent as given', async () => {
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('5 out of 5'));
    fireEvent.change(screen.getByPlaceholderText(/What you like/), { target: { value: 'the canvas' } });
    fireEvent.click(screen.getByLabelText(CONSENT_LABEL));
    fireEvent.click(screen.getByText('Send'));

    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalled());
    expect(window.mnemo.feedback.submit).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'praise', message: 'the canvas', stars: 5, consentPublic: true,
    }));
  });

  it('never asks to be answered unless the box was ticked (doc 101 §14)', async () => {
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('5 out of 5'));
    fireEvent.click(screen.getByText('Send'));
    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalled());
    expect(window.mnemo.feedback.submit).toHaveBeenCalledWith(expect.objectContaining({ replyOk: false }));
  });

  it('asks to be answered when the reply box is ticked, and the quote box stays its own answer', async () => {
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('5 out of 5'));
    fireEvent.change(screen.getByPlaceholderText(/What you like/), { target: { value: 'slow' } });
    fireEvent.click(screen.getByLabelText('The founder may reply to me in the app'));
    fireEvent.click(screen.getByText('Send'));
    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalled());
    expect(window.mnemo.feedback.submit).toHaveBeenCalledWith(expect.objectContaining({
      replyOk: true, consentPublic: false,
    }));
  });

  it('sends consent as false when the box was never ticked', async () => {
    // ⚠️ The failure that would matter in the real world: quoting someone on the
    // website who never agreed to it.
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('5 out of 5'));
    fireEvent.change(screen.getByPlaceholderText(/What you like/), { target: { value: 'nice' } });
    fireEvent.click(screen.getByText('Send'));

    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalled());
    expect(window.mnemo.feedback.submit).toHaveBeenCalledWith(expect.objectContaining({
      consentPublic: false,
    }));
  });

  it('refuses to send nothing at all', () => {
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByText('Send'));
    expect(window.mnemo.feedback.submit).not.toHaveBeenCalled();
  });

  it('accepts a rating with no words', async () => {
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('3 out of 5'));
    fireEvent.click(screen.getByText('Send'));
    await waitFor(() => expect(window.mnemo.feedback.submit).toHaveBeenCalled());
    expect(window.mnemo.feedback.submit).toHaveBeenCalledWith(expect.objectContaining({
      stars: 3, message: '',
    }));
  });
});

describe('FeedbackNudge — what it says happened', () => {
  it('thanks, and says the message arrived', async () => {
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('5 out of 5'));
    fireEvent.click(screen.getByText('Send'));
    expect(await screen.findByText('Your message arrived.')).toBeTruthy();
  });

  it('writes the retirement the moment the send lands, not when the thank-you ends', async () => {
    // 🚨 The flag used to be written by the 5 s celebration timer, and the
    // cleanup cancels that timer on unmount. A reload inside those five seconds
    // lost the retirement, and the next launch asked again someone who had
    // already answered.
    makeEligible();
    const { unmount } = render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('5 out of 5'));
    fireEvent.click(screen.getByText('Send'));
    await screen.findByText('Your message arrived.');

    unmount();
    expect(localStorage.getItem(NUDGE_RETIRED_KEY)).toBe('1');
  });

  it('does not claim a queued message arrived', async () => {
    // A message still on disk has reached nobody, and a thank-you that says
    // otherwise is a lie with a celebration around it.
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: true, data: { status: 'queued' } });
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('5 out of 5'));
    fireEvent.click(screen.getByText('Send'));
    expect(await screen.findByText(/It will go out as soon as it can/)).toBeTruthy();
    expect(screen.queryByText('Your message arrived.')).toBeNull();
  });

  it('keeps the panel open on a failure, so nothing is lost', async () => {
    window.mnemo.feedback.submit = vi.fn().mockResolvedValue({ success: false, error: 'bad_signature' });
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('5 out of 5'));
    fireEvent.change(screen.getByPlaceholderText(/What you like/), { target: { value: 'keep me' } });
    fireEvent.click(screen.getByText('Send'));

    expect(await screen.findByText(/bad_signature/)).toBeTruthy();
    // Still on the form, still retriable, and NOT retired.
    expect(screen.getByText('Send')).toBeTruthy();
    expect(localStorage.getItem(NUDGE_RETIRED_KEY)).toBeNull();
  });

  it('survives a bridge that throws rather than resolving', async () => {
    window.mnemo.feedback.submit = vi.fn().mockRejectedValue(new Error('bridge dead'));
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('5 out of 5'));
    fireEvent.click(screen.getByText('Send'));
    expect(await screen.findByText(/bridge dead/)).toBeTruthy();
  });
});

describe('FeedbackNudge — the two doors out', () => {
  it('opens Discord and GitHub through the host, never as a link', () => {
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByText('Join the Discord'));
    expect(window.mnemo.openExternal).toHaveBeenCalledWith(DISCORD_URL);
    fireEvent.click(screen.getByText('Star it on GitHub'));
    expect(window.mnemo.openExternal).toHaveBeenCalledWith(GITHUB_URL);
  });

  it('keeps them reachable after the message is sent', async () => {
    makeEligible();
    render(<FeedbackNudge />);
    fireEvent.click(screen.getByLabelText('5 out of 5'));
    fireEvent.click(screen.getByText('Send'));
    await screen.findByText('Your message arrived.');
    // Someone who just said something nice is exactly who joins a Discord.
    expect(screen.getByText('Join the Discord')).toBeTruthy();
  });
});
