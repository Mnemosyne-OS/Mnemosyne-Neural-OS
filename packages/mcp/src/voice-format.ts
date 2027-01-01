/**
 * Pure formatting helpers for voice rendering (single jobs and multi-speaker scenes).
 *
 * Extracted from format.ts and re-exported from format.ts so existing callers
 * and tests keep importing from `./format.js` unchanged.
 */

/**
 * Turn a host-side voice error into something an agent can act on.
 *
 * The engine's codes are precise and unreadable; each one has exactly one right
 * next move, and spelling it out is what stops an agent from retrying the same
 * call with a different guess — which, for UNKNOWN_CLONE, would mean shipping a
 * voice-over in the wrong person's voice.
 */
export function voiceError(code: string | undefined): string {
  const raw = code ?? 'unknown error';
  if (raw.startsWith('UNKNOWN_CLONE')) {
    return `${raw}\n\nThe voice you named does not exist. Call mnemosyne_voice_list for the real list and ask the user which one they meant.`
      + ` Do NOT retry with another name: a voice-over in the wrong voice sounds perfectly fine and is worthless.`;
  }
  if (raw.startsWith('CLONE_NOT_SUPPORTED')) {
    return `${raw}\n\nThat engine has fixed voices. Use "qwen3", "chatterbox" or "zonos" to clone, or drop the clone argument.`;
  }
  if (raw.startsWith('ENGINE_RETIRED')) {
    return `${raw}\n\nThat engine was removed from Mnemosyne OS. Use one the message lists, or omit engine and the host picks the best installed one.`;
  }
  if (raw.startsWith('ENGINE_NOT_INSTALLED') || raw.startsWith('NO_CLONING_ENGINE') || raw.startsWith('NO_TTS_ENGINE')) {
    return `${raw}\n\nThe user installs local voices from Settings → Voice in the Mnemosyne OS app. This is a multi-GB download, so tell them rather than waiting.`;
  }
  if (raw.startsWith('SCOPE_DENIED') || raw.startsWith('INTENT_DENIED')) {
    return `${raw}\n\nVoice rendering was not authorized for this MCP. It needs MNEMO_VOICE=1 in the MCP config AND the human approving the "voice:speak" permission when the app asks.`;
  }
  if (raw.startsWith('LICENSE_REQUIRED')) {
    return `${raw}\n\nLocal neural voices are a licensed feature of Mnemosyne OS. Nothing to retry here.`;
  }
  if (raw.startsWith('SCRIPT_TOO_LONG')) {
    return `${raw}\n\nSplit the script into scenes and render one file per scene.`;
  }
  if (raw.startsWith('UNCAST_SPEAKER') || raw.startsWith('MISSING_CAST') || raw.startsWith('BAD_CAST_ENTRY')) {
    return `${raw}\n\nEvery speaker number used in the script needs a voice in \`cast\`, e.g. {"0": "default", "1": "narrateur"}.`
      + ` Take the names from mnemosyne_voice_list and ask the user which voice plays which character. Do NOT give two characters the default voice to get past this.`;
  }
  if (raw.startsWith('SCENE_NO_SPEAKER') || raw.startsWith('SCENE_TEXT_BEFORE_FIRST_SPEAKER') || raw.startsWith('SPEAKER_OUT_OF_RANGE')) {
    return `${raw}\n\nOpen every line with <|speaker:N|>, N from 0 to 15, and put no words before the first tag.`;
  }
  if (raw.startsWith('EMPTY_LINE')) {
    return `${raw}\n\nStage directions are removed, never spoken, so a line made only of them has nothing to say. Add words or drop the line.`;
  }
  return raw;
}

/** The shape {@link sceneReport} needs: a subset of the host's scene object. */
export interface VoiceSceneLike {
  id: string;
  state: string;
  engine?: string;
  dir?: string;
  lines?: Array<{ index: number; speaker: number; clone: string; text: string; directions: string[]; path: string | null; takes: number }>;
  linesDone?: number;
  path?: string | null;
  seconds?: number | null;
  directionsRemoved?: number;
  error?: string | null;
}

