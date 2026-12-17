// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SelfHostedCard.test.tsx — the card that is the whole configuration of a route.
 *
 * What is pinned here is the pair of claims the card makes on screen: it shows the
 * endpoint that WILL be called (through the same resolver the route calls, so the
 * two cannot disagree), and it stays quiet while the field is still empty.
 */
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SelfHostedCard } from './SelfHostedCard';

const listCloudModels = vi.fn();

/** Installs the bridge the Check button reaches for. */
function bridge() {
  (window as unknown as { mnemo: unknown }).mnemo = { model: { listCloudModels } };
}

afterEach(() => { listCloudModels.mockReset(); });

function mount(over: Partial<Parameters<typeof SelfHostedCard>[0]> = {}) {
  const props = {
    baseUrl: '', onBaseUrlChange: vi.fn(),
    model: '', onModelChange: vi.fn(),
    apiKey: '', onApiKeyChange: vi.fn(),
    hasStoredKey: false,
    selected: false, onSelect: vi.fn(),
    ...over,
  };
  render(<SelfHostedCard {...props} />);
  return props;
}

describe('SelfHostedCard — what it says about the address', () => {
  it('shows the endpoint that will actually be called', () => {
    mount({ baseUrl: 'http://10.0.0.12:8000' });
    // The /v1 the user did not type is visible BEFORE any call is made, which is
    // the only way to find out we agreed on the same endpoint.
    expect(screen.getByText(/http:\/\/10\.0\.0\.12:8000\/v1\/chat\/completions/)).toBeInTheDocument();
  });

  it('says nothing alarming while the field is still empty', () => {
    mount({ baseUrl: '' });
    // An error under an untouched field reads as something already broken. The
    // colour is what carries that, so the colour is what is asserted: the words
    // are the same hint either way.
    const verdict = screen.getByTestId('selfhosted-url-verdict');
    expect(verdict).toHaveStyle({ color: 'var(--text-muted)' });
    expect(screen.queryByText(/http:\/\/host:port/)).not.toBeInTheDocument();
  });

  it('warns in warning colour once the address is wrong', () => {
    mount({ baseUrl: '10.0.0.12:8000' });
    expect(screen.getByTestId('selfhosted-url-verdict')).toHaveStyle({ color: 'var(--accent-warning-text)' });
  });

  it('names the missing scheme when there is one', () => {
    mount({ baseUrl: '10.0.0.12:8000' });
    expect(screen.getByText(/http:\/\/host:port/)).toBeInTheDocument();
  });

  it('refuses a scheme it cannot reach', () => {
    mount({ baseUrl: 'file:///etc/passwd' });
    expect(screen.getByText(/https:\/\//)).toBeInTheDocument();
    expect(screen.queryByText(/chat\/completions/)).not.toBeInTheDocument();
  });
});

describe('SelfHostedCard — typing is choosing', () => {
  it('selects the route as soon as a field is touched', async () => {
    const props = mount({ selected: false });
    await userEvent.type(screen.getByPlaceholderText('http://10.0.0.12:8000/v1'), 'h');
    expect(props.onBaseUrlChange).toHaveBeenCalled();
    // Otherwise the address would be saved against a provider that is not in use,
    // and nothing would happen: a setting that silently does not.
    expect(props.onSelect).toHaveBeenCalled();
  });

  it('does not re-select a route that is already active', async () => {
    const props = mount({ selected: true });
    await userEvent.type(screen.getByPlaceholderText('Qwen/Qwen2.5-72B-Instruct'), 'q');
    expect(props.onModelChange).toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();
  });
});

describe('SelfHostedCard — the check, which is the only test a human can run', () => {
  it('reports what THEIR server serves, and offers those names', async () => {
    bridge();
    listCloudModels.mockResolvedValue({ success: true, cached: false, models: [{ id: 'qwen-local' }, { id: 'llama-3' }] });
    const props = mount({ baseUrl: 'http://10.0.0.12:8000', selected: true });

    await userEvent.click(screen.getByText('Check this server'));
    await waitFor(() => expect(screen.getByTestId('selfhosted-check-verdict')).toBeInTheDocument());
    expect(screen.getByText(/2 models served/)).toBeInTheDocument();

    // The name comes from their server. Clicking it fills the field; nothing was
    // chosen for them, because we do not know which one they meant.
    await userEvent.click(screen.getByText('qwen-local'));
    expect(props.onModelChange).toHaveBeenCalledWith('qwen-local');
  });

  it('checks the address in the box, not the saved one', async () => {
    bridge();
    listCloudModels.mockResolvedValue({ success: true, cached: false, models: [] });
    mount({ baseUrl: 'http://typed-now:8000', apiKey: 'sk-x', selected: true });
    await userEvent.click(screen.getByText('Check this server'));
    await waitFor(() => expect(listCloudModels).toHaveBeenCalled());
    // Checking after saving would answer about a different server than the one
    // being typed.
    expect(listCloudModels).toHaveBeenCalledWith('selfhosted', 'sk-x', 'http://typed-now:8000');
  });

  it('calls a server with no model list reachable, not broken', async () => {
    bridge();
    listCloudModels.mockResolvedValue({ success: false, code: 'HTTP', error: 'HTTP 404: Not Found' });
    mount({ baseUrl: 'http://gw.corp/api/openai', selected: true });
    await userEvent.click(screen.getByText('Check this server'));

    await waitFor(() => expect(screen.getByText(/without a model list/)).toBeInTheDocument());
    // Muted, never the danger colour: plenty of gateways serve chat and no
    // catalogue, and the answers do not travel through this path.
    expect(screen.getByTestId('selfhosted-check-verdict').querySelector('p'))
      .toHaveStyle({ color: 'var(--text-muted)' });
    // The raw answer sits next to the sentence, never instead of it.
    expect(screen.getByText('HTTP 404: Not Found')).toBeInTheDocument();
  });

  it('separates a refused credential from an address that never answered', async () => {
    bridge();
    listCloudModels.mockResolvedValue({ success: false, code: 'AUTH', error: 'HTTP 401' });
    const { unmount } = render(<div />);
    unmount();
    mount({ baseUrl: 'http://h:8000', selected: true });
    await userEvent.click(screen.getByText('Check this server'));
    await waitFor(() => expect(screen.getByText(/refused the credentials/)).toBeInTheDocument());
  });

  it('blames nothing when the address never answered', async () => {
    bridge();
    listCloudModels.mockResolvedValue({ success: false, code: 'NETWORK', error: 'ECONNREFUSED' });
    mount({ baseUrl: 'http://10.0.0.99:8000', selected: true });
    await userEvent.click(screen.getByText('Check this server'));
    await waitFor(() => expect(screen.getByText(/No answer at this address/)).toBeInTheDocument());
  });

  it('survives a bridge that is not there', async () => {
    (window as unknown as { mnemo: unknown }).mnemo = {};
    mount({ baseUrl: 'http://h:8000', selected: true });
    await userEvent.click(screen.getByText('Check this server'));
    // Our missing bridge must not be reported as their server going quiet without
    // saying what actually failed.
    await waitFor(() => expect(screen.getByText('window.mnemo.model.listCloudModels')).toBeInTheDocument());
  });

  it('cannot be pressed while the address is not even a URL', async () => {
    bridge();
    mount({ baseUrl: '10.0.0.12:8000', selected: true });
    await userEvent.click(screen.getByText('Check this server'));
    // Pressing it would report a failure that is ours, under their server's name.
    expect(listCloudModels).not.toHaveBeenCalled();
  });

  it('says how many names it is hiding rather than truncating in silence', async () => {
    bridge();
    listCloudModels.mockResolvedValue({
      success: true, cached: false,
      models: Array.from({ length: 15 }, (_, i) => ({ id: `m-${i}` })),
    });
    mount({ baseUrl: 'http://h:8000', selected: true });
    await userEvent.click(screen.getByText('Check this server'));
    await waitFor(() => expect(screen.getByText(/15 models served/)).toBeInTheDocument());
    // A truncated list under a correct count asserts two incompatible things.
    expect(screen.getByText('+3 more')).toBeInTheDocument();
  });
});

/**
 * A verdict describes ONE address. It used to survive the address changing under
 * it, so a green "Reachable · 2 models served" stayed on screen next to a host
 * nobody had asked yet — a verification badge over an unverified endpoint, in the
 * one card whose whole job is that the field and the call agree.
 *
 * The card is controlled: `baseUrl` is a prop, so the change arrives as a
 * rerender, which is exactly how it arrives from ApiSettings.
 */
describe('SelfHostedCard — a verdict outliving the address it was about', () => {
  it('drops the verdict when the address changes', async () => {
    bridge();
    listCloudModels.mockResolvedValue({ success: true, cached: false, models: [{ id: 'qwen-local' }] });
    const props = {
      baseUrl: 'http://10.0.0.12:8000', onBaseUrlChange: vi.fn(),
      model: '', onModelChange: vi.fn(),
      apiKey: '', onApiKeyChange: vi.fn(),
      hasStoredKey: false, selected: true, onSelect: vi.fn(),
    };
    const { rerender } = render(<SelfHostedCard {...props} />);
    await userEvent.click(screen.getByText('Check this server'));
    await waitFor(() => expect(screen.getByTestId('selfhosted-check-verdict')).toBeInTheDocument());

    rerender(<SelfHostedCard {...props} baseUrl="http://10.0.0.99:9999" />);
    expect(screen.queryByTestId('selfhosted-check-verdict')).toBeNull();
    // And the line that DOES follow the address live still answers about the new one.
    expect(screen.getByTestId('selfhosted-url-verdict').textContent)
      .toMatch(/10\.0\.0\.99:9999/);
  });

  it('keeps the verdict while only the MODEL name changes — that is the same server', async () => {
    bridge();
    listCloudModels.mockResolvedValue({ success: true, cached: false, models: [{ id: 'qwen-local' }] });
    const props = {
      baseUrl: 'http://10.0.0.12:8000', onBaseUrlChange: vi.fn(),
      model: '', onModelChange: vi.fn(),
      apiKey: '', onApiKeyChange: vi.fn(),
      hasStoredKey: false, selected: true, onSelect: vi.fn(),
    };
    const { rerender } = render(<SelfHostedCard {...props} />);
    await userEvent.click(screen.getByText('Check this server'));
    await waitFor(() => expect(screen.getByTestId('selfhosted-check-verdict')).toBeInTheDocument());

    // Picking one of the names the server itself returned is the normal next
    // gesture; wiping the list under the click would be a bug of its own.
    rerender(<SelfHostedCard {...props} model="qwen-local" />);
    expect(screen.getByTestId('selfhosted-check-verdict')).toBeInTheDocument();
  });

  it('throws away an answer that arrives after the address moved on', async () => {
    bridge();
    let release: (v: unknown) => void = () => {};
    listCloudModels.mockImplementationOnce(() => new Promise(res => { release = res; }));
    const props = {
      baseUrl: 'http://10.0.0.12:8000', onBaseUrlChange: vi.fn(),
      model: '', onModelChange: vi.fn(),
      apiKey: '', onApiKeyChange: vi.fn(),
      hasStoredKey: false, selected: true, onSelect: vi.fn(),
    };
    const { rerender } = render(<SelfHostedCard {...props} />);
    await userEvent.click(screen.getByText('Check this server'));
    rerender(<SelfHostedCard {...props} baseUrl="http://10.0.0.99:9999" />);

    await act(async () => {
      release({ success: true, cached: false, models: [{ id: 'ghost' }] });
    });
    // The old server's answer must not appear under the new server's address.
    expect(screen.queryByTestId('selfhosted-check-verdict')).toBeNull();
    expect(screen.queryByText('ghost')).toBeNull();
  });
});

describe('SelfHostedCard — the declared context window (doc 97, 2026-10-17)', () => {
  it('is not drawn by a mount that cannot persist it (the onboarding wizard)', () => {
    mount();
    expect(screen.queryByLabelText(/context window/i)).not.toBeInTheDocument();
  });

  it('tells how to give Ollama more, in muted colour, while empty or valid', () => {
    mount({ contextWindow: '8192', onContextWindowChange: vi.fn() });
    const hint = screen.getByTestId('selfhosted-window-hint');
    expect(hint).toHaveTextContent(/OLLAMA_CONTEXT_LENGTH/);
    expect(hint).toHaveStyle({ color: 'var(--text-muted)' });
  });

  it('says so in warning colour when the value is not a window', () => {
    mount({ contextWindow: '4k', onContextWindowChange: vi.fn() });
    expect(screen.getByTestId('selfhosted-window-hint')).toHaveStyle({ color: 'var(--accent-warning-text)' });
  });

  it('typing a window hands it up and selects the route', async () => {
    const props = mount({ onContextWindowChange: vi.fn() });
    await userEvent.type(screen.getByLabelText(/context window/i), '4');
    expect(props.onContextWindowChange).toHaveBeenCalledWith('4');
    expect(props.onSelect).toHaveBeenCalled();
  });
});
