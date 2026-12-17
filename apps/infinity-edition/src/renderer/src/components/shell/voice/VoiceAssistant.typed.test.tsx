// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The called orb's text field (doc 159 C), on the REAL session: the microphone
 * is stubbed and counted, the sentences go through the real router.
 *
 * Three rules: a typed sentence takes the path of a spoken one (the same turn,
 * the manual included, doc 159 B1); a sentence typed while she rested is the
 * first turn, in place of the first listen; and a machine with no speech engine
 * never opens the microphone, so no turn ends on « no transcription engine ».
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import fr from '../../../i18n/locales/fr.json';
import en from '../../../i18n/locales/en.json';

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

const infer = () => window.mnemo.model.infer as unknown as ReturnType<typeof vi.fn>;
const turns = () => infer().mock.calls.map(c => c[0] as Record<string, unknown>).filter(r => r.prefetchOnly !== true && r.maxTokens !== 1);

function mount(props: { typedField?: boolean; firstUtterance?: string; micOff?: boolean; bare?: boolean } = {}) {
  return render(
    <VoiceAssistant
      open variant="inline" orbSize={120} onClose={() => {}} lang="fr" widgets={[]} onAction={() => {}}
      {...props}
    />,
  );
}

beforeEach(() => { mic.starts = 0; infer().mockClear(); });

describe('VoiceAssistant — the text field (doc 159 C)', () => {
  it('a bare session that shows a field shows its words too', () => {
    mount({ bare: true, typedField: true });
    expect(screen.queryByTestId('voice-bare')).toBeNull();
    expect(screen.getByTestId('orb-typed')).toBeTruthy();
  });

  it('no field unless asked for', () => {
    mount();
    expect(screen.queryByTestId('orb-typed')).toBeNull();
  });

  it('a typed sentence takes the spoken path: the same turn, with the manual', async () => {
    mount({ typedField: true });
    const input = screen.getByTestId('orb-typed').querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Explique la photosynthèse' } });
    act(() => { fireEvent.submit(input.closest('form') as HTMLFormElement); });
    await waitFor(() => expect(turns().length).toBeGreaterThanOrEqual(1));
    const turn = turns()[0]!;
    expect(String(turn.prompt)).toContain('Explique la photosynthèse');
    expect(turn).toMatchObject({ spoken: true, manualLocale: 'fr' });
  });

  it('a sentence typed at rest is the first turn, before any listen', async () => {
    let startsAtFirstTurn = -1;
    infer().mockImplementationOnce(async () => { startsAtFirstTurn = mic.starts; return { success: true, text: 'ok' }; });
    mount({ typedField: true, firstUtterance: 'Explique la photosynthèse' });
    await waitFor(() => expect(turns().length).toBeGreaterThanOrEqual(1));
    expect(String(turns()[0]!.prompt)).toContain('Explique la photosynthèse');
    expect(startsAtFirstTurn).toBe(0);
  });

  it('a window she opens is asked beside her, never under her (doc 159 §7)', async () => {
    const onAction = vi.fn();
    render(
      <VoiceAssistant
        open variant="inline" orbSize={120} onClose={() => {}} lang="fr"
        widgets={[{ id: 'agenda', label: 'Agenda' }]} onAction={onAction} typedField
      />,
    );
    const input = screen.getByTestId('orb-typed').querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Ouvre l'agenda" } });
    act(() => { fireEvent.submit(input.closest('form') as HTMLFormElement); });
    await waitFor(() => expect(onAction).toHaveBeenCalled());
    expect(onAction).toHaveBeenCalledWith('agenda', { open: true, besideOrb: true });
  });

  it('without a first sentence, the session listens as before', async () => {
    mount({ typedField: true });
    await waitFor(() => expect(mic.starts).toBe(1));
  });

  it('no speech engine: the microphone never opens, and she says how to reach her', async () => {
    const { container } = mount({ typedField: true, micOff: true });
    await new Promise(r => setTimeout(r, 20));
    // A press on the orb is a request to listen: still nothing.
    act(() => { (container.querySelector('button[data-orb-anchor]') as HTMLButtonElement).click(); });
    await new Promise(r => setTimeout(r, 20));
    expect(mic.starts).toBe(0);
    const said = [fr.voice.typed.noMic, en.voice.typed.noMic];
    expect(said.some(s => container.textContent?.includes(s))).toBe(true);
    // The field is the only way in: it is ready to type.
    expect(document.activeElement).toBe(screen.getByTestId('orb-typed').querySelector('input'));
  });
});
