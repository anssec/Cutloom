# Cutloom

A self-hosted web app that turns a YouTube/other video URL or an uploaded video into a reviewed, captioned vertical short or long-form video, with DeepSeek-written titles/descriptions. It runs on the home Ubuntu server; the web UI and the media worker are separate containers sharing SQLite and media storage.

## Current scope (M0-M1)

Built:

- Owner login (password + signed session cookie).
- New-video wizard: video URL (with rights confirmation) or uploaded video file, short 9:16 (30-90 s) or long 16:9 (5-15 min).
- Worker pipeline: yt-dlp/upload ingest → ffprobe → faster-whisper transcription → DeepSeek edit plan (with transcript chunking for long inputs) → ffmpeg cuts, 9:16 centre crop (a blur-pad filter exists in the renderer but is not selectable in the UI yet) or 16:9 pad, burned-in ASS captions, loudness normalisation → DeepSeek title/description. Rendering uses 1080p (a 720p option exists in the renderer but is not wired to the UI yet).
- Job page: version tabs and video preview, feedback / regenerate, editable metadata (YouTube for both formats, Instagram for shorts), download, cancel, retry, activity feed.
- SQLite job store, restart-safe ingest/transcript reuse, one job at a time.

Not built yet (M2-M3): topic mode and script approval, voiceover recording / AI voice, style samples and presets, AI-generated visuals, the derived Instagram Reel from long-form videos, automatic uploads to YouTube/Instagram. The DB schema and state names include room for those.

## Prerequisites

- Local development: Node 22+ (Node 24 is fine) and pnpm 12 (`corepack enable pnpm`). ffmpeg is only needed locally if you want the ffmpeg render smoke test to run.
- Server: Ubuntu with Node 22+ / pnpm 12, ffmpeg (with `libass`), python3 + `uv`, and systemd user services; internet access for DeepSeek, YouTube downloads and (first-run) Whisper model download.
- A DeepSeek API key.

## Setup

```bash
corepack enable pnpm
pnpm install
cp .env.example .env
pnpm hash-password 'choose-a-strong-password'   # paste the output into APP_PASSWORD_HASH in .env
# set SESSION_SECRET to a long random string (32+ characters)
# set DEEPSEEK_API_KEY
# set OPS_TOKEN (e.g. openssl rand -hex 32)
```

`.env` is git-ignored and must never be committed. `APP_BASE_URL` should be the URL you open the app from (LAN `http://192.168.29.101:3100`, `http://lenovo.local:3100`, or the stable Tailscale address `http://100.119.72.103:3100`).

## Local development

```bash
pnpm dev:web      # http://localhost:3100
pnpm dev:worker
```

The local data directory defaults to `<repo>/data`. The worker runs ffmpeg, yt-dlp and faster-whisper; on the Mac you can run the web UI and unit tests, but the full media pipeline is expected to run on the server (or on any machine with ffmpeg with libass, Python with faster-whisper and yt-dlp installed).

## Tests and checks

```bash
pnpm typecheck
pnpm test
pnpm build
```

The ffmpeg render smoke test skips itself on a machine whose ffmpeg lacks the `ass` filter (the local Mac build here does). On the server the host ffmpeg has `libass`, and `deploy/native-install.sh` provides faster-whisper and yt-dlp in Python venvs, so the full worker test suite runs natively (`pnpm --filter @video-workflow/worker test`).

## Deploying on the home server

The server is `lenovo.local` at `192.168.29.101` (Ubuntu 26.04, 18 GiB RAM, no GPU); DHCP may change the LAN address, while the Tailscale address `100.119.72.103` is stable. The app listens on host port **3100**.

The stack runs **natively, with no Docker**: three processes supervised by `systemd --user`
units — ops sidecar (bound to `127.0.0.1:4100`), Next.js web on port 3100, and the media
worker. The ops sidecar drives those units through `systemctl --user` / `journalctl`, so
the Ops dashboard still shows status, streams logs and restarts/stops the services.

- Host data directory: `/mnt/nas/video-workflow/data` (`DATA_DIR`), owned by the app user.
  The directory is nested inside the old container-era mount point because the earlier
  root-owned files at `/mnt/nas/video-workflow/{jobs,cache,models,app.sqlite3}` could not be
  renamed or deleted without root; those leftovers are safe to remove once the new
  directory is in use (see Troubleshooting).
