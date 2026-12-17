// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The router in the four languages it learned after French, English and
 * Spanish (doc 121 §10, 2026-10-16): German, Portuguese, Russian, Chinese.
 *
 * One bench per language, on the real built-in catalogue of that language and
 * the real dock. Each bench has the commands that must ACT, and the ordinary
 * sentences that must reach the chat untouched. The second half is the real
 * cost of a language (doc 121 §4): every word added to a command list is a
 * word that can hijack a sentence someone said to the model.
 *
 * The typed chat reads the same lists (interpretTypedCommand,
 * interpretTypedWindowOp), so every sentence goes through both doors.
 */
import { describe, it, expect } from 'vitest';
import { interpretVoice, interpretTypedCommand, interpretTypedWindowOp, closingIntent, extractHermesRequest, isQuestionForOrb, type VoiceActionItem } from './voiceCommands';
import { EXIT_RE } from './voiceTurnText';
import { builtinEntries } from '../../../lib/intentCatalogue';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import type { LangCode } from '../../../i18n/useI18n';
import type { WindowOp } from '../../../lib/keybindings';

const DOCK: VoiceActionItem[] = ALL_BUILTIN_ITEMS.map(a => ({ id: a.id, label: a.label }));

interface Bench {
  /** Sentence → the window it opens. */
  open: Array<[string, string]>;
  /** Sentence → the operation, and the window it names (none = the front window). */
  window: Array<[string, WindowOp, string?]>;
  /** Sentences that end the conversation. */
  exit: string[];
  /** Ordinary sentences: no window opens, no window op, no goodbye. */
  silence: string[];
  /** A command said first, then a question: the window opens AND the model is asked. */
  compound: Array<[string, string]>;
  /** The assistant's name, then a QUESTION the orb answers or a REQUEST that is
   *  a task for Hermes (doc 121 §10.5). `name` is the one the person chose. */
  named: { name: string; ask: string[]; task: string[] };
}

function runBench(lang: LangCode, bench: Bench): void {
  const cat = builtinEntries(lang);

  it('the commands open their window, spoken and typed', () => {
    const bad: string[] = [];
    for (const [said, id] of bench.open) {
      const voice = interpretVoice(said, DOCK, undefined, cat);
      const typed = interpretTypedCommand(said, DOCK, cat);
      if (voice.kind !== 'action' || voice.id !== id) bad.push(`voice ${JSON.stringify(said)} → ${JSON.stringify(voice)}`);
      if (typed?.id !== id) bad.push(`typed ${JSON.stringify(said)} → ${JSON.stringify(typed)}`);
    }
    expect(bad).toEqual([]);
  });

  it('close / full screen / normal size act on the window said, or on the front one', () => {
    const bad: string[] = [];
    for (const [said, op, id] of bench.window) {
      const voice = interpretVoice(said, DOCK, undefined, cat);
      const typed = interpretTypedWindowOp(said, DOCK, cat);
      const voiceOk = voice.kind === 'window' && voice.op === op && (id ? voice.id === id : !('id' in voice));
      const typedOk = !!typed && typed.op === op && (id ? typed.id === id : !('id' in typed));
      if (!voiceOk) bad.push(`voice ${JSON.stringify(said)} → ${JSON.stringify(voice)}`);
      if (!typedOk) bad.push(`typed ${JSON.stringify(said)} → ${JSON.stringify(typed)}`);
    }
    expect(bad).toEqual([]);
  });

  it('the goodbye ends the conversation, and is not a command', () => {
    const bad: string[] = [];
    for (const said of bench.exit) {
      if (closingIntent(said, false, EXIT_RE) !== 'close-orb') bad.push(`exit ${JSON.stringify(said)}`);
    }
    expect(bad).toEqual([]);
  });

  it('🚨 an ordinary sentence reaches the chat: no window, no op, no goodbye', () => {
    const bad: string[] = [];
    for (const said of bench.silence) {
      const voice = interpretVoice(said, DOCK, undefined, cat);
      if (voice.kind !== 'ask') bad.push(`voice ${JSON.stringify(said)} → ${JSON.stringify(voice)}`);
      const typed = interpretTypedCommand(said, DOCK, cat);
      if (typed) bad.push(`typed open ${JSON.stringify(said)} → ${JSON.stringify(typed)}`);
      const typedOp = interpretTypedWindowOp(said, DOCK, cat);
      if (typedOp) bad.push(`typed op ${JSON.stringify(said)} → ${JSON.stringify(typedOp)}`);
      if (closingIntent(said, false, EXIT_RE) !== null) bad.push(`exit ${JSON.stringify(said)}`);
    }
    expect(bad).toEqual([]);
  });

  it('a command said first, then a question: the window opens and the sentence still goes to the model', () => {
    const bad: string[] = [];
    for (const [said, id] of bench.compound) {
      const voice = interpretVoice(said, DOCK, undefined, cat);
      if (voice.kind !== 'action' || voice.id !== id || voice.alsoAsk !== said) bad.push(`voice ${JSON.stringify(said)} → ${JSON.stringify(voice)}`);
    }
    expect(bad).toEqual([]);
  });

  // 🪤 An 'ask' alone proves nothing: a name the trigger did not hear also ends
  // as 'ask'. Each sentence must be HEARD as addressed to the assistant first.
  // The typed chat reads the same two functions (ChatWidget).
  it('after the name, a question is answered by the orb and a request is a task for Hermes', () => {
    const { name, ask, task } = bench.named;
    const bad: string[] = [];
    for (const [said, want] of [...ask.map(s => [s, 'ask'] as const), ...task.map(s => [s, 'hermes'] as const)]) {
      const named = extractHermesRequest(said, name);
      if (named === null) { bad.push(`name not heard ${JSON.stringify(said)}`); continue; }
      const voice = interpretVoice(said, DOCK, undefined, cat, undefined, name);
      if (voice.kind !== want) bad.push(`voice ${JSON.stringify(said)} → ${JSON.stringify(voice)}`);
      // Hermes receives the request, not the question mark Whisper put after it.
      if (voice.kind === 'hermes' && /[.!?。！？]$/.test(voice.text)) bad.push(`punctuation left ${JSON.stringify(voice.text)}`);
      if (isQuestionForOrb(named) !== (want === 'ask')) bad.push(`typed ${JSON.stringify(said)} → question=${!(want === 'ask')}`);
    }
    expect(bad).toEqual([]);
  });
}

