/**
 * Terminal CLI Block character engine (`style: 'cli-block'`).
 * Renders minimalist Unicode-block (`█`) retro-terminal sprites with animated limbs,
 * pixel-block expressions, and pixel-block props — zero kawaii roundness.
 *
 * Grid coordinate system: 24x20 blocks inside the canonical 400x400 stage (`CELL = 15`, `OX = 20`, `OY = 45`).
 *
 * @module mascot-lib/blockEngine
 */

import { TAU } from './motion.mjs';

const CELL = 15;
const OX = 20;
const OY = 45;

/** Draw a filled block rectangle on the 24x20 grid (exact crisp pixels). */
function blk(g, col, row, w = 1, h = 1, fill, opts = {}) {
  const x = OX + col * CELL;
  const y = OY + row * CELL;
  const rw = w * CELL;
  const rh = h * CELL;
  if (opts.stroke && opts.stroke !== 'none' && opts.strokeWidth) {
    g.roundRect(x, y, rw, rh, 0, {
      fill,
      stroke: opts.stroke,
      strokeWidth: opts.strokeWidth,
      opacity: opts.opacity,
    });
  } else {
    g.roundRect(x, y, rw, rh, 0, { fill, opacity: opts.opacity });
  }
}

/** Draw an ASCII bitmap array (`#` = primary, `S` = secondary, `A` = accent, `W` = white, `D` = dark). */
function drawSpriteMap(g, startCol, startRow, rows, palette, blockStroke = null) {
  for (let r = 0; r < rows.length; r++) {
    const line = rows[r];
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch === '.' || ch === ' ') continue;
      const fill = palette[ch];
      if (!fill) continue;
      blk(g, startCol + c, startRow + r, 1, 1, fill, blockStroke || {});
    }
  }
}

const CLI_SPRITES = {
  krab: {
    // Krabo: domed shell, eyes on stalks, raised open pincers, six legs
    body: { col: 6, row: 10, w: 12, h: 5 },
    face: { leftEyeCol: 8.5, rightEyeCol: 14.5, eyeRow: 6.2, mouthRow: 12.5, centerCol: 12 },
    leftClaw: { col: 2, row: 8, w: 3, h: 3 },
    rightClaw: { col: 19, row: 8, w: 3, h: 3 },
    legs: [6.5, 8.5, 10.5, 12.5, 14.5, 16.5],
    legStartRow: 15,
    legH: 2.5,
    topRow: 5,
    shell: true,
    eyeStalks: true,
    pincers: true,
  },
  octo: {
    body: { col: 7, row: 7, w: 10, h: 7 },
    face: { leftEyeCol: 9, rightEyeCol: 14, eyeRow: 9, mouthRow: 12, centerCol: 12 },
    leftClaw: { col: 5, row: 10, w: 2, h: 2 },
    rightClaw: { col: 17, row: 10, w: 2, h: 2 },
    legs: [7, 10, 13, 16],
    legStartRow: 14,
    legH: 4,
    topRow: 7,
    tentacles: true,
  },
  daemon: {
    body: { col: 7, row: 8, w: 10, h: 7 },
    face: { leftEyeCol: 9, rightEyeCol: 14, eyeRow: 10, mouthRow: 13, centerCol: 12 },
    leftClaw: { col: 5, row: 11, w: 2, h: 2 },
    rightClaw: { col: 17, row: 11, w: 2, h: 2 },
    legs: [8, 15],
    legStartRow: 15,
    legH: 3,
    topRow: 6,
    horns: true,
    tail: true,
  },
  bitbot: {
    body: { col: 6, row: 7, w: 12, h: 8 },
    face: { leftEyeCol: 9, rightEyeCol: 14, eyeRow: 10, mouthRow: 13, centerCol: 12 },
    leftClaw: { col: 4, row: 11, w: 2, h: 2 },
    rightClaw: { col: 18, row: 11, w: 2, h: 2 },
    legs: [8, 15],
    legStartRow: 15,
    legH: 3,
    topRow: 5,
    antenna: true,
    visor: true,
  },
};

