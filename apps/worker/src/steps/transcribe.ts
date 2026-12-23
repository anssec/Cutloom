import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { addAsset, addJobEvent, addVersion, listAssets, transitionJob } from '@video-workflow/core/db';
import { buildCaptionTrack, transcriptSchema, type Transcript } from '@video-workflow/core/domain';
import type { StepHandler } from '../runner';
import type { StepDeps } from './types';

export function createTranscribeStep(deps: StepDeps): StepHandler {
  return async (ctx) => {
    const { job } = ctx;
    const source = listAssets(ctx.db, job.id, 'source').at(-1);
    if (!source) throw new Error('source_not_found');

    const workDir = path.join(ctx.dataDir, 'jobs', job.id, 'audio');
    mkdirSync(workDir, { recursive: true });
    const transcriptPath = path.join(workDir, 'transcript.json');

    let transcript: Transcript | null = null;
    if (existsSync(transcriptPath)) {
      try {
        const parsed = transcriptSchema.parse(JSON.parse(readFileSync(transcriptPath, 'utf8')));
        transcript = parsed.words.length > 0 ? parsed : null;
      } catch {
        transcript = null;
      }
    }

    if (!transcript) {
      const result = await deps.transcribeAudio({
        sourcePath: source.path,
        workDir,
        model: deps.config.whisperModel,
        pythonBin: deps.config.whisperPython,
        scriptPath: deps.config.transcribeScript,
        cacheDir: path.join(ctx.dataDir, 'models', 'whisper'),
        signal: ctx.signal,
      });
      transcript = result.transcript;
    }

    if (transcript.words.length === 0) throw new Error('no speech detected');

    addAsset(ctx.db, {
      jobId: job.id,
      kind: 'transcript',
      path: transcriptPath,
      meta: { language: transcript.language, words: transcript.words.length },
    });
    const captionTrack = buildCaptionTrack(transcript);
    if (captionTrack.cues.length > 0) {
      addVersion(ctx.db, {
        jobId: job.id,
        kind: 'captions',
        payload: captionTrack,
        createdBy: 'generated',
      });
    }
    addJobEvent(
      ctx.db,
      job.id,
      'transcript_ready',
      `Transcript ready (${transcript.words.length} words, ${transcript.language}).`,
    );
    transitionJob(ctx.db, job.id, 'transcribing', 'planning');
  };
}
