// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shared/windows/bootSplashArt.ts — what the boot splash says about THIS release.
 *
 * Both splashes (the native data: URL window in appWindows.ts and the renderer's
 * BootSplash) show the version number, the release name, and, when a release
 * has one, its own art around the infinity sign. One table, read by both, so
 * the two screens a person sees in a row can never disagree on which version
 * is starting.
 *
 * ⚠️ NO IMPORTS. The renderer bundles this file (same rule as
 * selfHostedUrl.ts and gestureSettingsModel.ts): an `electron` or `node:`
 * import here breaks the renderer build.
 *
 * @module shared/windows/bootSplashArt
 */

/** The art a release may put around the infinity sign. */
export type SplashArt = 'hands' | 'library';

export interface ReleaseSplash {
  /** The release name, as published on the release page. Never translated. */
  name: string;
  art?: SplashArt;
}

/**
 * One line per release. autoUpdate's sibling test (bootSplashArt.test.ts)
 * fails when package.json carries a version that has no line here, so the
 * release checklist cannot forget it silently.
 */
export const RELEASE_SPLASHES: Record<string, ReleaseSplash> = {
  '1.7.0': { name: 'The Hands', art: 'hands' },
  '1.8.0': { name: 'The Library', art: 'library' },
  '1.8.1': { name: 'The Showcase' },
  '1.9.0': { name: 'The Orb' },
  '1.9.1': { name: 'The Topics' },
  // [cursor] 2026-10-31 — prep 2.0.0 « The Avatar » (release not published yet)
  '2.0.0': { name: 'The Avatar' },
  // 2026-11-04 — prep 2.1.0 « The Local Model » (release not published yet)
  '2.1.0': { name: 'The Local Model' },
  // 2026-11-08 — prep 2.2.0 « The Sentinel » (release not published yet)
  '2.2.0': { name: 'The Sentinel' },
  // 2026-11-14 — prep 2.2.1 « Stronger Backups » (Windows first, mac and Linux the next day)
  '2.2.1': { name: 'Stronger Backups' },
  // 2026-11-19 — prep 2.3.0 « Your Conversations » (the import of ChatGPT, Claude and Gemini exports)
  '2.3.0': { name: 'Your Conversations' },
  // 2026-11-26 — prep 2.4.0 « Every Language » (cross-lingual search, Rust vector scan)
  '2.4.0': { name: 'Every Language' },
  // 2026-12-04 — prep 2.4.5 « Make It Yours » (Creation and My Day in beta, the company server's desktop client)
  '2.4.5': { name: 'Make It Yours' },
};

/** `1.7.0-infinity` → `1.7.0`. The splash shows the number people read on the release page. */
export function plainVersion(version: string): string {
  return version.split('-')[0] ?? version;
}

/**
 * The line under the wordmark: `v1.7.0 · The Hands`, or `v1.7.1` alone when
 * the release has no line in the table. Never invents a name.
 */
export function splashBaseline(version: string): string {
  const v = plainVersion(version);
  const name = RELEASE_SPLASHES[v]?.name;
  return name ? `v${v} · ${name}` : `v${v}`;
}

/**
 * The version whose splash a build shows. An installed app shows its own. A
 * dev run (`preview`) shows the newest line of the table when it is ahead of
 * package.json: the release being prepared, seen before the bump. 2026-10-08,
 * « j'ai toujours ça » on a dev app still at 1.7.0 with the 1.8.0 art written.
 */
