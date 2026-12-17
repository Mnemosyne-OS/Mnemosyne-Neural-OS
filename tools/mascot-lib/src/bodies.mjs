/**
 * Six distinct kawaii tech/AI mascot body rigs.
 * Each body returns precise anchor coordinates for the face, arms, props, and ground shadow.
 *
 * @module mascot-lib/bodies
 */

function drawGroundShadow(g, cx, y, rx = 56) {
  g.ellipse(cx, y, rx, 11, 0, { fill: 'rgba(18, 12, 34, 0.22)' });
}

function drawFeet(g, cx, y, color, ink, gap = 22) {
  g.ellipse(cx - gap, y, 16, 10, 0, { fill: color, stroke: ink, strokeWidth: 4.2 });
  g.ellipse(cx + gap, y, 16, 10, 0, { fill: color, stroke: ink, strokeWidth: 4.2 });
}

/**
 * 1. Bip-01: Chibi mini-robot with bobble antenna and curved OLED screen face.
 */
function drawBip(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;
  const wobble = Math.sin(pose.time * 5) * 6;
  const bobbleColor =
    pose.expression === 'panicked' || pose.expression === 'angry'
      ? '#FF2E54'
      : pose.expression === 'happy' || pose.expression === 'proud'
        ? '#2EE59D'
        : colors.accent;

  // Antenna behind head
  g.path(
    [
      ['M', cx, 112],
      ['Q', cx + wobble * 0.5, 86, cx + wobble, 68],
    ],
    { stroke: ink, strokeWidth: 5 }
  );
  g.circle(cx + wobble, 64, 12, { fill: bobbleColor, stroke: ink, strokeWidth: 4 });
  g.circle(cx + wobble - 3, 60, 4, { fill: '#FFFFFF', opacity: 0.85 });

  // Stubby robot feet
  drawFeet(g, cx, 322, colors.secondary, ink, 22);

  // Cute round torso
  g.roundRect(cx - 42, 250, 84, 66, 26, { fill: colors.secondary, stroke: ink, strokeWidth: 4.5 });
  // Chest power badge
  g.roundRect(cx - 22, 270, 44, 24, 10, { fill: colors.visor, stroke: ink, strokeWidth: 3 });
  g.circle(cx - 8, 282, 4, { fill: colors.screenGlow });
  g.roundRect(cx + 2, 279, 14, 6, 3, { fill: colors.accent });

  // Head ear-caps
  g.roundRect(cx - 94, 164, 20, 40, 10, { fill: colors.secondary, stroke: ink, strokeWidth: 4.2 });
  g.roundRect(cx + 74, 164, 20, 40, 10, { fill: colors.secondary, stroke: ink, strokeWidth: 4.2 });

  // Big plush squircle head
  g.roundRect(cx - 82, 108, 164, 150, 52, { fill: colors.primary, stroke: ink, strokeWidth: 4.8 });
  // Gloss highlight on top-left
  g.ellipse(cx - 38, 125, 28, 9, -0.25, { fill: theme.highlight });

  // Curved OLED visor
  g.roundRect(cx - 64, 134, 128, 96, 34, { fill: colors.visor, stroke: ink, strokeWidth: 4 });

  return {
    faceX: cx,
    faceY: 184,
    faceScale: 1.0,
    isScreen: true,
    leftShoulder: { x: cx - 42, y: 274 },
    rightShoulder: { x: cx + 42, y: 274 },
    headTop: { x: cx, y: 98 },
    groundY: 334,
    handColor: colors.primary,
    strokeW: 4.2,
  };
}

/**
 * 2. Némo: Chubby glowing Mnemosyne brain-orb spirit with floating ∞ lemniscate halo.
 */
