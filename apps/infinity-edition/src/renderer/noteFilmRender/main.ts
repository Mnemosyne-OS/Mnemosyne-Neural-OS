// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The VideoNote "Velvet" page (doc 245 §9.1, §10): drawn in a hidden,
 * offscreen window by main, never shown. Main hands the film over through
 * `window.__filmFeed`, waits for `window.sceneReady` (or `window.sceneError`),
 * then calls `window.__filmSeek(t)` for every frame and captures the paint.
 *
 * The page's whole surface is those four names. It has no network: fonts
 * are local and images arrive inlined as `data:` URLs.
 *
 * @module noteFilmRender/main
 */
import { checkFeed, type NoteFilmFeed } from './noteFilmFormat';
import { createVelvetRenderer, type VelvetImage } from './velvet';

/** The hooks main's capture reads (avatarFilm/avatarFilmWindow.ts). Kept local: the avatar page declares its own. */
interface NoteFilmWindow {
  __filmFeed?: (data: unknown) => void;
  __filmSeek?: (t: number) => void;
  sceneReady?: boolean;
  sceneError?: string;
}

const hooks = window as unknown as NoteFilmWindow;

/** How long fonts and images may take before the page gives up by name. */
const PREPARE_TIMEOUT_MS = 60_000;

function fail(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[NOTE-FILM] ${message}`);
  hooks.sceneError = message || 'NOTE_FILM_FAILED';
}

/** Decodes one inlined image; a broken one fails the film by its scene's name. */
async function decodeImage(id: string, src: string): Promise<VelvetImage> {
  const img = new Image();
  img.decoding = 'sync';
  img.src = src;
  try {
    await img.decode();
  } catch (err) {
    throw new Error(`IMAGE_DECODE_FAILED: ${id}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!(img.naturalWidth > 0) || !(img.naturalHeight > 0)) throw new Error(`IMAGE_EMPTY: ${id}`);
  return img;
}

/** Sizes the page and its canvas to the film, never to the window or the screen. */
function sizePage(width: number, height: number): HTMLCanvasElement {
  const canvas = document.getElementById('stage');
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('STAGE_MISSING');
  canvas.width = width;
  canvas.height = height;
  const style = document.createElement('style');
  style.textContent = `html, body { width: ${width}px; height: ${height}px; } #stage { width: ${width}px; height: ${height}px; }`;
  document.head.appendChild(style);
  return canvas;
}

async function prepare(data: unknown): Promise<void> {
  const refused = checkFeed(data);
  if (refused) throw new Error(refused);
  const { film, voice } = data as NoteFilmFeed;
  const canvas = sizePage(film.width, film.height);
  const images = new Map<string, VelvetImage>();
  const work = (async () => {
    await document.fonts.ready;
    for (const sc of film.scenes) {
      if (sc.type === 'image' && sc.image) images.set(sc.id, await decodeImage(sc.id, sc.image));
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`NOTE_FILM_PREPARE_TIMEOUT: fonts and images not ready after ${PREPARE_TIMEOUT_MS / 1000} s`)), PREPARE_TIMEOUT_MS);
  });
  try {
    await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
  const renderer = createVelvetRenderer(canvas, film, voice ?? null, images);
  hooks.__filmSeek = (t: number) => {
    try {
      renderer.draw(t);
    } catch (err) {
      fail(err);
      throw err;
    }
  };
  renderer.draw(0);
  hooks.sceneReady = true;
}

let fed = false;
hooks.__filmFeed = (data: unknown) => {
  if (fed) {
    fail(new Error('FEED_TWICE: the film was already handed over'));
    return;
  }
  fed = true;
  prepare(data).catch(fail);
};