function resolveSpriteLayout(mascotId) {
  if (CLI_SPRITES[mascotId]) return CLI_SPRITES[mascotId];
  // Clean fallback block layout so all 10 existing mascots also work in cli-block mode
  const isTall = mascotId === 'memo' || mascotId === 'rex';
  const isRoundWide = mascotId === 'nuage' || mascotId === 'kero' || mascotId === 'mochi';
  const w = isRoundWide ? 12 : 10;
  const col = isRoundWide ? 6 : 7;
  const row = isTall ? 7 : 8;
  const h = isTall ? 8 : 7;
  return {
    body: { col, row, w, h },
    face: { leftEyeCol: col + 2, rightEyeCol: col + w - 3, eyeRow: row + 2, mouthRow: row + h - 2, centerCol: col + w / 2 },
    leftClaw: { col: col - 2, row: row + 3, w: 2, h: 2 },
    rightClaw: { col: col + w, row: row + 3, w: 2, h: 2 },
    legs: [col + 2, col + w - 3],
    legStartRow: row + h,
    legH: 3,
    topRow: row - 1,
    ears: mascotId === 'neko',
    antenna: mascotId === 'bip' || mascotId === 'bogue',
    halo: mascotId === 'mnemo',
    scallop: mascotId === 'boo',
  };
}

