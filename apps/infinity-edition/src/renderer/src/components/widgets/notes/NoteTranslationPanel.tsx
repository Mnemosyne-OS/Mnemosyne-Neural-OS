// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState, useEffect, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import { buildNoteFrontmatter } from './NotesAppUtils';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';
import { CreditPacks } from '../wallet/CreditPacks';

/**
 * No chunk for this long means the model stopped answering. A streamed
 * inference has no ceiling of its own, and a sidecar that hung left the
 * button disabled on "Translating…" until the note was closed. Idle time,
 * not total time: a long note legitimately takes minutes, but never minutes
 * of silence.
 */
export const TRANSLATION_IDLE_MS = 90_000;

/**
 * Props for the NoteTranslationPanel component.
 */
export interface NoteTranslationPanelProps {
  /** The absolute path of the note to translate. */
  path: string;
  /** The markdown body content of the note. */
  markdown: string;
  /** Setter to update the markdown body content. */
  setMarkdown: (m: string) => void;
  /** The title of the note. */
  title: string;
  /** Setter to update the title of the note. */
  setTitle: (t: string) => void;
  /** The spine category (used for creating copy). */
  spine: string;
  /** Tags of the note (used for creating copy). */
  tags: string[];
  /** Callback to open another note by its path. */
  openNote?: (path: string) => void;
  /** Callback to trigger note save on disk. */
  onSave: (content?: string) => void;
  /** Localization function; `params` fills `{{name}}` placeholders. */
  t: (key: string, params?: Record<string, string | number>) => string;
}

/**
 * Renders the AI-powered note translation tools and settings form.
 *
 * @param props - Component properties
 */
