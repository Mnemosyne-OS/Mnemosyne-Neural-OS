// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EgressError — an error of the diagnostic port, said in the person's
 * language (doc 284 §11.2): the sentence of what failed, what the code means
 * when the app knows it, and the code itself set apart as a code, for whoever
 * reports it.
 *
 * @module components/egress/EgressError
 */
import { useI18n } from '../../i18n/useI18n';

/** The codes main answers that have a sentence of their own. */
const KNOWN = new Set(['NOT_A_SHELL_FRAME', 'CONSENT_REQUIRED', 'NOT_KEPT', 'BAD_REQUEST']);

/** `sentence` says what failed; `code` is what main answered. */
export default function EgressError({ sentence, code, testId }: { sentence: string; code: string; testId?: string }): JSX.Element {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      data-testid={testId}
      style={{
        padding: '10px 12px', borderRadius: '8px',
        background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-border)',
        color: 'var(--accent-danger-text)', fontSize: '11px', lineHeight: 1.5,
      }}
    >
      {sentence}{' '}
      {KNOWN.has(code) ? <>{t(`egressPort.err.${code}`)}{' '}</> : null}
      <code style={{ fontFamily: 'ui-monospace, monospace', opacity: 0.8 }}>{code}</code>
    </div>
  );
}
