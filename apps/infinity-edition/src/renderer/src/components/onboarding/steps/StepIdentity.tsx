// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { OnboardingProfile } from '../Onboarding';
import { useI18n } from '../../../i18n/useI18n';
import InfinityLogo from '../InfinityLogo';
import {
  ENTERPRISE_OPTION_KEYS, ENTERPRISE_PROFILE_ICONS, ENTERPRISE_PROFILE_COLORS,
} from './enterpriseTrack';
import { OPTION_KEYS, type OptionKey } from './identityOptions';
import { hasDevProfile } from './enterpriseTrack';
import WelcomeDoors from './WelcomeDoors';
import { Lock } from 'lucide-react';

interface CustomVault {
  displayName: string;
  icon: string;
  color: string;
}

interface Props {
  onNext: (data: Partial<OnboardingProfile>) => void;
  /** Installing for an organisation: swaps the eight personas for eight departments. Declared here (WelcomeDoors). */
  enterprise?: boolean;
  /** Coming from Obsidian, as declared before (coming back to this screen). */
  obsidianUser?: boolean;
  /** Told as the Obsidian door is ticked: the stage shows the Obsidian track meanwhile. */
  onObsidianChange?: (on: boolean) => void;
  /** Coming from AFFiNE / Notion, as declared before. */
  affineUser?: boolean;
  notionUser?: boolean;
  logseqUser?: boolean;
  /** Uses graphify (doc 208 §5.11), as declared before. Only kept while a developer profile is ticked. */
  graphifyUser?: boolean;
  /** Told as Logseq, AFFiNE, Notion or graphify is ticked: the stage says what each becomes. */
  onSourcesChange?: (s: { affine: boolean; notion: boolean; logseq: boolean; graphify: boolean }) => void;
  /** Told as usages are ticked: the stage shows the apps they bring (AppsStage). */
  onUsagesChange?: (usages: string[]) => void;
  /** Told as the enterprise door is ticked: the stage explains the enterprise mode. */
  onEnterpriseChange?: (on: boolean) => void;
  /** Told as the coding-agent door opens: the stage shows its panel. */
  onAgentChange?: (open: boolean) => void;
  /**
   * Profiles already chosen: coming back to this screen, or an agent's plan
   * the person accepted (doc 155 lot 2). Ids this track does not offer are dropped.
   */
  initial?: string[];
}

// The first 8 primes — each profile is anchored to one.
const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19];


const PROFILE_ICONS: Record<OptionKey, string> = {
  developer: '⌨',
  researcher: '◈',
  creative:   '✦',
  business:   '◇',
  student:    '◎',
  educator:   '⬡',
  maker:      '⌁',
  personal:   '∿',
};

const PROFILE_COLORS: Record<OptionKey, string> = {
  developer: '#4f8ef7',
  researcher: '#a855f7',
  creative:   '#f59e0b',
  business:   '#3b82f6',
  student:    '#06b6d4',
  educator:   '#10b981',
  maker:      '#f43f5e',
  personal:   '#22c55e',
};

