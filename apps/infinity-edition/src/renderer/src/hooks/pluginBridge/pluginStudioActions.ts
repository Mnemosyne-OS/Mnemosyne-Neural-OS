// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Studio actions (doc 145 §10.2): what a cartridge needs to make and publish
 * a website — pictures and clips drawn on the person's credits, binary files
 * written into a site folder the person picked, and a deploy with their own
 * hosting token.
 *
 * Generic on purpose: nothing here knows about pots, plants or one artisan.
 * Any cartridge that declares the permission can use them.
 *
 * 🚨 Everything that SPENDS or PUBLISHES requires the cartridge's frame to have
 * the focus (`NOT_FROM_A_GESTURE` otherwise). A cartridge gets ONE remembered
 * "Authorize" per permission; without this rule, a cartridge running in the
 * background could bill credits in a loop nobody is watching.
 *
 * The app id is always the bridge's trusted `pluginId`, never the payload.
 *
 * 🪤 This file is READ AS TEXT by scripts/generate-cartridge-actions.mjs and by
 * cartridgeActionsDrift.test.ts. Run `pnpm actions` after any change here.
 */
import type { ActionConfig } from './pluginBridgeTypes';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { rememberSplat } from '../../lib/splatRemember';
import { photoDestinations, deliverToFolder, deliverToNewVault } from './phoneCaptureBridge';

/** A `{ success, data, error }` answer from main as the cartridge's result, or its error thrown. */
function unwrap<T>(res: { success: boolean; data?: T; error?: string }, what: string): T {
  if (!res?.success) throw new Error(res?.error || `${what} failed`);
  return res.data as T;
}

/** A picture takes 5 to 40 s on the credit route; the gate itself gives up at 180 s. */
const IMAGE_TIMEOUT_MS = 200_000;
/** A whole site upload, clips included, on a slow line. */
const DEPLOY_TIMEOUT_MS = 10 * 60_000;
/** A 60 MB clip crossing IPC as base64 and written to disk. */
const ASSET_TIMEOUT_MS = 60_000;
/** Minutes on a CPU; main's own bound on the sidecar is 15. */
const UPSCALE_TIMEOUT_MS = 16 * 60_000;
/** A depth is seconds on a card, a minute on a CPU; main's own bound on the sidecar is 5 min. */
const DEPTH_TIMEOUT_MS = 6 * 60_000;
/** A film is joined in seconds to minutes; main kills ffmpeg at 10 min, the bridge waits a little longer. */
/** One call per domain to Vercel (its check, its configuration), each bounded at 15 s in main. */
const HOSTING_TIMEOUT_MS = 60_000;
const JOIN_TIMEOUT_MS = 11 * 60_000;

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v ? v.slice(0, max) : undefined);

/** Only the fields the doors read travel to main: a cartridge cannot slip in `route` or `appId`. */
function imageParams(p: Record<string, unknown>): Record<string, unknown> {
  const refs = Array.isArray(p?.refImagePaths) ? p.refImagePaths.filter((x): x is string => typeof x === 'string').slice(0, 8) : undefined;
  return {
    prompt: str(p?.prompt, 4000),
    aspectRatio: str(p?.aspectRatio, 10),
    modelId: str(p?.modelId, 100),
    editImagePath: str(p?.editImagePath, 1000),
    // A picture cut in the cartridge's window, as a data URL (doc 166 §15.5); the host checks it.
    ...(typeof p?.editImageData === 'string' && p.editImageData.length <= 14_000_000 ? { editImageData: p.editImageData } : {}),
    ...(refs ? { refImagePaths: refs } : {}),
  };
}

function videoParams(p: Record<string, unknown>): Record<string, unknown> {
  return {
    prompt: str(p?.prompt, 4000),
    negativePrompt: str(p?.negativePrompt, 2000),
    durationSeconds: typeof p?.durationSeconds === 'number' ? p.durationSeconds : undefined,
    aspectRatio: str(p?.aspectRatio, 10),
    modelId: str(p?.modelId, 100),
    fit: str(p?.fit, 10),
    startImagePath: str(p?.startImagePath, 1000),
    endImagePath: str(p?.endImagePath, 1000),
  };
}

