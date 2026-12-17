// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import RemoteAgentsSection from './RemoteAgentsSection';
import en from '../../../../i18n/locales/en.json';

type Status = NonNullable<Awaited<ReturnType<Window['mnemo']['remoteAgents']['status']>>['data']>;

const base: Status = {
  door: 'off', error: null, tunnel: { phase: 'off', reach: null, url: null, enableUrl: null, error: null }, mcpUrl: null,
  writeVault: 'GROKBOT', writeVaultExists: true, readVaults: ['GROKBOT', 'NOTES'], groups: ['read', 'write'], agents: {}, openAtStart: false, openedAtStart: false, reach: 'public', consentMode: 'global', clients: [], lastCall: null, journal: [], pendingConsents: 0,
};

const OFFER = [{ token: 'GROKBOT', name: 'Grokbot' }, { token: 'NOTES', name: 'Notes' }, { token: 'RECHERCHE', name: 'Recherche' }];

const api = () => window.mnemo.remoteAgents as unknown as Record<string, ReturnType<typeof vi.fn>>;

function withStatus(s: Partial<Status>) {
  api().status!.mockReset();
  api().status!.mockResolvedValue({ success: true, data: { ...base, ...s } });
}

let pushed: ((s: Status) => void) | null = null;

beforeEach(() => {
  vi.useRealTimers();
  pushed = null;
  api().onChanged!.mockReset();
  api().onChanged!.mockImplementation((cb: (s: Status) => void) => { pushed = cb; return () => { pushed = null; }; });
  api().enable!.mockReset();
  api().disable!.mockReset();
  api().revokeClient!.mockReset();
  api().setConfig!.mockReset();
  api().vaults!.mockReset();
  api().vaults!.mockResolvedValue({ success: true, data: { vaults: OFFER } });
  vaultApi().getConfig!.mockReset();
  vaultApi().getConfig!.mockResolvedValue({ rootPath: 'C:/Users/me/.mnemosyne/vaults' });
  vaultApi().create!.mockReset();
  vaultApi().create!.mockResolvedValue({ success: true, manifest: { id: 'grokbot', displayName: 'GROKBOT', absolutePath: 'C:/Users/me/.mnemosyne/vaults/grokbot' } });
  (window.mnemo.dialog.copyText as ReturnType<typeof vi.fn>).mockClear();
});

const vaultApi = () => window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;
const OFFER_WITHOUT_GROKBOT = OFFER.filter((v) => v.token !== 'GROKBOT');

describe('RemoteAgentsSection, one click (doc 167 §9)', () => {
  it('a write vault main measured absent: the button creates it, isolated, then opens the door', async () => {
    api().status!.mockReset();
    api().status!.mockResolvedValueOnce({ success: true, data: { ...base, writeVaultExists: false } });
    api().status!.mockResolvedValue({ success: true, data: { ...base, writeVaultExists: true } });
    api().vaults!.mockResolvedValueOnce({ success: true, data: { vaults: OFFER_WITHOUT_GROKBOT } });
    api().enable!.mockResolvedValue({ success: true, data: { ...base, door: 'starting' } });
    render(<RemoteAgentsSection />);
    const button = await screen.findByTestId('remote-agents-open');
    expect(button.textContent).toBe(en.remoteAgents.createAndOpen.replace('{{vault}}', 'GROKBOT'));
    expect(screen.getByTestId('remote-agents-write-missing').textContent).toBe(en.remoteAgents.vaultWillBeCreated.replace('{{vault}}', 'GROKBOT'));
    fireEvent.click(button);
    await waitFor(() => expect(window.mnemo.remoteAgents.enable).toHaveBeenCalled());
    expect(window.mnemo.vault.create).toHaveBeenCalledWith(expect.objectContaining({
      parentDir: 'C:/Users/me/.mnemosyne/vaults', parentId: null, displayName: 'GROKBOT', type: 'CUSTOM',
    }));
  });

  it('an unread answer is never taken for « missing »: no vault is created, the door opens as it is', async () => {
    withStatus({ writeVaultExists: null });
    api().vaults!.mockResolvedValue({ success: true, data: { vaults: OFFER_WITHOUT_GROKBOT } });
    api().enable!.mockResolvedValue({ success: false, error: 'TUNNEL_NOT_INSTALLED', data: base });
    render(<RemoteAgentsSection />);
    const button = await screen.findByTestId('remote-agents-open');
    expect(button.textContent).toBe(en.remoteAgents.open);
    // Out of reach is not absent: the old sentence, which does not promise a creation.
    expect((await screen.findByTestId('remote-agents-write-missing')).textContent).toBe(en.remoteAgents.vaultMissing.replace('{{vault}}', 'GROKBOT'));
    fireEvent.click(button);
    await waitFor(() => expect(window.mnemo.remoteAgents.enable).toHaveBeenCalled());
    expect(window.mnemo.vault.create).not.toHaveBeenCalled();
  });

  it('a creation that fails is said, and the door stays closed', async () => {
    withStatus({ writeVaultExists: false });
    vaultApi().create!.mockResolvedValue({ success: false, error: 'EMPTY_SLUG' });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByTestId('remote-agents-open'));
    const err = await screen.findByTestId('remote-agents-error');
    expect(err.textContent).toContain(en.remoteAgents.writeVaultNotCreated);
    expect(err.textContent).toContain('EMPTY_SLUG');
    expect(window.mnemo.remoteAgents.enable).not.toHaveBeenCalled();
  });

  it('a vault created but still not found under that name never opens the door', async () => {
    withStatus({ writeVaultExists: false });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByTestId('remote-agents-open'));
    expect((await screen.findByTestId('remote-agents-error')).textContent).toContain('WRITE_VAULT_NOT_CREATED');
    expect(window.mnemo.remoteAgents.enable).not.toHaveBeenCalled();
  });

  it('the URL the open click waited for is copied once, when the tunnel prints it', async () => {
    withStatus({});
    api().enable!.mockResolvedValue({ success: true, data: { ...base, door: 'on', tunnel: { phase: 'starting', reach: 'public', url: 'https://pc.ts.net', enableUrl: null, error: null } } });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByTestId('remote-agents-open'));
    await waitFor(() => expect(window.mnemo.remoteAgents.enable).toHaveBeenCalled());
    expect(window.mnemo.dialog.copyText).not.toHaveBeenCalled();
    act(() => pushed?.({ ...base, door: 'on', tunnel: { phase: 'open', reach: 'public', url: 'https://pc.ts.net', enableUrl: null, error: null }, mcpUrl: 'https://pc.ts.net/mcp' }));
    expect(await screen.findByTestId('remote-agents-url-copied')).toBeTruthy();
    expect(window.mnemo.dialog.copyText).toHaveBeenCalledTimes(1);
    expect(window.mnemo.dialog.copyText).toHaveBeenCalledWith('https://pc.ts.net/mcp');
  });

  it('a page that opens over a door already running copies nothing on its own', async () => {
    withStatus({ door: 'on', tunnel: { phase: 'open', reach: 'public', url: 'https://pc.ts.net', enableUrl: null, error: null }, mcpUrl: 'https://pc.ts.net/mcp' });
    render(<RemoteAgentsSection />);
    await screen.findByTestId('remote-agents-url');
    await act(async () => { await Promise.resolve(); });
    expect(window.mnemo.dialog.copyText).not.toHaveBeenCalled();
    expect(screen.queryByTestId('remote-agents-url-copied')).toBeNull();
  });
});

