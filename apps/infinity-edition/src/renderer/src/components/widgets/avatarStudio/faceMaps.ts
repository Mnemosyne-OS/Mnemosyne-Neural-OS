// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * faceMaps — the density maps a face's thumbnail draws from (doc 180 §10):
 * each free face's map fetched only when its thumbnail draws (portraitMaps), and a print of a
 * map so two versions of the same face never share a tile. Values only, no
 * component.
 *
 * @module widgets/avatarStudio/faceMaps
 */
import type { PortraitShape } from '@mnemosyne_os/avatar/portraitIds';
import { loadPortraitMap } from '@mnemosyne_os/avatar/portraitMaps';

/** A density map and its colours, as a portrait module or a saved spec carries them. */
export interface FaceMap { b64: string; rgb?: string; w: number; h: number }

/** A free face's map, fetched once and shared with the scene that wears it (portraitMaps). */
export const builtInMap = (face: PortraitShape): Promise<FaceMap> => loadPortraitMap(face);

/** A short print of a map (FNV-1a over all of it): two versions of the same face never share one. */
export function mapPrint(b64: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < b64.length; i++) { h ^= b64.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/** A base64 string as bytes, by a plain loop: `Uint8Array.from(atob(s), fn)` calls a function per byte. */
function bytesOf(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** A map's cells and colours as bytes. */
export interface MapBytes { cells: Uint8Array; rgb: Uint8Array | null }

const decoded = new WeakMap<FaceMap, MapBytes>();

/**
 * A map's bytes, decoded once per map object. The catalogue and the face picker
 * draw the same faces: decoded at each thumbnail, the studio's opening decoded
 * every map twice and froze the board (674 ms measured on 2026-10-28, doc 181
 * §11.7). Portrait maps and robot maps are cached objects, so the key holds.
 */
export function mapBytes(m: FaceMap): MapBytes {
  let bytes = decoded.get(m);
  if (!bytes) {
    bytes = { cells: bytesOf(m.b64), rgb: m.rgb ? bytesOf(m.rgb) : null };
    decoded.set(m, bytes);
  }
  return bytes;
}

/** A thumbnail's size, CSS pixels: a portrait's 3:4 and a little taller. */
export const THUMB_W = 72, THUMB_H = 104;
