// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettings.localModelLink.test.tsx — the chat's « local model » door after a
 * credit refusal lands on the model it named, selected, with Download under it.
 *
 * 🪤 The cold open is the case that matters: the link is served in the page's
 * first effect, and the next one loads the stored `llmModel`. Without a guard
 * the stored model silently replaced the one the chat recommended.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor } from '@testing-library/react';
import ApiSettings from './ApiSettings';
import { openSettingsAt, consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../lib/settingsDeepLink';
import { LLM_LOCAL_OPTIONS, localModelSizeLabel } from '../api/models.catalog';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

/** Two current local rows whose download sizes differ, so the Download button names one. */
const [STORED, LINKED] = (() => {
  const rows = LLM_LOCAL_OPTIONS.filter(o => !o.legacy && !o.serverOnly && localModelSizeLabel(String(o.value)));
  const a = rows[0]!;
  const b = rows.find(o => localModelSizeLabel(String(o.value)) !== localModelSizeLabel(String(a.value)))!;
  return [a, b];
})();

/** The row button carrying this label (the selected one has the focus border). */
const rowOf = (label: string) => screen.getAllByText(label)
  .map(el => el.closest('button'))
  .find((b): b is HTMLButtonElement => !!b)!;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  consumeSettingsDeepLink();
});
afterEach(() => cleanup());

describe.each([
  ['list view', 'false'],
  ['compact view', 'true'],
])('ApiSettings — a local-model link (%s)', (_name, compact) => {
  beforeEach(() => { localStorage.setItem('mnemo:ai-llm-compact', compact); });

  it('cold open: the linked model wins over the stored one, with its Download button', async () => {
    localStorage.setItem('mnemo:ai-config', JSON.stringify({ llmModel: STORED.value }));
    openSettingsAt({ page: 'api', tab: 'model', localModel: String(LINKED.value) });
    render(<ApiSettings />);

    await waitFor(() => expect(rowOf(LINKED.label).style.border).toContain('var(--border-focus)'));
    expect(rowOf(STORED.label).style.border).not.toContain('var(--border-focus)');
    const size = localModelSizeLabel(String(LINKED.value))!;
    expect(screen.getByRole('button', { name: new RegExp(`api\\.download.*${escape(size)}`) })).toBeInTheDocument();
    expect(peekSettingsDeepLink()).toBeNull();
  });

  it('page already open: a later link selects the model', async () => {
    render(<ApiSettings />);
    act(() => { openSettingsAt({ page: 'api', tab: 'model', localModel: String(LINKED.value) }); });
    await waitFor(() => expect(rowOf(LINKED.label).style.border).toContain('var(--border-focus)'));
  });
});

describe('ApiSettings — a local-model link to a model the catalogue does not list', () => {
  it('is ignored, said in the console', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    openSettingsAt({ page: 'api', tab: 'model', localModel: 'not-a-model' });
    render(<ApiSettings />);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('does not list'), 'not-a-model');
    warn.mockRestore();
  });
});