export function splashVersion(version: string, preview: boolean): string {
  if (!preview) return version;
  const newest = Object.keys(RELEASE_SPLASHES).sort(compareVersions).at(-1);
  return newest && compareVersions(newest, plainVersion(version)) > 0 ? newest : version;
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function splashArt(version: string): SplashArt | null {
  return RELEASE_SPLASHES[plainVersion(version)]?.art ?? null;
}

// ── The hands ────────────────────────────────────────────────────────────────
// A hand drawn the way the gesture tracker sees it (doc 106): the 21 landmarks
// of MediaPipe's hand model and the bones between them. A right hand, palm to
// the viewer, in a 44 × 64 box; the left one is its mirror.

type Pt = readonly [number, number];

/** Open pose. Index = MediaPipe landmark id (0 wrist, 1-4 thumb, 5-8 index …). */
const OPEN: readonly Pt[] = [
  [22, 62],
  [13, 56], [7, 49], [4, 42], [2, 36],
  [14, 37], [13, 27], [12, 20], [11, 14],
  [21, 35], [21, 24], [21, 16], [21, 9],
  [28, 36], [29, 26], [30, 19], [31, 13],
  [34, 40], [37, 32], [39, 26], [41, 21],
];

/** Half-closed pose: each finger folds toward its own knuckle, the thumb toward the palm. */
const CLOSED: readonly Pt[] = OPEN.map(([x, y], i) => {
  if (i === 0) return [x, y] as const;
  const base = i <= 4 ? OPEN[1]! : OPEN[Math.floor((i - 1) / 4) * 4 + 1]!;
  const k = i <= 4 ? 0.72 : 0.62;
  return [base[0] + (x - base[0]) * k, base[1] + (y - base[1]) * k * 0.85] as const;
});

/** Bones as finger chains, so each chain is ONE path whose `d` can be animated. */
const CHAINS: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [0, 17, 18, 19, 20],
  [5, 9, 13, 17],
];

const f = (n: number): string => (Math.round(n * 10) / 10).toString();
const chainD = (pose: readonly Pt[], chain: readonly number[]): string =>
  chain.map((i, k) => `${k ? 'L' : 'M'}${f(pose[i]![0])},${f(pose[i]![1])}`).join(' ');

/**
 * One hand as SVG markup (no outer <svg>). SMIL, not CSS, because each point
 * moves on its own path between two poses, and SMIL runs in the native
 * splash's data: URL with no script. `begin` staggers the two hands so they
 * do not move as one.
 */
function handMarkup(mirror: boolean, begin: string): string {
  const anim = (attr: string, a: string, b: string): string =>
    `<animate attributeName="${attr}" values="${a};${b};${a}" dur="4s" begin="${begin}" repeatCount="indefinite" calcMode="spline" keySplines=".45 0 .55 1;.45 0 .55 1"/>`;
  const bones = CHAINS.map((c) =>
    `<path d="${chainD(OPEN, c)}">${anim('d', chainD(OPEN, c), chainD(CLOSED, c))}</path>`).join('');
  const joints = OPEN.map((p, i) => {
    const q = CLOSED[i]!;
    const tip = i > 0 && i % 4 === 0;
    return `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${tip ? 2.1 : 1.5}" class="${tip ? 'tip' : 'joint'}">`
      + anim('cx', f(p[0]), f(q[0])) + anim('cy', f(p[1]), f(q[1])) + '</circle>';
  }).join('');
  const flip = mirror ? ' transform="translate(44,0) scale(-1,1)"' : '';
  return `<g${flip}><g class="bones" fill="none" stroke-linecap="round" stroke-linejoin="round">${bones}</g><g class="joints">${joints}</g></g>`;
}

/**
 * A full <svg> of one hand, 44 × 64 units, styled by the caller through the
 * `.bones`, `.joint` and `.tip` classes. `side` is where it stands next to the
 * sign: the left one is the mirrored hand, so both palms face the infinity.
 */
export function handSvg(side: 'left' | 'right', width: number): string {
  const height = Math.round((width * 64) / 44);
  return `<svg viewBox="0 0 44 64" width="${width}" height="${height}" style="overflow:visible" aria-hidden="true">`
    + handMarkup(side === 'left', side === 'left' ? '0s' : '-2s')
    + '</svg>';
}

