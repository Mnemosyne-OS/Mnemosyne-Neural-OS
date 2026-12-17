// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The film page's first module: the avatar engine as the scene expects it
 * (`window.Face`), and the `FilmData` hook through which main hands the film
 * over (doc 205). Imported before the scene scripts, so both exist when the
 * scene starts.
 *
 * @module filmRender/boot
 */
import * as Face from '../../../../../packages/avatar/film/engine/entry';

interface HandedFilm {
  film: { width?: number; height?: number; colors?: { ground?: string } };
  voice: unknown;
}

declare global {
  interface Window {
    Face: typeof Face;
    FilmData?: () => Promise<HandedFilm>;
    __filmFeed?: (data: HandedFilm) => void;
  }
}

/** The page takes the film's size before the scene builds its layers (the CLI's page server writes the same CSS). */
function sizePage(film: HandedFilm['film']): void {
  const W = Number(film.width) || 1920;
  const H = Number(film.height) || 1080;
  const asked = film.colors?.ground;
  const ground = asked && /^#[0-9a-f]{3,8}$/i.test(asked) ? asked : '#0e0f13';
  const style = document.createElement('style');
  style.textContent = `html, body, #stage { width: ${W}px; height: ${H}px; } #stage { background: ${ground}; }`
    + ` .faceLayer, .faceLayer canvas { width: ${W}px; height: ${H}px; }`;
  document.head.appendChild(style);
}

window.Face = Face;
window.FilmData = () => new Promise<HandedFilm>((resolve) => {
  window.__filmFeed = (data) => {
    sizePage(data.film);
    resolve(data);
  };
});
