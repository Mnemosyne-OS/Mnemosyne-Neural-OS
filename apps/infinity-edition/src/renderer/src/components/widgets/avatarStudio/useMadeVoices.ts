// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMadeVoices — the voices made in the studio and what one can do to them
 * (doc 181 §10.4, §13.3): the list main keeps, ▶ hear a voice's take, ★ put it
 * first, ✎ rename its label, ✕ remove it after a second press. One hook for the
 * Voice node's list and the Voices view, so the two never disagree.
 *
 * Every refusal is kept in `failed` for the screen to say; a success reads the
 * list again. Three states for the list (rule 11).
 *
 * @module widgets/avatarStudio/useMadeVoices
 */
import { useEffect, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { ForgePlayer } from './forgeAudio';

const IO_TIMEOUT_MS = 15_000;

/**
 * Every list on screen. The Voice node stays mounted under the Voices screen, so
 * a star or a label changed in one must read the other again too: a reload of
 * its own only would leave the other showing the old one.
 */
const lists = new Set<() => void>();

export type MadeVoiceList = { state: 'loading' | 'error' } | { state: 'ready'; voices: DesignedVoice[] };
export type MadeVoiceFailure = 'play' | 'remove' | 'favorite' | 'rename' | null;

export interface MadeVoices {
  list: MadeVoiceList;
  failed: MadeVoiceFailure;
  /** The error key of `failed`, under `avatarStudio.forge.err`. */
  failKey: string;
  /** The voice whose take is playing. */
  playing: string | null;
  /** The voice whose ✕ was pressed once. */
  confirm: string | null;
  hear: (name: string) => void;
  /** First press asks, second removes. */
  remove: (name: string) => void;
  /** The ✕ lost focus: no more asking. */
  cancelRemove: (name: string) => void;
  favorite: (v: DesignedVoice) => void;
  rename: (name: string, label: string) => void;
}

interface Options {
  /** Changes when a voice is kept elsewhere, so the list is read again. */
  version: number;
  /** A voice was removed: whoever wore it goes back to the app's voice. */
  onRemoved: (name: string) => void;
}

export function useMadeVoices({ version, onRemoved }: Options): MadeVoices {
  const [list, setList] = useState<MadeVoiceList>({ state: 'loading' });
  const [reload, setReload] = useState(0);
  const [failed, setFailed] = useState<MadeVoiceFailure>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [player] = useState(() => new ForgePlayer(setPlaying));

  useEffect(() => { player.revive(); return () => player.dispose(); }, [player]);
  useEffect(() => {
    const readAgain = () => setReload(n => n + 1);
    lists.add(readAgain);
    return () => { lists.delete(readAgain); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    withIpcTimeout(window.mnemo.tts.designList(), 'tts:designList', IO_TIMEOUT_MS).then(res => {
      if (cancelled) return;
      if (!res.success || !res.data) { console.warn('[MadeVoices] list unreadable:', res.error); setList({ state: 'error' }); return; }
      setList({ state: 'ready', voices: res.data });
    }).catch((err: unknown) => {
      console.warn('[MadeVoices] list unreadable:', err);
      if (!cancelled) setList({ state: 'error' });
    });
    return () => { cancelled = true; };
  }, [version, reload]);

  /** One door call; a refusal is said on screen, a success reads every list on screen again. */
  const act = (what: Exclude<MadeVoiceFailure, null>, call: Promise<{ success: boolean; error?: string }>, label: string, after?: () => void) => {
    setFailed(null);
    withIpcTimeout(call, label, IO_TIMEOUT_MS).then(res => {
      if (!res.success) { console.warn(`[MadeVoices] ${what} refused:`, res.error); setFailed(what); return; }
      after?.();
      for (const readAgain of lists) readAgain();
    }).catch((err: unknown) => {
      console.warn(`[MadeVoices] ${what} failed:`, err);
      setFailed(what);
    });
  };

  const hear = (name: string) => {
    setFailed(null);
    if (playing === name) { player.stop(); return; }
    withIpcTimeout(window.mnemo.tts.designSample(name), 'tts:designSample', IO_TIMEOUT_MS)
      .then(res => (res.success && res.data ? player.play(name, res.data) : Promise.reject(new Error(res.error ?? 'no audio'))))
      .catch((err: unknown) => { console.warn('[MadeVoices] a made voice could not be played:', err); setFailed('play'); });
  };
  const remove = (name: string) => {
    if (confirm !== name) { setConfirm(name); return; }
    setConfirm(null);
    act('remove', window.mnemo.tts.designRemove(name), 'tts:designRemove', () => onRemoved(name));
  };
  const cancelRemove = (name: string) => setConfirm(c => (c === name ? null : c));
  const favorite = (v: DesignedVoice) => act('favorite', window.mnemo.tts.designFavorite(v.name, !v.favorite), 'tts:designFavorite');
  const rename = (name: string, label: string) => act('rename', window.mnemo.tts.designRename(name, label), 'tts:designRename');

  const failKey = failed === 'play' ? 'PLAYBACK_FAILED' : failed === 'remove' ? 'REMOVE_FAILED' : failed === 'favorite' ? 'FAVORITE_FAILED' : 'RENAME_FAILED';
  return { list, failed, failKey, playing, confirm, hear, remove, cancelRemove, favorite, rename };
}
