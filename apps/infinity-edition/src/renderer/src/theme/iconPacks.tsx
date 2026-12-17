// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * iconPacks.tsx — Selectable icon packs for the NavBar dock & system buttons.
 *
 * The app historically renders icons as unicode glyphs (stored per dock item
 * in `mnemo:dock-config`, plus inline glyphs for the system buttons). An icon
 * pack overrides what is *displayed* without touching the stored config, so the
 * user can switch packs instantly and globally.
 *
 *   - 'geometric' (default) — the original unicode glyphs (the stored/inline value),
 *                             plus thin drawn lines where no character fits (the
 *                             wallet) or where the stored glyph is a colour emoji.
 *   - 'lucide'              — real SVG line icons from lucide-react.
 *   - 'lucide-color'        — the same lines, one hue per key.
 *   - 'emoji'               — colour emoji.
 *   - 'neon'                — the coloured lines lit like a neon tube (static halo).
 *   - 'aurora'              — the lines stroked with a gradient between two
 *                             neighbouring hues of the key's colour.
 *   - 'tiles'               — a white line icon on a rounded gradient tile, the
 *                             way a phone draws its app icons.
 *
 * Every builtin dock id must have an entry in the lucide, colour and emoji maps
 * (iconPacks.test.tsx checks it against ALL_BUILTIN_ITEMS): an id without one
 * falls back to its stored glyph, and a dock where a third of the icons are in
 * another style is what made the packs look unfinished.
 *
 * Mirrors theme/useTheme: persisted in localStorage under 'mnemo_icon_pack',
 * synced across same-window listeners via a custom event (storage events only
 * fire cross-window) and across windows via the native 'storage' event.
 *
 * Usage:
 *   const { pack, setPack } = useIconPack();
 *   renderIcon('chat', stored.icon, pack)   // → glyph node or <Lucide/> node
 */

import { useState, useEffect, useCallback, useId } from 'react';
import type { ReactNode } from 'react';
import {
  Images, FolderOpen, ScanFace, CirclePlay, Clapperboard, Languages,
  Crosshair, Presentation, WandSparkles, MessagesSquare, Hammer,
  Waypoints, Focus,
  Hand, ShieldAlert, Radio, MessageSquareWarning, Smartphone,
  MessageCircle, Database, PenLine, ListTodo, CalendarDays, Network, Sparkles, Store, Wallet,
  Terminal, FileText, Activity,
  Infinity as InfinityIcon, LayoutGrid, ShieldCheck, Settings, RotateCcw,
  PanelLeftClose, PanelLeftOpen, Bookmark, Monitor,
  Folder, Star, Circle, Square, Triangle, Diamond, Hexagon, Heart, Flag, Zap, Box, Layers,
  Pentagon, Sun, Moon, Cloud, Flame, Droplet, Leaf, Flower2, Bell, Rocket, Globe, MapPin,
  Compass, Anchor, Key, Lock, Shield, Camera, Music, Code, Cpu, Book, Palette, Image as ImageIcon,
  Coffee, Trophy, Crown, Target, Atom, Brain, Bug, Feather, Snowflake, Smile, TrendingUp,
  User, Command, Search, Mic, Package, Dna, ScanText, Eye, HardDrive, PanelsTopLeft, ListVideo, FileVideo,
  type LucideIcon, Mail, Plug, Server, SlidersHorizontal, Sunrise, Gauge
} from 'lucide-react';

// ── Types ──────────────────────────────────────────────────────────────────────
export type IconPackId = 'geometric' | 'lucide' | 'lucide-color' | 'emoji' | 'neon' | 'aurora' | 'tiles';

export interface IconPackOption {
  id: IconPackId;
  label: string;
  /** A few representative keys to preview the pack in the settings picker. */
  preview: string[];
}

export const ICON_PACKS: Record<IconPackId, IconPackOption> = {
  geometric: {
    id: 'geometric',
    label: 'Geometric',
    preview: ['chat', 'vault', 'notes', 'neural', 'sys-settings'],
  },
  lucide: {
    id: 'lucide',
    label: 'Lucide',
    preview: ['chat', 'vault', 'notes', 'neural', 'sys-settings'],
  },
  'lucide-color': {
    id: 'lucide-color',
    label: 'Lucide Color',
    preview: ['chat', 'vault', 'notes', 'neural', 'wallet'],
  },
  emoji: {
    id: 'emoji',
    label: 'Emoji',
    preview: ['chat', 'vault', 'notes', 'neural', 'wallet'],
  },
  neon: {
    id: 'neon',
    label: 'Neon',
    preview: ['chat', 'wallet', 'notes', 'neural', 'agenda'],
  },
  aurora: {
    id: 'aurora',
    label: 'Aurora',
    preview: ['chat', 'wallet', 'notes', 'neural', 'agenda'],
  },
  tiles: {
    id: 'tiles',
    label: 'Tiles',
    preview: ['chat', 'wallet', 'notes', 'neural', 'agenda'],
  },
};