- Layout: `app.sqlite3`, `jobs/<job_id>/{input,audio,render,logs}/`, `models/{whisper,huggingface}/`, `voices/owner/reference.wav`.

```bash
./deploy/native-install.sh          # deps, web build, python venvs, units, restart
./deploy/native-install.sh --units  # just re-render + restart the units
```

What the script sets up:

- `pnpm install` + `pnpm --filter @video-workflow/web build`, with `.next/static`
  and `public` linked into the standalone output.
- Python venvs under `~/.local/share/video-workflow/`: `venv-whisper`
  (faster-whisper, yt-dlp) and `venv-voice` (torch CPU + chatterbox-tts).
- Units in `~/.config/systemd/user/`: `video-workflow-ops.service`,
  `video-workflow-web.service`, `video-workflow-worker.service` (templates live in
  `deploy/systemd/`).
- Host paths: data stays in `/mnt/nas/video-workflow/data` (`DATA_DIR`), the env file is
  the repo-root `.env` (`ENV_FILE`), and `HYPERFRAMES_BROWSER_PATH` points at an
  unconfined Chromium (Playwright build or `/usr/bin/chromium`); the snap Chromium
  is confined and cannot read job directories outside `$HOME`.

The data directory must be writable by the user running the services. If it was
created by a previous containerised run (root-owned `app.sqlite3` / `jobs/`), the API
answers `503 storage_readonly` and the UI says the data directory is not writable. Fix the
ownership of `DATA_DIR` and restart the units:

```bash
sudo chown -R "$USER":"$USER" "$DATA_DIR"
systemctl --user restart video-workflow-{ops,web,worker}
```

The old root-owned container leftovers (now unused) can be removed once:

```bash
sudo rm -rf /mnt/nas/video-workflow/jobs /mnt/nas/video-workflow/cache \
  /mnt/nas/video-workflow/models /mnt/nas/video-workflow/app.sqlite3* \
  /mnt/nas/video-workflow/_root_owned_legacy
```

Jobs stuck in a processing state because the worker died mid-step can be removed from the
dashboard: the delete button force-deletes them once the worker heartbeat (`settings` key
`worker_heartbeat`, refreshed every 5 s) is more than 30 s old.

Manage it like any user service:

```bash
systemctl --user status video-workflow-web video-workflow-worker video-workflow-ops
journalctl --user -u video-workflow-worker -f
systemctl --user restart video-workflow-worker
```

Run the test suites on the host:

```bash
pnpm test          # ops + worker + web (vitest)
pnpm typecheck
```

First run of a transcription downloads the faster-whisper model into `<DATA_DIR>/models/whisper`; expect that first job to be slower.

## Job flow

```
URL / upload:  ingesting → transcribing → planning → rendering → awaiting_video_review
Video review:  Approve → generating_metadata → awaiting_metadata_review
               Request changes / Regenerate → planning → rendering (new version) → awaiting_video_review
Metadata:      Approve → awaiting_upload_approval
               Request changes / Regenerate → generating_metadata
Publish (M1):  Download video + metadata, Mark complete → completed
```

Cancel works while waiting or processing; Retry appears after a failure and returns to the failed step. Feedback and approval requests are rejected with 409 if the job changed state in the meantime (double-clicks are safe).


## Tighten the edit (pause and filler cleanup)

URL and uploaded-video jobs have a **Tighten the edit** checkbox in the wizard (on by default). It uses the rules from the vendored `video-editing-skill`:

- Long pauses inside a chosen clip are shortened to a natural beat: pauses over 0.5 s are cut down to 0.3 s mid-sentence and 0.45 s after a sentence. Removals under 0.4 s are skipped so the cut does not look nervous.
- Isolated filler words (um, uh, uhm, umm, er, erm, ah, hmm) are removed when they have a small gap next to them.
- The speaker's words are not rewritten. The plan prompt also asks the AI to cut on complete thoughts and natural sentence boundaries, never mid-word.

Topic jobs are not tightened because their narration is generated from the approved script.

## Content playbooks (YouTube + Instagram)

