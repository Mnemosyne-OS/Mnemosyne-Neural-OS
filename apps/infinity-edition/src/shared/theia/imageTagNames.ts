// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * imageTagNames.ts — the image bank's categories, named in the reader's language.
 *
 * The bank (imageSpineBank.ts) is FRENCH on purpose and its ids are persisted
 * (DYNAMIC_IMG_THEIERE in the spine index, the assignment journal and the
 * indexer memo key), so the ids never change. Field 2026-10-21: an English
 * tester saw « theiere », « carreau de ceramique » on every pill, and the chat
 * prompt said `category "tasse"` to a model answering in English. The name is
 * translated at DISPLAY and PROMPT time, here, and nowhere else.
 *
 * 🚨 No imports: the renderer bundles this file (the selfHostedUrl lesson).
 * 🚨 A slug that is not in the table (a category the person renamed or
 *    taught) is returned unchanged: it is their word, in their language.
 * ⚠️ English names agree with categoryAliases.ts (cup → tasse, teapot →
 *    théière…): the pill and the recall matcher name a category the same way.
 */

export type TagLang = 'en' | 'fr' | 'es' | 'de' | 'pt' | 'ru' | 'zh';

type Names = Readonly<Record<TagLang, string>>;

const n = (fr: string, en: string, es: string, de: string, pt: string, ru: string, zh: string): Names =>
  ({ fr, en, es, de, pt, ru, zh });

/** Keyed by the id's slug: DYNAMIC_IMG_CARREAU_DE_CERAMIQUE → carreau_de_ceramique. */
export const IMAGE_TAG_NAMES: Readonly<Record<string, Names>> = {
  tasse: n('tasse', 'cup', 'taza', 'Tasse', 'xícara', 'чашка', '杯子'),
  theiere: n('théière', 'teapot', 'tetera', 'Teekanne', 'bule', 'чайник', '茶壶'),
  vase: n('vase', 'vase', 'jarrón', 'Vase', 'vaso decorativo', 'ваза', '花瓶'),
  bol: n('bol', 'bowl', 'cuenco', 'Schale', 'tigela', 'миска', '碗'),
  assiette: n('assiette', 'plate', 'plato', 'Teller', 'prato', 'тарелка', '盘子'),
  pichet: n('pichet', 'jug', 'jarra', 'Krug', 'jarro', 'кувшин', '水壶'),
  pot: n('pot', 'jar', 'tarro', 'Topf', 'pote', 'горшок', '罐子'),
  carreau_de_ceramique: n('carreau de céramique', 'ceramic tile', 'azulejo', 'Keramikfliese', 'azulejo', 'керамическая плитка', '瓷砖'),
  sculpture: n('sculpture', 'sculpture', 'escultura', 'Skulptur', 'escultura', 'скульптура', '雕塑'),
  bouteille: n('bouteille', 'bottle', 'botella', 'Flasche', 'garrafa', 'бутылка', '瓶子'),
  verre: n('verre', 'glass', 'vaso', 'Glas', 'copo', 'стакан', '玻璃杯'),
  plat: n('plat', 'dish', 'fuente', 'Platte', 'travessa', 'блюдо', '菜盘'),
  gateau: n('gâteau', 'cake', 'pastel', 'Kuchen', 'bolo', 'торт', '蛋糕'),
  nourriture: n('nourriture', 'food', 'comida', 'Essen', 'comida', 'еда', '食物'),
  boisson: n('boisson', 'drink', 'bebida', 'Getränk', 'bebida', 'напиток', '饮料'),
  cafe: n('café', 'coffee', 'café', 'Kaffee', 'café', 'кофе', '咖啡'),
  fleur: n('fleur', 'flower', 'flor', 'Blume', 'flor', 'цветок', '花'),
  plante: n('plante', 'plant', 'planta', 'Pflanze', 'planta', 'растение', '植物'),
  arbre: n('arbre', 'tree', 'árbol', 'Baum', 'árvore', 'дерево', '树'),
  paysage: n('paysage', 'landscape', 'paisaje', 'Landschaft', 'paisagem', 'пейзаж', '风景'),
  plage: n('plage', 'beach', 'playa', 'Strand', 'praia', 'пляж', '海滩'),
  montagne: n('montagne', 'mountain', 'montaña', 'Berg', 'montanha', 'гора', '山'),
  animal: n('animal', 'animal', 'animal', 'Tier', 'animal', 'животное', '动物'),
  chat: n('chat', 'cat', 'gato', 'Katze', 'gato', 'кошка', '猫'),
  chien: n('chien', 'dog', 'perro', 'Hund', 'cachorro', 'собака', '狗'),
  oiseau: n('oiseau', 'bird', 'pájaro', 'Vogel', 'pássaro', 'птица', '鸟'),
  personne: n('personne', 'person', 'persona', 'Person', 'pessoa', 'человек', '人物'),
  portrait: n('portrait', 'portrait', 'retrato', 'Porträt', 'retrato', 'портрет', '肖像'),
  groupe_de_personnes: n('groupe de personnes', 'group of people', 'grupo de personas', 'Personengruppe', 'grupo de pessoas', 'группа людей', '人群'),
  voiture: n('voiture', 'car', 'coche', 'Auto', 'carro', 'машина', '汽车'),
  moto: n('moto', 'motorcycle', 'moto', 'Motorrad', 'moto', 'мотоцикл', '摩托车'),
  velo: n('vélo', 'bicycle', 'bicicleta', 'Fahrrad', 'bicicleta', 'велосипед', '自行车'),
  bateau: n('bateau', 'boat', 'barco', 'Boot', 'barco', 'лодка', '船'),
  maison: n('maison', 'house', 'casa', 'Haus', 'casa', 'дом', '房子'),
  batiment: n('bâtiment', 'building', 'edificio', 'Gebäude', 'edifício', 'здание', '建筑'),
  interieur_de_piece: n('intérieur de pièce', 'room interior', 'interior', 'Innenraum', 'interior', 'интерьер', '室内'),
  cuisine: n('cuisine', 'kitchen', 'cocina', 'Küche', 'cozinha', 'кухня', '厨房'),
  meuble: n('meuble', 'furniture', 'mueble', 'Möbel', 'móvel', 'мебель', '家具'),
  chaise: n('chaise', 'chair', 'silla', 'Stuhl', 'cadeira', 'стул', '椅子'),
  table: n('table', 'table', 'mesa', 'Tisch', 'mesa', 'стол', '桌子'),
  lampe: n('lampe', 'lamp', 'lámpara', 'Lampe', 'luminária', 'лампа', '灯'),
  livre: n('livre', 'book', 'libro', 'Buch', 'livro', 'книга', '书'),
  bijou: n('bijou', 'jewelry', 'joya', 'Schmuck', 'joia', 'украшение', '首饰'),
  vetement: n('vêtement', 'clothing', 'ropa', 'Kleidung', 'roupa', 'одежда', '衣服'),
  chaussure: n('chaussure', 'shoe', 'zapato', 'Schuh', 'sapato', 'обувь', '鞋'),
  montre: n('montre', 'watch', 'reloj', 'Uhr', 'relógio', 'часы', '手表'),
  telephone: n('téléphone', 'phone', 'teléfono', 'Telefon', 'telefone', 'телефон', '手机'),
  ordinateur: n('ordinateur', 'computer', 'ordenador', 'Computer', 'computador', 'компьютер', '电脑'),
  outil: n('outil', 'tool', 'herramienta', 'Werkzeug', 'ferramenta', 'инструмент', '工具'),
  document: n('document', 'document', 'documento', 'Dokument', 'documento', 'документ', '文档'),
  facture: n('facture', 'invoice', 'factura', 'Rechnung', 'fatura', 'счёт', '发票'),
  ticket_de_caisse: n('ticket de caisse', 'receipt', 'recibo', 'Kassenbon', 'recibo', 'чек', '收据'),
  capture_d_ecran: n("capture d'écran", 'screenshot', 'captura de pantalla', 'Bildschirmfoto', 'captura de tela', 'снимок экрана', '截图'),
  schema_technique: n('schéma technique', 'technical diagram', 'esquema técnico', 'technisches Diagramm', 'diagrama técnico', 'техническая схема', '技术图'),
  graphique: n('graphique', 'chart', 'gráfico', 'Diagramm', 'gráfico', 'график', '图表'),
  carte_geographique: n('carte géographique', 'map', 'mapa', 'Landkarte', 'mapa', 'карта', '地图'),
  affiche: n('affiche', 'poster', 'cartel', 'Plakat', 'cartaz', 'плакат', '海报'),
  logo: n('logo', 'logo', 'logotipo', 'Logo', 'logotipo', 'логотип', '标志'),
  dessin: n('dessin', 'drawing', 'dibujo', 'Zeichnung', 'desenho', 'рисунок', '素描'),
  peinture: n('peinture', 'painting', 'pintura', 'Gemälde', 'pintura', 'картина', '绘画'),
};

