// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepWelcome — First onboarding screen (v3).
 *
 * Compact no-scroll layout. Three-column prefs grid (language | theme | icons).
 * Icon pack uses a collapsible dropdown. Obsidian callout is theme-aware.
 * Continue button: fun pill with a sliding arrow — no gradient bloat.
 */
import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useI18n, setLang, currentLang, LANGUAGES, type LangCode } from '../../../i18n/useI18n';
import { useIconPack, ICON_PACKS, renderIcon, type IconPackId } from '../../../theme/iconPacks';
import { setGlobalTheme, getStoredTheme, type ThemeId } from '../../../theme/useTheme';
import { useWidgetStyle } from '../../../theme/useWidgetStyle';
import { packNames } from '../../settings/pages/appearance/appearanceLabels';
import InfinityLogo from '../InfinityLogo';
import type { OnboardingProfile } from '../Onboarding';
import BackupRestore from '../BackupRestore';
import { flyAccentLight } from '../accentLight';

// ── Types ─────────────────────────────────────────────────────────────────────
interface ThemeOption {
  id: ThemeId;
  emoji: string;
  labelKey: 'welcome.theme_dark' | 'welcome.theme_light' | 'welcome.theme_tokyoNight' | 'welcome.theme_glass' | 'welcome.theme_hud';
  preview: { bg: string; dot: string };
}

const THEMES: ThemeOption[] = [
  {
    id: 'dark',
    emoji: '🌑',
    labelKey: 'welcome.theme_dark',
    preview: { bg: '#0A0A0F', dot: '#C4B5FD' },
  },
  {
    id: 'light',
    emoji: '☀️',
    labelKey: 'welcome.theme_light',
    preview: { bg: '#E8E8EE', dot: '#7C3AED' },
  },
  {
    id: 'tokyo-night',
    emoji: '🌃',
    labelKey: 'welcome.theme_tokyoNight',
    preview: { bg: '#1A1B26', dot: '#7AA2F7' },
  },
  {
    id: 'glass',
    emoji: '🔮',
    labelKey: 'welcome.theme_glass',
    preview: { bg: '#0C0E1A', dot: '#5E5CE6' },
  },
  {
    id: 'hud',
    emoji: '🛰️',
    labelKey: 'welcome.theme_hud',
    preview: { bg: '#03060C', dot: '#5FE3FF' },
  },
];

// Glyphs for icon-pack live previews
const PREVIEW_GLYPHS: Record<string, string> = {
  chat: '◎', vault: '⬡', notes: '✎', neural: '◈', 'sys-settings': '⚙',
};

// ── Helpers ───────────────────────────────────────────────────────────────────
/** Bold uppercase section label */
function Label({ children }: { children: React.ReactNode }) {
  return (
    <p style={{
      fontSize: '10px', fontWeight: 700,
      color: 'var(--text-secondary)',
      letterSpacing: '0.14em', textTransform: 'uppercase',
      marginBottom: '8px',
    }}>
      {children}
    </p>
  );
}

// ── Shared option-row style ────────────────────────────────────────────────────
function optionRow(isActive: boolean): React.CSSProperties {
  return {
    width: '100%',
    padding: '7px 10px',
    borderRadius: '8px',
    fontSize: '12px',
    cursor: 'pointer',
    fontWeight: isActive ? 600 : 400,
    background: isActive ? 'var(--active-bg)' : 'transparent',
    border: `1px solid ${isActive ? 'var(--active-border)' : 'var(--border-subtle)'}`,
    color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '6px',
    transition: 'all 140ms ease-out',
    textAlign: 'left' as const,
  };
}

// ── Component ─────────────────────────────────────────────────────────────────
/**
 * The accents offered on screen one. Palette DATA (accentColorGuardrail allows
 * it): violet is null, the theme's own violet; the others are written as the
 * accent override. The swatch is what the circle shows.
 */
