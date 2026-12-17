// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React from 'react';

export interface NoteFile {
  name: string;
  path: string;
  isDirectory: boolean;
  sizeBytes?: number;
  mtime?: number;
  ctime?: number;
}

export interface parsedNote {
  title: string;
  spine: string;
  tags: string[];
  markdown: string;
  rawFrontmatter: string;
}

export interface NoteTab {
  id: string; // filePath or special view key (e.g. 'special:kanban')
  type: 'note' | 'kanban' | 'mindmap' | 'neuralmap';
  title: string;
  path?: string;
  spine?: string;
  tags?: string[];
  /** Header lines this app does not edit (another tool's properties), written back as read. */
  frontmatterExtra?: string;
  markdown?: string;
  isDirty?: boolean;
  isEditing?: boolean;
}

export function getSpineTypes(): string[] {
  try {
    const stored = localStorage.getItem('mnemo:spine_types');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.error("Failed to load custom spine types", e);
  }
  return [
    'IDEATIONAL', 'RESONANCE', 'EMOTION', 'DREAM',
    'BUGFIX', 'THEOREME', 'ARCHITECTURE', 'EPIPHANY'
  ];
}

// Mutated in place by refreshSpineTypes() — binding itself never reassigned.
export const SPINE_TYPES = getSpineTypes();

export function refreshSpineTypes(): void {
  const updated = getSpineTypes();
  SPINE_TYPES.length = 0;
  SPINE_TYPES.push(...updated);
}

export const NOTE_TEMPLATES = [
  {
    name: 'Empty Note',
    description: 'Clean default markdown document',
    // No spine: a blank note carries no intent yet — the scan engine
    // classifies it from what gets written. Themed templates below DO
    // declare one, because the template itself is the intent.
    spine: '',
    tags: [],
    content: '\nWrite your thoughts here. Click any line to edit in-place.\nUse double brackets like [[Existing Note]] to link your ideas.\n'
  },
  {
    name: 'Project Plan',
    description: 'Structure for scoping and tracking deliverables',
    spine: 'ARCHITECTURE',
    tags: ['project', 'roadmap'],
    content: '\n## Goals & Objectives\n- Goal 1...\n- Goal 2...\n\n## Deliverables\n- [ ] Phase 1: Research & Scope\n- [ ] Phase 2: Implementation\n- [ ] Phase 3: Validation & Deploy\n\n## Architecture Notes\nWrite technical descriptions, constraints, and packages layout here.\n'
  },
  {
    name: 'Meeting Minutes',
    description: 'Record discussions, attendees, and action items',
    spine: 'RESONANCE',
    tags: ['meeting', 'minutes'],
    content: '\n**Date**: {{DATE}}\n**Attendees**: \n- [Attendee 1]\n- [Attendee 2]\n\n## Agenda\n1. Topic A\n2. Topic B\n\n## Discussion Notes\n- Brief summaries of key decisions...\n\n## Action Items\n- [ ] Task 1 (Assignee)\n- [ ] Task 2 (Assignee)\n'
  },
  {
    name: 'Epiphany Log',
    description: 'Document sudden cognitive or semantic breakthroughs',
    spine: 'EPIPHANY',
    tags: ['epiphany', 'insight'],
    content: '\n## Core Realization\nExplain the sudden breakthrough or paradigm shift in detail here.\n\n## Connections\n- Connects to [[Concept A]]\n- Triggered by [[Chronicle B]]\n\n## Resonance Analysis\nWhat are the next conceptual nodes that should be analyzed?\n'
  },
  {
    name: 'Bugfix Chronicle',
    description: 'Track symptoms, root cause, and code resolution',
    spine: 'BUGFIX',
    tags: ['bug', 'resolution'],
    content: '\n## Symptom / Issue\nWhat is broken and how is it observed?\n\n## Root Cause Analysis\nWhy did it fail? What was the underlying logical bug?\n\n## Resolution & Fix\nHow was it fixed? Code snippet of change:\n\n```typescript\n// Paste resolved code block here\n```\n'
  }
];

export interface PromptField {
  key: string;
  label: string;
  type: 'text' | 'number';
  defaultValue: string;
}

export interface PromptState {
  title: string;
  description?: string;
  fields: PromptField[];
  isDeleteConfirmation?: boolean;
  itemName?: string;
  resolve: (values: Record<string, string> & { deleteFromDisk?: boolean }) => void;
  reject: () => void;
}

