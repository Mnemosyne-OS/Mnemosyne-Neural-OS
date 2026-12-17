// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * modelSources — the Hugging Face repository each model of the onboarding is
 * downloaded from, for the links beside them (HuggingFaceLink).
 *
 * Copied from where main fetches them, and to be kept in step with them:
 * - local LLMs: MODEL_REGISTRY `hfRepo` (main/models/ModelRegistry.ts);
 * - Whisper: the model id itself for the worker models, `_REPOS` of
 *   main/models/whisperServerScript.ts for the GPU ones;
 * - voices: piperLocal.ts (VOICE_BASE), qwen3TtsLocal.ts (QWEN3_SERVER_PINS),
 *   and for Chatterbox the repository its library's `from_pretrained()` reads
 *   (chatterboxServerScript.ts calls it; the weights are ResembleAI's).
 *
 * @module components/onboarding/modelSources
 */

const LLM: Readonly<Record<string, string>> = {
  'qwen3-4b-instruct-2507-q4': 'unsloth/Qwen3-4B-Instruct-2507-GGUF',
  'qwen35-9b-q4': 'unsloth/Qwen3.5-9B-GGUF',
  'qwen35-4b-q4': 'unsloth/Qwen3.5-4B-GGUF',
  'gemma4-e4b-q4': 'unsloth/gemma-4-E4B-it-GGUF',
  'gemma4-e2b-q4': 'unsloth/gemma-4-E2B-it-GGUF',
  'gemma3-4b-q4': 'bartowski/google_gemma-3-4b-it-GGUF',
  'gemma4-12b-q4': 'unsloth/gemma-4-12b-it-GGUF',
  'ministral3-8b-q4': 'unsloth/Ministral-3-8B-Instruct-2512-GGUF',
  'ministral3-3b-q4': 'unsloth/Ministral-3-3B-Instruct-2512-GGUF',
  'gpt-oss-20b-q4': 'unsloth/gpt-oss-20b-GGUF',
  'qwen3-30b-a3b-2507-q3': 'unsloth/Qwen3-30B-A3B-Instruct-2507-GGUF',
  'gemma4-26b-a4b-qat-q4': 'unsloth/gemma-4-26B-A4B-it-qat-GGUF',
  'qwen36-35b-a3b-q4': 'unsloth/Qwen3.6-35B-A3B-GGUF',
  'carbon-x-14b-q4': 'HuggingFaceBio/Carbon-X-GGUF',
  'qwen38-27b-q4': 'unsloth/Qwen3.8-27B-GGUF',
  'lfm3-1.7b-q4': 'LiquidAI/LFM3-1.7B-GGUF',
  'lfm3-omni-2b-q4': 'LiquidAI/LFM3-Omni-2B-GGUF',
  'lfm25-8b-a1b-q4': 'LiquidAI/LFM2.5-8B-A1B-GGUF',
  'lfm25-24b-a2b-q4': 'LiquidAI/LFM2.5-24B-A2B-GGUF',
  'lfm25-1.2b-instruct-q4': 'LiquidAI/LFM2.5-1.2B-Instruct-GGUF',
  'lfm25-2.6b-q4': 'LiquidAI/LFM2.5-2.6B-GGUF',
  'qwen35-2b-q4': 'unsloth/Qwen3.5-2B-GGUF',
  'wepocketmodel-2b-q4': 'tencent/WePocketModel1.0-2B-GGUF',
  'qwen35-0.8b-q4': 'unsloth/Qwen3.5-0.8B-GGUF',
  'qwen25-coder-7b-q4': 'bartowski/Qwen2.5-Coder-7B-Instruct-GGUF',
  'qwen25-coder-3b-q4': 'bartowski/Qwen2.5-Coder-3B-Instruct-GGUF',
  'llama3-8b-q4': 'bartowski/Meta-Llama-3-8B-Instruct-GGUF',
  'llama3-8b-q8': 'bartowski/Meta-Llama-3-8B-Instruct-GGUF',
  'mistral-7b-q4': 'TheBloke/Mistral-7B-Instruct-v0.2-GGUF',
  'phi3-mini-q4': 'bartowski/Phi-3-mini-4k-instruct-GGUF',
  'deepseek-r1-7b-q4': 'bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF',
  'qwen2-7b-q4': 'bartowski/Qwen2.5-7B-Instruct-GGUF',
  'qwen2-1.5b-q4': 'Qwen/Qwen2.5-1.5B-Instruct-GGUF',
  'smollm2-1.7b-q4': 'bartowski/SmolLM2-1.7B-Instruct-GGUF',
  'qwen2-3b-q4': 'Qwen/Qwen2.5-3B-Instruct-GGUF',
  'codellama-7b-q4': 'TheBloke/CodeLlama-7B-Instruct-GGUF',
};

const STT_GPU: Readonly<Record<string, string>> = {
  'faster-whisper-medium': 'Systran/faster-whisper-medium',
  'faster-whisper-large-v3': 'Systran/faster-whisper-large-v3',
  'faster-whisper-large-v3-turbo': 'deepdml/faster-whisper-large-v3-turbo-ct2',
};

const VOICE: Readonly<Record<string, string>> = {
  piper: 'rhasspy/piper-voices',
  qwen3: 'Serveurperso/Qwen3-TTS-GGUF',
  chatterbox: 'ResembleAI/chatterbox',
};

export const llmRepo = (id: string): string | undefined => LLM[id];
/** A worker Whisper's id is its repository (`Xenova/whisper-base`). */
export const sttRepo = (id: string): string | undefined => STT_GPU[id] ?? (id.includes('/') ? id : undefined);
export const voiceRepo = (engine: string): string | undefined => VOICE[engine];
