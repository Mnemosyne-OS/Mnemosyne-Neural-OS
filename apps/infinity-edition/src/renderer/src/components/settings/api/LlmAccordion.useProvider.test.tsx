// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LlmAccordion.useProvider.test.tsx — choosing OpenAI, Anthropic… whose models
 * come from the provider's own list (INT-04, 2026-11-14).
 *
 * Those groups have no canned row, so nothing on screen chose them: pasting a
 * key did not, and the list's « Provider default » row was painted as chosen on
 * a provider nobody used. The person saved, and the chat stayed where it was.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LlmAccordion } from './LlmAccordion';

function mount(selectedModel: string) {
  const onModelChange = vi.fn();
  render(
    <LlmAccordion
      selectedModel={selectedModel} apiKeys={{}} storedKeys={new Set()}
      onModelChange={onModelChange} onKeyChange={vi.fn()}
      modelOverrides={{}} onModelOverrideChange={vi.fn()}
    />,
  );
  return onModelChange;
}

/** The whole card of a provider group, found by its name. */
const group = (name: string) => screen.getByText(name).closest('button')!.parentElement as HTMLElement;

describe('LlmAccordion — « Use this provider »', () => {
  it('an open provider nobody uses offers it, and the click chooses that provider', () => {
    const onModelChange = mount('gemini-2.5-pro');
    fireEvent.click(screen.getByText('Anthropic'));
    const use = within(group('Anthropic')).getByTestId('llm-use-anthropic');
    expect(use).toHaveTextContent('Use this provider');
    expect(use).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(use);
    expect(onModelChange).toHaveBeenCalledWith('claude');
  });

  it('the provider in use says so, in the app accent, and the click does nothing more', () => {
    const onModelChange = mount('claude');
    const used = within(group('Anthropic')).getByTestId('llm-use-anthropic');
    expect(used).toHaveTextContent('In use');
    expect(used).toHaveAttribute('aria-pressed', 'true');
    expect(used.style.borderColor || used.style.border).toContain('var(--accent)');
    expect(used.style.background).toContain('var(--accent-soft)');
    fireEvent.click(used);
    expect(onModelChange).not.toHaveBeenCalled();
  });
});

describe('LlmAccordion — the « Provider default » row', () => {
  it('is not drawn as chosen on a provider nobody uses', () => {
    mount('gemini-2.5-pro');
    fireEvent.click(screen.getByText('Anthropic'));
    expect(within(group('Anthropic')).getByTestId('cloud-model-default-row')).toHaveAttribute('aria-pressed', 'false');
  });

  it('is, on the provider in use with no model forced', () => {
    mount('claude');
    expect(within(group('Anthropic')).getByTestId('cloud-model-default-row')).toHaveAttribute('aria-pressed', 'true');
  });
});
