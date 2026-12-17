// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/review/reviewStore.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export type ReviewState = 'waiting' | 'approved' | 'changes' | 'rejected';

export type ReviewVerdict = 'approve' | 'changes' | 'reject';

export interface ReviewAnswer {
  at: number;
  from: 'telegram' | 'desktop';
  /** null = a comment with no decision. */
  verdict: ReviewVerdict | null;
  /** Written, or transcribed from the voice note. */
  text?: string;
  /** The voice note, kept for listening again (inside the review folder). */
  audioPath?: string;
  /** Why a voice note has no text: no listening model, or it failed. */
  transcript?: 'NO_MODEL' | 'FAILED';
  /** The moment of the video the answer points at, in seconds. */
  atSecond?: number;
  /** Notes pinned on exact frames, sent together with this answer (panel). */
  notes?: FrameNote[];
  /** The frame rate the notes' `atFrame` were counted at. */
  fps?: number;
}

/** One note on one frame of the video: frame `atFrame` starts at `atSecond`. */
export interface FrameNote {
  atSecond: number;
  atFrame: number;
  text: string;
}

/** Who opened a review, as the MCP server saw it. */
export interface ReviewAgent {
  session: string;
  tree?: string;
  /** The `at` of the last answer mailed to this session: the next mail starts after it. */
  mailedAt?: number;
}

/** A smaller copy of a review's file, written by the encoding queue (doc 196 §20). */
export interface EncodedCopy {
  file: string;
  bytes: number;
  /** The size the person asked for, in MB (1 MB = 1 048 576 bytes, as Explorer counts). */
  targetMB: number;
  /** The picture height written, when the copy was scaled down. */
  height?: number;
  /** Which encoder made it (h264_nvenc, h264_mf, libvpx-vp9…). */
  encoder: string;
  at: number;
  /** The queue job that made it. */
  jobId: string;
}

/** A picture's shape, as an agent gives it (doc 244 §10). */
export type ReviewFormat = 'landscape' | 'portrait' | 'square';

/** A video's thumbnail (doc 244 §9): a PNG main wrote, or a picture an agent sent. */
export interface ReviewThumb {
  file: string;
  at: number;
  source: 'frame' | 'generated' | 'agent' | 'template';
  width: number;
  height: number;
  /** The model that drew a generated thumbnail, as the image door named it (doc 244 §9). */
  model?: string;
  /** The sentence it was drawn from, to draw again from it (doc 244 §9). */
  prompt?: string;
  /** The brand kit that rode with it, by name. */
  kit?: string;
  /**
   * A house template's thumbnail (doc 244 §17): the generated picture it was
   * drawn over, whose model, sentence and kit it carries. That picture counts
   * once, as kept, in "which model pleases".
   */
  over?: string;
}

export type PublishState =
  | { step: 'hosted'; url: string; publicId: string; at: number }
  | { step: 'queued'; url: string; publicId: string; posts: { channelId: string; postId: string }[]; at: number }
  | { step: 'failed'; stage: 'host' | 'queue'; error: string; at: number; url?: string; publicId?: string;
      /** Posts made before the failure: a retry never makes them twice. */
      posts?: { channelId: string; postId: string }[] };

export interface Review {
  id: string;
  file: string;
  title: string;
  question?: string;
  askedBy: { appId: string; label: string };
  createdAt: number;
  state: ReviewState;
  answers: ReviewAnswer[];
  version: number;
  parentId?: string;
  /** The video's frame rate, when the agent that opened the review knows it. */
  fps?: number;
  /** The film project this review belongs to (doc 200 §9): an id of `~/.mnemosyne/film-projects.json`. */
  project?: string;
  /**
   * The language of the video (two letters, doc 244 §4): given by the agent
   * on a version, or corrected by the person on the root (`review:flags`).
   */
  lang?: string;
  /**
   * The film this video belongs to, as a key (doc 244 §4): the agent gives the
   * same one to every language and shape of a film; the person joins two
   * films by writing it on the roots (`review:flags`).
   */
  film?: string;
  /** The picture's shape, when the agent gave it. */
  format?: ReviewFormat;
  /** The review this picture was sent as a thumbnail for (doc 244 §9.3). */
  thumbnailOf?: string;
  /** The platforms the person assigned the video to, Buffer `service` ids (root only, doc 244 §8). */
  platforms?: string[];
  /** Put aside by the person since this moment (root only, doc 244 §5). Absent = not aside. */
  asideAt?: number;
  /** The video's thumbnail (root only, doc 244 §9). */
  thumb?: ReviewThumb;
  /** The text of its posts, kept as the person wrote it (root only, doc 244 §7). */
  caption?: string;
  /** The video's public title, sent to YouTube and TikTok instead of `title` (root only, doc 244 §16.4). */
  postTitle?: string;
  /** The thumbnails it replaced, newest first, kept to be taken back (root only, doc 244 §9). */
  thumbs?: ReviewThumb[];
  /**
   * The harness session that opened the review and its git working tree, when
   * the MCP server knew them (doc 196 §15.5): the panel can leave mail in that
   * session's cockpit mailbox. Absent for any other caller.
   */
  agent?: ReviewAgent;
  /** Telegram message ids of this review's video, to tie a reply to it. */
  telegramMessageIds?: number[];
  /** Why the phone did not get it, when it did not (shown in the panel). */
  telegramError?: string;
  publish?: PublishState;
  /**
   * The person's marks on the FILM, kept on its first version only (the root of
   * the `parentId` chain), so a retake keeps them without a copy (doc 196 §18).
   * Absent = not marked; never `false`.
   */
  favourite?: true;
  /** Pinned on top of the panel's list since this moment (epoch ms). Root only, like `favourite`. */
  pinnedAt?: number;
  /**
   * The category the person sorted the film into (an id of
   * `review-categories.json`, doc 196 §19). Root only, like `favourite`.
   * Absent = not sorted.
   */
  category?: string;
  /**
   * The smaller copies made of THIS version's file by the encoding queue
   * (doc 196 §20), oldest first. Each sits next to the file, in a send folder.
   */
  copies?: EncodedCopy[];
  /** Live, never on disk: the size of the file now, when it is there. */
  fileBytes?: number;
  /** Live, never on disk: the file is gone from the disk. */
  missing?: true;
  /** Live, never on disk: the subfolder between the send folder and the file (a series, doc 244 §4). */
  folder?: string;
  /**
   * Live, never on disk: an agent is blocked in `review.wait` on this review
   * right now. Set by the panel's IPC and the agent view (`isListening`).
   */
  listening?: boolean;
  /** Live, never on disk: when the held packet of frame notes wakes the agent (epoch ms). */
  wakeAt?: number;
  /** Live, never on disk: the person holds the packet; it waits for `review:wake now`. */
  wakeHeld?: true;
}
