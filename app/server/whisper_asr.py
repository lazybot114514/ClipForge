import argparse
import json
import os
import sys
import wave
import numpy as np


def load_wav_16k_float32(wav_path):
    """Read 16kHz mono PCM16 WAV directly via stdlib wave + numpy, bypassing PyAV version incompatibilities."""
    with wave.open(wav_path, "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        frames = wf.readframes(wf.getnframes())
    if sampwidth != 2:
        raise ValueError(f"Expected 16-bit PCM WAV, got {sampwidth * 8}-bit")
    pcm = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        pcm = pcm.reshape(-1, channels).mean(axis=1)
    return pcm


def main():
    parser = argparse.ArgumentParser(description="ClipForge Local Whisper ASR (D-drive native)")
    parser.add_argument("--input", required=True, help="16kHz PCM WAV audio file path")
    parser.add_argument("--model", default="base", help="Whisper model size: tiny, base, small")
    parser.add_argument("--language", default="", help="Language code e.g. zh, en (empty for auto)")
    parser.add_argument("--model-dir", required=True, help="Directory on D drive to store models")
    args = parser.parse_args()

    os.makedirs(args.model_dir, exist_ok=True)
    os.environ["HF_HOME"] = args.model_dir
    os.environ["HUGGINGFACE_HUB_CACHE"] = args.model_dir
    os.environ["XDG_CACHE_HOME"] = args.model_dir
    os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"

    try:
        from faster_whisper import WhisperModel
    except ImportError as e:
        print(json.dumps({"error": f"faster-whisper not installed: {e}"}), flush=True)
        sys.exit(2)

    print(json.dumps({"event": "loading_model", "model": args.model, "modelDir": args.model_dir}), file=sys.stderr, flush=True)
    try:
        model = WhisperModel(
            args.model,
            device="cpu",
            compute_type="int8",
            download_root=args.model_dir,
        )
    except Exception:
        # Automatic fallback to HF mirror if direct download fails on restricted networks
        os.environ["HF_ENDPOINT"] = "https://hf-mirror.com"
        model = WhisperModel(
            args.model,
            device="cpu",
            compute_type="int8",
            download_root=args.model_dir,
        )

    lang = args.language.strip() if args.language else None
    if lang == "auto":
        lang = None

    audio = load_wav_16k_float32(args.input)
    print(json.dumps({"event": "transcribing"}), file=sys.stderr, flush=True)
    segments_gen, info = model.transcribe(
        audio,
        language=lang,
        vad_filter=True,
        beam_size=3,
        word_timestamps=True,
    )

    segments = []
    for seg in segments_gen:
        text = seg.text.strip()
        if not text:
            continue
        words = []
        if seg.words:
            for w in seg.words:
                words.append({
                    "word": w.word,
                    "start": round(float(w.start), 3),
                    "end": round(float(w.end), 3),
                })
        segments.append({
            "start": round(float(seg.start), 3),
            "end": round(float(seg.end), 3),
            "text": text,
            "words": words,
        })

    result = {
        "language": info.language,
        "languageProbability": round(float(info.language_probability), 3),
        "duration": round(float(info.duration), 3),
        "segments": segments,
    }
    print(json.dumps(result, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
