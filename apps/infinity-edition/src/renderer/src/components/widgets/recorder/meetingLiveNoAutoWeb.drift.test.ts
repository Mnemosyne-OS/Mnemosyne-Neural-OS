// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ⛔ No web search ever starts by itself during a meeting (doc 154 §9): what
 * the other participants say would leave for a search engine. The pill
 * clicked by the person is the consent, one pill at a time. Read as TEXT — a
 * guard on the modules of lot 9, not a proof about everything they import.
 *
 *  - the live view (main) and the card's publisher (renderer) reach neither
 *    the web, nor a model, nor the browser;
 *  - `web.search` and `capture.browserOpen` are called in ONE module,
 *    `meetingLiveSearch`;
 *  - in the row, the web search is called only from `askWeb` (its button) and
 *    the browser only from `open`; the effect that runs on a pill click asks
 *    the memory and nothing else.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..', '..', '..', '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');

const QUIET = [
  'main/recorder/liveTranscript.ts',
  'main/recorder/liveWindow.ts',
  'main/recorder/liveTopics.ts',
  'renderer/src/components/widgets/recorder/meetingLiveCard.ts',
  'renderer/src/components/widgets/recorder/meetingLivePublish.ts',
  'renderer/src/components/widgets/recorder/useMeetingLiveCard.ts',
  'renderer/src/components/widgets/recorder/LiveToggle.tsx',
];
const SEARCH_MODULE = 'renderer/src/components/canvas/cockpit/meetingLiveSearch.ts';
const ROW = 'renderer/src/components/canvas/cockpit/MeetingLiveRow.tsx';

const OUT = /\bfetch\(|hostFetch|XMLHttpRequest|net\.request|socialFetch|\.infer\(|\.chat\(|webSearch|web\.search|browserOpen|openExternal|searchTermOnWeb|openInCaptureBrowser/;

/** The body of `const name = async (…) => { … };` in a source text. */
function arrowBody(text: string, name: string): string {
  const at = text.indexOf(`const ${name} = async`);
  if (at < 0) return '';
  const open = text.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') { depth -= 1; if (depth === 0) return text.slice(open, i + 1); }
  }
  return '';
}

describe('the live view never searches by itself', () => {
  it('the live pipeline reaches neither the web, nor a model, nor the browser', () => {
    for (const f of QUIET) {
      const text = read(f);
      expect(text.length, f).toBeGreaterThan(200);
      expect(OUT.test(text), f).toBe(false);
    }
  });

  it('web.search and browserOpen live in one module', () => {
    const text = read(SEARCH_MODULE);
    expect(text).toContain('window.mnemo.web.search(');
    expect(text).toContain('window.mnemo.capture.browserOpen(');
    // The pill is the prepared query: no model rewrite.
    expect(text).toMatch(/web\.search\(term, term\)/);
    expect(/web\.search|browserOpen/.test(read(ROW))).toBe(false);
  });

  it('in the row, the web is asked from its button only, and the click effect asks the memory only', () => {
    const row = read(ROW);
    expect(row.split('searchTermOnWeb(').length - 1).toBe(1);
    expect(arrowBody(row, 'askWeb')).toContain('searchTermOnWeb(term)');
    expect(row.split('openInCaptureBrowser(').length - 1).toBe(1);
    expect(arrowBody(row, 'open')).toContain('openInCaptureBrowser(target)');
    const effect = row.slice(row.indexOf('useEffect('), row.indexOf('}, [term]);'));
    expect(effect).toContain('recallTerm(term)');
    expect(/searchTermOnWeb|openInCaptureBrowser/.test(effect)).toBe(false);
  });

  it('the guard bites on a line that would reach out', () => {
    expect(OUT.test('await window.mnemo.web.search(x)')).toBe(true);
    expect(OUT.test('void searchTermOnWeb(topic)')).toBe(true);
    expect(OUT.test('modelManager.infer(x)')).toBe(true);
  });
});
