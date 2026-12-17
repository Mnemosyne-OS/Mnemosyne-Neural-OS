// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * planeAlpha — can this picture carry transparency?
 *
 * Layering cut-outs on the board only works if the plane above lets the plane
 * below show through, and a plane painted on `--bg-panel` never does: a matted
 * orchid sat on a white rectangle over the picture it was meant to overlap
 * (field 2026-08-28, screenshot).
 *
 * Dropping the plate costs nothing for an opaque picture — it was covered
 * anyway — so the plate goes for everyone. The BORDER is the one that needs an
 * answer, because a hairline rectangle around a floating cut-out is exactly
 * what the cut-out was made to get rid of, while an opaque photograph on a pale
 * board needs its edge drawn.
 *
 * So the question is asked of the FILE, not of a flag someone remembered to
 * set: a PNG declares its colour type in the IHDR chunk, at a fixed offset,
 * thirty-three bytes in. No decode, no canvas, no guess about where the picture
 * came from — an imported sticker answers the same way one of our mattes does.
 *
 * ⚠️ "Can carry alpha", never "is transparent". An RGBA PNG may be perfectly
 * opaque, and this says nothing about that. It is the honest question: a border
 * we keep on an opaque RGBA file is a small cost, a border we drop on one that
 * needed it is a plane you cannot find.
 */

/** Colour types that carry an alpha channel: 4 = grey+alpha, 6 = truecolour+alpha. */
const ALPHA_COLOUR_TYPES = new Set([4, 6]);

/** The PNG signature, as the first bytes of the file. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Where the IHDR colour type sits: 8 signature + 4 length + 4 type + 9 fields. */
const COLOUR_TYPE_OFFSET = 25;

/** Enough base64 characters to cover the header. 4 chars carry 3 bytes. */
const HEADER_B64_CHARS = Math.ceil((COLOUR_TYPE_OFFSET + 1) / 3) * 4;

/**
 * True when the file's own header says it has an alpha channel.
 *
 * False for anything else, including a JPEG, a data URL we cannot read, and a
 * string that is not one — a picture we cannot interrogate keeps its plate,
 * which is the harmless answer of the two.
 */
export function canCarryAlpha(dataUrl: string | undefined): boolean {
  if (!dataUrl || !dataUrl.startsWith('data:image/png;base64,')) return false;
  const b64 = dataUrl.slice('data:image/png;base64,'.length, 'data:image/png;base64,'.length + HEADER_B64_CHARS);
  let head: string;
  try {
    head = atob(b64);
  } catch {
    // Truncated or malformed base64: unreadable, so the plate stays.
    return false;
  }
  if (head.length <= COLOUR_TYPE_OFFSET) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (head.charCodeAt(i) !== PNG_SIGNATURE[i]) return false;
  }
  return ALPHA_COLOUR_TYPES.has(head.charCodeAt(COLOUR_TYPE_OFFSET));
}
