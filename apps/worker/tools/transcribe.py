#!/usr/bin/env python3
"""Transcribe an audio file with faster-whisper and write word-level JSON.

Usage:
  python transcribe.py --input audio.wav --output transcript.json --model small --cache-dir /data/models/whisper
"""
import argparse
import json
import os


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--model", default="small")
    parser.add_argument("--cache-dir", default=None)
    args = parser.parse_args()

    from faster_whisper import WhisperModel, BatchedInferencePipeline

    if args.cache_dir:
        os.makedirs(args.cache_dir, exist_ok=True)
    model = WhisperModel(
        args.model,
        device="cpu",
        compute_type="int8",
        download_root=args.cache_dir,
        cpu_threads=int(os.environ.get("WHISPER_CPU_THREADS", "4")),
    )
    common = dict(
        word_timestamps=True,
        vad_filter=True,
        beam_size=1,
        best_of=1,
        condition_on_previous_text=False,
    )

    def collect(segments):
        collected_words = []
        collected_texts = []
        for segment in segments:
            collected_texts.append(segment.text.strip())
            for word in segment.words or []:
                text = (word.word or "").strip()
                if text:
                    collected_words.append(
                        {
                            "start": float(word.start),
                            "end": float(word.end),
                            "text": text,
                        }
                    )
        return collected_words, collected_texts

    words = []
    texts = []
    info = None
    batched = BatchedInferencePipeline(model=model)
    try:
        segments, info = batched.transcribe(
            args.input,
            batch_size=int(os.environ.get("WHISPER_BATCH_SIZE", "8")),
            **common,
        )
        words, texts = collect(segments)
    except Exception:
        # Fall back to sequential decoding with the same fast greedy settings.
        segments, info = model.transcribe(args.input, **common)
        words, texts = collect(segments)

    result = {
        "language": getattr(info, "language", None) or "en",
        "text": " ".join(part for part in texts if part).strip(),
        "words": words,
    }
    output_dir = os.path.dirname(os.path.abspath(args.output))
    os.makedirs(output_dir, exist_ok=True)
    with open(args.output, "w", encoding="utf-8") as handle:
        json.dump(result, handle, ensure_ascii=False)


if __name__ == "__main__":
    main()
