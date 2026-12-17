// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * apiSettingsLocalAccess.test.ts — local models must always be reachable.
 *
 * Reported from real use (2026-08-09): "local intelligence is only a fallback — to
 * switch to local-only I have to remove my API keys."
 *
 * That was accurate, and it was a one-way door in BOTH directions. The panel used
 * to render the cloud accordion under `{llmCloud && …}` and the local section under
 * `{!llmCloud && …}`, so whichever kind you had selected, the other list was gone:
 * pick a cloud model and local exists only as a crash fallback; pick a local one and
 * the providers vanish. The single escape hatch was the compact view.
 *
 * A source guard rather than a render test on purpose: the defect is a JSX condition
 * one character wide, it reads as harmless tidying in a diff, and mounting this
 * panel needs the whole settings tree plus the IPC bridge.
 *
 * ⚠️ KNOWN HOLE — this guard does not hold, and the fix is not the obvious one.
 *
 * It forbids `{!llmCloud && …}` BY NAME. Any differently-named gate reinstates the
 * exact regression and passes: `{hasLocalModels && <LocalModelList …}` was tried and
 * went straight through.
 *
 * The obvious repair — anchor `listViewBlock` on the components instead of on
 * comment text, and forbid any `{… && <Component}` — was attempted (2026-08-09) and
 * REVERTED, because it silently made things worse. `<LocalModelList` appears 669
 * characters BEFORE `<LlmAccordion` in this file, and it appears TWICE: once here
 * and once inside the fallback picker below. A block anchored on the accordion
 * therefore checks the fallback picker's copy, so the rewrite passed with a bypass
 * gate in place. Verified by mutation both ways.
 *
 * Whoever fixes this: anchor on the FIRST `<LocalModelList` and end at the fallback
 * section, assert there is exactly one occurrence inside the block, and mutate an
 * arbitrary gate in before believing it. Or mount the panel for real — the reason
 * given above for not doing so is a cost argument, not an impossibility one.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SOURCE = readFileSync(resolve(__dirname, 'ApiSettings.tsx'), 'utf8');

/**
 * Strips comments before matching.
 *
 * Without this the file cannot document its own rule: the comment explaining why
 * `{!llmCloud && …}` is forbidden contains that very string, and the guard fires on
 * its own explanation. A guard that punishes documentation gets deleted.
 */
function code(src: string): string {
  return src.replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/\/\/[^\n]*/g, '');
}

/** The list-view block, between the compact-view branch and the fallback toggle. */
function listViewBlock(): string {
  const start = SOURCE.indexOf('{/* Cloud accordion');
  const end = SOURCE.indexOf('{/* Local fallback toggle */}');
  expect(start, 'the cloud accordion block moved — re-anchor this test').toBeGreaterThan(-1);
  expect(end, 'the fallback toggle moved — re-anchor this test').toBeGreaterThan(start);
  return code(SOURCE.slice(start, end));
}

describe('the model panel offers both routes at once', () => {
  const block = listViewBlock();

  it('renders the local model list unconditionally', () => {
    expect(block).toContain('<LocalModelList');
    expect(block, 'the local list is gated again — a cloud user cannot go local')
      .not.toMatch(/\{\s*!\s*llmCloud\s*&&/);
  });

  it('renders the cloud accordion unconditionally', () => {
    expect(block).toContain('<LlmAccordion');
    // `{llmCloud && …}` here would hide the providers from anyone on a local model.
    expect(block, 'the cloud accordion is gated again — a local user cannot go back')
      .not.toMatch(/\{\s*llmCloud\s*&&\s*\(?\s*\n?\s*<LlmAccordion/);
  });

  it('offers a way to add a custom model in the same place', () => {
    expect(block).toContain('<AddCustomModelForm');
  });

  it('keeps the OR separator, so the two are read as alternatives', () => {
    expect(block).toContain("t('api.col02.or')");
  });
});

describe('the fallback picker stays a fallback', () => {
  const tail = code(SOURCE.slice(SOURCE.indexOf('{/* Local fallback toggle */}')));

  it('is still tied to having a cloud model selected', () => {
    // This one SHOULD be conditional: a local-only setup has nothing to fall back
    // from. The fix above must not have flattened this distinction too.
    expect(tail).toMatch(/\{\s*llmCloud\s*&&/);
  });

  it('lets the user create a custom model from there too', () => {
    // It could list custom models but not add one — the one screen where people
    // actually go looking for "use my own model".
    expect(tail).toContain('<AddCustomModelForm');
  });
});
