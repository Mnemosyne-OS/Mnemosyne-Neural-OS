// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * assistantDelegate.test.ts — doc 123 §10: what kind a request is, which kinds
 * may skip the card, and the start chain (installed? gateway up? then the run).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  classifyAssistantAction, isTrustable, readTrustedKinds, setKindTrusted, skipsConfirm,
  ensureAssistantReady, failureLine, TRUST_STORAGE_KEY, ASSISTANT_TRUST_EVENT, GATEWAY_READY_MS,
  type AssistantDoors,
} from './assistantDelegate';

describe('classifyAssistantAction — a closed word list, external read first', () => {
  it('names web searches, summaries and images in fr/en/es', () => {
    expect(classifyAssistantAction('cherche les horaires du musée')).toBe('web');
    expect(classifyAssistantAction('look up the train times')).toBe('web');
    expect(classifyAssistantAction('busca un buen restaurante')).toBe('web');
    expect(classifyAssistantAction('résume la page ouverte')).toBe('summary');
    expect(classifyAssistantAction('summarize this article')).toBe('summary');
    expect(classifyAssistantAction('crée une image de chat roux')).toBe('image');
    expect(classifyAssistantAction('draw me a lighthouse')).toBe('image');
  });

  it('anything that leaves the machine wins over everything else', () => {
    expect(classifyAssistantAction('cherche un hôtel et réserve-le')).toBe('external');
    expect(classifyAssistantAction('crée un post Instagram')).toBe('external');
    expect(classifyAssistantAction('envoie un mail à Paul')).toBe('external');
    expect(classifyAssistantAction('delete the old screenshots')).toBe('external');
    expect(classifyAssistantAction('compra pan')).toBe('external');
    expect(classifyAssistantAction('make an image and share it')).toBe('external');
  });

  it('an unknown request is other, and other is never trustable', () => {
    expect(classifyAssistantAction('appelle ma mère')).toBe('other');
    expect(isTrustable('other')).toBe(false);
    expect(isTrustable('external')).toBe(false);
    expect(isTrustable('web')).toBe(true);
  });
});

describe('« ne plus demander » — per kind, and a lost choice asks again', () => {
  beforeEach(() => { window.localStorage.removeItem(TRUST_STORAGE_KEY); });

  it('nothing is trusted by default', () => {
    expect(readTrustedKinds().size).toBe(0);
    expect(skipsConfirm('web')).toBe(false);
  });

  it('trusting one kind skips the card for that kind only, and says so to listeners', () => {
    const heard = vi.fn();
    window.addEventListener(ASSISTANT_TRUST_EVENT, heard);
    expect(setKindTrusted('web', true)).toBe(true);
    window.removeEventListener(ASSISTANT_TRUST_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(skipsConfirm('web')).toBe(true);
    expect(skipsConfirm('summary')).toBe(false);
    expect(setKindTrusted('web', false)).toBe(true);
    expect(skipsConfirm('web')).toBe(false);
  });

  it('external and other never skip, whatever the storage says', () => {
    window.localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify(['external', 'other', 'web']));
    expect([...readTrustedKinds()]).toEqual(['web']);
    expect(skipsConfirm('external')).toBe(false);
    expect(skipsConfirm('other')).toBe(false);
  });

  it('torn or odd storage trusts nothing', () => {
    for (const raw of ['{', '"web"', '{"web":true}', 'null']) {
      window.localStorage.setItem(TRUST_STORAGE_KEY, raw);
      expect(readTrustedKinds().size).toBe(0);
    }
  });
});

function doors(over: Partial<AssistantDoors> & { statuses?: Array<{ installed: boolean; gatewayRunning: boolean | null }> } = {}) {
  const statuses = [...(over.statuses ?? [{ installed: true, gatewayRunning: true }])];
  const d: AssistantDoors = {
    status: vi.fn(async () => ({ success: true, data: statuses.length > 1 ? statuses.shift()! : statuses[0] })),
    gatewayStart: over.gatewayStart ?? vi.fn(async () => ({ success: true })),
    runStart: over.runStart ?? vi.fn(async () => ({ success: true, data: {} })),
  };
  return d;
}