function drawMnemo(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;
  const haloFloat = Math.sin(pose.time * 3.2) * 5;

  // Floating lemniscate halo above head
  g.push({ tx: cx, ty: 78 + haloFloat });
  g.path(
    [
      ['M', 0, 0],
      ['C', -12, -16, -34, -14, -34, 0],
      ['C', -34, 14, -12, 16, 0, 0],
      ['C', 12, -16, 34, -14, 34, 0],
      ['C', 34, 14, 12, 16, 0, 0],
    ],
    { stroke: ink, strokeWidth: 11 }
  );
  g.path(
    [
      ['M', 0, 0],
      ['C', -12, -16, -34, -14, -34, 0],
      ['C', -34, 14, -12, 16, 0, 0],
      ['C', 12, -16, 34, -14, 34, 0],
      ['C', 34, 14, 12, 16, 0, 0],
    ],
    { stroke: colors.accent, strokeWidth: 5.5 }
  );
  g.pop();

  drawFeet(g, cx, 322, colors.secondary, ink, 22);

  // Cute round brain-cloud silhouette (plump lobes)
  g.path(
    [
      ['M', cx, 114],
      ['C', cx + 48, 108, cx + 88, 134, cx + 86, 178],
      ['C', cx + 98, 214, cx + 78, 268, cx + 46, 294],
      ['C', cx + 22, 312, cx - 22, 312, cx - 46, 294],
      ['C', cx - 78, 268, cx - 98, 214, cx - 86, 178],
      ['C', cx - 88, 134, cx - 48, 108, cx, 114],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.8 }
  );

  // Cute soft cerebral lobe lines & inner plush glow + synaptic nodes
  g.ellipse(cx, 212, 64, 62, 0, { fill: colors.inner, opacity: 0.45 });
  g.path([['M', cx, 114], ['Q', cx - 4, 134, cx + 4, 142]], { stroke: colors.secondary, strokeWidth: 4 });
  g.path([['M', cx - 48, 132], ['Q', cx - 34, 144, cx - 38, 156]], { stroke: colors.secondary, strokeWidth: 3.5 });
  g.path([['M', cx + 48, 132], ['Q', cx + 34, 144, cx + 38, 156]], { stroke: colors.secondary, strokeWidth: 3.5 });
  g.circle(cx - 38, 156, 4.2, { fill: colors.accent });
  g.circle(cx + 38, 156, 4.2, { fill: colors.accent });
  g.ellipse(cx - 38, 136, 22, 10, -0.45, { fill: theme.highlight });

  return {
    faceX: cx,
    faceY: 206,
    faceScale: 1.04,
    isScreen: false,
    leftShoulder: { x: cx - 64, y: 246 },
    rightShoulder: { x: cx + 64, y: 246 },
    headTop: { x: cx, y: 102 },
    groundY: 334,
    handColor: colors.primary,
    strokeW: 4.2,
  };
}

/**
 * 3. Glitchou: Funny round kawaii bug/monster with crooked feelers, tiny wings, and spotted belly.
 */
function drawBogue(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;
  const flap = Math.sin(pose.time * 18) * 6;

  // Tiny buzzing beetle wings behind
  g.ellipse(cx - 72, 198 + flap * 0.5, 28, 16, -0.5, { fill: '#E0F2FE', stroke: ink, strokeWidth: 3.8, opacity: 0.9 });
  g.ellipse(cx + 72, 198 - flap * 0.5, 28, 16, 0.5, { fill: '#E0F2FE', stroke: ink, strokeWidth: 3.8, opacity: 0.9 });

  // Crooked cute feelers
  g.path([['M', cx - 26, 126], ['Q', cx - 42, 86, cx - 54, 78]], { stroke: ink, strokeWidth: 4.5 });
  g.circle(cx - 54, 78, 8, { fill: colors.accent, stroke: ink, strokeWidth: 3.5 });
  g.path([['M', cx + 26, 126], ['Q', cx + 42, 92, cx + 52, 82]], { stroke: ink, strokeWidth: 4.5 });
  g.circle(cx + 52, 82, 8, { fill: colors.accent, stroke: ink, strokeWidth: 3.5 });

  // Four little bug feet
  drawFeet(g, cx, 320, colors.secondary, ink, 26);

  // Chubby pear-shaped bug body
  g.ellipse(cx, 224, 78, 88, 0, { fill: colors.primary, stroke: ink, strokeWidth: 4.8 });
  // Cream belly patch
  g.ellipse(cx, 258, 48, 42, 0, { fill: colors.belly, stroke: ink, strokeWidth: 3.5 });
  // Cute back spots
  g.circle(cx - 50, 174, 9, { fill: colors.secondary });
  g.circle(cx + 52, 182, 7, { fill: colors.secondary });
  g.ellipse(cx - 32, 152, 22, 10, -0.45, { fill: theme.highlight });

  return {
    faceX: cx,
    faceY: 192,
    faceScale: 1.0,
    isScreen: false,
    leftShoulder: { x: cx - 64, y: 242 },
    rightShoulder: { x: cx + 64, y: 242 },
    headTop: { x: cx, y: 122 },
    groundY: 332,
    handColor: colors.primary,
    strokeW: 4.2,
  };
}

/**
 * 4. Post-It: Living sticky note / memory card with folded corner and cute bookmark ribbon.
 */
