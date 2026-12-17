// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * attachmentUtils.test.ts — the paste/drop data-URL seam (field 2026-08-24).
 * An image copied or dragged inside the app travels as its `data:` src; it
 * must become a typed attachment the model actually sees, never a base64
 * dump in the composer input.
 */
import { describe, it, expect } from 'vitest';
import { dataUrlToMediaAttachment } from './attachmentUtils';

describe('dataUrlToMediaAttachment', () => {
  it('turns an image data URL into a typed image attachment', () => {
    const att = dataUrlToMediaAttachment('data:image/webp;base64,AAAA');
    expect(att).toMatchObject({ kind: 'image', mimeType: 'image/webp', dataBase64: 'AAAA', name: 'pasted-image' });
  });

  it('turns a video data URL into a video attachment, and honors the caller name', () => {
    const att = dataUrlToMediaAttachment('data:video/mp4;base64,BBBB', 'dropped-image');
    expect(att).toMatchObject({ kind: 'video', mimeType: 'video/mp4', name: 'dropped-image' });
  });

  it('tolerates whitespace/newlines inside the payload (clipboard wrapping)', () => {
    const att = dataUrlToMediaAttachment('data:image/png;base64,AA\nAA BB\r\nCC==');
    expect(att?.dataBase64).toBe('AAAABBCC==');
  });

  it('ordinary text, non-media data URLs and empty payloads stay text', () => {
    expect(dataUrlToMediaAttachment('regarde cette image stp')).toBeNull();
    expect(dataUrlToMediaAttachment('data:text/plain;base64,AAAA')).toBeNull();
    expect(dataUrlToMediaAttachment('data:application/pdf;base64,AAAA')).toBeNull();
    expect(dataUrlToMediaAttachment('data:image/png;base64,')).toBeNull();
    expect(dataUrlToMediaAttachment('')).toBeNull();
  });

  it('an oversize payload is refused, never truncated', () => {
    const huge = 'A'.repeat(8 * 1024 * 1024 + 1);
    expect(dataUrlToMediaAttachment(`data:image/png;base64,${huge}`)).toBeNull();
  });
});