describe('RemoteAgentsSection (doc 167)', () => {
  it('shows the choices before anything is opened: write vault, readable vaults, tool groups', async () => {
    withStatus({});
    render(<RemoteAgentsSection />);
    const write = (await screen.findByTestId('remote-agents-write')) as HTMLSelectElement;
    expect(write.value).toBe('GROKBOT');
    const reads = screen.getByTestId('remote-agents-reads');
    expect(screen.getByTestId('remote-agents-read-NOTES').textContent).toContain('Notes');
    // The write vault is always readable: a locked chip outside the choices, never one to remove.
    expect(reads.textContent).not.toContain('Grokbot');
    expect(screen.getByTestId('remote-agents-write-chip').textContent).toContain('Grokbot');
    expect(screen.getByTestId('remote-agents-open').textContent).toBe(en.remoteAgents.open);
    expect(screen.queryByTestId('remote-agents-url')).toBeNull();
  });

  it('a vault found by the search is added and saved at once', async () => {
    withStatus({});
    api().setConfig!.mockResolvedValue({ success: true, data: { ...base, readVaults: ['GROKBOT', 'NOTES', 'RECHERCHE'] } });
    render(<RemoteAgentsSection />);
    fireEvent.change(await screen.findByTestId('remote-agents-search'), { target: { value: 'rech' } });
    fireEvent.click(screen.getByRole('button', { name: en.remoteAgents.vaultAdd.replace('{{vault}}', 'Recherche') }));
    await waitFor(() => expect(window.mnemo.remoteAgents.setConfig).toHaveBeenCalledWith({ readVaults: ['NOTES', 'RECHERCHE'] }));
  });

  it('a chip removed saves the list without it', async () => {
    withStatus({});
    api().setConfig!.mockResolvedValue({ success: true, data: { ...base, readVaults: ['GROKBOT'] } });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByRole('button', { name: en.remoteAgents.vaultRemove.replace('{{vault}}', 'Notes') }));
    await waitFor(() => expect(window.mnemo.remoteAgents.setConfig).toHaveBeenCalledWith({ readVaults: [] }));
  });

  it('the driving level saves its cumulative groups, and full control turns everything on (doc 167 §11)', async () => {
    withStatus({});
    api().setConfig!.mockResolvedValue({ success: true, data: base });
    render(<RemoteAgentsSection />);
    const drive = await screen.findByTestId('remote-agents-drive');
    const levels = drive.querySelectorAll('input[type="radio"]');
    expect((levels[0] as HTMLInputElement).checked).toBe(true);
    fireEvent.click(levels[2] as HTMLInputElement);
    await waitFor(() => expect(window.mnemo.remoteAgents.setConfig).toHaveBeenCalledWith({ groups: ['read', 'write', 'osSee', 'osPropose'] }));
    fireEvent.click(screen.getByTestId('remote-agents-full'));
    await waitFor(() => expect(window.mnemo.remoteAgents.setConfig).toHaveBeenLastCalledWith({ groups: ['read', 'write', 'osSee', 'osPropose', 'osDrive', 'create', 'review', 'deposit'] }));
  });

  it('says under the boxes what a box ticked later does, and saves the other mode on a click', async () => {
    withStatus({});
    api().setConfig!.mockResolvedValue({ success: true, data: { ...base, consentMode: 'perAgent' } });
    render(<RemoteAgentsSection />);
    const note = await screen.findByTestId('remote-agents-consent-note');
    expect(note.textContent).toBe(en.remoteAgents.consentGlobalNote);
    const modes = screen.getByTestId('remote-agents-consent-mode').querySelectorAll('input');
    expect((modes[0] as HTMLInputElement).checked).toBe(true);
    fireEvent.click(modes[1] as HTMLInputElement);
    await waitFor(() => expect(window.mnemo.remoteAgents.setConfig).toHaveBeenCalledWith({ consentMode: 'perAgent' }));
    await waitFor(() => expect(screen.getByTestId('remote-agents-consent-note').textContent).toBe(en.remoteAgents.consentPerAgentNote));
    expect((screen.getByTestId('remote-agents-consent-mode').querySelectorAll('input')[1] as HTMLInputElement).checked).toBe(true);
  });

  it('a write vault that does not exist is said, with what to do', async () => {
    withStatus({ writeVault: 'GROKBOT' });
    api().vaults!.mockResolvedValue({ success: true, data: { vaults: [{ token: 'NOTES', name: 'Notes' }] } });
    render(<RemoteAgentsSection />);
    expect((await screen.findByTestId('remote-agents-write-missing')).textContent).toContain('GROKBOT');
  });

  it('a refusal from main is shown with its code', async () => {
    withStatus({});
    api().setConfig!.mockResolvedValue({ success: false, error: 'VAULT_NOT_OFFERED:JOURNAL', data: base });
    render(<RemoteAgentsSection />);
    const groups = await screen.findByTestId('remote-agents-groups');
    fireEvent.click(groups.querySelectorAll('input')[3] as HTMLInputElement);
    expect((await screen.findByTestId('remote-agents-error')).textContent).toContain('VAULT_NOT_OFFERED:JOURNAL');
  });

  it('the journal says each way a call ends: answered, refused by the door, failed in the memory', async () => {
    const at = new Date(Date.now() - 60_000).toISOString();
    withStatus({
      door: 'on',
      lastCall: { tool: 'mnemosyne_todo_add', outcome: 'error', at, clientId: 'c' },
      journal: [
        { tool: 'mnemosyne_todo_add', outcome: 'error', at, clientId: 'c' },
        { tool: 'mnemosyne_git_log', outcome: 'refused', at, clientId: 'c' },
        { tool: 'mnemosyne_memory_query', outcome: 'answered', at, clientId: 'c' },
      ],
    });
    render(<RemoteAgentsSection />);
    const items = Array.from((await screen.findByTestId('remote-agents-journal')).querySelectorAll('li')).map((li) => li.textContent ?? '');
    expect(items[0]).toContain(en.remoteAgents.callError);
    expect(items[1]).toContain(en.remoteAgents.callRefused);
    expect(items[2]).toContain(en.remoteAgents.callOk);
    // A failure in the memory is not a refusal: the last-call line says which.
    expect(screen.getByTestId('remote-agents-last-call').textContent).toContain('failed in the memory');
  });

  it('the journal count says what the list shows, not what main keeps', async () => {
    const at = new Date(Date.now() - 60_000).toISOString();
    const journal = Array.from({ length: 20 }, (_, i) => ({ tool: `mnemosyne_t${i}`, outcome: 'answered' as const, at, clientId: 'c' }));
    withStatus({ door: 'on', lastCall: journal[0], journal });
    render(<RemoteAgentsSection />);
    const el = await screen.findByTestId('remote-agents-journal');
    expect(el.querySelectorAll('li')).toHaveLength(8);
    expect(el.querySelector('summary')?.textContent).toBe(en.remoteAgents.journal.replace('{{n}}', '8'));
  });

  it('opens the door, and a tunnel code is said by the tunnel line, not as a door error', async () => {
    withStatus({});
    api().enable!.mockResolvedValue({ success: false, error: 'TUNNEL_NOT_INSTALLED', data: { ...base, tunnel: { phase: 'not-installed', reach: 'public', url: null, enableUrl: null, error: null } } });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByTestId('remote-agents-open'));
    expect(await screen.findByTestId('remote-agents-tunnel-not-installed')).toBeTruthy();
    expect(screen.getByText(en.remoteAgents.installTailscale)).toBeTruthy();
    expect(screen.queryByTestId('remote-agents-error')).toBeNull();
  });

  it('offers the Funnel link the CLI printed', async () => {
    withStatus({ door: 'on', tunnel: { phase: 'needs-enable', reach: 'public', url: 'https://pc.ts.net', enableUrl: 'https://login.tailscale.com/f/funnel?node=a', error: null } });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByText(en.remoteAgents.enableFunnel));
    expect(window.mnemo.openExternal).toHaveBeenCalledWith('https://login.tailscale.com/f/funnel?node=a');
  });

  it('shows the URL to paste only when main gives one, and follows pushed changes', async () => {
    withStatus({ door: 'on', tunnel: { phase: 'starting', reach: 'public', url: 'https://pc.ts.net', enableUrl: null, error: null } });
    render(<RemoteAgentsSection />);
    await screen.findByTestId('remote-agents-tunnel-starting');
    expect(screen.queryByTestId('remote-agents-url')).toBeNull();
    act(() => pushed?.({ ...base, door: 'on', tunnel: { phase: 'open', reach: 'public', url: 'https://pc.ts.net', enableUrl: null, error: null }, mcpUrl: 'https://pc.ts.net/mcp' }));
    expect((await screen.findByTestId('remote-agents-url')).textContent).toContain('https://pc.ts.net/mcp');
  });

  it('says a consent is waiting, lists the agents and removes one', async () => {
    withStatus({ door: 'on', pendingConsents: 1, clients: [{ clientId: 'c1', clientName: 'Cursor' }] });
    api().revokeClient!.mockResolvedValue({ success: true });
    render(<RemoteAgentsSection />);
    expect(await screen.findByTestId('remote-agents-pending')).toBeTruthy();
    expect(screen.getByTestId('remote-agents-clients').textContent).toContain('Cursor');
    fireEvent.click(screen.getByRole('button', { name: en.remoteAgents.revoke }));
    await waitFor(() => expect(window.mnemo.remoteAgents.revokeClient).toHaveBeenCalledWith('c1'));
  });

  it('a connected agent follows the default until it is given its own setting, which starts as a copy (doc 167 §12)', async () => {
    withStatus({ door: 'on', groups: ['read', 'write'], readVaults: ['GROKBOT', 'NOTES'], clients: [{ clientId: 'c1', clientName: 'Grok Bot' }] });
    api().setConfig!.mockResolvedValue({ success: true, data: { ...base, door: 'on', clients: [{ clientId: 'c1', clientName: 'Grok Bot' }], agents: { c1: { groups: ['read', 'write'], readVaults: ['NOTES'] } } } });
    render(<RemoteAgentsSection />);
    const followsDefault = (await screen.findByTestId('remote-agent-c1-mode-default')) as HTMLInputElement;
    expect(followsDefault.checked).toBe(true);
    expect(screen.queryByTestId('remote-agent-c1-drive')).toBeNull();
    fireEvent.click(screen.getByTestId('remote-agent-c1-mode-own'));
    await waitFor(() => expect(window.mnemo.remoteAgents.setConfig).toHaveBeenCalledWith({ agent: { clientId: 'c1', groups: ['read', 'write'], readVaults: ['NOTES'] } }));
    const drive = await screen.findByTestId('remote-agent-c1-drive');
    fireEvent.click(drive.querySelectorAll('input[type="radio"]')[3] as HTMLInputElement);
    await waitFor(() => expect(window.mnemo.remoteAgents.setConfig).toHaveBeenLastCalledWith({ agent: { clientId: 'c1', groups: ['read', 'write', 'osSee', 'osPropose', 'osDrive'], readVaults: ['NOTES'] } }));
    fireEvent.click(screen.getByTestId('remote-agent-c1-mode-default'));
    await waitFor(() => expect(window.mnemo.remoteAgents.setConfig).toHaveBeenLastCalledWith({ agent: { clientId: 'c1', reset: true } }));
  });

  it('a removal whose call throws says so instead of doing nothing', async () => {
    withStatus({ door: 'on', clients: [{ clientId: 'c1', clientName: 'Cursor' }] });
    api().revokeClient!.mockRejectedValue(new Error('channel gone'));
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByRole('button', { name: en.remoteAgents.revoke }));
    expect((await screen.findByTestId('remote-agents-error')).textContent).toContain('channel gone');
  });

  it('a close the person asked for during the opening is not shown as an error', async () => {
    withStatus({});
    api().enable!.mockResolvedValue({ success: false, error: 'CLOSED_WHILE_STARTING', data: base });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByTestId('remote-agents-open'));
    await waitFor(() => expect(window.mnemo.remoteAgents.enable).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('remote-agents-error')).toBeNull();
  });

  it('copies the URL through the host clipboard, and says it only once it is copied', async () => {
    withStatus({ door: 'on', tunnel: { phase: 'open', reach: 'public', url: 'https://pc.ts.net', enableUrl: null, error: null }, mcpUrl: 'https://pc.ts.net/mcp' });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByText(en.remoteAgents.copy));
    expect(await screen.findByText(en.remoteAgents.copied)).toBeTruthy();
    expect(window.mnemo.dialog.copyText).toHaveBeenCalledWith('https://pc.ts.net/mcp');
  });

  it('a door that failed says why with the raw code beside the sentence', async () => {
    withStatus({ door: 'failed', error: 'DOOR_BUNDLE_MISSING' });
    render(<RemoteAgentsSection />);
    const err = await screen.findByTestId('remote-agents-error');
    expect(err.textContent).toContain(en.remoteAgents.doorBundleMissing);
    expect(err.textContent).toContain('DOOR_BUNDLE_MISSING');
  });

  it('a state that could not be read says so and offers a retry, never a closed door', async () => {
    api().status!.mockReset();
    api().status!.mockResolvedValueOnce({ success: false, error: 'BOOM' });
    api().status!.mockResolvedValue({ success: true, data: base });
    render(<RemoteAgentsSection />);
    expect((await screen.findByTestId('remote-agents-read-error')).textContent).toContain('BOOM');
    expect(screen.queryByTestId('remote-agents-open')).toBeNull();
    fireEvent.click(screen.getByText(en.remoteAgents.retry));
    expect(await screen.findByTestId('remote-agents-open')).toBeTruthy();
  });
});

