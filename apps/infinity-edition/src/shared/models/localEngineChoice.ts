// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * localEngineChoice.ts — which engine runs a local model (doc 76 §11).
 *
 * `node`   node-llama-cpp in its utility process — every model, every OS, proven,
 *          except a `serverOnly` entry, which it would run wrongly (Carbon-X).
 * `server` llama.cpp's own server (llamaServer.worker) — measured on Windows x64
 *          with an NVIDIA card only, where it places a MoE model's experts in
 *          RAM: gpt-oss 20B read 178 → ~790 tok/s, write 12.6 → ~28.
 *
 * The server is chosen for catalogue entries marked `engine: 'server'` and only
 * where it was measured. `MNEMO_LOCAL_ENGINE=server|node` overrides the entry,
 * never the platform. A person who chose the CPU or Vulkan keeps node.
 */
export type LocalEngineKind = 'node' | 'server';

export interface EngineChoiceInput {
  platform: NodeJS.Platform;
  /** What the machine has (gpuDetect), not what a model runs on. */
  gpuDetected: string;
  /** The person's choice in the model config: auto | cuda | vulkan | cpu. */
  gpuBackend: string;
  /** The catalogue entry's engine, when it names one. */
  entryEngine?: LocalEngineKind;
  /** MNEMO_LOCAL_ENGINE. */
  override?: string;
}

export function chooseLocalEngine(i: EngineChoiceInput): LocalEngineKind {
  if (i.platform !== 'win32') return 'node';
  if (i.gpuBackend !== 'auto' && i.gpuBackend !== 'cuda') return 'node';
  if (i.gpuDetected !== 'cuda') return 'node';
  if (i.override === 'node' || i.override === 'server') return i.override;
  return i.entryEngine === 'server' ? 'server' : 'node';
}

/**
 * The refusal a `serverOnly` entry gets wherever llama-server is not its
 * engine or failed, instead of a fallback node-llama-cpp would run wrongly.
 *
 * Two codes, because the screens say them differently (renderer lib/modelErrors):
 * `ERR_LLM_SERVER_ONLY` = this machine cannot run it, translated in every
 * locale with the label as {detail}; `ERR_LLM_SERVER_ONLY_FAILED` = the server
 * failed on a machine that can, left raw so its cause stays readable.
 */
export function serverOnlyRefusal(entry: { label: string }, why: string, failed = false): Error {
  return new Error(
    `[${failed ? 'ERR_LLM_SERVER_ONLY_FAILED' : 'ERR_LLM_SERVER_ONLY'}:${entry.label}] ${entry.label} runs only in llama.cpp's server (Windows, an NVIDIA card, GPU set to auto or CUDA): ${why}. ` +
    'The built-in engine would load it and answer wrongly.',
  );
}

/**
 * A load the person stopped (another model chosen, an unload) — as opposed to
 * an engine that failed. Only the second may fall back to the other engine.
 */
export function isCancelledLoad(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('ERR_LLM_LOAD_SUPERSEDED') || msg.includes('ERR_LLM_LOAD_UNLOADED');
}
