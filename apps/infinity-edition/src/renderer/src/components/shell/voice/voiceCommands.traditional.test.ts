// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The closed traditional → simplified fold of the voice router (doc 121 §10.5).
 *
 * Whisper writes Mandarin in traditional characters as often as not (measured
 * 2026-10-16: Small 14 clips of 32, Medium 11, Turbo 7), and every Chinese word
 * the router matches is simplified. `foldTraditionalHan` folds a CLOSED list:
 * the traditional forms of the characters the router's own literals use. The
 * bench that proves the fold works on whole sentences is the traditional block
 * of `voiceCommands.languages.test.ts`; this file keeps the list closed.
 *
 * 🪤 A Chinese character added to the vocabulary has to be classified, or a
 * sentence in traditional characters stops matching it without anything saying
 * so. Classify it with a real converter (the list below came from Windows'
 * LCMapStringEx): its traditional forms go into HAN_TRADITIONAL_ENTRIES in
 * voiceCommands.ts, or the character goes into SAME_IN_BOTH_SCRIPTS here.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { HAN_TRADITIONAL_TO_SIMPLIFIED, foldTraditionalHan } from './voiceCommands';
import { INTENT_VOCABULARY } from '../../../lib/intentVocabulary';

const HAN = /\p{Script=Han}/u;

/** The vocabulary characters no traditional character folds to. Generated on
 *  2026-10-16 with Windows' LCMapStringEx (LCMAP_SIMPLIFIED_CHINESE, every CJK
 *  ideograph of the basic block, extension A and the compatibility block). */
const SAME_IN_BOTH_SCRIPTS = new Set([...(
  '提答告摘要解搜索查找助手保文件入引描存理事作本草稿日待任清列醒安排程期音通箱子收送聊天史消息信使等突接人邀同伴地神拓可化' +
  '大片像照相廊略截看生成建插工室裁剪景海器互站捕章似度近境睡眠夜固商店市卡用展下目包量密路交代功能分支控者故障慢性擎模型健' +
  '康重冗打我的切到全屏示在什新版乎哪怕怎如何多少是不否有呢一明以想然且退式取恢正常小原始幕最掉上昨把它吧窗口序那啊好再拜就' +
  '些束' +
  // The explorer's row (doc 174), 2026-10-23, same converter.
  '源管影磁' +
  // The avatar's row (doc 181), 2026-10-31, same converter.
  '形象孔角色' +
  // The review's row (doc 196), 2026-11-04, same converter (核 is folded: 覈 → 核).
  '改' +
  // The orb notebook's row (doc 207), 2026-11-07, same converter (球 标 注 are folded: 毬 標 註).
  '光由' +
  // The slides' row (doc 211), 2026-11-08, same converter (灯 is folded: 燈 → 灯).
  '幻演' +
  // The Code graph's row (doc 208 §5.12), 2026-11-08, same converter (码 响 赖 数 are folded: 碼 響 賴 數).
  '依函方法' +
  // The energy, video-dub and Captures rows, 2026-11-13, same converter
  // (阳 译 馈 体 are folded: 陽 譯 饋餽 體 ; 暘 → 阳 is Windows' error, 暘 is 旸).
  '池移太配反智' +
  // The anti-scam row (doc 243), 2026-11-19, same converter (诈 骗 局 钓 鱼 are folded: 詐 騙 侷挶跼 釣 魚).
  '欺疑' +
  // The PhoneBox row (doc 263), 2026-11-27, VbStrConv on 2052 (板 遥 are folded: 闆 → 板, 遙 → 遥).
  '平持' +
  // The My Day briefing row (doc 282), 2026-12-04 (简 is folded: 簡 → 简).
  '今概每晨'
)]);

/** Every file whose literals the router matches Chinese against. */
const SOURCES = [
  path.join(__dirname, '../../../lib/intentVocabulary.ts'),
  path.join(__dirname, 'voiceCommands.ts'),
  path.join(__dirname, 'voiceTurnText.ts'),
];