export default function NoteTranslationPanel({
  path,
  markdown,
  setMarkdown,
  title,
  setTitle,
  spine,
  tags,
  openNote,
  onSave,
  t
}: NoteTranslationPanelProps) {
  const [targetLang, setTargetLang] = useState<string>('en');
  const [translationMode, setTranslationMode] = useState<'replace' | 'copy'>('copy');
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [translationStatus, setTranslationStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  /** The last run was refused for want of Mnemosyne credit: the packs show under its error. */
  const [creditRefused, setCreditRefused] = useState<CreditRefusal | null>(null);

  const translateCleanupRef = useRef<(() => void) | null>(null);

  /**
   * True from the moment the watchdog gives up on a stream until main has
   * acknowledged the abort. 🚨 `model.onChunk` is process-wide: a retry armed
   * while the first inference was still running heard the TAIL of the first
   * stream, received its `done`, and — in replace mode — wrote that fragment
   * over the whole note. Same shape as `useTranslator`'s translatingRef guard.
   */
  const abortingRef = useRef(false);

  useEffect(() => {
    return () => {
      if (translateCleanupRef.current) {
        translateCleanupRef.current();
      }
    };
  }, []);

  const finalizeTranslation = async (translatedText: string) => {
    if (!path || markdown === undefined || title === undefined) {
      setIsTranslating(false);
      return;
    }
    if (!translatedText.trim()) {
      // A model that answered with nothing used to end the run in silence —
      // the button came back and the note was unchanged, with no word why.
      setIsTranslating(false);
      setTranslationStatus({ type: 'error', message: t('notes.translationEmpty') });
      return;
    }

    try {
      const firstLineMatch = translatedText.match(/^#\s*(.*?)\r?\n/);
      let translatedTitle = title;
      let translatedMarkdown = translatedText;

      if (firstLineMatch && firstLineMatch[1]) {
        translatedTitle = firstLineMatch[1].trim();
        translatedMarkdown = translatedText.substring(firstLineMatch[0].length).trim();
      }

      if (translationMode === 'replace') {
        setTitle(translatedTitle);
        setMarkdown(translatedMarkdown);

        // The translation replaces the entire note: the save must write THAT,
        // not whatever copy the tab holds 100ms from now.
        setTimeout(() => onSave(translatedMarkdown), 100);

        setTranslationStatus({
          type: 'success',
          message: t('notes.translationSuccess')
        });
        setIsTranslating(false);
        setTimeout(() => setTranslationStatus(null), 4000);
      } else {
        const originalPath = path;
        const lastIndex = Math.max(originalPath.lastIndexOf('/'), originalPath.lastIndexOf('\\'));
        const dir = lastIndex !== -1 ? originalPath.substring(0, lastIndex) : '';
        const separator = originalPath.includes('\\') ? '\\' : '/';
        const cleanTitle = translatedTitle.replace(/[\\/:*?"<>|]/g, '').trim() || t('notes.untitled');
        const newPath = `${dir}${separator}${cleanTitle} (${targetLang.toUpperCase()}).md`;

        const frontmatter = buildNoteFrontmatter(translatedTitle, spine, tags || []);
        const fullContent = frontmatter + translatedMarkdown;

        const writeRes = await window.mnemo.dialog.writeFile(newPath, fullContent);
        if (writeRes.success) {
          window.dispatchEvent(new Event('mnemo-notes-meta-change'));
          
          setTranslationStatus({
            type: 'success',
            message: t('notes.translationSuccess')
          });
          setIsTranslating(false);
          setTimeout(() => setTranslationStatus(null), 4000);

          if (openNote) {
            setTimeout(() => {
              openNote(newPath);
            }, 100);
          }
        } else {
          setIsTranslating(false);
          setTranslationStatus({
            type: 'error',
            message: t('notes.translationError').replace('{error}', writeRes.error || 'unknown')
          });
        }
      }
    } catch (err) {
      setIsTranslating(false);
      setTranslationStatus({
        type: 'error',
        message: t('notes.translationError').replace('{error}', String(err))
      });
    }
  };

  const handleTranslate = async () => {
    if (!path || markdown === undefined || title === undefined) return;
    // The previous stream is being aborted and the button is still disabled:
    // a listener armed now would hear that stream's last chunks as its own.
    if (abortingRef.current) return;

    setIsTranslating(true);
    setTranslationStatus(null);
    setCreditRefused(null);

    const langNames: Record<string, string> = {
      en: 'English',
      fr: 'French',
      es: 'Spanish',
      de: 'German',
      it: 'Italian',
      pt: 'Portuguese',
      ja: 'Japanese',
      zh: 'Chinese',
      ru: 'Russian'
    };

    const targetLangName = langNames[targetLang] || targetLang;
    const docToTranslate = `# ${title}\n\n${markdown}`;

    const systemPrompt = `You are a high-performance expert translator.
Translate the Markdown document provided by the user into ${targetLangName}.

Follow these strict rules:
1. Return ONLY the translated document. Do not write any explanations, greetings, warnings, comments, or notes.
2. The first line of the document is the title, which is formatted as '# [Title]'. You MUST translate it and output it on the first line as '# [Translated Title]'.
3. Preserve all Markdown elements, formatting (bold, italic), lists, headers, mathematical formulas (LaTeX), and code blocks EXACTLY as they are.
4. Translate the actual text content inside markdown elements but DO NOT translate markdown tags, file paths, URLs, code block programming language keywords, or code symbols.
5. Do not modify or translate structural identifiers, inline properties, or key-value pairs if present.`;

    let accumulatedText = '';
    let unsub: () => void = () => {};

    // The watchdog is re-armed by every chunk: it fires on SILENCE only, so a
    // long translation that keeps arriving is never cut, and a sidecar that
    // hung is told about instead of holding the button forever.
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const stopWatching = () => {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };
    const armWatchdog = () => {
      stopWatching();
      idleTimer = setTimeout(() => {
        idleTimer = null;
        unsub();
        translateCleanupRef.current = null;
        setTranslationStatus({
          type: 'error',
          message: t('notes.translationTimeout', { seconds: TRANSLATION_IDLE_MS / 1000 }),
        });
        // Unsubscribing only stops LISTENING; the inference is still running
        // in main. Abort it, and hand the button back once main has said so —
        // a retry armed before that hears the abandoned stream's tail.
        abortingRef.current = true;
        window.mnemo.model.abort()
          .catch((err: unknown) => {
            console.error('[NoteTranslation] abort failed — the stream may still be running:', err);
          })
          .finally(() => {
            abortingRef.current = false;
            setIsTranslating(false);
          });
      }, TRANSLATION_IDLE_MS);
    };

    unsub = window.mnemo.model.onChunk((chunk: { text: string; done: boolean }) => {
      if (chunk.done) {
        stopWatching();
        unsub();
        translateCleanupRef.current = null;
        finalizeTranslation(accumulatedText);
        return;
      }
      if (chunk.text) {
        accumulatedText += chunk.text;
      }
      armWatchdog();
    });
    armWatchdog();

    translateCleanupRef.current = () => {
      stopWatching();
      unsub();
    };

    try {
      const res = (await window.mnemo.model.infer({
        prompt: docToTranslate,
        systemPrompt,
        stream: true,
        temperature: 0.2,
        maxTokens: 4096,
      })) as { success?: boolean; error?: string; errorCode?: string } | undefined;

      if (res && res.success === false) {
        stopWatching();
        unsub();
        translateCleanupRef.current = null;
        setIsTranslating(false);
        setCreditRefused(creditRefusalOf(res.errorCode));
        setTranslationStatus({
          type: 'error',
          message: t('notes.translationError').replace('{error}', res.error || 'unknown'),
        });
      }
    } catch (err) {
      stopWatching();
      unsub();
      translateCleanupRef.current = null;
      setIsTranslating(false);
      setTranslationStatus({
        type: 'error',
        message: t('notes.translationError').replace('{error}', String(err)),
      });
    }
  };

  return (
    <>
      <div style={{
        fontSize: '11px',
        color: 'var(--text-secondary)',
        fontWeight: 600,
        textTransform: 'uppercase',
        letterSpacing: '0.05em',
        borderBottom: '1px solid rgba(255,255,255,0.05)',
        paddingBottom: '4px',
        marginTop: '12px'
      }}>
        {t('notes.translation')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {/* Target Language Dropdown */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
            {t('notes.targetLanguage')}
          </label>
          <select
            value={targetLang}
            onChange={e => setTargetLang(e.target.value)}
            style={{
              background: 'var(--bg-void)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '6px',
              color: 'var(--text-primary)',
              fontSize: '12px',
              padding: '6px 10px',
              outline: 'none',
              cursor: 'pointer',
              width: '100%'
            }}
          >
            <option value="en">English (EN)</option>
            <option value="fr">Français (FR)</option>
            <option value="es">Español (ES)</option>
            <option value="de">Deutsch (DE)</option>
            <option value="it">Italiano (IT)</option>
            <option value="pt">Português (PT)</option>
            <option value="ja">日本語 (JA)</option>
            <option value="zh">中文 (ZH)</option>
            <option value="ru">Русский (RU)</option>
          </select>
        </div>

        {/* Mode Dropdown */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
            {t('notes.translationMode')}
          </label>
          <select
            value={translationMode}
            onChange={e => setTranslationMode(e.target.value as 'replace' | 'copy')}
            style={{
              background: 'var(--bg-void)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '6px',
              color: 'var(--text-primary)',
              fontSize: '12px',
              padding: '6px 10px',
              outline: 'none',
              cursor: 'pointer',
              width: '100%'
            }}
          >
            <option value="copy">{t('notes.translationModeCopy')}</option>
            <option value="replace">{t('notes.translationModeReplace')}</option>
          </select>
        </div>

        {/* Translate Button */}
        <button
          onClick={handleTranslate}
          disabled={isTranslating}
          style={{
            background: isTranslating ? 'rgba(255, 255, 255, 0.05)' : 'var(--accent-info-bg, rgba(100, 160, 255, 0.08))',
            border: isTranslating ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid var(--accent-info-border, rgba(100, 160, 255, 0.18))',
            borderRadius: '6px',
            color: isTranslating ? 'var(--text-muted)' : 'var(--text-primary)',
            fontSize: '12px',
            padding: '8px 12px',
            cursor: isTranslating ? 'not-allowed' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            transition: 'all 120ms',
            fontWeight: 500,
            width: '100%',
            marginTop: '4px'
          }}
          onMouseEnter={e => {
            if (!isTranslating) {
              e.currentTarget.style.background = 'var(--accent-info-bg-hover, rgba(100, 160, 255, 0.15))';
              e.currentTarget.style.borderColor = 'var(--accent-info-border-hover, rgba(100, 160, 255, 0.3))';
            }
          }}
          onMouseLeave={e => {
            if (!isTranslating) {
              e.currentTarget.style.background = 'var(--accent-info-bg, rgba(100, 160, 255, 0.08))';
              e.currentTarget.style.borderColor = 'var(--accent-info-border, rgba(100, 160, 255, 0.18))';
            }
          }}
        >
          <Sparkles size={13} style={{ color: isTranslating ? 'var(--text-muted)' : 'var(--synapse-pink, #ff007f)' }} />
          {isTranslating ? (t('notes.translatingProgress')) : (t('notes.translateBtn'))}
        </button>

        {/* Status Message */}
        {translationStatus && (
          <div style={{
            fontSize: '11px',
            color: translationStatus.type === 'success' ? 'var(--accent-success-text)' : 'var(--accent-danger-text)',
            padding: '4px 6px',
            borderRadius: '4px',
            background: 'var(--bg-void)',
            textAlign: 'center',
            marginTop: '4px',
            border: translationStatus.type === 'success' ? '1px solid var(--accent-success-border)' : '1px solid var(--accent-danger-border)'
          }}>
            {translationStatus.message}
          </div>
        )}
        {translationStatus?.type === 'error' && creditRefused && (
          <div data-testid="note-translation-credit-packs">
            <CreditPacks />
          </div>
        )}
      </div>
    </>
  );
}
