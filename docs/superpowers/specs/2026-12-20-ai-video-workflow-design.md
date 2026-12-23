# AI Video Workflow Web App - Design

**Date:** 2026-12-20
**Status:** Draft for owner approval
**Project:** AI video workflow on a home Ubuntu server

## 1. What this is and why

The owner wants a mostly hands-off pipeline that turns either existing video (a link or an uploaded file) or a topic idea into publish-ready YouTube and Instagram videos. The owner supervises through a web app on the home server: approves scripts, videos, titles/descriptions and uploads, and gives feedback to regenerate. The system does the downloading, transcription, planning, editing, captioning, metadata writing and (where accounts allow) uploading.

The aim is to cut manual work enough to publish consistently and earn from YouTube and Instagram. It is a personal tool for one owner and their channels, not a product for other creators.

## 2. Decisions the owner has made

- Everything runs on the owner's Ubuntu home server.
- The interface is a web app built with Next.js (TypeScript). The earlier Telegram-bot idea is set aside.
- Media work uses free, open-source, command-line tools; free stock APIs (Pexels/Pixabay) are the default visuals. **AI-generated images and short AI video clips are allowed** through an optional cloud provider (paid per use; the server has no GPU).
- Both output formats, chosen per job: vertical short (9:16, 30-90 s) and long-form (16:9, 5-15 min).
- For long-form 16:9 jobs, Instagram gets an automatically cut vertical 9:16 Reel (a highlight) made from the long-form's source assets and plan; the long-form itself goes to YouTube.
- Three input modes: edit from a URL, edit from an uploaded video, create from a topic.
- The owner reviews and can give feedback to regenerate: the script (topic mode), the finished video (and the derived Reel), the titles/descriptions, and the final upload.
- Optional style samples, with previously supplied samples reusable.
- Topic videos use the owner's own voiceover.
- DeepSeek does the thinking; it is text-only. DSH and Antigravity are not part of the running workflow.
- The server is a Lenovo with an Intel Core i3-6006U (2 cores / 4 threads, 2.0 GHz), 18 GiB RAM + 4 GiB swap, no GPU, x86_64; Ubuntu 26.04.1 LTS; Docker 29.10.0 and Compose v5.7.1 installed and running; ffmpeg 8.0.1 present; Tailscale running (100.119.72.103).

## 3. Goals and non-goals

### Goals

- One web app where the owner starts any of the three modes and follows a job from input to publish.
- Persistent jobs: planning, rendering, approvals and feedback survive web/worker/server restarts.
- Deterministic approval gates; nothing is published without explicit owner action.
- Reusable style presets built from samples and previous jobs.
- Metadata written per platform (YouTube, Instagram) after video approval, editable in the UI, regenerated on feedback.
- Long-form jobs can produce a reviewed vertical Reel for Instagram as a second output.
- Optional AI-generated images or short video clips for visuals, with cost caps and stock/card fallbacks.
- Runs with the open-source stack on a CPU-only Ubuntu server; configurable for bigger hardware.
- Costs are visible (DeepSeek token usage and AI-visual usage/cost per job) and bounded by configurable limits.
- Reviewing and approving works on a phone browser as well as a laptop.

### Non-goals (v1)

