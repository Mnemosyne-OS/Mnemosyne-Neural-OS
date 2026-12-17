/**
 * Kawaii face renderer: eyes, eyebrows, blush cheeks, mouth (with speech lip-sync),
 * and comedic manga/cartoon overlays (sweat drops, anger vein, Zzz, question mark, hearts, tears).
 *
 * @module mascot-lib/face
 */

import { clamp, TAU } from './motion.mjs';

function drawStar(g, cx, cy, outerR, innerR, points, fill, stroke, strokeWidth = 0) {
  const cmds = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    cmds.push([i === 0 ? 'M' : 'L', px, py]);
  }
  cmds.push(['Z']);
  g.path(cmds, { fill, stroke, strokeWidth });
}

function drawHeart(g, cx, cy, size, fill, stroke, strokeWidth = 2.5) {
  const s = size;
  g.path(
    [
      ['M', cx, cy + s * 0.72],
      ['C', cx - s * 1.15, cy + s * 0.05, cx - s * 1.0, cy - s * 0.85, cx, cy - s * 0.28],
      ['C', cx + s * 1.0, cy - s * 0.85, cx + s * 1.15, cy + s * 0.05, cx, cy + s * 0.72],
      ['Z'],
    ],
    { fill, stroke, strokeWidth }
  );
}

function drawSparkle(g, cx, cy, r, fill, stroke = null) {
  g.path(
    [
      ['M', cx, cy - r],
      ['Q', cx + r * 0.16, cy - r * 0.16, cx + r, cy],
      ['Q', cx + r * 0.16, cy + r * 0.16, cx, cy + r],
      ['Q', cx - r * 0.16, cy + r * 0.16, cx - r, cy],
      ['Q', cx - r * 0.16, cy - r * 0.16, cx, cy - r],
      ['Z'],
    ],
    { fill, stroke, strokeWidth: stroke ? 2 : 0 }
  );
}

function drawGlossyEye(g, cx, cy, r, lookX, lookY, eyeColor, blink, isScreen = false) {
  if (blink < 0.22) {
    g.path(
      [
        ['M', cx - r * 0.9, cy],
        ['Q', cx, cy + r * 0.35, cx + r * 0.9, cy],
      ],
      { stroke: eyeColor, strokeWidth: 4.5 }
    );
    return;
  }
  const ry = r * (0.2 + 0.8 * blink);
  if (isScreen) {
    // Glowing OLED chibi eye on robot visor
    g.ellipse(cx, cy, r * 0.92, ry * 1.06, 0, { fill: eyeColor });
    g.ellipse(cx + lookX * 3 - r * 0.26, cy + lookY * 2 - ry * 0.34, r * 0.28, ry * 0.24, -0.35, {
      fill: '#FFFFFF',
      opacity: 0.92,
    });
    g.circle(cx + lookX * 3 + r * 0.28, cy + lookY * 2 + ry * 0.28, r * 0.12, { fill: '#FFFFFF', opacity: 0.8 });
    return;
  }

  g.ellipse(cx, cy, r * 0.9, ry * 1.08, 0, { fill: eyeColor });
  // Subtle lower iris glow
  g.ellipse(cx + lookX * 2.5, cy + ry * 0.35 + lookY * 2, r * 0.56, ry * 0.36, 0, {
    fill: '#6D5BD0',
    opacity: 0.38,
  });
  // Kawaii double specular highlight
  g.ellipse(cx + lookX * 3.5 - r * 0.28, cy + lookY * 2.5 - ry * 0.34, r * 0.34, ry * 0.28, -0.3, {
    fill: '#FFFFFF',
  });
  g.circle(cx + lookX * 3.5 + r * 0.3, cy + lookY * 2.5 + ry * 0.3, r * 0.14, { fill: '#FFFFFF' });
}