describe('German (de)', () => {
  runBench('de', {
    open: [
      ['Öffne meine Notizen', 'notes'],
      ['öffne den Kalender', 'agenda'],
      ['Zeig mir meine Aufgaben', 'todo'],
      ['Kannst du bitte den Chat öffnen?', 'chat'],
      // The separable verb: the particle that says « open » comes LAST.
      ['Mach die Notizen auf', 'notes'],
      ['Mach bitte die Galerie auf', 'gallery'],
      ['Starte die Galerie', 'gallery'],
    ],
    window: [
      ['Schließ die Notizen', 'close', 'notes'],
      ['Schliesse das Fenster', 'close'],
      ['Mach die Notizen zu', 'close', 'notes'],
      ['Mach das zu', 'close'],
      ['Mach zu', 'close'],
      ['Vollbild', 'fullscreen'],
      ['Schalte auf Vollbild', 'fullscreen'],
      ['Vollbildmodus, bitte', 'fullscreen'],
      ['Normale Größe', 'restore'],
      ['Vollbild beenden', 'restore'],
      ['Verlasse den Vollbildmodus', 'restore'],
    ],
    exit: ['Tschüss', 'Tschüs!', 'Auf Wiedersehen', 'Danke, das war\'s', 'Bis bald', 'Ok, tschüss'],
    silence: [
      'Wie spät ist es?',
      'Erzähl mir einen Witz',
      'Ich habe meine Notizen vergessen',
      'Mach die Tür zu',
      'Schließ die Tür',
      'Mach mir einen Kaffee',
      'Mach die Tür auf',
      'Die Tür ist zu',
      'Wann öffnet der Supermarkt?',
      'Tschüss, bis morgen, ich muss noch einkaufen',
      'Der Film lief im Vollbild auf meinem alten Fernseher',
    ],
    compound: [['Öffne meinen Kalender und sag mir, was heute ansteht', 'agenda']],
    named: {
      name: 'Irina',
      ask: [
        'Irina, wie spät ist es?',
        'Irina, was haben wir in der 1.7 veröffentlicht?',
        'Irina, warum ist der Build kaputt?',
        'Irina, wann kommt die nächste Version?',
        'Irina, wo liegt meine Präsentation?',
        'Irina, wer hat das geschrieben?',
        'Irina, welche Datei habe ich gestern geändert?',
        'Irina, wie viele Downloads hatten wir?',
        'Irina, wieso stürzt die App ab?',
        // A yes/no question opens with the verb, in a form no imperative has.
        'Irina, gibt es neue Nachrichten?',
        'Irina, ist die Version schon draußen?',
        'Irina, haben wir die Release veröffentlicht?',
        // 🚨 « how was it »: one umlaut away from « how about », and folding removes it.
        'Irina, wie war’s beim Kunden?',
        'Irina, wie war es gestern beim Kunden?',
      ],
      task: [
        'Irina, kannst du ein Hotel in Berlin suchen?',
        'Irina, könntest du meine Fotos sortieren?',
        'Irina, such mir einen günstigen Flug',
        'Irina, erstelle ein Bild von einem Hund',
        // The German « how about »: a suggestion is a request, as in English.
        'Irina, wie wäre es mit einem Bild von einer Katze?',
        'Irina, wie wär’s mit einer Antwort an Paul?',
        "Irina, wie wär's mit einem Foto?",
        'Irina, wie wär es mit einem Bild vom Meer?',
      ],
    },
  });
});

