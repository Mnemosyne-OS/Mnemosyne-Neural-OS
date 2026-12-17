// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { lensOf, type MbtiLens } from './mbtiLens';
import { mirrorStoredVoicePrefs } from './ttsPreferences';
import { avatarForDesktop, patchAvatar, useAvatarBook } from '../../../theme/useAvatars';
import { useActiveDesktop } from '../../../lib/useActiveDesktop';
/**
 * useChatSettings — the chat's localStorage-persisted UI settings.
 *
 * Extracted from ChatWidget: every knob the user tunes that should survive a
 * reload (top-K, query mode, RAG focus strategy + count, thinking mode + λ, web
 * mode, open-mind, voice), each with its own persist effect. Also owns the
 * web-active K clamp (memory context is bounded while web search may run) since
 * that only touches settings this hook owns.
 *
 * NOT here (they stay in ChatWidget): conversation-scoped state (vec/target/scope
 * vaults, restored per-conversation), runtime flags (vectorizing, searching), and
 * model state (mode/provider/context/mem) — those aren't persisted UI settings.
 *
 * @module chat/useChatSettings
 */
import { useState, useEffect } from 'react';
import { type ThinkingMode } from './thinkingModes';
import {
  RETRIEVAL_KEYS, RETRIEVAL_PREFS_EVENT, readTopK, readQueryMode, readRagStrategy, readRagFocusK, readLambda,
  readThinkingMode, mirrorRetrievalPrefs, hasStoredRetrievalPrefs,
} from './retrievalPrefs';

/**
 * Saves a setting only when it differs from what its reader returns. An unset
 * key reads as the default, so writing the default would make "never chosen"
 * look chosen, and the next mount would send it to main over the person's own
 * values (open interface prep, lot 6: a personal interface starts empty).
 */
function persistChanged(key: string, value: string, read: () => unknown): void {
  if (String(read()) === value) return;
  try { localStorage.setItem(key, value); } catch (err) { console.warn('[chat] could not save a setting, it stays as it was:', key, err); }
}

export type QueryMode = 'HYBRID' | 'UNIFIED';
export type RagStrategy = 'auto' | 'topk' | 'mmr' | 'phyllotaxis';
export type WebMode = 'off' | 'auto' | 'on';

/** Memory-context (K) cap applied while web search is on — keeps the prompt bounded. */
export const WEB_ACTIVE_MAX_K = 25;

