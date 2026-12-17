// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/imageDefault.ts — how a picture asked for in words gets drawn.
 *
 * « Irina, crée une image de chat » used to go to the agent engine, which went
 * looking on the web (field 2026-11-13). A picture is the forge's job: this
 * module holds the person's default door (local, cloud or credits) and model,
 * the rule that picks what the card preselects, and the words that become the
 * prompt.
 *
 * The default is stored in localStorage AND carried by the layout file on disk
 * (`mnemo:image_default` is one of the desk prefs, doc 194): a wiped storage
 * must not bring the question back with the wrong answer preselected.
 *
 * @module lib/imageDefault
 */

/** The doors a picture can go through (the host's `ImageRoute`). */
export type ImageRouteId = 'gemini' | 'openai' | 'xai' | 'minimax' | 'qwen' | 'openrouter' | 'vertex' | 'mnemo' | 'local';

/** Every door, in the host's order (credits first). */
export const IMAGE_ROUTE_IDS: readonly ImageRouteId[] = ['mnemo', 'gemini', 'openai', 'xai', 'minimax', 'qwen', 'openrouter', 'vertex', 'local'];

/** The default the person chose: a door, and a model on it when they picked one. */
export interface ImageDefault {
  route: ImageRouteId;
  modelId?: string;
}

/** The localStorage key of the default, also carried on disk as a desk pref. */
export const IMAGE_DEFAULT_KEY = 'mnemo:image_default';
/** Fired on this window when the default changes, so every picker shows the same one. */
export const IMAGE_DEFAULT_EVENT = 'mnemo:image-default-changed';

/** Whether a value names one of the doors. */
export function isImageRoute(v: unknown): v is ImageRouteId {
  return typeof v === 'string' && (IMAGE_ROUTE_IDS as readonly string[]).includes(v);
}

/** The saved default, or null when there is none or it cannot be read (nothing preselected from a torn value). */
export function readImageDefault(): ImageDefault | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(IMAGE_DEFAULT_KEY);
  } catch (err) {
    console.warn('[image-default] unreadable, the card picks the first door:', err);
    return null;
  }
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object') return null;
    const o = v as { route?: unknown; modelId?: unknown };
    if (!isImageRoute(o.route)) return null;
    return typeof o.modelId === 'string' && o.modelId ? { route: o.route, modelId: o.modelId } : { route: o.route };
  } catch (err) {
    console.warn('[image-default] unreadable, the card picks the first door:', err);
    return null;
  }
}

/** Saves the default. Returns false when it could not be written (the caller says so). */
export function writeImageDefault(v: ImageDefault): boolean {
  try {
    window.localStorage.setItem(IMAGE_DEFAULT_KEY, JSON.stringify(v.modelId ? { route: v.route, modelId: v.modelId } : { route: v.route }));
  } catch (err) {
    console.warn('[image-default] not saved:', err);
    return false;
  }
  window.dispatchEvent(new CustomEvent(IMAGE_DEFAULT_EVENT));
  return true;
}

/** The shape of one door as `theia.imageRoutes()` returns it, narrowed to what the choice needs. */
export interface RouteRow {
  route: string;
  available: boolean;
  reason?: string;
  models: Array<{ id: string; label?: string }>;
}

/**
 * What the card preselects: the saved door and model when that door is still
 * usable and still has that model, else the saved door's first model, else the
 * first usable door. Null when no door can draw at all.
 *
 * A saved model that is gone (deleted, key removed) is never sent anyway: the
 * card would draw on a model the person did not see selected.
 */
export function pickImageChoice(rows: readonly RouteRow[], saved: ImageDefault | null): ImageDefault | null {
  const usable = rows.filter(r => r.available && isImageRoute(r.route));
  if (saved) {
    const row = usable.find(r => r.route === saved.route);
    if (row) {
      const model = row.models.find(m => m.id === saved.modelId) ?? row.models[0];
      return model ? { route: saved.route, modelId: model.id } : { route: saved.route };
    }
  }
  const first = usable[0];
  if (!first || !isImageRoute(first.route)) return null;
  return first.models[0] ? { route: first.route, modelId: first.models[0].id } : { route: first.route };
}

