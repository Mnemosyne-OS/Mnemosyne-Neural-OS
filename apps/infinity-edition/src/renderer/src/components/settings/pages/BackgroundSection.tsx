// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackgroundSection — Settings › Appearance › Background. Its card
 * (AppearanceSettings) carries the title.
 *
 * Stackable background layers (grid / infinity / neural / neural map / custom /
 * animated module), each with a gear-revealed options panel. Self-contained: it
 * reads/writes the background config through its own useBackground() instance,
 * which stays in sync with any other instance (e.g. the reset button) via the
 * shared change event.
 *
 * 2026-11-14:
 *  - bg-light-mode-silent: the light mode strips six layers from the board
 *    (lightModeLayers), and only Physics and Brain said so. One line under
 *    the tiles now names every lit layer it cuts, with the way to the
 *    Performance tab.
 *  - bg-avatar-face-unremovable: a worn face is drawn in the brain layer's
 *    place even with the Brain tile off (BackgroundLayer, on purpose and
 *    tested), so turning tiles off here never removed it. The Brain tile says
 *    whose face it is, the Figure row (which the face overrides) goes, and a
 *    button opens the Avatar Studio, where the face is changed.
 */
import { useState, useEffect, type CSSProperties } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useBackground, BACKGROUNDS, type BackgroundId } from '../../../theme/useBackground';
import { BackgroundLayerOptions, type ConfigurableLayer } from './BackgroundLayerOptions';
import { useI18n } from '../../../i18n/useI18n';
import { setPhysicsPlaying } from '../../canvas/physics/physicsPlay';
import { usePerfMode } from '../../../theme/usePerfMode';
import { avatarDisplayName, avatarForDesktop, useAvatarBook, type Avatar, type AvatarBook } from '../../../theme/useAvatars';
import { useActiveDesktop } from '../../../lib/useActiveDesktop';
import { useAssistantName } from '../../../hooks/useAssistantName';
import { backgroundNames } from './appearance/appearanceLabels';
import { LIGHT_MODE_CUT_LAYERS } from './appearance/lightModeLayers';
import { ChosenMark } from './appearance/ChosenMark';
import { CHOSEN_BORDER, CHOSEN_FILL } from './appearance/chosenStyle';

const GRID_PREVIEW =
  'linear-gradient(var(--canvas-grid-line) 1px, transparent 1px),' +
  'linear-gradient(90deg, var(--canvas-grid-line) 1px, transparent 1px),' +
  'radial-gradient(circle at 50% 45%, var(--canvas-glow) 0%, transparent 70%)';

/** A command under the tiles: 12 px at least, as every Settings command. */
const lineButton: CSSProperties = {
  alignSelf: 'flex-start', padding: '6px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

/** « A, B and C » in the reader's language; a language Intl cannot format gets commas. */
function listOf(items: readonly string[], lang: string): string {
  try {
    return new Intl.ListFormat(lang, { type: 'conjunction' }).format(items);
  } catch (err) {
    console.warn('[BackgroundSection] no list format for', lang, err);
    return items.join(', ');
  }
}

/**
 * The worn face's name, as the Avatar Studio shows it. Read only by
 * components mounted while a face is worn: the principal assistant's name is
 * a profile read, and a board with no face has no use for it.
 */
function useFaceName(avatar: Avatar, book: AvatarBook): string {
  const { t } = useI18n();
  const principalName = useAssistantName();
  return avatarDisplayName(avatar, book, principalName) || t('avatarStudio.unnamed');
}

/** « Face: Irina », the brain tile's line while a face is worn. */
function FaceOfLine({ avatar, book }: { avatar: Avatar; book: AvatarBook }) {
  const { t } = useI18n();
  const name = useFaceName(avatar, book);
  return <>{t('appearance.bgFaceOf', { name })}</>;
}

/** « Light mode turns off: Infinity and Neural. », with the way to the Performance tab. */
function LightModeCutLine({ items, onOpenPerformance }: { items: readonly string[]; onOpenPerformance?: () => void }) {
  const { t, lang } = useI18n();
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
      <span>{t('appearance.bgLightModeCut', { layers: listOf(items, lang) })}</span>
      {onOpenPerformance && (
        <button type="button" onClick={onOpenPerformance} style={lineButton}>
          {t('appearance.tab.performance')}
        </button>
      )}
    </div>
  );
}

/**
 * The same line when the light mode cuts a worn face: `null` in `items` is
 * the brain slot, which the board fills with the face, Brain tile lit or not
 * (BackgroundLayer). Second pass, 2026-11-14: the line said « Brain » under
 * an unlit Brain tile, and never named the face that left the board.
 */