function drawBlockFace(g, layout, pose, colors, theme) {
  const { face } = layout;
  const eyeColor = layout.visor ? colors.screenGlow ?? '#7DD3FC' : colors.eye ?? '#171126';
  const { expression, blink, lookX, lookY, talk, time } = pose;
  const lx = Math.round(lookX * 0.6);
  const ly = Math.round(lookY * 0.5);

  const drawEyePair = (fn) => {
    fn(face.leftEyeCol + lx, face.eyeRow + ly, -1);
    fn(face.rightEyeCol + lx, face.eyeRow + ly, 1);
  };

  if (expression === 'happy' || expression === 'proud') {
    if (expression === 'proud') {
      // ^ ^ chevron pixel eyes
      drawEyePair((c, r) => {
        blk(g, c - 0.5, r + 1, 0.7, 0.7, eyeColor);
        blk(g, c, r, 1, 0.7, eyeColor);
        blk(g, c + 0.8, r + 1, 0.7, 0.7, eyeColor);
      });
    } else if (blink < 0.22) {
      drawEyePair((c, r) => blk(g, c, r + 1, 1, 0.5, eyeColor));
    } else {
      // Default open eyes: tall rectangular blocks
      drawEyePair((c, r) => blk(g, c, r, 1, 2, eyeColor));
    }
    if (expression === 'proud') {
      blk(g, face.centerCol - 1.5, face.mouthRow, 3, 0.8, eyeColor);
    }
  } else if (expression === 'excited') {
    drawEyePair((c, r) => {
      blk(g, c, r - 0.2, 1, 2.2, colors.accent ?? '#FFD166');
      blk(g, c - 0.6, r + 0.4, 2.2, 0.8, colors.accent ?? '#FFD166');
    });
    blk(g, face.centerCol - 1.5, face.mouthRow - 0.3, 3, 1.4, eyeColor);
  } else if (expression === 'love') {
    drawEyePair((c, r) => {
      const hc = '#FF3B6B';
      blk(g, c - 0.5, r, 0.9, 0.9, hc);
      blk(g, c + 0.6, r, 0.9, 0.9, hc);
      blk(g, c - 0.4, r + 0.7, 1.8, 0.8, hc);
      blk(g, c + 0.1, r + 1.4, 0.8, 0.6, hc);
    });
    blk(g, face.centerCol - 1, face.mouthRow, 2, 0.7, eyeColor);
  } else if (expression === 'shocked') {
    drawEyePair((c, r) => {
      blk(g, c - 0.4, r - 0.3, 1.8, 2.2, '#FFFFFF');
      blk(g, c + 0.1, r + 0.3, 0.8, 0.9, eyeColor);
    });
    blk(g, face.centerCol - 0.8, face.mouthRow - 0.4, 1.6, 1.6, eyeColor);
  } else if (expression === 'panicked') {
    drawEyePair((c, r, side) => {
      if (side < 0) {
        blk(g, c - 0.3, r, 0.9, 0.6, eyeColor);
        blk(g, c + 0.3, r + 0.6, 0.9, 0.6, eyeColor);
        blk(g, c - 0.3, r + 1.2, 0.9, 0.6, eyeColor);
      } else {
        blk(g, c + 0.3, r, 0.9, 0.6, eyeColor);
        blk(g, c - 0.3, r + 0.6, 0.9, 0.6, eyeColor);
        blk(g, c + 0.3, r + 1.2, 0.9, 0.6, eyeColor);
      }
    });
    blk(g, face.centerCol - 1.5, face.mouthRow, 1, 0.7, eyeColor);
    blk(g, face.centerCol - 0.5, face.mouthRow - 0.5, 1, 0.7, eyeColor);
    blk(g, face.centerCol + 0.5, face.mouthRow, 1, 0.7, eyeColor);
  } else if (expression === 'deadpan' || expression === 'sleepy') {
    drawEyePair((c, r) => blk(g, c - 0.3, r + 0.8, 1.6, 0.7, eyeColor));
    blk(g, face.centerCol - 1, face.mouthRow + 0.2, 2, 0.5, eyeColor);
  } else if (expression === 'smug') {
    drawEyePair((c, r) => {
      blk(g, c - 0.2, r + 0.7, 1.5, 0.5, eyeColor);
      blk(g, c + 0.1, r + 1.1, 0.9, 0.8, eyeColor);
    });
    blk(g, face.centerCol - 0.5, face.mouthRow, 2, 0.6, eyeColor);
    blk(g, face.centerCol + 1.2, face.mouthRow - 0.5, 0.8, 0.6, eyeColor);
  } else if (expression === 'angry') {
    drawEyePair((c, r, side) => {
      blk(g, c, r + 0.4, 1, 1.5, eyeColor);
      blk(g, c - (side < 0 ? 0.4 : -0.4), r - 0.4, 1.2, 0.6, eyeColor);
      blk(g, c + (side < 0 ? 0.4 : -0.4), r + 0.1, 1.0, 0.5, eyeColor);
    });
    blk(g, face.centerCol - 1.5, face.mouthRow, 3, 0.7, eyeColor);
  } else if (expression === 'crying') {
    drawEyePair((c, r) => {
      blk(g, c - 0.4, r + 0.2, 1.8, 0.6, eyeColor);
      const drop = ((time * 4) % 2) * 0.5;
      blk(g, c + 0.1, r + 0.8, 0.8, 2.2 + drop, '#60D5FF');
    });
    blk(g, face.centerCol - 0.8, face.mouthRow - 0.2, 1.6, 1.3, eyeColor);
  } else if (expression === 'dizzy') {
    const flip = Math.sin(time * 8) > 0 ? 1 : -1;
    drawEyePair((c, r) => {
      blk(g, c - 0.4, r + (flip > 0 ? 0 : 1), 0.7, 0.7, eyeColor);
      blk(g, c + 0.2, r + 0.5, 0.7, 0.7, eyeColor);
      blk(g, c + 0.7, r + (flip > 0 ? 1 : 0), 0.7, 0.7, eyeColor);
    });
    blk(g, face.centerCol - 1, face.mouthRow, 2, 0.7, eyeColor);
  } else if (expression === 'confused') {
    blk(g, face.leftEyeCol + lx, face.eyeRow + ly, 1, 2, eyeColor);
    blk(g, face.rightEyeCol + lx, face.eyeRow + ly + 0.8, 1.2, 0.9, eyeColor);
    blk(g, face.centerCol - 0.8, face.mouthRow + 0.2, 1.8, 0.6, eyeColor);
  } else if (expression === 'facepalm') {
    blk(g, face.leftEyeCol, face.eyeRow + 0.8, 1.3, 0.6, eyeColor);
    blk(g, face.rightEyeCol, face.eyeRow + 0.8, 1.3, 0.6, eyeColor);
  } else {
    // Default / eureka / talking
    if (blink < 0.22) {
      drawEyePair((c, r) => blk(g, c, r + 1, 1, 0.5, eyeColor));
    } else {
      drawEyePair((c, r) => blk(g, c, r, 1, 2, eyeColor));
    }
  }

  // Speech RMS / autoTalk animated pixel mouth
  if (talk > 0.08) {
    const mh = 0.7 + talk * 1.4;
    const mw = 1.4 + talk * 1.6;
    blk(g, face.centerCol - mw / 2, face.mouthRow - 0.4, mw, mh, '#FF4D79');
  }
}

