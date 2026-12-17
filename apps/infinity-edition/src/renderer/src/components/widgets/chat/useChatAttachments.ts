// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatAttachments — owns the chat composer's attachment state + handlers.
 *
 * Extracted from ChatWidget: the attachment list, the hidden <input type=file>
 * ref, and every way an attachment enters (picker, paste, document extract) or
 * leaves. Media (image/video) is read as a base64 attachment; documents are text-
 * extracted in main. The widget still owns capability-filtering (`caps`) at send
 * time — this hook only collects.
 *
 * @module chat/useChatAttachments
 */
import { useRef, useState, useCallback, useEffect } from 'react';
import type { ChatAttachment } from './chatTypes';
import { dataUrlToMediaAttachment, readFileAsMediaAttachment, DOC_EXTS } from './attachmentUtils';
import { readImageAsDataUrl } from '../../../lib/ipcTimeout';
import { ATTACH_DOCUMENT_EVENT, type AttachDocumentDetail } from '../../../lib/chatDocumentDoor';
import { MNEMO_IMAGES_MIME, type MnemoImageRef } from '../../../lib/mnemoImagesDrag';
/** Vision requests carry whole images inline — a bounded collection, said out loud. */
const MAX_DROPPED_COLLECTION = 12;

export interface ChatAttachmentsApi {
  attachments: ChatAttachment[];
  setAttachments: React.Dispatch<React.SetStateAction<ChatAttachment[]>>;
  /** Ref for the hidden <input type="file"> the media picker triggers. */
  mediaInputRef: React.RefObject<HTMLInputElement>;
  openMediaPicker: (accept: 'image/*' | 'video/*') => void;
  onMediaInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  attachDocument: () => Promise<void>;
  removeAttachment: (index: number) => void;
  onInputPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  /** Drop on the composer: files and dragged data-URL images become attachments. */
  onInputDrop: (e: React.DragEvent<HTMLTextAreaElement>) => void;
}

type SetAttachments = React.Dispatch<React.SetStateAction<ChatAttachment[]>>;

/** Read each image or video file as an attachment; anything else is skipped. */
async function addMedia(setAttachments: SetAttachments, files: File[]): Promise<void> {
  for (const f of files) {
    if (!f.type.startsWith('image/') && !f.type.startsWith('video/')) continue;
    try {
      const att = await readFileAsMediaAttachment(f);
      setAttachments(prev => [...prev, att]);
    } catch (err) {
      console.error('[chat] media attach failed:', err);
    }
  }
}

/** Open the hidden file input for one kind of media. */
function openPicker(mediaInputRef: React.RefObject<HTMLInputElement>, accept: 'image/*' | 'video/*'): void {
  const el = mediaInputRef.current;
  if (!el) return;
  el.accept = accept;
  el.click();
}

/** Pick a document and attach the text main extracted from it. */
async function pickDocument(setAttachments: SetAttachments): Promise<void> {
  try {
    const path = await window.mnemo.dialog?.selectFile?.([{ name: 'Documents', extensions: DOC_EXTS }]);
    if (!path) return;
    const res = await window.mnemo.conversation.extractDocument(path);
    if (res?.success && res.data) {
      const { name, text, truncated } = res.data;
      setAttachments(prev => [...prev, { kind: 'document', name, text, truncated }]);
    } else {
      console.error('[chat] document extract failed:', res?.error);
    }
  } catch (err) {
    console.error('[chat] attachDocument error:', err);
  }
}

/** A paste on the composer: media files first, else an image's data: src. */
function pasteInto(
  e: React.ClipboardEvent<HTMLTextAreaElement>,
  addMediaFiles: (files: File[]) => Promise<void>,
  setAttachments: SetAttachments,
): void {
  const items = e.clipboardData?.items;
  if (!items) return;
  const media: File[] = [];
  for (const it of items) {
    if (it.kind === 'file' && (it.type.startsWith('image/') || it.type.startsWith('video/'))) {
      const f = it.getAsFile();
      if (f) media.push(f);
    }
  }
  if (media.length) { e.preventDefault(); addMediaFiles(media); return; }
  // An image copied inside the app travels as TEXT (its data: src) — it must
  // become a thumbnail the model actually sees, never a base64 dump in the
  // input (field 2026-08-24).
  const att = dataUrlToMediaAttachment(e.clipboardData?.getData('text/plain') ?? '');
  if (att) { e.preventDefault(); setAttachments(prev => [...prev, att]); }
}

/** Attach a gallery selection: full-res pixels via the read IPC, the stored
 *  thumb as fallback when the original is too big or unreadable. */
async function attachCollection(setAttachments: SetAttachments, refs: MnemoImageRef[]): Promise<void> {
  const kept = refs.slice(0, MAX_DROPPED_COLLECTION);
  if (refs.length > kept.length) {
    console.warn(`[chat] image collection capped at ${MAX_DROPPED_COLLECTION} (${refs.length} dropped in)`);
  }
  for (const ref of kept) {
    const full = await readImageAsDataUrl(ref.filePath); // bounded (rule 9), null on failure
    let att: ChatAttachment | null = full ? dataUrlToMediaAttachment(full, ref.fileName) : null;
    if (!att && ref.thumbDataUrl) att = dataUrlToMediaAttachment(ref.thumbDataUrl, ref.fileName);
    const settled = att;
    if (settled) setAttachments(prev => [...prev, settled]);
    else console.warn('[chat] collection item skipped (unreadable and no thumb):', ref.filePath);
  }
}

