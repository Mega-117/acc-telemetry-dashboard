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
    python nuxt/scripts/generate_spotter_radio.py --convert-wav   # existing .wav -> .ogg, then
    delete the .wav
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


def to_ogg(wav_bytes: bytes, out: Path, trim: bool = True) -> None:
    # User 28/11: clips from voice_cut are already cut at their words, levelled and faded; trimming
    # silence again would remove a fragment's natural pause and its fade. Old WAVs
    # (--convert-wav) trim.
    filters = ["-af", TRIM] if trim else []
    result = subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "wav", "-i", "pipe:0", *filters, "-ac", "1",
         "-c:a", "libopus", "-b:a", "40k", "-application", "voip", str(out)],
        input=wav_bytes, capture_output=True)
    if result.returncode != 0 or not out.exists() or out.stat().st_size < 500:
        message = result.stderr.decode(errors="replace")[:200]
        raise RuntimeError(message or "ffmpeg produced no clip")


def convert_wavs() -> int:
    """--convert-wav: existing .wav -> .ogg (trimmed), then the .wav is deleted. Errors count."""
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
    return errors


def _selected(args, whole: set):
    """The clip ids to make (empty = all); None when --whole-only leaves nothing
    (Codex 04/12: never "all")."""
    only = {c for c in args.only.split(",") if c}
    if args.whole_only:
        only = only & whole if only else set(whole)
        return only or None
    return only


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--only", default="")
    parser.add_argument("--convert-wav", action="store_true")
    parser.add_argument("--whole-only", action="store_true",
                        help="only the whole-sentence clips (owner 04/12)")
    # Iniziativa 29/11 (user): every voice speaks the spotter; English voices read "clipsEn".
    parser.add_argument("--voice", default=VOICE,
                        help="if_sara | im_nicola | af_heart | am_michael | all")
    args = parser.parse_args()
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    if args.convert_wav:
        sys.exit(1 if convert_wavs() else 0)

    sys.path.insert(0, str(THIS.parent))
    from voice_cut import CleanRuntime  # noqa: E402

    data = json.loads(SOURCE.read_text(encoding="utf-8"))
    whole = set(data.get("whole", []))
    only = _selected(args, whole)
    if only is None:
        print("Nothing to generate: no whole-sentence clip in --only.")
        return
    speed = float(data.get("speed", 1.15))
    # Car numbers close "davanti ora c'è il ventitré": spoken after that lead, they keep its
    # intonation.
    runtimes = {False: CleanRuntime(leads={"spNum": "davanti ora c'è"}),
                True: CleanRuntime(leads={"spNum": "now ahead of you,"})}
    voices = data.get("voices", [VOICE]) if args.voice == "all" else [args.voice]
    generated = skipped = errors = 0
    for voice in voices:
        english = not voice.startswith("i")
        runtime = runtimes[english]
        for clip_id, text in data["clipsEn" if english else "clips"].items():
            if only and clip_id not in only:
                continue
            out = OUTPUT_DIR / f"{clip_id}-{voice}.ogg"
            if out.exists() and not args.force:
                skipped += 1
                continue
            try:
                # Owner 04/12: whole-sentence clips straight from Kokoro, like the Voice Lab
                # (no carrier, no word cut).
                audio = (runtime.whole(text, voice, speed) if clip_id in whole
                         else runtime.synthesize(text, voice, speed, clip_id))
                to_ogg(audio, out, trim=False)
                generated += 1
            except Exception as exc:  # one bad clip must not stop the rest
                print(f"[ERR] {voice} {clip_id}: {exc}", file=sys.stderr)
                errors += 1
    runtime = runtimes[False]
    runtime.fallbacks += runtimes[True].fallbacks
    print(f"Generated: {generated}  Skipped: {skipped}  Errors: {errors}  "
          f"Fallbacks: {runtime.fallbacks}")
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