export interface RowProps {
  file: NoteFile;
  selectedPath: string | null;
  expandedFolders: Set<string>;
  subFolderFiles: Record<string, NoteFile[]>;
  onFolderClick: (path: string, e?: React.MouseEvent) => void;
  onFileClick: (path: string, e?: React.MouseEvent) => void;
  onCreateNote: (parentFolder?: string) => void;
  onCreateFolder: (parentFolder?: string) => void;
  onDeleteFile: (path: string) => void;
  onDeleteFolder: (path: string) => void;
  onDragStart: (e: React.DragEvent, path: string) => void;
  onDragOver: (e: React.DragEvent, file: NoteFile, overridePosition?: 'before' | 'after' | 'inside') => void;
  onDragLeave: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent, file: NoteFile, overridePosition?: 'before' | 'after' | 'inside') => void;
  renamingPath: string | null;
  setRenamingPath: (path: string | null) => void;
  onRenameConfirm: (file: NoteFile, newName: string) => void;
  multiSelectedPaths: Set<string>;
  onToggleMultiSelect: (path: string, checked: boolean) => void;
  dragOverReorder: { path: string; position: 'before' | 'after' | 'inside' } | null;
  searchQuery?: string;
  fileContents?: Record<string, string>;
  searchMode?: 'title' | 'full';
  /** Highlight colours the tree is filtered on; empty means no colour filter. */
  highlightFilter?: string[];
}

export interface EditorProps {
  title: string;
  spine: string;
  tags: string[];
  markdown: string;
  isEditing: boolean;
  saveStatus: string | null;
  tagInput: string;
  setTitle: (t: string) => void;
  setSpine: (s: string) => void;
  setTags: (tags: string[]) => void;
  setMarkdown: (m: string) => void;
  setTagInput: (t: string) => void;
  addTag: () => void;
  removeTag: (t: string) => void;
  setIsEditing: (e: boolean) => void;
  /**
   * Saves the note. The editor passes the content it holds: without it the save
   * falls back to the tab's copy, which lags behind by a debounce — and then
   * writes that stale copy BACK into the tab, undoing what was just done.
   */
  onSave: (content?: string) => void;
  onCheckboxToggle: (index: number, lineText: string, isChecked: boolean) => void;
  onLinkClick: (name: string) => void;
  saveNote: (overrideContent?: string) => Promise<void>;
  showPrompt: (
    title: string,
    fields: PromptField[]
  ) => Promise<Record<string, string> | null>;
  backlinks?: string[];
  semanticResonance?: Array<{ path: string; title: string; score: number }>;
  /**
   * True when the semantic map holds nothing at all — nothing has been
   * vectorised yet. "No neighbours" and "no map" are different answers and the
   * panel must not give the first one for the second.
   */
  semanticMapEmpty?: boolean;
  /**
   * True while the map is still being fetched (vaults mount lazily at boot,
   * the hook retries). A third answer again: "still loading" must not read as
   * either "no neighbours" or "nothing vectorised".
   */
  semanticMapLoading?: boolean;
  isSplitActive?: boolean;
  onToggleSplit?: () => void;
  openNote?: (path: string) => void;
}

export interface GraphProps {
  notesDir?: string | null;
  files: NoteFile[];
  selectedPath: string | null;
  openNote: (path: string) => void;
  readNoteContent: (path: string) => Promise<string>;
}

export interface MindmapProps {
  /** The scoped vector topology (nodes + streamed links) the map is built from. */
  semanticTopology: { nodes: Array<{ id: number | string; label?: string; filePath?: string }>; links: Array<{ source: number | string; target: number | string; weight: number }> };
  /** Lowercased wiki-link target title → source note paths. */
  backlinksMap: Record<string, string[]>;
  /** Every note file the explorer knows — resolves wiki titles to paths. */
  allFiles: NoteFile[];
  /** The note the map centers on; null falls back to the corpus hub. */
  activeNotePath?: string | null;
  /** True while the topology is still loading (boot retries). */
  mapLoading?: boolean;
  openNote?: (path: string) => void;
}

export interface KanbanProps {
  files: NoteFile[];
  selectedPath: string | null;
  openNote: (path: string) => void;
  readNoteContent: (path: string) => Promise<string>;
  /** An empty spine UN-chooses: the frontmatter line is removed. */
  saveNoteSpine: (path: string, spine: string, content: string) => Promise<void>;
  /** The scoped topology — carries the engine's spine per note (auto column). */
  semanticTopology?: { nodes: Array<{ id: number | string; filePath?: string; spineType?: string }>; links: unknown[] };
}