function drawMemo(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;

  drawFeet(g, cx, 322, colors.accent, ink, 24);

  // Paper body with cut top-right corner for dog-ear fold
  const x0 = cx - 76;
  const x1 = cx + 76;
  const y0 = 114;
  const y1 = 298;
  const fold = 34;

  g.path(
    [
      ['M', x0 + 18, y0],
      ['L', x1 - fold, y0],
      ['L', x1, y0 + fold],
      ['L', x1, y1 - 18],
      ['Q', x1, y1, x1 - 18, y1],
      ['L', x0 + 18, y1],
      ['Q', x0, y1, x0, y1 - 18],
      ['L', x0, y0 + 18],
      ['Q', x0, y0, x0 + 18, y0],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.8 }
  );

  // Subtle ruled paper lines
  g.line(x0 + 20, 260, x1 - 22, 260, { stroke: colors.line, strokeWidth: 3 });
  g.line(x0 + 20, 276, x1 - 38, 276, { stroke: colors.line, strokeWidth: 3 });

  // Dog-ear folded corner
  g.path(
    [
      ['M', x1 - fold, y0],
      ['L', x1 - fold, y0 + fold - 6],
      ['Q', x1 - fold, y0 + fold, x1 - fold + 6, y0 + fold],
      ['L', x1, y0 + fold],
      ['Z'],
    ],
    { fill: colors.secondary, stroke: ink, strokeWidth: 4 }
  );

  // Little colorful paperclip / ribbon on top-left
  g.roundRect(x0 + 20, y0 - 14, 16, 30, 8, { fill: colors.accent, stroke: ink, strokeWidth: 3.5 });

  return {
    faceX: cx,
    faceY: 198,
    faceScale: 1.0,
    isScreen: false,
    leftShoulder: { x: x0, y: 244 },
    rightShoulder: { x: x1, y: 244 },
    headTop: { x: cx, y: 108 },
    groundY: 334,
    handColor: colors.primary,
    strokeW: 4.2,
  };
}

/**
 * 5. Cumulus: Fluffy dramatic cloud mascot (turns stormy when angry/panicked!).
 */
function drawNuage(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;
  const isStormy = pose.expression === 'angry' || pose.expression === 'panicked' || pose.expression === 'crying';
  const fill = isStormy ? colors.storm : colors.primary;

  drawFeet(g, cx, 316, colors.secondary, ink, 22);

  // Fluffy multi-lobe cloud silhouette
  g.path(
    [
      ['M', cx - 72, 264],
      ['C', cx - 104, 264, cx - 112, 212, cx - 80, 194],
      ['C', cx - 86, 152, cx - 44, 130, cx - 18, 142],
      ['C', cx - 4, 108, cx + 52, 114, cx + 56, 152],
      ['C', cx + 96, 154, cx + 108, 206, cx + 82, 232],
      ['C', cx + 92, 258, cx + 64, 268, cx + 44, 264],
      ['Z'],
    ],
    { fill, stroke: ink, strokeWidth: 4.8 }
  );

  // Inner fluffy bottom shade & top highlight
  g.ellipse(cx - 24, 140, 20, 9, -0.35, { fill: theme.highlight });
  if (isStormy) {
    // Little crackling lightning bolt underneath when stormy!
    g.path(
      [
        ['M', cx - 4, 268],
        ['L', cx - 14, 292],
        ['L', cx - 2, 292],
        ['L', cx - 10, 314],
        ['L', cx + 14, 286],
        ['L', cx + 2, 286],
        ['Z'],
      ],
      { fill: colors.accent, stroke: ink, strokeWidth: 3 }
    );
  }

  return {
    faceX: cx,
    faceY: 204,
    faceScale: 1.0,
    isScreen: false,
    leftShoulder: { x: cx - 74, y: 236 },
    rightShoulder: { x: cx + 74, y: 236 },
    headTop: { x: cx + 12, y: 112 },
    groundY: 328,
    handColor: fill,
    strokeW: 4.2,
  };
}

/**
 * 6. Neko-Dev: Chunky chibi dev cat in a hoodie with terminal `>_` belly badge and swaying tail.
 */
