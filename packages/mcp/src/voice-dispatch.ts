/**
 * Tool handlers and polling helpers for voice rendering (single jobs and scenes).
 *
 * Extracted from index.ts so the main dispatcher stays concise.
 */

import type { MnemoWsClient, VoiceJob, VoiceScene } from './ws-client.js';
import { renderReport, sceneReport, voiceError } from './format.js';

/**
 * Poll a render until it settles or the caller's patience runs out.
 *
 * Returning the job either way is the point: an agent that gets a timeout
 * cannot tell a slow render from a dead one, and its natural next move — start
 * again — doubles a wait it was already inside, on an engine that can only do
 * one synthesis at a time. So a render still going comes back as a render still
 * going, with the id to poll.
 *
 * The interval widens as the wait grows: a short script is caught within a
 * second, a long one is not polled sixty times for nothing.
 */
async function waitForRender(
  client: MnemoWsClient,
  started: VoiceJob,
  waitSeconds: number,
): Promise<VoiceJob> {
  const deadline = Date.now() + waitSeconds * 1000;
  let job = started;
  let interval = 1_000;
  while (job.state === 'rendering' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, Math.min(interval, Math.max(0, deadline - Date.now()))));
    interval = Math.min(interval * 1.4, 8_000);
    const r = await client.voiceStatus(job.id);
    // A status call that fails mid-wait must not erase what we already know:
    // keep the last good snapshot and let the caller poll again.
    if (r.success && r.job) job = r.job;
    else break;
  }
  return job;
}

/** {@link waitForRender} for a scene (doc 262): same widening poll, same rule, a scene still going comes back as still going. */
async function waitForScene(
  client: MnemoWsClient,
  started: VoiceScene,
  waitSeconds: number,
): Promise<VoiceScene> {
  const deadline = Date.now() + waitSeconds * 1000;
  let scene = started;
  let interval = 1_000;
  while (scene.state === 'rendering' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, Math.min(interval, Math.max(0, deadline - Date.now()))));
    interval = Math.min(interval * 1.4, 8_000);
    const r = await client.voiceSceneStatus(scene.id);
    if (r.success && r.scene) scene = r.scene;
    else break;
  }
  return scene;
}