function drawOneEye(g, side, cx, cy, r, pose, style) {
  const { expression, blink, lookX, lookY, time } = pose;
  const { eyeColor, accent, isScreen } = style;

  if (expression === 'happy' || expression === 'proud') {
    g.path(
      [
        ['M', cx - r * 0.9, cy + r * 0.18],
        ['Q', cx, cy - r * 0.72, cx + r * 0.9, cy + r * 0.18],
      ],
      { stroke: eyeColor, strokeWidth: 4.8 }
    );
    return;
  }

  if (expression === 'excited') {
    const pulse = 1 + Math.sin(time * 9 + side) * 0.08;
    g.ellipse(cx, cy, r * 1.02, r * 1.08, 0, { fill: eyeColor });
    drawStar(g, cx, cy, r * 0.76 * pulse, r * 0.34 * pulse, 4, accent);
    g.circle(cx - r * 0.32, cy - r * 0.36, r * 0.16, { fill: '#FFFFFF' });
    return;
  }

  if (expression === 'love') {
    const pulse = 1 + Math.sin(time * 8) * 0.09;
    drawHeart(g, cx, cy, r * 0.92 * pulse, '#FF4D79', isScreen ? null : style.ink, isScreen ? 0 : 2.5);
    g.circle(cx - r * 0.32, cy - r * 0.28, r * 0.16, { fill: '#FFFFFF', opacity: 0.9 });
    return;
  }

  if (expression === 'shocked') {
    const jit = Math.sin(time * 40 + side) * 1.1;
    g.circle(cx, cy, r * 1.18, { fill: '#FFFFFF', stroke: style.ink, strokeWidth: 3.5 });
    g.circle(cx + lookX * 3 + jit, cy + lookY * 3, r * 0.26, { fill: style.ink });
    g.circle(cx + lookX * 3 - 2, cy + lookY * 3 - 2, r * 0.09, { fill: '#FFFFFF' });
    return;
  }

  if (expression === 'panicked') {
    // Anime > < frantic squint eyes
    const s = side < 0 ? 1 : -1;
    g.path(
      [
        ['M', cx - r * 0.65 * s, cy - r * 0.5],
        ['L', cx + r * 0.55 * s, cy],
        ['L', cx - r * 0.65 * s, cy + r * 0.5],
      ],
      { stroke: eyeColor, strokeWidth: 4.8 }
    );
    return;
  }

  if (expression === 'crying') {
    // T_T vertical + horizontal comic crying bar
    g.line(cx - r * 0.82, cy - r * 0.15, cx + r * 0.82, cy - r * 0.15, { stroke: eyeColor, strokeWidth: 4.8 });
    // Anime waterfall stream
    const flow = (time * 36) % 14;
    g.path(
      [
        ['M', cx - r * 0.34, cy - r * 0.05],
        ['Q', cx + side * 6, cy + r * 1.1, cx + side * 14, cy + r * 2.1],
        ['L', cx + side * 4, cy + r * 2.1],
        ['Q', cx - r * 0.05, cy + r * 1.0, cx + r * 0.28, cy - r * 0.05],
        ['Z'],
      ],
      { fill: '#60D5FF', opacity: 0.85 }
    );
    g.circle(cx + side * (8 + flow * 0.5), cy + r * 1.5 + flow * 0.4, 3.2, { fill: '#E0F7FF' });
    return;
  }

  if (expression === 'deadpan' || expression === 'sleepy') {
    const lidY = expression === 'sleepy' ? cy + r * 0.2 : cy;
    if (expression === 'deadpan') {
      g.ellipse(cx, cy + 2, r * 0.86, r * 0.52, 0, { fill: isScreen ? eyeColor : '#FFFFFF', stroke: isScreen ? null : style.ink, strokeWidth: 3 });
      g.circle(cx + lookX * 4, cy + 3, r * 0.28, { fill: isScreen ? '#120C29' : style.ink });
      g.line(cx - r * 0.96, cy - r * 0.15, cx + r * 0.96, cy - r * 0.15, { stroke: eyeColor, strokeWidth: 4.5 });
    } else {
      g.path(
        [
          ['M', cx - r * 0.8, lidY],
          ['Q', cx, lidY + r * 0.48, cx + r * 0.8, lidY],
        ],
        { stroke: eyeColor, strokeWidth: 4.4 }
      );
    }
    return;
  }

  if (expression === 'smug') {
    g.ellipse(cx, cy + 1, r * 0.88, r * 0.62, 0, { fill: eyeColor });
    g.line(cx - r * 0.95, cy - r * 0.25, cx + r * 0.95, cy - r * 0.12, { stroke: eyeColor, strokeWidth: 4.2 });
    g.circle(cx + lookX * 3 - r * 0.24, cy - r * 0.05, r * 0.22, { fill: '#FFFFFF' });
    return;
  }

  if (expression === 'dizzy') {
    // Spinning spiral @ @ eyes
    const spin = time * 6 * (side < 0 ? 1 : -1);
    g.circle(cx, cy, r * 0.96, { fill: '#FFFFFF', stroke: style.ink, strokeWidth: 3 });
    g.push({ tx: cx, ty: cy, rot: spin });
    const cmds = [];
    for (let i = 0; i <= 26; i++) {
      const a = (i / 26) * TAU * 1.9;
      const rad = (i / 26) * r * 0.72;
      cmds.push([i === 0 ? 'M' : 'L', Math.cos(a) * rad, Math.sin(a) * rad]);
    }
    g.path(cmds, { stroke: style.ink, strokeWidth: 2.8 });
    g.pop();
    return;
  }

  if (expression === 'confused') {
    // One normal eye, one tiny skeptical eye
    const scale = side < 0 ? 1.04 : 0.74;
    drawGlossyEye(g, cx, cy, r * scale, lookX, lookY, eyeColor, blink, isScreen);
    return;
  }

  if (expression === 'angry') {
    drawGlossyEye(g, cx, cy + 2, r * 0.9, lookX, lookY, eyeColor, 1, isScreen);
    // Angled furious brow slash over eye
    g.line(cx - r * 0.95, cy - r * (side < 0 ? 0.92 : 0.45), cx + r * 0.95, cy - r * (side < 0 ? 0.45 : 0.92), {
      stroke: eyeColor,
      strokeWidth: 4.8,
    });
    return;
  }

  if (expression === 'facepalm') {
    if (side < 0) {
      g.line(cx - r * 0.75, cy, cx + r * 0.75, cy + 2, { stroke: eyeColor, strokeWidth: 4.4 });
    } else {
      g.ellipse(cx, cy + 2, r * 0.85, r * 0.48, 0, { fill: eyeColor });
      g.line(cx - r * 0.9, cy - r * 0.2, cx + r * 0.9, cy - r * 0.1, { stroke: eyeColor, strokeWidth: 4.2 });
    }
    return;
  }

  // Default: happy-open glossy eyes (talking, eureka, default)
  drawGlossyEye(g, cx, cy, r, lookX, lookY, eyeColor, blink, isScreen);
}