function drawNeko(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;
  const tailWag = Math.sin(pose.time * 4.5) * 14;

  // Curvy wagging cat tail behind
  g.path(
    [
      ['M', cx - 42, 282],
      ['Q', cx - 104, 276 + tailWag, cx - 94, 224 + tailWag * 0.6],
    ],
    { stroke: ink, strokeWidth: 19 }
  );
  g.path(
    [
      ['M', cx - 42, 282],
      ['Q', cx - 104, 276 + tailWag, cx - 94, 224 + tailWag * 0.6],
    ],
    { stroke: colors.secondary, strokeWidth: 10.5 }
  );

  drawFeet(g, cx, 322, colors.primary, ink, 22);

  // Cute hoodie torso
  g.roundRect(cx - 46, 242, 92, 74, 30, { fill: colors.hoodie, stroke: ink, strokeWidth: 4.5 });
  // Terminal prompt `>_` badge on hoodie
  g.text('>_', cx, 284, { fontSize: 22, fontWeight: 900, fill: colors.accent, fontFamily: 'Consolas, monospace' });

  // Pointy cat ears
  g.path(
    [
      ['M', cx - 68, 152],
      ['L', cx - 76, 94],
      ['L', cx - 24, 124],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.5 }
  );
  g.path([['M', cx - 61, 140], ['L', cx - 66, 108], ['L', cx - 35, 125], ['Z']], { fill: colors.earInner });

  g.path(
    [
      ['M', cx + 68, 152],
      ['L', cx + 76, 94],
      ['L', cx + 24, 124],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.5 }
  );
  g.path([['M', cx + 61, 140], ['L', cx + 66, 108], ['L', cx + 35, 125], ['Z']], { fill: colors.earInner });

  // Chubby cat head
  g.ellipse(cx, 184, 80, 68, 0, { fill: colors.primary, stroke: ink, strokeWidth: 4.8 });
  // Cute forehead tabby stripes
  g.line(cx, 119, cx, 134, { stroke: colors.secondary, strokeWidth: 5 });
  g.line(cx - 14, 122, cx - 11, 135, { stroke: colors.secondary, strokeWidth: 4.5 });
  g.line(cx + 14, 122, cx + 11, 135, { stroke: colors.secondary, strokeWidth: 4.5 });
  // Whiskers
  g.line(cx - 64, 186, cx - 84, 182, { stroke: ink, strokeWidth: 3 });
  g.line(cx - 64, 198, cx - 84, 202, { stroke: ink, strokeWidth: 3 });
  g.line(cx + 64, 186, cx + 84, 182, { stroke: ink, strokeWidth: 3 });
  g.line(cx + 64, 198, cx + 84, 202, { stroke: ink, strokeWidth: 3 });

  return {
    faceX: cx,
    faceY: 188,
    faceScale: 1.0,
    isScreen: false,
    leftShoulder: { x: cx - 44, y: 264 },
    rightShoulder: { x: cx + 44, y: 264 },
    headTop: { x: cx, y: 102 },
    groundY: 334,
    handColor: colors.primary,
    strokeW: 4.2,
  };
}

/**
 * 7. Mochi: Squishy kawaii slime-blob with top sprout/drop highlight and chubby cheeks.
 */
function drawMochi(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;
  const wobble = Math.sin(pose.time * 4) * 4;

  // Cute squishy base shadow/feet-nubs
  g.ellipse(cx - 26, 316, 15, 9, 0, { fill: colors.secondary, stroke: ink, strokeWidth: 4 });
  g.ellipse(cx + 26, 316, 15, 9, 0, { fill: colors.secondary, stroke: ink, strokeWidth: 4 });

  // Plump teardrop mochi body
  g.path(
    [
      ['M', cx, 112],
      ['C', cx + 36, 112, cx + 88, 166, cx + 90, 232],
      ['C', cx + 92, 294, cx + 52, 312, cx, 312],
      ['C', cx - 52, 312, cx - 92, 294, cx - 90, 232],
      ['C', cx - 88, 166, cx - 36, 112, cx, 112],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.8 }
  );

  // Cute droplet tip / mini sprout curl on top
  g.path(
    [
      ['M', cx, 114],
      ['Q', cx - 10 + wobble, 86, cx + 10 + wobble, 82],
      ['Q', cx + 24 + wobble, 98, cx + 4, 114],
    ],
    { fill: colors.secondary, stroke: ink, strokeWidth: 4 }
  );

  // Inner plush highlight & jelly gloss
  g.ellipse(cx, 250, 56, 42, 0, { fill: colors.inner, opacity: 0.65 });
  g.ellipse(cx - 38, 166, 18, 9, -0.55, { fill: theme.highlight });
  g.circle(cx - 22, 146, 5, { fill: theme.highlight });

  return {
    faceX: cx,
    faceY: 214,
    faceScale: 1.05,
    isScreen: false,
    leftShoulder: { x: cx - 72, y: 248 },
    rightShoulder: { x: cx + 72, y: 248 },
    headTop: { x: cx, y: 102 },
    groundY: 332,
    handColor: colors.primary,
    strokeW: 4.2,
  };
}

/**
 * 8. Boo-Byte: Floating kawaii ghost with scalloped skirt, little wisp curl, and floating trail.
 */
