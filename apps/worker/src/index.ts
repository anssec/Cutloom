import path from 'node:path';
import { openDb, touchWorkerHeartbeat } from '@video-workflow/core/db';
import { loadConfig } from './config';
import { runNextJob, sleep, type WorkerRuntime } from './runner';
import { createSteps } from './steps';
import { loadLlmProviders, PooledLlmClient } from './llm/pool';
import { probeMedia } from './tools/ffprobe';
import { downloadUrl } from './tools/ytdlp';
import { defaultTranscribeScript, transcribeAudio } from './tools/whisper';
import { renderVideo } from './media/render';
import { renderTopicVideo } from './media/topicRender';
import { searchWeb } from './tools/webSearch';
import { defaultVoiceScript, synthesizeVoice } from './tools/voice';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = openDb(path.join(config.dataDir, 'app.sqlite3'));
  const providers = loadLlmProviders(process.env);
  const antigravityCommand = process.env.ANTIGRAVITY_CLI;
  const antigravityFirstTasks = (process.env.ANTIGRAVITY_TASKS ?? 'topic_subtopics,topic_script_proofread')
    .split(',')
    .map((task) => task.trim())
    .filter(Boolean);
  const client = new PooledLlmClient(providers, {
    ...(antigravityCommand
      ? {
          antigravity: {
            command: antigravityCommand,
            ...(process.env.ANTIGRAVITY_MODEL ? { model: process.env.ANTIGRAVITY_MODEL } : {}),
            ...(process.env.ANTIGRAVITY_EFFORT ? { effort: process.env.ANTIGRAVITY_EFFORT } : {}),
          },
        }
      : {}),
    antigravityFirstTasks,
  });
  const steps = createSteps({
    probeMedia,
    downloadUrl: (url, destDir, opts) =>
      downloadUrl(url, destDir, { ...(opts ?? {}), ytdlpPath: opts?.ytdlpPath ?? config.ytdlpPath }),
    transcribeAudio,
    renderVideo,
    renderTopicVideo,
    searchWeb: (query, opts) =>
      searchWeb(query, {
        ...(opts?.limit !== undefined ? { limit: opts.limit } : {}),
        ...(opts?.signal ? { signal: opts.signal } : {}),
      }),
    synthesizeVoice: ({ text, language, outputPath, workDir, signal }) =>
      synthesizeVoice({
        text,
        language,
        outputPath,
        workDir,
        referencePath: language === 'hi' ? config.voiceReferenceHi : config.voiceReference,
        pythonBin: config.voicePython,
        scriptPath: process.env.VOICE_SCRIPT ?? defaultVoiceScript,
        ...(signal ? { signal } : {}),
      }),
    llm: { completeJson: (args) => client.completeJson(args) },
    config: {
      whisperModel: config.whisperModel,
      whisperPython: config.whisperPython,
      transcribeScript: process.env.WHISPER_SCRIPT ?? defaultTranscribeScript,
    },
  });

  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  // Heartbeat so the web API can tell a live worker from a dead one (a job stuck in a
  // processing state while the heartbeat is stale is an orphan the user may force-delete).
  const writeHeartbeat = () => {
    try {
      touchWorkerHeartbeat(db);
    } catch (error) {
      console.error('worker heartbeat failed', error);
    }
  };
  writeHeartbeat();
  const heartbeatTimer = setInterval(writeHeartbeat, 5_000);

  const runtime: WorkerRuntime = { steps, pollMs: config.pollMs, dataDir: config.dataDir };
  if (providers.length === 0 && !antigravityCommand) {
    console.warn('No LLM providers are configured (TokenHarbor/TokenRouter/DeepSeek/Antigravity); planning and metadata steps will fail.');
  } else {
    console.log(
      `LLM providers: ${[...providers.map((provider) => provider.name), ...(antigravityCommand ? ['antigravity'] : [])].join(' -> ')}`,
    );
  }
  console.log('worker started');
  while (!stopping) {
    try {
      const ran = await runNextJob(db, runtime);
      if (!ran) await sleep(config.pollMs);
    } catch (error) {
      console.error('worker loop error', error);
      await sleep(config.pollMs);
    }
  }
  clearInterval(heartbeatTimer);
  db.close();
  console.log('worker stopped');
}

main().catch((error) => {
  console.error('worker crashed', error);
  process.exitCode = 1;
});
