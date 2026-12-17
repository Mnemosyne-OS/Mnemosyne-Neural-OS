// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mediapipeAssets — where the tracker's binaries actually are, resolved the
 * SAME way every other Vite asset in this renderer resolves.
 *
 * 🚨 Deliberately not `FilesetResolver.forVisionTasks('/some/path')`. That call
 * needs a base URL string built by hand, and Electron's packaged renderer is
 * loaded through `loadFile()` — a root-absolute string like `/mediapipe/wasm`
 * is a bet on how Chromium resolves paths under a `file://` document, decided
 * without a packaged build to check it against. A `?url` import sidesteps the
 * bet entirely: Vite rewrites it to whatever URL this build already uses for
 * every other asset, dev server or packaged app, because it IS that mechanism.
 *
 * Only the SIMD build is imported. Electron's bundled Chromium has shipped
 * WASM SIMD unconditionally for years, so the non-SIMD fallback and the
 * `_module_internal` (ESM-modularised) variant MediaPipe also ships are dead
 * weight here — importing them would double what this feature adds to the
 * installer for a code path nothing on the supported platform list takes.
 *
 * @module components/canvas/gesture/mediapipeAssets
 */
// 🪤 The package's `exports` map serves these WITHOUT a `wasm/` prefix — the
// subpath actually on disk (`wasm/vision_wasm_internal.js`) is not one Node's
// package encapsulation allows importing directly.
import wasmLoaderUrl from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryUrl from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import handLandmarkerModelUrl from '../../../assets/gesture/hand_landmarker.task?url';
// BlazeFace short range (MediaPipe, Apache-2.0, 230 KB): finds the faces whose
// box the hand tracker is not allowed to call a hand (handObservation.ts).
import faceDetectorModelUrl from '../../../assets/gesture/blaze_face_short_range.tflite?url';
// Face Landmarker (MediaPipe, Apache-2.0, 3.7 MB): the 478 points of a face, read once per
// portrait turned into a backdrop face (portraitFromPhoto, doc 180 §11), never per frame.
import faceLandmarkerModelUrl from '../../../assets/gesture/face_landmarker.task?url';

/** Handed straight to `HandLandmarker.createFromOptions`. Built by hand rather
 *  than through `FilesetResolver` — see the module header. */
export const GESTURE_WASM_FILESET = {
  wasmLoaderPath: wasmLoaderUrl,
  wasmBinaryPath: wasmBinaryUrl,
};

export { handLandmarkerModelUrl, faceDetectorModelUrl, faceLandmarkerModelUrl };
