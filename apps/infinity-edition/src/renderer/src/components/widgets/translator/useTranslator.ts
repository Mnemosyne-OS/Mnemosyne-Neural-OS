// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * State and actions for the Translator widget — model selection,
 * streaming translation, file import/export, drag&drop, clipboard.
 */
import { useEffect, useRef, useState } from 'react';
import { LANGUAGES, type TranslatorConfig } from './translatorTypes';
import { copyToClipboard as copyText } from '../../../utils/clipboard';
import { LLM_LOCAL_OPTIONS } from '../../settings/api/models.catalog';
import { currentLang, useI18n } from '../../../i18n/useI18n';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';

/**
 * Owns the full translator state machine and returns it with its actions.
 */
export function useTranslator() {
  const { t } = useI18n();
  const [sourceText, setSourceText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [sourceLang, setSourceLang] = useState('auto');
  // Into the reader's own language (it was French for everyone).
  const [targetLang, setTargetLang] = useState<string>(() => currentLang());
  const [activeModel, setActiveModel] = useState('system');
  const [installedModels, setInstalledModels] = useState<{ id: string; name?: string }[]>([]);
  const [config, setConfig] = useState<TranslatorConfig | null>(null);

  const [isTranslating, setIsTranslating] = useState(false);
  const [pipelineStage, setPipelineStage] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  /**
   * A translation refused for want of Mnemosyne credit (read from the RAW
   * `errorCode`), tied to the error line it produced: the widget draws the
   * packs under `error` only while that line is the one shown. Any other error
   * (a file import, a model switch) replaces the line and the packs go with it.
   */
  const [creditBlock, setCreditBlock] = useState<{ refusal: CreditRefusal; error: string } | null>(null);
  const creditRefused = creditBlock && creditBlock.error === error ? creditBlock.refusal : null;

  // Guards the active stream's chunk/stage subscription. Also read by
  // handleTranslate to tear down a still-open subscription before opening a
  // new one — see the guard at the top of handleTranslate for why that matters.
  const cleanupRef = useRef<(() => void) | null>(null);
  // A synchronous re-entrancy lock for handleTranslate. `isTranslating` state
  // cannot serve this role: two calls fired in the same tick (a genuinely
  // simultaneous double-click, or two callers racing) both close over the
  // SAME pre-update `isTranslating` value, since a state setter never mutates
  // the variable already captured by an in-flight closure — only a ref reads
  // back what the previous call just wrote, synchronously.
  const translatingRef = useRef(false);

  // Load configuration and models list on mount. Guarded against the promise
  // landing after unmount (closing the widget mid-fetch used to still call
  // setState on it, the classic "no cleanup" leak Rule 10 is about — these
  // are one-shot fetches rather than a subscription, but the same discipline
  // applies).
  useEffect(() => {
    let cancelled = false;

    window.mnemo.model.getConfig().then((cfg) => {
      if (cancelled) return;
      const c = cfg as TranslatorConfig;
      setConfig(c);
      if (c.mode === 'local') {
        setActiveModel(c.local?.activeModel ?? 'system');
      } else {
        setActiveModel(c.cloud?.model ?? c.cloud?.provider ?? 'system');
      }
    }).catch((err) => {
      console.error('[useTranslator] getConfig failed:', err);
    });

    window.mnemo.model.getInstalled().then((models) => {
      if (cancelled) return;
      setInstalledModels((models || []) as { id: string; name?: string }[]);
    }).catch((err) => {
      console.error('[useTranslator] getInstalled failed:', err);
    });

    return () => {
      cancelled = true;
      if (cleanupRef.current) cleanupRef.current();
    };
  }, []);

  const handleModelChange = async (modelId: string) => {
    try {
      setError(null);
      setActiveModel(modelId);

      // Second copy of the same routing decision — the chat had one too, and both
      // were frozen lists of ten ids that the 2026-08 catalogue refresh silently
      // invalidated (new models routed to the cloud while reporting local). The chat
      // now asks the registry through the main process; the renderer cannot import
      // it, so this reads the displayed catalogue instead, which modelCatalogDrift
      // keeps in step with the registry.
      const isLocalId = (id: string) =>
        id.startsWith('custom-') || LLM_LOCAL_OPTIONS.some(o => String(o.value) === id);

      const newCfg = { ...config };
      if (modelId === 'system') {
        // Do nothing, keep original system config or reload it
        window.mnemo.model.reloadConfig().then(() => {
          window.mnemo.model.getConfig().then(cfg => setConfig(cfg as TranslatorConfig));
        }).catch((err) => {
          console.error('[useTranslator] reloadConfig failed:', err);
        });
        setSuccess(t('translatorTool.restoredDefault'));
        setTimeout(() => setSuccess(null), 3000);
        return;
      }

      if (isLocalId(modelId)) {
        newCfg.mode = 'local';
        newCfg.llmModel = modelId;
        newCfg.local = { ...newCfg.local, activeModel: modelId, engine: 'node-llama-cpp' };
      } else {
        newCfg.mode = 'cloud';
        newCfg.llmModel = modelId;
        const UI_TO_PROVIDER: Record<string, string> = {
          'vertex-llm':       'vertex',
          'gemini':           'gemini',
          'gemini-2.5-pro':   'gemini',
          'gemini-2.5-flash': 'gemini',
          'gpt4o':            'openai',
          'gpt-4o':           'openai',
          'gpt-4o-mini':      'openai',
          'claude':           'anthropic',
          'claude-3-5-sonnet': 'anthropic',
          'claude-3-haiku':   'anthropic',
          'groq':             'groq',
          'llama-3.3-70b':    'groq',
          'mistral-large':    'mistral',
          'mistral':          'mistral',
          'grok-2':           'grok',
          'grok':             'grok',
          'minimax-m2-her':   'minimax',
          'minimax-m2':       'minimax',
          'deepseek':         'deepseek',
        };
        const provider = UI_TO_PROVIDER[modelId] ?? 'gemini';
        newCfg.cloud = { ...newCfg.cloud, provider, model: modelId };
      }

      await window.mnemo.model.saveConfig(newCfg);
      setConfig(newCfg);
      setSuccess(t('translatorTool.modelActive', { model: modelId }));
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      console.error('[useTranslator] handleModelChange failed:', err);
      setError(t('translatorTool.modelSetFailed', { error: String(err) }));
      setTimeout(() => setError(null), 4000);
    }
  };

  const handleTranslate = async () => {
    if (!sourceText.trim()) return;
    // A translation already streaming owns a live `window.mnemo.model.onChunk`
    // subscription (see below). Without this guard, a second call — a fast
    // double-click, since the caller has no way to disable its own button
    // between renders — opened a SECOND subscription while the first stayed
    // registered (its own 'done' hadn't fired yet), and `cleanupRef.current`
    // was overwritten, losing the ability to ever unsubscribe the first one.
    // Both listeners then received every chunk from BOTH inferences, so the
    // first (stale) translation's tokens kept getting appended into the
    // second's `translatedText` — a stale response clobbering a newer one.
    if (translatingRef.current) return;
    translatingRef.current = true;
    // Defensive: tear down any subscription a previous call left behind
    // (e.g. one that errored before reaching its own unsub calls below).
    if (cleanupRef.current) { cleanupRef.current(); cleanupRef.current = null; }

    setIsTranslating(true);
    setTranslatedText('');
    setPipelineStage(t('translatorTool.stageInitializing'));
    setError(null);
    setCreditBlock(null);

    const sourceLangName = sourceLang === 'auto'
      ? 'automatically detected language'
      : LANGUAGES.find(l => l.code === sourceLang)?.name ?? sourceLang;

    const targetLangName = LANGUAGES.find(l => l.code === targetLang)?.name ?? targetLang;

    // An instruction for the model, not UI copy — always sent in English
    // regardless of interface language, like every other system prompt in
    // this app's model layer.
    const systemPrompt = `You are a high-performance expert translator.
Translate the text provided by the user from ${sourceLangName} into ${targetLangName}.
Follow these strict rules:
1. Return ONLY the translation. Do not write any explanations, greetings, warnings, comments, or notes.
2. Preserve all Markdown elements, formatting (bold, italic), lists, headers, mathematical formulas (LaTeX), and code blocks EXACTLY as they are.
3. Translate the actual text content inside markdown elements but DO NOT translate markdown tags, file paths, URLs, code block programming language keywords, or code symbols.`;

    // Subscribe to stream chunks
    const unsub = window.mnemo.model.onChunk((chunk: { text: string; done: boolean }) => {
      if (chunk.done) {
        translatingRef.current = false;
        setIsTranslating(false);
        setPipelineStage(null);
        unsub();
        return;
      }
      if (chunk.text) {
        setPipelineStage(t('translatorTool.stageTranslating'));
        setTranslatedText(prev => prev + chunk.text);
      }
    });

    const unsubStage = window.mnemo.model.onStage ? window.mnemo.model.onStage((stage: { stage: string }) => {
      setPipelineStage(stage.stage);
    }) : () => {};

    cleanupRef.current = () => { unsub(); unsubStage(); };

    try {
      const res = await window.mnemo.model.infer({
        prompt: sourceText,
        systemPrompt,
        stream: true,
        temperature: 0.2, // low temperature for precise translation
        maxTokens: 4096,
      }) as { success?: boolean; error?: string; errorCode?: string } | undefined;

      if (res && res.success === false) {
        translatingRef.current = false;
        const line = res.error ?? t('translatorTool.engineError');
        const refusal = creditRefusalOf(res.errorCode);
        setError(line);
        setCreditBlock(refusal ? { refusal, error: line } : null);
        setIsTranslating(false);
        setPipelineStage(null);
        unsub();
        unsubStage();
      }
    } catch (err) {
      translatingRef.current = false;
      console.error('[useTranslator] handleTranslate failed:', err);
      setError(String(err));
      setIsTranslating(false);
      setPipelineStage(null);
      unsub();
      unsubStage();
    }
  };

  const handleImportFile = async () => {
    try {
      const filePath = await window.mnemo.dialog.selectFile([
        { name: 'Markdown / Text Files', extensions: ['md', 'txt'] }
      ]);
      if (!filePath) return;

      const res = await window.mnemo.dialog.readFile(filePath);
      if (res.success && res.content !== undefined) {
        setSourceText(res.content);
        setSuccess(t('translatorTool.loadedFile', { name: filePath.split('\\').pop() ?? filePath }));
        setTimeout(() => setSuccess(null), 3000);
      } else {
        setError(res.error ?? t('translatorTool.readFileFailed'));
        setTimeout(() => setError(null), 4000);
      }
    } catch (err) {
      console.error('[useTranslator] handleImportFile failed:', err);
      setError(String(err));
      setTimeout(() => setError(null), 4000);
    }
  };

  const handleExportFile = async () => {
    if (!translatedText) return;
    try {
      const filePath = await window.mnemo.dialog.showSaveDialog({
        defaultPath: 'translated_document.md'
      });
      if (!filePath) return;

      const res = await window.mnemo.dialog.writeFile(filePath, translatedText);
      if (res.success) {
        setSuccess(t('translatorTool.savedTo', { name: filePath.split('\\').pop() ?? filePath }));
        setTimeout(() => setSuccess(null), 3000);
      } else {
        setError(res.error ?? t('translatorTool.saveFailed'));
        setTimeout(() => setError(null), 4000);
      }
    } catch (err) {
      console.error('[useTranslator] handleExportFile failed:', err);
      setError(String(err));
      setTimeout(() => setError(null), 4000);
    }
  };

  const handleSwapLanguages = () => {
    if (sourceLang === 'auto') return;
    const temp = sourceLang;
    setSourceLang(targetLang);
    setTargetLang(temp);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) {
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (ext === 'md' || ext === 'txt') {
        const reader = new FileReader();
        reader.onload = (event) => {
          if (event.target?.result) {
            setSourceText(event.target.result as string);
            setSuccess(t('translatorTool.loadedFile', { name: file.name }));
            setTimeout(() => setSuccess(null), 3000);
          }
        };
        reader.onerror = () => {
          console.error('[useTranslator] handleDrop FileReader failed:', reader.error);
          setError(t('translatorTool.readFileFailed'));
          setTimeout(() => setError(null), 4000);
        };
        reader.readAsText(file);
      } else {
        setError(t('translatorTool.unsupportedFileType'));
        setTimeout(() => setError(null), 4000);
      }
    }
  };

  const copyToClipboard = async (text: string) => {
    if (!(await copyText(text))) return;
    setSuccess(t('translatorTool.copied'));
    setTimeout(() => setSuccess(null), 2000);
  };

  // Character/word count helpers
  const getCounts = (text: string) => {
    const chars = text.length;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return t('translatorTool.counts', { chars, words });
  };


  return {
    sourceText, setSourceText,
    translatedText, setTranslatedText,
    sourceLang, setSourceLang,
    targetLang, setTargetLang,
    activeModel, installedModels, config,
    isTranslating, pipelineStage, isDragOver, error, success, creditRefused,
    handleModelChange, handleTranslate, handleImportFile, handleExportFile,
    handleSwapLanguages, handleDragOver, handleDragLeave, handleDrop,
    copyToClipboard, getCounts,
  };
}