function FaceCutLine({ items, avatar, book, onOpenPerformance }: {
  items: readonly (string | null)[]; avatar: Avatar; book: AvatarBook; onOpenPerformance?: () => void;
}) {
  const { t } = useI18n();
  const face = t('appearance.bgLightModeFace', { name: useFaceName(avatar, book) });
  return <LightModeCutLine items={items.map(item => item ?? face)} onOpenPerformance={onOpenPerformance} />;
}

interface Props {
  /** Shows the Performance tab, where the light mode is switched (AppearanceSettings owns the tabs). */
  onOpenPerformance?: () => void;
}

export default function BackgroundSection({ onOpenPerformance }: Props) {
  const { layers, toggleLayer, setLayerOn, customPath, setCustomPath, modulePath, setModulePath, config, setLayerConfig } = useBackground();
  const { t } = useI18n();
  const names = backgroundNames(t);
  // The light mode strips the heavy layers (BackgroundLayer HEAVY_LAYERS):
  // a tile can be ON with nothing of it on screen, and must say so.
  const { enabled: perfLite } = usePerfMode();
  const [playRefused, setPlayRefused] = useState(false);
  const askPlay = () => setPlayRefused(!setPhysicsPlaying(true));

  // The face the board wears, read as useAiFace reads it: the avatar of the
  // desktop shown, else the default one.
  const [book] = useAvatarBook();
  const desk = useActiveDesktop();
  const wearer = avatarForDesktop(book, desk?.id ?? null);
  const faceOn = wearer.face.face !== 'none';

  // Lit layers the light mode takes off the board. The worn face counts with
  // the brain: the board draws it in that layer, and drops it the same way.
  const cutLayers = perfLite
    ? (Object.keys(BACKGROUNDS) as BackgroundId[]).filter(id =>
      LIGHT_MODE_CUT_LAYERS.has(id) && (layers.has(id) || (id === 'brain' && faceOn)))
    : [];
  // What the line names: each cut layer, but the brain slot as the worn face
  // (null here) when there is one, since that is what the board draws there.
  const cutItems = cutLayers.map(id => (id === 'brain' && faceOn ? null : names[id].name));
  const cutWords = cutItems.filter((item): item is string => item !== null);

  const pickCustomBackground = async () => {
    const path = await window.mnemo?.dialog?.selectFile?.([
      { name: t('appearance.linkIconFilter'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] },
    ]);
    if (path) { setCustomPath(path); setLayerOn('custom', true); }
  };

  const pickModuleBackground = async () => {
    const path = await window.mnemo?.dialog?.selectFile?.([
      { name: t('appearance.animatedBackground'), extensions: ['html', 'js'] },
    ]);
    if (path) { setModulePath(path); setLayerOn('module', true); }
  };

  // Custom-image thumbnail (read as data URL — CSP forbids file://).
  const [customUrl, setCustomUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!customPath) { setCustomUrl(null); return; }
    let cancelled = false;
    // Cleared FIRST. The old code only reset on an empty path, so picking a
    // second image whose read failed left the FIRST one's thumbnail on the
    // tile — a preview of a file that is no longer the background.
    setCustomUrl(null);
    window.mnemo?.dialog?.readFile?.(customPath)
      .then((r: { success: boolean; content?: string; error?: string }) => {
        if (cancelled) return;
        if (r?.success && r.content) setCustomUrl(r.content);
        // A readable path with no preview stays at the "+" placeholder, which
        // is honest; the log is what makes it diagnosable.
        else console.warn('[BackgroundSection] could not read the custom background:', r?.error ?? 'no content');
      })
      .catch(err => console.warn('[BackgroundSection] could not read the custom background:', err));
    return () => { cancelled = true; };
  }, [customPath]);

  // Which layers have their options panel open (gear-toggled).
  const [openOptions, setOpenOptions] = useState<Set<BackgroundId>>(new Set());
  const toggleOptions = (id: BackgroundId) =>
    setOpenOptions(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const renderBgPreview = (id: BackgroundId) => {
    const box: React.CSSProperties = { width: '100%', height: '54px', borderRadius: '6px', overflow: 'hidden', background: 'var(--bg-void, #0a0a0a)', display: 'flex', alignItems: 'center', justifyContent: 'center' };
    if (id === 'grid') return <div style={{ ...box, backgroundImage: GRID_PREVIEW, backgroundSize: '11px 11px, 11px 11px, 100% 100%' }} />;
    if (id === 'infinity') return <div style={box}><span style={{ fontSize: '26px', color: '#A78BFA', opacity: 0.55 }}>∞</span></div>;
    if (id === 'neural') {
      const pts: [number, number][] = [[12, 12], [34, 26], [55, 10], [68, 30], [44, 8]];
      return (
        <div style={box}>
          <svg width="100%" height="100%" viewBox="0 0 80 40" preserveAspectRatio="none">
            {pts.map(([x, y], i) => (
              <g key={i}>
                {pts.slice(i + 1).map(([x2, y2], j) => (
                  Math.hypot(x - x2, y - y2) < 30
                    ? <line key={j} x1={x} y1={y} x2={x2} y2={y2} stroke="rgba(130,150,255,0.5)" strokeWidth="0.6" />
                    : null
                ))}
                <circle cx={x} cy={y} r="1.6" fill="rgba(167,139,250,0.8)" />
              </g>
            ))}
          </svg>
        </div>
      );
    }
    if (id === 'neuralmap') {
      // A small parametric loop (lissajous) to suggest an animated math shape.
      const N = 16;
      const pts: [number, number][] = Array.from({ length: N }, (_, k) => {
        const a = (k / N) * Math.PI * 2;
        return [40 + 28 * Math.cos(a), 20 + 13 * Math.sin(2 * a)];
      });
      return (
        <div style={box}>
          <svg width="100%" height="100%" viewBox="0 0 80 40" preserveAspectRatio="none">
            {pts.map((p, k) => {
              const n = pts[(k + 1) % N];
              if (!n) return null;
              return <line key={`l${k}`} x1={p[0]} y1={p[1]} x2={n[0]} y2={n[1]} stroke="rgba(130,150,255,0.45)" strokeWidth="0.5" />;
            })}
            {pts.map((p, k) => <circle key={`c${k}`} cx={p[0]} cy={p[1]} r="1.3" fill="rgba(167,139,250,0.85)" />)}
          </svg>
        </div>
      );
    }
    if (id === 'brain') {
      // Five clusters on a brain outline, each in its engine's colour.
      const lobes: [number, number, string][] = [
        [30, 25, 'var(--brain-engine-memory)'], [54, 22, 'var(--brain-engine-vision)'],
        [22, 16, 'var(--brain-engine-voice)'], [56, 31, 'var(--brain-engine-hands)'], [40, 11, 'var(--brain-engine-agents)'],
      ];
      return (
        <div style={{ ...box, background: 'var(--brain-ground)' }}>
          <svg width="100%" height="100%" viewBox="0 0 80 40">
            <ellipse cx="40" cy="20" rx="25" ry="13" fill="none" stroke="var(--brain-base)" strokeWidth="0.5" opacity="0.6" />
            {lobes.map(([x, y, c], k) => (
              <g key={k} fill={c}>
                <circle cx={x} cy={y} r="1.5" />
                <circle cx={x + 3} cy={y + 1.5} r="1" opacity="0.7" />
                <circle cx={x - 2.5} cy={y + 2} r="0.9" opacity="0.6" />
              </g>
            ))}
          </svg>
        </div>
      );
    }
    if (id === 'module') return <div style={box}><span style={{ fontSize: '20px', color: 'var(--text-secondary)' }}>{modulePath ? '▶' : '＋'}</span></div>;
    if (id === 'physics') {
      // A pendulum: the layer's playful promise, drawn in three strokes.
      return (
        <div style={box}>
          <svg width="100%" height="100%" viewBox="0 0 80 40">
            <line x1="22" y1="5" x2="58" y2="5" stroke="var(--text-muted)" strokeWidth="1" />
            <line x1="40" y1="5" x2="52" y2="28" stroke="var(--text-secondary)" strokeWidth="0.8" />
            <circle cx="52" cy="28" r="4.5" fill="var(--accent-violet)" />
          </svg>
        </div>
      );
    }
    // custom
    return customUrl
      ? <div style={{ ...box, backgroundImage: `url("${customUrl}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
      : <div style={box}><span style={{ fontSize: '22px', color: 'var(--text-muted)' }}>＋</span></div>;
  };

  return (
    <>
      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('appearance.backgroundDesc')}</div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 190px), 1fr))', gap: '10px', alignItems: 'start' }}>
        {(Object.values(BACKGROUNDS) as typeof BACKGROUNDS[BackgroundId][]).map(opt => {
          const isActive = layers.has(opt.id);
          const onTileClick = () => {
            if (opt.id === 'custom') { if (customPath) toggleLayer('custom'); else pickCustomBackground(); }
            else if (opt.id === 'module') { if (modulePath) toggleLayer('module'); else pickModuleBackground(); }
            else toggleLayer(opt.id);
          };
          const configurable = opt.id === 'grid' || opt.id === 'neural' || opt.id === 'neuralmap' || opt.id === 'infinity' || opt.id === 'brain';
          const optionsOpen = isActive && configurable && openOptions.has(opt.id);
          return (
            <div key={opt.id} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <button
              onClick={onTileClick}
              aria-pressed={isActive}
              style={{
                padding: '12px', borderRadius: '12px', textAlign: 'left', cursor: 'pointer',
                // 2026-11-14 (chosen-state-invisible): a lit tile was 0.07
                // against 0.04 of white in the dark theme, a 7 px dot at most:
                // it looked unlit. It wears the accent and a ✓ (chosenStyle).
                background: isActive ? CHOSEN_FILL : 'var(--bg-surface)',
                border: `1.5px solid ${isActive ? CHOSEN_BORDER : 'var(--border-subtle)'}`,
                transition: 'all 200ms var(--ease-out)', position: 'relative',
              }}
            >
              {isActive && <ChosenMark />}
              {isActive && configurable && (
                <span
                  role="button" tabIndex={0}
                  title={t('appearance.opt_open')} aria-label={t('appearance.opt_open')}
                  onClick={e => { e.stopPropagation(); toggleOptions(opt.id); }}
                  style={{
                    // Clear of the ✓ in the corner.
                    position: 'absolute', top: '12px', right: '12px', width: '22px', height: '22px',
                    borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '12px', cursor: 'pointer', color: 'var(--text-secondary)',
                    background: openOptions.has(opt.id) ? 'var(--nav-btn-active)' : 'var(--bg-surface)',
                    border: `1px solid ${openOptions.has(opt.id) ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
                    transition: 'all 150ms ease-out',
                  }}
                >⚙</span>
              )}
              <div style={{ marginBottom: '10px' }}>{renderBgPreview(opt.id)}</div>
              <div style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: isActive ? 500 : 400, marginBottom: '2px' }}>{names[opt.id].name}</div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {opt.id === 'custom' && customPath ? customPath.split(/[\\/]/).pop()
                  : opt.id === 'module' && modulePath ? modulePath.split(/[\\/]/).pop()
                  : opt.id === 'brain' && faceOn ? <FaceOfLine avatar={wearer} book={book} />
                  : names[opt.id].sub}
              </div>
            </button>

            {/* Options attached directly under their tile (gear-revealed). A
                worn face sets the figure itself: no Figure row to fight it. */}
            {optionsOpen && (
              <BackgroundLayerOptions id={opt.id as ConfigurableLayer} config={config} onChange={setLayerConfig} hideShape={faceOn} />
            )}

            {/* The face is changed or taken off in the Avatar Studio, the one
                place that holds it: the way there sits under its tile. */}
            {opt.id === 'brain' && faceOn && (
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('mnemo:open-avatar-studio'))}
                style={lineButton}
              >
                {t('avatarStudio.open')}
              </button>
            )}
            </div>
          );
        })}
      </div>

      {cutLayers.length > 0 && (cutWords.length < cutItems.length
        ? <FaceCutLine items={cutItems} avatar={wearer} book={book} onOpenPerformance={onOpenPerformance} />
        : <LightModeCutLine items={cutWords} onOpenPerformance={onOpenPerformance} />)}

      {layers.has('custom') && customPath && (
        <button onClick={pickCustomBackground} style={{ alignSelf: 'flex-start', marginTop: '2px', padding: '6px 12px', borderRadius: '7px', cursor: 'pointer', fontSize: '11px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
          {t('appearance.bg_pick')}
        </button>
      )}

      {/* Not under light mode: the scene is off the board, and the line above
          names Physics with the way to Performance. A « Play » offered there
          was refused without a word (second pass, 2026-11-14). */}
      {layers.has('physics') && !perfLite && (
        <>
          <button onClick={askPlay} style={{ alignSelf: 'flex-start', marginTop: '2px', padding: '6px 12px', borderRadius: '7px', cursor: 'pointer', fontSize: '11px', background: 'var(--bg-surface)', border: '1px solid var(--border-focus)', color: 'var(--text-primary)' }}>
            {t('physics.play')}
          </button>
          {playRefused && (
            <p role="status" style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }}>
              {t('physics.notOnScreen')}
            </p>
          )}
        </>
      )}

      {layers.has('module') && (
        <>
          <div style={{
            marginTop: '2px', padding: '10px 12px', borderRadius: '8px',
            background: 'var(--accent-success-bg, rgba(52,211,153,0.08))',
            border: '1px solid var(--accent-success-border, rgba(52,211,153,0.2))',
            color: 'var(--accent-success-text, #34d399)', fontSize: '11px', lineHeight: 1.5,
            display: 'flex', alignItems: 'flex-start', gap: '7px',
          }}>
            <ShieldCheck size={13} style={{ flexShrink: 0, marginTop: '1px' }} /> {t('appearance.bg_module_note')}
          </div>
          {modulePath && (
            <button onClick={pickModuleBackground} style={{ alignSelf: 'flex-start', padding: '6px 12px', borderRadius: '7px', cursor: 'pointer', fontSize: '11px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
              {t('appearance.bg_module_pick')}
            </button>
          )}
        </>
      )}
    </>
  );
}
