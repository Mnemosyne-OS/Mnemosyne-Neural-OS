// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RemoteAgentsSection — Settings › Agents › Remote agents (doc 167).
 *
 * One switch opens the door: an agent that runs elsewhere (Grok Bot, ChatGPT,
 * Claude.ai) reaches the memory through a URL protected by OAuth, and every
 * new connection is approved in a Mnemosyne dialog. The section says what the
 * door grants, the tunnel's state with the one gesture each state needs, the
 * URL to paste (only once the tunnel printed it), the agents connected, and
 * the last call. Who reaches the door is a choice too (doc 167 §17): the
 * internet through Tailscale Funnel, or the tailnet only through Serve.
 *
 * 🎭 Nothing is shown that main did not read: no URL before the tunnel
 * printed one, and a state that could not be read says so, with a retry.
 *
 * 2026-11-14 (AGT-3): two cards. The door first: who reaches it, then « Open
 * the door », the URL to copy and the agents connected. The default setting
 * every new agent gets (a dozen boxes and radios) moved to a second card below:
 * it buried the one gesture that matters under the whole configuration. Who
 * reaches the door stays ABOVE the button: the choice applies at the next
 * opening (remoteAgents.reachNextOpen), so opening first would publish the
 * door on the internet, the default.
 *
 * 2026-11-14 (AGT-3, second pass): the two cards are ONE cell of the tab's card
 * grid, so the default setting stays under the door at two and three columns
 * (as siblings it went under « Connect my coding agent », or beside the door).
 * And a refusal says what was refused: only an opening falls back on « The
 * door did not start », a setting on « The setting was not saved », a vault
 * main does not offer is named.
 *
 * 2026-11-27 (Tony, after connecting Nod): three cards in named areas (see
 * AgentsLayout), the door, the connected agents, the default. Each agent is a card with its
 * rights as pictos (RemoteAgentRow), the vaults are chips with a search
 * instead of a hundred boxes (RemoteVaultPicker), and a refusal of an agent's
 * setting or removal is said in the agents' card.
 *
 * Same day, the door's card: its state is a chip beside the title, who
 * reaches it is two tiles (Internet, Tailnet), the open button carries the
 * accent, « reopen at start » is a tile, the long sentences are tooltips.
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { Check, Copy, Globe, Network, Power, RotateCcw, UserCheck, Users } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { formatElapsed, type ElapsedUnits } from '../../../../lib/formatElapsed';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { copyToClipboard } from '../../../../utils/clipboard';
import { emitVaultTreeChanged } from '../../../../lib/vaultEvents';
import { SettingsCard } from '../../SettingsCard';
import { button, hint } from '../web/webStyles';
import RemoteAgentGroups from './RemoteAgentGroups';
import RemoteAgentRow from './RemoteAgentRow';
import RemoteVaultPicker from './RemoteVaultPicker';
import { lastCallOf, sharedNames } from './remoteAgentRights';
import './remoteAgents.css';

type Status = NonNullable<Awaited<ReturnType<Window['mnemo']['remoteAgents']['status']>>['data']>;
type Offered = NonNullable<Awaited<ReturnType<Window['mnemo']['remoteAgents']['vaults']>>['data']>['vaults'];

/** Given to every connected agent at once (the default), or asked again of each one (doc 167 §10). */
const CONSENT_MODES = ['global', 'perAgent'] as const;
/** Who reaches the door (doc 167 §17): the internet (Funnel, the default) or the tailnet only (Serve). */
const REACHES = ['public', 'tailnet'] as const;
type ConfigPatch = Parameters<Window['mnemo']['remoteAgents']['setConfig']>[0];
/** How many journal lines the section shows. */
const JOURNAL_SHOWN = 8;

const TAILSCALE_DOWNLOAD = 'https://tailscale.com/download';
/** The last call's age is redrawn this often while the section is open. */
const CLOCK_MS = 30_000;
/** Opening reads Tailscale (up to 8 s) and waits for the door to be ready (up to 20 s). */
const ENABLE_TIMEOUT_MS = 60_000;

/** What a refused click was trying to do: it picks the sentence an unknown code falls back on. */
type Failed = 'open' | 'close' | 'save' | 'copy' | 'revoke';

/**
 * A refusal to say: main's code (shown raw beside the sentence), what was
 * refused, and the card it is said in, the one where the click was (AGT-3).
 */
interface ActionError { code: string; failed: Failed; card: Card }

/** The card a refusal is said in: the one where the click was. */
type Card = 'door' | 'agents' | 'defaults';

