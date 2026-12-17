// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AppearanceSettings — Settings › Appearance, in four tabs (2026-10-22, the
 * shape of Settings › Voice and Images):
 *   ✦ Style       — language, theme, icon pack and how the menu's icons
 *                   behave (effect, position on the rail), colours
 *   ✦ Background  — the background layers
 *   ✦ Board       — the menu rail's edge, how the board moves, the decor
 *   ✦ Performance — light mode, preferred GPU
 * One card per block, a title of one or two words, one line under a control.
 * The texts address nobody (no tu, no vous). The global reset sits in the
 * page header: it covers every tab.
 *
 * 🚨 The panels are ALWAYS mounted and only hidden (SettingsTabPanel): the
 * background's thumbnail read and the decor's open drawer survive a switch.
 */
import { useCallback, useState, type CSSProperties } from 'react';
import { Wand2, Palette, Wallpaper, LayoutDashboard, Gauge, RotateCcw } from 'lucide-react';
import { useTheme, THEMES, type ThemeId } from '../../../theme/useTheme';
import { useWidgetStyle } from '../../../theme/useWidgetStyle';
import { useIconPack, ICON_PACKS, renderIcon, type IconPackId } from '../../../theme/iconPacks';
import { useBackground, BACKGROUNDS, DEFAULT_BG_CONFIG, type BackgroundId } from '../../../theme/useBackground';
import BackgroundSection from './BackgroundSection';
import CanvasSection from './CanvasSection';
import NavSideSection from './NavSideSection';
import TitleBarModeSection from './TitleBarModeSection';
import { setTitleBarMode } from '../../shell/titleBarMode';
import DockLensSection from './DockLensSection';
import { DEFAULT_DOCK_LENS_PREFS, setDockLensPrefs } from '../../shell/nav/dockLensPrefs';
import GpuSection from './GpuSection';
import PerfSection from './PerfSection';
import OrnamentTiles from './canvas/OrnamentTiles';
import { useNavSide } from '../../../theme/useNavSide';
import { useWidgetViewportCap } from '../../../theme/useWidgetViewportCap';
import { useWidgetFarGlyph } from '../../../theme/useWidgetFarGlyph';
import { FlagIcon } from '../FlagIcon';
import { useI18n, LANGUAGES, type LangCode } from '../../../i18n/useI18n';
import { BetaBadge } from '../BetaBadge';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsCard } from '../SettingsCard';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { readSettingsTab, writeSettingsTab } from '../settingsLayout';
import { panelBtn } from '../panelStyles';
import { themeNames, packNames } from './appearance/appearanceLabels';
import { SettingsConfirmDialog } from './appearance/SettingsConfirmDialog';
import { ChosenMark } from './appearance/ChosenMark';
import { CHOSEN_BORDER, CHOSEN_FILL } from './appearance/chosenStyle';

// Glyph fallbacks for the pack-preview row (mirror the NavBar defaults).
const PREVIEW_GLYPHS: Record<string, string> = {
  chat: '◎', vault: '⬡', notes: '✎', neural: '◈', 'sys-settings': '⚙',
};

const TABS = ['style', 'background', 'board', 'performance'] as const;
type AppearanceTab = (typeof TABS)[number];
const TAB_KEY = 'mnemo:appearance_settings_tab';
const TAB_ICON: Record<AppearanceTab, typeof Palette> = {
  style: Palette, background: Wallpaper, board: LayoutDashboard, performance: Gauge,
};

const swatch: CSSProperties = {
  width: 44, height: 28, padding: 0, flexShrink: 0, cursor: 'pointer',
  border: '1px solid var(--border-subtle)', borderRadius: 7, background: 'none',
};
const rowLabel: CSSProperties = {
  fontSize: 13, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8,
};

/**
 * The painted theme's own value of a colour token, as the #rrggbb a colour
 * input needs: what an override starts from. Read live, so Tokyo Night and
 * Glass start from their own colours rather than Dark Void's. The fallback is
 * used when the token is not a plain hex.
 */
