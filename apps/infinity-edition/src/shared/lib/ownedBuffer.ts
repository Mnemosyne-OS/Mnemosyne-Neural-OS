// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shared/lib/ownedBuffer.ts — typed arrays known to sit on a plain `ArrayBuffer`.
 *
 * Since TypeScript 5.7 the typed arrays are generic over their backing store:
 * a bare `Uint8Array` means `Uint8Array<ArrayBufferLike>`, which may be a
 * `SharedArrayBuffer`, and `Blob`, `Response`, `ImageData`, `copyToChannel`
 * and the `AnalyserNode` getters refuse it. What `new Uint8Array(n)`,
 * `new Uint8Array(arrayBuffer)` or `.slice()` returns is `Uint8Array<ArrayBuffer>`.
 *
 * 🪤 The app's own compiler is pinned at 5.6.3, where the typed arrays are not
 * generic and `Uint8Array<ArrayBuffer>` is itself an error (TS2315), while the
 * root's 5.9.3 checks the same files. These aliases are written without type
 * arguments, as the return type of `slice()`: `Uint8Array<ArrayBuffer>` on
 * 5.7+, plain `Uint8Array` on 5.6. Same code, clean under both.
 */

/** Bytes over a plain `ArrayBuffer`: what `new Uint8Array(…)` and `.slice()` give. */
export type OwnedBytes = ReturnType<Uint8Array['slice']>;

/** Float samples over a plain `ArrayBuffer`: what `new Float32Array(…)` and `.slice()` give. */
export type OwnedFloats = ReturnType<Float32Array['slice']>;

/** Clamped pixels over a plain `ArrayBuffer`: what `new Uint8ClampedArray(…)` gives. */
export type OwnedClampedBytes = ReturnType<Uint8ClampedArray['slice']>;

/**
 * Bytes that crossed a boundary typed loosely (an IPC payload, a Node `Buffer`)
 * handed on as {@link OwnedBytes}, without copying them. Only for bytes that are
 * never a `SharedArrayBuffer` view: Electron's structured clone and Node's file
 * reads both produce plain `ArrayBuffer`s. The one cast lives here, not at
 * every call site.
 */
export function asOwnedBytes(bytes: Uint8Array): OwnedBytes {
  return bytes as OwnedBytes;
}