function drawMouth(g, mx, my, pose, style) {
  const { expression, talk, time } = pose;
  const stroke = style.eyeColor;

  if (talk > 0.08) {
    const openH = 3 + talk * 13;
    const openW = 8 + talk * 7;
    g.path(
      [
        ['M', mx - openW, my - 1],
        ['Q', mx, my - 3, mx + openW, my - 1],
        ['Q', mx + openW * 0.85, my + openH * 1.4, mx, my + openH * 1.4],
        ['Q', mx - openW * 0.85, my + openH * 1.4, mx - openW, my - 1],
        ['Z'],
      ],
      { fill: '#8B1E3F', stroke, strokeWidth: 3 }
    );
    if (openH > 6.5) {
      g.ellipse(mx, my + openH * 0.95, openW * 0.55, openH * 0.36, 0, { fill: '#FF7597' });
    }
    return;
  }

  if (expression === 'happy' || expression === 'love') {
    // Classic cute cat-ish/kawaii w-smile or wide ◡
    g.path(
      [
        ['M', mx - 11, my - 1],
        ['Q', mx - 5.5, my + 7, mx, my + 1],
        ['Q', mx + 5.5, my + 7, mx + 11, my - 1],
      ],
      { stroke, strokeWidth: 3.4 }
    );
    return;
  }

  if (expression === 'excited' || expression === 'proud' || expression === 'eureka') {
    g.path(
      [
        ['M', mx - 12, my - 2],
        ['L', mx + 12, my - 2],
        ['Q', mx + 11, my + 15, mx, my + 15],
        ['Q', mx - 11, my + 15, mx - 12, my - 2],
        ['Z'],
      ],
      { fill: '#8B1E3F', stroke, strokeWidth: 3 }
    );
    g.ellipse(mx, my + 10, 7, 3.6, 0, { fill: '#FF7597' });
    return;
  }

  if (expression === 'shocked') {
    const r = 7.5 + Math.sin(time * 28) * 0.9;
    g.ellipse(mx, my + 5, r * 0.9, r * 1.15, 0, { fill: '#8B1E3F', stroke, strokeWidth: 3.2 });
    return;
  }

  if (expression === 'panicked' || expression === 'angry') {
    // Wavy panicked mouth
    g.path(
      [
        ['M', mx - 13, my + 4],
        ['Q', mx - 6, my - 4, mx, my + 4],
        ['Q', mx + 6, my + 11, mx + 13, my + 3],
      ],
      { stroke, strokeWidth: 3.6 }
    );
    return;
  }

  if (expression === 'crying') {
    g.ellipse(mx, my + 6, 11, 8, 0, { fill: '#8B1E3F', stroke, strokeWidth: 3 });
    return;
  }

  if (expression === 'confused') {
    g.path(
      [
        ['M', mx - 8, my + 3],
        ['Q', mx - 2, my - 2, mx + 4, my + 2],
        ['Q', mx + 8, my + 4, mx + 11, my],
      ],
      { stroke, strokeWidth: 3.3 }
    );
    return;
  }

  if (expression === 'smug') {
    g.path(
      [
        ['M', mx - 9, my + 1],
        ['Q', mx + 2, my + 8, mx + 12, my - 2],
      ],
      { stroke, strokeWidth: 3.5 }
    );
    return;
  }

  if (expression === 'sleepy') {
    g.circle(mx, my + 4, 4.2, { fill: '#8B1E3F', stroke, strokeWidth: 2.5 });
    return;
  }

  if (expression === 'dizzy') {
    g.path(
      [
        ['M', mx - 10, my + 4],
        ['Q', mx - 4, my + 9, mx, my + 3],
        ['Q', mx + 4, my - 2, mx + 10, my + 4],
      ],
      { stroke, strokeWidth: 3.2 }
    );
    return;
  }

  // deadpan / facepalm / default resting mouth
  g.line(mx - 8, my + 3, mx + 8, my + 3, { stroke, strokeWidth: 3.4 });
}