export interface ChatSettings {
  topK: number;
  setTopK: React.Dispatch<React.SetStateAction<number>>;
  queryMode: QueryMode;
  setQueryMode: React.Dispatch<React.SetStateAction<QueryMode>>;
  ragStrategy: RagStrategy;
  setRagStrategy: React.Dispatch<React.SetStateAction<RagStrategy>>;
  ragFocusK: 'auto' | number;
  setRagFocusK: React.Dispatch<React.SetStateAction<'auto' | number>>;
  thinkingMode: ThinkingMode;
  setThinkingMode: React.Dispatch<React.SetStateAction<ThinkingMode>>;
  lambda: number;
  setLambda: React.Dispatch<React.SetStateAction<number>>;
  webMode: WebMode;
  mbtiLens: MbtiLens;
  setMbtiLens: (v: MbtiLens) => void;
  setWebMode: React.Dispatch<React.SetStateAction<WebMode>>;
  /** Derived: web may run this turn (always for 'on', maybe for 'auto'). */
  webActive: boolean;
  openMind: boolean;
  setOpenMind: React.Dispatch<React.SetStateAction<boolean>>;
  /** [DOC-129] Verified answers: a second pass checks each claim against the sources. Default OFF. */
  verifyMode: boolean;
  setVerifyMode: React.Dispatch<React.SetStateAction<boolean>>;
  voiceMode: boolean;
  setVoiceMode: React.Dispatch<React.SetStateAction<boolean>>;
  /** Companion (recall) voice for text replies — default ON (blind-validated 2026-08-03). */
  companionVoice: boolean;
  setCompanionVoice: React.Dispatch<React.SetStateAction<boolean>>;
  /** [THEIA] Whether the visual channel runs on a turn — default ON. */
  imageRecall: boolean;
  setImageRecall: React.Dispatch<React.SetStateAction<boolean>>;
  /** A reasoning model's thought is written out live, then folded — default ON. */
  liveThinking: boolean;
  setLiveThinking: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useChatSettings(): ChatSettings {
  // Seeded from retrievalPrefs, not from inline getItem calls: the voice path
  // reads the same preferences, and a key spelled twice is a key that drifts.
  const [topK, setTopK] = useState<number>(readTopK);
  useEffect(() => { persistChanged(RETRIEVAL_KEYS.topK, String(topK), readTopK); }, [topK]);

  const [queryMode, setQueryMode] = useState<QueryMode>(readQueryMode);
  useEffect(() => { persistChanged(RETRIEVAL_KEYS.queryMode, queryMode, readQueryMode); }, [queryMode]);

  // [RAG-FOCUS] Memory down-selection. 'auto' = driven by the Mode de pensée
  // (Rigoureux/Équilibré→MMR, Visionnaire→phyllotaxis); 'topk' = inject all;
  // 'mmr'/'phyllotaxis' = manual override. See docs/architecture/42.
  const [ragStrategy, setRagStrategy] = useState<RagStrategy>(readRagStrategy);
  useEffect(() => { persistChanged(RETRIEVAL_KEYS.ragStrategy, ragStrategy, readRagStrategy); }, [ragStrategy]);

  const [ragFocusK, setRagFocusK] = useState<'auto' | number>(readRagFocusK);
  useEffect(() => { persistChanged(RETRIEVAL_KEYS.ragFocusK, String(ragFocusK), readRagFocusK); }, [ragFocusK]);

  // [RETRIEVAL-V2] Thinking mode ("Mode de pensée") — drives MMR λ + prompt suffix.
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>(readThinkingMode);
  useEffect(() => { persistChanged(RETRIEVAL_KEYS.thinkingMode, thinkingMode, readThinkingMode); }, [thinkingMode]);

  const [lambda, setLambda] = useState<number>(readLambda);
  useEffect(() => { persistChanged(RETRIEVAL_KEYS.lambda, String(lambda), readLambda); }, [lambda]);

  // [DOC-159 §15] The orb's ring writes the same two keys (writeThinkingMode):
  // an open chat follows, or its pill would name the mode the orb just replaced.
  useEffect(() => {
    const follow = () => { setThinkingMode(readThinkingMode()); setLambda(readLambda()); };
    window.addEventListener(RETRIEVAL_PREFS_EVENT, follow);
    return () => window.removeEventListener(RETRIEVAL_PREFS_EVENT, follow);
  }, []);

  // The main process cannot read localStorage, so the surfaces it drives (the
  // capture browser's Ask panel) answered on the built-in defaults while the
  // chat used these values. Mirrored on every change, and once on mount: the
  // file is how those surfaces learn the human tuned anything at all.
  // Never from a store that holds no choice: an empty localStorage (a personal
  // interface, a store Chromium recreated) would replace main's copy with the
  // defaults. The persist effects above run first, so a change is stored here
  // before this looks.
  //
  // The values are passed rather than read back, so this does not depend on
  // running after the six effects above.
  useEffect(() => {
    if (!hasStoredRetrievalPrefs()) return;
    mirrorRetrievalPrefs({ topK, queryMode, lambda, ragStrategy, ragFocusK, thinkingMode });
  }, [topK, queryMode, lambda, ragStrategy, ragFocusK, thinkingMode]);

  // Web search (opt-in, sovereign). 'off' | 'auto' (system decides) | 'on' (always).
  const [webMode, setWebMode] = useState<WebMode>(() => {
    const s = localStorage.getItem('mnemo:chat_web_mode');
    return s === 'auto' || s === 'on' ? s : 'off';
  });
  useEffect(() => { localStorage.setItem('mnemo:chat_web_mode', webMode); }, [webMode]);
  const webActive = webMode !== 'off';
  // Web results inflate the prompt, so cap memory K while web may run (avoids
  // bloated context + cloud timeouts). The K selector snaps down to reflect it.
  useEffect(() => {
    if (webActive && topK > WEB_ACTIVE_MAX_K) setTopK(WEB_ACTIVE_MAX_K);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webMode]);

  // [MBTI-LENS] How the assistant thinks right now. Distinct from the Soul, which is
  // who it IS: a lens is switched as often as the user likes, from the quick rail.
  // It is the personality of the avatar the shown desktop wears (doc 181 §13.7): the
  // rail reads that avatar's lens and writes it, and the Avatar Studio sets the same.
  const [book, changeBook] = useAvatarBook();
  const board = useActiveDesktop();
  const wearer = avatarForDesktop(book, board?.id ?? null);
  const mbtiLens = lensOf(wearer);
  const setMbtiLens = (lens: MbtiLens) => changeBook(b => patchAvatar(b, wearer.id, { lens }));

  // "Open mind" — let the model use its own general knowledge beyond memory/web
  // (labeled, opt-in). Ignored in RIGOROUS mode, which stays memory-strict.
  const [openMind, setOpenMind] = useState<boolean>(() => localStorage.getItem('mnemo:chat_open_mind') === '1');
  useEffect(() => { localStorage.setItem('mnemo:chat_open_mind', openMind ? '1' : '0'); }, [openMind]);

  // [DOC-129] Verified answers — OFF by default: the check roughly doubles the
  // cost and the wait of a turn (measured), so it is a choice, never a surprise.
  const [verifyMode, setVerifyMode] = useState<boolean>(() => localStorage.getItem('mnemo:chat_verify') === '1');
  useEffect(() => { localStorage.setItem('mnemo:chat_verify', verifyMode ? '1' : '0'); }, [verifyMode]);

  // Voice mode: replies are written for the ear (spoken prose, no file names
  // aloud) and read out automatically when they finish streaming.
  const [voiceMode, setVoiceMode] = useState<boolean>(() => localStorage.getItem('mnemo:chat_voice_mode') === '1');
  useEffect(() => { localStorage.setItem('mnemo:chat_voice_mode', voiceMode ? '1' : '0'); }, [voiceMode]);

  // Companion (recall) voice for text replies. Default ON — the only voice the blind
  // calibration never rejected (17/24 best, 0 worst); '0' is the explicit opt-out.
  const [companionVoice, setCompanionVoice] = useState<boolean>(() => localStorage.getItem('mnemo:chat_companion_voice') !== '0');
  // Written only when it changed: on mount from an empty store it would store
  // the default. Mirrored on every run, mount included, because this is what
  // carries a language change to main; only from a store that holds a voice
  // choice, so an empty one sends main no defaults (lot 6). Deduplicated.
  useEffect(() => {
    if ((localStorage.getItem('mnemo:chat_companion_voice') !== '0') !== companionVoice) {
      localStorage.setItem('mnemo:chat_companion_voice', companionVoice ? '1' : '0');
    }
    mirrorStoredVoicePrefs();
  }, [companionVoice]);

  // [THEIA][DOC-86 lot 2] Image recall — whether a turn also asks the visual
  // channel. Default ON: it has answered every turn since the channel shipped,
  // and a feature that silently stops working is worse than one you can switch
  // off. '0' is the explicit opt-out, and it takes the channel OUT of the turn
  // rather than hiding its thumbnails — the text path is byte-identical then,
  // which is the promise the channel was built on.
  const [imageRecall, setImageRecall] = useState<boolean>(() => localStorage.getItem('mnemo:chat_image_recall') !== '0');
  useEffect(() => { localStorage.setItem('mnemo:chat_image_recall', imageRecall ? '1' : '0'); }, [imageRecall]);

  // Live thinking: a reasoning model's thought is written out as it streams,
  // then folded when the answer starts. Default ON; '0' is the explicit opt-out.
  // Off, the thought stays behind its fold and only "Thinking…" shows.
  const [liveThinking, setLiveThinking] = useState<boolean>(() => localStorage.getItem('mnemo:chat_live_thinking') !== '0');
  useEffect(() => { localStorage.setItem('mnemo:chat_live_thinking', liveThinking ? '1' : '0'); }, [liveThinking]);

  return {
    topK, setTopK, queryMode, setQueryMode, ragStrategy, setRagStrategy,
    ragFocusK, setRagFocusK, thinkingMode, setThinkingMode, lambda, setLambda,
    webMode, setWebMode, webActive, openMind, setOpenMind, verifyMode, setVerifyMode, voiceMode, setVoiceMode,
    companionVoice, setCompanionVoice,
    imageRecall, setImageRecall,
    liveThinking, setLiveThinking,
    mbtiLens, setMbtiLens,
  };
}