export default function StepIdentity({ onNext, enterprise: enterpriseIn = false, obsidianUser: obsidianIn = false, onObsidianChange, affineUser: affineIn = false, notionUser: notionIn = false, logseqUser: logseqIn = false, graphifyUser: graphifyIn = false, onSourcesChange, onUsagesChange, onEnterpriseChange, onAgentChange, initial }: Props) {
  const { t } = useI18n();
  // The two declarations live on this screen since doc 192 (WelcomeDoors): what
  // the app is FOR is said beside the usage tiles, not on the language screen.
  const [enterprise, setEnterprise] = useState(enterpriseIn);
  const [obsidianUser, setObsidianUser] = useState(obsidianIn);
  const [affineUser, setAffineUser] = useState(affineIn);
  const [notionUser, setNotionUser] = useState(notionIn);
  const [logseqUser, setLogseqUser] = useState(logseqIn);
  const [graphifyTicked, setGraphifyTicked] = useState(graphifyIn);

  // One screen, two vocabularies. The tile grid, the prime ranking and the
  // custom-vault column are identical: what an organisation needs here is not a
  // different mechanism, it is different words on the same one.
  const optionKeys: readonly string[] = enterprise ? ENTERPRISE_OPTION_KEYS : OPTION_KEYS;
  const colorOf = (key: string): string =>
    (enterprise
      ? ENTERPRISE_PROFILE_COLORS[key as keyof typeof ENTERPRISE_PROFILE_COLORS]
      : PROFILE_COLORS[key as OptionKey]) ?? 'var(--accent)';
  /** The consumer set draws glyphs, the enterprise set draws icons. */
  const renderGlyph = (key: string) => {
    if (!enterprise) return PROFILE_ICONS[key as OptionKey];
    const Icon = ENTERPRISE_PROFILE_ICONS[key as keyof typeof ENTERPRISE_PROFILE_ICONS];
    return Icon ? <Icon size={13} strokeWidth={1.7} /> : null;
  };
  /** Prose key prefix — the same tiles, said to a company rather than a person. */
  const proseKey = (leaf: string) =>
    (enterprise ? `onboarding.identity.enterprise.${leaf}` : `onboarding.identity.${leaf}`) as Parameters<typeof t>[0];

  // One pick per vocabulary (Tony, 29/10): going to the enterprise tiles and back
  // keeps what was ticked on each side, so a small business that tried the door
  // does not lose its usages, and the hand-off carries the set on screen.
  const [picks, setPicks] = useState<{ persona: string[]; dept: string[] }>(() => {
    const from = (keys: readonly string[]) => (initial ?? []).filter((k) => keys.includes(k));
    return { persona: from(OPTION_KEYS), dept: from(ENTERPRISE_OPTION_KEYS) };
  });
  const side = enterprise ? 'dept' : 'persona';
  const ordered = picks[side];
  const setOrdered = (next: string[] | ((prev: string[]) => string[])) =>
    setPicks(prev => ({ ...prev, [side]: typeof next === 'function' ? next(prev[side]) : next }));
  // No vault is made on this screen any more: the hand-off keeps its field, empty.
  const customVaults: CustomVault[] = [];
  const [btnHover, setBtnHover] = useState(false);

  const toggle = (id: string) => {
    setOrdered(prev => {
      if (prev.includes(id)) return prev.filter(x => x !== id);
      return [...prev, id];
    });
  };

  useEffect(() => { onUsagesChange?.(ordered); }, [ordered]); // eslint-disable-line react-hooks/exhaustive-deps

  // graphify maps code: it is offered with a developer profile only, and a
  // developer profile unticked takes it away, so no hidden « graphify user »
  // leaves this screen for profile.json.
  const dev = hasDevProfile(ordered);
  const graphifyUser = dev && graphifyTicked;
  const graphifyShownRef = useRef(graphifyUser);
  useEffect(() => {
    if (graphifyShownRef.current === graphifyUser) return;
    graphifyShownRef.current = graphifyUser;
    onSourcesChange?.({ affine: affineUser, notion: notionUser, logseq: logseqUser, graphify: graphifyUser });
  }, [graphifyUser]); // eslint-disable-line react-hooks/exhaustive-deps

  const canContinue = ordered.length > 0 || customVaults.length > 0;
  // A choice made lights Continue up (Tony, 29/10), as the language does on screen one.
  const lit = btnHover || canContinue;
  const continueLabel = t('onboarding.continue').replace(/\s*[→➔➔-]+\s*$/, '');

  // Both tracks read the SAME options map: the ids never collide, and a second
  // namespace would have left the vault list and the settings Profile page
  // showing a raw English id for every department.
  function getProfileLabel(key: string): string {
    return t(`onboarding.identity.options.${key}.label` as Parameters<typeof t>[0]) || key;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', textAlign: 'left' }}>
      
      {/* ── Two-column content layout ─────────────────────────────────── */}
      {/* Tiles, then the custom vaults: side by side when there is room, one under
          the other in the steps' column (doc 192), where the second was cut off. */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '28px' }}>
        
        {/* Left Column: Title, explanation and options */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <InfinityLogo size={24} />
              <span style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                {t(proseKey('eyebrow'))}
              </span>
            </div>
            <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.02em', lineHeight: 1.25, marginBottom: '6px' }}>
              {t(proseKey('title'))}
            </h2>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              {t(proseKey('explanation'))}
            </p>
            {/* Said before the first tick: what these answers are for, and that they stay here. */}
            <div
              data-testid="identity-privacy"
              style={{
                marginTop: 10, display: 'inline-flex', alignItems: 'flex-start', gap: 8, padding: '7px 12px', borderRadius: 10,
                fontSize: '11.5px', lineHeight: 1.45, color: 'var(--accent-success-text)',
                background: 'var(--accent-success-bg)', border: '1px solid var(--accent-success-border)',
              }}
            >
              <Lock size={13} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{t(enterprise ? 'onboarding.identityPrivacy.textEnterprise' : 'onboarding.identityPrivacy.text')}</span>
            </div>
          </div>

          {/* Profile grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            {optionKeys.map(key => {
              const rankIndex = ordered.indexOf(key);
              const isSelected = rankIndex !== -1;
              const prime = PRIMES[rankIndex];
              const profileColor = colorOf(key);

              return (
                <motion.button
                  key={key}
                  data-testid={`identity-${key}`}
                  onClick={() => toggle(key)}
                  whileTap={{ scale: 0.98 }}
                  style={{
                    background: isSelected ? 'var(--active-bg)' : 'var(--bg-surface)',
                    border: `1px solid ${isSelected ? profileColor : 'var(--border-subtle)'}`,
                    borderRadius: '10px',
                    padding: '8px 10px',
                    cursor: 'pointer',
                    color: 'var(--text-primary)',
                    textAlign: 'left',
                    transition: 'all 150ms ease-out',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    boxShadow: isSelected ? `0 0 0 1px ${profileColor}33` : 'none',
                  }}
                >
                  {/* Prime / Icon badge with profile color */}
                  <span style={{
                    width: '24px', height: '24px',
                    borderRadius: '6px',
                    background: isSelected ? profileColor : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${isSelected ? 'transparent' : 'var(--border-subtle)'}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: isSelected ? '11px' : '12px',
                    fontWeight: isSelected ? 700 : 400,
                    color: isSelected ? '#FFFFFF' : 'var(--text-muted)',
                    flexShrink: 0,
                    transition: 'all 150ms ease-out',
                  }}>
                    {isSelected ? prime : renderGlyph(key)}
                  </span>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '12px', fontWeight: isSelected ? 600 : 400, lineHeight: 1.2 }}>
                      {getProfileLabel(key)}
                    </div>
                    <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t(`onboarding.identity.options.${key}.desc` as Parameters<typeof t>[0])}
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </div>

          {/* Prime-stride Hint */}
          {ordered.length >= 2 && (
            <motion.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              style={{ fontSize: '9px', color: 'var(--text-muted)', letterSpacing: '0.02em', margin: '2px 0' }}
            >
              {t('onboarding.identity.primeHint').replace('{primes}', ordered.map((_, i) => PRIMES[i]).join(' · '))}
            </motion.p>
          )}
        </div>

        {/* « Crée ton coffre mémoire » left the first run (Tony, 29/10): a person does
            not know yet what a vault is for. Vaults are made later, from the Vault window. */}

      </div>

      <WelcomeDoors
        sources={{ obsidian: obsidianUser, logseq: logseqUser, affine: affineUser, notion: notionUser, graphify: graphifyUser }}
        dev={dev}
        enterprise={enterprise}
        onToggleSource={id => {
          if (id === 'obsidian') { const next = !obsidianUser; setObsidianUser(next); onObsidianChange?.(next); return; }
          if (id === 'graphify') { setGraphifyTicked(!graphifyUser); return; }
          const affine = id === 'affine' ? !affineUser : affineUser;
          const notion = id === 'notion' ? !notionUser : notionUser;
          const logseq = id === 'logseq' ? !logseqUser : logseqUser;
          setAffineUser(affine); setNotionUser(notion); setLogseqUser(logseq); onSourcesChange?.({ affine, notion, logseq, graphify: graphifyUser });
        }}
        // The tiles change vocabulary (personas ↔ departments); each side keeps its own picks.
        onToggleEnterprise={() => { const next = !enterprise; setEnterprise(next); onEnterpriseChange?.(next); }}
        onAgentToggle={onAgentChange}
      />

      {/* ── Continue button ───────────────────────────────────────────── */}
      <motion.button
        onClick={() => canContinue && onNext({ identity: ordered, customVaults, obsidianUser, affineUser, notionUser, logseqUser, graphifyUser, enterprise })}
        disabled={!canContinue}
        whileTap={canContinue ? { scale: 0.99 } : {}}
        onHoverStart={() => canContinue && setBtnHover(true)}
        onHoverEnd={() => setBtnHover(false)}
        style={{
          width: '100%',
          padding: '11px 24px',
          borderRadius: '50px',
          fontSize: '13px',
          fontWeight: 500,
          letterSpacing: '0.05em',
          cursor: canContinue ? 'pointer' : 'not-allowed',
          background: 'var(--bg-surface)',
          border: 'none',
          color: canContinue ? (lit ? 'var(--text-primary)' : 'var(--text-secondary)') : 'var(--text-muted)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px',
          transition: 'color 220ms ease-out, box-shadow 300ms ease-out, opacity 220ms ease-out',
          boxShadow: canContinue
            ? (lit
              ? '0 0 0 1.5px var(--infinity-flow-a), 0 0 32px -6px var(--infinity-glow), inset 0 0 24px -10px var(--infinity-glow)'
              : '0 0 0 1px var(--border-subtle)')
            : '0 0 0 1px var(--border-subtle)',
          opacity: canContinue ? 1 : 0.4,
          marginTop: '6px',
        }}
      >
        {continueLabel}
        <motion.span
          animate={{ x: lit ? 5 : 0, opacity: canContinue ? (lit ? 1 : 0.5) : 0.3 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          style={{ display: 'inline-block', fontSize: '14px' }}
        >
          →
        </motion.span>
      </motion.button>
    </div>
  );
}
