// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb's consent on the REAL session (doc 184 §4): nothing listens and
 * nothing reaches a model before the text is accepted. The microphone is
 * stubbed and counted, the model call is the setup mock.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

vi.mock('./OrbAura', () => ({ default: () => <canvas data-testid="orb-aura" /> }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));

/** Every listen the session started. */
const mic = { starts: 0 };
vi.mock('./useConversationListen', () => ({
  useConversationListen: () => ({
    listening: false,
    start: async () => { mic.starts += 1; },
    stop: () => {},
  }),
}));

import { VoiceAssistant } from './VoiceAssistant';
import { ORB_CONSENT_KEY, forgetSessionConsent, recordOrbConsent } from './orbConsentModel';
import { BugReportContext } from '../../feedback/bugReportContext';

const infer = () => window.mnemo.model.infer as unknown as ReturnType<typeof vi.fn>;
const turns = () => infer().mock.calls.map(c => c[0] as Record<string, unknown>).filter(r => r.prefetchOnly !== true && r.maxTokens !== 1);

function mount(props: { variant?: 'overlay' | 'inline'; typedField?: boolean; firstUtterance?: string; bare?: boolean } = {}) {
  const onClose = vi.fn();
  render(
    <VoiceAssistant
      open variant={props.variant ?? 'inline'} orbSize={120} onClose={onClose} lang="fr" widgets={[]} onAction={() => {}}
      typedField={props.typedField} firstUtterance={props.firstUtterance} bare={props.bare}
      onNeedsWords={props.bare ? () => {} : undefined}
    />,
  );
  return { onClose };
}

/** Lets the opening run to its first listen (the warm-up wait resolves at once here). */
async function settle(): Promise<void> {
  await act(async () => { await new Promise(r => setTimeout(r, 30)); });
}

function accept(): void {
  fireEvent.click(screen.getByTestId('orb-consent-check'));
  fireEvent.click(screen.getByTestId('orb-consent-accept'));
}

beforeEach(() => {
  mic.starts = 0;
  infer().mockClear();
  (window.mnemo.consent.record as unknown as ReturnType<typeof vi.fn>).mockClear();
  localStorage.clear();
  forgetSessionConsent();
});

