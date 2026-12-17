// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LlmCompactGrid.test.tsx — the tile that is configured without a key.
 *
 * Every other provider in this grid is "configured" when a key is stored, which
 * is why the check was written that way. A self-hosted server usually has NO key:
 * its credential is the ADDRESS. Read through the key store alone, a fully working
 * deployment showed as a locked, greyed tile, and clicking it asked for a key that
 * does not exist.
 *
 * The name is here for the same reason: company names are the same word in every
 * language, "your own server" is not, and this is the one tile that names a
 * relation rather than a company.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LlmCompactGrid } from './LlmCompactGrid';

function mount(over: Partial<Parameters<typeof LlmCompactGrid>[0]> = {}) {
  const props = {
    selectedModel: 'gemini-2.5-pro',
    apiKeys: {} as Record<string, string>,
    onSelect: vi.fn(),
    onRequestKey: vi.fn(),
    onLocalClick: vi.fn(),
    localOpen: false,
    ...over,
  };
  render(<LlmCompactGrid {...props} />);
  return props;
}

/** The tile's own button, found by the label it renders. */
function tile(name: string): HTMLElement {
  return screen.getByText(name).closest('button') as HTMLElement;
}

describe('LlmCompactGrid — the self-hosted tile', () => {
  it('renders its name through the locale, not the raw group name', () => {
    mount();
    expect(screen.getByText('Self-hosted server')).toBeInTheDocument();
  });

  it('counts as configured on the strength of its ADDRESS', () => {
    // Lit: the label takes the secondary colour and the tooltip is just the name.
    mount({ selfHostedBaseUrl: 'http://10.0.0.12:8000/v1' });
    expect(screen.getByText('Self-hosted server')).toHaveStyle({ color: 'var(--text-secondary)' });
    expect(tile('Self-hosted server').getAttribute('title')).toBe('Self-hosted server');
  });

  it('is dimmed, like everyone else, when no address is declared', () => {
    // The fix must not make the tile permanently lit: with nothing declared it is
    // genuinely unconfigured, and saying otherwise would be the opposite lie.
    mount({ selfHostedBaseUrl: '' });
    expect(screen.getByText('Self-hosted server')).toHaveStyle({ color: 'var(--text-muted)' });
    expect(tile('Self-hosted server').getAttribute('title')).toMatch(/API key needed/);
  });

  it('selects the route instead of asking for a key it does not need', () => {
    const props = mount({ selfHostedBaseUrl: 'http://10.0.0.12:8000/v1' });
    tile('Self-hosted server').click();
    expect(props.onSelect).toHaveBeenCalledWith('selfhosted');
    expect(props.onRequestKey).not.toHaveBeenCalled();
  });

  it('still sends an unconfigured tile to the panel that can configure it', () => {
    const props = mount({ selfHostedBaseUrl: '' });
    tile('Self-hosted server').click();
    expect(props.onRequestKey).toHaveBeenCalledWith('selfhosted');
    expect(props.onSelect).not.toHaveBeenCalled();
  });
});

/**
 * The mirror of the self-hosted case, and the one this file's own header used to
 * assert as already true: "every other provider in this grid is configured when
 * a key is stored". It was not. The grid was only ever handed `apiKeys` — keys
 * typed in THIS session — and a stored key is encrypted in `keys.enc` and never
 * sent back to the renderer, so `apiKeys` is `{}` on every launch.
 *
 * A user with six saved providers therefore opened Settings to six greyed,
 * padlocked tiles whose tooltip offered to collect keys they had already given,
 * and clicking one dropped them out of the compact view to a key field for a key
 * that was already there.
 */
describe('LlmCompactGrid — a provider whose key was saved in an earlier session', () => {
  it('is lit, because the key store is the only source that survives a restart', () => {
    mount({ storedKeys: new Set(['gpt4o']) });
    expect(screen.getByText('OpenAI')).toHaveStyle({ color: 'var(--text-secondary)' });
    expect(tile('OpenAI').getAttribute('title')).toBe('OpenAI');
  });

  it('switches to it in one click instead of asking for the key again', () => {
    const props = mount({ storedKeys: new Set(['gpt4o']) });
    tile('OpenAI').click();
    expect(props.onSelect).toHaveBeenCalledWith('gpt4o');
    expect(props.onRequestKey).not.toHaveBeenCalled();
  });

  it('lights the tile from ANY model value under that provider, not only the first', () => {
    // The key belongs to the provider; every row of the group shares it.
    mount({ storedKeys: new Set(['gemini-2.5-flash']) });
    expect(screen.getByText('Google DeepMind')).toHaveStyle({ color: 'var(--text-secondary)' });
  });

  it('still locks a provider nobody has a key for', () => {
    mount({ storedKeys: new Set(['gpt4o']) });
    expect(screen.getByText('Anthropic')).toHaveStyle({ color: 'var(--text-muted)' });
    expect(tile('Anthropic').getAttribute('title')).toMatch(/API key needed/);
  });

  it('locks everything when the key status was never obtained — an unknown is not a yes', () => {
    mount();
    expect(screen.getByText('OpenAI')).toHaveStyle({ color: 'var(--text-muted)' });
  });

  it('a key being typed right now still counts, stored or not', () => {
    mount({ apiKeys: { claude: 'sk-ant-typing' } });
    expect(screen.getByText('Anthropic')).toHaveStyle({ color: 'var(--text-secondary)' });
  });
});

/**
 * INT-07, 2026-11-14: Mnemosyne Cloud runs on credits and has no key, yet its
 * tile was greyed, padlocked and titled « API key needed ».
 */
describe('LlmCompactGrid — the Mnemosyne Cloud tile', () => {
  it('is lit and says it runs on credits, without asking for a key', () => {
    mount();
    expect(screen.getByText('Mnemosyne Cloud')).toHaveStyle({ color: 'var(--text-secondary)' });
    expect(tile('Mnemosyne Cloud').getAttribute('title')).toBe('Mnemosyne credits · no API key');
  });

  it('still opens the list where the balance shows, instead of switching in one click', () => {
    const props = mount();
    tile('Mnemosyne Cloud').click();
    expect(props.onRequestKey).toHaveBeenCalledWith('mnemo-cloud');
    expect(props.onSelect).not.toHaveBeenCalled();
  });
});