function drawBoo(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;
  const hover = Math.sin(pose.time * 3.5) * 7;
  const sway = Math.cos(pose.time * 2.8) * 5;

  g.push({ tx: 0, ty: hover - 6 });

  // Little floating spark wisp beside head
  g.circle(cx - 76 + sway, 134, 7, { fill: colors.accent, stroke: ink, strokeWidth: 3 });
  g.circle(cx + 80 - sway, 152, 5, { fill: colors.accent, stroke: ink, strokeWidth: 2.5 });

  // Classic ghost sheet with scalloped hem
  g.path(
    [
      ['M', cx, 108],
      ['C', cx + 62, 108, cx + 82, 162, cx + 80, 224],
      ['L', cx + 82, 294],
      ['Q', cx + 62, 314, cx + 42, 294],
      ['Q', cx + 20, 316, cx, 294],
      ['Q', cx - 20, 316, cx - 42, 294],
      ['Q', cx - 62, 314, cx - 82, 294],
      ['L', cx - 80, 224],
      ['C', cx - 82, 162, cx - 62, 108, cx, 108],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.8 }
  );

  // Soft lower shade + top hair-curl
  g.ellipse(cx, 266, 54, 22, 0, { fill: colors.inner, opacity: 0.7 });
  g.ellipse(cx - 34, 140, 20, 9, -0.45, { fill: theme.highlight });

  g.pop();

  return {
    faceX: cx,
    faceY: 194 + hover - 6,
    faceScale: 1.02,
    isScreen: false,
    leftShoulder: { x: cx - 68, y: 232 + hover - 6 },
    rightShoulder: { x: cx + 68, y: 232 + hover - 6 },
    headTop: { x: cx, y: 98 + hover - 6 },
    groundY: 334,
    handColor: colors.primary,
    strokeW: 4.2,
  };
}

/**
 * 9. Rexou: Round chibi T-Rex with back spikes, big chubby tail, and tiny shoulders.
 */
function drawRex(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;
  const wag = Math.sin(pose.time * 4.2) * 8;

  // Chubby dino tail behind left
  g.path(
    [
      ['M', cx - 44, 268],
      ['Q', cx - 108, 286 + wag, cx - 102, 242 + wag * 0.5],
      ['Q', cx - 78, 250, cx - 44, 240],
      ['Z'],
    ],
    { fill: colors.secondary, stroke: ink, strokeWidth: 4.4 }
  );

  // Back dorsal spikes on upper left head
  for (const [sx, sy, r] of [[cx - 58, 128, -0.8], [cx - 72, 158, -1.15], [cx - 74, 192, -1.45]]) {
    g.push({ tx: sx, ty: sy, rot: r });
    g.path([['M', -11, 8], ['L', 0, -14], ['L', 11, 8], ['Z']], {
      fill: colors.spike,
      stroke: ink,
      strokeWidth: 3.8,
    });
    g.pop();
  }

  drawFeet(g, cx, 320, colors.secondary, ink, 24);

  // Plump pear-shaped dino body/head
  g.path(
    [
      ['M', cx, 108],
      ['C', cx + 66, 108, cx + 82, 154, cx + 78, 206],
      ['C', cx + 82, 266, cx + 56, 308, cx, 308],
      ['C', cx - 56, 308, cx - 78, 266, cx - 72, 206],
      ['C', cx - 74, 154, cx - 56, 108, cx, 108],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.8 }
  );

  // Yellow cream belly stripes
  g.ellipse(cx + 4, 260, 44, 38, 0, { fill: colors.belly, stroke: ink, strokeWidth: 3.5 });
  g.line(cx - 26, 252, cx + 34, 252, { stroke: colors.secondary, strokeWidth: 3, opacity: 0.45 });
  g.line(cx - 24, 270, cx + 32, 270, { stroke: colors.secondary, strokeWidth: 3, opacity: 0.45 });
  g.ellipse(cx - 24, 134, 22, 9, -0.35, { fill: theme.highlight });

  return {
    faceX: cx + 6,
    faceY: 182,
    faceScale: 1.0,
    isScreen: false,
    leftShoulder: { x: cx - 54, y: 244 },
    rightShoulder: { x: cx + 58, y: 244 },
    headTop: { x: cx + 6, y: 98 },
    groundY: 332,
    handColor: colors.primary,
    strokeW: 4.2,
  };
}

/**
 * 10. Kero: Round zen frog with big eye bumps and a cute leaf hat on top.
 */