describe('VoiceAssistant — the consent (doc 184)', () => {
  it('the first opening shows the text and opens no microphone', async () => {
    mount();
    expect(screen.getByTestId('orb-consent')).toBeTruthy();
    await settle();
    expect(mic.starts).toBe(0);
  });

  it('accepting records the moment and starts listening', async () => {
    mount();
    await settle();
    expect(mic.starts).toBe(0);
    accept();
    await waitFor(() => expect(mic.starts).toBe(1));
    expect(screen.queryByTestId('orb-consent')).toBeNull();
    const rec = JSON.parse(localStorage.getItem(ORB_CONSENT_KEY) ?? 'null') as { acceptedAt: string; lang: string } | null;
    expect(rec?.lang).toBe('en'); // the language the text was SHOWN in: the app's, en in the suite
    expect(Number.isNaN(Date.parse(rec?.acceptedAt ?? ''))).toBe(false);
    // [§8] The same acceptance goes to main's journal, with the text as it was read.
    const journal = window.mnemo.consent.record as unknown as ReturnType<typeof vi.fn>;
    expect(journal).toHaveBeenCalledTimes(1);
    const sent = journal.mock.calls[0]![0] as { kind: string; version: number; acceptedAt: string; lang: string; text: string };
    expect(sent).toMatchObject({ kind: 'orb', version: 1, acceptedAt: rec?.acceptedAt, lang: 'en' });
    expect(sent.text).toMatch(/answers out loud and fast/);
    expect(sent.text).toMatch(/Voice mode is still in development/);
    expect(sent.text).toMatch(/I have read this text and I accept it/);
  });

  it('a journal that refuses does not hold the orb: it listens all the same', async () => {
    (window.mnemo.consent.record as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ success: false, error: 'JOURNAL_UNREADABLE' });
    mount();
    accept();
    await waitFor(() => expect(mic.starts).toBe(1));
  });

  it('« I accept » does nothing until the box is ticked', async () => {
    mount();
    const btn = screen.getByTestId('orb-consent-accept') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    await settle();
    expect(screen.getByTestId('orb-consent')).toBeTruthy();
    expect(localStorage.getItem(ORB_CONSENT_KEY)).toBeNull();
    expect(mic.starts).toBe(0);
  });

  it('after an acceptance, a new opening shows nothing', async () => {
    mount();
    accept();
    await waitFor(() => expect(mic.starts).toBe(1));
    forgetSessionConsent(); // a new launch reads the store
    mount();
    expect(screen.queryByTestId('orb-consent')).toBeNull();
  });

  it('« Later » leaves the orb resting, says why, and a tap on the orb brings the text back', async () => {
    const { onClose } = mount();
    fireEvent.click(screen.getByTestId('orb-consent-later'));
    await settle();
    expect(screen.queryByTestId('orb-consent')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(mic.starts).toBe(0);
    expect(screen.getByText(/once this message is accepted/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /Talk to the assistant/ })[0]!);
    expect(screen.getByTestId('orb-consent')).toBeTruthy();
    expect(mic.starts).toBe(0);
  });

  it('« Later » is not an acceptance: the next opening asks again', async () => {
    mount();
    fireEvent.click(screen.getByTestId('orb-consent-later'));
    mount();
    expect(screen.getAllByTestId('orb-consent')).toHaveLength(1);
  });

  it('Escape closes the text without accepting, and the orb stays open', async () => {
    const { onClose } = mount({ variant: 'overlay' });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('orb-consent')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(localStorage.getItem(ORB_CONSENT_KEY)).toBeNull();
  });

  it('a typed sentence waits: no model call before the acceptance, then it is answered', async () => {
    mount({ typedField: true });
    const input = screen.getByTestId('orb-typed').querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Explique la photosynthèse' } });
    act(() => { fireEvent.submit(input.closest('form') as HTMLFormElement); });
    await settle();
    expect(turns()).toHaveLength(0);
    expect(screen.getByTestId('orb-consent')).toBeTruthy();
    accept();
    await waitFor(() => expect(turns().length).toBeGreaterThanOrEqual(1));
    expect(String(turns()[0]!.prompt)).toContain('Explique la photosynthèse');
  });

  it('a first utterance is not sent before the acceptance', async () => {
    mount({ typedField: true, firstUtterance: 'Quelle heure est-il' });
    await settle();
    expect(turns()).toHaveLength(0);
  });

  it('the bare pinned orb asks for words: the text needs room', () => {
    mount({ bare: true });
    expect(screen.queryByTestId('voice-bare')).toBeNull();
    expect(screen.getByTestId('orb-consent')).toBeTruthy();
  });

  it('a store that cannot be read shows the text', () => {
    const spy = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    try {
      mount();
      expect(screen.getByTestId('orb-consent')).toBeTruthy();
    } finally { spy.mockRestore(); }
  });

  it('accepted in another window: the dialog closes and the orb starts, once', async () => {
    mount();
    await settle();
    expect(mic.starts).toBe(0);
    act(() => { recordOrbConsent('en'); }); // the board's dialog, as the storage event brings it
    await waitFor(() => expect(mic.starts).toBe(1));
    await settle();
    expect(mic.starts).toBe(1);
    expect(screen.queryByTestId('orb-consent')).toBeNull();
  });

  it('accepting here starts listening exactly once', async () => {
    mount();
    accept();
    await waitFor(() => expect(mic.starts).toBe(1));
    await settle();
    expect(mic.starts).toBe(1);
  });

  it('a sentence typed, then « Later », then a tap and an acceptance: the refused sentence is never sent', async () => {
    mount({ typedField: true });
    const input = screen.getByTestId('orb-typed').querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Phrase refusée' } });
    act(() => { fireEvent.submit(input.closest('form') as HTMLFormElement); });
    await settle();
    fireEvent.click(screen.getByTestId('orb-consent-later'));
    await settle();
    fireEvent.click(screen.getAllByRole('button', { name: /Talk to the assistant/ })[0]!);
    accept();
    await waitFor(() => expect(mic.starts).toBe(1));
    await settle();
    expect(turns()).toHaveLength(0);
  });

  it('a press on the dialog backdrop never closes the full-screen orb', async () => {
    const { onClose } = mount({ variant: 'overlay' });
    fireEvent.pointerDown(screen.getByTestId('orb-consent-backdrop'));
    fireEvent.click(screen.getByTestId('orb-consent-backdrop'));
    await settle();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('orb-consent')).toBeTruthy();
  });

  it('the language notice waits under no dialog: never drawn while the consent is due', () => {
    render(
      <BugReportContext.Provider value={{ available: true, open: vi.fn() }}>
        <VoiceAssistant open variant="overlay" orbSize={120} onClose={() => {}} lang="ru" widgets={[]} onAction={() => {}} />
      </BugReportContext.Provider>,
    );
    expect(screen.getByTestId('orb-consent')).toBeTruthy();
    expect(screen.queryByTestId('orb-lang-notice')).toBeNull();
  });

  it('the box to tick has the focus when the dialog asks', () => {
    mount();
    expect(document.activeElement).toBe(screen.getByTestId('orb-consent-check'));
  });
});