- Multi-user service, sign-ups, billing or quotas for other creators.
- Multiple YouTube channels or Instagram accounts per install (one account per platform in v1).
- Local generative image/video models on the server (no GPU; AI generation uses cloud APIs).
- Voice cloning.
- Custom YouTube thumbnails (YouTube's pick-a-frame default for long-form; later add-on).
- A desktop GUI video editor or desktop automation.
- Telegram (or other chat) as a full interface. A one-way "needs review" alert could be added later.
- Analytics, comment management or channel-growth tooling.
- Publishing to TikTok, Facebook, X or others.
- Publishing the 16:9 long-form file itself to Instagram (Instagram gets the derived vertical Reel).
- Combining multiple uploaded source videos into one job (URL/upload modes take one primary source).
- Frame-level timeline editing; feedback is natural language plus a few preset controls.

### Anti-goals

- Publishing anything the owner has not approved.
- Editing or reposting content the owner has no right to use.
- Letting the language model execute arbitrary shell commands or choose arbitrary ffmpeg filters.
- Generating real-person likenesses or other misleading synthetic media.

## 4. Constraints and how they shape the build

- **DeepSeek is text-only.** It writes scripts, edit plans, caption text, metadata and feedback interpretations. Every media operation is done by ffmpeg/ffprobe, yt-dlp, Whisper, Piper or the AI visual provider. DSH is a desktop harness, not a runtime dependency; the app calls DeepSeek's API with its own key.
- **Long work cannot live in web requests.** Next.js route handlers and server actions are for quick interactions. Rendering, transcription, downloads and AI generation run in a separate worker process that reads jobs from the shared database.
- **Browser uploads.** Raw videos and voiceovers are uploaded straight from the browser. The upload route must stream to disk (never buffer the whole file in memory) and the size cap is configurable (default 2 GB). Server actions are not used for large files; a streaming route handler is.
- **Home server access.** The app is on the home network by default. Remote use is through Tailscale (free, private). Optional Cloudflare Tunnel is needed only for Instagram's public `video_url` requirement (or if the owner wants remote access without Tailscale). No public exposure by default.
- **Platform quotas.** YouTube `videos.insert` costs about 1,600 quota units; the default 10,000/day allows roughly 6 uploads a day. Instagram's API allows 50 published posts per 24 h, needs a Professional account linked to a Facebook Page and a Meta app, and uses a long-lived token (about 60 days). Both need clear errors and re-setup instructions.
- **Rights and policy.** URL mode is only for content the owner owns or has permission to use. Reused or lightly edited third-party content risks copyright strikes and demonetisation on both platforms. The UI shows this reminder and requires a confirm tick before a URL job starts; it is not technically enforced.
- **The server (verified over SSH on 2026-12-20).** Ubuntu 26.04.1 LTS on a Lenovo; Intel Core i3-6006U (2 cores / 4 threads, 2.0 GHz, x86_64); 18 GiB RAM + 4 GiB swap; no GPU; Docker 29.10.0 and Compose v5.7.1 active; ffmpeg 8.0.1 on the host (the worker image still ships its own tools); 106 GiB free on the 218 GiB root SSD and 821 GiB free on the 916 GiB HDD mounted at `/mnt/nas` (job media should live on the NAS). The host already runs Nextcloud, Beszel and other services on ports 8080-8096 and 9099; the app uses port **3100** (checked free on 2026-12-20; 3001, 3100, 3101, 3102, 3200, 3300 were free). Tailscale is active at 100.119.72.103. Consequences: one job at a time; CPU-only Whisper (`small` in int8 by default, `base` available for speed); speed-tuned x264 presets; 1080p 30 fps default with a 720p option; long-form renders take minutes, so jobs run in the background. No GPU means generative images/video, when used, come from a cloud API rather than local models.
- **AI visuals are optional and paid.** Generative images and, especially, video clips come from a cloud provider API and cost money per asset; video clips cost much more than images. Generation is off unless a provider key is configured; per-job caps limit generated images, generated clips and (optionally) spend. Prompts (text only) go to the provider; raw media never does. Free stock stays the default, and every AI visual has a stock/card fallback.
- **Languages in v1.** English and Hindi (Hinglish text accepted). Whisper is multilingual and auto-detects; captions use bundled Latin and Devanagari fonts; Piper ships one English and one Hindi voice from its voice library (verify at build; if the Hindi voice is missing, AI voice stays English until one is added, while the owner's recorded Hindi voiceover still works). Adding another language later means bundling its font and voice and setting it in the preset.
- **Internet dependency.** DeepSeek, the AI visual provider (when enabled), stock APIs and uploads need internet. Local upload, transcription and rendering work offline.
- **Licences.** Open-source tools and open-licence (e.g. OFL) fonts only. Stock results follow each API's current licence/attribution terms. AI-generated outputs follow the chosen provider's terms and content policies. Music comes only from an owner-supplied royalty-free library.

## 5. Approaches considered

**Interface - Telegram bot vs web app.** A Telegram bot was the first idea and a draft was written around it. It was set aside because the flow is review-heavy: video playback with versions, editable scripts/metadata, sample and preset management, large raw-video uploads and in-browser voice recording are all far better on a web page. A bot would also need Telegram's local Bot API server to lift its 20 MB download / 50 MB send limits. A notification ping (e.g. Telegram or email) can be added later as a small extra on top of the same backend.

**Stack - chosen: Next.js full-stack in TypeScript + a separate TypeScript worker.** The owner asked for Next.js. Next.js (App Router, TypeScript, Node runtime) serves both the screens and the JSON API; a separate Node/TypeScript worker runs the long media jobs; shared TypeScript code (state machine, schemas, prompts) lives in one package. Media work is done by CLI tools in every stack, so this keeps the application code in one language without losing tooling. Rust was considered (fast single binary, but no real gain because ffmpeg/Whisper dominate, plus more plumbing and a thinner Rust/WASM UI ecosystem) and a Python backend was considered (strong media libraries, but a second backend language to maintain; it is not needed because the Python-only tool, Whisper, is only a small helper). **Rust is not used.** Python appears only as a small transcription helper if faster-whisper is picked.

**Visuals - chosen: free stock first + optional cloud AI generation behind one adapter.** Stock (Pexels/Pixabay) is free and fast. AI-generated images and short clips cost money and can be slow or unpredictable, but fill gaps and give a distinctive look. Presets choose Stock, Hybrid or AI-first; Hybrid is the default once an AI provider is configured. Local open-source generation was rejected because the server has no GPU, and AI-only as the sole path was rejected for cost/reliability (stock/card fallbacks stay).

**Other options dropped:** n8n/self-hosted workflow tool (approval and versioning logic becomes tangled nodes; licence not fully open source) and an autonomous AI agent with shell access (non-deterministic, hard to gate on approvals, security risk on a machine holding the owner's accounts).

## 6. The system

### 6.1 Shape and deployment

One repository, a pnpm workspace:

- **`apps/web`** - Next.js (App Router, TypeScript, Node runtime): screens, JSON API, auth/session, streamed uploads, media streaming with HTTP Range, job creation and review actions. Never runs long media work.
- **`apps/worker`** - a separate Node/TypeScript process: claims processing states from the database, runs the pipeline with the CLI tools, writes state, assets and events back. Concurrency 1 job by default, configurable.
- **`packages/core`** - shared state machine, zod schemas, database layer/migrations, prompt templates and formatting helpers, imported by both apps so they cannot drift.

Docker Compose on the Ubuntu server:

- **`web`** - Next.js standalone build on port 3100, reachable on the LAN or through Tailscale.
- **`worker`** - Node image with the media tools (ffmpeg/ffprobe with libx264, aac, libass, loudnorm; yt-dlp; transcription helper; Piper; open-licence fonts) and the same `/data` volume.
- **optional `cloudflared`** - only when publishing to Instagram (public media URL) or remote access is wanted. A named tunnel needs the owner's domain; a free quick tunnel needs no domain (temporary URL). Public traffic must reach only the signed media route; the rest of the app stays behind login.

On disk:

```
/data/
  app.sqlite3
  jobs/<job_id>/{input,audio,assets,render,logs}/
  samples/<sample_id>/
  music/<mood>/
  fonts/
  secrets/
```

The Compose data volume is bind-mounted from the NAS (e.g. host `/mnt/nas/video-workflow` → container `/data`) so job media and the database stay off the root SSD. SQLite in WAL mode, migrations checked in. No Redis or external queue: the job state itself is the queue. The web app writes jobs/actions; the worker claims processing states with an atomic update. The app listens on host port 3100 (not 3000, per the owner).

**Auth.** Single owner. A password hash in the environment; logging in sets a signed HttpOnly cookie; every page and API requires it except the login page and the signed public media route. Login is rate-limited. Recommended remote access is Tailscale; TLS comes from Tailscale Serve or Cloudflare. No public exposure by default.

### 6.2 Toolchain

- **Web:** Next.js App Router, React, TypeScript, Tailwind CSS and a component library (e.g. shadcn/ui) for speed; native `<video>`; drag-and-drop upload with progress; browser `MediaRecorder` for voiceover. Live job updates by SSE or short polling (builder's choice).
- **Worker:** Node 22, TypeScript. SQLite via `better-sqlite3` with Drizzle (or similar) and zod schemas shared with the web app.
- **Media tools (CLIs):** ffmpeg/ffprobe; yt-dlp; transcription via a tiny Python CLI helper around **faster-whisper** (multilingual; word-level timestamps; CPU int8; default `small` with VAD, `base` as the faster option; installed in the worker image). whisper.cpp is an acceptable substitute if a pure-binary setup is preferred. **Piper** for local text-to-speech, with voices for English and Hindi bundled. Open-licence fonts for Latin and Devanagari (e.g. Noto Sans and Noto Sans Devanagari) bundled; the ffmpeg build must include libass with HarfBuzz for Devanagari shaping.
- **AI visuals (optional):** a cloud provider adapter for image and short-video generation, called only by the worker. Reference provider: Google's Gemini API (image and video models); the adapter keeps the provider swappable. Keys and model names live in config; no provider key → AI modes are hidden/disabled and stock + cards work as before.
- **Services:** DeepSeek API (OpenAI-compatible; default `deepseek-chat`; JSON mode); Pexels/Pixabay free APIs; the optional AI visual provider; YouTube Data API (Node client); Instagram Graph API (HTTP). Content language is set per preset: English or Hindi/Hinglish; prompts, transcription auto-detection and caption fonts follow it.
- yt-dlp changes often; pin it and document the update command.

### 6.3 Data model (key fields; builder may refine)

- **jobs** - id, mode (`url|upload|topic`), format (`short|long`), target_duration_sec, input (JSON: url / uploaded file / topic), preset_id, visual_mode (nullable job override: `stock|hybrid|ai`), make_reel (long-form only), reel_target_sec, state, state_changed_at, error, current_video_version, current_reel_version (nullable), token_usage, created_at, updated_at.
- **job_events** - id, job_id, at, type, message. Feeds the job activity timeline.
- **versions** - id, job_id, kind (`script|voiceover|video|reel|metadata`), target (platform for metadata: `youtube|instagram`), number, payload (JSON) or file path, created_by (`generated|owner_edit`), feedback (text that led here), created_at. An approved long-form version also carries the timeline map (final time → source asset + source time) that the Reel is cut from.
- **assets** - id, job_id, kind (`source|voiceover|narration|stock|ai_image|ai_video|music|captions|render|reel`), path, meta (JSON), created_at. For AI assets, meta records the provider, model, prompt, aspect, and cost estimate/usage.
- **feedback** - id, job_id, target (`script|video|reel|metadata`), version_before, text, action (`revise|regenerate`), created_at.
- **presets** - id, name, is_default, settings (JSON), sample_ids, notes, created_at, updated_at.
- **samples** - id, name, file_path, source_url, analysis (JSON), transcript, status, created_at.
- **uploads** - id, job_id, platform, status, result (JSON), created_at.
- **usage** - id, job_id, task, provider, model, units (tokens / images / seconds), estimated_cost_usd, created_at.
- **settings** - key, value. Non-secret preferences only (defaults, UI state, AI caps). Secrets are in environment/files.

Auth uses the environment in v1; no users table. One YouTube channel and one Instagram account per install (single token file / account ID per platform). **job_events** and **feedback** are the audit trail.

### 6.4 Job states and lifecycle

States: `queued`, `ingesting`, `transcribing`, `planning`, `awaiting_script_approval`, `awaiting_voiceover`, `preparing_assets`, `rendering`, `awaiting_video_review`, `generating_reel`, `awaiting_reel_review`, `generating_metadata`, `awaiting_metadata_review`, `awaiting_upload_approval`, `uploading`, `completed`, `failed`, `cancelled`.

```
URL / upload:  ingesting → transcribing → planning → rendering → awaiting_video_review

Topic:         planning (script) → awaiting_script_approval
               → awaiting_voiceover → preparing_assets → rendering
               → awaiting_video_review

Video review:  Approve → short job: generating_metadata → awaiting_metadata_review
               Approve → long job with make_reel: generating_reel → awaiting_reel_review
                          Approve → generating_metadata → awaiting_metadata_review
                          Feedback / Regenerate → generating_reel (new version)
                          Skip → generating_metadata (YouTube only)
               Approve → long job without make_reel: generating_metadata (YouTube only)
               Feedback / Regenerate → planning → rendering (new version)
               → awaiting_video_review

Reel review:   Feedback / Regenerate / Skip as above; the main video is unchanged.

Metadata:      Approve → awaiting_upload_approval
               Feedback / Regenerate → generating_metadata (new version)
               → awaiting_metadata_review

Publish:       choose targets → uploading → completed (or back with error)
               Download only → file delivered → completed
```

Rules:

- Every new script, voiceover, video, Reel or metadata output increments a version; earlier versions are kept and viewable.
- Direct owner edits (script, metadata) are saved as versions too (`owner_edit`), so the approved text is exactly what was saved.
- Feedback at the video stage invalidates any Reel and metadata already generated.
- Feedback/regenerate at the Reel stage changes only the Reel; the main video is untouched.
- The derived Reel (long-form, `make_reel` on) runs only after the main video is approved. It is a self-contained 30-90 s highlight (default 60 s) cut vertically from the approved long-form's source assets and timeline map, with the same caption/music pipeline and its own captions. Short jobs already are the Reel.
- Earlier stages stay reachable from the job page until upload; changing one invalidates later generated outputs after a confirmation. In topic jobs this includes revising the script after a render: the job goes back to planning (new script version) → script approval → voiceover (reuse the previous voiceover only when the narration text is unchanged, otherwise record/upload a new one or use AI voice) → re-render.
- Regenerate means "a meaningfully different take" (different hook/segments/metadata angles), not the same plan re-run.
- The worker claims only processing states; awaiting states wait for the owner's action in the UI.
- Restart: processing states are re-entered; valid artifacts are reused; awaiting states are untouched.
- Cancel is checked between steps and terminates a running ffmpeg; failed jobs keep artifacts and offer Retry.

### 6.5 Web app experience

A responsive web app. Review and approval work on a phone browser.

**Login** - single password.

**Dashboard** - job list with status, mode, format and date; `+ New video`; worker/queue status; disk warning if low.

**New video wizard** - mode cards (From a link / Upload a video / From a topic) → input (URL with the rights reminder and confirm tick / file picker / topic text) → format (`Short 9:16` or `Long 16:9`) and target length → style (default preset, saved preset, reuse named samples, or add samples) → Start. A sensible default length is filled in for each format. For long-form, the wizard also shows "Also cut an Instagram Reel (9:16)" (on by default when Instagram is connected) and its target length (default 60 s, 30-90 s range). The wizard shows the preset's visuals mode (Stock / Hybrid / AI-first) and lets the owner override it for this job.

**Job page** - header with mode, format, style and status; a stage bar (Script → Voiceover → Video → Reel → Title & description → Publish, with inapplicable stages hidden); live step progress; an activity feed and error/log panel. Earlier stages remain clickable until upload, with a confirmation that downstream results will be regenerated. Each stage has its own panel:

- **Script (topic):** the generated script, editable: hook, scenes with narration, stock search query, AI visual prompt, preferred visual type, on-screen text, CTA, title options. If AI visuals are on, an estimated AI asset count and cost is shown. Buttons: Save edits, Approve, Regenerate, Request changes (feedback box).
- **Voiceover (topic, after script approval):** Record in the browser, Upload audio, or Use AI voice (Piper, voice from the preset). The recorded/uploaded clip is played back before submitting. One voiceover per job locks in when submitted; re-recording is allowed while the job is still waiting. After a later script revision, the panel offers reuse of the previous voiceover only if the narration text is unchanged, otherwise a new recording/upload/AI voice is needed.
- **Video:** the rendered main video (16:9 for long-form; 9:16 for shorts) with version tabs (v1, v2, …) and a player; feedback text box (optionally attach a voice note to be transcribed); buttons Approve, Regenerate, Request changes, Cancel. Old versions stay playable. Topic jobs also have "Revise script & voiceover", which sends the job back to the Script stage.
- **Reel (long-form with "Also cut an Instagram Reel" on):** after the main video is approved, the derived 9:16 highlight appears with version tabs, a player, and the same feedback box; buttons Approve, Regenerate, Request changes, Skip Reel. Skipping drops Instagram from this job's Publish stage (YouTube + download remain).
- **Title & description:** after the video's last review gate is approved, editable fields per applicable platform: YouTube (title, description, tags) for the main video; Instagram (caption, hashtags) for the short (short jobs) or the derived Reel (long jobs with a Reel). Character counters and platform hints; buttons Save edits, Approve, Generate again, Request changes.
- **Publish:** after metadata approval, choose targets among the connected platforms - YouTube (the main video) and Instagram (the short, or the derived Reel for long-form jobs; unavailable if the Reel was skipped or absent) - set privacy if supported, then Upload - the explicit final approval. Also Download video/Reel and Copy/download metadata. Results show links or a clear error with Retry. Manual posting is always possible.

**Samples & presets**

- **Samples:** list with thumbnail, duration, status; add a sample by upload or link; Analyze; show analysis notes and transcript; delete. "Analyze" is a background task.
- **Presets:** list; create/edit form: name, default format/length, language (English or Hindi/Hinglish), tone/niche, caption style (font, size, colours, highlight, position), aspect strategy (crop/blur-pad), music mood, voice, hook style, visuals mode (Stock / Hybrid / AI-first), allow AI video clips, default Reel length (30-90 s) and whether long jobs cut a Reel, attached sample IDs, notes. Set default, duplicate, delete.
- Any job picks a preset, saved samples, or new samples.

**Settings** - status cards for DeepSeek, Pexels/Pixabay, the AI visual provider (key configured, caps, estimated spend), YouTube (Connect button), Instagram (Connect button), tunnel/public URL; setup instructions for anything missing; non-secret defaults (including AI caps); worker and disk status. Secrets stay in environment files; the UI shows whether they are configured.

Honest limit shown in the UI: samples inform tone, text and pacing; the exact visual style is not cloned. The preset controls the look. AI prompts are visible and editable before generation.

### 6.6 DeepSeek usage

The app calls DeepSeek's API directly with its own key (not through DSH). Default model `deepseek-chat`; a reasoning model can be configured for scripting.

Tasks:

- Topic script: hook, scenes with narration, stock search query, AI visual prompt, preferred visual type, on-screen text, CTA, title options; JSON output.
- Edit planning (URL/upload): pick segments and a hook; for shorts choose the strongest window(s) within the target duration; for long-form trim and pace; optional overlay/hook visuals (stock query or AI prompt) only when the visual mode allows; JSON output.
- Reel highlight (long-form): pick a self-contained 30-90 s window from the approved long-form's timeline transcript, with its own hook and caption emphasis; JSON output.
- Caption text cleanup/chunking guidance.
- Feedback → structured change instructions (including visual type/prompt changes); report whether a change is automatable.
- Style notes from samples.
- Metadata per platform.

Safeguards:

- JSON mode with schema validation (zod); up to 2 repair retries, then fail the job with a friendly message.
- Timestamps in plans are clamped to the real media duration; effect names come from a whitelist.
- Long transcripts are chunked with overlap; the model only sees text, never raw media or secrets.
- Prompts live in versioned files in the repo; token usage is logged per job and capped by configuration.
- Temperature is per task (e.g. planning low, script/metadata moderate).

### 6.7 Media pipeline

**Common**

- ffprobe normalises every input (duration, fps, resolution, audio streams).
- faster-whisper produces word-level timestamps; language auto-detected (English, Hindi, Hinglish); transcripts cached per asset. Default model `small` in int8 with VAD; `base` is the faster fallback on this CPU.
- Captions are generated as ASS from word timings (chunks of roughly 3-7 words), styled from the preset (font, size, colours, outline, highlight, bottom-centre with safe margins; Devanagari shaped by libass/HarfBuzz) and burned in.
- Final output: MP4, H.264 (speed-tuned x264 preset, e.g. veryfast/faster, on this CPU), yuv420p, AAC 192 kbps stereo 48 kHz, 30 fps, faststart; loudness normalised to roughly −14 LUFS. Short/Reel: 1080×1920; long: 1920×1080. 720p option for speed; resolution/fps/preset configurable.
- Rendering is staged: normalise/cut segments → compose/crop/pad → concatenate → captions/overlays → audio mix (voice/source + optional music, ducked) → final encode. Intermediate files are kept for regeneration.
- Music is optional: owner-supplied tracks under `/data/music/<mood>/`; chosen by mood, trimmed/looped, mixed under speech. No library → no music.
- Media is served to the browser through an authenticated route that supports HTTP Range (`206`) streaming, so the player can seek without loading the whole file.

**URL and upload modes**

- URL: yt-dlp downloads the best video+audio up to 1080p (cookies configurable if a site needs them).
- Upload: the browser streams the file to the job's input folder; metadata is validated (video type, size cap) before acceptance.
- The plan selects source segments; trims; applies the format's aspect strategy (9:16: centre crop or blurred-pad background - preset choice, no AI face tracking in v1; 16:9 keeps framing); adds captions; optional stock b-roll overlays only if the plan requests them; optional AI-generated hook cards/b-roll overlays only when the plan asks for them and the chosen visual mode allows AI; optional hook text card; music. Output length follows the chosen format.
- One primary source per job in v1.

**Topic mode**

- Script JSON: title options, hook, scenes (`narration`, `visual_query`, `visual_prompt`, `visual_type`, `on_screen_text`), CTA, estimated duration.
- Voiceover: the owner records in the browser (`MediaRecorder`, webm/ogg/mp4 depending on browser) or uploads an audio file; the worker converts it, transcribes it with Whisper and uses it as the timeline. Scene visuals and captions follow the actual spoken audio, so paraphrasing still gets correct captions. If the owner chooses AI voice, Piper reads the narration and the same alignment runs. No voice cloning in v1.
- Visuals per scene follow the preset/job visual mode:
  - **Stock:** stock video (portrait for shorts, landscape for long) or stock image from Pexels/Pixabay using the scene query; cached by query; trimmed/looped or Ken Burns to cover the narration.
  - **Hybrid (default when an AI provider is configured):** stock first where the plan says stock; AI image/video generation for scenes the plan marks as AI or where stock has no usable match.
  - **AI-first:** every scene uses AI-generated visuals (images, plus short clips when clips are enabled); stock/card remains the fallback.
  - Fallback chain: chosen visual → the other stock/AI source where the mode allows → stock image → branded gradient card with the scene's on-screen text. No black gaps. Rate limits respected; no stock keys → AI/cards; no AI key → stock/cards.
- Long-form topic videos use the same machinery with more scenes; image/pan-zoom visuals keep download volume down.

**AI-generated visuals (optional)**

- With a provider configured, scene visuals can be AI-generated images or short AI video clips. The preset/job visual mode decides how much (Stock / Hybrid / AI-first, per above). Images are generated directly; clips come back at the provider's length (typically a few seconds) and are looped/trimmed to cover the scene.
- The worker calls the provider adapter over HTTPS with the scene's visual prompt, preferred kind (image or clip), the target aspect (9:16 or 16:9), and the preset language where relevant. Results are downloaded into the job's assets, validated (type, dimensions, decodable), cropped/padded to the target format, and then flow through the same render pipeline as stock.
- Generation is cached by hash of prompt + provider + model + kind + aspect (within the job and across jobs), so re-renders and feedback regenerate only changed scenes.
- Cost guard: estimated per-asset cost (configured model prices) is shown in the Script panel before approval; per-job caps on generated images, generated clips and optional spend are enforced. When a cap is reached, the provider fails, or content moderation refuses a prompt, the scene falls back to the next allowed source (stock → stock image → branded card) and the job page shows a warning. The owner can raise caps in Settings and regenerate the affected scenes. Usage (units, estimated cost) is logged per job.
- Prompts are text only; raw source media is never sent. Prompts must not target real-person likenesses. Provider terms and content policies apply. Assets store provenance (provider, model, prompt, aspect, cost).

**Derived Reel (long-form with "Also cut an Instagram Reel" on)**

- Runs after the main video is approved: DeepSeek picks a self-contained 30-90 s highlight (default 60 s) from the approved long-form timeline/transcript, with a hook. The Reel is re-cut from the source assets and the approved timeline map (not by cropping the final MP4, so the long-form's burned-in captions don't end up inside it), rendered 9:16 (crop/blur-pad per preset), burned captions, optional music/hook text, same output spec. It is a separate, versioned artifact (reviewed at the Reel stage) and does not change the main video.
- The Reel can be published to Instagram (or downloaded for manual posting) even when Instagram is not connected.

### 6.8 Style samples and presets

- A **sample** is a reference video (upload or link) kept in the sample library, with a name and status. Samples can be reused in any job or attached to a preset.
- **Analyze sample** (background task): ffprobe stats, ffmpeg scene-cut statistics, transcript → DeepSeek style notes (tone, hook style, CTA, caption density from transcript, pacing, topic framing). Notes are saved with the sample.
- A **preset** is a reusable style profile (see 6.5) stored in the DB and editable in the UI. One preset can be the default; presets can be created from samples or a finished job and duplicated. Presets carry the visuals mode and AI clip setting described in 6.5/6.7.
- Sample analysis and preset settings feed the prompts and render settings of every job. Samples never change the pipeline's behaviour outside these settings.

### 6.9 Metadata

- Generated after the last video review gate is approved (video review for shorts; video + Reel review for long jobs with a Reel), from the final transcript/script, topic and preset (tone, niche, language).
- **YouTube:** title (≤100 chars, ideally ≤60 visible) and description (hook, short summary, CTA, hashtags; tags as a separate list) for the main video; `#Shorts` framing for vertical shorts. **Instagram:** caption (hook, value, CTA; ≤2,200 chars) and up to ~30 hashtags for the short (short jobs) or the derived Reel (long jobs); no Instagram metadata when the Reel was skipped.
- Constraints: no false claims, no keyword stuffing, language from preset unless feedback asks otherwise.
- Shown in editable form per platform; owner edits save a new version; feedback revises; regenerate offers different title angles. Versions kept.

### 6.10 Publishing

- Connected platforms are detected from configuration. With none connected, the Publish panel offers only `Download` (file + copyable metadata). One YouTube channel and one Instagram account per install.
- **YouTube:** Settings has a Connect YouTube button. It runs the Google OAuth web flow (`APP_BASE_URL` + redirect route), stores the refresh token under `/data/secrets`, and shows connected status. Upload uses the approved title/description/tags; category and privacy come from config or the Publish panel; `madeForKids=false`; returns the video URL. Quota/auth errors are reported clearly. No custom thumbnails in v1.
- **Instagram:** Settings has a Connect Instagram flow for a Professional account linked to a Facebook Page via a Meta app; the long-lived token is stored under `/data/secrets`. Publishing a Reel creates a REELS container with a public `video_url`, polls processing, then publishes; returns the permalink. YouTube uploads the main video; Instagram gets the short (short jobs) or the derived Reel (long jobs). The public URL is a signed, random, short-lived route on the app, reachable only when the optional Cloudflare Tunnel / public base URL is configured. Cloudflare Tunnel can be a named tunnel with the owner's domain or a free quick tunnel (no domain needed; the URL is temporary). Tailscale Funnel (the server already runs Tailscale) is an acceptable alternative if enabled on the tailnet. The file expires or is removed after publishing. Permissions: `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`. Expired token → clear message with the re-setup step.
- Publish targets are chosen at the Publish stage; the same job can go to both (YouTube gets the main video, Instagram gets the Reel). Results and links are stored and shown. The files and metadata stay available for manual posting.

### 6.11 Configuration (`.env`, documented in `.env.example`)

- **App/auth:** `APP_BASE_URL`, `APP_PASSWORD_HASH`, `SESSION_SECRET`, `DATA_DIR`, public media base URL (when a tunnel is configured), tunnel token/config if named.
- **DeepSeek:** `DEEPSEEK_API_KEY`, `DEEPSEEK_BASE_URL`, `DEEPSEEK_MODEL`, optional reasoning model, token budget.
- **Stock:** `PEXELS_API_KEY`, `PIXABAY_API_KEY` (optional).
- **AI visuals (optional):** provider name, provider API key, image model, video model, default clips on/off, per-job caps (`AI_MAX_IMAGES_PER_JOB`, `AI_MAX_CLIPS_PER_JOB`), optional spend cap, model price table for cost estimates.
- **YouTube:** OAuth client ID/secret, redirect URI, token file, default privacy, category ID.
- **Instagram:** app ID/secret, account ID, token file, API version, public media base URL, tunnel config.
- **Defaults:** Whisper model (`small` default, `base` for speed), TTS voice (English/Hindi), worker concurrency (1), max upload MB (2048), retention days, default format/length, language, x264 preset, resolution (1080p default, 720p option), default Reel length (60 s), visuals mode default.

Secrets live in `.env` or `/data/secrets` with owner-only permissions and are never logged or sent to the LLM.

### 6.12 Security and privacy

- Single-owner session auth; login rate-limited; CSRF/origin checks on actions; security headers.
- No public exposure by default. If a tunnel is set up, only the signed public media route is exempt from login; tokens are random, scoped, short-lived and removed after use.
- No shell strings from user input: subprocess calls use argument lists, timeouts and paths confined to the job folder; ffmpeg filters come from validated plan JSON; no raw user text in filters.
- LLM output is untrusted: schema-validated, lengths capped, numbers clamped, effect names whitelisted.
- URL ingest accepts only http(s) URLs and blocks local/private addresses; uploads are validated for type and size before acceptance.
- AI provider outputs are untrusted files: validate type/dimensions, keep them inside the job folder, and never execute embedded content.
- Media stays on the server; only text (transcripts, feedback, scripts, metadata, visual prompts) goes to DeepSeek / the AI visual provider; stock queries go to the stock APIs. Uploads go only to the platforms the owner picks.
- Retention: intermediates cleaned after N days; finals and metadata kept per retention; the owner can delete a job. A disk-space check warns before a job starts.

### 6.13 Reliability and operations

- Network steps retry 2-3 times with backoff; ffmpeg failures fail the job with a short UI message plus a log pointer; a Retry button on failed jobs.
- Restart-safe states and cached artifacts (see 6.4); Docker restart policies and healthchecks.
- Jobs queue when the worker is busy; the app shows queue position. Cancel and delete supported.
- Logs: app logs plus per-job step logs (ffmpeg stderr tail) under the job folder; the job page shows concise errors, not walls of text.
- Tests (builder): Vitest unit tests for state transitions, plan validation, caption timing, metadata limits and AI cap/fallback logic; an ffmpeg smoke test on a generated clip; integration tests with mocked DeepSeek/yt-dlp/AI provider; optional Playwright end-to-end for the wizard and approval buttons; manual end-to-end on the server.
- A README covers install, auth setup, DeepSeek/stock/AI-provider keys, YouTube/Instagram setup and common failures.

### 6.14 Build milestones

- **M0 - Foundation:** repo workspace, Next.js app skeleton, login, SQLite schema, worker skeleton, Docker Compose, config/env, Dashboard shell, job creation writing a job.
- **M1 - Editing core:** URL and upload modes, both formats: streamed upload, ingest → transcribe → plan → render with captions → Video panel with versions and feedback/regenerate → Title & description panel (YouTube for both formats; Instagram for shorts) with edit/regenerate → Download. (No auto-upload yet; no derived Reel yet; no AI visuals yet; default preset only.)
- **M2 - Topic mode, style and AI visuals:** script panel with edit/approval (and revise script/voiceover after a render), browser voiceover recording/upload and AI voice fallback, English/Hindi support, stock visuals with fallbacks, optional AI-generated visuals (provider adapter, Stock/Hybrid/AI-first modes, caching, cost caps), Samples library + analysis + Presets editor.
- **M3 - Publishing and derived Reel:** Connect YouTube (OAuth) + upload; Connect Instagram + Graph API publishing via public media route/tunnel; derived Reel stage for long-form jobs (generate → review → Instagram caption); Publish panel; results; manual fallback.
- **M4 - Hardening:** crash recovery, retention/cleanup, error UX, docs, tests, usage/cost reporting, responsive polish.

Each milestone ends with something usable and testable.

### 6.15 Calls I made (the owner can correct these)

- Web app with Next.js (App Router, TypeScript) serving screens and API; a separate TypeScript worker for long jobs; shared TypeScript core package. Rust is not used.
- Single-owner password login; Tailscale for remote access; optional Cloudflare Tunnel only for Instagram publishing or when wanted; no public exposure by default.
- SQLite (WAL) job store; no Redis/Celery.
- Media tools as CLIs; transcription via a tiny Python helper around faster-whisper (whisper.cpp acceptable substitute); Piper for AI voice.
- DeepSeek called directly via API key; not through DSH; default `deepseek-chat`.
- One YouTube channel and one Instagram account per install.
- Languages: English and Hindi/Hinglish in v1; multilingual Whisper; Latin + Devanagari fonts; English + Hindi Piper voices; more languages by adding a font/voice and setting the preset language.
- AI visuals: optional paid cloud image/short-clip generation behind a provider adapter (reference: Google Gemini image/video models); no local generation (no GPU). Stock stays the free default; Hybrid is the default when a provider is configured; AI-first is a choice; AI clips are configurable per preset; per-job caps and cost estimates apply; fallbacks go stock → stock image → card.
- Derived Reel: long-form jobs can cut a reviewed 30-90 s (default 60 s) vertical highlight, opt-in/out per job (default on when Instagram is connected); the Reel is what goes to Instagram; the 16:9 long-form is not posted to Instagram's feed.
- Script/voiceover revisions after a first render loop back through script approval and voiceover (reuse only when narration text is unchanged; else new voiceover); any earlier-stage change invalidates later outputs after confirmation.
- Topic-mode voiceover: record in the browser or upload audio per job; Piper fallback when chosen; no cloning.
- AI visual prompts are generated by DeepSeek and editable in the Script panel before generation; raw media is never sent to the AI provider.
- Top-level `.env` secrets; Settings page shows status and runs OAuth connect flows; non-secret preferences in DB.
- Metadata is generated after the last relevant video approval, editable in the UI, and approved; upload targets are chosen after metadata approval.
- Samples are stored reference videos with analysis notes; presets control the actual look; no exact style cloning.
- No custom YouTube thumbnails in v1.
- Instagram public media URL via Cloudflare Tunnel: free quick tunnel (no domain) or named tunnel with the owner's domain. Without a configured tunnel, Instagram publishing is unavailable in the app; download + manual posting still works.
- Defaults tuned for the actual server (i3-6006U, 18 GiB RAM + 4 GiB swap, no GPU, media on /mnt/nas): one job at a time; Whisper `small` int8 (fallback `base`); speed-tuned x264; 1080p 30 fps default with a 720p option; short 30-90 s; long 5-15 min; Reel 30-90 s default 60 s; burned-in captions; public uploads by default (configurable); centre crop or blurred-pad for 9:16; no face tracking.
- No Telegram in v1; a one-way review alert could be added later.
- Build order M0 → M4.

### 6.16 Left to the builder

Exact repo layout, lint/test config and migrations; auth/session implementation and CSRF details; SSE vs polling; UI component library and screen styling; streaming upload implementation and max-size handling; exact prompt wording and templates; ffmpeg filter graphs and render staging; caption chunking defaults and font choice; preset-editor details; OAuth setup-helper UX; tunnel/public-media-route implementation; AI provider adapter details (request/response shapes, pricing table, cost estimation, cache keys, cap enforcement, fallback policy, provenance fields, moderation-error handling); timing/scheduling edge cases of the derived-Reel stage; test fixtures; logging format; message wording; thresholds and limits (retries, token caps, durations).

### 6.17 Prerequisites from the owner

- Server verified over SSH on 2026-12-20: Ubuntu 26.04.1 LTS; i3-6006U (2 cores / 4 threads); 18 GiB RAM + 4 GiB swap; no GPU; 106 GiB free on root SSD + 821 GiB free on /mnt/nas; Docker 29.10.0 + Compose v5.7.1 active; ffmpeg 8.0.1, Node 22.22.1, Python 3.14.4, git present; Tailscale active (100.119.72.103). yt-dlp and npm are absent from the host and will live inside the Docker images. Use /mnt/nas for media; the app uses port 3100 (checked free).
- DeepSeek API key.
- AI visual provider API key and a budget/limits (optional; needed for AI-generated images/clips). Preferred provider (reference: Google Gemini) to be confirmed.
- Pexels/Pixabay free API keys (optional, recommended).
- Voice preference: record own voice per job (default) or Piper AI voice; default content language (English/Hindi).
- Remote access: Tailscale is already running on the server; install/open Tailscale on the Mac/phone if you want access from outside the home network (LAN works without it).
- For Instagram auto-publishing: a Cloudflare account / `cloudflared` for a quick or named tunnel (a domain is optional with a quick tunnel), or Tailscale Funnel if enabled. Configure before M3 if Instagram publishing is wanted; otherwise the Reel can still be downloaded and posted manually.
- Later, for publishing: YouTube channel + Google Cloud OAuth client; Instagram Professional account + Facebook Page + Meta app.
- Optional: a few reference videos the owner likes, as style samples.