/** The packs drawn from the lucide line set (with or without a treatment). */
const LUCIDE_PACKS: ReadonlySet<IconPackId> = new Set<IconPackId>(['lucide', 'lucide-color', 'neon', 'aurora', 'tiles']);

/** The packs that give every icon its own hue (COLOR_BY_KEY, else derived from the id). */
const HUED_PACKS: ReadonlySet<IconPackId> = new Set<IconPackId>(['lucide-color', 'neon', 'aurora', 'tiles']);

function isLucidePack(pack: IconPackId): boolean {
  return LUCIDE_PACKS.has(pack);
}

// ── Lucide mapping ───────────────────────────────────────────────────────────────
// Keyed by dock builtin item id and by 'sys-*' / well-known system button keys.
// Anything not present here (custom plugins, folders) falls back to its glyph.
const LUCIDE_BY_KEY: Record<string, LucideIcon> = {
  // Dock builtins
  'chat':            MessageCircle,
  'vault':           Database,
  'notes':           PenLine,
  'todo':            ListTodo,
  'agenda':          CalendarDays,
  'recorder':        Mic,
  'neural':          Network,
  'epiphany-viewer': Sparkles,
  'dream-state':     Moon,
  'mnemohub':        Store,
  'wallet':          Wallet,
  'dev-logs':        Terminal,
  'dev-docs':        FileText,
  'dev-diagnostics': Activity,
  // `p2p`, `mail` and `governance` are keyed once, below with the Settings rail: the dock item
  // and the Settings page share the id, so they share the drawing.
  'gallery':         Images,
  'explorer':        FolderOpen,
  'avatar-studio':   ScanFace,
  'review':          CirclePlay,
  'film-projects':   Clapperboard,
  'video-dub':       Languages,
  'encode-queue':    ListVideo,
  'videonote':       FileVideo,
  'energy':          Zap,
  'scam-check':      MessageSquareWarning,
  phonebox:          Smartphone,
  'orb-notebook':    Crosshair,
  'series':          Presentation,
  'captures':        Camera,
  'image-studio':    WandSparkles,
  'webcapture':      Globe,
  'my-day':          Sunrise,
  'chat-import':     MessagesSquare,
  'chantier':        Hammer,
  'code-graph':      Waypoints,
  // System buttons
  'logo':            InfinityIcon,
  'sys-ask':         PanelsTopLeft,
  'sys-grid':        LayoutGrid,
  'sys-solo':        Focus,
  'sys-governance':  ShieldCheck,
  'sys-messages':    Mail,
  'sys-settings':    Settings,
  'sys-reset':       RotateCcw,
  'sys-collapse':    PanelLeftClose,
  'sys-expand':      PanelLeftOpen,
  'sys-preset':      Bookmark,
  'sys-display':     Monitor,
  // Settings-window section rail (keys = SettingsContent nav ids)
  'profile':         User,
  'api':             Key,
  'vaults':          Database,
  'orgServer':       Server,
  'benchmarks':      Gauge,
  'connectors':      Plug,
  'spineStudio':     Dna,
  'ocr':             ScanText,
  'theia':           Eye,
  'appearance':      Palette,
  'shortcuts':       Command,
  'governance':      ShieldCheck,
  'notifications':   Bell,
  'retrieval':       Search,
  'harness':         SlidersHorizontal,
  'dream':           Moon,
  'web':             Globe,
  'voice':           Mic,
  'gestures':        Hand,
  'guard':           ShieldAlert,
  'p2p':             Radio,
  'agents':          Terminal,
  'mail':            Mail,
  'backup':          Package,
  'cartridge':       HardDrive,
  'about':           InfinityIcon,
  'setup':           ListTodo,
  'reset':           RotateCcw,
};

