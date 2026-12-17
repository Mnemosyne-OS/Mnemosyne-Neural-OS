// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { retitleMarkdown } from './noteTitle';

describe('retitleMarkdown (doc 31 §14.8)', () => {
  it('changes the front matter title and the first heading, nothing else', () => {
    const before = '---\ntitle: Écoute 2026-10-16 00h22\nsource: "YouTube"\ntags: [youtube]\n---\n# Écoute 2026-10-16 00h22\n\nSource : YouTube\n\n# not the first heading\n';
    expect(retitleMarkdown(before, 'Moteur Ferrari')).toBe('---\ntitle: Moteur Ferrari\nsource: "YouTube"\ntags: [youtube]\n---\n# Moteur Ferrari\n\nSource : YouTube\n\n# not the first heading\n');
  });

  it('a note without front matter: the first heading only', () => {
    expect(retitleMarkdown('intro\n# Old\ntext', 'New')).toBe('intro\n# New\ntext');
  });

  it('an empty title changes nothing, and a title is one line', () => {
    expect(retitleMarkdown('# Old\n', '   ')).toBe('# Old\n');
    expect(retitleMarkdown('# Old\n', 'a\nb')).toBe('# a b\n');
  });
});