describe('who reaches the door (doc 167 §17)', () => {
  it('the door state sits beside the title: closed, opening, open', async () => {
    withStatus({});
    const { unmount } = render(<RemoteAgentsSection />);
    expect((await screen.findByTestId('remote-agents-state')).textContent).toBe(en.remoteAgents.stateClosed);
    act(() => pushed?.({ ...base, door: 'starting' }));
    expect(screen.getByTestId('remote-agents-state').textContent).toBe(en.remoteAgents.opening);
    act(() => pushed?.({ ...base, door: 'on' }));
    expect(screen.getByTestId('remote-agents-state').textContent).toBe(en.remoteAgents.stateOpen);
    unmount();
  });

  const tailnetTunnel = (phase: Status['tunnel']['phase'], extra: Partial<Status['tunnel']> = {}): Status['tunnel'] => ({ phase, reach: 'tailnet', url: 'https://pc.ts.net', enableUrl: null, error: null, ...extra });

  it('the internet is the default choice, with its note; a click on the tailnet saves it', async () => {
    withStatus({});
    api().setConfig!.mockResolvedValue({ success: true, data: { ...base, reach: 'tailnet' } });
    render(<RemoteAgentsSection />);
    const publicRadio = await screen.findByTestId('remote-agents-reach-public') as HTMLInputElement;
    expect(publicRadio.checked).toBe(true);
    expect(screen.getByTestId('remote-agents-reach-note').textContent).toBe(en.remoteAgents.reachPublicNote);
    fireEvent.click(screen.getByTestId('remote-agents-reach-tailnet'));
    await waitFor(() => expect(window.mnemo.remoteAgents.setConfig).toHaveBeenCalledWith({ reach: 'tailnet' }));
    await waitFor(() => expect(screen.getByTestId('remote-agents-reach-note').textContent).toBe(en.remoteAgents.reachTailnetNote));
  });

  it('a door published on the other reach says the choice applies at the next opening', async () => {
    withStatus({ door: 'on', reach: 'tailnet', tunnel: { phase: 'open', reach: 'public', url: 'https://pc.ts.net', enableUrl: null, error: null }, mcpUrl: 'https://pc.ts.net/mcp' });
    render(<RemoteAgentsSection />);
    expect((await screen.findByTestId('remote-agents-reach-next-open')).textContent).toBe(en.remoteAgents.reachNextOpen);
  });

  it('a door published on the chosen reach, or a closed door, says nothing more', async () => {
    withStatus({ door: 'on', reach: 'tailnet', tunnel: tailnetTunnel('open'), mcpUrl: 'https://pc.ts.net/mcp' });
    const { unmount } = render(<RemoteAgentsSection />);
    await screen.findByTestId('remote-agents-reach');
    expect(screen.queryByTestId('remote-agents-reach-next-open')).toBeNull();
    unmount();
    withStatus({ reach: 'tailnet' });
    render(<RemoteAgentsSection />);
    await screen.findByTestId('remote-agents-reach');
    expect(screen.queryByTestId('remote-agents-reach-next-open')).toBeNull();
  });

  it('a tailnet door says the tailnet in its URL hint, a public one keeps the Grok Bot hint', async () => {
    withStatus({ door: 'on', reach: 'tailnet', tunnel: tailnetTunnel('open'), mcpUrl: 'https://pc.ts.net/mcp' });
    const { unmount } = render(<RemoteAgentsSection />);
    expect((await screen.findByTestId('remote-agents-url-hint')).textContent).toBe(en.remoteAgents.urlHintTailnet);
    unmount();
    withStatus({ door: 'on', tunnel: { phase: 'open', reach: 'public', url: 'https://pc.ts.net', enableUrl: null, error: null }, mcpUrl: 'https://pc.ts.net/mcp' });
    render(<RemoteAgentsSection />);
    expect((await screen.findByTestId('remote-agents-url-hint')).textContent).toBe(en.remoteAgents.urlHint);
  });

  it('a tailnet start and a tailnet enable link have their own sentences and button', async () => {
    withStatus({ door: 'on', reach: 'tailnet', tunnel: tailnetTunnel('starting') });
    const { unmount } = render(<RemoteAgentsSection />);
    expect((await screen.findByTestId('remote-agents-tunnel-starting')).textContent).toContain(en.remoteAgents.tunnelStartingTailnet);
    unmount();
    withStatus({ door: 'on', reach: 'tailnet', tunnel: tailnetTunnel('needs-enable', { enableUrl: 'https://login.tailscale.com/f/serve?node=a' }) });
    render(<RemoteAgentsSection />);
    expect((await screen.findByTestId('remote-agents-tunnel-needs-enable')).textContent).toContain(en.remoteAgents.tunnelNeedsServe);
    expect(screen.queryByText(en.remoteAgents.enableFunnel)).toBeNull();
    fireEvent.click(screen.getByText(en.remoteAgents.enableServe));
    expect(window.mnemo.openExternal).toHaveBeenCalledWith('https://login.tailscale.com/f/serve?node=a');
  });

  it('the tunnel line speaks of what the tunnel publishes, not of the choice made since', async () => {
    withStatus({ door: 'on', reach: 'tailnet', tunnel: { phase: 'needs-enable', reach: 'public', url: 'https://pc.ts.net', enableUrl: 'https://login.tailscale.com/f/funnel?node=a', error: null } });
    render(<RemoteAgentsSection />);
    expect((await screen.findByTestId('remote-agents-tunnel-needs-enable')).textContent).toContain(en.remoteAgents.tunnelNeedsFunnel);
    expect(screen.getByText(en.remoteAgents.enableFunnel)).toBeTruthy();
  });

  it('a Funnel already publishing the machine is said, with what Tailscale reports, and not as a door error', async () => {
    withStatus({});
    api().enable!.mockResolvedValue({ success: false, error: 'TUNNEL_FUNNEL_PRESENT', data: { ...base, reach: 'tailnet', tunnel: { phase: 'funnel-present', reach: 'tailnet', url: 'https://pc.ts.net', enableUrl: null, error: 'pc.ts.net:443' } } });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByTestId('remote-agents-open'));
    const line = await screen.findByTestId('remote-agents-tunnel-funnel-present');
    expect(line.textContent).toContain(en.remoteAgents.tunnelFunnelPresent);
    expect(line.textContent).toContain('pc.ts.net:443');
    expect(screen.queryByTestId('remote-agents-error')).toBeNull();
  });
});