/**
 * Draws the mascot's face centered at (cx, cy) scaled by `scale`.
 */
export function drawFace(g, anchor, pose, themeData) {
  const { faceX, faceY, faceScale = 1, isScreen = false } = anchor;
  const { theme, colors } = themeData;
  const eyeColor = isScreen ? colors.screenGlow : colors.eye ?? theme.ink;
  const cheekColor = colors.cheek ?? theme.blush;

  g.push({ tx: faceX, ty: faceY, sx: faceScale, sy: faceScale });

  const eyeSpacing = 28;
  const eyeR = 12.2;
  const gx = pose.lookX * 4;
  const gy = pose.lookY * 3;

  // Rosy kawaii cheeks
  g.ellipse(-eyeSpacing - 10 + gx * 0.3, 12 + gy * 0.3, 9.5, 5.2, 0, {
    fill: cheekColor,
    opacity: pose.expression === 'deadpan' ? 0.3 : 0.72,
  });
  g.ellipse(eyeSpacing + 10 + gx * 0.3, 12 + gy * 0.3, 9.5, 5.2, 0, {
    fill: cheekColor,
    opacity: pose.expression === 'deadpan' ? 0.3 : 0.72,
  });

  // Confused / worried eyebrows
  if (pose.expression === 'confused') {
    g.path([['M', -eyeSpacing - 9, -18], ['Q', -eyeSpacing, -24, -eyeSpacing + 9, -19]], {
      stroke: eyeColor,
      strokeWidth: 3.4,
    });
    g.line(eyeSpacing - 8, -14, eyeSpacing + 9, -17, { stroke: eyeColor, strokeWidth: 3.4 });
  } else if (pose.expression === 'eureka') {
    g.path([['M', -eyeSpacing - 8, -19], ['Q', -eyeSpacing, -26, -eyeSpacing + 8, -19]], {
      stroke: eyeColor,
      strokeWidth: 3.4,
    });
    g.path([['M', eyeSpacing - 8, -19], ['Q', eyeSpacing, -26, eyeSpacing + 8, -19]], {
      stroke: eyeColor,
      strokeWidth: 3.4,
    });
  }

  const eyeStyle = { eyeColor, ink: theme.ink, accent: colors.accent ?? '#FFD166', isScreen };
  drawOneEye(g, -1, -eyeSpacing + gx, -2 + gy, eyeR, pose, eyeStyle);
  drawOneEye(g, 1, eyeSpacing + gx, -2 + gy, eyeR, pose, eyeStyle);

  drawMouth(g, gx * 0.45, 11 + gy * 0.35, pose, eyeStyle);

  g.pop();
}

