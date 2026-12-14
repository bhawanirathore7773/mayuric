#!/usr/bin/env python3
"""Optional local-only ASR adapter; install dependencies/model out of band."""
import json
import math
import wave
import os
import sys
from pathlib import Path

def main():
    if len(sys.argv) != 2:
        raise ValueError("Expected private WAV input")
    model_path = Path(os.environ["MV_REEL_ASR_MODEL"])
    if not model_path.is_absolute() or not model_path.is_dir():
        raise ValueError("Local model directory required")
    wav = Path(sys.argv[1])
    if not wav.is_absolute() or wav.is_symlink() or not wav.is_file() or wav.stat().st_size > 2_100_000:
        raise ValueError("Invalid WAV size or path")
    with wave.open(str(wav), 'rb') as audio:
        if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, 16000) or not 0 < audio.getnframes() <= 968000:
            raise ValueError("Expected bounded 16 kHz mono PCM")
    from faster_whisper import WhisperModel
    model = WhisperModel(str(model_path), device="cpu", compute_type="int8",
                         cpu_threads=2, num_workers=1, local_files_only=True)
    segments, _ = model.transcribe(str(wav), beam_size=1, vad_filter=True)
    result = []
    last = 0.0
    for segment in segments:
        start, end = float(segment.start), float(segment.end)
        if not math.isfinite(start) or not math.isfinite(end):
            raise ValueError("Invalid transcript timing")
        a = max(last, round(start, 3))
        b = min(60.0, round(end, 3))
        text = " ".join(segment.text.split())[:4000]
        if not text or b - a < .1:
            continue
        # Split long captions into bounded, non-overlapping cue chunks.
        chunks = [text[i:i+100].strip() for i in range(0, len(text), 100)]
        for i, chunk in enumerate(chunks):
            start = round(a + (b-a)*i/len(chunks), 3)
            end = round(a + (b-a)*(i+1)/len(chunks), 3)
            if chunk and end-start >= .1:
                result.append({"start": start, "end": end, "text": chunk})
                last = end
            if len(result) >= 40:
                break
        if len(result) >= 40:
            break
    print(json.dumps(result, ensure_ascii=False))

if __name__ == "__main__":
    main()