function drawKero(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;

  drawFeet(g, cx, 316, colors.secondary, ink, 28);

  // Wide squishy frog body
  g.ellipse(cx, 232, 88, 76, 0, { fill: colors.primary, stroke: ink, strokeWidth: 4.8 });

  // Top frog eye-mounds (give iconic frog silhouette!)
  g.circle(cx - 38, 152, 28, { fill: colors.primary, stroke: ink, strokeWidth: 4.6 });
  g.circle(cx + 38, 152, 28, { fill: colors.primary, stroke: ink, strokeWidth: 4.6 });
  // Smooth blend over inner eye-mound seam
  g.ellipse(cx, 212, 74, 58, 0, { fill: colors.primary });

  // Cream frog belly
  g.ellipse(cx, 258, 56, 38, 0, { fill: colors.belly, stroke: ink, strokeWidth: 3.5 });

  // Cute leaf perched between the eyes
  g.path([['M', cx, 146], ['Q', cx - 2, 126, cx + 8, 118]], { stroke: ink, strokeWidth: 4 });
  g.path(
    [
      ['M', cx + 4, 124],
      ['Q', cx + 32, 102, cx + 46, 120],
      ['Q', cx + 26, 142, cx + 4, 124],
      ['Z'],
    ],
    { fill: colors.leaf, stroke: ink, strokeWidth: 3.8 }
  );

  return {
    faceX: cx,
    faceY: 186,
    faceScale: 1.04,
    isScreen: false,
    leftShoulder: { x: cx - 72, y: 244 },
    rightShoulder: { x: cx + 72, y: 244 },
    headTop: { x: cx, y: 112 },
    groundY: 328,
    handColor: colors.primary,
    strokeW: 4.2,
  };
}