describe('ensureAssistantReady — installed, gateway answering, never installs on its own', () => {
  const fast = { sleep: async () => {} };

  it('a running gateway is ready at once, nothing started', async () => {
    const d = doors();
    expect(await ensureAssistantReady(d, fast)).toEqual({ ok: true, started: false });
    expect(d.gatewayStart).not.toHaveBeenCalled();
  });

  it('not installed is said, and nothing is started', async () => {
    const d = doors({ statuses: [{ installed: false, gatewayRunning: null }] });
    expect(await ensureAssistantReady(d, fast)).toEqual({ ok: false, error: 'NOT_INSTALLED' });
    expect(d.gatewayStart).not.toHaveBeenCalled();
  });

  it('a sleeping gateway is started with the app language, then waited for', async () => {
    const d = doors({ statuses: [
      { installed: true, gatewayRunning: false },
      { installed: true, gatewayRunning: false },
      { installed: true, gatewayRunning: true },
    ] });
    const phases: string[] = [];
    expect(await ensureAssistantReady(d, { ...fast, locale: 'fr', onPhase: p => phases.push(p) })).toEqual({ ok: true, started: true });
    expect(d.gatewayStart).toHaveBeenCalledWith({ locale: 'fr' });
    expect(phases).toEqual(['checking', 'starting']);
  });

  it('a gateway someone else started counts as started', async () => {
    const d = doors({
      statuses: [{ installed: true, gatewayRunning: false }, { installed: true, gatewayRunning: true }],
      gatewayStart: vi.fn(async () => ({ success: false, error: 'ALREADY_RUNNING' })),
    });
    expect(await ensureAssistantReady(d, fast)).toEqual({ ok: true, started: true });
  });

  it('a refused start is said with its code', async () => {
    const d = doors({
      statuses: [{ installed: true, gatewayRunning: false }],
      gatewayStart: vi.fn(async () => ({ success: false, error: 'INSTALL_INCOMPLETE' })),
    });
    expect(await ensureAssistantReady(d, fast)).toEqual({ ok: false, error: 'INSTALL_INCOMPLETE' });
  });

  it('a gateway that never answers is a timeout, never « ready »', async () => {
    let clock = 0;
    const d = doors({ statuses: [{ installed: true, gatewayRunning: false }] });
    const r = await ensureAssistantReady(d, { sleep: async ms => { clock += ms; }, now: () => clock });
    expect(r).toEqual({ ok: false, error: 'GATEWAY_TIMEOUT' });
    expect(clock).toBeGreaterThanOrEqual(GATEWAY_READY_MS);
  });

  it('an unreadable status is its own failure', async () => {
    const d: AssistantDoors = { ...doors(), status: vi.fn(async () => ({ success: false, error: 'x' })) };
    expect(await ensureAssistantReady(d, fast)).toEqual({ ok: false, error: 'STATUS_FAILED' });
  });
});

describe('failureLine', () => {
  const t = (k: string, v?: Record<string, string | number>) => `${k}|${JSON.stringify(v ?? {})}`;
  it('names the timeout, and carries any other code', () => {
    expect(failureLine('GATEWAY_TIMEOUT', 'Irina', t)).toContain('assistant.failed.timeout');
    expect(failureLine('AUTH_FAILED', 'Irina', t)).toContain('AUTH_FAILED');
  });
});

describe('driving the apps never asks (Tony, 2026-10-13)', () => {
  it('a request that drives the board or an app is « app », and starts without the card', () => {
    for (const r of ['ouvre Atlas et fais tourner le cœur', 'range mes fenêtres', 'open Atlas and rotate the heart', 'abre el escritorio Atelier']) {
      expect(classifyAssistantAction(r)).toBe('app');
    }
    expect(skipsConfirm('app', new Set())).toBe(true);
  });

  it('switching a view on or off and moving the camera are app gestures; « passe », « activités », « volume » alone are not', () => {
    for (const r of ['allume les satellites', 'éteins les avions', 'vole vers Tokyo', 'survole Paris', 'emmène-moi à Lyon', 'passe en vision thermique', 'fly to Tokyo', 'enable the cameras', 'enciende los satélites']) {
      expect(classifyAssistantAction(r), r).toBe('app');
    }
    // The last three were heard this month (verifier, 2026-10-20): the gesture camera, then conversation.
    for (const r of ['qu\'est-ce qui se passe', 'quelles sont mes activités', 'le volume est trop bas', 'active la webcam', "je t'ai activé", "je vais t'emmener avec mon ordinateur"]) {
      expect(classifyAssistantAction(r), r).not.toBe('app');
    }
  });

  it('what leaves the machine, spends or makes a picture is read first and still asks', () => {
    expect(classifyAssistantAction('ouvre Atlas et supprime la note')).toBe('external');
    expect(classifyAssistantAction('montre-moi une image du cœur')).toBe('image');
    expect(classifyAssistantAction('cherche sur le web puis ouvre Atlas')).toBe('web');
    expect(skipsConfirm('other', new Set())).toBe(false);
  });
});