/** Dispatch one of the five `mnemosyne_voice_*` tools. Returns the text reply, or null if not a voice tool. */
export async function handleVoiceTool(
  client: MnemoWsClient,
  tool:   string,
  args:   Record<string, unknown>,
): Promise<string | null> {
  switch (tool) {
    case 'mnemosyne_voice_list': {
      const r = await client.voiceEngines();
      if (!r.success) return voiceError(r.error);

      const engines = (r.engines ?? []).map((e) =>
        `- **${e.id}**: ${e.installed ? 'installed' : 'NOT installed'}${e.clones ? ', can clone a voice' : ', fixed voices only (cannot clone)'}`
      ).join('\n');

      // A missing default sample is stated, not omitted: "no voice recorded"
      // and "a voice is there" must not render the same way.
      const clones = (r.clones ?? []).length
        ? (r.clones ?? []).map((c) => {
            const len = c.seconds === null ? 'length unreadable' : `${c.seconds}s reference`;
            const warn = c.warning ? `, ⚠ ${c.warning}` : '';
            return `- **${c.name}**${c.isDefault ? ' _(the sample recorded in the app)_' : ''}: ${len}${warn}`;
          }).join('\n')
        : '_No reference voice on this machine. The user records one in the app: Settings → Voice. You cannot create one._';

      const piper = (r.piperVoices ?? []).length ? `\n\n**Piper voices installed:** ${(r.piperVoices ?? []).join(', ')}` : '';
      return (
        `# Voices available\n\n## Engines\n${engines}\n\n## Reference voices (for cloning)\n${clones}${piper}\n\n`
        + `Rendered files are written to \`${r.outputDir ?? '(unknown)'}\`. Max ${r.maxScriptChars ?? 20000} characters per render. `
        + `split a longer script into scenes.\n\n`
        + `⚠ A clone name not in the list above is REFUSED, never substituted. Do not guess one.`
      );
    }

    case 'mnemosyne_voice_speak': {
      const script = String(args['text'] ?? '');
      if (!script.trim()) return 'Nothing to speak: `text` is empty.';
      const waitSeconds = Math.min(240, Math.max(0, Number(args['wait_seconds'] ?? 60)));

      const started = await client.voiceSpeak({
        text:     script,
        clone:    args['clone']    !== undefined ? String(args['clone'])    : undefined,
        engine:   args['engine']   !== undefined ? String(args['engine'])   : undefined,
        language: args['language'] !== undefined ? String(args['language']) : undefined,
        title:    args['title']    !== undefined ? String(args['title'])    : undefined,
        speed:    args['speed']    !== undefined ? Number(args['speed'])    : undefined,
      });
      if (!started.success || !started.job) return voiceError(started.error);

      // Wait, but never silently: whichever way this returns, the agent is
      // told what state the render is actually in and what to do next.
      const job = await waitForRender(client, started.job, waitSeconds);
      return renderReport(job, waitSeconds);
    }

    case 'mnemosyne_voice_status': {
      const jobId = args['job_id'] !== undefined ? String(args['job_id']) : '';
      if (args['cancel'] === true) {
        if (!jobId) return 'Give a `job_id` to cancel.';
        const r = await client.voiceCancel(jobId);
        if (!r.success) return voiceError(r.error);
        return r.stopped
          ? `Render \`${jobId}\` will stop at the next segment boundary (up to ~2s). No file will be written.`
          : `Render \`${jobId}\` was not running, nothing to stop.`;
      }
      const r = await client.voiceStatus(jobId || undefined);
      if (!r.success) return voiceError(r.error);
      if (r.job) return renderReport(r.job, 0);
      const jobs = r.jobs ?? [];
      if (!jobs.length) return 'No voice render in this session.';
      return `# Voice renders (${jobs.length})\n\n` + jobs.map((j) =>
        `- \`${j.id}\`: **${j.state}** · ${j.segmentsDone}/${j.segments} segments · ${j.path ?? 'no file'}`
      ).join('\n');
    }

    case 'mnemosyne_voice_scene': {
      const waitSeconds = Math.min(240, Math.max(0, Number(args['wait_seconds'] ?? 60)));
      const sceneId = args['scene_id'] !== undefined ? String(args['scene_id']) : '';
      if (sceneId) {
        // A retake: one line said again, the rest of the scene untouched.
        const line = Number(args['line']);
        if (!Number.isInteger(line) || line < 1) return 'A retake needs `line`, the 1-based number of the line to say again.';
        const r = await client.voiceSceneRetake(sceneId, line, args['text'] !== undefined ? String(args['text']) : undefined);
        if (!r.success || !r.scene) return voiceError(r.error);
        return sceneReport(await waitForScene(client, r.scene, waitSeconds), waitSeconds);
      }
      const script = String(args['script'] ?? '');
      if (!script.trim()) return 'Nothing to speak: `script` is empty. To retake a line, give `scene_id` and `line`.';
      const cast = args['cast'];
      if (!cast || typeof cast !== 'object' || Array.isArray(cast)) {
        return voiceError('MISSING_CAST: give `cast`, e.g. {"0": "default", "1": "narrateur"}');
      }
      const started = await client.voiceSceneStart({
        script,
        cast:     cast as Record<string, string>,
        engine:   args['engine']   !== undefined ? String(args['engine'])   : undefined,
        language: args['language'] !== undefined ? String(args['language']) : undefined,
        title:    args['title']    !== undefined ? String(args['title'])    : undefined,
      });
      if (!started.success || !started.scene) return voiceError(started.error);
      return sceneReport(await waitForScene(client, started.scene, waitSeconds), waitSeconds);
    }

    case 'mnemosyne_voice_scene_status': {
      const sceneId = args['scene_id'] !== undefined ? String(args['scene_id']) : '';
      if (args['cancel'] === true) {
        if (!sceneId) return 'Give a `scene_id` to cancel.';
        const r = await client.voiceSceneCancel(sceneId);
        if (!r.success) return voiceError(r.error);
        return r.stopped
          ? `Scene \`${sceneId}\` will stop at the next line boundary. No scene.wav will be written.`
          : `Scene \`${sceneId}\` was not running, nothing to stop.`;
      }
      const r = await client.voiceSceneStatus(sceneId || undefined);
      if (!r.success) return voiceError(r.error);
      if (r.scene) return sceneReport(r.scene, 0);
      const scenes = r.scenes ?? [];
      if (!scenes.length) return 'No voice scene in this session.';
      return `# Voice scenes (${scenes.length})\n\n` + scenes.map((s) =>
        `- \`${s.id}\`: **${s.state}** · ${s.linesDone}/${s.lines.length} lines · ${s.path ?? 'no scene.wav'}`
      ).join('\n');
    }

    default:
      return null;
  }
}