/**
 * AGT-3 (2026-11-14): the one gesture that matters, « Open the door », was
 * rendered under the whole default setting (a box per vault, the tool groups,
 * the driving level, the consent mode). The door now comes first in its own
 * card, with who reaches it ABOVE the button (that choice applies at the next
 * opening), and the default setting in a second card below.
 */
describe('the door before its default setting (AGT-3)', () => {
  it('who reaches the door, then the open button, then the default setting in a card of its own', async () => {
    withStatus({});
    render(<RemoteAgentsSection />);
    const open = await screen.findByTestId('remote-agents-open');
    const choices = await screen.findByTestId('remote-agents-choices');
    const reach = screen.getByTestId('remote-agents-reach');
    expect(reach.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(open.compareDocumentPosition(choices) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const defaults = screen.getByRole('region', { name: en.remoteAgents.defaultSettingTitle });
    expect(defaults.contains(choices)).toBe(true);
    expect(defaults.contains(open)).toBe(false);
  });

  it('a refused default-setting box is said in that card, where the click was', async () => {
    withStatus({});
    api().setConfig!.mockResolvedValue({ success: false, error: 'VAULT_NOT_OFFERED:JOURNAL', data: base });
    render(<RemoteAgentsSection />);
    const groups = await screen.findByTestId('remote-agents-groups');
    fireEvent.click(groups.querySelectorAll('input')[3] as HTMLInputElement);
    const err = await screen.findByTestId('remote-agents-error');
    expect(screen.getByRole('region', { name: en.remoteAgents.defaultSettingTitle }).contains(err)).toBe(true);
    expect(screen.getByRole('region', { name: en.remoteAgents.title }).contains(err)).toBe(false);
  });
});

/**
 * AGT-3, second pass (2026-11-14): a refused setting said « The door did not
 * start » while the door ran; a refusal left on screen jumped under the agents
 * after a removal that worked; and the two cards were two cells of the tab's
 * grid, so at two columns the default setting went under « Connect my coding
 * agent ».
 */
describe('a refusal says what was refused, the cards share one cell (AGT-3, second pass)', () => {
  it('a vault main does not offer is named, never « the door did not start »', async () => {
    withStatus({});
    api().setConfig!.mockResolvedValue({ success: false, error: 'VAULT_NOT_OFFERED:RECHERCHE', data: base });
    render(<RemoteAgentsSection />);
    fireEvent.change(await screen.findByTestId('remote-agents-search'), { target: { value: 'Recherche' } });
    fireEvent.click(screen.getByRole('button', { name: en.remoteAgents.vaultAdd.replace('{{vault}}', 'Recherche') }));
    const err = await screen.findByTestId('remote-agents-error');
    expect(err.textContent).toContain(en.remoteAgents.vaultNotOffered.replace('{{vault}}', 'Recherche'));
    expect(err.textContent).toContain('VAULT_NOT_OFFERED:RECHERCHE');
    expect(err.textContent).not.toContain(en.remoteAgents.doorFailed);
  });

  it('a save that times out, in either card, says the setting was not saved', async () => {
    withStatus({});
    api().setConfig!.mockRejectedValue(new Error('remoteAgents.setConfig timed out'));
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByTestId('remote-agents-reach-tailnet'));
    const err = await screen.findByTestId('remote-agents-error');
    expect(err.textContent).toContain(en.remoteAgents.saveFailed);
    expect(err.textContent).toContain('remoteAgents.setConfig timed out');
    expect(err.textContent).not.toContain(en.remoteAgents.doorFailed);
    expect(screen.getByRole('region', { name: en.remoteAgents.title }).contains(err)).toBe(true);
  });

  it('a removal main refuses says the agent was not removed', async () => {
    withStatus({ door: 'on', clients: [{ clientId: 'c1', clientName: 'Cursor' }] });
    api().revokeClient!.mockResolvedValue({ success: false, error: 'DOOR_CLOSED' });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByRole('button', { name: en.remoteAgents.revoke }));
    const err = await screen.findByTestId('remote-agents-error');
    expect(err.textContent).toContain(en.remoteAgents.revokeFailed);
    expect(err.textContent).toContain('DOOR_CLOSED');
    expect(err.textContent).not.toContain(en.remoteAgents.doorFailed);
  });

  it('a refusal still shown is cleared by a removal that works, never carried under the agents', async () => {
    const on = { ...base, door: 'on' as const, clients: [{ clientId: 'c1', clientName: 'Cursor' }] };
    withStatus(on);
    api().setConfig!.mockResolvedValue({ success: false, error: 'VAULT_NOT_OFFERED:JOURNAL', data: on });
    api().revokeClient!.mockResolvedValue({ success: true });
    render(<RemoteAgentsSection />);
    const groups = await screen.findByTestId('remote-agents-groups');
    fireEvent.click(groups.querySelectorAll('input')[3] as HTMLInputElement);
    const err = await screen.findByTestId('remote-agents-error');
    expect(screen.getByRole('region', { name: en.remoteAgents.defaultSettingTitle }).contains(err)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: en.remoteAgents.revoke }));
    await waitFor(() => expect(window.mnemo.remoteAgents.revokeClient).toHaveBeenCalledWith('c1'));
    await waitFor(() => expect(screen.queryByTestId('remote-agents-error')).toBeNull());
  });

  it('the lead card and the three cards sit in named areas, one layout across the tab (27/11)', async () => {
    withStatus({ door: 'on', clients: [{ clientId: 'c1', clientName: 'Cursor' }] });
    render(<RemoteAgentsSection lead={<section aria-label="lead">lead</section>} />);
    await screen.findByTestId('remote-agents-choices');
    const host = screen.getByTestId('remote-agents-cards');
    expect(host.className).toBe('ra-layout-host');
    const layout = host.firstElementChild as HTMLElement;
    expect(layout.className).toBe('ra-layout');
    const areaOf = (name: string) => screen.getByRole('region', { name }).parentElement?.className;
    expect(areaOf('lead')).toBe('ra-area-connect');
    expect(areaOf(en.remoteAgents.title)).toBe('ra-area-door');
    expect(areaOf(en.remoteAgents.clients)).toBe('ra-area-agents');
    expect(areaOf(en.remoteAgents.defaultSettingTitle)).toBe('ra-area-default');
  });

  it('without an agents card the layout says so, for its own areas', async () => {
    withStatus({});
    render(<RemoteAgentsSection />);
    await screen.findByTestId('remote-agents-choices');
    expect((screen.getByTestId('remote-agents-cards').firstElementChild as HTMLElement).className).toBe('ra-layout no-agents');
    expect(screen.queryByRole('region', { name: en.remoteAgents.clients })).toBeNull();
  });
});