const LANGS: readonly TagLang[] = ['en', 'fr', 'es', 'de', 'pt', 'ru', 'zh'];

/** Any language code ('en-US', 'pt-BR', undefined) → one of the seven, English by default. */
export function tagLangOf(lang: string | undefined | null): TagLang {
  const base = String(lang ?? '').toLowerCase().slice(0, 2);
  return (LANGS as readonly string[]).includes(base) ? base as TagLang : 'en';
}

/** Case, accents and spacing set aside: how a typed name is compared to a category's. */
export function foldTagName(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s_'’-]+/g, ' ').trim();
}

/**
 * The bank category a typed name means, in ANY of the seven languages (« teapot »,
 * « théière », « tetera » → `theiere`), or null. Field 2026-10-21: once the
 * pills were translated, typing the name you SEE created a second category.
 */
export function imageTagSlugForName(name: string): string | null {
  const want = foldTagName(name);
  if (!want) return null;
  for (const [slug, names] of Object.entries(IMAGE_TAG_NAMES)) {
    if (LANGS.some(l => foldTagName(names[l]) === want)) return slug;
  }
  return null;
}

/**
 * A bank category's name in `lang`, from its slug (lowercase, `_` between
 * words). A slug the table does not know is returned as words, unchanged.
 */
export function imageTagName(slug: string, lang: string | undefined | null): string {
  const key = slug.toLowerCase();
  const names = IMAGE_TAG_NAMES[key];
  return names ? names[tagLangOf(lang)] : key.replace(/_/g, ' ');
}
