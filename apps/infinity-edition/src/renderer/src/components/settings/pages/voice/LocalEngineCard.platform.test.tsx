// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalEngineCard on an OS the engine does not install on (doc 31 §13.6).
 *
 * Qwen3-TTS is a Windows build for now. On a Mac the card used to offer
 * "Download", and the click ended on a raw `QWEN3_WINDOWS_ONLY` from main.
 * The card now says where it runs, and a click says so in words.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LocalEngineCard } from './LocalEngineCard';
import { LOCAL_TTS_ENGINES, engineRunsHere } from '../../../widgets/chat/localTtsEngines';

const t = (k: string) => k;
const qwen3 = LOCAL_TTS_ENGINES.find(e => e.id === 'qwen3')!;
const piper = LOCAL_TTS_ENGINES.find(e => e.id === 'piper')!;

function card(setLocalErr = vi.fn(), onDownload = vi.fn()) {
  render(
    <LocalEngineCard
      t={t} eng={qwen3} readyState={false} active={false} localDl={null} cancelling={false} locked={false}
      warm={false} busyEngine={null} testingLocal={null} warming={false} voice="fr" voiceOptions={qwen3.voices}
      setLocalErr={setLocalErr} onPickEngine={vi.fn()} onDownload={onDownload} onCancelDownload={vi.fn()}
      onLoad={vi.fn()} onUnload={vi.fn()} onPickVoice={vi.fn()} onTest={vi.fn()} onBrowse={vi.fn()}
      tuning={null}
    />,
  );
  return { setLocalErr, onDownload };
}

/** A card whose engine is installed, chosen or not. */
function readyCard(eng: (typeof LOCAL_TTS_ENGINES)[number], active: boolean, onPickEngine = vi.fn()) {
  render(
    <LocalEngineCard
      t={t} eng={eng} readyState active={active} localDl={null} cancelling={false} locked={false}
      warm={false} busyEngine={null} testingLocal={null} warming={false} voice="" voiceOptions={eng.voices}
      setLocalErr={vi.fn()} onPickEngine={onPickEngine} onDownload={vi.fn()} onCancelDownload={vi.fn()}
      onLoad={vi.fn()} onUnload={vi.fn()} onPickVoice={vi.fn()} onTest={vi.fn()} onBrowse={vi.fn()}
      tuning={null}
    />,
  );
  return { onPickEngine };
}

function onPlatform(platform: string): void {
  (window.mnemo.window as { platform: string }).platform = platform;
}

afterEach(() => { onPlatform('win32'); });

describe('a Windows-only engine', () => {
  it('declares Windows, and the other engines declare nothing', () => {
    expect(qwen3.platforms).toEqual(['win32']);
    for (const e of LOCAL_TTS_ENGINES.filter(x => x.id !== 'qwen3')) expect(e.platforms).toBeUndefined();
    expect(engineRunsHere(qwen3, 'darwin')).toBe(false);
    expect(engineRunsHere(qwen3, 'win32')).toBe(true);
    // Unknown is not a refusal: main still refuses by name if it must.
    expect(engineRunsHere(qwen3, undefined)).toBe(true);
  });

  it('on a Mac: says where it runs, offers no download, and a click explains', () => {
    onPlatform('darwin');
    const { setLocalErr, onDownload } = card();
    expect(screen.getByText('voice.windowsOnly')).toBeTruthy();
    expect(screen.queryByText('voice.download')).toBeNull();
    fireEvent.click(screen.getByText('Qwen3-TTS'));
    expect(setLocalErr).toHaveBeenCalledWith('voice.qwen3WindowsOnly');
    expect(onDownload).not.toHaveBeenCalled();
  });

  it('on Windows: the download is offered', () => {
    onPlatform('win32');
    const { onDownload } = card();
    expect(screen.queryByText('voice.windowsOnly')).toBeNull();
    fireEvent.click(screen.getByText('voice.download'));
    expect(onDownload).toHaveBeenCalledWith('qwen3');
  });
});

// 2026-11-14 (voix-pastilles-10px): choosing the engine that speaks went through
// a 10 px pill glued to the engine's name, and Piper's « ↻ voices » said what
// it did only in its tooltip.
describe('a ready engine card', () => {
  it('not chosen: « Use » is a 12 px button that picks it', () => {
    const { onPickEngine } = readyCard(qwen3, false);
    const use = screen.getByRole('button', { name: 'voice.useEngine' });
    expect(use.style.fontSize).toBe('12px');
    fireEvent.click(use);
    expect(onPickEngine).toHaveBeenCalledWith('qwen3');
  });

  it('chosen: a tick and the word, in place of « Use »', () => {
    readyCard(qwen3, true);
    expect(screen.getByText('voice.active')).toBeInTheDocument();
    expect(screen.getByTestId('local-engine-qwen3-chosen').style.fontSize).toBe('12px');
    expect(screen.queryByRole('button', { name: 'voice.useEngine' })).toBeNull();
  });

  it('the description is read at 12 px', () => {
    readyCard(qwen3, false);
    expect(screen.getByText(qwen3.descKey).style.fontSize).toBe('12px');
  });

  it('Piper: the voices button says « Update voices », in 12 px', () => {
    readyCard(piper, true);
    const update = screen.getByRole('button', { name: 'voice.getMoreVoices' });
    expect(update.style.fontSize).toBe('12px');
  });
});
