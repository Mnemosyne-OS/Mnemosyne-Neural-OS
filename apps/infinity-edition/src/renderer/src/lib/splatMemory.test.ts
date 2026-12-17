// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  MAX_SPLAT_CHIPS, buildSplatNote, nameFromId, noteFieldsFromManifest, noteFileName, openIntentId, splatObjectsOf, thumbFileName,
  type SplatNoteInput,
} from './splatMemory';

/** Echoes the key and its values, so a test reads which sentence was asked for. */
const tr = (key: string, p?: Record<string, string | number>) => `${key}${p ? ` ${JSON.stringify(p)}` : ''}`;

const boots: SplatNoteInput = {
  id: '20261021-103903-Bottines-salon', name: 'Bottines salon', createdAt: '2026-10-21T10:39:03',
  video: 'WhatsApp Video.mp4', quality: 'preview', trainSteps: 10000, coverageDeg: 350,
  framesTotal: 847, framesKept: 85, posesPlaced: 85, folder: 'C:\\g\\splats\\20261021-103903-Bottines-salon',
};

describe('the note of a 3D object', () => {
  it('names the object, its date in the form the timeline reads, the video, the measures and the folder', () => {
    const note = buildSplatNote(boots, tr);
    const lines = note.split('\n');
    expect(lines[0]).toBe('# splatMemory.title {"name":"Bottines salon"}');
    expect(lines[1]).toBe('mnemo-splat:20261021-103903-Bottines-salon');
    expect(note).toContain('Date: 2026/10/21');
    expect(note).toContain('splatMemory.video {"video":"WhatsApp Video.mp4"}');
    expect(note).toContain('splatMemory.qualitySteps {"quality":"splatMemory.qualityQuick","steps":10000}');
    expect(note).toContain('splatMemory.coverage {"deg":350}');
    expect(note).toContain('splatMemory.frames {"kept":85,"total":847}');
    expect(note).toContain('splatMemory.placed {"placed":85}');
    expect(note).toContain('C:\\\\g\\\\splats\\\\20261021-103903-Bottines-salon');
    // One heading only: a second one would cut the note into two chronicles (doc 57 §9).
    expect(lines.filter((l) => l.startsWith('#'))).toHaveLength(1);
  });

  it('leaves out a line nobody measured, never writes a 0 for it', () => {
    const note = buildSplatNote({ ...boots, createdAt: null, video: null, quality: null, coverageDeg: null, framesTotal: null, posesPlaced: null }, tr);
    expect(note).not.toMatch(/Date:|splatMemory\.(video|quality|coverage|frames|placed)/);
    expect(note).toContain('splatMemory.folder');
    expect(buildSplatNote({ ...boots, trainSteps: null, quality: 'full' }, tr)).toContain('splatMemory.quality {"quality":"splatMemory.qualityFull"}');
  });

  it('reads a manifest as far as it can, the video by its name only', () => {
    expect(noteFieldsFromManifest({
      video: 'C:\\Users\\t\\Videos\\Bottines.mp4', quality: 'full', createdAt: '2026-10-21T10:39:03.000Z',
      frames: { total: 847, kept: 85 }, posesPlaced: 85, coverageDeg: 350, trainSteps: 30000,
    })).toEqual({ video: 'Bottines.mp4', quality: 'full', createdAt: '2026-10-21T10:39:03.000Z', framesTotal: 847, framesKept: 85, posesPlaced: 85, coverageDeg: 350, trainSteps: 30000 });
    expect(noteFieldsFromManifest('{ not json')).toEqual({ video: null, quality: null, createdAt: null, framesTotal: null, framesKept: null, posesPlaced: null, coverageDeg: null, trainSteps: null });
    expect(noteFieldsFromManifest({ createdAt: 'yesterday', coverageDeg: NaN, video: '/v/' }).createdAt).toBeNull();
  });

  it('names its files by the object, and the object by its video', () => {
    expect(noteFileName('20261021-103903-Bottines-salon')).toBe('3d-object-20261021-103903-Bottines-salon.md');
    expect(thumbFileName('x')).toBe('3d-object-x.jpg');
    expect(nameFromId('20261021-103903-Bottines-salon')).toBe('Bottines salon');
    expect(nameFromId('20261021-103903')).toBe('20261021-103903');
  });
});

describe('a recalled object in the chat', () => {
  it('is found by the marker under the title, or by the file name of a note or a thumbnail', () => {
    const found = splatObjectsOf(
      [
        { text: '# Objet 3D : Bottines salon\nmnemo-splat:20261021-103903-Bottines-salon\n\nDate: 2026/10/21', filePath: 'C:\\v\\whatever.md' },
        { text: 'a note about vases', filePath: 'C:\\v\\3d-object-20261022-090000-Vase_1.md' },
        { text: 'nothing here', filePath: 'C:\\v\\boots.md' },
      ],
      [{ filePath: 'C:/v/3d-object-20261023-080000-Pot.jpg' }],
    );
    expect(found.map((f) => f.id)).toEqual(['20261021-103903-Bottines-salon', '20261022-090000-Vase', '20261023-080000-Pot']);
    expect(found[0]!.intent).toBe('open:20261021-103903-Bottines-salon');
  });

  it('once per object, at most three, nothing from an answer without one', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ text: `mnemo-splat:obj-${i}` }));
    expect(splatObjectsOf([...many, { text: 'mnemo-splat:obj-0' }])).toHaveLength(MAX_SPLAT_CHIPS);
    expect(splatObjectsOf([{ text: 'mnemo-splat:a' }], [{ filePath: '/x/3d-object-a.jpg' }])).toHaveLength(1);
    expect(splatObjectsOf(null, null)).toEqual([]);
    expect(splatObjectsOf([{ text: 'mnemo-clio:Q142:1780' }])).toEqual([]);
  });

  it('an intent opens only a folder name', () => {
    expect(openIntentId('open:20261021-103903-Bottines-salon')).toBe('20261021-103903-Bottines-salon');
    expect(openIntentId('open:../..')).toBeNull();
    expect(openIntentId('goto:Q142:1780')).toBeNull();
    expect(openIntentId(42)).toBeNull();
  });
});