describe('Portuguese (pt)', () => {
  runBench('pt', {
    open: [
      ['Abra minhas notas', 'notes'],
      // « abre » was already a verb (Spanish): it must keep opening.
      ['Abre minhas notas', 'notes'],
      ['Mostre minha agenda', 'agenda'],
      ['Pode abrir o chat, por favor?', 'chat'],
      ['Abre as minhas tarefas', 'todo'],
      ['Você pode abrir a galeria?', 'gallery'],
      ['Exiba o calendário', 'agenda'],
    ],
    window: [
      ['Feche as notas', 'close', 'notes'],
      ['Fecha a janela', 'close'],
      ['Fecha isso', 'close'],
      ['Coloque em tela cheia', 'fullscreen'],
      ['Tela cheia', 'fullscreen'],
      ['Deixa em modo tela cheia', 'fullscreen'],
      ['Ecrã inteiro', 'fullscreen'],
      ['Tamanho normal', 'restore'],
      ['Sair da tela cheia', 'restore'],
    ],
    exit: ['Tchau', 'Tchau!', 'Até logo', 'Adeus', 'Obrigado, é só isso', 'Até mais', 'Ok, tchau'],
    silence: [
      'Que horas são?',
      'Me conta uma piada',
      'Esqueci minhas notas em casa',
      'Feche a porta',
      'Fecha a torneira, por favor',
      'Abre a porta',
      'A loja fecha às oito',
      'Mostra-me como fazer um bolo',
      'Tchau, até amanhã, vou ao mercado',
      // 🚨 « fecha » is Spanish for « date »: a Spanish question must not close a window.
      'Fecha de hoy',
      'Fecha de mi cita',
      'La nota va para Juan',
    ],
    compound: [['Abra minha agenda e me diga o que tenho hoje', 'agenda']],
    named: {
      name: 'Irina',
      ask: [
        'Irina, que horas são?',
        'Irina, o que lançamos na versão 1.7?',
        'Irina, o quê?',
        'Irina, quando sai a próxima versão?',
        'Irina, onde está a minha apresentação?',
        'Irina, quem escreveu isso?',
        'Irina, por que o build quebrou?',
        'Irina, quantos downloads tivemos?',
        'Irina, qual arquivo eu mudei ontem?',
        'Irina, quais são as novidades?',
        // « será que » is Portuguese's « est-ce que »: the yes/no marker.
        'Irina, será que a versão já saiu?',
      ],
      task: [
        'Irina, você pode procurar um hotel em Lisboa?',
        'Irina, pode organizar as minhas fotos?',
        'Irina, procure um voo barato',
        'Irina, crie uma imagem de um cachorro',
        // The yes/no marker in front of « can you »: a request, like « est-ce que tu peux ».
        'Irina, será que você pode procurar um voo barato?',
        'Irina, será que tu podes ordenar os meus e-mails?',
      ],
    },
  });
});

