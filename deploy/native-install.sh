#!/usr/bin/env bash
# Native (no Docker) install for video-workflow as systemd --user services.
#
# Usage:
#   ./deploy/native-install.sh            # install everything
#   ./deploy/native-install.sh --units    # only (re)install + restart units
#
# Expects:
#   - Node 22+ and pnpm 12 (corepack enable pnpm), ffmpeg, python3
#   - uv (for the Python venvs) or python3 -m venv fallback
#   - .env at the repo root (see .env.example) with OPS_TOKEN, SESSION_SECRET, keys
#   - data dir (jobs, models, voices, sqlite) on the host, default /mnt/nas/video-workflow/data
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${DATA_DIR:-/mnt/nas/video-workflow/data}"
VENV_ROOT="${VENV_ROOT:-$HOME/.local/share/video-workflow}"
NODE_BIN_DIR="${NODE_BIN_DIR:-$(dirname "$(command -v node)")}"
UNIT_DIR="$HOME/.config/systemd/user"
UNITS_ONLY=0
[[ "${1:-}" == "--units" ]] && UNITS_ONLY=1

need() { command -v "$1" >/dev/null 2>&1 || { echo "missing required command: $1" >&2; exit 1; }; }
need node; need pnpm; need ffmpeg; need python3

mkdir -p "$VENV_ROOT" "$DATA_DIR" "$UNIT_DIR"

if [[ $UNITS_ONLY -eq 0 ]]; then
  echo "==> Installing node dependencies"
  (cd "$REPO" && pnpm install --frozen-lockfile)

  echo "==> Building web (Next.js standalone)"
  (cd "$REPO" && DATA_DIR="$DATA_DIR" pnpm --filter @video-workflow/web build)
  # The standalone server expects .next/static and public next to server.js.
  mkdir -p "$REPO/apps/web/.next/standalone/apps/web/.next"
  ln -sfn "$REPO/apps/web/.next/static" "$REPO/apps/web/.next/standalone/apps/web/.next/static"
  ln -sfn "$REPO/apps/web/public" "$REPO/apps/web/.next/standalone/apps/web/public"

  echo "==> Creating Python venvs in $VENV_ROOT"
  if [[ ! -x "$VENV_ROOT/venv-whisper/bin/python" ]]; then
    if command -v uv >/dev/null 2>&1; then
      uv venv --python 3.11 "$VENV_ROOT/venv-whisper"
      uv pip install --python "$VENV_ROOT/venv-whisper/bin/python" faster-whisper yt-dlp
    else
      python3 -m venv "$VENV_ROOT/venv-whisper"
      "$VENV_ROOT/venv-whisper/bin/pip" install -U pip faster-whisper yt-dlp
    fi
  fi
  if [[ ! -x "$VENV_ROOT/venv-voice/bin/python" ]]; then
    if command -v uv >/dev/null 2>&1; then
      uv venv --python 3.11 "$VENV_ROOT/venv-voice"
      uv pip install --python "$VENV_ROOT/venv-voice/bin/python" \
        --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple \
        --index-strategy unsafe-best-match \
        "torch==2.6.0+cpu" "torchaudio==2.6.0+cpu"
      # Keep the CPU wheels: resolving chatterbox against PyPI alone pulls the
      # multi-GB CUDA torch build and nvidia-* libraries (~6 GB venv).
      uv pip install --python "$VENV_ROOT/venv-voice/bin/python" \
        --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple \
        --index-strategy unsafe-best-match \
        "chatterbox-tts @ git+https://github.com/resemble-ai/chatterbox.git@master"
    else
      python3 -m venv "$VENV_ROOT/venv-voice"
      "$VENV_ROOT/venv-voice/bin/pip" install -U pip
      "$VENV_ROOT/venv-voice/bin/pip" install --index-url https://download.pytorch.org/whl/cpu \
        --extra-index-url https://pypi.org/simple "torch==2.6.0+cpu" "torchaudio==2.6.0+cpu"
      "$VENV_ROOT/venv-voice/bin/pip" install --index-url https://download.pytorch.org/whl/cpu \
        --extra-index-url https://pypi.org/simple \
        "chatterbox-tts @ git+https://github.com/resemble-ai/chatterbox.git@master"
    fi
  fi
fi

# Chromium for the HyperFrames topic renderer: prefer an unconfined Chrome/Chromium
# (Playwright build or /usr/bin/chromium); snap Chromium is confined and cannot read
# job directories outside $HOME.
BROWSER="${HYPERFRAMES_BROWSER_PATH:-}"
if [[ -z "$BROWSER" ]]; then
  for candidate in \
    "$(ls -d "$HOME"/.cache/ms-playwright/chromium-*/chrome-linux64/chrome 2>/dev/null | tail -1)" \
    /usr/bin/chromium /usr/bin/chromium-browser /usr/bin/google-chrome; do
    [[ -n "$candidate" && -x "$candidate" ]] && BROWSER="$candidate" && break
  done
fi

echo "==> Rendering systemd --user units (node: $NODE_BIN_DIR, browser: ${BROWSER:-none})"
render() {
  sed -e "s|/home/anshul/video-workflow|$REPO|g" \
      -e "s|/home/anshul/.nvm/versions/node/v24.22.2/bin|$NODE_BIN_DIR|g" \
      -e "s|/mnt/nas/video-workflow/data|$DATA_DIR|g" \
      -e "s|/home/anshul/.local/share/video-workflow|$VENV_ROOT|g" \
      -e "s|/home/anshul|$HOME|g" \
      -e "s|HYPERFRAMES_BROWSER_PATH=.*|HYPERFRAMES_BROWSER_PATH=${BROWSER:-}|" \
      "$1" > "$UNIT_DIR/$(basename "$1")"
}
for unit in "$REPO"/deploy/systemd/*.service; do render "$unit"; done

systemctl --user daemon-reload
systemctl --user enable video-workflow-ops.service video-workflow-web.service video-workflow-worker.service
systemctl --user restart video-workflow-ops.service
sleep 1
systemctl --user restart video-workflow-web.service video-workflow-worker.service
sleep 2
systemctl --user --no-pager --lines=0 status video-workflow-ops.service video-workflow-web.service video-workflow-worker.service | head -20
echo "==> Done. Web UI: http://$(hostname -I | awk '{print $1}'):3100"