const LITERAL_KINDS = new Set([
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateHead,
  ts.SyntaxKind.TemplateMiddle,
  ts.SyntaxKind.TemplateTail,
  ts.SyntaxKind.RegularExpressionLiteral,
]);

/** The Chinese characters of a file's string, template and regex literals: the
 *  words it matches, never the examples its comments quote. */
function literalHan(file: string): Set<string> {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const out = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (LITERAL_KINDS.has(node.kind)) {
      for (const c of node.getText(source)) if (HAN.test(c)) out.add(c);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

const TRADITIONAL = new Set(HAN_TRADITIONAL_TO_SIMPLIFIED.keys());
const SIMPLIFIED = new Set(HAN_TRADITIONAL_TO_SIMPLIFIED.values());

describe('the traditional → simplified fold of the voice router', () => {
  it('every Chinese character the router matches is classified: folded, or the same in both scripts', () => {
    const seen = new Set<string>();
    for (const file of SOURCES) for (const c of literalHan(file)) seen.add(c);
    // Proof the reader reads: a broken path or parser reads nothing, and nothing
    // is always classified. 🪤 Not a count: the fold's own entries are 328
    // characters, enough for any floor while the vocabulary goes unread.
    const missed = Object.values(INTENT_VOCABULARY).flatMap(row => [...row.zh]).filter(c => HAN.test(c) && !seen.has(c));
    expect(missed).toEqual([]);
    const unclassified = [...seen].filter(c => !SIMPLIFIED.has(c) && !TRADITIONAL.has(c) && !SAME_IN_BOTH_SCRIPTS.has(c));
    expect(unclassified).toEqual([]);
  });

  it('a character is folded or the same in both scripts, never both', () => {
    expect([...SAME_IN_BOTH_SCRIPTS].filter(c => SIMPLIFIED.has(c) || TRADITIONAL.has(c))).toEqual([]);
  });

  it('the fold ends in one step: no traditional character folds to another traditional one', () => {
    expect([...TRADITIONAL].filter(c => SIMPLIFIED.has(c))).toEqual([]);
    for (const [traditional, simplified] of HAN_TRADITIONAL_TO_SIMPLIFIED) {
      expect([traditional, simplified].every(c => [...c].length === 1 && HAN.test(c))).toBe(true);
      expect(foldTraditionalHan(traditional)).toBe(simplified);
    }
  });

  it('simplified text and the other scripts are left as they are', () => {
    for (const row of Object.values(INTENT_VOCABULARY)) expect(foldTraditionalHan(row.zh)).toBe(row.zh);
    for (const s of ['ouvre mes notes', 'Öffne meine Notizen', 'Открой заметки', 'abra minhas notas', '打开 Notes']) {
      expect(foldTraditionalHan(s)).toBe(s);
    }
  });

  it("Windows' own mapping is corrected where it is wrong", () => {
    // It folds 麼 to the variant 麽, never to 么.
    expect(foldTraditionalHan('什麼')).toBe('什么');
    expect(foldTraditionalHan('什麽')).toBe('什么');
    // It folds nothing to 后 and 伙: both are traditional characters too.
    expect(foldTraditionalHan('然後')).toBe('然后');
    expect(foldTraditionalHan('夥伴')).toBe('伙伴');
    // 鑑 is 鉴, not the 监 it gives.
    expect(foldTraditionalHan('鑑')).toBe('鑑');
    // 暘 is 旸, not the 阳 it gives.
    expect(foldTraditionalHan('暘')).toBe('暘');
  });

  it('the energy, video-dub and Captures words written in traditional reach their rows', () => {
    expect(foldTraditionalHan('太陽能')).toBe('太阳能');
    expect(foldTraditionalHan('翻譯')).toBe('翻译');
    expect(foldTraditionalHan('反饋')).toBe('反馈');
    expect(foldTraditionalHan('反餽')).toBe('反馈');
    expect(foldTraditionalHan('智能體')).toBe('智能体');
  });
});
