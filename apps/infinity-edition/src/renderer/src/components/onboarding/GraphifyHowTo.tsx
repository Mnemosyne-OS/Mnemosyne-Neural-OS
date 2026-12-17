// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GraphifyHowTo — what someone without a graph yet reads (doc 208 §5.11), on
 * the onboarding and in Settings › Connectors: the two commands to run in a
 * project, what Mnemosyne OS then does with the graph, and graphify's credit.
 *
 * ⛔ Only `pip install graphifyy` and `graphify extract . --code-only`. Never
 * `graphify install`, `graphify claude install` or `graphify hook install`:
 * they write into the person's agent config and git hooks (doc 208 §5.8).
 *
 * In the theme's ink (internal window, skill style-cartouche).
 *
 * @module components/onboarding/GraphifyHowTo
 */
import { useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { GRAPHIFY_EXTRACT_COMMAND, GRAPHIFY_INSTALL_COMMAND, GRAPHIFY_REPO_URL } from './graphifyScan';

const code = { flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: 8, fontSize: 12, background: 'var(--bg-void)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', fontFamily: 'var(--font-mono)', overflowX: 'auto', whiteSpace: 'nowrap' } as const;
const iconBtn = { padding: 6, borderRadius: 8, cursor: 'pointer', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', display: 'inline-flex' } as const;

function CommandLine({ command }: { command: string }): JSX.Element {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = (): void => {
    navigator.clipboard.writeText(command).then(
      () => {
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1800);
      },
      (err: unknown) => console.warn('[GraphifyHowTo] copy failed:', err),
    );
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <code data-testid="graphify-command" style={code}>{command}</code>
      <button type="button" onClick={copy} aria-label={t('graphify.copy')} title={t('graphify.copy')} style={{ ...iconBtn, color: copied ? 'var(--accent-success-text)' : 'var(--text-secondary)' }}>
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </div>
  );
}

/** « Graph made by graphify (Apache-2.0) » and the link to its repository. */
export function GraphifyCredit(): JSX.Element {
  const { t } = useI18n();
  const open = (): void => {
    window.mnemo.openExternal(GRAPHIFY_REPO_URL).catch((err: unknown) => console.warn('[GraphifyHowTo] link failed:', err));
  };
  return (
    <div data-testid="graphify-credit" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11, color: 'var(--text-muted)' }}>
      <span>{t('graphify.credit')}</span>
      <button type="button" onClick={open} data-testid="graphify-repo-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: 0, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--accent)', fontSize: 11 }}>
        <ExternalLink size={12} aria-hidden />{t('graphify.repo')}
      </button>
    </div>
  );
}

/** The two commands and what Mnemosyne OS does with the graph they make. */
export default function GraphifyHowTo(): JSX.Element {
  const { t } = useI18n();
  const p = { margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 } as const;
  return (
    <div data-testid="graphify-howto" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p style={p}>{t('graphify.howtoLead')}</p>
      <CommandLine command={GRAPHIFY_INSTALL_COMMAND} />
      <CommandLine command={GRAPHIFY_EXTRACT_COMMAND} />
      <p style={p}>{t('graphify.what')}</p>
      <GraphifyCredit />
    </div>
  );
}
