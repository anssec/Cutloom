# Reference style analysis (2026-12-21)

Inputs reviewed:

- Friend's archive: `video-editor-agent-2026-12-10.zip`
- Friend's output: https://youtube.com/shorts/BYZYno7p5Ro
- Inspiration videos supplied by the owner:
  - https://youtube.com/shorts/Ho9oFhbm9t4
  - https://youtube.com/shorts/O9-4ku0ahWs
  - https://youtube.com/shorts/X6yOMQqyxbE
  - https://youtube.com/shorts/G4ykPd7KfkM
  - https://youtube.com/shorts/KsRHZJQJlEQ
  - https://youtube.com/shorts/7LHtJQOEI1I

The reference videos were only analysed locally (metadata, OCR, frame statistics, cut timing). No reference footage is included in this project or used in renders.

## What the friend's code is

- `studio/sedit.py`: Python pipeline for screen recordings: ffprobe → faster-whisper → scene/static/silence analysis → EDL → ffmpeg segment render → concat → optional ASS captions.
- It supports two modes: `sync` (recording audio is the narrator) and `dub` (separate voice track is the master clock).
- `studio/gfx/`: separate HyperFrames project (HTML/CSS/JS → video) loaded by `hyperframes@0.9.80`.
- Long renders are background jobs with progress files; the EDL is written before rendering so cuts can be edited without re-transcribing.
- `AGENTS.md` includes delivery rules (publish kit, backups, review artifacts).
- Important limits from its own README/studio docs:
  - sentence-to-footage matching is about 80% automatic;
  - motion graphics are **not wired into `sedit.py`** (it still draws static PNG cards);
  - `references/urls.txt` is a placeholder; there is **no YouTube analysis command** in that archive.
  - The reference-inspired result came from agent-driven HyperFrames design work, not an included automatic reference analyser.

## What the friend's output actually does

`BYZYno7p5Ro` (55s, 1080×1920, 30fps, 0xDeploy):

- One continuous HTML/GSAP film; the scene cut detector found no hard cuts at 0.25.
- Persistent brand strip and episode look; dark navy background with cyan/orange accents.
- Seven timestamped chapters in the description (`0:00`, `0:06`, `0:12`, …).
- Large typography, numbered sections (e.g. `WHAT IS IT?`, `HOW FAST?`, `THE CATCH`, `THE VERDICT`), UI mockups (ChatGPT/Skydive panels, spreadsheet, benchmark chart), animated data counters and mock interactions.
- OCR confirms dense on-screen explanatory labels and repeated section headers; the visual is designed as a motion-graphics explainer, not a stock-footage slideshow.

## What the inspiration videos do

Short samples measured locally:

| Reference | Duration | Format | Style signs |
|---|---:|---|---|
| `Ho9oFhbm9t4` (sewing machine) | 66s | 1080×1920 @30 | Bright 3D/Blender animation, process explanation, high motion, TTS voice, few hard cuts detected |
| `O9-4ku0ahWs` (vultures) | 174s | 2160×3840 @30 | Bright saturated documentary imagery, data callouts (`99%`, `2 LAKH+`, `ONE LAMP = 1,000 LIVES`), many scene changes, diagrams and labels |
| `X6yOMQqyxbE` (AI experiment) | 166s | 2160×3840 @24 | Bright high-key visuals, interview/ui/spectrum-style graphics, many overlays and cuts |
| `G4ykPd7KfkM` (dropping phone) | 71s | 1080×1920 @30 | Animated what-if story, very fast cuts (~1 cut every 2s at scene threshold 0.25), escalation structure, bold on-screen text |
| `KsRHZJQJlEQ` (blue LED) | 55s | 1440×2560 | Clean near-white explainer diagrams: LED bandgap, crystal lattice, quiz card; screen changes are graphic transitions, not live footage |
| `7LHtJQOEI1I` (ASML EUV) | 76s | 1080×1920 | Dark technical visuals, diagrams, strong callouts (`50,000 / s`), frequent cuts |

Common pattern:

1. A strong visual or statement is on screen immediately.
2. Information changes every ~2–4 seconds: new text, number, diagram, image or shot.
3. Very large display typography, with one or two keywords/data points emphasised.
4. Concrete visuals (3D/illustration/stock/AI imagery or UI/diagram mockups), not only background + text.
5. Numbers and labels carry the explanation.
6. Sound design (music/SFX) is part of the pacing in most of them.

## Why our previous topic video felt weak

The previous topic renderer was an ffmpeg `gradients` background plus an ASS title/caption card. It had almost no visual change inside an 8–10 second chapter, no key-point or data layer, no real HTML motion design, and no music/SFX. The voiceover worked, but the picture was essentially one glowing card over a dark blue gradient.

## What was changed in this repository

- Added a HyperFrames HTML/CSS/GSAP topic renderer:
  - `apps/worker/src/media/topicHyperframe.ts`
  - `apps/worker/src/media/topicRender.ts` (HyperFrames path + automatic ASS fallback)
- Script scenes now ask the model for short English `keyPoints` and an optional `stat`; both are editable in Script review.
- HTML composition includes:
  - animated backdrop, grid, orbs and twinkles;
  - progress bar (the research topic is not shown in the video);
  - chapter intro transitions, huge outlined chapter number;
  - big kinetic headlines with a highlighted keyword;
  - themed SVG icons;
  - large stat cards;
  - sequential key-point cards aligned to chapter time;
  - captions with per-word highlight overlays.
- Worker image now installs Chromium and uses `hyperframes@0.9.80` + GSAP from npm.
- Older scripts without `keyPoints` get short English point labels generated automatically before rendering. Narration sentences are never reused as point cards, so they do not duplicate the captions.
- If HyperFrames/Chromium fails, the worker logs the reason and falls back to the older ASS renderer instead of failing the job.

## Still missing compared with the references

- No stock/AI/3D imagery yet. The references rely heavily on rich visuals. The script already has `stockQuery` and `visualPrompt`; next step is a provider-backed image/video layer (for example a Pexels/Pixabay API key, an AI image endpoint, or an optional local image pipeline).
- No background music or sound effects yet; the render currently muxes the cloned voiceover only.
- No per-beat visual cuts inside a scene yet. Current chapters reveal key points sequentially but keep one icon/stat composition for the chapter.
- Reference-video-to-style automation is not built. The analysis above was done manually; a future `refs` step could ingest URLs, measure cut/color/text style, and store a preset.
- The friend's output uses a persistent brand system. Our top bar currently shows the topic name + “Explained”; it can be replaced by the owner's channel branding.
