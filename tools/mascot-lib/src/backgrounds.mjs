/**
 * Procedural animated backdrops and environment FX layers for MnemoMascots scenarios.
 * Deterministic with respect to timestamp `t` so real-time preview and video export match frame-for-frame.
 *
 * Designed as data-driven registries (`BACKGROUNDS`, `FX_EFFECTS`) so new decors and weather/action FX
 * can be added cleanly in the future without modifying timeline orchestration.
 *
 * @module mascot-lib/backgrounds
 */

import { clamp } from './motion.mjs';

export const BACKGROUNDS = [
  { id: 'transparent', label: 'Transparent' },
  { id: 'terminal', label: 'Terminal IDE' },
  { id: 'studio', label: 'Studio YouTube' },
  { id: 'sky', label: 'Ciel & Collines' },
  { id: 'night', label: 'Nuit Étoilée' },
  { id: 'cyber', label: 'Grille Néon' },
  { id: 'stage', label: 'Scène Stand-up' },
  { id: 'shoe-shop', label: 'Boutique Chaussures' },
  { id: 'podcast-matrix', label: 'Plateau YouTube IA / Matrix' },
];

export const BACKGROUND_IDS = BACKGROUNDS.map((b) => b.id);

export const FX_EFFECTS = [
  { id: 'explosion', label: 'Bombe / Explosion', accent: '#ff7b47', defaultDuration: 2.0 },
  { id: 'rain', label: 'Pluie & Orage', accent: '#60a5fa', defaultDuration: 3.0 },
  { id: 'sun', label: 'Soleil Rayonnant', accent: '#fbbf24', defaultDuration: 3.0 },
  { id: 'lightning', label: 'Éclairs', accent: '#e0f2fe', defaultDuration: 1.6 },
  { id: 'fire', label: 'Prod en Feu', accent: '#f97316', defaultDuration: 3.0 },
  { id: 'snow', label: 'Neige', accent: '#e2e8f0', defaultDuration: 3.5 },
  { id: 'sparkles', label: 'Étoiles Magiques', accent: '#c084fc', defaultDuration: 2.5 },
  { id: 'matrix', label: 'Pluie Code CLI', accent: '#34d399', defaultDuration: 3.0 },
  { id: 'rust', label: 'Rust Engrenages', accent: '#f97316', defaultDuration: 3.4 },
];

export const FX_IDS = FX_EFFECTS.map((f) => f.id);

function drawCogwheel(ctx, cx, cy, outerR, teeth, angle, fill, stroke, lineW) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  const innerR = outerR * 0.78;
  ctx.beginPath();
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const a1 = ((i + 0.22) / teeth) * Math.PI * 2;
    const a2 = ((i + 0.48) / teeth) * Math.PI * 2;
    const a3 = ((i + 0.7) / teeth) * Math.PI * 2;
    if (i === 0) ctx.moveTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
    else ctx.lineTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
    ctx.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
    ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    ctx.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineW;
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, outerR * 0.32, 0, Math.PI * 2);
  ctx.fillStyle = stroke;
  ctx.fill();
  ctx.restore();
}