The content pipeline uses two MIT-licensed skill packs vendored under `skills/`:

- `skills/claude-youtube` (YouTube SEO, metadata, hooks, retention scripting, Shorts)
- `skills/instagram-agent-skill` (Reel hooks, caption structure, humanizer, viral research)

Their rules are applied in `packages/core/src/prompts/playbooks.ts` for plan, topic-script and metadata generation, and `packages/core/src/domain/humanize.ts` humanizes all generated copy. That removes em and en dashes (em dash becomes a comma), strips invisible characters, fixes curly quotes, replaces 154 stock AI phrases with plain English and leaves URLs untouched. The same typography cleanup runs on captions and on existing data returned to the browser. Instagram captions are capped at 5 targeted hashtags; YouTube metadata asks for keyword-first titles, keyword-rich opening descriptions, 10-15 priority tags and 3-5 bottom hashtags.

## Topic mode (from a topic)

Choose **From a topic** in the New video wizard and enter a subject. The job runs:

1. **Research** - free web search (DuckDuckGo HTML + Google News RSS fallback) looks for current coverage, then the AI proposes 5 specific subtopics with angle, hook, why it is trending and source links. Pick one (or ask for fresh ideas). When `ANTIGRAVITY_CLI` is configured, **topic research (subtopics) and the script proofread try Antigravity first** (model `gemini-4-hydrogen-high`, effort `high`), then fall back to TokenHarbor/TokenRouter. The research prompt is capped to 6 results with short snippets to keep token use down. Configure the model/effort/task list with `ANTIGRAVITY_MODEL`, `ANTIGRAVITY_EFFORT` and `ANTIGRAVITY_TASKS` (default `topic_subtopics,topic_script_proofread`).
2. **Script review** - the AI writes a spoken hook, 4-7 scenes (narration, on-screen headline, key points, optional stat, stock query and visual prompt), CTA and title options. A second **proofreading pass** then checks spelling, grammar, punctuation and whether the hook, scenes, on-screen text, key points, stat and CTA tell one coherent story; it fixes issues without changing facts or meaning and returns only the changed fields as patches (cheap in output tokens). The review screen shows a **Proofread and meaning check** panel with a 2-3 sentence summary of what the whole video says and the list of fixes, so you can check the meaning before approving. The topic form has a **Proofread script before review** checkbox (on by default). The key points (always short English on-screen labels) and stat are what the motion graphics show on screen. Edit anything, save, approve, regenerate or send change requests.
3. **Voiceover** - after script approval the worker generates the narration using the saved **voice profile** (`<DATA_DIR>/voices/owner/reference.wav`, cloned with Chatterbox on CPU), then transcribes that audio for captions and timing.
4. **Visual style** - on the topic form choose **Stock photos** (default) or **Animated explainer (beta)**. Stock uses real photos. Animated is code-drawn (big kinetic type, count-up numbers and bars parsed from the script's key points, chapter rail and captions) with no photos or network calls, in five styles: **Auto** (picks from the topic's content type), **Data Poster** (finance/business), **Tech Blueprint** (AI/tech), **Clean Vector** (science/explainers), **Editorial News** (news/maps) and **Kinetic Shorts** (neon short-form). The choice is stored on the job (`visualStyle: "stock" | "animated"`, `animatedStyle`) and can be overridden globally with `TOPIC_RENDERER=animated`.
5. **Render** - the default stock-photo renderer picks one real photo per chapter (from the scene's `stockQuery`, cached under `<DATA_DIR>/cache/stock`), and renders an HTML/CSS/GSAP HyperFrames composition over it in headless Chromium: full-bleed photo with a slow Ken Burns move and dark scrim, kinetic headline, English key-point chips, stat card, progress bar, chapter counter and word-highlighted captions. Photos come from Wikimedia Commons (falling back to Openverse), are free-licence works, and the job page's activity feed lists the required credits; chapters without a photo get a branded gradient card. The cloned voiceover is muxed after rendering. Chapter timing includes the spoken hook and CTA. If the stock stage fails (no network or no usable photos) the worker falls back to the Three.js WebGL 3D scene, then to the 2D HyperFrames motion renderer, then to the older ffmpeg/ASS renderer. `TOPIC_RENDERER=stock`, `animated`, `3d`, `2d`, `hyperframes` or `ass` can force a stage.
6. **Edit captions while it works** - as soon as the transcript exists (during planning/rendering, or later at video review) the job page shows **Edit captions**. Click any caption line and type the corrected spelling directly, then **Save & re-render video**. Your edits stay in place while the page polls for progress. The renderer uses the latest caption track; if a render is already running it renders again with the new spellings, and if the video is already ready it goes back to rendering automatically. Timing and the voiceover are not changed.
7. At video review, **Re-render** renders the same script, voiceover, plan and captions again (useful after a renderer update or a caption fix), while **Regenerate** asks the AI to re-plan/rewrite. Then the normal video review → metadata → publish flow.

The voice-cloning dependencies (Chatterbox, PyTorch CPU) live in a separate venv, `~/.local/share/video-workflow/venv-voice` (see `deploy/native-install.sh`). The first generation loads the model from `<DATA_DIR>/models/huggingface` (already cached on the server); on the i3 CPU voiceovers are slow (roughly 5-7× realtime), so short topic videos are much faster than long ones. English topics use the Nano/Turbo model; Devanagari (Hindi) topics use the multilingual model.

There are two voice profiles:
- English: `<DATA_DIR>/voices/owner/reference.wav` (`VOICE_REFERENCE`)
- Hindi/Hinglish: `<DATA_DIR>/voices/owner/reference-hi.wav` (`VOICE_REFERENCE_HI`)

Choose **English** or **Hinglish (Hindi voice)** in the topic form. Hinglish writes Hindi narration in Devanagari (common English words allowed) and uses the multilingual voice model with your Hindi profile; captions are shown as Latin-script Hinglish. English uses the English profile and the Nano/Turbo model.

To replace either profile, upload a clean 30-120 s WAV/MP3 to the server and convert it to the matching `/mnt/nas/video-workflow/data/voices/owner/reference*.wav` (24 kHz mono). The private samples are not committed to git.

## Topic renderers and Chromium

The host needs Chromium (an unconfined build: Playwright's or the distro package), the HyperFrames CLI and the `three` package. All topic animations are deterministic: every frame is drawn from timeline time, and the same script renders the same video. The stock renderer is the default and is fast because the photos are local files. The animated renderer is code-drawn (Canvas/HTML/GSAP) and also runs through HyperFrames; it needs no network and is fast on the CPU-only server. Stock photos are searched once per query and cached in `<DATA_DIR>/cache/stock` (image + attribution sidecar), so re-renders and repeated topics reuse them without network calls. The stock renderer needs outbound HTTPS to `commons.wikimedia.org` and `api.openverse.org`; if neither answers, the worker logs the reason and falls back to the Three.js 3D scene. Three.js animation is deterministic through the `hf-seek` protocol. On a machine with hardware WebGL the 3D canvas renders at full resolution with shadows; when Chromium falls back to software WebGL (the CPU-only Lenovo server) the page automatically renders the 3D canvas at a lower internal resolution without shadows to keep render time down. If the 3D stage fails, the worker logs the reason and uses the 2D HyperFrames renderer, then the ffmpeg/ASS fallback. `HYPERFRAMES_QUALITY` (`draft`, `looks`, `delivery`), `HYPERFRAMES_WORKERS` (default 2), `HYPERFRAMES_TIMEOUT_MS`, `HYPERFRAMES_STOCK_WORKERS` / `HYPERFRAMES_STOCK_TIMEOUT_MS`, `HYPERFRAMES_3D_WORKERS` and `HYPERFRAMES_3D_TIMEOUT_MS` (default 120 minutes) tune the render. Software-WebGL 3D renders are much slower than 2D or GPU renders; a 60 s short can take roughly 30 minutes on the Lenovo CPU, so leave it running in the background.

## Captions language

Captions are generated automatically per video: Hindi/Hinglish videos get **Latin-script Hinglish** captions (Devanagari from Whisper is transliterated, English words and loanwords stay readable, e.g. `yeh video mein hai`), and English videos stay in English. Mixed Hindi-English transcripts are detected even when Whisper labels them English, because any Devanagari text triggers Hinglish captioning. Word timings are preserved.

## Multiple highlight clips (YouTube URL / uploaded video)

For short-format jobs whose source is at least 90 seconds long, the planner now asks the AI for several self-contained highlights instead of one cut. It scores them, rejects overlapping spans, and renders up to `SHORT_CLIP_COUNT` (default 3, range 1-5) separate 9:16 clips. The job page lists each clip with its title, score, hook and reason; pick the clip you like and press **Approve** to continue with metadata for that clip. Request changes / Regenerate re-plans the highlights (using your feedback). Long-form jobs still produce one video. Set `SHORT_CLIP_COUNT=1` in `.env`/Ops to return to single-clip behavior.

## AI text providers (TokenHarbor, TokenRouter, DeepSeek, Antigravity)

The worker no longer needs a direct paid DeepSeek key. It rotates across free OpenAI-compatible providers and multiple API keys:
- **TokenHarbor** (`TOKENHARBOR_API_KEYS`, comma/space separated; default base `https://tokenharbor.ai/v1`, model `deepseek-v4.1-flash:free`)
- **TokenRouter** (`TOKENROUTER_API_KEYS`; default base `https://api.tokenrouter.com/v1`, model `deepseek/deepseek-v4.1-flash-1214-free`)
- **DeepSeek direct** (`DEEPSEEK_API_KEY`, optional)
- **Antigravity CLI** (`ANTIGRAVITY_CLI=/usr/local/bin/agy`, optional last-resort fallback). On the home server the worker mounts `/home/anshul/.local/bin/agy` and the Antigravity state (`~/.gemini`, `~/.config/antigravity`); the `agy` binary is the one already logged in on the server. Antigravity is currently used for text planning/copy, not image/video generation (no media-generation tool is configured in its CLI).

On failure/rate-limit the worker moves to the next key and then to the next provider; Antigravity runs last if all HTTP providers fail. All provider keys are editable from the Ops dashboard (masked). The old single-provider variables `DEEPSEEK_API_KEY` / `DEEPSEEK_BASE_URL` / `DEEPSEEK_MODEL` still work.

## Ops dashboard

Log in and open **/ops** (also linked from the header) to:
- see web/worker service state and data-disk usage;
- start, stop or restart the worker and restart the web app;
- read recent web/worker logs;
- edit allowlisted `.env` values (DeepSeek key/base URL/model, Whisper model, worker poll interval, max upload size, app base URL, cookie secure flag) - secrets are never displayed;
- save `.env` and optionally restart the services, or change the login password.

A small internal-only `ops` sidecar (`127.0.0.1:4100`, token-authenticated) drives the systemd user units and writes `.env`; the web app only calls its allowlisted endpoints. Stopping the web app would make the dashboard unreachable, so the UI only offers restart for web. Changing `.env` values requires a restart to take effect; the "Save & restart services" button handles that. The services load the repo-root `.env` at startup, and `OPS_TOKEN` must be set in `.env` (at least 16 characters, e.g. `openssl rand -hex 32`).

## Updating yt-dlp

yt-dlp changes often; update it in the worker venv when a site breaks:

```bash
~/.local/share/video-workflow/venv-whisper/bin/pip install -U yt-dlp
```

then `systemctl --user restart video-workflow-worker`.

## Troubleshooting

- **Job fails at planning/metadata**: check `DEEPSEEK_API_KEY` in `.env` (restart the worker after changing it) and the job's error banner / `<DATA_DIR>/jobs/<id>/logs/worker.log`.
- **Job fails at transcription**: the host must have faster-whisper (`venv-whisper`) and ffmpeg. The first run downloads the model; check disk space in `/mnt/nas`.
- **No audio track / no speech**: jobs fail with a readable message and can be retried with another source.
- **Upload rejected**: files up to `MAX_UPLOAD_MB` (default 2048) and extensions mp4, mov, mkv, webm, m4v, avi are accepted.
- **Port conflict**: the app uses 3100; do not change it to 3000 on the server (other services use 8080-8096/9099).
- **Need to log in again**: sessions last 7 days; logout is in the header. Set `COOKIE_SECURE=true` once the app is served over HTTPS.
- **Full end-to-end without a DeepSeek key**: the web app and worker start, but jobs stop at planning with an error; fill the key and click Retry.