function drawBlockBadges(g, layout, pose, colors, theme) {
  const { topRow } = layout;
  const { centerCol } = layout.face;
  const { expression, time } = pose;
  const accent = colors.accent ?? '#FFD166';

  if (expression === 'panicked') {
    const dy = Math.abs(Math.sin(time * 9)) * 0.6;
    blk(g, centerCol + 6.5, topRow + 0.5 + dy, 0.9, 1.4, '#60D5FF');
  } else if (expression === 'confused') {
    const dy = Math.sin(time * 4) * 0.3;
    drawSpriteMap(
      g,
      centerCol + 4,
      topRow - 4 + dy,
      ['.AAA.', 'A...A', '..AA.', '..A..', '.....', '..A..'],
      { A: accent }
    );
  } else if (expression === 'angry') {
    const ax = centerCol + 4.5;
    const ay = topRow - 2;
    blk(g, ax, ay, 0.7, 1.1, '#FF2E54');
    blk(g, ax + 1.3, ay, 0.7, 1.1, '#FF2E54');
    blk(g, ax - 0.5, ay + 1.3, 1.0, 0.6, '#FF2E54');
    blk(g, ax + 1.5, ay + 1.3, 1.0, 0.6, '#FF2E54');
  } else if (expression === 'sleepy') {
    const phase = (time * 0.9) % 1;
    drawSpriteMap(
      g,
      centerCol + 4,
      topRow - 3 - phase * 1.5,
      ['AAAA', '..A.', '.A..', 'AAAA'],
      { A: '#7DD3FC' }
    );
  } else if (expression === 'love') {
    const dy = Math.sin(time * 5) * 0.3;
    drawSpriteMap(
      g,
      centerCol + 4.5,
      topRow - 3 + dy,
      ['.A.A.', 'AAAAA', '.AAA.', '..A..'],
      { A: '#FF3B6B' }
    );
  } else if (expression === 'eureka' || expression === 'excited' || expression === 'proud') {
    const p = Math.sin(time * 8) > 0 ? 0 : 0.3;
    blk(g, centerCol - 6.5, topRow - 1 + p, 1, 1, accent);
    blk(g, centerCol + 5.5, topRow - 1 - p, 1, 1, accent);
  } else if (expression === 'shocked') {
    blk(g, centerCol - 6, topRow - 2, 0.8, 1.6, accent);
    blk(g, centerCol + 5.2, topRow - 2, 0.8, 1.6, accent);
  } else if (expression === 'dizzy') {
    const shift = Math.sin(time * 6) * 2;
    blk(g, centerCol - 2 + shift, topRow - 2, 1, 1, accent);
    blk(g, centerCol + 1 - shift, topRow - 2, 1, 1, accent);
  }
}

