// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * utf8Base64 — text to base64, as UTF-8.
 *
 * 🪤 `btoa` alone does NOT simply fail on accents, which is what makes it
 * dangerous: "é" is U+00E9, fits in latin1, and comes out as the WRONG BYTE
 * with no error at all — the file lands in the vault mojibaked. It only throws
 * above U+00FF, so a note with a dash or any non-Latin script crashes while a
 * French one is quietly corrupted. Both are fixed by encoding first.
 *
 * Out of SummaryPanel (doc 112) when the evening journal (doc 154 lot 6)
 * needed the same door; the capture review, the reader's speech and the orb
 * used their own copies until the verifier pass of doc 154: one encoder now,
 * so no two doors encode differently.
 *
 * @module lib/utf8Base64
 */
/**
 * Bytes → base64. `String.fromCharCode(...bytes)` blows the argument limit on
 * a long buffer (a minute of PCM is ~2.6 MB), so the binary string is built in
 * blocks.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const BLOCK = 0x8000;
  for (let i = 0; i < bytes.length; i += BLOCK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + BLOCK));
  }
  return btoa(bin);
}

/** UTF-8 text → base64. */
export function toBase64Utf8(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}
