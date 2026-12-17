// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EgressSideLists — the two lists that stand beside the network journal in
 * Settings › Governance › Diagnostic port (doc 284 §4.3, §11.2):
 *
 *   - the ports the app listens on, the ones reachable from the network first;
 *   - who read the journal through the port, and when.
 *
 * Each says « unknown » when main could not read it: an empty list is a fact
 * (no port, no read), never the face of a failed read.
 *
 * @module components/egress/EgressSideLists
 */
import { useI18n } from '../../i18n/useI18n';
import type { EgressScreenData } from '../../lib/egressView';
import './egress.css';

/** The ports the main process listens on. */
export function EgressListeningList({ listening }: { listening: EgressScreenData['listening'] }): JSX.Element {
  const { t } = useI18n();
  if (!listening.known) {
    return <p className="ej-note" data-tone="danger" role="alert" data-testid="egress-listening-unknown">{t('egressPort.listen.unknown')} <code>{listening.error}</code></p>;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="egress-listening">
      {listening.ports.length === 0
        ? <p className="ej-note">{t('egressPort.listen.none')}</p>
        : (
          <ul className="ej-side">
            {listening.ports.map((p) => (
              <li key={`${p.proto}|${p.address}|${p.port}`} className="ej-siderow" data-testid="egress-listening-port">
                <span className="ej-mono">{p.address}:{p.port}</span>
                <span className="ej-tag">{p.proto}</span>
                <span className="ej-grow">{p.name ? t(`egressPort.listen.name.${p.name}`) : t('egressPort.listen.name.unnamed')}</span>
                <span className="ej-tag" data-tone={p.beyondMachine ? 'warn' : undefined}>
                  {p.beyondMachine ? t('egressPort.listen.beyond') : t('egressPort.listen.local')}
                </span>
              </li>
            ))}
          </ul>
        )}
      <p className="ej-note">{t('egressPort.listen.scope')}</p>
    </div>
  );
}

/** Who read the journal through the port: the app the SDK door knows, never the model behind it. */
export function EgressReadsList({ agentReads }: { agentReads: EgressScreenData['agentReads'] }): JSX.Element {
  const { t } = useI18n();
  if (!agentReads.known) {
    return <p className="ej-note" data-tone="danger" role="alert" data-testid="egress-reads-unknown">{t('egressPort.reads.unknown')} <code>{agentReads.error}</code></p>;
  }
  if (agentReads.reads.length === 0) return <p className="ej-note" data-testid="egress-reads-none">{t('egressPort.reads.none')}</p>;
  return (
    <>
      <ul className="ej-side" data-testid="egress-reads">
        {agentReads.reads.map((r, i) => (
          <li key={`${r.at}|${i}`} className="ej-siderow">
            <span className="ej-tag">{new Date(r.at).toLocaleString()}</span>
            <span className="ej-grow">{r.appName ?? r.appId}</span>
            <span className="ej-tag">{t(`egressPort.reads.method_${r.method}`)}</span>
            <span className="ej-tag" data-tone={r.answered === 'PORT_OFF' ? 'warn' : undefined}>
              {r.answered === 'PORT_OFF' ? t('egressPort.reads.refused') : t('egressPort.reads.read')}
            </span>
          </li>
        ))}
      </ul>
      {agentReads.reads.length < agentReads.total && (
        <p className="ej-note" data-testid="egress-reads-cut">{t('egressPort.reads.shown', { n: agentReads.reads.length, total: agentReads.total })}</p>
      )}
    </>
  );
}