// Per-key hue for the 'lucide-color' pack. Mid-saturation tones chosen to stay
// legible on both the dark (#141416) and light (#EBEBF0) backgrounds.
const COLOR_BY_KEY: Record<string, string> = {
  'chat':            '#4aa3ff',
  'vault':           '#a78bfa',
  'notes':           '#f5a623',
  'todo':            '#34d399',
  'agenda':          '#fb7185',
  'recorder':        '#f97316',
  'neural':          '#22d3ee',
  'epiphany-viewer': '#f472b6',
  'dream-state':     '#c084fc',
  'mnemohub':        '#fb923c',
  'wallet':          '#fbbf24',
  'dev-logs':        '#94a3b8',
  'dev-docs':        '#38bdf8',
  'dev-diagnostics': '#f87171',
  'gallery':         '#e879f9',
  'explorer':        '#f5a623',
  'avatar-studio':   '#c4b5fd',
  'review':          '#f87171',
  'film-projects':   '#fb7185',
  'video-dub':       '#38bdf8',
  'encode-queue':    '#fb923c',
  'videonote':       '#2dd4bf',
  'energy':          '#a3e635',
  'scam-check':      '#f59e0b',
  phonebox:          '#14b8a6',
  'orb-notebook':    '#f43f5e',
  'series':          '#facc15',
  'captures':        '#5eead4',
  'image-studio':    '#f472b6',
  'webcapture':      '#22d3ee',
  'my-day':          '#fbbf24',
  'chat-import':     '#818cf8',
  'chantier':        '#fdba74',
  'code-graph':      '#a3e635',
  // The brand mark follows the app accent (theme violet, or the user's custom
  // pick from Settings → Appearance) rather than carrying its own lavender.
  'logo':            'var(--accent, #a78bfa)',
  'sys-ask':         'var(--accent, #a78bfa)',
  'sys-grid':        '#94a3b8',
  'sys-solo':        '#94a3b8',
  'sys-governance':  '#34d399',
  'sys-messages':    '#f472b6',
  'sys-settings':    '#94a3b8',
  'sys-reset':       '#f87171',
  'sys-collapse':    '#94a3b8',
  'sys-expand':      '#94a3b8',
  'sys-preset':      '#fbbf24',
  'sys-display':     '#60a5fa',
  // Settings-window section rail
  'profile':         '#4aa3ff',
  'api':             '#fbbf24',
  'vaults':          '#a78bfa',
  'orgServer':       '#7dd3fc',
  'benchmarks':      '#fbbf24',
  'connectors':      '#5fe3ff',
  'spineStudio':     '#e879f9',
  'ocr':             '#5eead4',
  'theia':           '#c4b5fd',
  'appearance':      '#f472b6',
  'shortcuts':       '#94a3b8',
  'governance':      '#34d399',
  'notifications':   '#38bdf8',
  'retrieval':       '#22d3ee',
  'harness':         '#22d3ee',
  'dream':           '#c084fc',
  'web':             '#38bdf8',
  'voice':           '#fb923c',
  'gestures':        '#22d3ee',
  'guard':           '#f87171',
  'p2p':             '#22d3ee',
  'agents':          '#a3e635',
  'mail':            '#60a5fa',
  'backup':          '#f5a623',
  'cartridge':       '#7dd3fc',
  'about':           'var(--accent, #a78bfa)',
  'setup':           '#34d399',
  'reset':           '#f87171',
};

// Emoji glyph per key for the 'emoji' pack. Anything unmapped falls back.
const EMOJI_BY_KEY: Record<string, string> = {
  'chat':            '💬',
  'vault':           '🗄️',
  'notes':           '📝',
  'todo':            '✅',
  'agenda':          '📅',
  'recorder':        '🎙️',
  'neural':          '🧠',
  'epiphany-viewer': '🔮',
  'dream-state':     '🌙',
  'mnemohub':        '🧩',
  'wallet':          '💳',
  'dev-logs':        '📜',
  'dev-docs':        '📄',
  'dev-diagnostics': '🩺',
  'gallery':         '🖼️',
  'explorer':        '🗂️',
  'avatar-studio':   '🎭',
  'review':          '▶️',
  'film-projects':   '🎞️',
  'video-dub':       '🗣️',
  'encode-queue':    '⏳',
  'videonote':       '🎬',
  'energy':          '🔋',
  'scam-check':      '⚠️',
  phonebox:          '📱',
  'orb-notebook':    '🎯',
  'series':          '🪧',
  'captures':        '📸',
  'image-studio':    '🎨',
  'webcapture':      '🌐',
  'my-day':          '🌅',
  'chat-import':     '💬',
  'chantier':        '⚒️',
  'code-graph':      '🕸️',
  'logo':            '♾️',
  'sys-ask':         '🪟',
  'sys-grid':        '🔲',
  'sys-solo':        '🔳',
  'sys-governance':  '🛡️',
  'sys-messages':    '✉️',
  'sys-settings':    '⚙️',
  'sys-reset':       '🔄',
  'sys-collapse':    '◀️',
  'sys-expand':      '▶️',
  'sys-preset':      '🔖',
  'sys-display':     '🖥️',
  // Settings-window section rail
  'profile':         '👤',
  'api':             '🔑',
  'vaults':          '🗄️',
  'orgServer':       '🏢',
  'benchmarks':      '📊',
  'connectors':      '🔌',
  'spineStudio':     '🧬',
  'ocr':             '🔡',
  'theia':           '🖼️',
  'appearance':      '🎨',
  'shortcuts':       '⌨️',
  'governance':      '🛡️',
  'notifications':   '🔔',
  'retrieval':       '🔎',
  'harness':         '🎛️',
  'dream':           '💭',
  'web':             '🌐',
  'voice':           '🎙️',
  'gestures':        '🖐️',
  'guard':           '🚨',
  'p2p':             '📡',
  'agents':          '🤖',
  'mail':            '✉️',
  'backup':          '📦',
  'cartridge':       '💾',
  'about':           '♾️',
  'setup':           '🎯',
  'reset':           '🔄',
};