/** Seconds → "3m 20s". */
function human(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/**
 * Report a scene's state to the agent (doc 262). Like a render, a scene still
 * going is reported as still going, with the id to poll. A finished scene
 * lists every line file, so a retake can name its line, and says which stage
 * directions were dropped: the human must know a "[laughs]" was not played.
 */
export function sceneReport(scene: VoiceSceneLike, waited: number): string {
  const lines = scene.lines ?? [];
  const done = scene.linesDone ?? 0;
  const dropped = lines.filter((l) => l.directions.length)
    .map((l) => `line ${l.index}: ${l.directions.map((d) => `[${d}]`).join(' ')}`);
  const droppedNote = dropped.length
    ? `\n\n⚠ Stage directions removed, NOT played (no local engine plays them): ${dropped.join('; ')}. Tell the user.`
    : '';

  if (scene.state === 'done') {
    const rows = lines.map((l) =>
      `| ${l.index} | ${l.speaker} | ${l.clone} | ${l.takes} | \`${l.path ?? '-'}\` |`).join('\n');
    return `# Scene ready\n\n**Scene:** \`${scene.path}\`\n`
      + `**Length:** ${scene.seconds === null || scene.seconds === undefined ? 'unknown' : `${scene.seconds}s`}`
      + ` · ${lines.length} lines on ${scene.engine ?? 'the local engine'}\n`
      + `**Folder:** \`${scene.dir ?? '(unknown)'}\` (one WAV per line, scene.json, scene.wav)\n\n`
      + `| Line | Speaker | Voice | Takes | File |\n|---|---|---|---|---|\n${rows}`
      + `${droppedNote}\n\nTell the user the scene path. To say one line again, call mnemosyne_voice_scene with this scene_id and the line number.`;
  }
  if (scene.state === 'failed') {
    return `# Scene failed\n\n${voiceError(scene.error ?? undefined)}\n\nScene \`${scene.id}\`, ${done}/${lines.length} line files written`
      + ` in \`${scene.dir ?? '(unknown)'}\` (named in scene.json).`;
  }
  if (scene.state === 'cancelled') {
    return `Scene \`${scene.id}\` was cancelled after ${done}/${lines.length} lines. No scene.wav was written.`;
  }
  return `# Still rendering\n\nScene \`${scene.id}\`: ${done}/${lines.length} lines done.\n\n`
    + `${waited > 0 ? `Waited ${human(waited)}; ` : ''}`
    + `synthesis runs at roughly real time. Call mnemosyne_voice_scene_status with this scene id to check again. Do NOT start the scene over.`
    + droppedNote;
}

/** The shape {@link renderReport} needs — a subset of the host's job object. */
export interface VoiceJobLike {
  id: string;
  state: string;
  engine?: string;
  clone?: string | null;
  cloneWarning?: string | null;
  segments?: number;
  segmentsDone?: number;
  path?: string | null;
  seconds?: number | null;
  error?: string | null;
  etaSeconds?: number | null;
  realtimeFactor?: number | null;
}

/**
 * Report a render's state to the agent.
 *
 * A render still running is reported as still running, with the id to poll —
 * never as a finished job with a missing file. That distinction is the whole
 * point of the job model: an agent that reads "done, path: none" concludes the
 * render produced nothing and starts over, doubling a wait it was already in.
 */
export function renderReport(job: VoiceJobLike, waited: number): string {
  const done = job.segmentsDone ?? 0;
  const total = job.segments ?? 0;
  const progress = total ? ` (${done}/${total} segments)` : '';

  if (job.state === 'done') {
    const warn = job.cloneWarning
      ? `\n\n⚠ The reference voice had a problem: ${job.cloneWarning}. Listen before publishing: the resemblance may be poor.`
      : '';
    return `# Voice-over ready\n\n**File:** \`${job.path}\`\n`
      + `**Length:** ${job.seconds === null || job.seconds === undefined ? 'unknown' : `${job.seconds}s`}\n`
      + `**Voice:** ${job.clone ?? 'the engine\'s built-in voice'} on ${job.engine ?? 'the local engine'}${progress}\n`
      + `${warn}\n\nTell the user the path. The file is a WAV, and every video editor reads it.`;
  }
  if (job.state === 'failed') {
    return `# Render failed\n\n${voiceError(job.error ?? undefined)}\n\nJob \`${job.id}\`, stopped at segment ${done + 1} of ${total}. No file was written.`;
  }
  if (job.state === 'cancelled') {
    return `Render \`${job.id}\` was cancelled after ${done}/${total} segments. No file was written.`;
  }
  // Still rendering.
  const eta = typeof job.etaSeconds === 'number' ? `, about ${human(job.etaSeconds)} left` : '';
  return `# Still rendering\n\nJob \`${job.id}\`: ${done}/${total} segments done${eta}.\n\n`
    + `${waited > 0 ? `Waited ${human(waited)}; ` : ''}`
    + `synthesis runs at roughly real time, so a long script takes as long as it plays. `
    + `Call mnemosyne_voice_status with this job id to check again. Do NOT start the render over.`;
}