export const studioActions: Record<string, ActionConfig> = {
  // ── Pictures and clips on the person's credits (doc 145) ─────────────
  // Draw one picture on the Mnemosyne credit route (never the person's own
  // key). `editImagePath` is a picture to change in place, `refImagePaths`
  // (up to 4) pictures to honour, both absolute paths inside the home. Same
  // checks as the SDK door, one shared body. Requires the frame to have focus.
  'image.generate': {
    permission: 'image:generate',
    handler: async ({ pluginId, payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      return unwrap(await withIpcTimeout(window.mnemo.cartridgeStudio.imageGenerate({ appId: pluginId, params: imageParams(payload ?? {}) }), 'image.generate', IMAGE_TIMEOUT_MS), 'image.generate');
    },
  },
  // Start one Veo clip from a first and an optional last picture (4, 6 or 8 s,
  // 16:9 or 9:16), billed per second. Answers a job at once; follow it with
  // video.status. Requires the frame to have focus.
  'video.generate': {
    permission: 'video:generate',
    handler: async ({ pluginId, payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      return unwrap(await withIpcTimeout(window.mnemo.cartridgeStudio.videoGenerate({ appId: pluginId, params: videoParams(payload ?? {}) }), 'video.generate', 90_000), 'video.generate');
    },
  },
  // The state of a clip THIS cartridge started (running, done with its path,
  // failed with its cause). Another app's clip answers UNKNOWN_JOB.
  'video.status': {
    permission: 'video:generate',
    handler: async ({ pluginId, payload }) => {
      const jobId = str(payload?.jobId, 200);
      if (!jobId) throw new Error('MISSING_JOB_ID');
      return unwrap(await withIpcTimeout(window.mnemo.cartridgeStudio.videoStatus({ appId: pluginId, jobId }), 'video.status'), 'video.status');
    },
  },

  // ── Enlarging a picture on this machine (doc 88) ──────────────────────
  // Whether the image engine is installed and the upscaler's weights are on
  // disk, with the download's size in bytes. Nothing is downloaded by a
  // cartridge: the install is in Mnemosyne's Settings > Images.
  'image.upscaleStatus': {
    permission: 'dialog:open',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.cartridgeStudio.upscaleStatus(), 'image.upscaleStatus'), 'image.upscaleStatus'),
  },
  // Enlarge one picture (absolute path inside the home) by `scale` (1.25 to
  // 4, of its own width), on this machine, no credit spent. Answers the NEW file,
  // written beside the source; the source is never touched.
  'image.upscale': {
    permission: 'dialog:open',
    handler: async ({ payload }) => {
      const path = str(payload?.path, 1000);
      const scale = typeof payload?.scale === 'number' ? payload.scale : NaN;
      if (!path) throw new Error('NO_PATH');
      return unwrap(await withIpcTimeout(window.mnemo.cartridgeStudio.upscale({ path, scale }), 'image.upscale', UPSCALE_TIMEOUT_MS), 'image.upscale');
    },
  },

  // ── The depth of a picture on this machine (doc 163, the décor in relief) ──
  // Whether the image engine is installed and the depth model is on disk,
  // with the download's size. The install is in Settings > Images.
  'image.depthStatus': {
    permission: 'dialog:open',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.cartridgeStudio.depthStatus(), 'image.depthStatus'), 'image.depthStatus'),
  },
  // The relative depth of one picture (absolute path inside the home), on this
  // machine, no credit spent. Answers a NEW grey PNG beside the source
  // (`<name>-depth.png`, nearness stored as its square root), made once.
  'image.depth': {
    permission: 'dialog:open',
    handler: async ({ payload }) => {
      const path = str(payload?.path, 1000);
      if (!path) throw new Error('NO_PATH');
      return unwrap(await withIpcTimeout(window.mnemo.cartridgeStudio.depth({ path }), 'image.depth', DEPTH_TIMEOUT_MS), 'image.depth');
    },
  },

  // Lift the subject of one picture (absolute path inside the home) off its
  // background, on this machine, no credit spent: Theia's matte, the canvas's
  // « Supprimer le fond ». Answers a NEW PNG with transparency; the source is
  // never touched. The engine is installed from Settings > Images, never here.
  // [DOC-189] `phrases` (1 to 4 short English noun phrases, « the ceramic
  // piece ») name what to lift: the phrase matte answers when the person turned
  // it on, the salient matte otherwise. `by` says which one did. Main checks
  // the phrases; they ride through untouched here.
  'image.removeBackground': {
    permission: 'dialog:open',
    handler: async ({ payload }) => {
      const path = str(payload?.path, 1000);
      if (!path) throw new Error('NO_PATH');
      const req = payload?.phrases === undefined ? { path } : { path, phrases: payload.phrases as string[] };
      return unwrap(await withIpcTimeout(window.mnemo.cartridgeStudio.removeBackground(req), 'image.removeBackground', UPSCALE_TIMEOUT_MS), 'image.removeBackground');
    },
  },

  // ── Joining a film (doc 89, doc 145) ──────────────────────────────────
  // Whether ffmpeg is installed (from Settings > Video, never by a cartridge)
  // and how big its download is.
  'video.toolsStatus': {
    permission: 'dialog:open',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.cartridgeStudio.videoToolsStatus(), 'video.toolsStatus'), 'video.toolsStatus'),
  },
  // The film's parts ({ path, in?, out? }, absolute paths inside the home),
  // each from its cut, joined into `outBase` + .mp4 (.webm when the machine
  // has no H.264 encoder). Answers the file, the encoder and the seconds spent.
  // `web: true` makes a light copy for a website instead (about 0.9 Mbit/s, at
  // most 1920 wide), and the answer carries `web: true` to say so. `webLevel`
  // (light, balanced, sharp) makes it heavier; main refuses any other value.
  'video.joinFilm': {
    permission: 'dialog:open',
    handler: async ({ payload }) => {
      const parts = Array.isArray(payload?.parts) ? (payload.parts as Array<{ path: string; in?: number; out?: number }>) : [];
      const outBase = str(payload?.outBase, 1000);
      if (!outBase) throw new Error('BAD_OUTPUT');
      const web = payload?.web === true;
      const webLevel = payload?.webLevel === 'balanced' || payload?.webLevel === 'sharp' ? payload.webLevel : undefined;
      return unwrap(await withIpcTimeout(window.mnemo.cartridgeStudio.filmJoin({ parts, outBase, ...(web ? { web } : {}), ...(web && webLevel ? { webLevel } : {}) }), 'video.joinFilm', JOIN_TIMEOUT_MS), 'video.joinFilm');
    },
  },

  // ── A video becomes a 3D object (doc 163 lot 2) ───────────────────────
  // The engine's state, whether « the object alone » can run (objectOnly: ready ·
  // noEngine · noMatte) and the job. Nothing here downloads (rule of 2026-10-09):
  // COLMAP and Brush in Settings > Video, the matte at a right-click on the board.
  'splat.status': {
    permission: 'dialog:open',
    handler: async () => {
      const d = unwrap(await withIpcTimeout(window.mnemo.splat.status(), 'splat.status'), 'splat.status');
      return { supported: d.supported, unsupportedReason: d.unsupportedReason ?? null, installed: d.installed, ffmpegInstalled: d.ffmpegInstalled, framesReader: d.framesReader ?? (d.ffmpegInstalled ? 'ffmpeg' : null), objectOnly: d.objectOnly, job: d.job };
    },
  },
  // Ask the person for a video in the system's own dialog; answers its path,
  // or null when they closed it. No deadline: the dialog stays open while they choose.
  'splat.pickVideo': {
    permission: 'dialog:open',
    handler: async ({ fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const path = await window.mnemo.dialog.selectFile([{ name: 'MP4 · MOV · M4V · WebM · MKV', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv'] }]);
      return { path: path ?? null };
    },
  },
  // A video, or a folder of photos, becomes a 3D object, on a click only ({ videoPath or
  // photosDir, quality: 'preview' | 'full', scope?: 'object' | 'scene' | 'place' }). 'object' cuts it
  // out of each frame first; 'place' is the whole scene, never paused on its turn (doc 166 §14);
  // else the whole scene. Photos: 20 to 400, read by ffmpeg. `frames`: the images to keep,
  // a number main brings within its bounds; absent, main keeps 100.
  'splat.start': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const quality = payload?.quality === 'full' ? 'full' : 'preview';
      const scope = payload?.scope === 'object' || payload?.scope === 'place' ? payload.scope : 'scene';
      const frames = typeof payload?.frames === 'number' && Number.isFinite(payload.frames) ? payload.frames : undefined;
      // A folder of photos instead of a video ({ photosDir, quality, scope? }).
      const photosDir = str(payload?.photosDir, 1000);
      if (photosDir) return unwrap(await withIpcTimeout(window.mnemo.splat.startPhotos(photosDir, quality, scope, frames), 'splat.start'), 'splat.start');
      const videoPath = str(payload?.videoPath, 1000);
      if (!videoPath) throw new Error('NOT_A_VIDEO');
      return unwrap(await withIpcTimeout(window.mnemo.splat.start(videoPath, quality, scope, frames), 'splat.start'), 'splat.start');
    },
  },
  // Ask the person for a folder of photos in the system's own dialog; answers its
  // path, or null when they closed it. No deadline: the dialog stays open while they choose.
  'splat.pickPhotos': {
    permission: 'dialog:open',
    handler: async ({ fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const path = await window.mnemo.dialog.selectFolder();
      return { path: path ?? null };
    },
  },
  // Redo an object already made with other settings ({ id, quality, scope? }), on
  // a click only. Its frames, placement and cut-outs are reused; a new object.
  'splat.redo': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const id = str(payload?.id, 100);
      if (!id) throw new Error('NO_SUCH_OBJECT');
      const quality = payload?.quality === 'full' ? 'full' : 'preview';
      const scope = payload?.scope === 'object' || payload?.scope === 'place' ? payload.scope : 'scene';
      return unwrap(await withIpcTimeout(window.mnemo.splat.redo(id, quality, scope), 'splat.redo'), 'splat.redo');
    },
  },
  // Resume a paused object ({ id }) from the step it was kept at, on a click only: Brush starts
  // again from its splats, to the total it was started with. A new version; the paused one stays.
  // Its own name: a host without it refuses, never retrains from zero under « Resume ».
  'splat.resume': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const id = str(payload?.id, 100);
      if (!id) throw new Error('NO_SUCH_OBJECT');
      return unwrap(await withIpcTimeout(window.mnemo.splat.resume(id), 'splat.resume'), 'splat.resume');
    },
  },
  // Make a place again with the photos of a day added ({ id, photos, quality }), on a click only:
  // they are placed in its model, its frames fixed, then the place is trained again (doc 166 §16.y).
  // A new version; the place stays. Its own name: a host without it refuses, never a plain redo
  // that would leave the photos out.
  'splat.complete': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const id = str(payload?.id, 100);
      if (!id) throw new Error('NO_SUCH_OBJECT');
      const raw: unknown[] = Array.isArray(payload?.photos) ? payload.photos : [];
      const photos = raw.map((p) => str(p, 2000)).filter((p): p is string => !!p);
      if (photos.length === 0) throw new Error('NO_PHOTOS');
      const quality = payload?.quality === 'full' ? 'full' : 'preview';
      return unwrap(await withIpcTimeout(window.mnemo.splat.complete(id, photos, quality), 'splat.complete'), 'splat.complete');
    },
  },
  // Send one category of an object to the recycle bin ({ id, category }), on a
  // click only: framesAll, framesMasked, video, or work (the job's scratch; the
  // placement stays). What freeing each gives back is on `splat.list`'s `freeable`.
  'splat.free': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const id = str(payload?.id, 100);
      if (!id) throw new Error('NO_SUCH_OBJECT');
      const category = payload?.category;
      if (category !== 'framesAll' && category !== 'framesMasked' && category !== 'video' && category !== 'work') throw new Error('NOT_FREEABLE');
      // Main's own ceiling is 60 s: the frame waits a little longer than it, never less.
      return unwrap(await withIpcTimeout(window.mnemo.splat.free(id, category), 'splat.free', 70_000), 'splat.free');
    },
  },
  // The whole object to the recycle bin ({ id }), on a click only: the person
  // deletes a place or an object. OBJECT_BUSY while a job writes or reads it.
  'splat.remove': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const id = str(payload?.id, 100);
      if (!id) throw new Error('NO_SUCH_OBJECT');
      return unwrap(await withIpcTimeout(window.mnemo.splat.remove(id), 'splat.remove', 70_000), 'splat.remove');
    },
  },
  // This finished object becomes the main version of its object ({ id }), on a
  // click only: the version its card shows. Without a choice, the newest is.
  'splat.setMain': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const id = str(payload?.id, 100);
      if (!id) throw new Error('NO_SUCH_OBJECT');
      return unwrap(await withIpcTimeout(window.mnemo.splat.setMain(id), 'splat.setMain'), 'splat.setMain');
    },
  },
  // « Continue anyway » after a short turn ({ id }), on the person's click.
  'splat.continue': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      return unwrap(await withIpcTimeout(window.mnemo.splat.continueJob(str(payload?.id, 100) ?? ''), 'splat.continue'), 'splat.continue');
    },
  },
  // Stop the job ({ id }): the tool is killed and its folder erased.
  // Stop Brush and keep the object it last wrote ({ id }), on a click only: the job ends
  // as done, its manifest saying at which step (trainStopped, KEPT). NOTHING_TO_KEEP before its first file.
  'splat.keepNow': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      return unwrap(await withIpcTimeout(window.mnemo.splat.keepNow(str(payload?.id, 100) ?? ''), 'splat.keepNow'), 'splat.keepNow');
    },
  },
  'splat.cancel': {
    permission: 'dialog:open',
    handler: async ({ payload }) => unwrap(await withIpcTimeout(window.mnemo.splat.cancel(str(payload?.id, 100) ?? ''), 'splat.cancel'), 'splat.cancel'),
  },
  // The objects already made, newest first: id, date, quality, object or scene,
  // frames placed, turn filmed, scene file and size (+ the kept .ply), a frame
  // for the card, each category's weight, what each « free » button would give
  // back (`freeable`), when a freed category went to the bin (`freed`), and its
  // versions: the object it was redone from (`redoOf`), the first object of
  // that chain (`versionOf`, shared by every version) and whether it is the
  // version its object shows (`main`).
  'splat.list': {
    permission: 'dialog:open',
    // The objects' folder (`root`) stays in the shell: the frame never sees a path.
    handler: async () => ({ objects: unwrap(await withIpcTimeout(window.mnemo.splat.list(), 'splat.list'), 'splat.list').objects }),
  },
  // The frame files of one folder of an object, or of the job making it ({ id, dir }):
  // 'all' every frame read (while the video is read too), 'frames' the kept ones,
  // 'masked' the cut-outs as they land. Names only; read each with splat.read.
  'splat.frames': {
    permission: 'dialog:open',
    handler: async ({ payload }) => {
      const dir = payload?.dir === 'all' || payload?.dir === 'masked' ? payload.dir : 'frames';
      return unwrap(await withIpcTimeout(window.mnemo.splat.frames(str(payload?.id, 100) ?? '', dir), 'splat.frames'), 'splat.frames');
    },
  },
  // One piece (≤ 8 MB, base64) of an object's file ({ id, file, offset?, length? }):
  // scene.spz, scene.ply, cameras.json, manifest.json, a frame (frames/, frames-all/ or
  // work/all/fNNNNN.jpg, frames-masked/fNNNNN.png) or the live cloud work/exports/live.spz. A scene is read
  // in pieces until `offset + length` reaches `total`.
  'splat.read': {
    permission: 'dialog:open',
    handler: async ({ payload }) => {
      const offset = typeof payload?.offset === 'number' ? payload.offset : 0;
      const length = typeof payload?.length === 'number' ? payload.length : undefined;
      return unwrap(await withIpcTimeout(window.mnemo.splat.read(str(payload?.id, 100) ?? '', str(payload?.file, 100) ?? '', offset, length), 'splat.read'), 'splat.read');
    },
  },
  // Put two objects of the same place, filmed at two dates, in one frame
  // ({ refId, movedId }, doc 163 lot 5): the moved object's frames are placed
  // in the reference's model, about a minute of the graphics card, so only on
  // a click in the frame. The result, `align-<refId>.json` beside the moved
  // object, is read with splat.read: frames placed, reprojection error, points
  // in common, the similarity and its verdict (aligned · weak · failed).
  'splat.align': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      return unwrap(await withIpcTimeout(window.mnemo.splat.align(str(payload?.refId, 100) ?? '', str(payload?.movedId, 100) ?? ''), 'splat.align'), 'splat.align');
    },
  },
  // The alignment running now (its step and, when done, its numbers), or null.
  'splat.alignStatus': {
    permission: 'dialog:open',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.splat.alignStatus(), 'splat.alignStatus'), 'splat.alignStatus'),
  },
  // Stop the alignment: COLMAP is killed and its work folder erased.
  'splat.alignCancel': {
    permission: 'dialog:open',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.splat.alignCancel(), 'splat.alignCancel'), 'splat.alignCancel'),
  },
  // Place the photos of one moment of a day in a place's model ({ placeId, photos: absolute paths },
  // doc 166 §16): the graphics card for a minute or more, so on a click in the frame (adding the
  // moment is one). Read with splat.placeStatus: each photo's viewpoint, or not placed.
  'splat.placePhotos': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const placeId = str(payload?.placeId, 100);
      if (!placeId) throw new Error('BAD_ID');
      const photos = Array.isArray(payload?.photos) ? (payload.photos as unknown[]).filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 1024)).slice(0, 200) : [];
      return unwrap(await withIpcTimeout(window.mnemo.splat.placePhotos(placeId, photos), 'splat.placePhotos'), 'splat.placePhotos');
    },
  },
  // The placement running now (its step and, when done, the viewpoints), or null.
  'splat.placeStatus': {
    permission: 'dialog:open',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.splat.placeStatus(), 'splat.placeStatus'), 'splat.placeStatus'),
  },
  // Stop the placement: COLMAP is killed and its work folder erased.
  'splat.placeCancel': {
    permission: 'dialog:open',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.splat.placeCancel(), 'splat.placeCancel'), 'splat.placeCancel'),
  },

  // Put an object in a vault ({ id }), on the person's click (doc 163 §10):
  // its note and thumbnail go to the capture flow on the board, which asks
  // which vault. The scene stays where it is; the note names its folder.
  // Answers { handed, withThumbnail }. NO_SUCH_OBJECT for an id not listed,
  // NO_BOARD in a window without the board (nothing there asks which vault).
  'splat.remember': {
    permission: 'dialog:open',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const id = str(payload?.id, 100);
      if (!id) throw new Error('NO_SUCH_OBJECT');
      return rememberSplat(id);
    },
  },

  // ── A website folder and its publication (doc 145) ───────────────────
  // Ask the person to pick the folder of a website in the system's own
  // dialog. The cartridge gets an id and a name, never the path.
  'site.declareFolder': {
    permission: 'site:publish',
    handler: async ({ pluginId, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      // No deadline: the dialog stays open as long as the person is choosing.
      return unwrap(await window.mnemo.site.declareFolder({ pluginId }), 'site.declareFolder');
    },
  },
  // The site folders this cartridge declared, with `missing` when one was moved or deleted.
  'site.folders': {
    permission: 'site:publish',
    handler: async ({ pluginId }) => unwrap(await withIpcTimeout(window.mnemo.site.folders({ pluginId }), 'site.folders'), 'site.folders'),
  },
  // Forget a declared site folder. The files stay on disk: they are the person's.
  'site.forgetFolder': {
    permission: 'site:publish',
    handler: async ({ pluginId, payload }) => {
      const siteId = str(payload?.siteId, 100);
      if (!siteId) throw new Error('MISSING_SITE_ID');
      return unwrap(await withIpcTimeout(window.mnemo.site.forgetFolder({ pluginId, siteId }), 'site.forgetFolder'), 'site.forgetFolder');
    },
  },
  // Write one file into a declared site folder, by relative name
  // (`assets/a.webp`, `index.html`). Pictures, mp4/webm clips and the text
  // files of a static site; main checks the bytes match the extension.
  'site.saveAsset': {
    permission: 'site:publish',
    handler: async ({ pluginId, payload }) => {
      const siteId = str(payload?.siteId, 100);
      const name = str(payload?.name, 200);
      const base64 = typeof payload?.base64 === 'string' ? payload.base64 : '';
      if (!siteId || !name || !base64) throw new Error('site.saveAsset requires siteId, name and base64');
      return unwrap(await withIpcTimeout(window.mnemo.site.saveAsset({ pluginId, siteId, name, base64 }), 'site.saveAsset', ASSET_TIMEOUT_MS), 'site.saveAsset');
    },
  },
  // Whether the person's hosting token (Vercel) is stored, when, and how this
  // machine seals it. Never the token: no action returns it.
  'site.tokenState': {
    permission: 'site:publish',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.site.tokenState(), 'site.tokenState'), 'site.tokenState'),
  },
  // The hosting token, typed once in the cartridge and sealed in main. Rejects
  // with EMPTY · HAS_WHITESPACE · LOOKS_LIKE_URL · TOO_LONG · SEAL_REFUSED. Requires the frame to have focus.
  'site.setToken': {
    permission: 'site:publish',
    handler: async ({ payload, fromFocusedFrame }) => {
      // Like its sisters declareFolder and deploy: a cartridge in the background must not replace the person's token.
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const token = typeof payload?.token === 'string' ? payload.token.slice(0, 300) : '';
      return unwrap(await withIpcTimeout(window.mnemo.site.setToken({ token }), 'site.setToken'), 'site.setToken');
    },
  },
  // Deletes the sealed hosting token. Requires the frame to have focus.
  'site.removeToken': {
    permission: 'site:publish',
    handler: async ({ fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      return unwrap(await withIpcTimeout(window.mnemo.site.removeToken(), 'site.removeToken'), 'site.removeToken');
    },
  },
  // Publish a declared site folder to the person's Vercel account under a
  // project name; main uploads with the sealed token and answers Vercel's own
  // state (READY, ERROR, or still BUILDING). Requires the frame to have focus.
  'site.deploy': {
    permission: 'site:publish',
    handler: async ({ pluginId, payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const siteId = str(payload?.siteId, 100);
      const projectName = str(payload?.projectName, 100);
      if (!siteId || !projectName) throw new Error('site.deploy requires siteId and projectName');
      return unwrap(await withIpcTimeout(window.mnemo.site.deploy({ pluginId, siteId, projectName }), 'site.deploy', DEPLOY_TIMEOUT_MS), 'site.deploy');
    },
  },
  // A Vercel project's own addresses (doc 145 §10.14): each domain she attached,
  // whether Vercel accepts it and whether it points there, and the DNS records
  // to write at her registrar, as Vercel gives them; and whether its visits are
  // counted (Web Analytics, switched on in Vercel). An unverified domain is checked again.
  'site.hosting': {
    permission: 'site:publish',
    handler: async ({ payload }) => {
      const projectName = str(payload?.projectName, 100);
      if (!projectName) throw new Error('site.hosting requires projectName');
      return unwrap(await withIpcTimeout(window.mnemo.site.hosting({ projectName }), 'site.hosting', HOSTING_TIMEOUT_MS), 'site.hosting');
    },
  },
  // Attaches a domain the person owns to the project (buying one is not here). Requires the frame to have focus.
  'site.addDomain': {
    permission: 'site:publish',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const projectName = str(payload?.projectName, 100);
      const domain = str(payload?.domain, 260);
      if (!projectName || !domain) throw new Error('site.addDomain requires projectName and domain');
      return unwrap(await withIpcTimeout(window.mnemo.site.addDomain({ projectName, domain }), 'site.addDomain'), 'site.addDomain');
    },
  },
  // Detaches a domain from the project; it stays hers at her registrar. Requires the frame to have focus.
  'site.removeDomain': {
    permission: 'site:publish',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const projectName = str(payload?.projectName, 100);
      const domain = str(payload?.domain, 260);
      if (!projectName || !domain) throw new Error('site.removeDomain requires projectName and domain');
      return unwrap(await withIpcTimeout(window.mnemo.site.removeDomain({ projectName, domain }), 'site.removeDomain'), 'site.removeDomain');
    },
  },
  // The project's visits over 7, 30 or 90 days: by day, by referring site, by
  // country. A part Vercel did not answer is null, never an empty list.
  'site.traffic': {
    permission: 'site:publish',
    handler: async ({ payload }) => {
      const projectName = str(payload?.projectName, 100);
      if (!projectName) throw new Error('site.traffic requires projectName');
      const days = typeof payload?.days === 'number' ? payload.days : 30;
      return unwrap(await withIpcTimeout(window.mnemo.site.traffic({ projectName, days }), 'site.traffic'), 'site.traffic');
    },
  },

  // ── Carry the work away, and bring it back (doc 145 §10.13) ─────────
  // The person picks a folder (a USB key, another disk) in the system's own
  // dialog; the cartridge gets an id and a name. `purpose: 'export'` makes a
  // subfolder named `subfolder` to write into; `'import'` reads a copy back.
  'takeaway.pickFolder': {
    permission: 'dialog:open',
    handler: async ({ pluginId, payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const purpose = payload?.purpose === 'import' ? 'import' : 'export';
      const subfolder = str(payload?.subfolder, 120);
      // No deadline: the dialog stays open as long as the person is choosing.
      return unwrap(await window.mnemo.takeaway.pickFolder({ pluginId, purpose, ...(subfolder ? { subfolder } : {}) }), 'takeaway.pickFolder');
    },
  },
  // Write one file (text, or bytes as base64) into an export folder, by relative name.
  'takeaway.write': {
    permission: 'dialog:open',
    handler: async ({ pluginId, payload }) => {
      const folderId = str(payload?.folderId, 100);
      const rel = str(payload?.rel, 300);
      const text = typeof payload?.text === 'string' ? payload.text : undefined;
      const base64 = typeof payload?.base64 === 'string' ? payload.base64 : undefined;
      if (!folderId || !rel || (text === undefined && base64 === undefined)) throw new Error('takeaway.write requires folderId, rel and text or base64');
      return unwrap(await withIpcTimeout(window.mnemo.takeaway.write({ pluginId, folderId, rel, ...(text !== undefined ? { text } : { base64 }) }), 'takeaway.write', ASSET_TIMEOUT_MS), 'takeaway.write');
    },
  },
  // Copy one of the person's files (from their home) into an export folder; main copies it, nothing crosses as base64.
  'takeaway.copyFrom': {
    permission: 'dialog:open',
    handler: async ({ pluginId, payload }) => {
      const folderId = str(payload?.folderId, 100);
      const rel = str(payload?.rel, 300);
      const from = str(payload?.from, 1000);
      if (!folderId || !rel || !from) throw new Error('takeaway.copyFrom requires folderId, rel and from');
      return unwrap(await withIpcTimeout(window.mnemo.takeaway.copyFrom({ pluginId, folderId, rel, from }), 'takeaway.copyFrom', ASSET_TIMEOUT_MS), 'takeaway.copyFrom');
    },
  },
  // The entries of a picked folder, or of a folder inside it.
  'takeaway.list': {
    permission: 'dialog:open',
    handler: async ({ pluginId, payload }) => {
      const folderId = str(payload?.folderId, 100);
      const rel = str(payload?.rel, 300);
      if (!folderId) throw new Error('takeaway.list requires folderId');
      return unwrap(await withIpcTimeout(window.mnemo.takeaway.list({ pluginId, folderId, ...(rel ? { rel } : {}) }), 'takeaway.list'), 'takeaway.list');
    },
  },
  // A text file of a picked folder (a copy's records).
  'takeaway.read': {
    permission: 'dialog:open',
    handler: async ({ pluginId, payload }) => {
      const folderId = str(payload?.folderId, 100);
      const rel = str(payload?.rel, 300);
      if (!folderId || !rel) throw new Error('takeaway.read requires folderId and rel');
      return unwrap(await withIpcTimeout(window.mnemo.takeaway.read({ pluginId, folderId, rel }), 'takeaway.read', ASSET_TIMEOUT_MS), 'takeaway.read');
    },
  },
  // Copy a file of an import folder into the person's home, under a new name (never over an existing file).
  'takeaway.copyTo': {
    permission: 'dialog:open',
    handler: async ({ pluginId, payload }) => {
      const folderId = str(payload?.folderId, 100);
      const rel = str(payload?.rel, 300);
      const to = str(payload?.to, 1000);
      if (!folderId || !rel || !to) throw new Error('takeaway.copyTo requires folderId, rel and to');
      return unwrap(await withIpcTimeout(window.mnemo.takeaway.copyTo({ pluginId, folderId, rel, to }), 'takeaway.copyTo', ASSET_TIMEOUT_MS), 'takeaway.copyTo');
    },
  },

  // ── Photographing with the phone (doc 176) ────────────────────────────
  // The open series (url for the QR, count, whether a phone loaded the page),
  // the adapters a phone on the same network can reach, and the closed series
  // waiting to be placed. Read at 1 Hz while the capture screen is open.
  'phoneCapture.status': {
    permission: 'phone:capture',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.phoneCapture.status(), 'phoneCapture.status'), 'phoneCapture.status'),
  },
  // Open a series on one of the addresses `phoneCapture.status` lists ({ address, continueSeries? }),
  // on a click only: it opens a page any phone on that network can reach with the QR.
  // `continueSeries`: a waiting series' id, whose photos go on (« Add photos »); `redo`: names of its
  // photos COLMAP could not place, whose sides the phone shows in red.
  'phoneCapture.start': {
    permission: 'phone:capture',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const address = str(payload?.address, 64);
      if (!address) throw new Error('MISSING_ADDRESS');
      const continueSeries = str(payload?.continueSeries, 64);
      const redo = Array.isArray(payload?.redo) ? (payload.redo as unknown[]).filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 64)).slice(0, 400) : [];
      return unwrap(await withIpcTimeout(window.mnemo.phoneCapture.start({ address, ...(continueSeries ? { continueSeries } : {}), ...(redo.length ? { redo } : {}) }), 'phoneCapture.start', HOSTING_TIMEOUT_MS), 'phoneCapture.start');
    },
  },
  // Close the open series (« Done »): its photos wait in the host's working
  // folder until they are placed. Answers the closed series, or null.
  'phoneCapture.stop': {
    permission: 'phone:capture',
    handler: async () => unwrap(await withIpcTimeout(window.mnemo.phoneCapture.stop(), 'phoneCapture.stop'), 'phoneCapture.stop'),
  },
  // The vaults a series can go into: not a sandbox, watching a folder that takes photos.
  'phoneCapture.destinations': {
    permission: 'phone:capture',
    handler: async () => ({ vaults: await photoDestinations() }),
  },
  // Place a closed series in a vault ({ seriesId, workspaceId }), on a click only.
  // Answers the folder the photos are in (for splat.start's photosDir) and their count.
  'phoneCapture.deliver': {
    permission: 'phone:capture',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const seriesId = str(payload?.seriesId, 64);
      const workspaceId = str(payload?.workspaceId, 200);
      if (!seriesId || !workspaceId) throw new Error('MISSING_SERIES_OR_VAULT');
      return unwrap(await withIpcTimeout(window.mnemo.phoneCapture.deliver({ seriesId, workspaceId }), 'phoneCapture.deliver', ASSET_TIMEOUT_MS), 'phoneCapture.deliver');
    },
  },
  // Place a closed series in a NEW vault ({ seriesId, name }) watching its own folder,
  // on a click only: no folder to choose.
  'phoneCapture.deliverToNewVault': {
    permission: 'phone:capture',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const seriesId = str(payload?.seriesId, 64);
      const name = str(payload?.name, 80)?.trim();
      if (!seriesId || !name) throw new Error('MISSING_SERIES_OR_NAME');
      return deliverToNewVault(seriesId, name);
    },
  },
  // Place a closed series in a folder the person picks, outside memory ({ seriesId }),
  // on a click only. Null when the dialog was closed.
  'phoneCapture.deliverToFolder': {
    permission: 'phone:capture',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const seriesId = str(payload?.seriesId, 64);
      if (!seriesId) throw new Error('MISSING_SERIES');
      return deliverToFolder(seriesId);
    },
  },
  // Throw a closed series away ({ seriesId }), on a click only: the person's explicit « Delete ».
  'phoneCapture.discard': {
    permission: 'phone:capture',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const seriesId = str(payload?.seriesId, 64);
      if (!seriesId) throw new Error('MISSING_SERIES');
      return unwrap(await withIpcTimeout(window.mnemo.phoneCapture.discard({ seriesId }), 'phoneCapture.discard'), 'phoneCapture.discard');
    },
  },
  // Some photos of a closed series to the bin ({ seriesId, names, seen: the count the screen showed }), on a click only: the person
  // picked the bad ones. The others are renumbered 001, 002…; answers { photos } left.
  'phoneCapture.removePhotos': {
    permission: 'phone:capture',
    handler: async ({ payload, fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      const seriesId = str(payload?.seriesId, 64);
      if (!seriesId) throw new Error('MISSING_SERIES');
      const names = Array.isArray(payload?.names) ? (payload.names as unknown[]).filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 64)).slice(0, 1000) : [];
      const seen = typeof payload?.seen === 'number' ? payload.seen : -1;
      // Main gives each photo 15 s in the bin: a big pick takes minutes, the frame waits for it.
      return unwrap(await withIpcTimeout(window.mnemo.phoneCapture.removePhotos({ seriesId, names, seen }), 'phoneCapture.removePhotos', 600_000), 'phoneCapture.removePhotos');
    },
  },
  // Can a phone reach this PC on { address } (one `phoneCapture.status` lists):
  // { state: open | closed | unknown, network, vpn[] }. On Windows only; about 4 s.
  'phoneCapture.firewall': {
    permission: 'phone:capture',
    handler: async ({ payload }) => {
      const address = str(payload?.address, 64);
      if (!address) throw new Error('MISSING_ADDRESS');
      return unwrap(await withIpcTimeout(window.mnemo.phoneCapture.firewall({ address }), 'phoneCapture.firewall', 20_000), 'phoneCapture.firewall');
    },
  },
  // Lets phones in through Windows' firewall, on a click only: Windows asks the
  // person for an administrator's yes. ELEVATION_REFUSED when they say no.
  'phoneCapture.allowFirewall': {
    permission: 'phone:capture',
    handler: async ({ fromFocusedFrame }) => {
      if (!fromFocusedFrame) throw new Error('NOT_FROM_A_GESTURE');
      // Main waits up to 150 s on the person: the frame a little longer.
      return unwrap(await withIpcTimeout(window.mnemo.phoneCapture.allowFirewall(), 'phoneCapture.allowFirewall', 160_000), 'phoneCapture.allowFirewall');
    },
  },
};
