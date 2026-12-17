// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * cspMediaDrift — the renderer must be allowed to play a blob it made itself.
 *
 * 🚨 MEASURED, not reasoned: with the CSP as it shipped, Chromium answered
 *   "Loading media from 'blob:…' violates the following Content Security Policy
 *    directive: "default-src 'self'". Note that 'media-src' was not explicitly
 *    set, so 'default-src' is used as a fallback. The action has been blocked."
 * and the element fired `error` with MediaError.code 4 — which the transcript
 * panel showed as EXCERPT_UNPLAYABLE, on a WAV that was byte-perfect.
 *
 * 🪤 No unit test can see this and none ever will: jsdom has no CSP, the slice
 * is valid on disk, and every OTHER sound in the app goes through Web Audio,
 * which `media-src` does not govern. So `<audio>` was the first thing to ever
 * exercise this directive, and its absence had been harmless until then. This
 * file is the only thing standing between a future CSP edit and a play button
 * that silently does nothing.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const html = readFileSync(join(__dirname, '..', 'index.html'), 'utf-8');
const csp = /content="([^"]*)"/.exec(
  /<meta http-equiv="Content-Security-Policy"[^>]*>/.exec(html)?.[0] ?? '',
)?.[1] ?? '';

describe('the renderer CSP', () => {
  it('declares media-src at all', () => {
    // Without its own directive it falls back to default-src, and that
    // fallback is the whole bug: nothing in the policy LOOKS wrong.
    expect(csp).toBeTruthy();
    expect(csp).toContain('media-src');
  });

  it('lets an <audio> element load a blob we built ourselves', () => {
    const media = csp.split(';').map(d => d.trim()).find(d => d.startsWith('media-src'));
    expect(media).toBeTruthy();
    // 'self' does NOT cover blob:, and the excerpt player has no other way to
    // hand bytes to an element — they arrive over IPC, never from a URL.
    expect(media).toContain('blob:');
  });

  it('lets the explorer draw and play files through mnemo-media:// (doc 174 §6)', () => {
    // Same silence as the blob: one, by another door: without these two the
    // explorer's thumbnails are broken images and every film a dead player,
    // and the protocol handler in main never even sees the request.
    const directive = (name: string) => csp.split(';').map(d => d.trim()).find(d => d.startsWith(`${name} `)) ?? '';
    expect(directive('img-src')).toContain('mnemo-media:');
    expect(directive('media-src')).toContain('mnemo-media:');
  });
});
