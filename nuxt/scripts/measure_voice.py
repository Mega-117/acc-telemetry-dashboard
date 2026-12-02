"""
measure_voice.py  (iniziativa 29/11, fase 2.1)
==============================================
Turns "the spotter sounds choppy / robotic" into numbers, for the same sentence in two forms:
the pieces joined as the app joins them (spotterSentenceAudio.ts) and a whole generated sentence.

Per sentence:
  wer        words misheard by faster-whisper (small), numbers spelled out like the catalogue
  utmos      UTMOSv2 naturalness (1-5). Trained on English TTS: only a relative A/B measure here
  pitch_st   largest pitch jump between two words
             (semitones; voiced 80 ms each side of the boundary)
  pause_ms   longest silence between two words (whisper word timestamps)
  level_db   loudness spread between words (max - min of per-word RMS, dB)

    python nuxt/scripts/measure_voice.py --spec sentences.json --out report.json
spec: [{"id": "...", "text": "...", "lang": "it", "pieces": ["a.ogg", ...], "clause": [false, ...]}
       | {"id": ..., "text": ..., "lang": ..., "wav": "whole.wav"}]
"""

from __future__ import annotations

import argparse
import json
import math
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

SR = 24_000
# Same constants as app/services/spotter/spotterSentenceAudio.ts (SENTENCE_JOIN).
JOIN = {"threshold_db": -42, "keep_ms": 25, "join_ms": 40, "clause_ms": 160}


def load(path: str | Path) -> np.ndarray:
    command = ["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1",
               "-ar", str(SR), "pipe:1"]
    data = subprocess.run(command,
                          capture_output=True, check=True).stdout
    return np.frombuffer(data, dtype=np.float32).copy()


def speech_bounds(x: np.ndarray, threshold_db: float = JOIN["threshold_db"]) -> tuple[int, int]:
    win = SR // 100
    limit = 10 ** (threshold_db / 20)
    first = last = -1
    for start in range(0, len(x), win):
        seg = x[start:start + win]
        if math.sqrt(float(np.mean(seg * seg))) > limit:
            if first < 0:
                first = start
            last = start + len(seg)
    return (0, len(x)) if first < 0 else (first, last)


def join_like_app(pieces: list[np.ndarray], clause: list[bool]) -> np.ndarray:
    keep = SR * JOIN["keep_ms"] // 1000
    parts = []
    for i, p in enumerate(pieces):
        a, b = speech_bounds(p)
        parts.append(p[max(0, a - keep):min(len(p), b + keep)])
        if i < len(pieces) - 1:
            gap_ms = JOIN["clause_ms"] if clause[i] else JOIN["join_ms"]
            parts.append(np.zeros(SR * gap_ms // 1000, dtype=np.float32))
    return np.concatenate(parts)


def words_of(text: str) -> list[str]:
    # "un'auto" and "un auto" are the same words heard.
    return re.findall(r"[a-zàèéìíòóùú]+", text.lower())


def wer(ref: list[str], hyp: list[str]) -> float:
    d = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        prev, d[0] = d[0], i
        for j, h in enumerate(hyp, 1):
            prev, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, prev + (r != h))
    return d[len(hyp)] / max(1, len(ref))


class Meter:
    def __init__(self, utmos: bool = True):
        from faster_whisper import WhisperModel
        self.asr = WhisperModel("small", device="cpu", compute_type="int8")
        self.utmos = None
        if utmos:
            import utmosv2
            self.utmos = utmosv2.create_model(pretrained=True, device="cpu")

    def measure(self, audio: np.ndarray, text: str, lang: str) -> dict:
        import parselmouth
        segments, _ = self.asr.transcribe(audio, language=lang, word_timestamps=True, beam_size=5,
                                          vad_filter=False, condition_on_previous_text=False)
        words = [w for s in segments for w in (s.words or [])]
        heard = " ".join(w.word for w in words)
        out = {"heard": heard.strip(), "wer": round(wer(words_of(text), words_of(heard)), 3)}
        gaps = [max(0.0, b.start - a.end) for a, b in zip(words, words[1:])]
        out["pause_ms"] = round(1000 * max(gaps, default=0.0))
        sound = parselmouth.Sound(audio.astype(np.float64), SR)
        pitch = sound.to_pitch(time_step=0.01, pitch_floor=75, pitch_ceiling=500)
        times, f0 = pitch.xs(), pitch.selected_array["frequency"]

        def median_f0(t0: float, t1: float):
            v = f0[(times >= t0) & (times <= t1) & (f0 > 0)]
            return float(np.median(v)) if len(v) >= 2 else None
        jumps = []
        for a, b in zip(words, words[1:]):
            left, right = median_f0(a.end - 0.08, a.end), median_f0(b.start, b.start + 0.08)
            if left and right:
                jumps.append(abs(12 * math.log2(right / left)))
        out["pitch_st"] = round(max(jumps, default=0.0), 2)
        # Loudness of each word from its loudest 10 ms windows (whisper's edges may include
        # silence), then the
        # spread between the 10th and 90th percentile word.
        levels = []
        win = SR // 100
        for w in words:
            seg = audio[int(w.start * SR):int(w.end * SR)]
            frames = [seg[i:i + win] for i in range(0, len(seg) - win + 1, win)]
            if len(frames) >= 3:
                rms = sorted(math.sqrt(float(np.mean(f * f))) for f in frames)
                rms = rms[-max(1, len(frames) // 2):]
                levels.append(20 * math.log10(max(1e-6, float(np.mean(rms)))))
        spread = 0.0
        if len(levels) > 1:
            spread = float(np.percentile(levels, 90) - np.percentile(levels, 10))
        out["level_db"] = round(spread, 1)
        if self.utmos is not None:
            import tempfile
            import soundfile as sf
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "x.wav"
                sf.write(path, audio, SR)
                score = self.utmos.predict(input_path=str(path), device="cpu", verbose=False)
                out["utmos"] = round(float(score), 3)
        return out


def summary(rows: list[dict]) -> dict:
    def stat(key):
        values = [r[key] for r in rows if key in r]
        if not values:
            return None
        return {"mean": round(float(np.mean(values)), 3),
                "p95": round(float(np.percentile(values, 95)), 3)}
    keys = ("wer", "utmos", "pitch_st", "pause_ms", "level_db")
    return {k: stat(k) for k in keys} | {"n": len(rows)}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--spec", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--no-utmos", action="store_true")
    ap.add_argument("--save-audio", default=None,
                    help="folder: write each measured sentence as WAV")
    args = ap.parse_args(argv)
    spec = json.loads(Path(args.spec).read_text(encoding="utf-8"))
    meter = Meter(utmos=not args.no_utmos)
    rows = []
    for item in spec:
        if "wav" in item:
            audio = load(item["wav"])
        else:
            clause = item.get("clause") or [False] * len(item["pieces"])
            audio = join_like_app([load(p) for p in item["pieces"]], clause)
        if args.save_audio:
            import soundfile as sf
            Path(args.save_audio).mkdir(parents=True, exist_ok=True)
            sf.write(Path(args.save_audio) / f"{item['id']}.wav", audio, SR)
        measured = meter.measure(audio, item["text"], item.get("lang", "it"))
        row = {"id": item["id"], "text": item["text"], **measured}
        rows.append(row)
        print(json.dumps(row, ensure_ascii=False), flush=True)
    report = {"summary": summary(rows), "rows": rows}
    Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print("SUMMARY", json.dumps(report["summary"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
