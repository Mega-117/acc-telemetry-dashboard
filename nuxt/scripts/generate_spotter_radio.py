"""
generate_spotter_radio.py  (PIP-774)
====================================
Clips of the race/qualifying spotter, Italian, Sara only (user decision 25/11).

Source: app/config/spotterRadio.json (id -> text), exported from the logger's catalogue
(logger_core/spotter/phrases.py); a backend test keeps the two equal.
Output: public/voice/spotter-radio/{id}-if_sara.ogg

Kokoro's WAV is trimmed of its leading and trailing silence (so "davanti ora c'è" + "il ventitré"
sound like one sentence) and stored as Ogg Opus, mono: about 1/15 of the WAV size for 1,169 clips.

Usage (Kokoro and ffmpeg must be available locally):
    python nuxt/scripts/generate_spotter_radio.py [--force] [--only spNum1,spDavantiOra]
    python nuxt/scripts/generate_spotter_radio.py --convert-wav   # existing .wav -> .ogg, then delete the .wav
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

THIS = Path(__file__).resolve()
NUXT_ROOT = THIS.parent.parent
SOURCE = NUXT_ROOT / "app" / "config" / "spotterRadio.json"
OUTPUT_DIR = NUXT_ROOT / "public" / "voice" / "spotter-radio"
VOICE = "if_sara"
TRIM = ("silenceremove=start_periods=1:start_threshold=-45dB,areverse,"
        "silenceremove=start_periods=1:start_threshold=-45dB,areverse,apad=pad_dur=0.08")


def to_ogg(wav_bytes: bytes, out: Path) -> None:
    result = subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "wav", "-i", "pipe:0", "-af", TRIM, "-ac", "1",
         "-c:a", "libopus", "-b:a", "40k", "-application", "voip", str(out)],
        input=wav_bytes, capture_output=True)
    if result.returncode != 0 or not out.exists() or out.stat().st_size < 500:
        raise RuntimeError(result.stderr.decode(errors="replace")[:200] or "ffmpeg produced no clip")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--only", default="")
    parser.add_argument("--convert-wav", action="store_true")
    args = parser.parse_args()
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    if args.convert_wav:
        done = errors = 0
        for wav in sorted(OUTPUT_DIR.glob("*.wav")):
            try:
                to_ogg(wav.read_bytes(), wav.with_suffix(".ogg"))
                wav.unlink()
                done += 1
            except Exception as exc:
                print(f"[ERR] {wav.name}: {exc}", file=sys.stderr)
                errors += 1
        print(f"Converted: {done}  Errors: {errors}")
        sys.exit(1 if errors else 0)

    sys.path.insert(0, str(THIS.parent))
    from kokoro_tts_server import KokoroRuntime  # noqa: E402

    data = json.loads(SOURCE.read_text(encoding="utf-8"))
    only = {c for c in args.only.split(",") if c}
    speed = float(data.get("speed", 1.15))
    runtime = KokoroRuntime()
    generated = skipped = errors = 0
    for clip_id, text in data["clips"].items():
        if only and clip_id not in only:
            continue
        out = OUTPUT_DIR / f"{clip_id}-{VOICE}.ogg"
        if out.exists() and not args.force:
            skipped += 1
            continue
        try:
            to_ogg(runtime.synthesize(text, VOICE, speed), out)
            generated += 1
        except Exception as exc:  # one bad clip must not stop the rest
            print(f"[ERR] {clip_id}: {exc}", file=sys.stderr)
            errors += 1
    print(f"Generated: {generated}  Skipped: {skipped}  Errors: {errors}")
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
