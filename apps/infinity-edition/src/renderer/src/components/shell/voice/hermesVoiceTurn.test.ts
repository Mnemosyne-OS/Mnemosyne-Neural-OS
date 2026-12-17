// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * What the orb says while it follows a Hermes run: transitions only, a
 * receipt that is speech and not a log, images that become stickers.
 */
import { describe, it, expect } from 'vitest';
import { announceRun, followedRun, productionsIn, spokenReceipt, startRefusal, RECEIPT_MAX_CHARS, type HermesRunView } from './hermesVoiceTurn';

const t = (key: string, vars?: Record<string, string | number>) =>
  vars ? `${key}:${Object.values(vars).join('|')}` : key;

function view(over: Partial<HermesRunView> = {}): HermesRunView {
  return {
    runId: 'r1', input: 'x', status: 'running', startedAt: '2026-09-23T10:00:00Z', lastEventAt: '2026-09-23T10:00:01Z',
    approval: null, approvalTimeoutSec: 300, output: '', error: null, log: [], stream: 'live', ...over,
  };
}

describe('productionsIn', () => {
  it('reads MEDIA tags (quoted and bare), quoted paths and bare prose paths, every kind, once each', () => {
    const out = 'Here MEDIA:"C:\\out\\a b.png" and MEDIA:/tmp/c.jpg. Also MEDIA:"C:\\out\\A B.PNG", the report `C:\\Users\\t\\rapport Q3.md`, a clip at /home/t/out/clip.mp4 and a voice note /tmp/x/note.ogg.';
    expect(productionsIn(out)).toEqual([
      { path: 'C:\\out\\a b.png', name: 'a b.png', kind: 'image', mime: 'image/png' },
      { path: '/tmp/c.jpg', name: 'c.jpg', kind: 'image', mime: 'image/jpeg' },
      { path: 'C:\\Users\\t\\rapport Q3.md', name: 'rapport Q3.md', kind: 'document', mime: 'text/markdown' },
      { path: '/home/t/out/clip.mp4', name: 'clip.mp4', kind: 'video', mime: 'video/mp4' },
      { path: '/tmp/x/note.ogg', name: 'note.ogg', kind: 'audio', mime: 'audio/ogg' },
    ]);
  });
  it('an unknown extension, a URL and a bare drive letter are not productions', () => {
    expect(productionsIn('see /x/tool.exe, https://x.io/a.md and C: drive')).toEqual([]);
  });
  it('no pointer → nothing', () => {
    expect(productionsIn('just words')).toEqual([]);
  });
});

describe('spokenReceipt', () => {
  it('drops tags, code, tables, URLs and marks; turns line breaks into sentence ends', () => {
    const r = spokenReceipt('# Fait\nJ\'ai créé **le fichier**.\nMEDIA:"C:\\x.png"\n```\ncode\n```\n| a | b |\nVoir https://x.io/a');
    expect(r).toBe('Fait. J\'ai créé le fichier. Voir');
  });
  it('caps a long receipt at a sentence end and says nothing for an all-code output', () => {
    const long = Array.from({ length: 100 }, (_, i) => `Phrase ${i} un peu longue.`).join(' ');
    const r = spokenReceipt(long);
    expect(r.length).toBeLessThanOrEqual(RECEIPT_MAX_CHARS);
    expect(r.endsWith('.')).toBe(true);
    expect(spokenReceipt('```\nx\n```')).toBe('');
    // Field 2026-09-23 21:50: an output that opens with a line break said « terminé. . Voici ».
    expect(spokenReceipt('\n\nVoici une image.')).toBe('Voici une image.');
  });
});

