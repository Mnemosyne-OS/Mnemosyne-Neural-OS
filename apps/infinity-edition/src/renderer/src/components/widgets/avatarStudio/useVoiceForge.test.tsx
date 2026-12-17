// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useVoiceForge.test.tsx — the voice studio's flow (doc 181 §10), against the
 * preload mock: what a run asks main for, what a refusal leaves on screen,
 * the session's history, what keeping sends (one click, an automatic name made
 * unique), and that closing the studio gives the card back.
 * And the panel: nothing to forge from = no forge, « Use », the test sentence,
 * a refusal worded.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, screen, cleanup, waitFor, act, fireEvent, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { useVoiceForge, type ForgeTake, type VoiceForge } from './useVoiceForge';
import { ForgePanel } from './ForgePanel';
import { TAKES_PER_FORGE } from './forgeTraits';

type Fn = ReturnType<typeof vi.fn>;
const tts = () => window.mnemo.tts as unknown as Record<'designStatus' | 'localJobs' | 'designTake' | 'designKeep' | 'designRelease' | 'designList', Fn>;
const take = (id: string, seed: number) => ({ success: true, data: { id, wavBase64: '', seconds: 7.5, ms: 900, seed, cold: id === 'a', instruct: 'female' } });
const voice = (label: string) => ({ name: label.toLowerCase().replace(/\s+/g, '-'), label, lang: 'fr', instruct: 'female', traits: [], free: '', seed: 1, seconds: 7.5, at: '2026-10-27T00:00:00.000Z', favorite: false });
const keptAs = (label: string) => ({ success: true, data: voice(label) });
const req = { traits: ['gender.female'], free: '', lang: 'fr' };