/** A drop on the composer: a gallery selection, media files, or a dragged thumbnail. */
function dropInto(
  e: React.DragEvent<HTMLTextAreaElement>,
  addMediaFiles: (files: File[]) => Promise<void>,
  attachImageCollection: (refs: MnemoImageRef[]) => Promise<void>,
  setAttachments: SetAttachments,
): void {
  const dt = e.dataTransfer;
  if (!dt) return;
  // A gallery SELECTION (multi-image) travels as its own payload.
  const collection = dt.getData(MNEMO_IMAGES_MIME);
  if (collection) {
    e.preventDefault();
    try {
      const refs = JSON.parse(collection) as MnemoImageRef[];
      if (Array.isArray(refs) && refs.length) void attachImageCollection(refs);
    } catch (err) {
      console.warn('[chat] bad image-collection payload:', err);
    }
    return;
  }
  const files = Array.from(dt.files ?? []).filter(
    f => f.type.startsWith('image/') || f.type.startsWith('video/'));
  if (files.length) { e.preventDefault(); addMediaFiles(files); return; }
  // A thumbnail dragged from the gallery/viewer drops its data: src as text.
  const text = dt.getData('text/uri-list') || dt.getData('text/plain') || '';
  const att = dataUrlToMediaAttachment(text, 'dropped-image');
  if (att) { e.preventDefault(); setAttachments(prev => [...prev, att]); }
}

/**
 * @param widgetId - This chat's id: routed deliveries (images, documents) carry it.
 * @param onDraft - Receives the draft that came with a routed document (doc 214
 *   D9); the widget owns the composer, this hook only collects attachments.
 */
export function useChatAttachments(widgetId?: string, onDraft?: (draft: string) => void): ChatAttachmentsApi {
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  // Read at delivery time, so a new callback each render does not resubscribe.
  const onDraftRef = useRef(onDraft);
  onDraftRef.current = onDraft;

  const addMediaFiles = useCallback((files: File[]): Promise<void> => addMedia(setAttachments, files), []);

  const openMediaPicker = useCallback((accept: 'image/*' | 'video/*') => {
    openPicker(mediaInputRef, accept);
  }, []);

  const onMediaInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length) addMediaFiles(files);
    e.target.value = ''; // allow re-selecting the same file
  }, [addMediaFiles]);

  const attachDocument = useCallback((): Promise<void> => pickDocument(setAttachments), []);

  const removeAttachment = useCallback((index: number) => {
    setAttachments(prev => prev.filter((_, i) => i !== index));
  }, []);

  const onInputPaste = useCallback((e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    pasteInto(e, addMediaFiles, setAttachments);
  }, [addMediaFiles]);

  const attachImageCollection = useCallback((refs: MnemoImageRef[]): Promise<void> => attachCollection(setAttachments, refs), []);

  // « Envoyer au chat » from the gallery's context menu rides this event —
  // the same attachment path as a drag, without the drag. ROUTED: the canvas
  // claims the unrouted broadcast and re-dispatches with the ONE target chat's
  // id (review 2026-08-24: every open chat used to attach the collection).
  useEffect(() => {
    if (!widgetId) return;
    const onAttach = (e: Event): void => {
      const detail = (e as CustomEvent<{ images?: MnemoImageRef[]; targetId?: string }>).detail;
      if (detail?.targetId !== widgetId) return; // unrouted = the router's; routed elsewhere = not ours
      const refs = detail.images;
      if (Array.isArray(refs) && refs.length) void attachImageCollection(refs);
    };
    window.addEventListener('mnemo:attach-images', onAttach);
    return () => window.removeEventListener('mnemo:attach-images', onAttach);
  }, [attachImageCollection, widgetId]);

  // [DOC-214 D9] A document handed over by an app (the Translator's report):
  // ROUTED by the canvas like the images, so exactly one chat takes it. It
  // becomes an ordinary document attachment; its draft goes to the composer.
  // Nothing is sent: the person reads, edits, presses Send.
  useEffect(() => {
    if (!widgetId) return;
    const onDocument = (e: Event): void => {
      const detail = (e as CustomEvent<AttachDocumentDetail>).detail;
      if (detail?.targetId !== widgetId) return;
      const doc = detail.document;
      if (!doc || typeof doc.name !== 'string' || typeof doc.text !== 'string' || !doc.text.trim()) {
        console.warn('[chat] a routed document had no name or no text, not attached');
        return;
      }
      setAttachments(prev => [...prev, { kind: 'document', name: doc.name, text: doc.text, truncated: doc.truncated === true }]);
      if (typeof detail.draft === 'string' && detail.draft.trim()) onDraftRef.current?.(detail.draft);
    };
    window.addEventListener(ATTACH_DOCUMENT_EVENT, onDocument);
    return () => window.removeEventListener(ATTACH_DOCUMENT_EVENT, onDocument);
  }, [widgetId]);

  const onInputDrop = useCallback((e: React.DragEvent<HTMLTextAreaElement>) => {
    dropInto(e, addMediaFiles, attachImageCollection, setAttachments);
  }, [addMediaFiles, attachImageCollection]);

  return {
    attachments, setAttachments, mediaInputRef,
    openMediaPicker, onMediaInputChange, attachDocument, removeAttachment, onInputPaste, onInputDrop,
  };
}
