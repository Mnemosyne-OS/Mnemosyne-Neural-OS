// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * intentVocabulary — the words that reach each window, per language.
 *
 * 🚨 This table is the honesty of the whole feature. `intentMatch` scores words
 * and cannot tell whether a word is TRUE of a widget: declaring "finances" on
 * the Wallet (which holds inference credits, not your bank) would make the line
 * confidently propose the wrong window to someone asking about their money. The
 * rule for adding a row: a word belongs here only if the widget, opened, does
 * the thing the word names.
 *
 * Deliberately NOT in the locale JSON files. This is a retrieval vocabulary, not
 * UI copy: it is never displayed, it needs to be reviewable as one table (the
 * review above is impossible spread across seven files), and the manual channel
 * keeps its own analyzer lists in code for the same reason. `intentVocabulary.test.ts`
 * enforces the coverage the locale parity test would otherwise have given us.
 *
 * ⚠️ MEASURED on en / fr only (the bench in intentMatch.bench.test.ts, doc 113
 * §6). The es row shares the mechanism and has no sentence in the bench; the
 * other four rows are written in good faith. None of those five has ever been
 * run against real sentences. That is safe rather than silently
 * broken: an unmatched sentence lands in the "searched and found nothing" branch,
 * which lists the catalogue, and the translated LABEL is searchable in every
 * locale regardless of this table (see buildEntry).
 *
 * 🪤 Chinese has no spaces, so its terms are matched by containment, not by word
 * equality (the containment pass in intentMatch.matchIntent). Keep them 2+ characters: a single character
 * would match almost any sentence.
 *
 * 🪤 Russian declines its nouns, and the word after « открой » (open) is in the
 * accusative: « заметка » becomes « заметку », « галерея » « галерею ». The ru
 * rows carry the accusative of their feminine nouns as words of their own
 * (doc 121 §10, the voice router reads this table); no stemmer.
 */
import type { LangCode } from '../i18n/useI18n';

/** Space-separated words per language. Every builtin id has a row for all seven. */
export type VocabularyRow = Record<LangCode, string>;