// Deterministic hash for stateless particle positions across exported video frames
function hash01(seed) {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Computes subtle camera shake `{ dx, dy }` (normalized ratio of canvas size) from active FX clips.
 */
export function computeSceneShake(activeFx, width, height) {
  let sx = 0;
  let sy = 0;
  for (const fx of activeFx) {
    const p = fx.duration > 0 ? clamp(fx.localT / fx.duration, 0, 1) : 0;
    if (fx.fx === 'explosion' && p >= 0.34 && p <= 0.68) {
      const decay = 1 - (p - 0.34) / 0.34;
      const amp = 0.024 * decay * decay;
      sx += Math.sin(fx.localT * 95) * width * amp;
      sy += Math.cos(fx.localT * 112) * height * amp;
    } else if (fx.fx === 'lightning' && p >= 0.15 && p <= 0.42) {
      const decay = 1 - (p - 0.15) / 0.27;
      sx += Math.sin(fx.localT * 80) * width * 0.01 * decay;
    }
  }
  return { sx, sy };
}

/**
 * Draws the designed scene backdrop behind actors. Returns early when `background === 'transparent'`.
 */
export function drawSceneBackground(ctx, backgroundId = 'transparent', t = 0, width = 680, height = 680) {
  if (!backgroundId || backgroundId === 'transparent') return;

  ctx.save();

  if (backgroundId === 'terminal') {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#0d101b');
    grad.addColorStop(1, '#14192b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle code grid + top IDE bar
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(0, 0, width, height * 0.07);
    const dots = ['#ff5f56', '#ffbd2e', '#27c93f'];
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(width * 0.05 + i * width * 0.032, height * 0.035, Math.max(4, width * 0.008), 0, Math.PI * 2);
      ctx.fillStyle = dots[i];
      ctx.fill();
    }

    // Animated faint syntax lines scrolled smoothly
    const lineCount = 9;
    for (let i = 0; i < lineCount; i++) {
      const y = height * (0.14 + i * 0.082);
      const len = (0.18 + hash01(i + 3) * 0.48) * width;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(139, 92, 246, 0.16)' : 'rgba(125, 211, 252, 0.11)';
      ctx.fillRect(width * 0.07, y, len, Math.max(4, height * 0.014));
    }
    // Blinking terminal cursor
    if (Math.sin(t * 5) > 0) {
      ctx.fillStyle = 'rgba(46, 229, 157, 0.55)';
      ctx.fillRect(width * 0.07, height * 0.88, width * 0.025, height * 0.035);
    }
    // Floor desk edge
    ctx.fillStyle = '#090b12';
    ctx.fillRect(0, height * 0.81, width, height * 0.19);
    ctx.restore();
    return;
  }

  if (backgroundId === 'studio') {
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.34,
      Math.min(width, height) * 0.05,
      width * 0.5,
      height * 0.45,
      Math.max(width, height) * 0.65
    );
    grad.addColorStop(0, '#36225c');
    grad.addColorStop(0.55, '#19112b');
    grad.addColorStop(1, '#0c0916');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Drifting studio bokeh highlights
    for (let i = 0; i < 8; i++) {
      const bx = ((hash01(i * 3) + Math.sin(t * 0.3 + i) * 0.03) % 1) * width;
      const by = (0.12 + hash01(i * 7 + 1) * 0.55) * height;
      const r = (0.025 + hash01(i * 11) * 0.04) * width;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(167, 139, 250, 0.11)' : 'rgba(255, 107, 157, 0.09)';
      ctx.fill();
    }
    // Studio floor surface
    ctx.fillStyle = 'rgba(10, 8, 18, 0.78)';
    ctx.fillRect(0, height * 0.8, width, height * 0.2);
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, height * 0.8);
    ctx.lineTo(width, height * 0.8);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (backgroundId === 'sky') {
    const sky = ctx.createLinearGradient(0, 0, 0, height * 0.82);
    sky.addColorStop(0, '#38bdf8');
    sky.addColorStop(1, '#bae6fd');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Drifting cartoon clouds
    for (let i = 0; i < 4; i++) {
      const base = (hash01(i + 12) + t * (0.018 + i * 0.005)) % 1.3;
      const cx = (base - 0.15) * width;
      const cy = height * (0.16 + (i % 3) * 0.11);
      const r = width * (0.045 + (i % 2) * 0.015);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.arc(cx + r * 0.85, cy - r * 0.22, r * 0.85, 0, Math.PI * 2);
      ctx.arc(cx + r * 1.65, cy + r * 0.05, r * 0.75, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rolling hills + meadow
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.ellipse(width * 0.28, height * 0.84, width * 0.42, height * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.ellipse(width * 0.78, height * 0.86, width * 0.44, height * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(0, height * 0.81, width, height * 0.19);
    ctx.restore();
    return;
  }

  if (backgroundId === 'night') {
    const night = ctx.createLinearGradient(0, 0, 0, height);
    night.addColorStop(0, '#070919');
    night.addColorStop(1, '#181c3a');
    ctx.fillStyle = night;
    ctx.fillRect(0, 0, width, height);

    // Twinkling stars
    for (let i = 0; i < 24; i++) {
      const sx = hash01(i * 5 + 2) * width;
      const sy = hash01(i * 9 + 4) * height * 0.62;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.2 + i));
      ctx.fillStyle = `rgba(248, 250, 252, ${tw.toFixed(2)})`;
      ctx.fillRect(sx, sy, 2.5, 2.5);
    }

    // Distant silhouette buildings
    const count = 9;
    const bw = width / count;
    for (let i = 0; i < count; i++) {
      const bh = height * (0.16 + hash01(i + 20) * 0.22);
      const bx = i * bw;
      const by = height * 0.82 - bh;
      ctx.fillStyle = '#0d1024';
      ctx.fillRect(bx, by, bw + 1, bh);
      // Warm lit pixel windows
      for (let wy = by + 12; wy < height * 0.78; wy += 18) {
        for (let wx = bx + 8; wx < bx + bw - 10; wx += 14) {
          if (hash01(wx * 3 + wy * 7) > 0.45) {
            ctx.fillStyle = 'rgba(253, 224, 71, 0.55)';
            ctx.fillRect(wx, wy, 6, 8);
          }
        }
      }
    }
    ctx.fillStyle = '#070812';
    ctx.fillRect(0, height * 0.82, width, height * 0.18);
    ctx.restore();
    return;
  }

  if (backgroundId === 'cyber') {
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#120526');
    sky.addColorStop(0.62, '#2d0c4e');
    sky.addColorStop(1, '#090314');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Neon horizon line & perspective grid
    const horizon = height * 0.68;
    ctx.strokeStyle = 'rgba(236, 72, 153, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    ctx.lineTo(width, horizon);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 1.2;
    for (let i = -6; i <= 6; i++) {
      ctx.beginPath();
      ctx.moveTo(width * 0.5 + i * width * 0.03, horizon);
      ctx.lineTo(width * 0.5 + i * width * 0.18, height);
      ctx.stroke();
    }
    const scroll = (t * 0.7) % 1;
    for (let r = 0; r < 6; r++) {
      const f = Math.pow((r + scroll) / 6, 1.8);
      const y = horizon + f * (height - horizon);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (backgroundId === 'stage') {
    const wall = ctx.createLinearGradient(0, 0, 0, height);
    wall.addColorStop(0, '#27121b');
    wall.addColorStop(1, '#14090e');
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, width, height);

    // Overhead warm spotlight cone
    ctx.fillStyle = 'rgba(254, 240, 138, 0.11)';
    ctx.beginPath();
    ctx.moveTo(width * 0.42, 0);
    ctx.lineTo(width * 0.58, 0);
    ctx.lineTo(width * 0.85, height * 0.84);
    ctx.lineTo(width * 0.15, height * 0.84);
    ctx.closePath();
    ctx.fill();

    // Wooden floor
    ctx.fillStyle = '#3b1f14';
    ctx.fillRect(0, height * 0.8, width, height * 0.2);
    ctx.fillStyle = 'rgba(255, 224, 178, 0.12)';
    ctx.fillRect(0, height * 0.8, width, 3);
    ctx.restore();
    return;
  }

  if (backgroundId === 'shoe-shop') {
    // Pastel cozy fairytale boutique wallpaper
    const wall = ctx.createLinearGradient(0, 0, 0, height);
    wall.addColorStop(0, '#fff1f5');
    wall.addColorStop(0.75, '#ffe4e6');
    wall.addColorStop(1, '#f5d0c5');
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, width, height);

    // Soft striped boutique awning across top
    const stripeCount = 12;
    const stripeW = width / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(244, 114, 182, 0.28)' : 'rgba(255, 255, 255, 0.72)';
      ctx.fillRect(i * stripeW, 0, stripeW + 1, height * 0.11);
      ctx.beginPath();
      ctx.arc((i + 0.5) * stripeW, height * 0.11, stripeW * 0.5, 0, Math.PI);
      ctx.fill();
    }

    // Center tall boutique storefront glass door frame
    const doorW = Math.min(width * 0.24, 190);
    const doorH = height * 0.54;
    const doorX = (width - doorW) * 0.5;
    const doorY = height * 0.24;
    ctx.fillStyle = '#9a5b38';
    ctx.fillRect(doorX - 8, doorY - 8, doorW + 16, doorH + 8);
    ctx.fillStyle = 'rgba(186, 230, 253, 0.65)';
    ctx.fillRect(doorX, doorY, doorW, doorH);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.rect(doorX + 6, doorY + 6, doorW - 12, doorH * 0.48);
    ctx.stroke();

    // Side wooden shoe display shelves (left and right)
    const shelfColors = ['#ec4899', '#38bdf8', '#fbbf24', '#a855f7', '#fb7185', '#34d399'];
    for (const side of [0, 1]) {
      const sx = side === 0 ? width * 0.04 : width * 0.74;
      const sw = width * 0.22;
      for (let row = 0; row < 2; row++) {
        const sy = height * (0.34 + row * 0.2);
        // Wooden shelf plank
        ctx.fillStyle = '#8b5e3c';
        ctx.fillRect(sx, sy, sw, 8);
        // 3 stacked miniature shoes / boxes on shelf
        for (let col = 0; col < 3; col++) {
          const bx = sx + (col + 0.16) * (sw / 3);
          const colHex = shelfColors[(row * 3 + col + side * 2) % shelfColors.length];
          ctx.fillStyle = colHex;
          ctx.beginPath();
          ctx.roundRect(bx, sy - 20, sw * 0.22, 18, 5);
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.fillRect(bx + 3, sy - 6, sw * 0.18, 3);
        }
      }
    }

    // Polished warm boutique parquet floor + central velvet carpet
    ctx.fillStyle = '#d49a6a';
    ctx.fillRect(0, height * 0.78, width, height * 0.22);
    ctx.fillStyle = 'rgba(120, 53, 15, 0.14)';
    for (let x = 0; x < width; x += 48) {
      ctx.fillRect(x, height * 0.78, 2, height * 0.22);
    }
    ctx.fillStyle = 'rgba(236, 72, 153, 0.22)';
    ctx.beginPath();
    ctx.ellipse(width * 0.5, height * 0.89, width * 0.28, height * 0.06, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (backgroundId === 'podcast-matrix') {
    // Late-night loft & AI broadcast studio: cool cyan/indigo AI zone (left) vs warm tungsten human zone (right)
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#070b17');
    bg.addColorStop(0.5, '#101526');
    bg.addColorStop(1, '#1c1621');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Left volumetric cyan/violet AI halo behind Nova
    const aiGlow = ctx.createRadialGradient(
      width * 0.24,
      height * 0.38,
      width * 0.02,
      width * 0.24,
      height * 0.38,
      width * 0.38
    );
    aiGlow.addColorStop(0, 'rgba(56, 189, 248, 0.20)');
    aiGlow.addColorStop(0.55, 'rgba(99, 102, 241, 0.08)');
    aiGlow.addColorStop(1, 'rgba(7, 11, 23, 0)');
    ctx.fillStyle = aiGlow;
    ctx.fillRect(0, 0, width, height);

    // Right warm tungsten desk-lamp pool behind the humans
    const warmGlow = ctx.createRadialGradient(
      width * 0.76,
      height * 0.36,
      width * 0.02,
      width * 0.76,
      height * 0.42,
      width * 0.36
    );
    warmGlow.addColorStop(0, 'rgba(245, 158, 11, 0.18)');
    warmGlow.addColorStop(0.6, 'rgba(217, 119, 87, 0.06)');
    warmGlow.addColorStop(1, 'rgba(28, 22, 33, 0)');
    ctx.fillStyle = warmGlow;
    ctx.fillRect(0, 0, width, height);

    // Large night apartment window looking out onto distant city skyline lights
    const winX = width * 0.56;
    const winY = height * 0.10;
    const winW = width * 0.36;
    const winH = height * 0.46;
    ctx.fillStyle = '#090e1c';
    ctx.fillRect(winX, winY, winW, winH);
    // City skyline silhouettes + warm apartment windows
    for (let b = 0; b < 7; b++) {
      const bx = winX + (b / 7) * winW + 4;
      const bw = winW / 8;
      const bh = winH * (0.32 + hash01(b + 5) * 0.45);
      ctx.fillStyle = '#11182b';
      ctx.fillRect(bx, winY + winH - bh, bw, bh);
      for (let wy = 0; wy < 4; wy++) {
        if (hash01(b * 7 + wy) > 0.42) {
          ctx.fillStyle = wy % 2 === 0 ? 'rgba(253, 224, 71, 0.38)' : 'rgba(125, 211, 252, 0.28)';
          ctx.fillRect(bx + bw * 0.22, winY + winH - bh + 8 + wy * 12, bw * 0.45, 4);
        }
      }
    }
    // Window mullions (using rect + stroke for mock Canvas compatibility)
    ctx.strokeStyle = '#262f45';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.rect(winX, winY, winW, winH);
    ctx.moveTo(winX + winW * 0.5, winY);
    ctx.lineTo(winX + winW * 0.5, winY + winH);
    ctx.moveTo(winX, winY + winH * 0.52);
    ctx.lineTo(winX + winW, winY + winH * 0.52);
    ctx.stroke();

    // Subtle Matrix vertical code fractures on the AI left wall
    for (let c = 0; c < 9; c++) {
      const mx = width * (0.04 + c * 0.048);
      const slide = ((t * (28 + c * 5) + c * 47) % (height * 0.72));
      ctx.fillStyle = c % 3 === 0 ? 'rgba(52, 211, 153, 0.16)' : 'rgba(56, 189, 248, 0.12)';
      ctx.fillRect(mx, slide, 2, height * 0.11);
    }

    // Studio acoustic slats + glowing "ON AIR • NOVA CTRL" broadcast sign
    const signX = width * 0.06;
    const signY = height * 0.09;
    const signW = Math.max(120, width * 0.22);
    const signH = Math.max(26, height * 0.062);
    ctx.fillStyle = 'rgba(12, 17, 34, 0.92)';
    ctx.beginPath();
    ctx.roundRect(signX, signY, signW, signH, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(signX, signY, signW, signH, 6);
    ctx.stroke();
    ctx.fillStyle = Math.sin(t * 4) > -0.3 ? '#ef4444' : '#7f1d1d';
    ctx.beginPath();
    ctx.arc(signX + signH * 0.48, signY + signH * 0.5, Math.max(4, signH * 0.16), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `800 ${Math.max(10, Math.round(signH * 0.38))}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('NOVA • ON AIR', signX + signH * 0.85, signY + signH * 0.52);

    // Grounded dark walnut studio floor + subtle cyan/amber rim reflection line
    ctx.fillStyle = '#0d101a';
    ctx.fillRect(0, height * 0.79, width, height * 0.21);
    const rim = ctx.createLinearGradient(0, 0, width, 0);
    rim.addColorStop(0, 'rgba(56, 189, 248, 0.45)');
    rim.addColorStop(0.5, 'rgba(148, 163, 184, 0.2)');
    rim.addColorStop(1, 'rgba(245, 158, 11, 0.42)');
    ctx.fillStyle = rim;
    ctx.fillRect(0, height * 0.79, width, 2.5);
    ctx.restore();
  }
}

/** The aspect ratio the decors are designed for (the 16:9 landscape format). */
export const DECOR_ASPECT = 16 / 9;

/**
 * The box a decor is drawn in so it covers a `width` x `height` frame without distortion:
 * at least the frame, at the decor's own aspect, centred (`x`, `y` are zero or negative).
 */
export function decorCoverBox(width, height, aspect = DECOR_ASPECT) {
  const w = Math.max(width, height * aspect);
  const h = Math.max(height, width / aspect);
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

/**
 * Draws the backdrop for a frame of any format by cropping it, never stretching it: the decor is
 * drawn in its 16:9 cover box and the frame keeps its centre. A 9:16 short shows the middle of
 * the scene with the floor at the same height, instead of hills and windows squeezed sideways.
 */
export function drawSceneBackgroundCropped(ctx, backgroundId = 'transparent', t = 0, width = 680, height = 680) {
  if (!backgroundId || backgroundId === 'transparent') return;
  const box = decorCoverBox(width, height);
  ctx.save();
  ctx.translate(box.x, box.y);
  drawSceneBackground(ctx, backgroundId, t, box.w, box.h);
  ctx.restore();
}

/**
 * Draws an animated background FX clip (rain, sun, explosion bomb, fire, lightning, snow, matrix, sparkles).
 * `layer` is 'back' (rendered before actors) or 'front' (rendered in front of actors).
 */
export function drawSceneFxClip(ctx, fxClip, layer = 'front', width = 680, height = 680) {
  const { fx, localT, duration } = fxClip;
  const p = duration > 0 ? clamp(localT / duration, 0, 1) : 0;

  ctx.save();

  if (fx === 'sun' && layer === 'back') {
    const cx = width * 0.86;
    const cy = height * 0.14;
    const rays = 12;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(localT * 0.45);
    for (let i = 0; i < rays; i++) {
      ctx.rotate((Math.PI * 2) / rays);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.22)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-width * 0.04, width * 0.45);
      ctx.lineTo(width * 0.04, width * 0.45);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, width * 0.075, 0, Math.PI * 2);
    ctx.fillStyle = '#fde047';
    ctx.fill();
    ctx.restore();
    return;
  }

  if (fx === 'rain') {
    if (layer === 'back') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.strokeStyle = 'rgba(147, 197, 253, 0.65)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 36; i++) {
        const rx = ((hash01(i * 13) + localT * (0.28 + (i % 3) * 0.05)) % 1.1 - 0.05) * width;
        const ry = ((hash01(i * 17) + localT * (1.25 + (i % 4) * 0.18)) % 1.15 - 0.1) * height;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 8, ry + 22);
        ctx.stroke();
      }
      // Puddle splash rings on ground
      ctx.strokeStyle = 'rgba(191, 219, 254, 0.45)';
      for (let i = 0; i < 6; i++) {
        const sp = (localT * 1.4 + hash01(i + 40)) % 1;
        const sx = (0.15 + hash01(i + 50) * 0.7) * width;
        const sy = (0.82 + hash01(i + 60) * 0.12) * height;
        ctx.globalAlpha = 1 - sp;
        ctx.beginPath();
        ctx.ellipse(sx, sy, 6 + sp * 18, 2 + sp * 5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  if (fx === 'lightning') {
    const flash = p >= 0.14 && p <= 0.44 ? Math.max(0, 1 - Math.abs(p - 0.25) * 6.5) : 0;
    if (flash > 0.02) {
      if (layer === 'back') {
        ctx.fillStyle = `rgba(224, 242, 254, ${(flash * 0.55).toFixed(2)})`;
        ctx.fillRect(0, 0, width, height);
      } else {
        ctx.strokeStyle = '#ffffff';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 16;
        ctx.lineWidth = Math.max(4, width * 0.012);
        ctx.globalAlpha = flash;
        ctx.beginPath();
        ctx.moveTo(width * 0.66, 0);
        ctx.lineTo(width * 0.56, height * 0.26);
        ctx.lineTo(width * 0.64, height * 0.29);
        ctx.lineTo(width * 0.49, height * 0.58);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  if (fx === 'explosion') {
    const bx = width * 0.5;
    const by = height * 0.62;
    // Phase 1 (0..0.34): cartoon bomb drops with sizzling fuse spark
    if (p < 0.35 && layer === 'front') {
      const drop = clamp(p / 0.18, 0, 1);
      const y = height * 0.15 + drop * (by - height * 0.15);
      const r = width * 0.055;
      // Bomb body
      ctx.fillStyle = '#1e1b2e';
      ctx.strokeStyle = '#090712';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(bx, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Shine & fuse
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.arc(bx - r * 0.32, y - r * 0.3, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(bx + r * 0.3, y - r * 0.85);
      ctx.quadraticCurveTo(bx + r * 0.9, y - r * 1.45, bx + r * 0.65, y - r * 1.6);
      ctx.stroke();
      // Sparking fuse star
      const sparkScale = 0.7 + 0.5 * Math.sin(localT * 42);
      ctx.fillStyle = localT * 20 % 2 > 1 ? '#fde047' : '#fb7185';
      ctx.beginPath();
      ctx.arc(bx + r * 0.65, y - r * 1.6, r * 0.26 * sparkScale, 0, Math.PI * 2);
      ctx.fill();
    } else if (p >= 0.35 && layer === 'front') {
      // Phase 2 (0.35..1.0): BOOM starburst, shockwave ring & smoke puffs
      const bp = (p - 0.35) / 0.65;
      const alpha = 1 - Math.pow(bp, 1.7);
      const ringR = width * (0.08 + bp * 0.52);

      // Flash tint
      if (bp < 0.25) {
        ctx.fillStyle = `rgba(255, 240, 180, ${(0.65 * (1 - bp / 0.25)).toFixed(2)})`;
        ctx.fillRect(0, 0, width, height);
      }

      // Shockwave ring
      ctx.globalAlpha = alpha * 0.8;
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = Math.max(3, (1 - bp) * 14);
      ctx.beginPath();
      ctx.arc(bx, by, ringR, 0, Math.PI * 2);
      ctx.stroke();

      // Comic jagged fireball
      if (bp < 0.7) {
        const spikes = 14;
        const innerR = width * (0.07 + bp * 0.2);
        const outerR = width * (0.14 + bp * 0.34);
        ctx.fillStyle = bp < 0.28 ? '#fde047' : '#f97316';
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i++) {
          const rad = i % 2 === 0 ? outerR : innerR;
          const a = (i / (spikes * 2)) * Math.PI * 2 + bp * 0.5;
          const px = bx + Math.cos(a) * rad;
          const py = by + Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }

      // Smoke clouds + debris particles
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + hash01(i) * 0.4;
        const dist = width * (0.06 + bp * (0.28 + hash01(i + 5) * 0.16));
        const px = bx + Math.cos(a) * dist;
        const py = by + Math.sin(a) * dist - bp * height * 0.08;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(100, 116, 139, 0.72)' : 'rgba(251, 146, 60, 0.85)';
        ctx.beginPath();
        ctx.arc(px, py, width * (0.03 + bp * 0.035) * (1 - bp * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  if (fx === 'fire' && layer === 'front') {
    for (let i = 0; i < 14; i++) {
      const x = (i / 13) * width;
      const h = height * (0.08 + 0.09 * Math.abs(Math.sin(localT * 7.5 + i * 1.4)));
      const w = width * 0.08;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(249, 115, 22, 0.72)' : 'rgba(250, 204, 21, 0.78)';
      ctx.beginPath();
      ctx.moveTo(x - w / 2, height);
      ctx.quadraticCurveTo(x, height - h * 1.4, x + w / 2, height);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (fx === 'snow' && layer === 'front') {
    ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
    for (let i = 0; i < 28; i++) {
      const sx = ((hash01(i * 7) * width + Math.sin(localT * 1.5 + i) * 18 + width) % width);
      const sy = ((hash01(i * 11) + localT * (0.14 + (i % 3) * 0.04)) % 1.08) * height;
      const r = 2 + (i % 3) * 1.4;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (fx === 'sparkles' && layer === 'front') {
    for (let i = 0; i < 16; i++) {
      const sx = (0.08 + hash01(i * 19) * 0.84) * width;
      const sy = (0.08 + ((hash01(i * 23) - localT * 0.12 + 2) % 1) * 0.82) * height;
      const pulse = Math.max(0, Math.sin(localT * 5 + i * 1.3));
      const r = width * 0.022 * pulse;
      if (r < 1) continue;
      ctx.fillStyle = i % 2 === 0 ? '#fde047' : '#e879f9';
      ctx.beginPath();
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx + r * 0.3, sy - r * 0.3);
      ctx.lineTo(sx + r, sy);
      ctx.lineTo(sx + r * 0.3, sy + r * 0.3);
      ctx.lineTo(sx, sy + r);
      ctx.lineTo(sx - r * 0.3, sy + r * 0.3);
      ctx.lineTo(sx - r, sy);
      ctx.lineTo(sx - r * 0.3, sy - r * 0.3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (fx === 'matrix' && layer === 'back') {
    ctx.fillStyle = 'rgba(2, 16, 10, 0.72)';
    ctx.fillRect(0, 0, width, height);
    ctx.font = `700 ${Math.max(11, Math.round(width * 0.022))}px "Cascadia Code", Consolas, monospace`;
    const glyphs = ['0', '1', '█', '▓', '$', '{', '}', '>'];
    for (let c = 0; c < 18; c++) {
      const x = (c / 18) * width + width * 0.02;
      const drop = ((hash01(c * 31) + localT * (0.28 + (c % 4) * 0.08)) % 1.2) * height;
      for (let row = 0; row < 5; row++) {
        const y = drop - row * 18;
        if (y < 0 || y > height) continue;
        ctx.fillStyle = row === 0 ? '#bbf7d0' : `rgba(52, 211, 153, ${(0.85 - row * 0.16).toFixed(2)})`;
        ctx.fillText(glyphs[(c + row + Math.floor(localT * 6)) % glyphs.length], x, y);
      }
    }
  }

  if (fx === 'rust') {
    const unit = Math.min(width, height);
    if (layer === 'back') {
      const glow = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        unit * 0.04,
        width * 0.5,
        height * 0.45,
        Math.max(width, height) * 0.65
      );
      glow.addColorStop(0, 'rgba(234, 88, 12, 0.42)');
      glow.addColorStop(0.6, 'rgba(124, 45, 18, 0.34)');
      glow.addColorStop(1, 'rgba(24, 10, 4, 0.16)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      drawCogwheel(ctx, width * 0.24, height * 0.36, unit * 0.16, 12, localT * 1.4, 'rgba(249, 115, 22, 0.52)', '#431407', 3);
      drawCogwheel(ctx, width * 0.42, height * 0.24, unit * 0.11, 9, -localT * 1.85, 'rgba(251, 146, 60, 0.48)', '#431407', 2.5);
      drawCogwheel(ctx, width * 0.78, height * 0.4, unit * 0.18, 14, -localT * 1.2, 'rgba(234, 88, 12, 0.5)', '#431407', 3);
      drawCogwheel(ctx, width * 0.63, height * 0.25, unit * 0.1, 8, localT * 2.1, 'rgba(253, 186, 116, 0.42)', '#431407', 2.5);

      ctx.font = `700 ${Math.max(10, Math.round(unit * 0.022))}px "Cascadia Code", Consolas, monospace`;
      ctx.fillStyle = 'rgba(255, 237, 213, 0.45)';
      const lines = [
        'cargo build --release · N-API',
        'vector_topk.node · ZERO-COPY',
        '4 THREADS · TOP-K · TURBO',
      ];
      for (let i = 0; i < lines.length; i++) {
        const y = height * (0.14 + i * 0.065);
        const shift = ((localT * 55 + i * 140) % (width + 260)) - 220;
        ctx.fillText(lines[i], shift, y);
      }
    } else {
      for (let i = 0; i < 12; i++) {
        const sx = (i % 2 === 0 ? 0.04 + hash01(i * 7) * 0.2 : 0.76 + hash01(i * 11) * 0.2) * width;
        const sy = (1 - ((localT * 0.42 + hash01(i * 13)) % 1)) * height;
        ctx.fillStyle = i % 2 === 0 ? '#fdba74' : '#fde047';
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(2, unit * 0.006), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}