/**
 * 2026-11-27 (Tony, after connecting Nod): each agent is a card that says at a
 * glance what it may do, two agents of the same name are told apart, and the
 * vaults are chips instead of a hundred boxes.
 */
describe('the agents as cards (doc 167 §12, redesign of 2026-11-27)', () => {
  const cursors = [
    { clientId: 'nod-0001', clientName: 'Nod' },
    { clientId: 'cur-7f3a91', clientName: 'Cursor' },
    { clientId: 'cur-c02be4', clientName: 'Cursor' },
  ];

  it('two agents of the same name show the end of their client id; a unique name shows none', async () => {
    withStatus({ door: 'on', clients: cursors });
    render(<RemoteAgentsSection />);
    expect((await screen.findByTestId('remote-agent-cur-7f3a91-meta')).textContent).toContain('#3a91');
    expect(screen.getByTestId('remote-agent-cur-c02be4-meta').textContent).toContain('#2be4');
    expect(screen.queryByTestId('remote-agent-nod-0001-meta')).toBeNull();
  });

  it('each card says its own last call, read from the whole journal', async () => {
    const at = new Date(Date.now() - 600_000).toISOString();
    const journal = [
      ...Array.from({ length: 10 }, (_, i) => ({ tool: `t${i}`, outcome: 'answered' as const, at, clientId: 'nod-0001' })),
      { tool: 'os_run', outcome: 'refused' as const, at, clientId: 'cur-c02be4' },
    ];
    withStatus({ door: 'on', clients: cursors, journal, lastCall: journal[0] });
    render(<RemoteAgentsSection />);
    // Past the 8 lines the journal shows: still found.
    expect((await screen.findByTestId('remote-agent-cur-c02be4-meta')).textContent).toContain('10');
    expect(screen.getByTestId('remote-agent-cur-7f3a91-meta').textContent).not.toContain('10');
  });

  it('the pictos say the rights of the agent: its own setting, or the default it follows', async () => {
    withStatus({
      door: 'on', groups: ['read'], readVaults: ['GROKBOT', 'NOTES'], clients: cursors.slice(0, 2),
      agents: { 'nod-0001': { groups: ['read', 'write', 'osSee', 'osPropose', 'osDrive', 'review'], readVaults: ['NOTES', 'RECHERCHE'] } },
    });
    render(<RemoteAgentsSection />);
    const nod = await screen.findByTestId('remote-agent-nod-0001-summary');
    const on = (el: HTMLElement, right: string) => el.querySelector(`[data-right="${right}"]`)?.getAttribute('data-on');
    expect(on(nod, 'write')).toBe('true');
    expect(on(nod, 'create')).toBe('false');
    expect(nod.querySelector('[data-right="drive"]')?.getAttribute('data-level')).toBe('drive');
    expect(nod.querySelector('[data-right="review"]')).not.toBeNull();
    expect(nod.textContent).toContain(en.remoteAgents.vaultsMany.replace('{{n}}', '3'));
    const cursor = screen.getByTestId('remote-agent-cur-7f3a91-summary');
    expect(on(cursor, 'write')).toBe('false');
    expect(cursor.querySelector('[data-right="drive"]')?.getAttribute('data-level')).toBe('none');
    expect(cursor.querySelector('[data-right="review"]')).toBeNull();
  });

  it('a removal main refuses is said in the agents card, where the click was', async () => {
    withStatus({ door: 'on', clients: cursors.slice(0, 1) });
    api().revokeClient!.mockResolvedValue({ success: false, error: 'DOOR_CLOSED' });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByRole('button', { name: en.remoteAgents.revoke }));
    const err = await screen.findByTestId('remote-agents-error');
    expect(screen.getByRole('region', { name: en.remoteAgents.clients }).contains(err)).toBe(true);
    expect(screen.getByRole('region', { name: en.remoteAgents.title }).contains(err)).toBe(false);
  });

  it('a chosen vault main no longer offers keeps a chip, so it can be removed', async () => {
    withStatus({ readVaults: ['GROKBOT', 'NOTES', 'GONE'] });
    api().setConfig!.mockResolvedValue({ success: true, data: base });
    render(<RemoteAgentsSection />);
    expect((await screen.findByTestId('remote-agents-read-GONE')).textContent).toContain('GONE');
    fireEvent.click(screen.getByRole('button', { name: en.remoteAgents.vaultRemove.replace('{{vault}}', 'GONE') }));
    await waitFor(() => expect(window.mnemo.remoteAgents.setConfig).toHaveBeenCalledWith({ readVaults: ['NOTES'] }));
  });

  it('an agent list that names the write vault keeps it when a chip is removed', async () => {
    withStatus({ door: 'on', clients: cursors.slice(0, 1), agents: { 'nod-0001': { groups: ['read'], readVaults: ['GROKBOT', 'NOTES', 'RECHERCHE'] } } });
    api().setConfig!.mockResolvedValue({ success: true, data: base });
    render(<RemoteAgentsSection />);
    fireEvent.click(await screen.findByTestId('remote-agent-nod-0001-edit'));
    const card = screen.getByTestId('remote-agent-nod-0001-reads');
    fireEvent.click(within(card).getByRole('button', { name: en.remoteAgents.vaultRemove.replace('{{vault}}', 'Notes') }));
    await waitFor(() => expect(window.mnemo.remoteAgents.setConfig).toHaveBeenCalledWith({ agent: { clientId: 'nod-0001', groups: ['read'], readVaults: ['GROKBOT', 'RECHERCHE'] } }));
  });

  it('a hundred chosen vaults show twelve chips and « +N », never the wall again', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ token: `V${i}`, name: `Vault ${i}` }));
    api().vaults!.mockResolvedValue({ success: true, data: { vaults: [...OFFER, ...many] } });
    withStatus({ readVaults: ['GROKBOT', ...many.map((v) => v.token)] });
    render(<RemoteAgentsSection />);
    const reads = await screen.findByTestId('remote-agents-reads');
    expect(reads.querySelectorAll('[data-testid^="remote-agents-read-"]')).toHaveLength(12);
    fireEvent.click(screen.getByText('+18'));
    expect(reads.querySelectorAll('[data-testid^="remote-agents-read-"]')).toHaveLength(30);
  });
});