function drawBodyStar(g, cx, cy, outerR, innerR, points, fill, stroke = null, strokeWidth = 0) {
  const cmds = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    cmds.push([i === 0 ? 'M' : 'L', cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  cmds.push(['Z']);
  g.path(cmds, { fill, stroke, strokeWidth });
}

/**
 * 11. Merlinou: Clumsy fairytale wizard with starry pointed hat, robe, and snowy beard.
 */
function drawWizard(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;
  const sway = Math.sin(pose.time * 3.6) * 5;

  // Pointed wizard slippers
  drawFeet(g, cx, 322, colors.secondary, ink, 22);

  // Swirling wizard robe cone
  g.path(
    [
      ['M', cx - 44, 214],
      ['L', cx + 44, 214],
      ['C', cx + 62, 250, cx + 74, 286, cx + 68, 314],
      ['Q', cx, 324, cx - 68, 314],
      ['C', cx - 74, 286, cx - 62, 250, cx - 44, 214],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.6 }
  );

  // Robe scarf panel + belt buckle
  g.path(
    [
      ['M', cx - 18, 224],
      ['L', cx + 18, 224],
      ['L', cx + 26, 316],
      ['L', cx - 26, 316],
      ['Z'],
    ],
    { fill: colors.secondary, stroke: ink, strokeWidth: 3.4 }
  );
  drawBodyStar(g, cx - 36, 276, 9, 4, 5, colors.accent, ink, 2);
  drawBodyStar(g, cx + 38, 290, 7, 3.2, 5, colors.accent, ink, 1.8);

  // Warm chibi face oval (stays clear for brows, eyes, cheeks, mouth)
  g.ellipse(cx, 178, 56, 46, 0, { fill: colors.belly, stroke: ink, strokeWidth: 4.6 });

  // Fluffy cloud wizard beard framing below the mouth line (y >= 200)
  g.path(
    [
      ['M', cx - 46, 188],
      ['Q', cx - 22, 204, cx, 200],
      ['Q', cx + 22, 204, cx + 46, 188],
      ['C', cx + 60, 214, cx + 52, 248, cx + 28, 266],
      ['Q', cx + 12, 282, cx, 276],
      ['Q', cx - 12, 282, cx - 28, 266],
      ['C', cx - 52, 248, cx - 60, 214, cx - 46, 188],
      ['Z'],
    ],
    { fill: colors.inner, stroke: ink, strokeWidth: 4.4 }
  );
  g.ellipse(cx - 18, 228, 12, 6, -0.2, { fill: theme.highlight });

  // Hat brim + curved starry wizard cone
  g.ellipse(cx, 138, 76, 15, 0, { fill: colors.secondary, stroke: ink, strokeWidth: 4.6 });
  g.path(
    [
      ['M', cx - 48, 136],
      ['Q', cx - 32, 92, cx + 6 + sway, 54],
      ['Q', cx + 38, 74, cx + 48, 136],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.6 }
  );
  // Golden hat band + front star
  g.path(
    [
      ['M', cx - 44, 128],
      ['Q', cx, 136, cx + 44, 128],
      ['L', cx + 46, 137],
      ['Q', cx, 145, cx - 46, 137],
      ['Z'],
    ],
    { fill: colors.accent, stroke: ink, strokeWidth: 3 }
  );
  drawBodyStar(g, cx + 2 + sway * 0.4, 96, 11, 5, 5, colors.accent, ink, 2.4);

  return {
    faceX: cx,
    faceY: 176,
    faceScale: 0.84,
    isScreen: false,
    leftShoulder: { x: cx - 50, y: 242 },
    rightShoulder: { x: cx + 50, y: 242 },
    headTop: { x: cx + sway * 0.4, y: 54 },
    groundY: 332,
    handColor: colors.belly,
    strokeW: 4.2,
  };
}

/**
 * 12. Pyro: Chubby little comic dragon with flapping wings, horns, and flame-tipped tail.
 */
function drawDragon(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;
  const wag = Math.sin(pose.time * 5.2) * 10;
  const flap = Math.sin(pose.time * 7.5) * 0.16;

  // Bat-like comic dragon wings behind torso
  for (const side of [-1, 1]) {
    g.push({ tx: cx + side * 48, ty: 212, rot: side * (-0.18 + flap) });
    g.path(
      [
        ['M', 0, 0],
        ['Q', side * 46, -42, side * 66, -12],
        ['Q', side * 48, 10, side * 44, 24],
        ['Q', side * 24, 18, side * 16, 30],
        ['Q', side * 6, 18, 0, 22],
        ['Z'],
      ],
      { fill: colors.inner, stroke: ink, strokeWidth: 4 }
    );
    g.pop();
  }

  // Long curvy dragon tail + spark spade
  g.path(
    [
      ['M', cx - 44, 266],
      ['Q', cx - 108, 286 + wag, cx - 104, 232 + wag * 0.6],
      ['Q', cx - 76, 248, cx - 44, 242],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.4 }
  );
  drawBodyStar(g, cx - 104, 228 + wag * 0.6, 14, 7, 4, colors.accent, ink, 2.8);

  // Cute curved top dragon horns
  for (const side of [-1, 1]) {
    g.path(
      [
        ['M', cx + side * 26, 118],
        ['Q', cx + side * 46, 92, cx + side * 38, 76],
        ['Q', cx + side * 16, 94, cx + side * 14, 120],
        ['Z'],
      ],
      { fill: colors.accent, stroke: ink, strokeWidth: 3.8 }
    );
  }

  // Dorsal tail-crown ridges
  for (const [sx, sy, r] of [[cx - 60, 144, -0.9], [cx - 72, 178, -1.25]]) {
    g.push({ tx: sx, ty: sy, rot: r });
    g.path([['M', -10, 7], ['L', 0, -13], ['L', 10, 7], ['Z']], {
      fill: colors.inner,
      stroke: ink,
      strokeWidth: 3.4,
    });
    g.pop();
  }

  drawFeet(g, cx, 320, colors.secondary, ink, 24);

  // Plump chibi dragon body/head
  g.path(
    [
      ['M', cx, 112],
      ['C', cx + 64, 112, cx + 80, 156, cx + 76, 208],
      ['C', cx + 80, 266, cx + 54, 308, cx, 308],
      ['C', cx - 54, 308, cx - 78, 266, cx - 72, 208],
      ['C', cx - 76, 156, cx - 56, 112, cx, 112],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.8 }
  );

  // Cream ribbed dragon belly
  g.ellipse(cx + 2, 262, 46, 36, 0, { fill: colors.belly, stroke: ink, strokeWidth: 3.5 });
  g.line(cx - 28, 254, cx + 32, 254, { stroke: colors.secondary, strokeWidth: 3, opacity: 0.4 });
  g.line(cx - 24, 272, cx + 28, 272, { stroke: colors.secondary, strokeWidth: 3, opacity: 0.4 });
  g.ellipse(cx - 24, 138, 20, 8, -0.3, { fill: theme.highlight });

  return {
    faceX: cx + 2,
    faceY: 184,
    faceScale: 1.0,
    isScreen: false,
    leftShoulder: { x: cx - 54, y: 244 },
    rightShoulder: { x: cx + 56, y: 244 },
    headTop: { x: cx, y: 80 },
    groundY: 332,
    handColor: colors.primary,
    strokeW: 4.2,
  };
}

/**
 * 13. Princesse Lola: Expressive fairytale princess with sparkling tiara and flared gown.
 */
function drawPrincess(g, pose, themeData) {
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const cx = 200;
  const bob = Math.sin(pose.time * 4.5) * 3;

  // Flowing back hair waves behind head/dress
  g.path(
    [
      ['M', cx - 58, 148],
      ['C', cx - 80, 186, cx - 78, 244, cx - 58, 268],
      ['Q', cx - 36, 260, cx - 32, 224],
      ['Z'],
    ],
    { fill: colors.fold, stroke: ink, strokeWidth: 4.2 }
  );
  g.path(
    [
      ['M', cx + 58, 148],
      ['C', cx + 80, 186, cx + 78, 244, cx + 58, 268],
      ['Q', cx + 36, 260, cx + 32, 224],
      ['Z'],
    ],
    { fill: colors.fold, stroke: ink, strokeWidth: 4.2 }
  );

  // Cute Mary-Jane shoes under hem
  drawFeet(g, cx, 324, colors.secondary, ink, 20);

  // Flared storybook ballgown skirt + fitted bodice
  g.path(
    [
      ['M', cx - 34, 212],
      ['L', cx + 34, 212],
      ['C', cx + 54, 250, cx + 80, 286, cx + 76, 314],
      ['Q', cx + 38, 324, cx, 318],
      ['Q', cx - 38, 324, cx - 76, 314],
      ['C', cx - 80, 286, cx - 54, 250, cx - 34, 212],
      ['Z'],
    ],
    { fill: colors.primary, stroke: ink, strokeWidth: 4.6 }
  );
  // White lacy neckline collar + waist ribbon bow
  g.ellipse(cx, 218, 28, 10, 0, { fill: colors.inner, stroke: ink, strokeWidth: 3 });
  g.roundRect(cx - 34, 240, 68, 11, 5, { fill: colors.secondary, stroke: ink, strokeWidth: 3 });
  g.circle(cx, 246, 6, { fill: colors.accent, stroke: ink, strokeWidth: 2.5 });
  // Puff shoulder sleeves
  g.circle(cx - 42, 224, 15, { fill: colors.secondary, stroke: ink, strokeWidth: 3.8 });
  g.circle(cx + 42, 224, 15, { fill: colors.secondary, stroke: ink, strokeWidth: 3.8 });

  // Chibi princess head
  g.ellipse(cx, 166, 56, 48, 0, { fill: colors.belly, stroke: ink, strokeWidth: 4.6 });

  // Smooth parted bangs above brow zone (y <= 146)
  g.path(
    [
      ['M', cx - 54, 156],
      ['C', cx - 56, 118, cx - 22, 110, cx, 116],
      ['C', cx + 22, 110, cx + 56, 118, cx + 54, 156],
      ['Q', cx + 28, 134, cx + 4, 144],
      ['Q', cx - 28, 134, cx - 54, 156],
      ['Z'],
    ],
    { fill: colors.fold, stroke: ink, strokeWidth: 4.2 }
  );

  // Sparkling golden tiara crown perched on top
  g.path(
    [
      ['M', cx - 26, 114 + bob * 0.4],
      ['L', cx - 32, 88 + bob * 0.4],
      ['L', cx - 12, 100 + bob * 0.4],
      ['L', cx, 80 + bob * 0.4],
      ['L', cx + 12, 100 + bob * 0.4],
      ['L', cx + 32, 88 + bob * 0.4],
      ['L', cx + 26, 114 + bob * 0.4],
      ['Z'],
    ],
    { fill: colors.accent, stroke: ink, strokeWidth: 3.8 }
  );
  g.circle(cx, 101 + bob * 0.4, 5, { fill: '#FF3B6B', stroke: ink, strokeWidth: 2 });

  return {
    faceX: cx,
    faceY: 170,
    faceScale: 0.9,
    isScreen: false,
    leftShoulder: { x: cx - 50, y: 230 },
    rightShoulder: { x: cx + 50, y: 230 },
    headTop: { x: cx, y: 80 + bob * 0.4 },
    groundY: 334,
    handColor: colors.belly,
    strokeW: 4.2,
  };
}

const BODY_DRAWERS = {
  bip: drawBip,
  mnemo: drawMnemo,
  bogue: drawBogue,
  memo: drawMemo,
  nuage: drawNuage,
  neko: drawNeko,
  mochi: drawMochi,
  boo: drawBoo,
  rex: drawRex,
  kero: drawKero,
  wizard: drawWizard,
  dragon: drawDragon,
  princess: drawPrincess,
};

export function drawMascotBody(g, pose, themeData) {
  const drawer = BODY_DRAWERS[pose.mascot] ?? drawBip;
  return drawer(g, pose, themeData);
}