/**
 * Draws floating emotion comic effects around the mascot (sweat drop, ?, Zzz, anger vein, hearts, sparkles).
 */
export function drawEmotionBadges(g, anchor, pose, themeData) {
  const { headTop, faceX } = anchor;
  const { expression, time } = pose;
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const accent = colors.accent ?? '#FFD166';

  if (expression === 'panicked') {
    const dropY = headTop.y + 18 + Math.abs(Math.sin(time * 9)) * 10;
    g.path(
      [
        ['M', faceX + 64, dropY - 14],
        ['Q', faceX + 75, dropY + 2, faceX + 64, dropY + 11],
        ['Q', faceX + 53, dropY + 2, faceX + 64, dropY - 14],
        ['Z'],
      ],
      { fill: '#60D5FF', stroke: ink, strokeWidth: 3 }
    );
  } else if (expression === 'confused') {
    const floatY = headTop.y - 12 + Math.sin(time * 3.5) * 5;
    g.text('?', faceX + 58, floatY, {
      fontSize: 44,
      fontWeight: 900,
      fill: accent,
      stroke: ink,
      strokeWidth: 7,
    });
  } else if (expression === 'sleepy') {
    for (let i = 0; i < 3; i++) {
      const cycle = ((time * 0.7 + i * 0.33) % 1);
      const zx = faceX + 42 + i * 16 + Math.sin(cycle * TAU) * 4;
      const zy = headTop.y - 6 - cycle * 38;
      g.text('Z', zx, zy, {
        fontSize: 18 + i * 7,
        fontWeight: 900,
        fill: '#A5F3FC',
        stroke: ink,
        strokeWidth: 5,
        opacity: 1 - cycle * 0.75,
      });
    }
  } else if (expression === 'angry') {
    // Manga anger mark
    const ax = faceX + 52;
    const ay = headTop.y + 16;
    const pulse = 1 + Math.sin(time * 16) * 0.1;
    g.push({ tx: ax, ty: ay, sx: pulse, sy: pulse });
    g.path([['M', -12, -3], ['Q', -3, -3, -3, -12]], { stroke: '#FF2E54', strokeWidth: 4.5 });
    g.path([['M', 12, -3], ['Q', 3, -3, 3, -12]], { stroke: '#FF2E54', strokeWidth: 4.5 });
    g.path([['M', -12, 3], ['Q', -3, 3, -3, 12]], { stroke: '#FF2E54', strokeWidth: 4.5 });
    g.path([['M', 12, 3], ['Q', 3, 3, 3, 12]], { stroke: '#FF2E54', strokeWidth: 4.5 });
    g.pop();
  } else if (expression === 'love') {
    for (let i = 0; i < 2; i++) {
      const f = ((time * 0.8 + i * 0.5) % 1);
      const hx = faceX + (i === 0 ? -56 : 58);
      const hy = headTop.y + 10 - f * 34;
      drawHeart(g, hx, hy, 10 - f * 3, '#FF5D8F', ink, 2.5);
    }
  } else if (expression === 'excited' || expression === 'proud' || expression === 'eureka') {
    const s = 0.85 + Math.sin(time * 7) * 0.18;
    drawSparkle(g, faceX - 68, headTop.y + 18, 12 * s, accent, ink);
    drawSparkle(g, faceX + 70, headTop.y + 24, 10 * s, accent, ink);
  } else if (expression === 'shocked') {
    // Comic radial shock spikes on both upper sides
    for (const dir of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const ang = (dir < 0 ? -2.65 : -0.49) + (i - 1) * 0.28;
        const sx = faceX + Math.cos(ang) * 90;
        const sy = headTop.y + 42 + Math.sin(ang) * 58;
        g.line(sx, sy, sx + Math.cos(ang) * 18, sy + Math.sin(ang) * 18, { stroke: accent, strokeWidth: 4.8 });
      }
    }
  } else if (expression === 'dizzy') {
    for (let i = 0; i < 3; i++) {
      const a = time * 4 + (i * TAU) / 3;
      const ox = faceX + Math.cos(a) * 52;
      const oy = headTop.y - 6 + Math.sin(a) * 11;
      drawStar(g, ox, oy, 9, 4, 4, accent, ink, 2);
    }
  }
}