/** One run of three takes, landed. */
async function runOnce(result: { current: VoiceForge }, hint?: string) {
  act(() => result.current.forge(req, hint));
  await waitFor(() => expect(result.current.run?.endedAt).not.toBeNull());
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  tts().designStatus.mockResolvedValue({ success: true, data: { engine: true, model: true, resident: null } });
  tts().localJobs.mockResolvedValue({ success: true, data: { jobs: [] } });
  tts().designTake.mockReset();
  // Reset, not cleared: a once-queue a test left unconsumed would answer the next test's keep.
  tts().designKeep.mockReset().mockResolvedValue({ success: true, data: { ...voice('Iris'), name: 'Iris' } });
  tts().designRelease.mockClear();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
// Only the console spy: restoring every mock would empty the shared preload fakes
// (onLocalProgress would hand back no unsubscribe).
afterEach(() => { cleanup(); warn.mockRestore(); });

describe('a forge session', () => {
  it('reads that a voice can be designed, then asks for the takes one after the other', async () => {
    tts().designTake.mockResolvedValueOnce(take('a', 1)).mockResolvedValueOnce(take('b', 2)).mockResolvedValueOnce(take('c', 3));
    const { result } = renderHook(() => useVoiceForge());
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    await runOnce(result);
    expect(tts().designTake).toHaveBeenCalledTimes(TAKES_PER_FORGE);
    expect(tts().designTake).toHaveBeenCalledWith(req);
    expect(result.current.takes.map((t) => [t.id, t.n, t.seed])).toEqual([['a', 1, 1], ['b', 2, 2], ['c', 3, 3]]);
    expect(result.current.run).toMatchObject({ total: TAKES_PER_FORGE, done: TAKES_PER_FORGE, firstN: 1, instruct: 'female' });
  });

  it('a refused take stops the run and keeps main\'s code', async () => {
    tts().designTake.mockResolvedValueOnce({ success: false, error: 'QWEN3_DESIGN_ABSENT: no talker' });
    const { result } = renderHook(() => useVoiceForge());
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    act(() => result.current.forge({ traits: ['gender.male'], free: '', lang: 'en' }));
    await waitFor(() => expect(result.current.run?.endedAt).not.toBeNull());
    expect(tts().designTake).toHaveBeenCalledTimes(1);
    expect(result.current.takes).toEqual([]);
    expect(result.current.error).toMatch(/^QWEN3_DESIGN_ABSENT/);
  });

  it('keeping sends the chosen take and its name, marks it kept, and tells the owner once', async () => {
    tts().designTake.mockResolvedValueOnce(take('a', 1)).mockResolvedValueOnce(take('b', 2)).mockResolvedValueOnce(take('c', 3));
    const onKept = vi.fn();
    const { result } = renderHook(() => useVoiceForge({ onKept }));
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    await runOnce(result);
    act(() => result.current.choose('b'));
    let kept: DesignedVoice | null = null;
    await act(async () => { kept = await result.current.keep('Iris'); });
    expect(tts().designKeep).toHaveBeenCalledWith('b', 'Iris');
    expect(kept).toMatchObject({ name: 'Iris' });
    expect(result.current.keptTakeId).toBe('b');
    expect(result.current.keptIds).toEqual(['b']);
    expect(onKept).toHaveBeenCalledTimes(1);
    expect(onKept).toHaveBeenCalledWith(expect.objectContaining({ name: 'Iris' }));
    // A kept take can be neither chosen nor kept again.
    act(() => result.current.choose('a'));
    act(() => result.current.choose('b'));
    expect(result.current.chosenId).toBe('a');
    await act(async () => { await result.current.use('b'); });
    expect(tts().designKeep).toHaveBeenCalledTimes(1);
  });

  it('« Use » keeps a take in one click under its words and number, numbered again when the name is taken', async () => {
    tts().designTake.mockResolvedValueOnce(take('a', 1)).mockResolvedValueOnce(take('b', 2)).mockResolvedValueOnce(take('c', 3));
    tts().designKeep.mockResolvedValueOnce({ success: false, error: 'NAME_TAKEN:Femme Grave 2' }).mockResolvedValueOnce(keptAs('Femme Grave 2 2'));
    const onKept = vi.fn();
    const { result } = renderHook(() => useVoiceForge({ onKept }));
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    await runOnce(result, 'Femme Grave');
    let v: DesignedVoice | null = null;
    await act(async () => { v = await result.current.use('b'); });
    expect(tts().designKeep.mock.calls).toEqual([['b', 'Femme Grave 2'], ['b', 'Femme Grave 2 2']]);
    expect(v).toMatchObject({ label: 'Femme Grave 2 2' });
    expect(result.current.error).toBeNull();
    expect(result.current.keptIds).toEqual(['b']);
    expect(onKept).toHaveBeenCalledTimes(1);
  });

  it('a name the person typed is never renamed behind them: taken, it is said', async () => {
    tts().designTake.mockResolvedValueOnce(take('a', 1)).mockResolvedValueOnce(take('b', 2)).mockResolvedValueOnce(take('c', 3));
    tts().designKeep.mockResolvedValueOnce({ success: false, error: 'NAME_TAKEN:Iris' });
    const onKept = vi.fn();
    const { result } = renderHook(() => useVoiceForge({ onKept }));
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    await runOnce(result);
    await act(async () => { await result.current.use('a', 'Iris'); });
    expect(tts().designKeep).toHaveBeenCalledTimes(1);
    expect(result.current.error).toMatch(/^NAME_TAKEN/);
    expect(result.current.keptIds).toEqual([]);
    expect(onKept).not.toHaveBeenCalled();
  });

  it('another refusal is not retried under another name', async () => {
    tts().designTake.mockResolvedValueOnce(take('a', 1)).mockResolvedValueOnce(take('b', 2)).mockResolvedValueOnce(take('c', 3));
    tts().designKeep.mockResolvedValueOnce({ success: false, error: 'TAKE_GONE' });
    const { result } = renderHook(() => useVoiceForge());
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    await runOnce(result, 'Femme');
    await act(async () => { await result.current.use('c'); });
    expect(tts().designKeep).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBe('TAKE_GONE');
  });

  it('a new run adds to the history; the chosen take is pinned main-side', async () => {
    tts().designTake.mockResolvedValueOnce(take('a', 1)).mockResolvedValueOnce(take('b', 2)).mockResolvedValueOnce(take('c', 3))
      .mockResolvedValueOnce(take('d', 4)).mockResolvedValueOnce(take('e', 5)).mockResolvedValueOnce(take('f', 6));
    const { result } = renderHook(() => useVoiceForge());
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    await runOnce(result);
    act(() => result.current.choose('b'));
    act(() => result.current.forge(req));
    await waitFor(() => expect(result.current.takes).toHaveLength(6));
    await waitFor(() => expect(result.current.run?.endedAt).not.toBeNull());
    expect(result.current.takes.map((t) => [t.id, t.n])).toEqual([['a', 1], ['b', 2], ['c', 3], ['d', 4], ['e', 5], ['f', 6]]);
    expect(result.current.chosenId).toBe('b');
    expect(tts().designTake).toHaveBeenLastCalledWith({ ...req, pin: 'b' });
  });

  it('past twelve takes the oldest leave the history, never the pinned one', async () => {
    let i = 0;
    tts().designTake.mockImplementation(async () => { i += 1; return take(`t${i}`, i); });
    const { result } = renderHook(() => useVoiceForge());
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    await runOnce(result);
    act(() => result.current.choose('t1'));
    for (let r = 0; r < 4; r++) await runOnce(result);
    const ids = result.current.takes.map((t) => t.id);
    expect(ids).toHaveLength(12);
    // Fifteen made: t2, t3 and t4 left, t1 stayed because it is chosen.
    expect(ids).toEqual(['t1', ...Array.from({ length: 11 }, (_, k) => `t${k + 5}`)]);
  });

  it('a kept take is not pinned: the next run asks without a pin', async () => {
    let n = 0;
    tts().designTake.mockImplementation(async () => { n += 1; return take(`k${n}`, n); });
    const { result } = renderHook(() => useVoiceForge());
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    await runOnce(result);
    await act(async () => { await result.current.use('k1'); });
    await runOnce(result);
    expect(tts().designTake).toHaveBeenLastCalledWith(req);
  });

  it('says when the design talker is missing, and when Qwen3 itself is', async () => {
    tts().designStatus.mockResolvedValueOnce({ success: true, data: { engine: true, model: false, resident: null } });
    const a = renderHook(() => useVoiceForge());
    await waitFor(() => expect(a.result.current.phase).toBe('noModel'));
    tts().designStatus.mockResolvedValueOnce({ success: true, data: { engine: false, model: false, resident: null } });
    const b = renderHook(() => useVoiceForge());
    await waitFor(() => expect(b.result.current.phase).toBe('noEngine'));
  });

  it('closing the studio ends the session: the card is given back', async () => {
    const { result, unmount } = renderHook(() => useVoiceForge());
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    unmount();
    expect(tts().designRelease).toHaveBeenCalledTimes(1);
  });
});

describe('the forge panel', () => {
  const fake = (over: Partial<VoiceForge> = {}): VoiceForge => ({
    phase: 'ready', installPct: null, takes: [], run: null, chosenId: null, playing: null, kept: null, keptTakeId: null, keptIds: [],
    keeping: false, error: null, player: {} as VoiceForge['player'],
    install: vi.fn(), cancelInstall: vi.fn(), forge: vi.fn(), choose: vi.fn(), play: vi.fn(), stop: vi.fn(),
    keep: vi.fn(async () => null), use: vi.fn(async () => null),
    ...over,
  });
  const props = (forge: VoiceForge, over: Partial<ComponentProps<typeof ForgePanel>> = {}): ComponentProps<typeof ForgePanel> => ({
    forge, avatarLang: null, avatarKind: 'human', onClose: vi.fn(), onWear: vi.fn(), onVoiceRemoved: vi.fn(), version: 0,
    onSay: vi.fn(), onStopSay: vi.fn(), saying: false, ...over,
  });
  const landed = (id: string, n: number, hint: string): ForgeTake => ({
    id, n, hint, lang: 'fr', wavBase64: '', seconds: 7.5, ms: 900, seed: n, cold: false, instruct: 'female', peaks: new Float32Array(4),
  });

  it('forges nothing until a trait or words describe the voice, then sends them, the language and the words picked', () => {
    const forge = fake();
    render(<ForgePanel {...props(forge, { avatarLang: 'es' })} />);
    const go = screen.getByText(/✦/, { selector: 'button.as-forge-go' });
    expect(go).toBeDisabled();
    const chip = within(screen.getByRole('group', { name: 'Gender' })).getAllByRole('button', { pressed: false })[0]!;
    fireEvent.click(chip);
    expect(go).not.toBeDisabled();
    fireEvent.click(go);
    // The hint is the chip's own words on screen, never its key.
    expect(forge.forge).toHaveBeenCalledWith({ traits: ['gender.female'], free: '', lang: 'es' }, chip.textContent);
    expect(chip.textContent).not.toMatch(/avatarStudio\./);
  });

  // Doc 181 §13.5: a person, an animal, a robot, each with its own chips and models.
  it('opens on the avatar’s kind, and a register switch shows its groups and keeps only its traits', () => {
    const forge = fake();
    render(<ForgePanel {...props(forge, { avatarKind: 'robot' })} />);
    expect(screen.getByRole('radio', { name: 'Robot' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('group', { name: 'Gender' })).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Pitch' })).getByRole('button', { name: 'Very high' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Machine' })).getByRole('button', { name: 'Metallic' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Animal' }));
    expect(screen.getByRole('group', { name: 'Creature' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Machine' })).toBeNull();
    fireEvent.click(screen.getByText(/✦/, { selector: 'button.as-forge-go' }));
    // The machine went with its register; the pitch is the animal's too.
    expect(forge.forge).toHaveBeenCalledWith(expect.objectContaining({ traits: ['pitch.xhigh'] }), expect.any(String));
  });

  it('a model fills the chips and is lit; a chip moved puts it out', () => {
    const forge = fake();
    render(<ForgePanel {...props(forge, { avatarKind: 'animal' })} />);
    const models = () => within(screen.getByRole('group', { name: 'Models' }));
    fireEvent.click(models().getByRole('button', { name: 'Cuddly kitten' }));
    expect(models().getByRole('button', { name: 'Cuddly kitten' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('group', { name: 'Creature' })).getByRole('button', { name: 'Cat' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(screen.getByRole('group', { name: 'Pace' })).getByRole('button', { name: 'Fast' }));
    expect(models().getByRole('button', { name: 'Cuddly kitten' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('the die draws a voice inside the register shown', () => {
    const forge = fake();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    render(<ForgePanel {...props(forge, { avatarKind: 'robot' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Roll a random voice' }));
    fireEvent.click(screen.getByText(/✦/, { selector: 'button.as-forge-go' }));
    expect(forge.forge).toHaveBeenCalledWith(
      expect.objectContaining({ traits: ['machine.metal', 'pitch.xlow', 'pace.slow', 'tone.monotone'] }), expect.any(String));
    random.mockRestore();
  });

  it('with only free words, the first three start the automatic name', () => {
    const forge = fake();
    render(<ForgePanel {...props(forge)} />);
    fireEvent.change(document.querySelector('textarea') as HTMLTextAreaElement, { target: { value: '  une voix   de conteuse le soir ' } });
    fireEvent.click(screen.getByText(/✦/, { selector: 'button.as-forge-go' }));
    expect(forge.forge).toHaveBeenCalledWith(expect.objectContaining({ free: '  une voix   de conteuse le soir ' }), 'une voix de');
  });

  it('a chosen take offers « Use » under its automatic name; a typed name goes instead', () => {
    const a = landed('a', 1, 'Femme Grave');
    const forge = fake({ takes: [a], chosenId: 'a' });
    render(<ForgePanel {...props(forge)} />);
    const name = screen.getByPlaceholderText('Femme Grave 1');
    fireEvent.submit(name.closest('form')!);
    expect(forge.use).toHaveBeenLastCalledWith('a', undefined);
    fireEvent.change(name, { target: { value: '  Iris ' } });
    fireEvent.submit(name.closest('form')!);
    expect(forge.use).toHaveBeenLastCalledWith('a', 'Iris');
  });

  it('a kept take offers no « Use » again', () => {
    const a = landed('a', 1, 'Femme');
    render(<ForgePanel {...props(fake({ takes: [a], chosenId: 'a', keptIds: ['a'], keptTakeId: 'a' }))} />);
    expect(screen.queryByPlaceholderText('Femme 1')).toBeNull();
  });

  it('the test sentence shows once the avatar wears a made voice, and says it through the avatar', () => {
    const forge = fake();
    const onSay = vi.fn();
    const { rerender } = render(<ForgePanel {...props(forge, { onSay })} />);
    expect(document.querySelector('form.as-forge-say')).toBeNull();
    rerender(<ForgePanel {...props(forge, { onSay, worn: 'iris' })} />);
    const form = document.querySelector('form.as-forge-say') as HTMLFormElement;
    const line = form.querySelector('input') as HTMLInputElement;
    expect(line.value).not.toMatch(/^$|avatarStudio\./);
    fireEvent.submit(form);
    expect(onSay).toHaveBeenCalledWith(line.value);
  });

  it('the catalogue of the voices made is in the forge too', async () => {
    tts().designList.mockResolvedValueOnce({ success: true, data: [voice('Iris')] });
    render(<ForgePanel {...props(fake(), { worn: 'iris' })} />);
    const pick = await screen.findByRole('radio', { name: /Iris/ });
    expect(pick).toHaveAttribute('aria-checked', 'true');
  });

  it('words a refusal from its code, and offers the install when the talker is missing', () => {
    render(<ForgePanel {...props(fake({ phase: 'noModel', error: 'NAME_TAKEN:Iris' }))} />);
    expect(screen.getByRole('alert').textContent).not.toMatch(/NAME_TAKEN|avatarStudio\./);
    expect(screen.getByText(/✦/, { selector: '.as-label' })).toBeTruthy();
    expect(document.querySelector('button.as-primary')).toBeTruthy();
  });
});