export const INTENT_VOCABULARY: Record<string, VocabularyRow> = {
  // Ask your memory a question and get an answer built on your own documents.
  // "report", "summary", "synthesis" live here and NOT on the vault: the vault
  // ingests, the chat is what turns what was ingested into prose.
  chat: {
    en: 'ask question answer talk conversation report summary summarize synthesis explain search find memory assistant discuss',
    fr: 'demander question reponse repondre parler conversation rapport resume synthese expliquer chercher trouver memoire assistant discuter echanger',
    es: 'preguntar pregunta respuesta hablar conversacion informe resumen sintesis explicar buscar encontrar memoria asistente',
    de: 'fragen frage antwort sprechen gesprach bericht zusammenfassung erklaren suchen finden erinnerung assistent',
    pt: 'perguntar pergunta resposta falar conversa relatorio resumo sintese explicar procurar encontrar memoria assistente',
    ru: 'чат вопрос спросить ответ разговор отчет резюме объяснить найти поиск память ассистент',
    zh: '提问 问题 回答 对话 报告 摘要 总结 解释 搜索 查找 记忆 助手',
  },
  // Vaults and the watched folders that feed them. This is where documents ENTER
  // memory: pdf, docx, folders, ingestion, scanning.
  vault: {
    en: 'vault vaults folder folders document documents file files pdf docx word import ingest ingestion index scan watch watched storage archive library process treat',
    // "traite" is here as well as "traiter": the fold only strips a plural s, so
    // "traités" lands on "traite" and would otherwise miss its own verb.
    fr: 'coffre coffres dossier dossiers document documents fichier fichiers pdf docx word importer ingerer ingestion indexer scanner surveiller surveille stockage archive bibliotheque traite traiter traitement ranger',
    es: 'boveda bovedas carpeta carpetas documento documentos archivo archivos pdf docx word importar ingerir indexar escanear vigilar almacenamiento biblioteca procesar tratar',
    de: 'tresor ordner dokument dokumente datei dateien pdf docx importieren indexieren scannen uberwachen speicher bibliothek verarbeiten',
    pt: 'cofre pasta pastas documento documentos ficheiro arquivo arquivos pdf docx importar indexar digitalizar vigiar armazenamento biblioteca processar tratar',
    ru: 'хранилище папка документ документы файл файлы импорт индекс сканировать библиотека обработать',
    zh: '保险库 文件夹 文档 文件 导入 索引 扫描 监视 存储 图书馆 处理',
  },
  // Writing. Markdown notes, linked, in a watched folder.
  notes: {
    en: 'note notes write writing markdown text draft journal notebook edit editor jot',
    fr: 'note notes ecrire ecriture redaction markdown texte brouillon journal carnet editer editeur noter',
    es: 'nota notas escribir escritura markdown texto borrador diario cuaderno editar editor apuntar',
    de: 'notiz notizen schreiben markdown text entwurf tagebuch heft bearbeiten',
    pt: 'nota notas escrever escrita markdown texto rascunho diario caderno editar',
    ru: 'заметка заметки заметку заметок писать текст черновик дневник блокнот редактировать',
    zh: '笔记 记事 写作 文本 草稿 日记 编辑',
  },
  // Tasks, with pins on the plane and repeating alarms.
  todo: {
    en: 'todo task tasks list checklist backlog reminder remind alarm deadline plan planning organize done',
    fr: 'tache taches liste listes checklist rappel rappeler alarme alerte echeance planifier organiser termine terminee',
    es: 'tarea tareas lista listas pendiente recordatorio recordar alarma plazo planificar organizar hecho',
    de: 'aufgabe aufgaben liste checkliste erinnerung wecker frist planen organisieren erledigt',
    pt: 'tarefa tarefas lista pendente lembrete lembrar alarme prazo planear organizar feito',
    ru: 'задача задачи список напоминание будильник срок планировать организовать',
    zh: '待办 任务 清单 列表 提醒 闹钟 计划 安排',
  },
  // The briefing in full (doc 282): the day's appointments, tasks, promises,
  // mail and waiting agents on one screen. ⛔ Not « today » / « aujourd hui »,
  // not « day » / « jour » alone: the Agenda and the To-do's Today view own them,
  // and the orb's routes read day words (orbDriveRoute DAY_WORD). Nor « overview »,
  // « aperçu », « récapitulatif », « panorama », « обзор », « итоги »: measured on
  // 2026-12-01 against the real catalogue, « un récapitulatif de mes tâches » opened
  // this screen before the To-do, and « un aperçu de mes notes » proposed it.
  'my-day': {
    en: 'briefing myday morningbriefing dailybriefing',
    fr: 'briefing journee matinal matinale',
    es: 'briefing jornada matutino matinal',
    de: 'briefing tagesubersicht morgenbriefing tagesbriefing',
    pt: 'briefing jornada matinal matutino',
    ru: 'брифинг брифинга брифинги брифингу',
    zh: '简报 今日概览 每日简报 晨报',
  },
  // Appointments and dates, reading due dates from the todo backlog.
  agenda: {
    en: 'agenda calendar appointment appointments meeting meetings schedule date dates event events diary week month',
    // 🪤 NOT "rendez-vous": the tokenizer splits on the hyphen, so writing it
    // whole would declare "vous" as a keyword — one of the most common words in
    // French — and every polite sentence would propose the agenda.
    fr: 'agenda calendrier rendez rdv reunion reunions planning date dates evenement evenements semaine',
    es: 'agenda calendario cita citas reunion reuniones horario fecha fechas evento eventos semana mes',
    de: 'kalender termin termine besprechung zeitplan datum ereignis woche monat',
    pt: 'agenda calendario encontro reuniao horario data datas evento eventos semana mes',
    ru: 'календарь встреча встречи расписание дата события неделя месяц',
    zh: '日历 日程 约会 会议 安排 日期 事件',
  },
  // Recording a conversation held on this machine: microphone plus system audio.
  recorder: {
    en: 'record recording recorder audio sound microphone mic voice call meeting interview transcribe transcript podcast',
    fr: 'enregistrer enregistrement enregistreur audio micro microphone voix appel reunion entretien transcrire transcription podcast',
    es: 'grabar grabacion grabadora audio sonido microfono voz llamada reunion entrevista transcribir podcast',
    de: 'aufnehmen aufnahme audio ton mikrofon stimme anruf besprechung interview transkribieren',
    pt: 'gravar gravacao audio som microfone voz chamada reuniao entrevista transcrever podcast',
    ru: 'запись записать аудио звук микрофон голос звонок встреча интервью расшифровка',
    zh: '录音 录制 音频 声音 麦克风 语音 通话 会议 转录',
  },
  // The mailbox of the account in Settings › Mail (doc 157): read, answer,
  // write, archive. NOT "message(s)": the chat import already owns it, and a
  // mail window is not where a conversation export is read. Nor « answer » /
  // « répondre »: the chat owns them (answering a question is its job).
  mail: {
    en: 'mail mails email emails inbox reply send letter letters correspondence gmail outlook unread',
    fr: 'mail mails courriel courriels email emails reception envoyer lettre lettres courrier gmail outlook',
    es: 'correo correos email emails bandeja entrada responder enviar carta cartas gmail outlook',
    de: 'mail mails email emails posteingang postfach antworten senden brief briefe gmail outlook',
    pt: 'correio email emails caixa entrada responder enviar carta cartas gmail outlook',
    ru: 'почта почту письмо письма входящие ответить отправить переписка',
    zh: '邮件 邮箱 电子邮件 收件箱 回复 发送',
  },
  // A conversation exported from Telegram, WhatsApp, ChatGPT, Claude or Gemini,
  // read back into a vault (doc 118). "import" is shared with the vault on
  // purpose: both windows import, one of them imports conversations. Brand
  // names are what people type; they are transliterated in the Cyrillic row
  // (script hygiene) and only the ones with a standard Chinese name appear there.
  'chat-import': {
    en: 'import export exported telegram whatsapp chatgpt claude gemini conversation conversations history messages messenger',
    fr: 'importer import exportation export exporte telegram whatsapp chatgpt claude gemini conversation conversations historique messages messagerie',
    es: 'importar importacion exportar exportacion telegram whatsapp chatgpt claude gemini conversacion conversaciones historial mensajes mensajeria',
    de: 'importieren import exportieren export telegram whatsapp chatgpt claude gemini unterhaltung unterhaltungen verlauf nachrichten messenger',
    pt: 'importar importacao exportar exportacao telegram whatsapp chatgpt claude gemini conversa conversas historico mensagens mensageiro',
    ru: 'импорт импортировать экспорт экспортировать телеграм ватсап чатгпт клод джемини переписка беседа история сообщения мессенджер',
    zh: '导入 导出 电报 聊天记录 对话记录 历史 消息 信使',
  },
  // The Synaptic P2P bridge: give a person you trust a vault, machine to
  // machine. No "send"/"share" verbs here — they belong to the vault and the
  // capture sentences (intentMatch.bench.test.ts) and would drag this window
  // onto every "envoyer mes pdf" line.
  p2p: {
    en: 'p2p peer peers synaptic bridge trust trusted contact contacts invite invitation collaborate collaborator colleague teammate',
    fr: 'p2p pair pairs synaptique pont confiance contact contacts invitation inviter collaborer collaborateur collegue coequipier',
    es: 'p2p pares sinaptico puente confianza contacto contactos invitacion invitar colaborar colaborador colega companero',
    de: 'p2p peer peers synaptisch brucke vertrauen kontakt kontakte einladung einladen zusammenarbeiten mitarbeiter kollege',
    pt: 'p2p pares sinaptico ponte confianca contato contatos convite convidar colaborar colaborador colega parceiro',
    ru: 'p2p пир пиры синаптический мост доверие контакт контакты приглашение пригласить сотрудничать коллега напарник',
    zh: 'p2p 对等 节点 突触 桥接 信任 联系人 邀请 协作 同事 伙伴',
  },
  // The 3D/2D graph of what memory holds and how it connects.
  neural: {
    en: 'map graph network neural nodes links connections topology visualize visualise constellation brain',
    fr: 'carte graphe reseau neural neurale noeuds liens connexions topologie visualiser constellation cerveau',
    es: 'mapa grafo red neuronal nodos enlaces conexiones topologia visualizar constelacion cerebro',
    de: 'karte graph netzwerk neuronal knoten verbindungen topologie visualisieren gehirn',
    pt: 'mapa grafo rede neural nos ligacoes conexoes topologia visualizar cerebro',
    ru: 'карта карту граф сеть нейронная узлы связи топология визуализация мозг',
    zh: '地图 图谱 网络 神经 节点 连接 拓扑 可视化 大脑',
  },
  // Images already in memory: browse them, search them by resemblance.
  gallery: {
    en: 'image images picture pictures photo photos gallery visual thumbnail screenshot browse',
    fr: 'image images photo photos galerie visuel vignette capture parcourir illustration',
    es: 'imagen imagenes foto fotos galeria visual miniatura captura mirar ver',
    de: 'bild bilder foto fotos galerie visuell vorschau bildschirmfoto ansehen',
    pt: 'imagem imagens foto fotos galeria visual miniatura captura ver',
    ru: 'изображение изображения фото фотографии галерея галерею снимок просмотр',
    zh: '图片 图像 照片 相册 画廊 缩略图 截图 查看',
  },
  // The local explorer (doc 174): folders of the machine, their films and
  // sounds. ⛔ No « folder / dossier / file / fichier »: the vault row owns
  // them (that is where a folder ENTERS memory), and a word reaching both
  // would propose the wrong window half the time. ⛔ No « son » in French:
  // it is also « his/her ». ⛔ No « browser / 浏览器 »: the capture browser.
  // ⛔ No « music / song / chanson »: « lance une chanson de jazz » is a music
  // cartridge's sentence, and it reached this window instead (the orb's real
  // router bench, 2026-10-23). The explorer plays a sound FILE; it is not a
  // music player.
  explorer: {
    en: 'explorer video videos movie movies clip clips drive disk',
    fr: 'explorateur video videos film films clip clips disque disques',
    es: 'explorador video videos pelicula peliculas clip clips disco',
    de: 'explorer video videos film filme clip clips laufwerk festplatte',
    pt: 'explorador video videos filme filmes clip clips disco',
    ru: 'проводник видео фильм фильмы клип клипы диск',
    zh: '资源管理器 视频 电影 磁盘 剪辑',
  },
  // The assistant's faces, the voices made for them and the desktops they go on (doc 181).
  // ⛔ No « voix / voice » alone: Settings › Voice and the Recorder answer it too, and a
  // word reaching three windows proposes the wrong one. ⛔ No « robot »: an agent is one.
  'avatar-studio': {
    en: 'avatar avatars face faces character persona',
    fr: 'avatar avatars visage visages personnage forge',
    es: 'avatar avatares rostro rostros cara personaje',
    de: 'avatar avatare gesicht gesichter figur',
    pt: 'avatar avatares rosto rostos personagem',
    ru: 'аватар аватары аватара аватару лицо лица персонаж',
    zh: '头像 虚拟形象 面孔 角色',
  },
  // The review panel (doc 196): a video an agent sent, approve or ask for changes.
  // ⛔ No « vidéo / video » alone: the explorer and the gallery answer it too.
  review: {
    en: 'review reviews approve approval retake',
    fr: 'relecture relectures valider validation retouche',
    es: 'revisión revisiones aprobar aprobación retoque',
    de: 'prüfung prüfungen freigeben freigabe',
    pt: 'revisão revisões aprovar aprovação',
    ru: 'проверка проверки одобрить одобрение',
    zh: '审阅 审核 通过 修改',
  },
  // The Films window (doc 200): where each piece of a film stands.
  // ⛔ No « vidéo / video » alone: the explorer, the gallery and the review answer it too.
  // Check a suspicious message (doc 243). Scam words only: no bare « message », « check » or
  // « vérifier », other windows answer them.
  'scam-check': {
    en: 'scam scams phishing smishing fraud swindle suspicious',
    fr: 'arnaque arnaques hameçonnage phishing escroquerie fraude suspect',
    es: 'estafa estafas fraude phishing timo sospechoso',
    de: 'betrug betrugsmasche phishing abzocke verdächtig',
    pt: 'golpe golpes fraude phishing burla suspeito',
    ru: 'мошенничество мошенник фишинг развод обман',
    zh: '诈骗 骗局 网络钓鱼 欺诈 可疑',
  },
  // PhoneBox on this computer (doc 263): its name and the phone or tablet as a remote. No bare
  // « téléphone » or « phone »: the voice and messaging windows answer them.
  phonebox: {
    en: 'phonebox tablet tablets remote remotes handset',
    fr: 'phonebox tablette tablettes télécommande télécommandes zapette',
    es: 'phonebox tableta tabletas mando mandos control',
    de: 'phonebox tablet tablets fernbedienung fernbedienungen handgerät',
    pt: 'phonebox tablet tablets controle controles comando',
    ru: 'phonebox планшет планшеты пульт пульты дистанционка',
    zh: 'phonebox 平板 平板电脑 遥控 遥控器 手持',
  },
  // EcoFlow batteries (doc 219). Brand + battery words; no bare "power", the models answer it.
  energy: {
    en: 'ecoflow battery batteries powerstation delta river solar generator',
    fr: 'ecoflow batterie batteries station énergie delta river solaire groupe',
    es: 'ecoflow batería baterías estación energía delta river solar generador',
    de: 'ecoflow batterie akku powerstation delta river solar stromspeicher',
    pt: 'ecoflow bateria baterias estação energia delta river solar gerador',
    ru: 'ecoflow батарея аккумулятор электростанция delta river солнечная',
    zh: 'ecoflow 电池 储能 电站 移动电源 太阳能',
  },
  // Video dubbing (doc 215). No bare "video" / "vidéo": the explorer, gallery and review answer it.
  'video-dub': {
    en: 'dubbing dub dubbed redub dubber',
    fr: 'doublage doubler doublé doubleur postsynchro',
    es: 'doblaje doblar doblado doblador redoblaje',
    de: 'synchronisation synchronisieren synchronfassung nachvertonung',
    pt: 'dublagem dublar dublado dublador',
    ru: 'дубляж дублировать озвучка переозвучка',
    zh: '配音 译制 译配 配音版',
  },
  'film-projects': {
    en: 'scenario scenarios films film projects storyboard montage soundtrack',
    fr: 'scénario scénarios films projets tournage montage bande son',
    es: 'guion guiones películas proyectos rodaje montaje banda sonora',
    de: 'drehbuch drehbücher filme filmprojekte dreh schnitt tonspur',
    pt: 'roteiro roteiros filmes projetos filmagem montagem trilha',
    ru: 'сценарий сценарии фильмы фильм проекты монтаж саундтрек',
    zh: '剧本 影片 电影 项目 剪辑',
  },
  // The encoding queue (doc 196 §20): a lighter copy of a film, under a size.
  'encode-queue': {
    en: 'encoding encode compress compression transcode',
    fr: 'encodage encoder compresser compression transcodage',
    es: 'codificación codificar comprimir compresión transcodificar',
    de: 'kodierung kodieren komprimieren kompression transkodieren',
    pt: 'codificação codificar comprimir compressão transcodificar',
    ru: 'кодирование кодировать сжатие сжать перекодирование',
    zh: '编码 压缩 转码 编码队列',
  },
  // VideoNote (doc 245): a note, a folder or a tag becomes a narrated video.
  // ⛔ No bare « video » / « note »: the explorer, the review and Notes answer them.
  // Nouns only: a verb (« raconter », « erzählen ») is said to the orb about anything.
  videonote: {
    en: 'videonote narration explainer voiceover',
    fr: 'videonote narration explicatif narrateur',
    es: 'videonote narración explicativo narrador',
    de: 'videonote erzählung erklärvideo erzähler',
    pt: 'videonote narração explicativo narrador',
    ru: 'videonote видеозаметка видеозаметку видеозаметки видеоконспект',
    zh: 'videonote 视频笔记 笔记视频 制作视频',
  },
  // The orb's notebook (doc 207): what the decision model flagged, the labels, the share.
  // ⛔ No notebook / carnet / cuaderno / caderno / блокнот / 笔记: Notes declares them,
  // and a shared word ties the two windows (measured: « Открой мои заметки » stopped
  // opening Notes while « метки » was here, Russian matches inside words).
  'orb-notebook': {
    // ⛔ Not « orb / orbe » alone, « router », « verification », « flags », 标签 (a
    // browser tab): each opened this window for a sentence that asked something else.
    en: 'labels labelling labeling crosscheck',
    fr: 'étiquettes étiqueter étiquetage signalements',
    es: 'etiquetas etiquetar etiquetado señalamientos',
    de: 'etiketten etikettieren gegenprüfung markierungen',
    pt: 'etiquetas etiquetar etiquetagem apontamentos',
    ru: 'сферы разметка размечать маршрутизатор',
    zh: '光球 标注 标记 路由',
  },
  // The Planches window (doc 211): slide series pushed by an agent, with versions.
  // ⛔ No « galerie / gallery » : that word is the explorer's Images tab (doc 174).
  series: {
    en: 'slides slide deck versions series storyboard',
    fr: 'planches planche diapositives versions serie',
    es: 'láminas lámina diapositivas versiones serie',
    de: 'folien foliensatz versionen serie',
    pt: 'pranchas slides versões série',
    ru: 'слайды слайд версии серия',
    zh: '幻灯片 版本 系列 演示',
  },
  // The Captures window (doc 220): screens annotated for coding agents.
  // ⛔ No « capture / screenshot »: the Images tab and the web capture hold them.
  // ⛔ No « screen / écran / pantalla / bildschirm / tela / экран / 屏幕 »: every
  // language says full screen with that word, and « affiche en plein écran »
  // opened this window instead of maximizing the front one (6 real orb turns,
  // replay of 2026-11-13, doc 207 §14).
  captures: {
    en: 'annotate annotated annotations marks markup feedback agents',
    fr: 'annoter annotées annotations marques retours agents',
    es: 'anotar anotadas anotaciones marcas comentarios agentes',
    de: 'annotieren anmerkungen markierungen rückmeldung agenten',
    pt: 'anotar anotações marcas comentários agentes',
    ru: 'аннотации разметка пометки отзывы агенты',
    zh: '标注 标记 反馈 智能体',
  },
  // The Code graph (doc 208 §5.12): a graphify project's graph, and who breaks if a function changes.
  // ⛔ No « graph / graphe / carte » alone: they reach the Neural Map, the memory's own graph.
  // ⛔ No « classes »: French folds it to « classe », the journal's sound-alike of « Atlas ».
  'code-graph': {
    en: 'code codebase graphify callers caller impact dependencies functions methods',
    fr: 'code graphify appelants appelant impact dependances fonctions methodes',
    es: 'codigo graphify llamadores impacto dependencias funciones metodos',
    de: 'quellcode graphify aufrufer auswirkung abhangigkeiten methoden',
    pt: 'codigo graphify chamadores impacto dependencias funcoes metodos',
    ru: 'код graphify вызовы зависимости функции методы',
    zh: '代码 调用者 影响 依赖 函数 方法 graphify',
  },
  // Making and editing images on a pan/zoom board.
  // ⛔ No « affiche » in French: it is also the verb « to show », and « affiche
  // le cœur » said to the orb opened this studio (field, 2026-10-13).
  'image-studio': {
    en: 'generate generation create draw drawing paint illustration studio edit editing retouch crop background sticker design poster',
    fr: 'generer generation creer dessiner dessin peindre illustration studio editer retoucher recadrer detourer fond autocollant sticker design',
    es: 'generar generacion crear dibujar dibujo pintar ilustracion estudio editar retocar recortar fondo pegatina cartel',
    de: 'erzeugen erstellen zeichnen malen illustration studio bearbeiten zuschneiden hintergrund aufkleber plakat',
    pt: 'gerar criar desenhar desenho pintar ilustracao estudio editar recortar fundo autocolante cartaz',
    ru: 'создать генерация рисовать рисунок иллюстрация студия редактировать обрезать фон наклейка',
    zh: '生成 创建 绘图 绘画 插图 工作室 编辑 裁剪 背景 贴纸 海报',
  },
  // A real browser whose pages you can put into memory on purpose.
  webcapture: {
    en: 'web browser internet page site url link capture clip save bookmark article research online',
    fr: 'web navigateur internet page site url lien capturer capture clipper sauvegarder favori article',
    es: 'web navegador internet pagina sitio url enlace capturar guardar favorito articulo investigacion',
    de: 'web browser internet seite webseite url link erfassen speichern lesezeichen artikel recherche',
    pt: 'web navegador internet pagina site url ligacao capturar guardar favorito artigo pesquisa',
    ru: 'веб браузер интернет страница сайт ссылка сохранить закладка статья',
    zh: '网页 浏览器 互联网 页面 网站 链接 捕获 保存 书签 文章',
  },
  // A read-only cosine lens over recent chronicles.
  'epiphany-viewer': {
    en: 'synapse similarity similar resemblance neighbour neighbor proximity lens cosine',
    fr: 'synapse similarite similaire ressemblance voisin voisinage proximite lentille cosinus',
    es: 'sinapsis similitud similar parecido vecino proximidad lente coseno',
    de: 'synapse ahnlichkeit ahnlich nachbar nahe linse',
    pt: 'sinapse similaridade similar semelhanca vizinho proximidade lente',
    ru: 'синапс сходство похожий сосед близость',
    zh: '突触 相似 相似度 邻近 类似',
  },
  // Overnight consolidation: bridges drawn between memories.
  'dream-state': {
    en: 'dream dreams sleep night consolidate consolidation bridge bridges connect insight overnight',
    fr: 'reve reves sommeil nuit consolider consolidation pont ponts relier nocturne intuition',
    es: 'sueno suenos dormir noche consolidar consolidacion puente puentes conectar nocturno',
    de: 'traum traume schlaf nacht konsolidieren brucke verbinden',
    pt: 'sonho sonhos dormir noite consolidar consolidacao ponte pontes ligar noturno',
    ru: 'сон сны ночь консолидация мост мосты связать',
    zh: '梦境 睡眠 夜间 巩固 桥梁 连接',
  },
  // The store: browse, install and update cartridges.
  mnemohub: {
    en: 'hub store shop marketplace cartridge cartridges app apps plugin plugins install download extension catalog catalogue',
    fr: 'hub magasin boutique marche cartouche cartouches app application applications plugin extension installer telecharger catalogue',
    es: 'hub tienda mercado cartucho cartuchos app aplicacion aplicaciones complemento instalar descargar catalogo',
    de: 'hub laden markt kassette app anwendung erweiterung installieren herunterladen katalog',
    pt: 'hub loja mercado cartucho aplicacao aplicacoes extensao instalar descarregar catalogo',
    ru: 'магазин каталог картридж приложение приложения расширение установить скачать',
    zh: '商店 市场 卡带 应用 插件 扩展 安装 下载 目录',
  },
  // Credits for inference, and the licence. NOT personal finance.
  wallet: {
    en: 'wallet credit credits balance licence license subscription billing spend cost usage quota key',
    fr: 'portefeuille credit credits solde licence abonnement facturation depense cout consommation quota cle',
    es: 'cartera credito creditos saldo licencia suscripcion facturacion gasto coste consumo cuota clave',
    de: 'brieftasche guthaben kredit lizenz abonnement abrechnung kosten verbrauch schlussel',
    pt: 'carteira credito creditos saldo licenca subscricao faturacao custo consumo quota chave',
    ru: 'кошелек кредит кредиты баланс лицензия подписка расход стоимость ключ',
    zh: '钱包 额度 余额 许可 订阅 账单 费用 用量 密钥',
  },
  // The last day of development: commits by zone, coding agents as robots (doc 158).
  chantier: {
    en: 'worksite roadmap commit commits agent agents robot robots feature features progress branch branches',
    fr: 'chantier roadmap commit commits agent agents robot robots fonctionnalite fonctionnalites avancement branche branches',
    es: 'obra roadmap commit commits agente agentes robot robots funcionalidad funcionalidades avance rama ramas',
    de: 'baustelle roadmap commit commits agent agenten roboter funktion funktionen fortschritt zweig',
    pt: 'obra roadmap commit commits agente agentes robo robos funcionalidade progresso ramo ramos',
    ru: 'стройка коммит коммиты агент агенты робот роботы функция прогресс ветка',
    zh: '工地 路线图 提交 代理 机器人 功能 进度 分支',
  },
  // The rolling log ring.
  'dev-logs': {
    en: 'log logs console debug trace output error errors stack developer',
    fr: 'log logs journal console debug trace sortie erreur erreurs developpeur',
    es: 'log logs registro consola depurar traza salida error errores desarrollador',
    de: 'log logs protokoll konsole fehler entwickler',
    pt: 'log logs registo consola depurar erro erros programador',
    ru: 'лог логи журнал консоль отладка ошибка ошибки разработчик',
    zh: '日志 控制台 调试 输出 错误 开发者',
  },
  // What is installed, what is running, what is wrong.
  'dev-diagnostics': {
    en: 'diagnostic diagnostics health status check problem broken slow performance troubleshoot repair engine model',
    fr: 'diagnostic diagnostics sante etat statut verifier probleme casse lent lenteur performance depanner reparer moteur modele',
    es: 'diagnostico diagnosticos salud estado comprobar problema roto lento rendimiento reparar motor modelo',
    de: 'diagnose zustand status prufen problem kaputt langsam leistung reparieren motor modell',
    pt: 'diagnostico saude estado verificar problema partido lento desempenho reparar motor modelo',
    ru: 'диагностика состояние статус проверить проблема сломано медленно производительность починить',
    zh: '诊断 状态 检查 问题 故障 缓慢 性能 修复 引擎 模型',
  },
  // Memory health: the vaults' state and the duplicate chronicles to merge or keep.
  governance: {
    en: 'health duplicate duplicates doublon governance cleanup clean merge redundant',
    fr: 'sante doublon doublons duplicata gouvernance nettoyer nettoyage fusionner redondant',
    es: 'salud duplicado duplicados gobernanza limpiar limpieza fusionar redundante',
    de: 'zustand duplikat duplikate dubletten bereinigen aufraumen zusammenfuhren',
    pt: 'saude duplicado duplicados governanca limpar limpeza fundir redundante',
    ru: 'здоровье дубликат дубликаты дубли очистка очистить объединить',
    zh: '健康 重复 重复项 清理 合并 冗余',
  },
};

/** The vocabulary for one widget in one language, or '' when there is none. */
export function vocabularyFor(id: string, lang: LangCode): string {
  const row = INTENT_VOCABULARY[id];
  if (!row) return '';
  // An absent row falls back to English rather than to nothing: a widget whose
  // translation was forgotten still answers to its English words, which is
  // strictly better than being unreachable. The drift test makes this dead code
  // for the builtins, and it is the live path for anything added later.
  return row[lang] ?? row.en ?? '';
}