function themeHex(token: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

/**
 * One colour of the palette. With `enableWith` it is an optional override: a
 * box turns it on with that value, and off hands the colour back to the theme.
 */
function ColorRow({ label, value, onChange, enableWith, accent }: {
  label: string; value: string | null; onChange: (v: string | null) => void;
  enableWith?: string; accent: string;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 30 }}>
      {enableWith !== undefined ? (
        <label style={{ ...rowLabel, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={value != null}
            onChange={e => onChange(e.target.checked ? enableWith : null)}
            style={{ accentColor: accent, cursor: 'pointer' }}
          />
          {label}
        </label>
      ) : <span style={rowLabel}>{label}</span>}
      {value != null && (
        <input type="color" aria-label={label} value={value} onChange={e => onChange(e.target.value)} style={swatch} />
      )}
    </div>
  );
}

export default function AppearanceSettings() {
  const { theme, setTheme } = useTheme();
  const {
    prefs: widgetStyle, theme: styleTheme, setActiveColor, setActiveIntensity, setPanelColor,
    setHeaderColor, setVoidColor, setAccentColor, harmonize, reset: resetWidgetStyle,
    resetAll: resetEveryThemeColors,
  } = useWidgetStyle();
  const { pack, setPack } = useIconPack();
  // Background state is owned by <BackgroundSection>; these setters are kept only
  // so the global reset below can restore background defaults (the section's own
  // useBackground() instance picks the change up via the shared change event).
  const { setLayerOn, setCustomPath, setModulePath, setLayerConfig } = useBackground();
  // Three more switches this page owns and the reset below used to walk past.
  const { setSide: setNavSide } = useNavSide();
  const { setCapped } = useWidgetViewportCap();
  const { setFarGlyph } = useWidgetFarGlyph();
  const { t, lang, setLang } = useI18n();

  const [tab, setTab] = useState<AppearanceTab>(() => readSettingsTab(TAB_KEY, TABS));
  const [showResetModal, setShowResetModal] = useState(false);

  const pickTab = (next: AppearanceTab) => { setTab(next); writeSettingsTab(TAB_KEY, next); };
  const themeName = themeNames(t);
  const packName = packNames(t);
  const accent = widgetStyle.activeColor;

  /**
   * Restore every visual appearance setting to its factory default (in place,
   * no reload).
   *
   * The comment used to name TWO exceptions and there were five: the rail's
   * side, the window-fit switch and the distant-glyph switch are all rendered
   * on this page by NavSideSection and CanvasSection, and all three survived a
   * button whose word is "every". They are reset here.
   *
   * Still deliberately untouched, and now said out loud:
   *   - language, which is not a look;
   *   - GPU mode, which is a hardware preference behind a restart, not a theme;
   *   - light mode, which the host turns on BY ITSELF on a resource-limited
   *     machine (usePerfMode.autoEnabled) — resetting it would hand every heavy
   *     effect back to the machine that could not carry them;
   *   - the canvas ornaments, which hold what the human placed and typed, not
   *     how it looks;
   *   - the endless board (useCanvasUnlock). The far view is the standard:
   *     onboarding unlocks every newcomer's board (doc 31 §14.14), and a reset
   *     that locked it took the zoom, the pan and every parked window away
   *     together with the colours (field 2026-10-26, doc 59 §6.12). A bounded
   *     board is a choice made on the Board tab, never a default this button
   *     restores, so nothing is written under its key here.
   */
  const resetAllAppearance = () => {
    setTheme('dark');
    setPack('geometric');
    // Background → grid layer only, default options, no custom/module sources.
    // Every layer the page offers, walked from BACKGROUNDS: the hand-written
    // list had left Physics out, and its scene stayed on the board after a
    // question that promises « the background » (second pass, 2026-11-14).
    for (const id of Object.keys(BACKGROUNDS) as BackgroundId[]) setLayerOn(id, id === 'grid');
    setCustomPath('');
    setModulePath('');
    setLayerConfig('grid', DEFAULT_BG_CONFIG.grid);
    setLayerConfig('neural', DEFAULT_BG_CONFIG.neural);
    setLayerConfig('neuralmap', DEFAULT_BG_CONFIG.neuralmap);
    setLayerConfig('infinity', DEFAULT_BG_CONFIG.infinity);
    setLayerConfig('brain', DEFAULT_BG_CONFIG.brain);
    setCapped(false);
    setFarGlyph(false);
    // The rail goes back to the left edge.
    setNavSide('left');
    // The title bar goes back to words on a wide window, icons on a narrow one.
    setTitleBarMode('auto');
    // The menu's hover effect goes back to the plain magnify, no blur, no halo,
    // and its icons back to the rail's start.
    setDockLensPrefs({ ...DEFAULT_DOCK_LENS_PREFS });
    // 2026-11-14 (reset-all-keeps-other-theme-colors): the hook's reset clears
    // the PAINTED theme's colours only, and setTheme('dark') above has just
    // painted dark. The light, Tokyo Night, Glass and HUD colours stayed in
    // the store and came back with their theme, after a dialog that promises
    // « the colors ». The hook's resetAll clears every theme's; the hook owns
    // the store, so the page no longer holds a copy of its key (second pass).
    resetEveryThemeColors();
    setShowResetModal(false);
  };
  const closeResetModal = useCallback(() => setShowResetModal(false), []);

  // 2026-11-14 (chosen-state-invisible): the chosen theme and icon pack wear
  // the accent (border, accent-soft fill, ✓ in the corner), as every chosen
  // item of these pages (style-cartouche §2).
  const choiceStyle = (isActive: boolean): CSSProperties => ({
    padding: '12px 14px', borderRadius: 12, cursor: 'pointer', textAlign: 'left', position: 'relative',
    background: isActive ? CHOSEN_FILL : 'var(--bg-void, rgba(0,0,0,0.18))',
    border: `1.5px solid ${isActive ? CHOSEN_BORDER : 'var(--border-subtle)'}`,
    transition: 'all 200ms var(--ease-out)',
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader
        title={t('appearance.title')}
        subtitle={t('appearance.subtitle')}
        actions={(
          <button
            onClick={() => setShowResetModal(true)}
            style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <RotateCcw size={13} aria-hidden />
            {t('appearance.resetAll')}
          </button>
        )}
      />

      <SettingsTabs
        tabs={TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="appearance"
        label={t('appearance.tab.label')}
        tabLabel={id => t(`appearance.tab.${id}`)}
        icons={TAB_ICON}
      />

      <SettingsTabPanel idPrefix="appearance" id="style" active={tab === 'style'}>
        {/* Language (with real SVG flags) */}
        <SettingsCard title={t('nav.language')}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(Object.entries(LANGUAGES) as [LangCode, { label: string; flag: string; beta?: boolean }][]).map(([code, info]) => {
              const isActive = lang === code;
              return (
                <button
                  key={code}
                  onClick={() => setLang(code)}
                  aria-pressed={isActive}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 9,
                    padding: '7px 12px', borderRadius: 9, cursor: 'pointer',
                    background: isActive ? CHOSEN_FILL : 'var(--bg-void, rgba(0,0,0,0.18))',
                    border: `1px solid ${isActive ? CHOSEN_BORDER : 'var(--border-subtle)'}`,
                    color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontSize: 13, fontWeight: isActive ? 500 : 400,
                    transition: 'all 150ms ease-out',
                  }}
                >
                  <FlagIcon code={code} size={16} />
                  {info.label}
                  {info.beta && <BetaBadge label={t('appearance.langBeta')} />}
                  {/* Beside the label, not in the corner: the chips wrap, and a
                      corner mark would sit on the chip above. */}
                  {isActive && <ChosenMark inline />}
                </button>
              );
            })}
          </div>
          {/* A beta language says so, and asks for help — honesty over promise. */}
          {LANGUAGES[lang].beta && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('appearance.langBetaHint')}</div>
          )}
        </SettingsCard>

        <SettingsCard title={t('appearance.theme')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 10 }}>
            {(Object.values(THEMES) as typeof THEMES[ThemeId][]).map(opt => {
              const isActive = theme === opt.id;
              return (
                <button key={opt.id} onClick={() => setTheme(opt.id)} aria-pressed={isActive} style={choiceStyle(isActive)}>
                  {isActive && <ChosenMark />}
                  {/* Preview mini-window: a picture of each theme, so its own
                      colours, whatever theme the page is drawn in. The
                      `data-theme` on the picture scopes the theme's own tokens
                      to it (every theme block in globals.css also matches a
                      nested element), so the picture is drawn with the very
                      variables the theme paints the app with. */}
                  <div data-theme={opt.id} style={{
                    width: '100%', height: 54, borderRadius: 8, marginBottom: 10,
                    backgroundColor: 'var(--bg-void)', backgroundImage: 'var(--board-wallpaper)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex', flexDirection: 'column', overflow: 'hidden',
                  }}>
                    <div style={{
                      height: 14, flexShrink: 0,
                      background: 'var(--bg-panel)',
                      borderBottom: '1px solid var(--border-subtle)',
                      display: 'flex', alignItems: 'center', gap: 3, padding: '0 5px',
                    }}>
                      {['var(--accent-danger)', 'var(--accent-warning-text)', 'var(--accent-success-text)'].map(c => (
                        <div key={c} style={{ width: 4, height: 4, borderRadius: '50%', background: c, opacity: 0.7 }} />
                      ))}
                    </div>
                    <div style={{ flex: 1, padding: '5px 7px', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {['var(--text-primary)', 'var(--text-muted)', 'var(--accent-violet)'].map((c, i) => (
                        <div key={c} style={{
                          height: 4, borderRadius: 2, background: c, opacity: i === 2 ? 0.8 : 0.45,
                          width: i === 0 ? '60%' : i === 1 ? '80%' : '45%',
                        }} />
                      ))}
                    </div>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: isActive ? 500 : 400, textTransform: 'capitalize' }}>
                    {themeName[opt.id]}
                  </div>
                </button>
              );
            })}
          </div>
        </SettingsCard>

        <SettingsCard title={t('appearance.iconPack')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 150px), 1fr))', gap: 10 }}>
            {(Object.values(ICON_PACKS) as typeof ICON_PACKS[IconPackId][]).map(opt => {
              const isActive = pack === opt.id;
              return (
                <button key={opt.id} onClick={() => setPack(opt.id)} aria-pressed={isActive} style={choiceStyle(isActive)}>
                  {isActive && <ChosenMark />}
                  {/* Live preview row of a few icons rendered with this pack */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, height: 26, marginBottom: 8, color: 'var(--text-secondary)', fontSize: 16 }}>
                    {opt.preview.map(key => (
                      <span key={key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {renderIcon(key, PREVIEW_GLYPHS[key] ?? '·', opt.id)}
                      </span>
                    ))}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: isActive ? 500 : 400 }}>
                    {packName[opt.id]}
                  </div>
                </button>
              );
            })}
          </div>
          {/* The menu's icons: their effect under the pointer and their place on
              the rail. Here since 2026-11-17, beside the pack that draws them. */}
          <div style={{ height: 1, background: 'var(--border-subtle)' }} />
          <DockLensSection />
        </SettingsCard>

        {/* Colours. Every swatch is saved PER THEME and a colour picker cannot
            tell you that: without the scope line you tune a palette and
            discover, a switch later, that it was scoped all along. */}
        <SettingsCard title={t('appearance.card.colors')}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {t('appearance.scopedToTheme').replace('{theme}', themeName[styleTheme])}
          </div>

          {/* App accent — ONE variable (--accent-violet) feeds every active/selected
              control, so one pick recolors the whole OS.
              2026-11-14 (accent-behind-checkbox): the swatch hid behind a
              « Custom accent » box, next to a « Preview » pill that looked like a
              button, so there was no colour to click. The swatch now always
              shows the colour in force (the theme's own until one is picked);
              picking one sets the override, and « Theme color » hands it back. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 30 }}>
              <span style={rowLabel}>{t('appearance.accentColor')}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {widgetStyle.accentColor != null && (
                  <button
                    type="button"
                    onClick={() => setAccentColor(null)}
                    style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    <RotateCcw size={12} aria-hidden />
                    {t('appearance.accentReset')}
                  </button>
                )}
                <input
                  type="color" aria-label={t('appearance.accentColor')}
                  value={widgetStyle.accentColor ?? themeHex('--accent-violet', theme === 'light' ? '#5B34C9' : '#7C4DFF')}
                  onChange={e => setAccentColor(e.target.value)}
                  style={swatch}
                />
              </div>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('appearance.accentDesc')}</div>
          </div>

          <div style={{ height: 1, background: 'var(--border-subtle)' }} />

          {/* Live preview — all four surfaces at once. The backdrop is the canvas
              colour, so you judge the window against what it will actually sit on
              rather than against the settings panel. */}
          <div style={{
            padding: 16, borderRadius: 12,
            background: widgetStyle.voidColor ?? 'var(--bg-void)',
            border: '1px solid var(--border-subtle)',
            display: 'flex', justifyContent: 'center',
          }}>
            <div style={{
              width: 180, height: 74, borderRadius: 12,
              background: widgetStyle.panelColor ?? 'var(--bg-panel)',
              border: '1px solid var(--widget-active-border)',
              boxShadow: 'var(--widget-active-shadow)',
              display: 'flex', flexDirection: 'column', overflow: 'hidden',
            }}>
              <div style={{
                height: 20, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 5,
                padding: '0 8px',
                background: widgetStyle.headerColor ?? 'var(--bg-surface)',
                borderBottom: '1px solid var(--border-subtle)',
              }}>
                <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>◈</span>
                <span style={{ fontSize: 8, color: 'var(--text-secondary)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>{t('appearance.preview')}</span>
              </div>
              <div style={{ flex: 1, padding: '7px 9px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {['70%', '90%', '50%'].map((w, i) => (
                  // The one place --text-muted is deliberately stacked with opacity:
                  // these are decorative skeleton bars, and the fade IS the effect.
                  // Everywhere else the two compounded on real text — see the sweep
                  // that removed them.
                  <div key={i} style={{ height: 4, width: w, borderRadius: 2, background: 'var(--text-muted)', opacity: 0.5 - i * 0.12 }} />
                ))}
              </div>
            </div>
          </div>

          <ColorRow label={t('appearance.outlineColor')} value={widgetStyle.activeColor} onChange={v => { if (v) setActiveColor(v); }} accent={accent} />

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 30 }}>
            <span style={rowLabel}>{t('appearance.outlineIntensity')}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                type="range" min={0} max={100} step={1}
                aria-label={t('appearance.outlineIntensity')}
                value={widgetStyle.activeIntensity}
                onChange={e => setActiveIntensity(Number(e.target.value))}
                style={{ width: 140, accentColor: accent, cursor: 'pointer' }}
              />
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'monospace', width: 32, textAlign: 'right' }}>
                {widgetStyle.activeIntensity}%
              </span>
            </div>
          </div>

          <ColorRow
            label={t('appearance.windowColor')} value={widgetStyle.panelColor} onChange={setPanelColor} accent={accent}
            enableWith={themeHex('--bg-panel', theme === 'light' ? '#FFFFFF' : '#161619')}
          />
          {/* Window header colour. Drives --widget-header-bg, not --bg-surface: the
              baseline is a translucent wash, which is why the bar looked immune to
              the body colour — it was tinting through it.
              2026-11-14 (two-title-bars): its label said « Title bar », the
              name of the Board tab's card that sets the app's TOP bar. This one
              colours each window's header (WidgetShellHeader) and now says so;
              the Board card keeps « Title bar », the word the app uses for the
              top bar elsewhere. */}
          <ColorRow
            label={t('appearance.headerColor')} value={widgetStyle.headerColor} onChange={setHeaderColor} accent={accent}
            enableWith={widgetStyle.panelColor ?? (theme === 'light' ? '#F2F2F7' : '#1E1E22')}
          />
          {/* Canvas colour — the base the background layers draw on top of. */}
          <ColorRow
            label={t('appearance.canvasColor')} value={widgetStyle.voidColor} onChange={setVoidColor} accent={accent}
            enableWith={themeHex('--bg-void', theme === 'light' ? '#EBEBF0' : '#141416')}
          />

          {/* One pick, a coherent set. Hand-matching four swatches is the kind of
              fiddling nobody finishes, so this derives bar/canvas/outline from the
              body colour — each still editable afterwards. */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              onClick={() => harmonize(widgetStyle.panelColor ?? themeHex('--bg-panel', theme === 'light' ? '#FFFFFF' : '#161619'))}
              title={t('appearance.harmonizeHint')}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 7,
                padding: '6px 12px', borderRadius: 7, cursor: 'pointer',
                fontSize: 12, fontWeight: 600,
                background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)',
                boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--accent-violet, #7c4dff) 40%, transparent)',
                border: 'none', color: 'var(--accent-violet, #7c4dff)',
              }}
            >
              <Wand2 size={13} />
              {t('appearance.harmonize')}
            </button>
            <button onClick={resetWidgetStyle} style={panelBtn}>{t('appearance.resetWidgetStyle')}</button>
          </div>
        </SettingsCard>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="appearance" id="background" active={tab === 'background'}>
        <SettingsCard wide title={t('appearance.background')}>
          <BackgroundSection onOpenPerformance={() => pickTab('performance')} />
        </SettingsCard>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="appearance" id="board" active={tab === 'board'}>
        <SettingsCard title={t('appearance.navSideTitle')}><NavSideSection /></SettingsCard>
        <SettingsCard title={t('appearance.titleBarModeTitle')}><TitleBarModeSection /></SettingsCard>
        <SettingsCard title={t('appearance.card.navigation')}><CanvasSection /></SettingsCard>
        {/* Ornaments — one tile per family, parameters in a single drawer */}
        <SettingsCard wide title={t('appearance.card.decor')}><OrnamentTiles /></SettingsCard>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="appearance" id="performance" active={tab === 'performance'}>
        <SettingsCard title={t('appearance.perfMode')}><PerfSection /></SettingsCard>
        <SettingsCard title={t('appearance.gpuMode')}><GpuSection /></SettingsCard>
      </SettingsTabPanel>

      {/* Global reset confirmation. 2026-11-14 (reset-all-button-unreadable):
          the inline modal painted its confirm button red on red; the shared
          dialog wears the danger trio, portaled to the body as before. */}
      {showResetModal && (
        <SettingsConfirmDialog
          title={t('appearance.resetAll')}
          body={t('appearance.resetAllConfirm')}
          confirmLabel={t('appearance.resetAllButton')}
          cancelLabel={t('appearance.cancel')}
          onConfirm={resetAllAppearance}
          onCancel={closeResetModal}
        />
      )}
    </div>
  );
}
