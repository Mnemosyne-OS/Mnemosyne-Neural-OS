// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * splatRemember — « Garder en mémoire » on an object of Objets 3D (doc 163
 * §10): the object's note and thumbnail go to the capture flow (doc 87, door
 * `splat`), which asks the person which vault, or uses the vault they told it
 * to remember for this door. One gesture, one object; nothing enters on its
 * own (doc 79).
 *
 * Runs in the shell's window: the object's folder is read from main here and
 * written into the note, never handed to the cartridge's frame.
 * @module lib/splatRemember
 */
import { withIpcTimeout } from './ipcTimeout';
import { translate } from '../i18n/useI18n';
import { requestCaptureFlow, type CaptureDoorDetail } from '../components/canvas/captureDoorEvent';
import type { CaptureItem } from '../components/canvas/dropItems';
import { buildSplatNote, nameFromId, noteFieldsFromManifest, noteFileName, thumbFileName } from './splatMemory';

/** A thumbnail is one frame of the video (tens of KB): one piece, a few at most. */
const MAX_THUMB_PIECES = 4;

type Splat = Window['mnemo']['splat'];

/** UTF-8 text as base64, without `btoa`'s Latin-1 limit (a French note has accents). */
function textBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** A whole small file of the object, base64; null when it cannot be read (said in the log). */
async function readWhole(splat: Splat, id: string, file: string): Promise<string | null> {
  const parts: string[] = [];
  let offset = 0;
  for (let n = 0; n < MAX_THUMB_PIECES; n++) {
    const r = await withIpcTimeout(splat.read(id, file, offset), 'splat.read');
    if (!r?.success || !r.data) {
      console.warn(`[splat] ${file} of ${id} unreadable:`, r?.error);
      return null;
    }
    parts.push(r.data.base64);
    offset = r.data.offset + r.data.length;
    if (r.data.length === 0 || offset >= r.data.total) {
      // Each piece is its own base64 (padded): join the bytes, never the strings.
      const only = parts[0];
      if (parts.length === 1) return only ?? null;
      return btoa(parts.map((p) => atob(p)).join(''));
    }
  }
  console.warn(`[splat] ${file} of ${id} is larger than ${MAX_THUMB_PIECES} pieces: left out`);
  return null;
}

/**
 * Hand the object to the capture flow. Throws NO_SUCH_OBJECT for an id the
 * library does not list, NO_BOARD when no capture flow took it. Answers
 * whether the thumbnail went too, so the app can say it.
 */
export async function rememberSplat(id: string, splat: Splat = window.mnemo.splat): Promise<{ handed: boolean; withThumbnail: boolean }> {
  const list = await withIpcTimeout(splat.list(), 'splat.list');
  if (!list?.success || !list.data) throw new Error(list?.error || 'splat.list failed');
  const entry = list.data.objects.find((o) => o.id === id);
  if (!entry) throw new Error('NO_SUCH_OBJECT');
  if (!list.data.root) throw new Error('NO_OBJECT_FOLDER');

  const manifestB64 = await readWhole(splat, id, 'manifest.json');
  let manifest: unknown = null;
  if (manifestB64) {
    try {
      manifest = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(manifestB64), (c) => c.charCodeAt(0))));
    } catch (err) {
      // The library's own numbers stand in for the manifest's below.
      console.warn(`[splat] manifest of ${id} unreadable, the note uses the library's numbers:`, err);
    }
  }
  const fields = noteFieldsFromManifest(manifest);
  const sep = list.data.root.includes('\\') ? '\\' : '/';
  const note = buildSplatNote({
    id,
    name: nameFromId(id),
    ...fields,
    createdAt: fields.createdAt ?? entry.createdAt,
    quality: fields.quality ?? entry.quality,
    coverageDeg: fields.coverageDeg ?? entry.coverageDeg,
    framesKept: fields.framesKept ?? entry.framesKept,
    posesPlaced: fields.posesPlaced ?? entry.posesPlaced,
    folder: `${list.data.root}${sep}${id}`,
  }, translate);

  const items: CaptureItem[] = [{ bytesBase64: textBase64(note), suggestedName: noteFileName(id), mime: 'text/markdown' }];
  const thumb = entry.thumb ? await readWhole(splat, id, entry.thumb) : null;
  if (thumb) items.push({ bytesBase64: thumb, suggestedName: thumbFileName(id), mime: 'image/jpeg', hint: 'image' });
  const detail: CaptureDoorDetail = { items, door: 'splat' };
  requestCaptureFlow(detail);
  // No board in this window (a cartridge in its own window): nothing would ask
  // which vault, so it is said rather than reported as handed over.
  if (!detail.claimed) throw new Error('NO_BOARD');
  return { handed: true, withThumbnail: !!thumb };
}
