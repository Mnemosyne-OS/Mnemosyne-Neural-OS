// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { alertWords, announceSentence } from './guardMessages';

const t = (k: string) => `T(${k})`;

describe('what Sentinel says and shows', () => {
  it('a preset is written in the app language', () => {
    expect(announceSentence({ announcePreset: 'fun', announceText: 'ignored' }, t)).toBe('T(guard.msg.voice.fun)');
    expect(alertWords({ alertPreset: 'firm', alertTitle: 'x', alertText: 'y' }, t))
      .toEqual({ title: 'T(guard.msg.alert.firm.title)', text: 'T(guard.msg.alert.firm.text)' });
  });

  it('custom uses the person\'s own words', () => {
    expect(announceSentence({ announcePreset: 'custom', announceText: '  Bonjour toi  ' }, t)).toBe('Bonjour toi');
    expect(alertWords({ alertPreset: 'custom', alertTitle: 'Stop', alertText: '' }, t)).toEqual({ title: 'Stop', text: '' });
  });

  it('an empty custom text falls back to serious, never silence', () => {
    expect(announceSentence({ announcePreset: 'custom', announceText: '   ' }, t)).toBe('T(guard.msg.voice.serious)');
    expect(alertWords({ alertPreset: 'custom', alertTitle: '', alertText: ' ' }, t).title).toBe('T(guard.msg.alert.serious.title)');
  });
});