const ACCENTS: ReadonlyArray<{ id: string; hex: string | null; swatch: string }> = [
  { id: 'violet', hex: null, swatch: '#7c4dff' },
  { id: 'blue', hex: '#3b82f6', swatch: '#3b82f6' },
  { id: 'cyan', hex: '#06b6d4', swatch: '#06b6d4' },
  { id: 'green', hex: '#10b981', swatch: '#10b981' },
  { id: 'amber', hex: '#f59e0b', swatch: '#f59e0b' },
  { id: 'rose', hex: '#f43f5e', swatch: '#f43f5e' },
  { id: 'pink', hex: '#ec4899', swatch: '#ec4899' },
];

interface Props {
  onNext: (data: Partial<OnboardingProfile>) => void;
  /** The stage draws the restore button under the brain; true hides this screen's own. */
  restoreInStage?: boolean;
}

export default function StepWelcome({ onNext, restoreInStage = false }: Props) {
  const { t } = useI18n();
  const { prefs: { accentColor }, setAccentColor } = useWidgetStyle();
  const { pack, setPack } = useIconPack();

  const [selectedTheme, setSelectedTheme] = useState<ThemeId>(getStoredTheme);
  // The language the screen is actually written in: with nothing stored, i18n
  // follows the OS, and a stored-or-'en' read ticked English over a French page.
  const [selectedLocale, setSelectedLocale] = useState<LangCode>(currentLang);
  const [iconsOpen, setIconsOpen]       = useState(false);
  const [btnHover, setBtnHover]         = useState(false);
  const handleTheme = (id: ThemeId) => { setSelectedTheme(id); setGlobalTheme(id); };
  // A language picked lights Continue up (Tony, 29/10): the next move is shown, not hovered for.
  const [langPicked, setLangPicked] = useState(false);
  const lit = btnHover || langPicked;
  const handleLocale = (locale: LangCode) => { setSelectedLocale(locale); setLang(locale); setLangPicked(true); };
  // The Obsidian and enterprise declarations are made on the usage step now
  // (WelcomeDoors): passing nothing keeps them when the person comes back here.
  const handleContinue = () => { setGlobalTheme(selectedTheme); onNext({}); };

  const currentPack = Object.values(ICON_PACKS).find(p => p.id === pack);
  // The packs' names in the reader's language (ICON_PACKS.label is English data).
  const packName = packNames(t);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>

      {/* ── Hero — compact ───────────────────────────────────────────────── */}
      <div style={{ textAlign: 'center' }}>
        <motion.div
          initial={{ scale: 0.75, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          style={{ marginBottom: '6px' }}
        >
          <InfinityLogo size={52} />
        </motion.div>
        <div style={{
          fontSize: '9px', fontWeight: 700, letterSpacing: '0.44em',
          textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '5px',
        }}>
          Infinity Edition
        </div>
        <h1 style={{
          fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)',
          letterSpacing: '-0.02em', lineHeight: 1.2, marginBottom: '3px',
        }}>
          {t('welcome.title')}
        </h1>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          {t('welcome.subtitle')}
        </p>
        {/* Said at once (Tony, 29/10): where the memory lives is the first worry. */}
        <span data-testid="welcome-local-first" style={{
          display: 'inline-flex', alignItems: 'center', gap: '6px', marginTop: '10px',
          padding: '4px 12px', borderRadius: '999px', fontSize: '11px', fontWeight: 600,
          color: 'var(--accent-success-text)', background: 'color-mix(in srgb, var(--accent-success-text) 12%, transparent)',
          border: '1px solid color-mix(in srgb, var(--accent-success-text) 40%, transparent)',
        }}>
          <ShieldCheck size={13} aria-hidden />
          {t('welcome.localFirst')}
        </span>
      </div>

      {/* ── Preferences — 3 columns ──────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '14px', alignItems: 'start' }}>

        {/* Language */}
        <div>
          <Label>{t('welcome.language')}</Label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {(Object.keys(LANGUAGES) as LangCode[]).map(locale => {
              const isActive = locale === selectedLocale;
              return (
                <button
                  key={locale}
                  onClick={() => handleLocale(locale)}
                  style={optionRow(isActive)}
                  onMouseEnter={e => !isActive && (e.currentTarget.style.background = 'var(--bg-surface)')}
                  onMouseLeave={e => !isActive && (e.currentTarget.style.background = 'transparent')}
                >
                  <span>{LANGUAGES[locale].label}</span>
                  {isActive && <span style={{ fontSize: '9px', color: 'var(--accent-info-text)' }}>✓</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Theme */}
        <div>
          <Label>{t('welcome.theme')}</Label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {THEMES.map(theme => {
              const isActive = theme.id === selectedTheme;
              return (
                <button
                  key={theme.id}
                  onClick={() => handleTheme(theme.id)}
                  style={optionRow(isActive)}
                  onMouseEnter={e => !isActive && (e.currentTarget.style.background = 'var(--bg-surface)')}
                  onMouseLeave={e => !isActive && (e.currentTarget.style.background = 'transparent')}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {/* Color swatch */}
                    <span style={{
                      width: '11px', height: '11px', borderRadius: '3px',
                      background: theme.preview.bg,
                      border: '1px solid rgba(128,128,128,0.25)',
                      flexShrink: 0,
                    }} />
                    {theme.emoji} {t(theme.labelKey)}
                  </span>
                  {isActive && <span style={{ fontSize: '9px', color: 'var(--accent-info-text)' }}>✓</span>}
                </button>
              );
            })}
          </div>

          {/* The app's accent (Tony, 29/10): the same setting as Settings ›
              Appearance (useWidgetStyle, --accent-violet), violet by default.
              Violet writes null, so the theme's own violet stays in force. */}
          <div style={{ marginTop: '14px' }}><Label>{t('welcome.accent')}</Label></div>
          <div role="radiogroup" aria-label={t('welcome.accent')} data-testid="welcome-accent" style={{ display: 'flex', flexWrap: 'nowrap', gap: '5px', justifyContent: 'space-between' }}>
            {ACCENTS.map(a => {
              const on = a.hex === null ? accentColor === null : accentColor?.toLowerCase() === a.hex;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={t(`welcome.accentNames.${a.id}` as Parameters<typeof t>[0])}
                  title={t(`welcome.accentNames.${a.id}` as Parameters<typeof t>[0])}
                  // The colour's light flies to the assistant as it becomes the accent.
                  onClick={e => { setAccentColor(a.hex); flyAccentLight(e.currentTarget, a.swatch); }}
                  style={{
                    width: '20px', height: '20px', flexShrink: 0, borderRadius: '50%', cursor: 'pointer', padding: 0,
                    background: a.swatch,
                    border: `2px solid ${on ? 'var(--text-primary)' : 'transparent'}`,
                    boxShadow: on ? `0 0 10px ${a.swatch}` : 'none',
                    transition: 'box-shadow 150ms ease-out, border-color 150ms ease-out',
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Icons — collapsible dropdown */}
        <div style={{ position: 'relative' }}>
          <Label>{t('welcome.icons')}</Label>
          {/* Trigger */}
          <button
            onClick={() => setIconsOpen(v => !v)}
            style={{
              ...optionRow(true),
              background: 'var(--bg-surface)',
              border: `1px solid ${iconsOpen ? 'var(--active-border)' : 'var(--border-subtle)'}`,
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '7px', overflow: 'hidden' }}>
              <span style={{ display: 'flex', gap: '2px', fontSize: '13px', flexShrink: 0 }}>
                {currentPack?.preview.slice(0, 2).map(key => (
                  <span key={key}>{renderIcon(key, PREVIEW_GLYPHS[key] ?? '·', pack, 12)}</span>
                ))}
              </span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {currentPack ? packName[currentPack.id] : null}
              </span>
            </span>
            <motion.span
              animate={{ rotate: iconsOpen ? 180 : 0 }}
              transition={{ duration: 0.18 }}
              style={{ fontSize: '9px', color: 'var(--text-muted)', flexShrink: 0 }}
            >
              ▾
            </motion.span>
          </button>

          {/* Dropdown */}
          <AnimatePresence>
            {iconsOpen && (
              <motion.div
                initial={{ opacity: 0, y: -4, scaleY: 0.94 }}
                animate={{ opacity: 1, y: 0, scaleY: 1 }}
                exit={{ opacity: 0, y: -3, scaleY: 0.94 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 4px)',
                  left: 0, right: 0,
                  zIndex: 50,
                  background: 'var(--bg-panel)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: '10px',
                  overflow: 'hidden',
                  boxShadow: 'var(--shadow-panel)',
                  transformOrigin: 'top',
                }}
              >
                {(Object.values(ICON_PACKS) as typeof ICON_PACKS[IconPackId][]).map(opt => {
                  const isActive = pack === opt.id;
                  return (
                    <button
                      key={opt.id}
                      onClick={() => { setPack(opt.id); setIconsOpen(false); }}
                      style={{
                        width: '100%',
                        padding: '8px 11px',
                        display: 'flex', alignItems: 'center', gap: '8px',
                        background: isActive ? 'var(--active-bg)' : 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                        fontSize: '12px', fontWeight: isActive ? 600 : 400,
                        textAlign: 'left', transition: 'background 100ms ease-out',
                      }}
                      onMouseEnter={e => !isActive && (e.currentTarget.style.background = 'var(--bg-surface)')}
                      onMouseLeave={e => !isActive && (e.currentTarget.style.background = 'transparent')}
                    >
                      <span style={{ display: 'flex', gap: '2px', fontSize: '13px', opacity: 0.85, flexShrink: 0 }}>
                        {opt.preview.slice(0, 3).map(key => (
                          <span key={key}>{renderIcon(key, PREVIEW_GLYPHS[key] ?? '·', opt.id, 12)}</span>
                        ))}
                      </span>
                      <span>{packName[opt.id]}</span>
                      {isActive && <span style={{ marginLeft: 'auto', fontSize: '9px', color: 'var(--accent-info-text)' }}>✓</span>}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>


      {/* ── Continue — gradient ring pill ────────────────────────────────── */}
      <motion.button
        onClick={handleContinue}
        data-testid="welcome-continue"
        whileTap={{ scale: 0.972 }}
        onHoverStart={() => setBtnHover(true)}
        onHoverEnd={() => setBtnHover(false)}
        style={{
          width: '100%',
          padding: '13px 24px',
          borderRadius: '50px',
          fontSize: '13px',
          fontWeight: 500,
          letterSpacing: '0.05em',
          cursor: 'pointer',
          background: 'var(--bg-surface)',
          border: 'none',
          color: lit ? 'var(--text-primary)' : 'var(--text-secondary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px',
          transition: 'color 220ms ease-out, box-shadow 300ms ease-out',
          boxShadow: lit
            ? '0 0 0 1.5px var(--infinity-flow-a), 0 0 32px -6px var(--infinity-glow), inset 0 0 24px -10px var(--infinity-glow)'
            : '0 0 0 1px var(--border-subtle)',
        }}
      >
        {t('welcome.continue')}
        <motion.span
          animate={{ x: lit ? 5 : 0, opacity: lit ? 1 : 0.5 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          style={{ display: 'inline-block', fontSize: '14px' }}
        >
          →
        </motion.span>
      </motion.button>

      {/* No room beside the step for the stage (narrow window): the restore
          button the stage carries is drawn here instead. */}
      {!restoreInStage && <BackupRestore />}

    </div>
  );
}
