"""
generate_time_parts.py  (user 28/11)
====================================
The pieces any lap time is composed from, cut from carrier phrases (voice_cut.py), for every voice:

    time-min-{1..59}-{voice}.wav     "uno" / "one"                   (continues into the seconds)
    time-sec-{0..59}-{voice}.wav     "ventitré", "zero cinque" / "twenty-three", "oh-five"
    time-point-{voice}.wav           "punto" / "point"
    time-tenth-{0..9}-{voice}.wav    "quattro." / "four."            (sentence end)
    time-invalid-{voice}.wav         "Giro invalidato." / "That lap is invalid."

Consumed by app/services/overlay/lapTimeAnnouncer.ts (lapTimeParts) and joined in the app into one
clip:
"uno, ventitré, punto quattro" (Italian voices) / "one twenty-three, point four" (English, radio
form).
Every piece is spoken inside the same full sentence it will be part of, so its intonation is the one
it
has there. These pieces replace the 2,840 full clips lap-time-0800..1509 (1:20.0-2:30.9 only).

Usage (Kokoro PyTorch model available locally):
    python nuxt/scripts/generate_time_parts.py [--voice if_sara] [--force] [--check]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

THIS = Path(__file__).resolve()
NUXT_ROOT = THIS.parent.parent
OUTPUT_DIR = NUXT_ROOT / "public" / "voice" / "qualifying"
sys.path.insert(0, str(THIS.parent))
from voice_language import ALL_VOICES, is_english  # noqa: E402

SPEED = 1.15
IT_UNITS = ["zero", "uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove"]
IT_TEENS = ["dieci", "undici", "dodici", "tredici", "quattordici", "quindici", "sedici",
            "diciassette",
            "diciotto", "diciannove"]
IT_TENS = {2: "venti", 3: "trenta", 4: "quaranta", 5: "cinquanta"}
EN_UNITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
EN_TEENS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen",
            "eighteen", "nineteen"]
EN_TENS = {2: "twenty", 3: "thirty", 4: "forty", 5: "fifty"}


def italian(n: int) -> str:
    if n < 10:
        return IT_UNITS[n]
    if n < 20:
        return IT_TEENS[n - 10]
    tens, unit = IT_TENS[n // 10], n % 10
    if unit == 0:
        return tens
    if unit in (1, 8):
        return tens[:-1] + IT_UNITS[unit]
    return tens + ("tré" if unit == 3 else IT_UNITS[unit])


def english(n: int) -> str:
    if n < 10:
        return EN_UNITS[n]
    if n < 20:
        return EN_TEENS[n - 10]
    unit = n % 10
    return EN_TENS[n // 10] if unit == 0 else f"{EN_TENS[n // 10]}-{EN_UNITS[unit]}"


def seconds_text(n: int, en: bool) -> str:
    """Seconds after the minutes: 'zero cinque' / 'oh-five' under ten, as the full clips said."""
    if en:
        return english(n) if n >= 10 else f"oh-{'oh' if n == 0 else EN_UNITS[n]}"
    return italian(n) if n >= 10 else f"zero {italian(n)}"


def pieces(voice: str):
    """(file id, text, lead, tail): every piece with the carrier sentence around it."""
    en = is_english(voice)
    num = english if en else italian
    point = "point" if en else "punto"
    lead = "Lap" if en else "Il tempo è"
    sec_example = "forty-five" if en else "ventitré"
    min_example = "one" if en else "uno"
    tenth_example = "seven" if en else "quattro"
    # English radio form has no comma between minutes and seconds: "one forty-five, point seven".
    min_sep = "" if en else ","
    for m in range(1, 60):
        yield f"min-{m}", num(m), lead, f"{min_sep} {sec_example}, {point} {tenth_example}."
    for s in range(60):
        yield (f"sec-{s}", seconds_text(s, en), f"{lead} {min_example}{min_sep}",
               f", {point} {tenth_example}.")
    yield "point", point, f"{lead} {min_example}{min_sep} {sec_example},", f"{tenth_example}."
    for d in range(10):
        yield (f"tenth-{d}", f"{num(d)}.",
               f"{lead} {min_example}{min_sep} {sec_example}, {point}", "")
    # Owner 05/12 (version B): 1:00-3:59 in two pieces - minutes and seconds together,
    # then the point and the tenth.
    for m in range(1, 4):
        for s in range(60):
            yield (f"ms-{m}-{s:02d}", f"{num(m)}{min_sep} {seconds_text(s, en)}", lead,
                   f", {point} {tenth_example}.")
    for d in range(10):
        yield (f"pt-{d}", f"{point} {num(d)}.", f"{lead} {min_example}{min_sep} {sec_example},", "")
    yield ("invalid", "That lap is invalid." if en else "Giro invalidato.",
           "Okay." if en else "Ok.", "")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", default="all")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--check", action="store_true",
                        help="only list the pieces and their carriers")
    args = parser.parse_args()
    voices = ALL_VOICES if args.voice == "all" else [args.voice]
    if args.check:
        for voice in voices:
            for piece_id, text, lead, tail in pieces(voice):
                print(f"{voice} {piece_id:10s} [{lead}] {text} [{tail}]")
        return
    from voice_cut import Synthesizer
    synth = Synthesizer()
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    done = skipped = errors = 0
    for voice in voices:
        for piece_id, text, lead, tail in pieces(voice):
            out = OUTPUT_DIR / f"time-{piece_id}-{voice}.wav"
            if out.exists() and not args.force:
                skipped += 1
                continue
            try:
                out.write_bytes(synth.clip(text, voice, SPEED, lead=lead, tail=tail))
                done += 1
            except Exception as exc:  # one bad piece must not stop the rest; it is reported
                print(f"[ERR] {out.name}: {exc}", file=sys.stderr)
                errors += 1
    print(f"Generated: {done}  Skipped: {skipped}  Errors: {errors}")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
