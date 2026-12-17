// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepEnterpriseHandover — the last screen of the enterprise track: what leaves
 * this machine, read off the install that was just described.
 *
 * Doc 97 §2 says what is actually being sold, and it is not "local": it is *our
 * data does not leave, and I can prove it to my compliance officer*. Every other
 * screen in this wizard asks for something. This one answers, and it is the only
 * page in the app where the three properties of §3 are stated together in the
 * order a compliance officer asks for them.
 *
 * What makes it worth building rather than writing on the website:
 *
 *  - It reads the **configuration**, not the intention. The embedder comes from
 *    `dualEmbedding.primary.provider`, which is what the engine obeys, and the
 *    endpoint is resolved by the same function the route dials.
 *  - It reports a corpus that DOES leave, in the same calm voice, when someone
 *    picked a cloud embedder two screens ago. A summary that only ever confirms
 *    is decoration.
 *  - 🎭 A configuration it could not read renders as unknown, never as local.
 *    The green sentence is the one thing this product is bought for, and
 *    fabricating it from a failed bridge call would be the worst bug in the app.
 *
 * ⛔ The sentence "nothing leaves" appears nowhere, in any locale. Doc 97 §8: it
 * is false the moment an answer is generated anywhere but this machine, and this
 * screen exists to say the true version instead.
 *
 * ⚠️ Encryption is REPORTED, never armed here. Doc 97 §6 leaves key escrow
 * undecided, and an employee walking away with the only recovery phrase for a
 * company's memory is the failure mode that decision exists to prevent.
 */
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Building2, Check, ArrowUpRight, Minus, ShieldAlert } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { OnboardingProfile } from '../Onboarding';
import InfinityLogo from '../InfinityLogo';
import {
  readHandoverFacts, corpusStaysHome, sealIsWorthless,
  type Destination, type HandoverFacts,
} from './enterpriseHandoverModel';

interface Props {
  profile: Partial<OnboardingProfile>;
  onNext: (data: Partial<OnboardingProfile>) => void;
}

/** Rule 9: no bridge call without a ceiling. A hung read must not hang the wizard. */
const READ_TIMEOUT_MS = 15_000;

