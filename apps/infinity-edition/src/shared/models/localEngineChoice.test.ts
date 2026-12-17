// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import { chooseLocalEngine, isCancelledLoad, type EngineChoiceInput } from './localEngineChoice';

const base: EngineChoiceInput = { platform: 'win32', gpuDetected: 'cuda', gpuBackend: 'auto', entryEngine: 'server' };

describe('chooseLocalEngine — the server only where it was measured', () => {
  it('a server entry on Windows with an NVIDIA card runs in llama-server', () => {
    expect(chooseLocalEngine(base)).toBe('server');
    expect(chooseLocalEngine({ ...base, gpuBackend: 'cuda' })).toBe('server');
  });

  it('an entry without an engine keeps node', () => {
    expect(chooseLocalEngine({ ...base, entryEngine: undefined })).toBe('node');
  });

  it.each(['darwin', 'linux'] as const)('%s keeps node, override or not', platform => {
    expect(chooseLocalEngine({ ...base, platform })).toBe('node');
    expect(chooseLocalEngine({ ...base, platform, override: 'server' })).toBe('node');
  });

  it('no NVIDIA card keeps node', () => {
    expect(chooseLocalEngine({ ...base, gpuDetected: 'vulkan' })).toBe('node');
    expect(chooseLocalEngine({ ...base, gpuDetected: 'cpu', override: 'server' })).toBe('node');
  });

  it.each(['cpu', 'vulkan', 'false'])('a person who chose %s keeps node', gpuBackend => {
    expect(chooseLocalEngine({ ...base, gpuBackend, override: 'server' })).toBe('node');
  });

  it('MNEMO_LOCAL_ENGINE overrides the entry both ways, and nothing else counts as an override', () => {
    expect(chooseLocalEngine({ ...base, override: 'node' })).toBe('node');
    expect(chooseLocalEngine({ ...base, entryEngine: undefined, override: 'server' })).toBe('server');
    expect(chooseLocalEngine({ ...base, override: 'yes' })).toBe('server');
    expect(chooseLocalEngine({ ...base, entryEngine: undefined, override: 'yes' })).toBe('node');
  });
});

describe('isCancelledLoad — the person stopped it, the engine did not fail', () => {
  it('a superseded or unloaded load is a cancellation; a crash or a timeout is not', () => {
    expect(isCancelledLoad(new Error('[ERR_LLM_LOAD_SUPERSEDED] the model load was superseded by another load'))).toBe(true);
    expect(isCancelledLoad(new Error('[ERR_LLM_LOAD_UNLOADED] the model was unloaded while it was still loading'))).toBe(true);
    expect(isCancelledLoad(new Error('LLM init error: [ERR_LLM_SERVER_START:1] llama-server stopped'))).toBe(false);
    expect(isCancelledLoad(new Error('[ERR_LLM_LOAD_TIMEOUT] Timeout'))).toBe(false);
    expect(isCancelledLoad('ERR_LLM_LOAD_SUPERSEDED')).toBe(true);
  });
});
