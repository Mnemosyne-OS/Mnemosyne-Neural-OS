# MnemoMascots (`tools/mascot-lib`)

Bibliothèque de **mascottes kawaii vectorielles et animées** (Canvas 2D + SVG) conçue pour illustrer des vidéos YouTube, Shorts, présentations et scènes `scene-yt.js` de Mnemosyne OS.

## Casting (14 mascottes en 2 univers)

### Univers Terminal CLI Block (gros blocs pixel, zéro kawaii)
| ID | Nom | Rôle |
|---|---|---|
| `krab` | **Krabo** | Crabe terminal en blocs sarcelle : carapace en dôme, yeux sur pédoncules, pinces ouvertes, 6 pattes qui trottinent |
| `octo` | **Octo-Sh** | Poulpe terminal en blocs avec tentacules animés |
| `daemon` | **Rooty** | Diablotin système UNIX en blocs avec cornes et queue pixelisée |
| `bitbot` | **Term-0** | Moniteur CLI vivant avec visière phosphore |

### Univers Kawaii Chibi
| ID | Nom | Rôle |
|---|---|---|
| `bip` | **Bip-01** | Mini-robot chibi avec antenne ressort et visière OLED |
| `mnemo` | **Némo** | Orbe-cerveau kawaii avec halo lemniscate `∞` flottant |
| `bogue` | **Glitchou** | Petit bug rigolo avec antennes tordues et ailes |
| `memo` | **Post-It** | Note / fiche vivante avec coin plié et trombone |
| `nuage` | **Cumulus** | Nuage Cloud (passe en mode orage + éclair quand il s'énerve !) |
| `neko` | **Neko-Dev** | Chat développeur en hoodie avec badge terminal `>_` |
| `mochi` | **Mochi** | Blob squishy gélatineux ultra expressif |
| `boo` | **Boo-Byte** | Petit fantôme kawaii du code legacy et des bugs cachés |
| `rex` | **Rexou** | Mini T-Rex chibi aux bras minuscules (roi de la galère comique) |
| `kero` | **Kero** | Grenouille zen ronde avec petite feuille sur la tête |

## 7 Styles visuels, 16 Expressions & 14 Accessoires / Gags

- **Styles visuels (`--style`) :** `cartoon` (Chibi Sticker), `cli-block` (Blocs Terminal `█`), `flat` (Flat Motion, aplats sans contour), `plush` (Pastel Doux), `sketch` (Croquis Feutre), `pixel` (Pixel Art 16-bit), `manga` (Encre Manga N&B + Accent)
- **Expressions :** `happy`, `excited`, `shocked`, `panicked`, `confused`, `smug`, `deadpan`, `crying`, `eureka`, `sleepy`, `angry`, `love`, `dizzy`, `facepalm`, `talking`, `proud`
- **Accessoires / Gags :** `none`, `point`, `sign` (texte libre sur pancarte), `bulb`, `magnifier`, `coffee`, `laptopFire`, `popcorn`, `glitch`, `moneyRain`, `mic`, `heart`, `shield`, `wrench`
- **Thèmes :** `kawaii`, `violet`, `paper`, `neon`
- **Entrées animées :** `none`, `pop`, `slideUp`, `slideLeft`, `slideRight`, `drop`

---

## 1. Ouvrir la Galerie Interactive

```bash
node tools/mascot-lib/serve.mjs
```

Ouvre `http://127.0.0.1:5395` avec :
- Aperçu animé en direct (suivi du regard à la souris, fond transparent / YouTube dark / blanc / fond vert)
- Chargeur audio `.wav` / `.mp3` pour tester la **synchro lèvres en temps réel** sur ta voix-off
- Export direct **SVG**, **PNG transparent** (512 / 1024 / 2048 px), **WebM Alpha (3s)** et copie du snippet JS
- Onglet **Planche Complète** pour voir d'un coup les 6 mascottes, 16 expressions ou 14 gags

---

## 2. Utiliser dans un render vidéo (`scene-yt.js` / Canvas 2D)

### En import ESM direct

```js
import { drawMascot, createMascotActor } from '../../../../tools/mascot-lib/src/index.mjs';

// Dessin ponctuel à l'instant t (en secondes)
drawMascot(ctx, {
  mascot: 'bip',
  expression: 'panicked',
  prop: 'laptopFire',
  theme: 'violet',
  stickerOutline: true,
  entrance: 'pop',
  x: 240,
  y: 1580,
  size: 320,
}, t);
```

### Avec une timeline complète (`createMascotActor`)

```js
const host = createMascotActor({
  mascot: 'mnemo',
  theme: 'violet',
  stickerOutline: true,
  x: 840,
  y: 1580,
  size: 300,
  flipX: true, // tourne le personnage vers le centre de l'écran
  voiceRmsAt: (t) => currentVoiceRms(t), // synchro lèvres sur la voix !
  cues: [
    { at: 0.0, until: 3.5, expression: 'talking', prop: 'mic', entrance: 'pop' },
    { at: 3.5, until: 7.0, expression: 'shocked', prop: 'laptopFire' },
    { at: 7.0, until: 11.0, expression: 'eureka', prop: 'bulb', lookX: -0.6 },
    { at: 11.0, expression: 'smug', prop: 'sign', signText: 'LOCAL' },
  ],
});

// Dans __renderAt(t) :
host.draw(ctx, t);
```

### Dans `render-yt.mjs` (`page.setContent`)

Exécuter `npm run build` (ou `node tools/mascot-lib/scripts/build-bundle.mjs`) génère `tools/mascot-lib/dist/mnemo-mascots.global.js` (un seul fichier autonome sans dépendances) qui s'injecte directement via `<script>` dans le HTML inline, exposant `window.MnemoMascots.drawMascot` et `window.MnemoMascots.createMascotActor`.

---

## 3. Export en ligne de commande (PNG, SVG, WebM Alpha, GIF & Packs)

```bash
# Un sticker PNG transparent 1024px
node tools/mascot-lib/bin/mascot-export.mjs \
  --mascot bip --expression panicked --prop laptopFire --sticker --out out/bip-fire.png

# Un clip vidéo WebM avec VRAI canal alpha (VP9 yuva420p) pour DaVinci/CapCut/Premiere
node tools/mascot-lib/bin/mascot-export.mjs \
  --mascot neko --expression smug --prop coffee --sticker --entrance pop --duration 3 --out out/neko.webm

# Un GIF transparent
node tools/mascot-lib/bin/mascot-export.mjs \
  --mascot mnemo --expression eureka --prop bulb --sticker --size 512 --out out/eureka.gif

# Générer tout le Starter Pack (6 mascottes + 12 scènes YouTube en SVG + PNG 1024px)
node tools/mascot-lib/bin/mascot-export.mjs --pack starter --out tools/mascot-lib/out/starter-pack
```