function withTimeout<T>(p: Promise<T>, what: string): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    // An unread fact renders as « not read », and the reason goes to the log:
    // the screen stays honest, and someone can still find out why.
    p.catch((err) => { console.error(`[handover] could not read ${what}:`, err); return null; }),
    new Promise<null>(resolve => {
      timer = setTimeout(() => {
        console.error(`[handover] ${what} did not answer within ${READ_TIMEOUT_MS} ms`);
        resolve(null);
      }, READ_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** One verdict pip. Colour carries meaning, the word beside it carries the fact. */
function Pip({ destination }: { destination: Destination }) {
  if (destination === 'stays') {
    return <Check size={13} strokeWidth={2.2} color="var(--accent-success-text)" aria-hidden />;
  }
  if (destination === 'their-server') {
    return <Building2 size={13} strokeWidth={1.8} color="var(--accent-info-text)" aria-hidden />;
  }
  if (destination === 'vendor') {
    return <ArrowUpRight size={13} strokeWidth={2} color="var(--accent-warning-text)" aria-hidden />;
  }
  // Unknown: a dash. Never a tick, never a cross — nobody measured this.
  return <Minus size={13} strokeWidth={2} color="var(--text-muted)" aria-hidden />;
}

function Row({ label, verdict, detail, destination }: {
  label: string; verdict: string; detail?: string | null; destination: Destination;
}) {
  return (
    <div
      data-testid={`handover-row-${label}`}
      style={{
        display: 'flex', alignItems: 'flex-start', gap: '10px',
        padding: '9px 11px', borderRadius: '10px',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
      }}
    >
      <span style={{ marginTop: '1px', flexShrink: 0 }}><Pip destination={destination} /></span>
      <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <span style={{
          display: 'block', fontSize: '9px', fontWeight: 700, letterSpacing: '0.1em',
          textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '3px',
        }}>
          {label}
        </span>
        <span style={{ display: 'block', fontSize: '11.5px', color: 'var(--text-primary)', lineHeight: 1.4 }}>
          {verdict}
        </span>
        {detail && (
          <span style={{
            display: 'block', fontSize: '10px', color: 'var(--text-muted)',
            lineHeight: 1.4, marginTop: '2px', wordBreak: 'break-all',
          }}>
            {detail}
          </span>
        )}
      </span>
    </div>
  );
}

export default function StepEnterpriseHandover({ profile, onNext }: Props) {
  const { t } = useI18n();
  const [facts, setFacts] = useState<HandoverFacts | null>(null);
  const [failed, setFailed] = useState(false);
  const [btnHover, setBtnHover] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cfg = await withTimeout(Promise.resolve(window.mnemo?.model?.getConfig?.() ?? null), 'the model config');
      const enc = await withTimeout(Promise.resolve(window.mnemo?.vaultEncryption?.status?.() ?? null), 'the encryption status');
      if (cancelled) return;
      // A failed read is reported as a failed read. The facts are still computed
      // from what did arrive, so one dead call does not blank the other three rows.
      if (cfg === null) setFailed(true);
      setFacts(readHandoverFacts(cfg, profile.llmModel, enc));
    })().catch(err => {
      if (cancelled) return;
      console.error('[StepEnterpriseHandover] could not read the configuration:', err);
      setFailed(true);
      setFacts(readHandoverFacts(null, profile.llmModel, null));
    });
    return () => { cancelled = true; };
  }, [profile.llmModel]);

  const verdictFor = (leaf: string, destination: Destination) =>
    t(`onboarding.handover.${leaf}.${destination}` as Parameters<typeof t>[0]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', textAlign: 'center' }}>

      <motion.div
        initial={{ scale: 0.75, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
        style={{ display: 'flex', justifyContent: 'center' }}
      >
        <InfinityLogo size={38} />
      </motion.div>

      <div>
        <p style={{
          fontSize: '10px', fontWeight: 700, letterSpacing: '0.14em',
          textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '4px',
        }}>
          {t('onboarding.handover.eyebrow')}
        </p>
        <h2 style={{
          fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)',
          letterSpacing: '-0.02em', lineHeight: 1.25, marginBottom: '4px',
        }}>
          {t('onboarding.handover.title')}
        </h2>
        <p style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
          {t('onboarding.handover.subtitle')}
        </p>
      </div>

      {/* Loading — rule 11's third state. A summary that pops in fully formed
          after a silent pause reads as a screen that was written in advance. */}
      {!facts ? (
        <p data-testid="handover-loading" style={{ fontSize: '11px', color: 'var(--text-muted)', padding: '18px 0' }}>
          {t('onboarding.handover.reading')}
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <Row
            label={t('onboarding.handover.corpus.label')}
            destination={facts.corpus.destination}
            verdict={verdictFor('corpus', facts.corpus.destination)}
            detail={facts.corpus.provider}
          />
          <Row
            label={t('onboarding.handover.retrieval.label')}
            destination="stays"
            verdict={t('onboarding.handover.retrieval.stays')}
          />
          <Row
            label={t('onboarding.handover.answer.label')}
            destination={facts.answer.destination}
            verdict={verdictFor('answer', facts.answer.destination)}
            detail={facts.answer.endpoint}
          />
          <Row
            label={t('onboarding.handover.encryption.label')}
            // Encryption is not a destination. `stays` when armed, and the muted
            // dash when nobody read it, which is not the same as "off".
            destination={facts.encryption.armed === null ? 'unknown' : facts.encryption.armed ? 'stays' : 'vendor'}
            verdict={
              facts.encryption.armed === null ? t('onboarding.handover.encryption.unknown')
                : facts.encryption.armed ? t('onboarding.handover.encryption.armed')
                  : t('onboarding.handover.encryption.notArmed')
            }
            detail={facts.encryption.armed ? null : t('onboarding.handover.encryption.escrow')}
          />
        </div>
      )}

      {/* The claim, and only when both halves were measured. */}
      {facts && corpusStaysHome(facts) && (
        <p data-testid="handover-claim" style={{
          fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.5,
          textAlign: 'left', padding: '9px 11px', borderRadius: '10px',
          background: 'var(--accent-success-bg)', border: '1px solid var(--accent-success-border)',
        }}>
          {t('onboarding.handover.claim')}
        </p>
      )}

      {/* Linux with no keyring: safeStorage seals with a key that is public while
          isEncryptionAvailable() answers true. Arming there is worth less than
          the word suggests, and the person deciding has to be told before. */}
      {facts && sealIsWorthless(facts) && (
        <p data-testid="handover-seal-warning" style={{
          display: 'flex', alignItems: 'flex-start', gap: '8px',
          fontSize: '10.5px', color: 'var(--text-secondary)', lineHeight: 1.45,
          textAlign: 'left', padding: '9px 11px', borderRadius: '10px',
          background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)',
        }}>
          <ShieldAlert size={13} strokeWidth={1.8} color="var(--accent-warning-text)" style={{ flexShrink: 0, marginTop: '1px' }} aria-hidden />
          <span>{t('onboarding.handover.sealWarning')}</span>
        </p>
      )}

      {failed && (
        <p data-testid="handover-read-failed" role="alert" style={{
          fontSize: '10.5px', color: 'var(--accent-warning-text)', lineHeight: 1.45, textAlign: 'left',
        }}>
          {t('onboarding.handover.readFailed')}
        </p>
      )}

      <motion.button
        onClick={() => onNext({})}
        data-testid="handover-continue"
        whileTap={{ scale: 0.972 }}
        onHoverStart={() => setBtnHover(true)}
        onHoverEnd={() => setBtnHover(false)}
        style={{
          width: '100%', padding: '13px 24px', borderRadius: '50px',
          fontSize: '13px', fontWeight: 500, letterSpacing: '0.05em', cursor: 'pointer',
          background: 'var(--bg-surface)', border: 'none',
          color: btnHover ? 'var(--text-primary)' : 'var(--text-secondary)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
          transition: 'color 220ms ease-out, box-shadow 300ms ease-out',
          boxShadow: btnHover
            ? '0 0 0 1.5px var(--infinity-flow-a), 0 0 32px -6px var(--infinity-glow), inset 0 0 24px -10px var(--infinity-glow)'
            : '0 0 0 1px var(--border-subtle)',
        }}
      >
        {t('onboarding.handover.continue')}
      </motion.button>
    </div>
  );
}
