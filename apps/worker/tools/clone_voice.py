#!/usr/bin/env python3
"""Generate speech in the owner's cloned voice using Chatterbox on CPU."""
import argparse
import os
import sys
import time


def split_text(text: str, max_chars: int = 280):
    text = " ".join(text.split())
    if not text:
        return []
    sentences = []
    current = []
    for sentence in text.replace("?", "?|").replace("!", "!|").replace(".", ".|").split("|"):
        sentence = sentence.strip()
        if not sentence:
            continue
        if len(sentence) > max_chars:
            words = sentence.split()
            chunk = []
            for word in words:
                if chunk and len(" ".join(chunk + [word])) > max_chars:
                    sentences.append(" ".join(chunk))
                    chunk = []
                chunk.append(word)
            if chunk:
                sentences.append(" ".join(chunk))
        else:
            sentences.append(sentence)
    chunks = []
    current = ""
    for sentence in sentences:
        candidate = (current + " " + sentence).strip()
        if current and len(candidate) > max_chars:
            chunks.append(current)
            current = sentence
        else:
            current = candidate
    if current:
        chunks.append(current)
    return chunks


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--text-file", required=True)
    parser.add_argument("--reference", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--language", default="en")
    parser.add_argument("--model", choices=["turbo", "multilingual"], default="turbo")
    parser.add_argument("--max-chars", type=int, default=280)
    args = parser.parse_args()

    if not os.path.exists(args.reference):
        print(f"Voice reference not found: {args.reference}", file=sys.stderr)
        return 2
    with open(args.text_file, "r", encoding="utf-8") as handle:
        text = handle.read().strip()
    if not text:
        print("Voiceover text is empty", file=sys.stderr)
        return 2
    os.makedirs(os.path.dirname(args.output) or ".", exist_ok=True)
    os.environ.setdefault("OMP_NUM_THREADS", os.environ.get("VOICE_THREADS", "4"))
    try:
        import torch
    except Exception as error:
        print(f"torch is not available: {error}", file=sys.stderr)
        return 3
    try:
        torch.set_num_threads(int(os.environ.get("VOICE_THREADS", "4")))
    except Exception:
        pass

    started = time.time()
    multilingual = args.model == "multilingual" or args.language != "en"
    if multilingual:
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS
        model = ChatterboxMultilingualTTS.from_pretrained(device="cpu")
        def generate(chunk):
            return model.generate(chunk, language_id=args.language, audio_prompt_path=args.reference)
    else:
        from chatterbox.tts_turbo import ChatterboxTurboTTS
        try:
            model = ChatterboxTurboTTS.from_pretrained(device="cpu", nano=True)
            model_label = "nano"
        except TypeError:
            model = ChatterboxTurboTTS.from_pretrained(device="cpu")
            model_label = "turbo"
        print(f"voice: loaded {model_label} model", flush=True)
        def generate(chunk):
            return model.generate(chunk, audio_prompt_path=args.reference)

    chunks = split_text(text, args.max_chars)
    if not chunks:
        print("No text to speak", file=sys.stderr)
        return 2
    print(f"voice: model={'multilingual' if multilingual else 'turbo'} language={args.language} chunks={len(chunks)} chars={len(text)}", flush=True)
    wavs = []
    sample_rate = getattr(model, "sr", 24000)
    silence = torch.zeros((1, int(sample_rate * 0.18)))
    for index, chunk in enumerate(chunks):
        chunk_started = time.time()
        wav = generate(chunk)
        if not isinstance(wav, torch.Tensor):
            wav = torch.as_tensor(wav)
        if wav.dim() == 1:
            wav = wav.unsqueeze(0)
        wavs.append(wav)
        print(f"chunk {index + 1}/{len(chunks)} done in {time.time() - chunk_started:.1f}s", flush=True)
    pieces = []
    for index, wav in enumerate(wavs):
        if index > 0:
            pieces.append(silence)
        pieces.append(wav)
    final = torch.cat(pieces, dim=1) if len(pieces) > 1 else pieces[0]
    import torchaudio as ta
    ta.save(args.output, final, sample_rate)
    print(f"voiceover saved: {args.output} ({os.path.getsize(args.output)} bytes, {time.time() - started:.1f}s)", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