describe('announceRun', () => {
  const start = followedRun(view({ status: 'queued' }), 1_000);

  it('says nothing while the status does not change', () => {
    const a = announceRun(start, view({ status: 'queued' }), t);
    expect(a).toMatchObject({ spoken: null, terminal: false, files: [] });
    const b = announceRun(a.next, view({ status: 'running' }), t);
    expect(b.spoken).toBeNull();
    const c = announceRun(b.next, view({ status: 'running' }), t);
    expect(c.spoken).toBeNull();
  });

  it('speaks the approval ONCE — the answer is a click on the card, never a word here', () => {
    const a = announceRun(start, view({ status: 'waiting_for_approval', approval: { requestId: 'q', command: 'rm -rf x', description: 'recursive delete', choices: ['once', 'deny'], smartDenied: false, receivedAt: 'now' } }), t);
    expect(a.spoken).toBe('voiceAgent.hermes.waiting');
    expect(a.terminal).toBe(false);
    const b = announceRun(a.next, view({ status: 'waiting_for_approval' }), t);
    expect(b.spoken).toBeNull();
  });

  it('a completed run is terminal, reads its receipt, and hands over its files', () => {
    const a = announceRun(start, view({ status: 'completed', output: 'Voilà ton chat.\nMEDIA:"C:\\img\\cat.png"' }), t);
    expect(a.spoken).toBe('voiceAgent.hermes.doneWith:Voilà ton chat.');
    expect(a.terminal).toBe(true);
    expect(a.files).toEqual([{ path: 'C:\\img\\cat.png', name: 'cat.png', kind: 'image', mime: 'image/png' }]);
  });

  it('a completed run with nothing to read says done, plainly', () => {
    const a = announceRun(start, view({ status: 'completed', output: '```\nls\n```' }), t);
    expect(a.spoken).toBe('voiceAgent.hermes.done');
  });

  it('failed and cancelled are terminal and named — a failure says WHY when the reason is one the person can act on', () => {
    expect(announceRun(start, view({ status: 'failed', error: 'boom' }), t)).toMatchObject({ spoken: 'voiceAgent.hermes.failedWith:boom', terminal: true });
    expect(announceRun(start, view({ status: 'failed', error: null }), t)).toMatchObject({ spoken: 'voiceAgent.hermes.failed' });
    // Field 2026-09-23 22:37: three 429s from the brain proxy, the day's token cap.
    expect(announceRun(start, view({ status: 'failed', error: 'HTTP 429: Daily token cap reached — raise it in the MnemoHermes cockpit settings' }), t)).toMatchObject({ spoken: 'voiceAgent.hermes.failedCap' });
    expect(announceRun(start, view({ status: 'failed', error: 'Invalid gateway API key (API_SERVER_KEY)' }), t)).toMatchObject({ spoken: 'voiceAgent.hermes.failedAuth' });
    // Verifier pass, doc 123: the call cap and a provider's rate limit are not the token cap.
    expect(announceRun(start, view({ status: 'failed', error: 'HTTP 429: Daily call cap reached — raise it in the MnemoHermes cockpit settings' }), t)).toMatchObject({ spoken: 'voiceAgent.hermes.failedCallCap' });
    expect(announceRun(start, view({ status: 'failed', error: 'HTTP 429: rate limit exceeded for gemini-2.5-flash' }), t)).toMatchObject({ spoken: 'voiceAgent.hermes.failedWith:HTTP 429: rate limit exceeded for gemini-2.5-flash' });
    expect(announceRun(start, view({ status: 'failed', error: 'author of the file is unknown' }), t)).toMatchObject({ spoken: 'voiceAgent.hermes.failedWith:author of the file is unknown' });
    expect(announceRun(start, view({ status: 'cancelled' }), t)).toMatchObject({ spoken: 'voiceAgent.hermes.stopped', terminal: true });
  });

  it('a silence is said once, and following goes on (the run may still finish)', () => {
    const a = announceRun(start, view({ status: 'running', stream: 'lost' }), t);
    expect(a).toMatchObject({ spoken: 'voiceAgent.hermes.lost', terminal: false });
    const b = announceRun(a.next, view({ status: 'running', stream: 'lost' }), t);
    expect(b.spoken).toBeNull();
    const c = announceRun(b.next, view({ status: 'completed', output: 'ok' }), t);
    expect(c.spoken).toBe('voiceAgent.hermes.doneWith:ok');
  });

  it('a run the registry forgot ends the follow with the silence line, once', () => {
    const a = announceRun(start, null, t);
    expect(a).toMatchObject({ spoken: 'voiceAgent.hermes.lost', terminal: true });
    expect(announceRun(a.next, null, t).spoken).toBeNull();
  });
});

describe('startRefusal', () => {
  it('names the gateway, the install, or a plain refusal', () => {
    expect(startRefusal('GATEWAY_NOT_RUNNING', t)).toBe('voiceAgent.hermes.noGateway');
    expect(startRefusal('NOT_INSTALLED', t)).toBe('voiceAgent.hermes.notInstalled');
    expect(startRefusal('EMPTY_INPUT', t)).toBe('voiceAgent.hermes.refused');
    expect(startRefusal(undefined, t)).toBe('voiceAgent.hermes.refused');
  });
});