/** Only an opening says the door did not start (AGT-3, second pass). */
const FALLBACK_KEYS: Record<Failed, string> = {
  open: 'remoteAgents.doorFailed',
  close: 'remoteAgents.closeFailed',
  save: 'remoteAgents.saveFailed',
  copy: 'remoteAgents.copyRefused',
  revoke: 'remoteAgents.revokeFailed',
};

/** `VAULT_NOT_OFFERED:<token>` (remoteAgentsVaults.ts): the vault main refused, or null. */
function refusedVault(code: string): string | null {
  const token = /^VAULT_NOT_OFFERED:(.+)$/.exec(code)?.[1];
  return token && token !== '?' ? token : null;
}

/** The sentence for a failure code main reported, or null for an unknown one. */
function doorErrorKey(code: string): string | null {
  if (code === 'DOOR_BUNDLE_MISSING') return 'remoteAgents.doorBundleMissing';
  if (code === 'MEMORY_SERVER_MISSING') return 'remoteAgents.memoryMissing';
  if (code === 'WRITE_VAULT_PROTECTED') return 'remoteAgents.writeVaultProtected';
  if (code === 'ALREADY_STARTING') return 'remoteAgents.alreadyStarting';
  if (code === 'NO_WORKSPACE_ROOT' || code === 'WRITE_VAULT_NOT_CREATED' || code.startsWith('VAULT_CREATE_FAILED')) return 'remoteAgents.writeVaultNotCreated';
  return null;
}

/**
 * Creates the write vault in the workspace root, through the channel every
 * « new vault » gesture uses. CUSTOM is born mixing with no other vault, so
 * what a remote agent writes stays apart from the person's memory.
 */
async function createWriteVault(name: string): Promise<void> {
  const cfg = await withIpcTimeout(window.mnemo.vault.getConfig(), 'vault.getConfig');
  const parentDir = cfg?.rootPath;
  if (!parentDir) throw new Error('NO_WORKSPACE_ROOT');
  const res = await withIpcTimeout(window.mnemo.vault.create({
    parentDir,
    parentId: null,
    displayName: name,
    type: 'CUSTOM',
    color: '#7c8ce0',
    icon: '🌐',
  }), 'vault.create');
  if (res?.success === false || !res?.manifest) throw new Error(`VAULT_CREATE_FAILED ${res?.error ?? ''}`.trim());
  emitVaultTreeChanged({ reason: 'created' });
}

/** The journal's word for each way a call ends. */
const OUTCOME_KEYS = { answered: 'remoteAgents.callOk', refused: 'remoteAgents.callRefused', error: 'remoteAgents.callError' } as const;
const LAST_CALL_KEYS = { answered: 'remoteAgents.lastCall', refused: 'remoteAgents.lastCallRefused', error: 'remoteAgents.lastCallError' } as const;

/**
 * The tab's cards in named areas, so each column keeps its own height (Tony,
 * 2026-11-27, at three columns: the grid's rows left holes under every short
 * card). Connect and the door are one stack, never two grid rows. The areas
 * change with the width the tab gives (container query in remoteAgents.css):
 * one column; then stack + default | agents; then stack | agents | default.
 */
function AgentsLayout({ lead, door, agents, defaults }: { lead?: ReactNode; door: ReactNode; agents?: ReactNode; defaults?: ReactNode }): JSX.Element {
  return (
    <div className="ra-layout-host" data-testid="remote-agents-cards">
      <div className={`ra-layout${agents ? '' : ' no-agents'}`}>
        <div className="ra-area-stack">
          {lead && <div className="ra-area-connect">{lead}</div>}
          <div className="ra-area-door">{door}</div>
        </div>
        {agents && <div className="ra-area-agents">{agents}</div>}
        {defaults && <div className="ra-area-default">{defaults}</div>}
      </div>
    </div>
  );
}