// ── The library ──────────────────────────────────────────────────────────────
// 1.8.0 brings public knowledge into memory (Memory Packs). A shelf of book
// spines on each side of the sign, in the same 44 × 64 box and the same three
// classes as the hands, so both splashes style it with the rules they already
// have. The book nearest the sign slides up out of the shelf and back, the way
// a pack is taken down and read; its label glows while it is out.

/** One spine: left edge, width, height. Bottoms sit on the shelf at y = 62. */
type Spine = readonly [x: number, w: number, h: number];

/** Nearest the sign first (x small); the mirrored left shelf flips it. */
const SHELF: readonly Spine[] = [
  [3, 8, 46],
  [13, 7, 40],
  [22, 9, 52],
  [33, 7, 44],
];
const SHELF_Y = 62;

/** The outline of a spine plus its two bands, as one path. */
function spinePath([x, w, h]: Spine): string {
  const top = SHELF_Y - h;
  const band = (y: number): string => `M${f(x)},${f(y)} L${f(x + w)},${f(y)}`;
  return `M${f(x)},${f(SHELF_Y)} L${f(x)},${f(top)} L${f(x + w)},${f(top)} L${f(x + w)},${f(SHELF_Y)} Z `
    + band(top + 5) + ' ' + band(SHELF_Y - 6);
}

/** The label on a spine: a small block a third of the way down. */
function labelMarkup([x, w, h]: Spine): string {
  const top = SHELF_Y - h;
  return `<rect class="joint" x="${f(x + w / 2 - 1.2)}" y="${f(top + h / 3)}" width="2.4" height="${f(Math.min(10, h / 4))}" rx="1"/>`;
}

function shelfMarkup(mirror: boolean, begin: string): string {
  const spline = 'calcMode="spline" keySplines=".45 0 .55 1;.45 0 .55 1"';
  const first = SHELF[0]!;
  const rest = SHELF.slice(1);
  const out = `<animateTransform attributeName="transform" type="translate" values="0,0;0,-9;0,0" dur="4s" begin="${begin}" repeatCount="indefinite" ${spline}/>`;
  const glow = `<animate attributeName="opacity" values=".25;1;.25" dur="4s" begin="${begin}" repeatCount="indefinite" ${spline}/>`;
  const [x, w, h] = first;
  const moving = `<g><g class="bones" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${spinePath(first)}"/></g>`
    + `<circle class="tip" cx="${f(x + w / 2)}" cy="${f(SHELF_Y - h + 9)}" r="2.1">${glow}</circle>${out}</g>`;
  const still = '<g class="bones" fill="none" stroke-linecap="round" stroke-linejoin="round">'
    + rest.map((sp) => `<path d="${spinePath(sp)}"/>`).join('')
    + `<path d="M0,${f(SHELF_Y + 1.5)} L44,${f(SHELF_Y + 1.5)}"/></g>`
    + `<g class="joints">${rest.map(labelMarkup).join('')}</g>`;
  const flip = mirror ? ' transform="translate(44,0) scale(-1,1)"' : '';
  return `<g${flip}>${still}${moving}</g>`;
}

/**
 * A full <svg> of one shelf, 44 × 64 units, styled like the hands through
 * `.bones`, `.joint` and `.tip`. The left shelf is the mirrored one, so the
 * moving book stands next to the sign on both sides.
 */
export function bookshelfSvg(side: 'left' | 'right', width: number): string {
  const height = Math.round((width * 64) / 44);
  return `<svg viewBox="0 0 44 64" width="${width}" height="${height}" style="overflow:visible" aria-hidden="true">`
    + shelfMarkup(side === 'left', side === 'left' ? '0s' : '-2s')
    + '</svg>';
}

/** The markup of a release's art for one side of the sign. */
export function artSvg(art: SplashArt, side: 'left' | 'right', width: number): string {
  return art === 'library' ? bookshelfSvg(side, width) : handSvg(side, width);
}
