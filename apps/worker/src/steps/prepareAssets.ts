import path from 'node:path';
import { addAsset, addJobEvent, addVersion, getLatestVersion, listAssets, transitionJob } from '@video-workflow/core/db';
import { buildCaptionTrack, containsDevanagari, topicScriptSchema } from '@video-workflow/core/domain';
import type { StepHandler } from '../runner';
import type { StepDeps } from './types';

export function buildVoiceoverText(script: { hook: string; scenes: Array<{ narration: string }>; cta: string }): string {
  return [script.hook, ...script.scenes.map((scene) => scene.narration), script.cta]
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n\n');
}

export function createPrepareAssetsStep(deps: StepDeps): StepHandler {
  return async (ctx) => {
    const { job, db } = ctx;
    if (job.mode !== 'topic') throw new Error('Prepare-assets step requires a topic job');
    if (!deps.synthesizeVoice) throw new Error('Voice cloning is not configured');
    const scriptVersion = getLatestVersion(db, job.id, 'script');
    if (!scriptVersion) throw new Error('script not found');
    const script = topicScriptSchema.parse(scriptVersion.payload);
    const text = buildVoiceoverText(script);
    if (!text) throw new Error('script has no narration');
    const requestedLanguage = (job.input as { language?: 'en' | 'hi' }).language;
    const language: 'en' | 'hi' =
      requestedLanguage === 'hi' || containsDevanagari(text)
        ? 'hi'
        : requestedLanguage === 'en'
          ? 'en'
          : 'en';

    const audioDir = path.join(ctx.dataDir, 'jobs', job.id, 'audio');
    const voiceoverPath = path.join(audioDir, 'voiceover.wav');
    const workDir = path.join(audioDir, 'tts');
    ctx.log(`generating voiceover with cloned voice (${language}, ${text.length} chars)`);
    await deps.synthesizeVoice({
      text,
      language,
      outputPath: voiceoverPath,
      workDir,
      signal: ctx.signal,
    });
    if (ctx.signal.aborted) throw new Error('voiceover cancelled');
    const voiceInfo = await deps.probeMedia(voiceoverPath);
    const durationSec = voiceInfo.durationSec;
    if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error('voiceover duration is missing');
    ctx.log(`voiceover generated (${durationSec.toFixed(1)}s)`);

    const transcriptResult = await deps.transcribeAudio({
      sourcePath: voiceoverPath,
      workDir: path.join(audioDir, 'voice-transcript'),
      model: deps.config.whisperModel,
      pythonBin: deps.config.whisperPython,
      scriptPath: deps.config.transcribeScript,
      cacheDir: path.join(ctx.dataDir, 'models', 'whisper'),
      signal: ctx.signal,
    });
    ctx.log(`voiceover transcript ready (${transcriptResult.transcript.words.length} words, ${transcriptResult.transcript.language})`);

    const voiceoverAsset = addAsset(db, {
      jobId: job.id,
      kind: 'voiceover',
      path: voiceoverPath,
      meta: { durationSec, voice: 'owner-clone', language },
    });
    const captionTrack = buildCaptionTrack(transcriptResult.transcript);
    if (captionTrack.cues.length > 0) {
      addVersion(db, {
        jobId: job.id,
        kind: 'captions',
        payload: captionTrack,
        createdBy: 'generated',
      });
    }
    addAsset(db, {
      jobId: job.id,
      kind: 'transcript',
      path: transcriptResult.transcriptPath,
      meta: { language: transcriptResult.transcript.language, source: 'voiceover' },
    });
    addVersion(db, {
      jobId: job.id,
      kind: 'voiceover',
      payload: { assetId: voiceoverAsset.id, durationSec, language, voice: 'owner-clone' },
      createdBy: 'generated',
    });
    addVersion(db, {
      jobId: job.id,
      kind: 'plan',
      payload: {
        title: script.title,
        hookText: script.hook,
        segments: [{ start: 0, end: durationSec, reason: 'topic narration' }],
      },
      createdBy: 'generated',
    });
    addJobEvent(db, job.id, 'voiceover_ready', `Voiceover ready (${Math.round(durationSec)}s).`);
    transitionJob(db, job.id, 'preparing_assets', 'rendering');
  };
}