function drawBlockProps(g, layout, pose, colors, theme) {
  const { prop, time, signText, expression } = pose;
  const rx = layout.rightClaw.col + layout.rightClaw.w;
  const ry = layout.rightClaw.row;
  const lx = layout.leftClaw.col;
  const ly = layout.leftClaw.row;
  const accent = colors.accent ?? '#FFD166';
  const ink = theme.ink;

  if (prop === 'point') {
    const pulse = Math.sin(time * 8) * 0.4;
    blk(g, rx, ry, 2, 1, colors.primary);
    blk(g, rx + 2.5 + pulse, ry - 0.5, 1, 2, accent);
    blk(g, rx + 3.5 + pulse, ry, 1, 1, accent);
  } else if (prop === 'sign') {
    const sx = OX + (rx + 0.5) * CELL;
    const sy = OY + (ry - 3.5) * CELL;
    blk(g, rx + 0.2, ry - 2.2, 0.7, 3.2, '#D9A441');
    g.roundRect(sx - 44, sy - 24, 96, 46, 0, { fill: theme.signBg, stroke: theme.signBorder, strokeWidth: 4 });
    const len = signText.length;
    const fontSize = len <= 4 ? 22 : len <= 7 ? 17 : 13;
    g.text(signText || 'CLI', sx + 4, sy - 1, {
      fontSize,
      fontWeight: 900,
      fontFamily: '"Cascadia Code", "Consolas", monospace',
      fill: theme.signText,
    });
  } else if (prop === 'bulb') {
    const bx = expression === 'eureka' ? layout.face.centerCol - 1.5 : rx;
    const by = expression === 'eureka' ? layout.topRow - 4.5 : ry - 4;
    drawSpriteMap(
      g,
      bx,
      by,
      ['.YYY.', 'YYYYY', 'YYYYY', '.GGG.'],
      { Y: '#FFE066', G: '#94A3B8' }
    );
  } else if (prop === 'coffee') {
    // Solid crisp pixel mug with dark outline so it stays visible against white sticker borders
    const mx = OX + (rx + 0.3) * CELL;
    const my = OY + (ry - 0.5) * CELL;
    blk(g, rx + 1.1, ry - 1.7, 0.8, 1.0, '#94A3B8');
    blk(g, rx + 3.0, ry - 2.0, 0.8, 1.2, '#94A3B8');
    g.roundRect(mx, my, 4.2 * CELL, 3.6 * CELL, 0, { fill: '#FFFFFF', stroke: ink, strokeWidth: 3.2 });
    g.roundRect(mx + 4.2 * CELL, my + 0.7 * CELL, 0.9 * CELL, 1.8 * CELL, 0, { fill: 'none', stroke: ink, strokeWidth: 3.2 });
    blk(g, rx + 0.8, ry + 0.3, 3.0, 1.1, '#6F4E37');
  } else if (prop === 'laptopFire') {
    const fx = layout.body.col + layout.body.w - 0.5;
    const fy = layout.legStartRow + 1.2;
    const flicker = Math.sin(time * 12) > 0 ? 0 : 0.6;
    drawSpriteMap(
      g,
      fx,
      fy - 3.5,
      ['.O.O.', 'OYOYO', 'RRRRR', 'RRRRR', 'GGGGG'],
      { O: '#FF6B2B', Y: '#FFD166', R: '#FF2E54', G: '#475569' }
    );
    if (flicker > 0) blk(g, fx + 2, fy - 4.3, 1, 0.9, '#FFD166');
  } else if (prop === 'popcorn') {
    drawSpriteMap(
      g,
      lx - 3,
      ly - 1.5,
      ['.YYY.', 'YYYYY', 'RWRWR', 'RWRWR', 'RWRWR'],
      { Y: '#FEF3C7', R: '#EF4444', W: '#FFFFFF' }
    );
  } else if (prop === 'glitch') {
    const s = Math.sin(time * 30) * 0.6;
    blk(g, layout.body.col - 2 + s, layout.body.row + 1, 3, 0.7, '#00F5D4');
    blk(g, layout.body.col + layout.body.w - 1 - s, layout.body.row + 3, 3, 0.7, '#FF006E');
    blk(g, layout.body.col + 2 + s, layout.body.row + 5, 2.5, 0.6, '#FEE440');
  } else if (prop === 'moneyRain') {
    for (let i = 0; i < 4; i++) {
      const p = (time * 0.8 + i * 0.25) % 1;
      blk(g, layout.body.col - 1 + i * 3.8, 3 + p * 10, 2, 1, '#4ADE80');
    }
  } else if (prop === 'mic') {
    blk(g, rx + 0.5, ry - 2, 1.4, 2, '#64748B');
    blk(g, rx + 0.9, ry, 0.6, 2.5, '#334155');
  } else if (prop === 'heart') {
    drawSpriteMap(
      g,
      layout.face.centerCol - 2.5,
      layout.body.row + layout.body.h - 2,
      ['.R.R.', 'RRRRR', '.RRR.', '..R..'],
      { R: '#FF3B6B' }
    );
  } else if (prop === 'shield') {
    drawSpriteMap(
      g,
      lx - 3.5,
      ly - 1,
      ['SSSS', 'SWWS', 'SWWS', '.SS.'],
      { S: colors.secondary, W: '#FFFFFF' }
    );
  } else if (prop === 'magnifier') {
    blk(g, rx + 0.5, ry - 2.5, 2, 2, '#BAE6FD');
    blk(g, rx + 0.9, ry - 0.5, 0.7, 2.2, '#92400E');
  } else if (prop === 'wrench') {
    blk(g, rx + 0.3, ry - 2.5, 1.5, 1.2, '#CBD5E1');
    blk(g, rx + 0.7, ry - 1.3, 0.7, 2.8, '#CBD5E1');
  } else if (prop === 'mac') {
    const mx = OX + (rx - 0.5) * CELL;
    const my = OY + (ry + 0.2) * CELL;
    g.roundRect(mx, my - 3.6 * CELL, 5.2 * CELL, 3.6 * CELL, 0, { fill: '#CBD5E1', stroke: ink, strokeWidth: 3 });
    g.roundRect(mx + 0.4 * CELL, my - 3.2 * CELL, 4.4 * CELL, 2.8 * CELL, 0, { fill: '#0F172A' });
    blk(g, rx + 0.2, ry - 2.2, 2.2, 0.5, '#38BDF8');
    g.roundRect(mx - 0.4 * CELL, my, 6 * CELL, 0.9 * CELL, 0, { fill: '#E2E8F0', stroke: ink, strokeWidth: 2.8 });
  } else if (prop === 'pc') {
    drawSpriteMap(
      g,
      rx,
      ry - 2.2,
      ['G.BBBB', 'A.BBBB', 'G.BTTB', 'A.BBBB', 'G..GG.'],
      { G: '#334155', B: '#475569', T: '#38BDF8', A: '#A78BFA' }
    );
  } else if (prop === 'dog') {
    const wag = Math.sin(time * 12) > 0 ? 1 : 0;
    drawSpriteMap(
      g,
      lx - 5,
      layout.legStartRow - 2,
      [wag ? 'B..OO.' : '.B.OO.', '.OOOO.', '.OWWO.', '.O..O.'],
      { O: '#F59E0B', B: '#B45309', W: '#FEF3C7' }
    );
  } else if (prop === 'cat') {
    drawSpriteMap(
      g,
      rx + 0.5,
      layout.legStartRow - 2,
      ['.O..O.', '.OOOO.', 'TOWWO.', '..OO..'],
      { O: '#FB923C', W: '#FFEDD5', T: '#F97316' }
    );
  } else if (prop === 'lighter') {
    const f = Math.sin(time * 16) > 0 ? 'Y' : 'O';
    drawSpriteMap(g, rx + 0.4, ry - 3, [`.${f}.`, 'OOO', 'SSS', 'SSS'], { Y: '#FDE047', O: '#F97316', S: '#CBD5E1' });
  } else if (prop === 'pillbox') {
    drawSpriteMap(
      g,
      rx + 0.3,
      ry - 2,
      ['BBBB', 'WRRW', 'WWWW', '.RW.'],
      { B: '#3B82F6', W: '#FFFFFF', R: '#EF4444' }
    );
  } else if (prop === 'headphones') {
    const tc = layout.body.col;
    const tr = layout.body.row - 1;
    blk(g, tc + 1, tr - 0.8, layout.body.w - 2, 0.9, colors.primary ?? '#8B5CF6');
    blk(g, tc - 1.2, tr + 1.5, 1.3, 3.2, '#334155');
    blk(g, tc + layout.body.w - 0.1, tr + 1.5, 1.3, 3.2, '#334155');
  } else if (prop === 'podcastMic') {
    blk(g, rx + 0.4, ry - 2.6, 1.6, 2.2, '#1E293B');
    blk(g, rx + 0.9, ry - 0.4, 0.6, 2.6, '#475569');
    blk(g, rx + 0.9, ry - 1.2, 0.6, 0.6, '#EF4444');
  }
}

