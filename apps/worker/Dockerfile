FROM node:22-bookworm-slim
ENV PNPM_HOME=/pnpm
ENV PATH=/pnpm:$PATH
RUN corepack enable \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
       ffmpeg python3 python3-venv python3-pip ca-certificates git \
       fonts-noto-core chromium \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --upgrade pip faster-whisper yt-dlp

# Local voice cloning (Chatterbox, MIT) on CPU.
RUN python3 -m venv /opt/voice-venv \
    && /opt/voice-venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/voice-venv/bin/pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple torch==2.6.0 torchaudio==2.6.0 \
    && /opt/voice-venv/bin/pip install --no-cache-dir "chatterbox-tts @ git+https://github.com/resemble-ai/chatterbox.git@master"

ENV WHISPER_PYTHON=/opt/venv/bin/python
ENV YTDLP_PATH=/opt/venv/bin/yt-dlp
ENV VOICE_PYTHON=/opt/voice-venv/bin/python
ENV VOICE_REFERENCE=/data/voices/owner/reference.wav
ENV HF_HOME=/data/models/huggingface
ENV TORCH_HOME=/data/models/torch
ENV OMP_NUM_THREADS=4
ENV HYPERFRAMES_BROWSER_PATH=/usr/bin/chromium
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile

COPY packages/core packages/core
COPY apps/worker apps/worker

CMD ["pnpm", "--filter", "@video-workflow/worker", "start"]