export default function RemoteAgentsSection({ lead }: {
  /** The card shown first in the same layout (Settings › Agents passes « Connect my coding agent »). */
  lead?: ReactNode;
} = {}): JSX.Element {
  const { t } = useI18n();
  const [status, setStatus] = useState<Status | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  /** The last refused click, with what it tried and the card it is said in (AGT-3). */
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [offer, setOffer] = useState<Offered | null>(null);
  const [offerError, setOfferError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [autoCopied, setAutoCopied] = useState(false);
  const aliveRef = useRef(true);
  /** Set by the open click: the URL the tunnel prints next is copied once. */
  const wantCopyRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const read = useCallback(async () => {
    try {
      const r = await withIpcTimeout(window.mnemo.remoteAgents.status(), 'remoteAgents.status');
      if (!aliveRef.current) return;
      if (r.success && r.data) {
        setStatus(r.data);
        setReadError(null);
      } else {
        setReadError(r.error ?? 'STATUS_UNREADABLE');
      }
    } catch (err) {
      if (aliveRef.current) setReadError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const readOffer = useCallback(async () => {
    try {
      const r = await withIpcTimeout(window.mnemo.remoteAgents.vaults(), 'remoteAgents.vaults');
      if (!aliveRef.current) return;
      if (r.success && r.data) {
        setOffer(r.data.vaults);
        setOfferError(null);
      } else {
        setOfferError(r.error ?? 'VAULTS_UNREADABLE');
      }
    } catch (err) {
      if (aliveRef.current) setOfferError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void read();
    void readOffer();
    const off = window.mnemo.remoteAgents.onChanged((next) => {
      if (aliveRef.current) setStatus(next);
    });
    return off;
  }, [read, readOffer]);

  /** Saves one change at once; main refuses what it does not offer, and says why. */
  const save = async (patch: ConfigPatch, card: Card = 'door'): Promise<void> => {
    setBusy(true);
    setActionError(null);
    try {
      const r = await withIpcTimeout(window.mnemo.remoteAgents.setConfig(patch), 'remoteAgents.setConfig');
      if (!aliveRef.current) return;
      if (r.data) setStatus(r.data);
      if (!r.success) setActionError({ code: r.error ?? 'SAVE_FAILED', failed: 'save', card });
    } catch (err) {
      if (aliveRef.current) setActionError({ code: err instanceof Error ? err.message : String(err), failed: 'save', card });
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  // The clock only runs while there is an age to redraw. It starts from now at
  // each new call: a burst of calls re-arms it, and the age must not stay frozen.
  const lastAt = status?.lastCall?.at;
  useEffect(() => {
    if (!lastAt) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(id);
  }, [lastAt]);

  const run = async (action: 'enable' | 'disable'): Promise<void> => {
    if (action === 'disable') wantCopyRef.current = false;
    const failed: Failed = action === 'enable' ? 'open' : 'close';
    setBusy(true);
    setActionError(null);
    try {
      const r = await withIpcTimeout(window.mnemo.remoteAgents[action](), `remoteAgents.${action}`, action === 'enable' ? ENABLE_TIMEOUT_MS : undefined);
      if (!aliveRef.current) return;
      if (r.data) setStatus(r.data);
      // A door that did not open publishes no URL to copy.
      if (!r.success) wantCopyRef.current = false;
      // A tunnel code is already explained by the tunnel line, and a close the
      // person asked for is not an error: say only the others.
      if (!r.success && r.error && !r.error.startsWith('TUNNEL_') && r.error !== 'CLOSED_WHILE_STARTING') setActionError({ code: r.error, failed, card: 'door' });
    } catch (err) {
      wantCopyRef.current = false;
      if (aliveRef.current) setActionError({ code: err instanceof Error ? err.message : String(err), failed, card: 'door' });
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  /**
   * One click: the write vault when main measured that none exists, then the
   * door, then the URL copied the moment the tunnel prints it. A vault that
   * exists out of reach, or a list main could not read, is never created
   * again: the plain open says why it refuses.
   */
  const openDoor = async (): Promise<void> => {
    if (status?.writeVaultExists === false) {
      setBusy(true);
      setActionError(null);
      try {
        await createWriteVault(status.writeVault);
        const r = await withIpcTimeout(window.mnemo.remoteAgents.status(), 'remoteAgents.status');
        if (!aliveRef.current) return;
        if (r.data) setStatus(r.data);
        void readOffer();
        // Created but still not found under that name: say it, never open on it.
        if (r.data?.writeVaultExists !== true) {
          setActionError({ code: 'WRITE_VAULT_NOT_CREATED', failed: 'open', card: 'door' });
          setBusy(false);
          return;
        }
      } catch (err) {
        if (!aliveRef.current) return;
        setActionError({ code: err instanceof Error ? err.message : String(err), failed: 'open', card: 'door' });
        setBusy(false);
        return;
      }
    }
    setAutoCopied(false);
    wantCopyRef.current = true;
    await run('enable');
  };

  // The house helper: navigator.clipboard alone refuses when the window lost the focus.
  const copy = async (text: string): Promise<boolean> => {
    const ok = await copyToClipboard(text);
    if (!aliveRef.current) return false;
    if (!ok) {
      setActionError({ code: 'CLIPBOARD_REFUSED', failed: 'copy', card: 'door' });
      return false;
    }
    setCopied(true);
    setTimeout(() => { if (aliveRef.current) setCopied(false); }, 2_000);
    return true;
  };

  // The URL the person's open click was waiting for: copied once, when the
  // tunnel prints it (it can take a while: Funnel may first need enabling).
  // Never on a page that merely opens over a door already running.
  const mcpUrl = status?.mcpUrl ?? null;
  useEffect(() => {
    copyOncePrinted(mcpUrl, wantCopyRef, aliveRef, copy, setAutoCopied);
  }, [mcpUrl]);

  // A refusal still shown (say a default-setting box) belongs to its own click:
  // it is cleared here, not carried into the door's card beside a removal that worked.
  const revoke = async (clientId: string): Promise<void> => {
    setActionError(null);
    try {
      const r = await withIpcTimeout(window.mnemo.remoteAgents.revokeClient(clientId), 'remoteAgents.revokeClient');
      if (!r.success && aliveRef.current) setActionError({ code: r.error ?? 'REVOKE_FAILED', failed: 'revoke', card: 'agents' });
    } catch (err) {
      if (aliveRef.current) setActionError({ code: err instanceof Error ? err.message : String(err), failed: 'revoke', card: 'agents' });
    }
  };

  const open = (url: string): void => {
    window.mnemo.openExternal(url).catch((err: unknown) => console.warn('[RemoteAgentsSection] openExternal failed:', err));
  };

  // The title is the card's (AGT-3: a SettingsCard, like its neighbour
  // « Connect my coding agent »). The one-line promise is the state chip's
  // tooltip since 2026-11-27: no paragraph above the controls.
  const column = { display: 'flex', flexDirection: 'column', gap: 10 } as const;

  if (!status) return loadingLayout(t, lead, column, readError, read);

  const units: ElapsedUnits = { s: t('cockpit.unit.s'), m: t('cockpit.unit.m'), h: t('cockpit.unit.h'), d: t('cockpit.unit.d') };
  const tunnel = status.tunnel;
  const doorOn = status.door === 'on' || status.door === 'starting';
  // The last refused click, or else the door main reports failed (an opening).
  const shown: ActionError | null = shownError(actionError, status);
  const lastCallMs = status.lastCall ? Date.parse(status.lastCall.at) : NaN;
  /** A refused vault by the name the list shows, else main's token. */
  const vaultName = (token: string): string => offer?.find((v) => v.token === token)?.name ?? token;
  const errorSentence = (e: ActionError): string => {
    const known = doorErrorKey(e.code);
    if (known) return t(known);
    const vault = refusedVault(e.code);
    if (vault) return t('remoteAgents.vaultNotOffered', { vault: vaultName(vault) });
    return t(FALLBACK_KEYS[e.failed]);
  };
  // A refusal is said in the card of its click: a default-setting tile in the
  // default's, an agent's setting or removal in the agents', the rest (the
  // door, the tunnel, a copy) in the door's.
  const errorCard: Card | null = shown?.card ?? null;
  const shared = sharedNames(status.clients);
  const defaults = { groups: status.groups, readVaults: status.readVaults.filter((v) => v !== status.writeVault) };
  const errorLine = shown && (
    <div style={{ fontSize: 11, color: 'var(--accent-warning-text)' }} data-testid="remote-agents-error">
      {errorSentence(shown)} <code>{shown.code}</code>
    </div>
  );

  const view: RemoteView = {
    t, status, busy, save, run, openDoor, open, autoCopied, copied, copy, tunnel, now, units, lastCallMs, errorCard, errorLine,
    column, offer, offerError, readOffer, shared, defaults, revoke, doorOn,
  };

  return (
    <AgentsLayout
    lead={lead}
    door={doorCard(view)}

    // The agents the door knows, each a card (doc 167 §12); only a running door lists them.
    agents={status.door === 'on' ? agentsCard(view) : undefined}

    // AGT-3: what every new agent gets, in its own card near the door.
    defaults={defaultsCard(view)}
    />
  );
}

/**
 * The person's choices: the vault writes land in, the vaults reads reach, the
 * tool groups. Each change is saved at once (main refuses what it does not
 * offer). The offer comes from main and never holds a MAXIMUM vault.
 */
function Choices({ status, offer, offerError, busy, onSave, onRetry }: {
  status: Status;
  offer: Offered | null;
  offerError: string | null;
  busy: boolean;
  onSave: (patch: ConfigPatch) => void;
  onRetry: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const label = { fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)' } as const;

  if (!offer) {
    return offerError ? (
      <div style={{ fontSize: 11.5, color: 'var(--accent-warning-text)' }} data-testid="remote-agents-offer-error">
        {t('remoteAgents.vaultsFailed')} <code>{offerError}</code>{' '}
        <button type="button" onClick={onRetry} style={{ ...button, padding: '4px 10px', fontSize: 11 }}>{t('remoteAgents.retry')}</button>
      </div>
    ) : <div style={hint}>{t('remoteAgents.loading')}</div>;
  }

  const writeExists = offer.some((v) => v.token === status.writeVault);
  // status.readVaults is what reads reach: the write vault plus the chosen ones.
  const chosenReads = status.readVaults.filter((v) => v !== status.writeVault);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="remote-agents-choices">
      {/* The title « Default setting » is the card's (AGT-3). */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <label style={label} htmlFor="remote-agents-write">{t('remoteAgents.writeLabel')}</label>
        <select
          id="remote-agents-write"
          data-testid="remote-agents-write"
          disabled={busy}
          value={status.writeVault}
          onChange={(e) => onSave({ writeVault: e.target.value })}
          style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', maxWidth: 320 }}
        >
          {!writeExists && <option value={status.writeVault}>{t('remoteAgents.vaultMissingOption', { vault: status.writeVault })}</option>}
          {offer.map((v) => <option key={v.token} value={v.token}>{v.name}</option>)}
        </select>
        {/* Main measured no vault of that name anywhere: the open button creates it. Otherwise it exists out of reach (off, or MAXIMUM). */}
        {!writeExists && <span style={{ fontSize: 11, color: 'var(--accent-warning-text)' }} data-testid="remote-agents-write-missing">{t(status.writeVaultExists === false ? 'remoteAgents.vaultWillBeCreated' : 'remoteAgents.vaultMissing', { vault: status.writeVault })}</span>}
      </div>

      <RemoteAgentGroups groups={status.groups} busy={busy} testPrefix="remote-agents" onChange={(groups) => onSave({ groups })} />

      <RemoteVaultPicker chosen={chosenReads} offer={offer} writeVault={status.writeVault} busy={busy} testPrefix="remote-agents" onChange={(readVaults) => onSave({ readVaults })} />

      {/* What ticking more does to the agents already approved (doc 167 §10): said under the boxes, in both modes. */}
      <div className="ra-block">
        <span className="ra-block-label" id="remote-agents-consent-label">{t('remoteAgents.consentModeLabel')}</span>
        <div role="radiogroup" aria-labelledby="remote-agents-consent-label" className="ra-seg" data-testid="remote-agents-consent-mode">
          {CONSENT_MODES.map((mode) => {
            const Icon = mode === 'global' ? Users : UserCheck;
            const long = t(mode === 'global' ? 'remoteAgents.consentGlobal' : 'remoteAgents.consentPerAgent');
            return (
              <label key={mode} className={status.consentMode === mode ? 'chosen' : ''} title={long}>
                <input className="ra-hidden-input" type="radio" name="remote-agents-consent-mode" disabled={busy} checked={status.consentMode === mode} onChange={() => onSave({ consentMode: mode })} aria-label={long} />
                <Icon size={13} aria-hidden />
                {t(mode === 'global' ? 'remoteAgents.consentGlobalShort' : 'remoteAgents.consentPerAgentShort')}
              </label>
            );
          })}
        </div>
        <span style={hint} data-testid="remote-agents-consent-note">{t(status.consentMode === 'perAgent' ? 'remoteAgents.consentPerAgentNote' : 'remoteAgents.consentGlobalNote')}</span>
      </div>
    </div>
  );
}

/**
 * Who reaches the door (doc 167 §17). Saved at once; main applies it at the
 * next opening, so a door already published on the other reach says so
 * under the choice instead of pretending it switched.
 */
function ReachChoice({ status, busy, onSave }: { status: Status; busy: boolean; onSave: (patch: ConfigPatch) => void }): JSX.Element {
  const { t } = useI18n();
  const published = status.tunnel.reach;
  const doorUp = status.door === 'on' || status.door === 'starting';
  return (
    <div className="ra-block" data-testid="remote-agents-reach">
      <span className="ra-block-label" id="remote-agents-reach-label">{t('remoteAgents.reachLabel')}</span>
      <div role="radiogroup" aria-labelledby="remote-agents-reach-label" className="ra-seg">
        {REACHES.map((reach) => {
          const Icon = reach === 'tailnet' ? Network : Globe;
          const long = t(reach === 'tailnet' ? 'remoteAgents.reachTailnet' : 'remoteAgents.reachPublic');
          return (
            <label key={reach} className={status.reach === reach ? 'chosen' : ''} title={long}>
              <input className="ra-hidden-input" type="radio" name="remote-agents-reach" disabled={busy} checked={status.reach === reach} onChange={() => onSave({ reach })} aria-label={long} data-testid={`remote-agents-reach-${reach}`} />
              <Icon size={13} aria-hidden />
              {t(reach === 'tailnet' ? 'remoteAgents.reachTailnetShort' : 'remoteAgents.reachPublicShort')}
            </label>
          );
        })}
      </div>
      <span style={hint} data-testid="remote-agents-reach-note">{t(status.reach === 'tailnet' ? 'remoteAgents.reachTailnetNote' : 'remoteAgents.reachPublicNote')}</span>
      {doorUp && published !== null && published !== status.reach && (
        <span style={{ fontSize: 11, color: 'var(--accent-warning-text)' }} data-testid="remote-agents-reach-next-open">{t('remoteAgents.reachNextOpen')}</span>
      )}
    </div>
  );
}

/** The door's state beside the card's title; the tooltip carries the card's one-line promise. */
function DoorState({ door }: { door: Status['door'] }): JSX.Element {
  const { t } = useI18n();
  const key = door === 'on' ? 'remoteAgents.stateOpen' : door === 'starting' ? 'remoteAgents.opening' : door === 'failed' ? 'remoteAgents.stateFailed' : 'remoteAgents.stateClosed';
  return (
    <span className={`ra-state ${door}`} title={t('remoteAgents.subtitle')} data-testid="remote-agents-state">
      <span className="ra-state-dot" aria-hidden />
      {t(key)}
    </span>
  );
}

/**
 * One sentence per tunnel state, and the one gesture that state needs. The
 * reach is the tunnel's own (what it publishes), the chosen one before it
 * has any.
 */
function TunnelLine({ tunnel, chosen, onOpen }: { tunnel: Status['tunnel']; chosen: Status['reach']; onOpen: (url: string) => void }): JSX.Element | null {
  const { t } = useI18n();
  const tailnet = (tunnel.reach ?? chosen) === 'tailnet';
  const small = { ...button, padding: '4px 10px', fontSize: 11 };
  const line = (key: string, extra?: JSX.Element): JSX.Element => (
    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} data-testid={`remote-agents-tunnel-${tunnel.phase}`}>
      <span>{t(key)}</span>
      {extra}
      {tunnel.error && <code style={{ fontSize: 10.5 }}>{tunnel.error}</code>}
    </div>
  );
  switch (tunnel.phase) {
    case 'off':
    case 'open':
      return null;
    case 'checking':
      return line('remoteAgents.tunnelChecking');
    case 'not-installed':
      return line('remoteAgents.tunnelNotInstalled', <button type="button" onClick={() => onOpen(TAILSCALE_DOWNLOAD)} style={small}>{t('remoteAgents.installTailscale')}</button>);
    case 'not-running':
      return line('remoteAgents.tunnelNotRunning');
    case 'needs-login':
      return line('remoteAgents.tunnelNeedsLogin');
    case 'funnel-present':
      return line('remoteAgents.tunnelFunnelPresent');
    case 'needs-enable':
      return line(tailnet ? 'remoteAgents.tunnelNeedsServe' : 'remoteAgents.tunnelNeedsFunnel', tunnel.enableUrl
        ? <button type="button" onClick={() => onOpen(tunnel.enableUrl ?? '')} style={small}>{t(tailnet ? 'remoteAgents.enableServe' : 'remoteAgents.enableFunnel')}</button>
        : undefined);
    case 'starting':
      return line(tailnet ? 'remoteAgents.tunnelStartingTailnet' : 'remoteAgents.tunnelStarting');
    case 'failed':
      return line('remoteAgents.tunnelFailed');
  }
}

type Translate = ReturnType<typeof useI18n>['t'];

/** Everything the cards read. */
interface RemoteView {
  t: Translate;
  status: Status;
  busy: boolean;
  save: (patch: ConfigPatch, card?: Card) => Promise<void>;
  run: (action: 'enable' | 'disable') => Promise<void>;
  openDoor: () => Promise<void>;
  open: (url: string) => void;
  autoCopied: boolean;
  copied: boolean;
  copy: (text: string) => Promise<boolean>;
  tunnel: Status['tunnel'];
  now: number;
  units: ElapsedUnits;
  lastCallMs: number;
  errorCard: Card | null;
  errorLine: ReactNode;
  column: { readonly display: 'flex'; readonly flexDirection: 'column'; readonly gap: 10 };
  offer: Offered | null;
  offerError: string | null;
  readOffer: () => Promise<void>;
  shared: ReturnType<typeof sharedNames>;
  defaults: { groups: Status['groups']; readVaults: Status['readVaults'] };
  revoke: (clientId: string) => Promise<void>;
  doorOn: boolean;
}

/** The URL the person's open click was waiting for: copied once, when the tunnel prints it. */
function copyOncePrinted(
  mcpUrl: string | null,
  wantCopyRef: MutableRefObject<boolean>,
  aliveRef: MutableRefObject<boolean>,
  copy: (text: string) => Promise<boolean>,
  setAutoCopied: (v: boolean) => void,
): void {
  if (!mcpUrl || !wantCopyRef.current) return;
  wantCopyRef.current = false;
  void copy(mcpUrl).then((ok) => { if (ok && aliveRef.current) setAutoCopied(true); });
}

/** The last refused click, or else the door main reports failed (an opening). */
function shownError(actionError: ActionError | null, status: Status): ActionError | null {
  return actionError
    ?? (status.door === 'failed' && status.error ? { code: status.error, failed: 'open', card: 'door' } : null);
}

/** Before the first status: loading, or the read refused with a retry. */
function loadingLayout(
  t: Translate,
  lead: ReactNode,
  column: RemoteView['column'],
  readError: string | null,
  read: () => Promise<void>,
): JSX.Element {
  return (
    <AgentsLayout lead={lead} door={(
    <SettingsCard title={t('remoteAgents.title')}>
      <div style={column} data-testid="remote-agents">
        {readError ? (
          <div style={{ fontSize: 11.5, color: 'var(--accent-warning-text)' }} data-testid="remote-agents-read-error">
            {t('remoteAgents.readFailed')} <code>{readError}</code>{' '}
            <button type="button" onClick={() => { void read(); }} style={{ ...button, padding: '4px 10px', fontSize: 12 }}>{t('remoteAgents.retry')}</button>
          </div>
        ) : (
          <div style={hint}>{t('remoteAgents.loading')}</div>
        )}
      </div>
    </SettingsCard>
    )} />
  );
}

/** The door: open or close it, and reopen it at start. */
function doorButtons(view: RemoteView): JSX.Element {
  const { t, status, busy, save, run, openDoor, doorOn } = view;
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      {doorOn ? (
        <button type="button" className="ra-primary" data-testid="remote-agents-close" disabled={busy} onClick={() => { void run('disable'); }}>
          <Power size={14} aria-hidden />
          {status.door === 'starting' ? t('remoteAgents.opening') : t('remoteAgents.close')}
        </button>
      ) : (
        <button type="button" className="ra-primary" data-testid="remote-agents-open" disabled={busy} onClick={() => { void openDoor(); }}>
          <Power size={14} aria-hidden />
          {status.writeVaultExists === false ? t('remoteAgents.createAndOpen', { vault: status.writeVault }) : t('remoteAgents.open')}
        </button>
      )}

      {/* Doc 167 §14: ticking it once is the gesture; the tooltip says what it does, and so does the notice at each start. */}
      <label className={`ra-tile${status.openAtStart ? ' chosen' : ''}`} title={t('remoteAgents.openAtStart')}>
        <input className="ra-hidden-input" type="checkbox" disabled={busy} checked={status.openAtStart === true} onChange={() => { void save({ openAtStart: !status.openAtStart }); }} aria-label={t('remoteAgents.openAtStart')} data-testid="remote-agents-open-at-start" />
        <RotateCcw size={14} aria-hidden />
        {t('remoteAgents.openAtStartShort')}
      </label>
    </div>
  );
}

/** The URL to paste, once the tunnel printed it. */
function urlBlock(view: RemoteView, mcpUrl: string): JSX.Element {
  const { t, copied, copy, tunnel } = view;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }} data-testid="remote-agents-url">
      <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)' }}>{t('remoteAgents.urlLabel')}</span>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <code style={{ fontSize: 12, padding: '4px 8px', borderRadius: 6, background: 'var(--bg-input)', color: 'var(--text-primary)', wordBreak: 'break-all' }}>{mcpUrl}</code>
        <button type="button" className={`ra-tile${copied ? ' chosen' : ''}`} onClick={() => { void copy(mcpUrl); }}>
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          {copied ? t('remoteAgents.copied') : t('remoteAgents.copy')}
        </button>
      </div>
      <span style={hint} data-testid="remote-agents-url-hint">{t(tunnel.reach === 'tailnet' ? 'remoteAgents.urlHintTailnet' : 'remoteAgents.urlHint')}</span>
    </div>
  );
}

/** The calls the door answered, the last ones first. */
function journalBlock(view: RemoteView): JSX.Element {
  const { t, status, now, units } = view;
  return (
    <details data-testid="remote-agents-journal">
      {/* The count says what the list shows, not what main keeps. */}
      <summary style={{ fontSize: 11.5, cursor: 'pointer', color: 'var(--text-secondary)' }}>{t('remoteAgents.journal', { n: Math.min(status.journal.length, JOURNAL_SHOWN) })}</summary>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 11, color: 'var(--text-secondary)' }}>
        {status.journal.slice(0, JOURNAL_SHOWN).map((c, i) => {
          const at = Date.parse(c.at);
          return (
            <li key={`${c.at}-${i}`}>
              <code>{c.tool}</code> · {t(OUTCOME_KEYS[c.outcome])}
              {Number.isFinite(at) && ` · ${t('remoteAgents.ago', { ago: formatElapsed(now - at, units) })}`}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/** The door's card: who reaches it, the button, the tunnel, the URL, the calls. */
function doorCard(view: RemoteView): JSX.Element {
  const { t, status, busy, save, open, autoCopied, tunnel, now, units, lastCallMs, errorCard, errorLine, column } = view;
  return (
    <SettingsCard title={t('remoteAgents.title')} aside={<DoorState door={status.door} />}>
    <div style={column} data-testid="remote-agents">

      {/* Who reaches the door comes BEFORE the button: it applies at the next opening. */}
      <ReachChoice status={status} busy={busy} onSave={(p) => { void save(p); }} />

      {doorButtons(view)}
      {status.openedAtStart && status.door === 'on' && (
        <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--accent)' }} data-testid="remote-agents-opened-at-start">{t('remoteAgents.openedAtStart')}</div>
      )}

      <TunnelLine tunnel={tunnel} chosen={status.reach} onOpen={open} />

      {autoCopied && status.mcpUrl && (
        <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--accent)' }} data-testid="remote-agents-url-copied">{t('remoteAgents.urlCopied')}</div>
      )}

      {status.mcpUrl && urlBlock(view, status.mcpUrl)}

      {status.pendingConsents > 0 && (
        <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--accent)' }} data-testid="remote-agents-pending">{t('remoteAgents.pending')}</div>
      )}

      {status.lastCall && Number.isFinite(lastCallMs) && (
        <div style={hint} data-testid="remote-agents-last-call">
          {t(LAST_CALL_KEYS[status.lastCall.outcome], { tool: status.lastCall.tool, ago: formatElapsed(now - lastCallMs, units) })}
        </div>
      )}

      {status.journal.length > 1 && journalBlock(view)}

      {errorCard === 'door' && errorLine}
    </div>
    </SettingsCard>
  );
}

/** The agents the door knows, each a card (doc 167 §12); only a running door lists them. */
function agentsCard(view: RemoteView): JSX.Element {
  const { t, status, busy, save, now, units, errorCard, errorLine, column, offer, shared, defaults, revoke } = view;
  return (
    <SettingsCard title={t('remoteAgents.clients')}>
      <div style={column}>
        {status.clients.length === 0 ? (
          <span style={hint} data-testid="remote-agents-clients">{t('remoteAgents.noClients')}</span>
        ) : (
          <div className="ra-agents" data-testid="remote-agents-clients">
            {status.clients.map((c) => {
              const last = lastCallOf(status.journal, c.clientId);
              const lastMs = last ? Date.parse(last.at) : NaN;
              return (
                <RemoteAgentRow
                  key={c.clientId}
                  client={c}
                  setting={status.agents?.[c.clientId]}
                  defaults={defaults}
                  offer={offer}
                  writeVault={status.writeVault}
                  busy={busy}
                  showId={shared.has(c.clientName ?? c.clientId)}
                  lastCallAgo={Number.isFinite(lastMs) ? formatElapsed(now - lastMs, units) : null}
                  onSave={(p) => { void save(p, 'agents'); }}
                  onRevoke={() => { void revoke(c.clientId); }}
                />
              );
            })}
          </div>
        )}
        {errorCard === 'agents' && errorLine}
      </div>
    </SettingsCard>
  );
}

/** AGT-3: what every new agent gets, in its own card near the door. */
function defaultsCard(view: RemoteView): JSX.Element {
  const { t, status, busy, save, errorCard, errorLine, column, offer, offerError, readOffer } = view;
  return (
    <SettingsCard title={t('remoteAgents.defaultSettingTitle')}>
      <div style={column}>
        <Choices status={status} offer={offer} offerError={offerError} busy={busy} onSave={(p) => { void save(p, 'defaults'); }} onRetry={() => { void readOffer(); }} />
        {errorCard === 'defaults' && errorLine}
      </div>
    </SettingsCard>
  );
}