/**
 * One open pincer: an arm from the body side, a palm, and two fingers with a gap
 * between them. `side` is -1 for the left claw, 1 for the right.
 */
function drawPincer(g, col, row, side, body, colors, blockStroke) {
  const armCol = side < 0 ? col + 2 : col;
  const armTop = row + 3;
  const armBottom = body.row + 2;
  if (armBottom > armTop) blk(g, armCol, armTop, 1, armBottom - armTop, colors.secondary, blockStroke || {});
  const reach = side < 0 ? body.col - armCol - 1 : armCol - (body.col + body.w);
  if (reach > 0) blk(g, side < 0 ? armCol + 1 : body.col + body.w, armBottom - 1, reach, 1, colors.secondary, blockStroke || {});
  blk(g, col, row + 2, 3, 1, colors.primary, blockStroke || {});
  blk(g, col, row, 1, 2, colors.primary, blockStroke || {});
  blk(g, col + 2, row + 0.5, 1, 1.5, colors.primary, blockStroke || {});
}

/**
 * Draws a complete character in pure Terminal CLI Block style (`█`).
 */
export function drawCliBlockCharacter(g, pose, themeData) {
  const { theme, colors } = themeData;
  const layout = resolveSpriteLayout(pose.mascot);
  const { body, leftClaw, rightClaw, legs, legStartRow, legH } = layout;

  const scuttle = Math.sin(pose.time * 8) > 0 ? 0 : -0.6;
  const clawBob =
    pose.expression === 'excited' || pose.expression === 'proud'
      ? -2
      : pose.expression === 'panicked'
        ? Math.sin(pose.time * 28) * 0.7
        : Math.sin(pose.time * 4) * 0.35;

  const needsGridStroke = ['cartoon', 'plush', 'sketch', 'manga'].includes(pose.style);
  const blockStroke = needsGridStroke
    ? {
        stroke: pose.style === 'plush' ? '#594678' : theme.ink,
        strokeWidth: pose.style === 'cartoon' ? 3.2 : 2.2,
      }
    : null;

  // Optional top traits for terminal creatures
  if (layout.horns) {
    blk(g, body.col + 1, body.row - 2, 1.5, 2, colors.secondary, blockStroke || {});
    blk(g, body.col + body.w - 2.5, body.row - 2, 1.5, 2, colors.secondary, blockStroke || {});
  }
  if (layout.tail) {
    blk(g, body.col - 3, body.row + body.h - 2, 3, 1, colors.secondary, blockStroke || {});
    blk(g, body.col - 3, body.row + body.h - 3, 1, 1, colors.accent, blockStroke || {});
  }
  if (layout.antenna) {
    blk(g, body.col + body.w / 2 - 0.5, body.row - 2, 1, 2, colors.secondary, blockStroke || {});
    blk(g, body.col + body.w / 2 - 1, body.row - 3, 2, 1, colors.accent, blockStroke || {});
  }
  if (layout.ears) {
    blk(g, body.col + 1, body.row - 2, 2, 2, colors.primary, blockStroke || {});
    blk(g, body.col + body.w - 3, body.row - 2, 2, 2, colors.primary, blockStroke || {});
  }
  if (layout.halo) {
    blk(g, body.col + 2, body.row - 3, 6, 1, colors.accent, blockStroke || {});
  }

  // Legs scuttle in alternating pairs
  for (let i = 0; i < legs.length; i++) {
    const lift = i % 2 === 0 ? scuttle : -scuttle;
    if (layout.tentacles) {
      blk(g, legs[i], legStartRow, 1.4, legH + lift * 0.6, colors.secondary, blockStroke || {});
      blk(g, legs[i] + (i < 2 ? -0.5 : 0.5), legStartRow + legH - 1 + lift * 0.6, 1.4, 1, colors.primary, blockStroke || {});
    } else {
      blk(g, legs[i], legStartRow + Math.min(0, lift), 1, legH + lift * 0.4, colors.primary, blockStroke || {});
      // Subtle top leg joint shade
      blk(g, legs[i], legStartRow, 1, 0.7, colors.secondary);
    }
  }

  // Eye stalks rise from the shell and carry white eyeballs the face draws into
  if (layout.eyeStalks) {
    const { face } = layout;
    for (const ec of [face.leftEyeCol, face.rightEyeCol]) {
      blk(g, ec + 0.2, face.eyeRow + 2, 0.6, body.row - face.eyeRow - 2, colors.secondary, blockStroke || {});
      blk(g, ec - 0.6, face.eyeRow - 0.4, 2.2, 2.8, '#FFFFFF', blockStroke || {});
    }
  }

  // Main chunky block body
  blk(g, body.col, body.row, body.w, body.h, colors.primary, blockStroke || {});
  // Stepped dome on top of the shell, with two spots
  if (layout.shell) {
    blk(g, body.col + 2, body.row - 1, body.w - 4, 1, colors.primary, blockStroke || {});
    blk(g, body.col + 3, body.row + 0.6, 1, 1, colors.secondary, { opacity: 0.7 });
    blk(g, body.col + body.w - 4, body.row + 0.6, 1, 1, colors.secondary, { opacity: 0.7 });
  }
  // Subtle lower pixel rim for depth
  blk(g, body.col, body.row + body.h - 0.7, body.w, 0.7, colors.secondary, { opacity: 0.45 });

  // Scallop cutout effect for ghost
  if (layout.scallop) {
    blk(g, body.col + 2, body.row + body.h - 0.8, 1.5, 0.8, colors.inner);
    blk(g, body.col + body.w - 3.5, body.row + body.h - 0.8, 1.5, 0.8, colors.inner);
  }

  // Bitbot OLED screen inset
  if (layout.visor) {
    blk(g, body.col + 1.5, body.row + 1.5, body.w - 3, body.h - 3, colors.visor ?? '#130E24');
  }

  // Side claws / arms (lift right claw when laptop is burning underneath)
  const lRow = leftClaw.row + clawBob;
  const rRow =
    pose.expression === 'facepalm'
      ? layout.face.eyeRow
      : pose.prop === 'laptopFire'
        ? rightClaw.row - 2.2 - clawBob
        : rightClaw.row - clawBob;
  const rCol = pose.expression === 'facepalm' ? layout.face.rightEyeCol - 0.5 : rightClaw.col;

  if (layout.pincers) {
    drawPincer(g, leftClaw.col, lRow, -1, body, colors, blockStroke);
    drawPincer(g, rCol, rRow, 1, body, colors, blockStroke);
  } else {
    blk(g, leftClaw.col, lRow, leftClaw.w, leftClaw.h, colors.primary, blockStroke || {});
    blk(g, rCol, rRow, rightClaw.w, rightClaw.h, colors.primary, blockStroke || {});
  }

  drawBlockFace(g, layout, pose, colors, theme);
  drawBlockProps(g, layout, pose, colors, theme);
  drawBlockBadges(g, layout, pose, colors, theme);
}