describe('Russian (ru)', () => {
  runBench('ru', {
    open: [
      ['Открой мои заметки', 'notes'],
      // The accusative singular: the noun changes its ending after the verb.
      ['Открой заметку', 'notes'],
      ['Покажи мой календарь', 'agenda'],
      ['Открой, пожалуйста, чат', 'chat'],
      ['Открой задачи', 'todo'],
      ['Покажи галерею', 'gallery'],
      ['Можешь открыть почту?', 'mail'],
    ],
    window: [
      ['Закрой заметки', 'close', 'notes'],
      ['Закройте окно', 'close'],
      ['Закрой это', 'close'],
      ['Сделай на весь экран', 'fullscreen'],
      ['Разверни на весь экран', 'fullscreen'],
      ['Полный экран', 'fullscreen'],
      ['Обычный размер', 'restore'],
      ['Выйди из полноэкранного режима', 'restore'],
    ],
    exit: ['До свидания', 'Пока', 'Пока-пока', 'Спасибо, это всё', 'На этом всё', 'Ладно, пока'],
    silence: [
      'Который час?',
      'Расскажи анекдот',
      'Я забыл свои заметки дома',
      // 🚨 Cyrillic split to nothing on the old ASCII split: this closed the front window.
      'Закрой дверь',
      'Закрой глаза и отдохни',
      'Открой окно',
      'Покажи, как готовить борщ',
      'Магазин закрывается в восемь',
      'Пока я работал, пошёл дождь',
      'Сделай мне кофе',
      'Пока, до завтра, я пошёл в магазин',
    ],
    compound: [['Открой мой календарь и скажи, что у меня сегодня', 'agenda']],
    named: {
      // A Russian speaker names the assistant in Cyrillic, as Whisper writes it.
      name: 'Ирина',
      ask: [
        'Ирина, который час?',
        'Ирина, что мы выпустили в версии 1.7?',
        'Ирина, почему сломалась сборка?',
        'Ирина, когда выйдет следующая версия?',
        'Ирина, где моя презентация?',
        'Ирина, кто это написал?',
        'Ирина, сколько у нас загрузок?',
        'Ирина, какой файл я вчера менял?',
        'Ирина, зачем нужен этот файл?',
        // The yes/no particle « ли » stands right after the first word.
        'Ирина, вышла ли новая версия?',
        'Ирина, есть ли новые письма?',
      ],
      task: [
        'Ирина, можешь найти отель в Москве?',
        'Ирина, не могла бы ты разобрать мои фото?',
        'Ирина, найди дешёвый билет',
        'Ирина, создай картинку с котом',
        // « ли » after « can you »: a request, like « est-ce que tu peux ».
        'Ирина, можешь ли ты найти дешёвый билет?',
        'Ирина, сможете ли вы разобрать мою почту?',
        // The Russian « how about ».
        'Ирина, как насчёт картинки с котом?',
      ],
    },
  });
});

