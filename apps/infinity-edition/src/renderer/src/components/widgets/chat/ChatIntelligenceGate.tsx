// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatIntelligenceGate — the first-run card that takes the composer's place when
 * nothing can answer a question yet.
 *
 * The failure it removes: a new user opens the chat, writes a real paragraph —
 * the one they came here for — presses Enter, and gets an error saying no model
 * is configured. The text is not lost, but the first impression is. The doors to
 * fix it were three widgets away, and nothing said so.
 *
 * FIRST RUN ONLY. Once this install has had a working route, the latch is set and
 * this never returns: someone who has been chatting for a month and then hits a
 * dead key gets the error message, which is enough for a user who already knows
 * where Settings are. The card is an introduction, not a permanent guard.
 *
 * It also never speaks about what it did not read — see intelligenceReadiness.
 *
 * @module chat/ChatIntelligenceGate
 */
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import { CreditRequestButton } from '../wallet/CreditRequestButton';
import type { IntelligenceReadiness } from './useIntelligenceReadiness';
import { GateDoor } from './GateDoor';

/** "$0.00" — micro-USD to the unit the wallet displays. */
function usd(micro: number): string { return `$${(micro / 1_000_000).toFixed(2)}`; }

/** One GB figure, coarse on purpose: this is an order of magnitude, not a gauge. */
function gb(v: number): string { return `${v.toFixed(1)} GB`; }

interface Props {
  t: (key: string) => string;
  readiness: IntelligenceReadiness;
}

export function ChatIntelligenceGate({ t, readiness }: Props): JSX.Element | null {
  const { verdict, creditUsdMicro, localSuggestion, firstRun, simulated, refresh } = readiness;

  // 'loading' and 'unknown' render NOTHING — a screen that blocks the chat on a
  // probe that never answered manufactures the outage it claims to report.
  // 'ready', and any later session, fall through to the normal composer.
  if (!firstRun) return null;
  if (verdict !== 'none' && verdict !== 'exhausted' && verdict !== 'offline') return null;

  const title = verdict === 'exhausted' ? t('chat.gate.exhaustedTitle')
    : verdict === 'offline' ? t('chat.gate.offlineTitle')
    : t('chat.gate.noneTitle');
  const body = verdict === 'exhausted' ? t('chat.gate.exhaustedBody')
    : verdict === 'offline' ? t('chat.gate.offlineBody')
    : t('chat.gate.noneBody');

  return (
    <div
      onPointerDown={e => e.stopPropagation()}
      style={{
        borderTop: '1px solid var(--border-subtle)',
        background: 'var(--bg-surface)',
        padding: '12px 12px 14px',
        display: 'flex', flexDirection: 'column', gap: '9px',
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '7px' }}>
        <span style={{
          fontSize: '11px', lineHeight: 1, color: 'var(--accent-violet, #7c4dff)', flexShrink: 0,
        }}>⌗</span>
        {/* Contrast, measured on the dark theme composited over --bg-surface:
            --text-muted is 2.16:1 and --text-secondary 4.01:1, both below the
            4.5:1 a body text this small needs. Everything the reader MUST read
            is --text-primary (14.4:1); --text-secondary is kept for supporting
            detail only. This card is the first thing a new user reads. */}
        <span style={{
          fontSize: '9px', fontWeight: 600, letterSpacing: '0.09em', textTransform: 'uppercase',
          color: 'var(--text-primary)',
        }}>{title}</span>
        {/* The dev-forced card is otherwise pixel-identical to a real first run —
            identical enough that its own author took it for a genuine outage and
            redid onboarding. Only the dev override sets `simulated`, so this badge
            can never appear for a real user. */}
        {simulated && (
          <span style={{
            marginLeft: 'auto', flexShrink: 0,
            fontSize: '9px', fontWeight: 600, letterSpacing: '0.09em',
            textTransform: 'uppercase', lineHeight: 1,
            color: 'var(--text-primary)',
            border: '1px solid var(--border-active)',
            borderRadius: '4px', padding: '3px 6px',
          }}>{t('chat.gate.devSimulated')}</span>
        )}
        {/* A measured zero is a fact and gets shown; an unread balance shows nothing. */}
        {verdict === 'exhausted' && creditUsdMicro != null && (
          <span style={{
            marginLeft: 'auto', fontSize: '10px', fontVariantNumeric: 'tabular-nums',
            color: 'var(--text-primary)',
          }}>{usd(creditUsdMicro)}</span>
        )}
      </div>

      <p style={{
        margin: 0, fontSize: '11.5px', lineHeight: 1.5, color: 'var(--text-primary)',
      }}>{body}</p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <GateDoor
          label={t('chat.gate.doorKeys')}
          hint={t('chat.gate.doorKeysHint')}
          onClick={() => openSettingsAt({ page: 'api', tab: 'keys' })}
        />

        {/* The sponsored rail. Its own button: it owns the 24 h cooldown and the
            offline queue, and a second copy of that logic would drift from the
            wallet's within a release. */}
        <CreditRequestButton />

        <GateDoor
          label={t('chat.gate.doorLocal')}
          hint={localHint(t, localSuggestion)}
          onClick={() => openSettingsAt({ page: 'api', tab: 'model' })}
        />
      </div>

      {verdict === 'offline' && (
        <button
          type="button"
          onClick={refresh}
          style={{
            alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0,
            fontSize: '10.5px', color: 'var(--text-primary)', cursor: 'pointer',
            textDecoration: 'underline', textUnderlineOffset: '2px',
          }}
        >{t('chat.gate.retry')}</button>
      )}
    </div>
  );
}

/**
 * What the local door may promise, given what was actually measured.
 *
 * Three sentences, three states of knowledge: a model that fits (named, with the
 * memory it was measured against), a machine too small for any of them, and —
 * when RAM or the registry could not be read — no claim at all. Telling an 8 GB
 * laptop it can host a 9B because a probe failed is the same lie as a fabricated
 * balance, one hardware layer down.
 */
function localHint(
  t: (key: string) => string,
  s: IntelligenceReadiness['localSuggestion'],
): string {
  if (s === null) return t('chat.gate.doorLocalHint');
  if (s.model === null) {
    return t('chat.gate.doorLocalTight').replace('{ram}', gb(s.ramGb));
  }
  return t('chat.gate.doorLocalFits')
    .replace('{model}', s.model.label ?? s.model.id)
    .replace('{ram}', gb(s.ramGb));
}