// ── Drawn glyphs for the geometric pack ──────────────────────────────────────
/**
 * The geometric pack shows the stored unicode glyph, and for the wallet that
 * glyph was ⟠, the Ethereum mark, which reads as a diamond rather than as a
 * wallet. No Unicode character draws a wallet, so this one is drawn: thin
 * strokes in currentColor, the weight of the font glyphs beside it (◎ ⬡ ✎).
 * The stored `⟠` is left alone: only what the pack DISPLAYS changes.
 */
function GeometricWallet({ size }: { size: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      <path d="M6 7.5 15.6 4.4a1.3 1.3 0 0 1 1.6.85l.7 2.25" />
      <rect x="3" y="7.5" width="18" height="12.5" rx="2.6" />
      <path d="M21 11.3h-4a2.2 2.2 0 0 0 0 4.4h4" />
      <circle cx="17.1" cy="13.5" r="0.95" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Builtins whose stored glyph is a colour emoji (📋 📅 🎙️ 🎯…). In a pack of
 * monochrome glyphs they came out as coloured pictures, or as heavy filled
 * silhouettes where the system font has a text form, so the geometric bar mixed
 * three styles. The pack draws them as thin lines in currentColor instead, the
 * same weight as the wallet above (asked by Tony on 2026-11-16).
 * iconPacks.test.tsx holds every builtin with an emoji glyph to this table.
 */
const GEOMETRIC_LINE: Record<string, LucideIcon> = {
  'todo':          ListTodo,
  'agenda':        CalendarDays,
  'recorder':      Mic,
  'explorer':      FolderOpen,
  'film-projects': Clapperboard,
  'video-dub':     Languages,
  // ⏳ (U+23F3) is in the BMP, so the astral-pictograph test of
  // iconPacks.test.tsx does not catch it, yet Windows draws it in colour too.
  'encode-queue':  ListVideo,
  'videonote':     FileVideo,
  'energy':        Zap,
  'phonebox':      Smartphone,
  'orb-notebook':  Crosshair,
  'series':        Presentation,
  'captures':      Camera,
  'chat-import':   MessagesSquare,
  'my-day':        Sunrise,
};

const GEOMETRIC_DRAWN: Record<string, (size: number) => ReactNode> = {
  wallet: size => <GeometricWallet size={size} />,
  ...Object.fromEntries(Object.entries(GEOMETRIC_LINE).map(([key, Icon]) => [
    key,
    (size: number) => <Icon size={size} strokeWidth={1.5} aria-hidden="true" />,
  ])),
};

// ── Treatments of the lucide line set ────────────────────────────────────────
// Every colour below goes through a CSS property (`color`, `filter`, `stop-color`,
// `background`), never an SVG presentation attribute: those cannot resolve var(),
// and a hue may be one (the logo follows `--accent`). The derived shades use CSS
// relative colours, so a hue picked by hand gets its gradient for free.
// Where dark and light grounds need opposite shades (a neon core lifted toward
// white disappears on a light ground), the colour is a light-dark() pair: every
// theme of globals.css declares its color-scheme, so the theme picks the side.

/** The glow of the neon pack: a tight bright edge, then a soft halo. Static.
 *  On a light ground the halo is fainter, or the icon reads as blurred. */
function neonGlow(hue: string): string {
  const edge = `light-dark(color-mix(in srgb, ${hue} 45%, transparent), ${hue})`;
  const halo = `light-dark(color-mix(in srgb, ${hue} 35%, transparent), color-mix(in srgb, ${hue} 70%, transparent))`;
  return `drop-shadow(0 0 1px ${edge}) drop-shadow(0 0 4px ${halo})`;
}

/** A neon tube: on a dark ground the stroke is the hue lifted toward white and the
 *  halo is the hue itself; on a light ground the stroke is the hue, deepened. */
function NeonIcon({ Icon, size, hue }: { Icon: LucideIcon; size: number; hue: string }) {
  return (
    <span style={{ color: `light-dark(color-mix(in oklab, ${hue} 82%, black), color-mix(in oklab, ${hue} 72%, white))`, display: 'inline-flex', filter: neonGlow(hue) }}>
      <Icon size={size} strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

/**
 * The stroke runs a gradient between two neighbours of the hue (−40° and +50°),
 * corner to corner, lighter on a dark ground and deeper on a light one. The gradient id is per instance: two icons sharing
 * one id would both paint with whichever <defs> the document met first.
 */
function AuroraIcon({ Icon, size, hue }: { Icon: LucideIcon; size: number; hue: string }) {
  const id = `aurora-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <Icon size={size} strokeWidth={1.8} color={`url(#${id})`} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: `light-dark(oklch(from ${hue} calc(l - 0.12) c calc(h - 40)), oklch(from ${hue} calc(l + 0.1) c calc(h - 40)))` }} />
          <stop offset="1" style={{ stopColor: `light-dark(oklch(from ${hue} calc(l - 0.1) c calc(h + 50)), oklch(from ${hue} l c calc(h + 50)))` }} />
        </linearGradient>
      </defs>
    </Icon>
  );
}

/**
 * A rounded tile in a two-shade gradient of the hue, lit from the top, holding a
 * white mark. The white and the shadows are the artwork of the tile (a coloured
 * ground under a white sign, as on a phone), not a theme colour: the tile carries
 * its own ground on every theme, so its mark does not follow `--text-primary`.
 * The tile is 1.3× the icon size from 15 px up (a 22 px tile in a 36 px dock
 * button, 20 px in the 20 px slot of the add-a-widget menu). Below that the caller
 * sized a slot for the raw icon (14 px slots at size 13 in the dock menu, the 12 px
 * rows of a folder's mini preview at 11), so the tile takes exactly that size.
 */
function tileSize(size: number): number {
  return size >= 15 ? Math.round(size * 1.3) : size;
}

function Tile({ size, hue, children }: { size: number; hue: string; children: ReactNode }) {
  const tile = tileSize(size);
  return (
    <span
      style={{
        width: tile, height: tile, borderRadius: Math.round(tile * 0.3), flexShrink: 0,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: `linear-gradient(150deg, oklch(from ${hue} calc(l + 0.08) c calc(h - 25)), oklch(from ${hue} calc(l - 0.16) c calc(h + 25)))`,
        boxShadow: 'inset 0 1px 0 rgb(255 255 255 / 0.35), inset 0 -1px 1px rgb(0 0 0 / 0.2), 0 1px 3px rgb(0 0 0 / 0.3)',
        color: '#fff',
      }}
    >
      {children}
    </span>
  );
}

function TileIcon({ Icon, size, hue }: { Icon: LucideIcon; size: number; hue: string }) {
  return (
    <Tile size={size} hue={hue}>
      <Icon size={Math.round(tileSize(size) * 0.62)} strokeWidth={2.2} aria-hidden="true" />
    </Tile>
  );
}

/**
 * The rail's own controls (fold the rail). They are chrome, not destinations:
 * under a treated pack they stay plain lines, or the rail grows two slate tiles
 * for its chevrons. The tools toggle and the desktop fold switch draw
 * FoldChevron, which never goes through a pack at all.
 */
const CHROME_KEYS: ReadonlySet<string> = new Set(['sys-collapse', 'sys-expand']);

/** A lucide icon under the pack's treatment. `hue` is the key's colour, if any. */
function paintLucide(Icon: LucideIcon, pack: IconPackId, size: number, hue?: string): ReactNode {
  // The treated packs need a hue; a key without one (a folder icon with no
  // colour picked) takes the app accent, so it follows the theme.
  if (pack === 'neon') return <NeonIcon Icon={Icon} size={size} hue={hue ?? 'var(--accent)'} />;
  if (pack === 'aurora') return <AuroraIcon Icon={Icon} size={size} hue={hue ?? 'var(--accent)'} />;
  if (pack === 'tiles') return <TileIcon Icon={Icon} size={size} hue={hue ?? 'var(--accent)'} />;
  const icon = <Icon size={size} strokeWidth={1.6} aria-hidden="true" />;
  return hue ? <span style={{ color: hue, display: 'inline-flex' }}>{icon}</span> : icon;
}

/**
 * A text glyph (a cartridge's stored emoji, a legacy folder glyph) under the
 * pack's treatment, so an icon the pack has no drawing for still sits in the
 * same tile or the same light as its neighbours.
 */
function paintGlyph(glyph: ReactNode, pack: IconPackId, size: number, hue?: string): ReactNode {
  if (pack === 'tiles') {
    return (
      <Tile size={size} hue={hue ?? 'var(--accent)'}>
        <span style={{ fontSize: Math.round(tileSize(size) * 0.62), lineHeight: 1 }}>{glyph}</span>
      </Tile>
    );
  }
  if (pack === 'neon' && hue) return <span style={{ color: hue, filter: neonGlow(hue) }}>{glyph}</span>;
  return hue ? <span style={{ color: hue }}>{glyph}</span> : glyph;
}

/**
 * Resolve the icon to display for a given key under the active pack.
 *
 * @param key      dock item id or 'sys-*' system key
 * @param fallback the geometric glyph (stored or inline) — used as-is for the
 *                 'geometric' pack, and as a fallback when a pack has no map.
 * @param pack     the active icon pack
 * @param size     SVG pixel size for the drawn packs
 * @param override a colour picked by hand for this item; wins over the pack's hue
 */
export function renderIcon(
  key: string,
  fallback: ReactNode,
  pack: IconPackId,
  size = 17,
  override?: string,
): ReactNode {
  const hue = override ?? (HUED_PACKS.has(pack) ? COLOR_BY_KEY[key] : undefined);
  if (isLucidePack(pack)) {
    const Icon = LUCIDE_BY_KEY[key];
    if (Icon && CHROME_KEYS.has(key)) return paintLucide(Icon, 'lucide', size, override);
    if (Icon) return paintLucide(Icon, pack, size, hue);
    return paintGlyph(fallback, pack, size, hue);
  }
  if (pack === 'emoji') {
    const glyph = EMOJI_BY_KEY[key];
    if (glyph) return override ? <span style={{ color: override }}>{glyph}</span> : glyph;
  }
  if (pack === 'geometric') {
    const drawn = GEOMETRIC_DRAWN[key];
    if (drawn) return override ? <span style={{ color: override, display: 'inline-flex' }}>{drawn(size)}</span> : drawn(size);
  }
  return override ? <span style={{ color: override }}>{fallback}</span> : fallback;
}

/**
 * Which maps know this key. The test holds every builtin dock id to all three:
 * a missing entry shows the stored glyph in the middle of a drawn set.
 */
export function iconPackCoverage(key: string): { lucide: boolean; color: boolean; emoji: boolean } {
  return {
    lucide: LUCIDE_BY_KEY[key] !== undefined,
    color: COLOR_BY_KEY[key] !== undefined,
    emoji: EMOJI_BY_KEY[key] !== undefined,
  };
}

// ── Folder icons (pack-aware decorative set for dock folders) ──────────────────
// Folders store one of these stable KEYS as `folder.icon`; renderFolderIcon resolves
// it to a glyph / emoji / Lucide SVG per the active pack so a folder's icon matches
// the rest of the dock. Legacy folders that stored a raw glyph still render as-is.
const FOLDER_ICON_MAP: Record<string, { glyph: string; emoji: string; lucide: LucideIcon }> = {
  // Shapes
  diamond:  { glyph: '◆', emoji: '🔷', lucide: Diamond },
  star:     { glyph: '★', emoji: '⭐', lucide: Star },
  circle:   { glyph: '●', emoji: '🔵', lucide: Circle },
  square:   { glyph: '■', emoji: '🟦', lucide: Square },
  triangle: { glyph: '▲', emoji: '🔺', lucide: Triangle },
  pentagon: { glyph: '⬠', emoji: '⬠', lucide: Pentagon },
  hexagon:  { glyph: '⬡', emoji: '⬣', lucide: Hexagon },
  heart:    { glyph: '♥', emoji: '❤️', lucide: Heart },
  sparkles: { glyph: '✦', emoji: '✨', lucide: Sparkles },
  // Containers & system
  folder:   { glyph: '⧉', emoji: '📁', lucide: Folder },
  box:      { glyph: '⬚', emoji: '📦', lucide: Box },
  layers:   { glyph: '☰', emoji: '🗂️', lucide: Layers },
  grid:     { glyph: '⊞', emoji: '🔲', lucide: LayoutGrid },
  settings: { glyph: '⚙', emoji: '⚙️', lucide: Settings },
  bookmark: { glyph: '❏', emoji: '🔖', lucide: Bookmark },
  flag:     { glyph: '⚑', emoji: '🚩', lucide: Flag },
  target:   { glyph: '◎', emoji: '🎯', lucide: Target },
  // Tech
  zap:      { glyph: '⚡', emoji: '⚡', lucide: Zap },
  code:     { glyph: '⌗', emoji: '💻', lucide: Code },
  cpu:      { glyph: '⊡', emoji: '🖥️', lucide: Cpu },
  atom:     { glyph: '⚛', emoji: '⚛️', lucide: Atom },
  brain:    { glyph: '⊛', emoji: '🧠', lucide: Brain },
  bug:      { glyph: '⊗', emoji: '🐛', lucide: Bug },
  globe:    { glyph: '◍', emoji: '🌐', lucide: Globe },
  trending: { glyph: '↗', emoji: '📈', lucide: TrendingUp },
  // Security & navigation
  key:      { glyph: '⚷', emoji: '🔑', lucide: Key },
  lock:     { glyph: '⚿', emoji: '🔒', lucide: Lock },
  shield:   { glyph: '⛨', emoji: '🛡️', lucide: Shield },
  compass:  { glyph: '✛', emoji: '🧭', lucide: Compass },
  anchor:   { glyph: '⚓', emoji: '⚓', lucide: Anchor },
  mapPin:   { glyph: '⚲', emoji: '📍', lucide: MapPin },
  // Creative
  palette:  { glyph: '◑', emoji: '🎨', lucide: Palette },
  image:    { glyph: '▤', emoji: '🖼️', lucide: ImageIcon },
  camera:   { glyph: '▣', emoji: '📷', lucide: Camera },
  music:    { glyph: '♪', emoji: '🎵', lucide: Music },
  feather:  { glyph: '✐', emoji: '🪶', lucide: Feather },
  book:     { glyph: '⊐', emoji: '📖', lucide: Book },
  // Nature & misc
  sun:      { glyph: '☀', emoji: '☀️', lucide: Sun },
  moon:     { glyph: '☾', emoji: '🌙', lucide: Moon },
  cloud:    { glyph: '☁', emoji: '☁️', lucide: Cloud },
  flame:    { glyph: '♨', emoji: '🔥', lucide: Flame },
  droplet:  { glyph: '❍', emoji: '💧', lucide: Droplet },
  leaf:     { glyph: '❧', emoji: '🍃', lucide: Leaf },
  flower:   { glyph: '✿', emoji: '🌸', lucide: Flower2 },
  snowflake:{ glyph: '❄', emoji: '❄️', lucide: Snowflake },
  bell:     { glyph: '⍾', emoji: '🔔', lucide: Bell },
  rocket:   { glyph: '➶', emoji: '🚀', lucide: Rocket },
  trophy:   { glyph: '♔', emoji: '🏆', lucide: Trophy },
  crown:    { glyph: '♚', emoji: '👑', lucide: Crown },
  coffee:   { glyph: '☕', emoji: '☕', lucide: Coffee },
  smile:    { glyph: '☺', emoji: '🙂', lucide: Smile },
};

/** Ordered list of folder-icon keys for the picker. */
export const FOLDER_ICON_KEYS: string[] = Object.keys(FOLDER_ICON_MAP);

/** Default folder icon key for newly created folders. */
export const DEFAULT_FOLDER_ICON = 'diamond';

/** Curated swatches for the per-icon colour override (plus a 'none' reset in the UI). */
export const ICON_COLOR_SWATCHES: string[] = [
  '#4aa3ff', '#a78bfa', '#22d3ee', '#34d399', '#fbbf24',
  '#fb923c', '#f87171', '#f472b6', '#c084fc', '#94a3b8',
];

/**
 * Resolve a folder's stored icon for the active pack. Unknown values (legacy raw
 * glyphs/emoji) are returned untouched so existing folders keep their look. An
 * optional colour override tints the result.
 */
export function renderFolderIcon(value: string | undefined, pack: IconPackId, size = 16, override?: string): ReactNode {
  if (!value) return null;
  const entry = FOLDER_ICON_MAP[value];
  if (!entry) {
    // Legacy raw glyph: kept as stored, but dressed like its neighbours.
    return isLucidePack(pack) ? paintGlyph(value, pack, size, override) : (override ? <span style={{ color: override }}>{value}</span> : value);
  }
  if (isLucidePack(pack)) return paintLucide(entry.lucide, pack, size, override);
  if (pack === 'emoji') return override ? <span style={{ color: override }}>{entry.emoji}</span> : entry.emoji;
  return override ? <span style={{ color: override }}>{entry.glyph}</span> : entry.glyph;
}

/**
 * A stable colour for something COLOR_BY_KEY was never going to know about.
 *
 * The coloured pack hand-tints the built-ins, one curated hue each. Cartridges
 * installed from MnemoHub have no entry and never will — so in the pack whose
 * whole purpose is colour, the user's own apps were the grey ones. That reads as
 * "second-class", which is the opposite of what a cartridge is meant to be.
 *
 * Derived from the id, so it is the same colour on every machine and across
 * updates — a cartridge that changed hue when it was reinstalled would be worse
 * than no colour at all. FNV-1a because it is short, deterministic and has no
 * dependencies; the cryptographic qualities it lacks are irrelevant here.
 *
 * Only the HUE varies. Saturation and lightness are pinned inside the band the
 * hand-picked palette occupies (S 64–100, L 52–76, measured), so a derived
 * colour sits among them rather than beside them — and stays legible on both
 * themes, which is why lightness cannot simply be random too.
 */
export function derivedIconColor(id: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    // FNV prime, via shifts to stay in 32-bit integer arithmetic.
    hash = (hash + ((hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24))) >>> 0;
  }
  return `hsl(${hash % 360}, 85%, 65%)`;
}

/** True when a hued pack has no hand-picked hue for this id. */
function needsDerivedColor(pack: IconPackId, id: string): boolean {
  return HUED_PACKS.has(pack) && COLOR_BY_KEY[id] === undefined;
}

/**
 * Render a dock item's icon: an explicit per-item override (iconKey, a FOLDER_ICON
 * key) wins over the id→pack mapping; otherwise fall back to the pack's icon for the
 * item id, then to its stored glyph.
 */
export function renderItemIcon(
  item: { id: string; icon: string; iconUrl?: string; iconKey?: string; iconColor?: string },
  pack: IconPackId,
  size = 17,
): ReactNode {
  // A colour the user picked by hand always wins; a derived one only fills the
  // silence where the coloured pack has nothing to say about this id.
  const tint = item.iconColor ?? (needsDerivedColor(pack, item.id) ? derivedIconColor(item.id) : undefined);

  // A deliberate user override (a chosen pack glyph) wins over everything.
  if (item.iconKey) return renderFolderIcon(item.iconKey, pack, size, tint);
  // An embedded cartridge icon (data-URI) is rendered as an <img> — this keeps an
  // untrusted SVG script-inert (secure static mode) and wins over the emoji.
  // Deliberately NOT tinted: it is a picture the author drew, and a `color` on it
  // would either do nothing or fight the artwork.
  if (item.iconUrl) {
    return (
      <img
        src={item.iconUrl}
        width={size}
        height={size}
        alt=""
        aria-hidden="true"
        style={{ objectFit: 'contain', display: 'block', borderRadius: '3px' }}
      />
    );
  }
  return renderIcon(item.id, item.icon, pack, size, tint);
}

// ── Persistence ────────────────────────────────────────────────────────────────
const LS_KEY = 'mnemo_icon_pack';
const CHANGED_EVENT = 'mnemo:icon-pack-changed';

// Read from the registry, not a hand-written list: a pack added to ICON_PACKS
// but missing here was accepted by the picker and silently dropped on reload.
function isPackId(v: unknown): v is IconPackId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(ICON_PACKS, v);
}

function readPack(): IconPackId {
  try {
    const v = localStorage.getItem(LS_KEY);
    if (isPackId(v)) return v;
  } catch (err) {
    console.warn('[iconPacks] failed to read icon-pack preference:', err);
  }
  // Unchanged for anyone who already has an install: this is what they have been
  // looking at, and a silent repaint on update is not a feature. New installs get
  // the coloured set through seedFirstRunIconPack below.
  return 'geometric';
}

/**
 * Give a BRAND-NEW install the coloured icon set.
 *
 * The colours are what the pack system was built for, and a first launch showing
 * monochrome glyphs makes the app look like it has no icons rather than like it
 * chose a restrained set. But the same default cannot simply be flipped: every
 * existing user who never opened the icon setting has no key stored, so changing
 * `readPack`'s fallback would silently repaint their dock on an update.
 *
 * Hence a seed rather than a default. It is called when the app has determined
 * there is NO PROFILE — the main-process check that decides first run, not a
 * localStorage guess — and it never overwrites an existing choice, so someone
 * who deliberately picked geometric and later resets their profile keeps it.
 */
export function seedFirstRunIconPack(): void {
  try {
    if (localStorage.getItem(LS_KEY) != null) return;
    localStorage.setItem(LS_KEY, 'lucide-color');
    window.dispatchEvent(new Event(CHANGED_EVENT));
  } catch (err) {
    console.warn('[iconPacks] failed to seed first-run icon pack:', err);
  }
}

// ── Hook ───────────────────────────────────────────────────────────────────────
export function useIconPack() {
  const [pack, setPackState] = useState<IconPackId>(readPack);

  useEffect(() => {
    // Same-window sync (settings page ↔ navbar) via a custom event,
    // plus cross-window sync via the native storage event.
    const onLocal = () => setPackState(readPack());
    const onStorage = (e: StorageEvent) => {
      if (e.key === LS_KEY && isPackId(e.newValue)) {
        setPackState(e.newValue);
      }
    };
    window.addEventListener(CHANGED_EVENT, onLocal);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGED_EVENT, onLocal);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setPack = useCallback((next: IconPackId) => {
    setPackState(next);
    try {
      localStorage.setItem(LS_KEY, next);
    } catch (err) {
      console.warn('[iconPacks] failed to persist icon-pack preference:', err);
    }
    window.dispatchEvent(new CustomEvent(CHANGED_EVENT));
  }, []);

  return { pack, setPack };
}