/** Strip accents + lowercase. */
function fold(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * The head of a request for a NEW picture, matched on the folded text from its
 * FIRST word: optional polite words, a making or drawing verb, then the image
 * noun with its article and preposition. Anchored on purpose: a word list read
 * anywhere in the sentence sent « fais une copie de mes photos » to the forge
 * and kept « dessine un paysage » (« pay… » read as a payment) away from it
 * (cold review, 2026-11-13).
 */
const POLITE = String.raw`(?:est-ce que tu peux|est-ce que tu pourrais|tu peux|tu pourrais|peux-tu|pourrais-tu|tu|vous|je voudrais|je veux|j'aimerais|j'ai besoin d'|stp|s'il te plait|can you|could you|would you|will you|please|i want|i'd like|i would like|i need|puedes|podrias|quiero|necesito|por favor|kannst du|bitte|ich mochte|ich will|voce pode|pode|quero|preciso de)`;
const CLITIC = String.raw`(?:me|m'|moi|nous|mir|uns)`;
/**
 * Verbs that draw on their own: « dessine-moi un mouton » is a picture without saying « image ».
 * Written FOLDED, like the text they are matched on: « й » loses its breve (« нарисуй » → « нарисуи »).
 */
const DRAW_VERBS = String.raw`dessine|dessines|dessiner|dessinez|peins|peindre|draw|paint|sketch|dibuja|dibujar|dibujame|pinta|pintar|pintame|zeichne|zeichnen|male|desenha|desenhe|desenhar|нарисуи|нарисуите`;
/** Verbs that make something: a picture only when the image noun comes right after them. */
const MAKE_VERBS = String.raw`cree|crees|creer|creez|fais|faire|faites|fabrique|genere|generes|generer|generez|produis|imagine|make|create|generate|render|produce|crea|crear|creame|haz|hazme|hacer|genera|generar|generame|erstelle|erzeuge|mach|mache|generiere|cria|crie|criar|faz|faca|gera|gere|gerar|создаи|сделаи|сгенерируи`;
const ARTICLE = String.raw`(?:une|un|des|la|le|les|l'|a|an|the|some|una|uno|unos|unas|el|los|las|ein|eine|einen|um|uma|umas|uns)`;
const NOUN = String.raw`(?:images?|illustrations?|photos?|dessins?|logos?|pictures?|drawings?|posters?|imagen(?:es)?|ilustracion(?:es)?|fotos?|dibujos?|bild(?:er)?|zeichnung(?:en)?|imagem|imagens|desenhos?|изображение|картинку|картинка|рисунок)`;
const PREP = String.raw`(?:de|d'|du|des|of|with|showing|avec|con|del|von|vom|mit|da|do|dos|das|с)`;
const SEP = String.raw`(?:\s+|$)`;
const HEAD_RE = new RegExp(
  // A leading vocative (« Irina, … », « ok, … ») is skipped.
  String.raw`^\s*(?:[^\s,]+,\s*)?(?:(?<polite>${POLITE})\s+)?(?:${CLITIC}\s*)?`
  + String.raw`(?:(?<verb>${DRAW_VERBS}|${MAKE_VERBS})(?:[- ]?${CLITIC})?${SEP})?`
  // The article goes only WITH the noun: « un dragon bleu » keeps its « un ».
  + String.raw`(?<noun>(?:${ARTICLE}\s*)?${NOUN}${SEP}(?:${PREP}(?:\s+|(?<=')))?)?`,
);
const DRAW_VERB_RE = new RegExp(String.raw`^(?:${DRAW_VERBS})$`);
/** English idioms on « draw » that draw nothing: « draw up a plan », « draw a conclusion ». */
const DRAW_IDIOM_RE = /^\s*(?:up|out|on|from|in|back|near|attention|conclusions?|a conclusion|lots|straws|a blank)\b/;
/** A picture the request also wants SENT or removed: that leaves the machine, it is the agent's. */
const LEAVES_RE = /\b(?:envoie\w*|envoyer|envoyez|publie|publier|publiez|partage|partager|partagez|supprim\w*|efface\w*|mail\w*|send\w*|share\w*|publish\w*|tweet\w*|delete\w*|envia\w*|publica|publicalo|publicala|comparte\w*|borra\w*|schick\w*|sende|teile|compartilh\w*)\b/;
/** Chinese has no spaces: its own head (« 画一只猫 », « 生成一张猫的图片 »). */
const ZH_DRAW_RE = /^\s*(?:请)?(?:帮我|给我|为我)?(?:画|绘制)/;
const ZH_MAKE_RE = /^\s*(?:请)?(?:帮我|给我|为我)?(?:生成|创建|做)[^，。,.]{0,12}(?:图片|图像|图|插画|照片)/;

/**
 * Whether a request is for a NEW picture, the only kind the forge card takes.
 *
 * Narrower than `classifyAssistantAction`'s 'image' (an image noun anywhere),
 * which was written to decide whether a card asks: as a router it would send
 * « cherche une photo de Paris sur le web » to the forge, where the whole
 * sentence became the prompt. Here the sentence must START as a request to
 * draw: a drawing verb, or a making verb (or a wish) followed by the image noun.
 */
export function isImageCreation(request: string): boolean {
  const s = fold(request);
  if (LEAVES_RE.test(s)) return false;
  if (ZH_DRAW_RE.test(s) || ZH_MAKE_RE.test(s)) return true;
  const m = HEAD_RE.exec(s);
  if (!m) return false;
  const verb = m.groups?.verb;
  if (m.groups?.noun) return Boolean(verb) || Boolean(m.groups?.polite);
  if (verb && DRAW_VERB_RE.test(verb)) return !DRAW_IDIOM_RE.test(s.slice(m[0].length));
  return false;
}

/**
 * The prompt the forge gets for a request said to the assistant: the subject,
 * without the request around it. « crée une image de chat » → « chat ». When
 * nothing is left (« fais une image »), the request itself is kept: an empty
 * prompt is refused by the host, a whole sentence still draws.
 */
export function imagePromptFrom(request: string): string {
  const original = request.trim();
  const folded = fold(original);
  const m = HEAD_RE.exec(folded);
  // Polite words alone are not a request around a subject: nothing is cut.
  const cut = m && (m.groups?.verb || m.groups?.noun) ? m[0].length : 0;
  // Cut on the ORIGINAL, counted in folded characters, so the subject keeps its accents.
  const rest = sliceAfterFolded(original, cut).replace(/^[\s,:;.!-]+/, '').replace(/[\s.!?]+$/, '');
  return rest.length > 0 ? rest : original;
}

/** The part of `original` after its first `foldedLen` folded characters. */
function sliceAfterFolded(original: string, foldedLen: number): string {
  let seen = 0;
  for (let i = 0; i < original.length; i++) {
    if (seen >= foldedLen) return original.slice(i);
    seen += fold(original.charAt(i)).length;
  }
  return '';
}