describe('Chinese (zh)', () => {
  runBench('zh', {
    open: [
      ['打开我的笔记', 'notes'],
      ['打开日历', 'agenda'],
      ['请帮我打开笔记', 'notes'],
      ['你能打开笔记吗？', 'notes'],
      ['显示我的任务', 'todo'],
      // The 把 construction puts the verb last.
      ['把笔记打开', 'notes'],
      ['打开对话', 'chat'],
      ['给我打开相册', 'gallery'],
      ['打开 Notes', 'notes'],
    ],
    window: [
      ['关闭笔记', 'close', 'notes'],
      ['关闭这个窗口', 'close'],
      ['把它关掉', 'close'],
      ['把笔记关掉', 'close', 'notes'],
      ['关掉吧', 'close'],
      ['全屏', 'fullscreen'],
      ['全屏显示', 'fullscreen'],
      ['切换到全屏', 'fullscreen'],
      ['最大化', 'fullscreen'],
      ['恢复正常大小', 'restore'],
      ['退出全屏', 'restore'],
      ['正常大小', 'restore'],
    ],
    exit: ['再见', '拜拜', '谢谢，再见', '好了，就这样', '再见！'],
    silence: [
      '现在几点了？',
      '给我讲个笑话',
      '我把笔记忘在家里了',
      '关上门',
      '关掉灯',
      '帮我打开窗户',
      // 🚨 No spaces: on a word count this whole sentence is ONE word, under any gate.
      '我今天早上打开电脑以后看了一下我的笔记然后去开会了',
      // The verb in the middle of a sentence is a story, not an order.
      '我昨天打开了我的日历',
      '我的显示器坏了',
      '显示器怎么调亮度',
      '商店八点关门',
      '再见了，我明天还要上班',
      // The verb FIRST and a window word inside: only the length gate refuses it.
      '打开电脑以后我看了一下我的笔记然后去开会了',
    ],
    compound: [
      // A full-width comma ends the clause, and so does 然后 (then) without one.
      ['打开我的日历，告诉我今天有什么安排', 'agenda'],
      ['打开我的日历然后告诉我今天有什么安排', 'agenda'],
    ],
    named: {
      name: 'Irina',
      ask: [
        // 🚨 The full-width comma, with no space after it: how Whisper writes Chinese.
        'Irina，现在几点了？',
        'Irina, 现在几点了？',
        // The question word stands where the answer goes, not first.
        'Irina，我们在1.7版本发布了什么？',
        'Irina，为什么构建失败了？',
        'Irina，下一个版本什么时候发布？',
        'Irina，我的演示文稿在哪里？',
        'Irina，这是谁写的？',
        'Irina，我们有多少下载量？',
        'Irina，怎么导出笔记？',
        // The yes/no particle closes the sentence.
        'Irina，新版本发布了吗？',
        // Whisper can write traditional characters.
        'Irina，現在幾點了？',
        // « 请问 » (may I ask) is how a question is made polite, not a request.
        'Irina，请问现在几点了？',
      ],
      task: [
        'Irina，画一只猫',
        'Irina，帮我找一家便宜的酒店',
        'Irina，请生成一张猫的图片',
        // « can you … ? » is a request, like « est-ce que tu peux ».
        'Irina，你能帮我整理照片吗？',
        'Irina，可以帮我搜一下北京的酒店吗？',
        // A search for the answer is a task, even with the question word inside.
        'Irina，查一下明天几点开门',
        'Irina，找一下谁给我发了邮件',
        // « 几乎 » (almost) and « 哪怕 » (even if) carry a question character and ask nothing.
        'Irina，把几乎所有的照片按日期整理好',
        'Irina，哪怕很晚也要提醒我开会',
      ],
    },
  });
});

// 🚨 Whisper writes Mandarin in traditional characters as often as not (doc 121
// §10.5, measured 2026-10-16: Small 14 clips of 32, Medium 11, Turbo 7), and
// the vocabulary is simplified. The same bench, written in traditional: Windows'
// LCMapStringEx converted it, then the characters it maps one by one and no
// traditional writer uses were corrected (日曆 not 日歷, 以後, 然後, 什麼, 怎麼,
// 家裡, 哪裡, 一隻). Lines marked « measured » are Whisper's own output, verbatim.
describe('Chinese written in traditional characters (zh, as Whisper writes it)', () => {
  runBench('zh', {
    open: [
      ['打開我的筆記', 'notes'], // measured: Small, Medium, Base
      ['打開日曆', 'agenda'], // measured: Medium, Base
      ['請幫我打開筆記', 'notes'], // measured: Small, Base
      ['你能打開筆記嗎？', 'notes'],
      ['顯示我的任務', 'todo'], // measured: Small, Base, Turbo
      // measured: Turbo, one traditional character inside simplified ones.
      ['显示我的任務', 'todo'],
      ['把筆記打開', 'notes'],
      ['打開對話', 'chat'],
      ['給我打開相冊', 'gallery'],
      ['打開 Notes', 'notes'],
    ],
    window: [
      ['關閉筆記', 'close', 'notes'], // measured: Small, Base
      ['關閉筆記。', 'close', 'notes'], // measured: Small, with its full stop
      ['關閉這個窗口', 'close'],
      ['把它關掉', 'close'],
      ['把筆記關掉', 'close', 'notes'],
      ['關掉吧', 'close'],
      ['全屏顯示', 'fullscreen'], // measured: Small, Turbo
      ['切換到全屏', 'fullscreen'],
      ['恢復正常大小', 'restore'], // measured: all four models
    ],
    exit: ['再見', '謝謝，再見', '好了，就這樣', '再見！'], // « 再見 » measured: Medium, Turbo, Base
    silence: [
      '現在幾點了？',
      '給我講個笑話',
      '我把筆記忘在家裡了',
      '關上門',
      '關掉燈',
      '幫我打開窗戶',
      '我今天早上打開電腦以後看了一下我的筆記然後去開會了',
      '我昨天打開了我的日曆',
      '我的顯示器壞了',
      '顯示器怎麼調亮度',
      '商店八點關門',
      '再見了，我明天還要上班',
      '打開電腦以後我看了一下我的筆記然後去開會了',
    ],
    compound: [
      ['打開我的日曆，告訴我今天有什麼安排', 'agenda'],
      // 🪤 « 然後 » ends the clause only once 後 is folded: Windows maps nothing
      // to 后, which is also a traditional character.
      ['打開我的日曆然後告訴我今天有什麼安排', 'agenda'],
    ],
    named: {
      name: 'Irina',
      ask: [
        'Irina，現在幾點了？',
        'Irina，我們在1.7版本發布了什麼？',
        'Irina，為什麼構建失敗了？',
        'Irina，下一個版本什麼時候發布？',
        'Irina，我的演示文稿在哪裡？',
        'Irina，這是誰寫的？',
        'Irina，我們有多少下載量？',
        'Irina，怎麼導出筆記？',
        'Irina，新版本發布了嗎？',
        'Irina，請問現在幾點了？',
      ],
      task: [
        'Irina，畫一隻貓',
        'Irina，幫我找一家便宜的酒店',
        'Irina，請生成一張貓的圖片',
        'Irina，你能幫我整理照片嗎？',
        'Irina，可以幫我搜一下北京的酒店嗎？',
        'Irina，查一下明天幾點開門',
        'Irina，找一下誰給我發了郵件',
        'Irina，把幾乎所有的照片按日期整理好',
        'Irina，哪怕很晚也要提醒我開會',
      ],
    },
  });
});

describe('the name before a full-width mark, and only there, needs no space (doc 121 §10.5)', () => {
  it('hears the name before « ， » and « ： », keeps an ASCII mark glued to a word out', () => {
    expect(extractHermesRequest('Irina：帮我找一家酒店', 'Irina')).toBe('帮我找一家酒店');
    expect(extractHermesRequest('Hermes，画一只猫')).toBe('画一只猫');
    // 🚨 « hermes.fr » is a web address said aloud, never the name.
    expect(extractHermesRequest('hermes.fr est un site de mode')).toBeNull();
    expect(extractHermesRequest('Irina，', 'Irina')).toBeNull();
  });
});

// The trigger reads the RAW transcript (Hermes receives the request as said),
// the chosen name is folded: every letter `norm` strips a mark from must match
// that letter with or without the mark, in every script the name can be in.
describe('a name with a marked letter is heard as typed and as Whisper writes it (doc 121 §10.6)', () => {
  it('й and ё in a Russian name: Майя, Алексей, Артём', () => {
    // The capture is the raw text: « дешёвый » keeps its ё.
    expect(extractHermesRequest('Майя, найди дешёвый билет', 'Майя')).toBe('найди дешёвый билет');
    expect(extractHermesRequest('Алексей, создай картинку с котом', 'Алексей')).toBe('создай картинку с котом');
    expect(extractHermesRequest('Артём, разбери мою почту', 'Артём')).toBe('разбери мою почту');
    expect(interpretVoice('Майя, найди дешёвый билет', DOCK, undefined, builtinEntries('ru'), undefined, 'Майя'))
      .toEqual({ kind: 'hermes', text: 'найди дешёвый билет' });
  });

  it('ё written or dropped on either side: Whisper often writes « Артем »', () => {
    expect(extractHermesRequest('Артем, разбери мою почту', 'Артём')).toBe('разбери мою почту');
    expect(extractHermesRequest('Артём, разбери мою почту', 'Артем')).toBe('разбери мою почту');
  });

  it('ã in a Portuguese name: João, typed with or without its tilde', () => {
    expect(extractHermesRequest('João, encontra um hotel em Lisboa', 'João')).toBe('encontra um hotel em Lisboa');
    expect(extractHermesRequest('João, encontra um hotel em Lisboa', 'Joao')).toBe('encontra um hotel em Lisboa');
  });

  it('the other blocks a mark lives in: Greek (Ελένη) and Latin Extended Additional (Thảo)', () => {
    expect(extractHermesRequest('Ελένη, find me a hotel', 'Ελένη')).toBe('find me a hotel');
    expect(extractHermesRequest('Thảo, find me a hotel', 'Thao')).toBe('find me a hotel');
  });

  it('a mark is optional, a letter is not: « Мая » is not « Майя »', () => {
    expect(extractHermesRequest('Мая, найди дешёвый билет', 'Майя')).toBeNull();
    expect(extractHermesRequest('Jono, encontra um hotel', 'João')).toBeNull();
  });
});
