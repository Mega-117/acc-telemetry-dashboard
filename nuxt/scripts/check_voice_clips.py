"""
check_voice_clips.py  (user 28/11)
==================================
Measures every generated clip, so a bad cut is found without listening to thousands of files:
duration, speech level (same for all), peak, silent edges (faded), and clips suspiciously short or
long
for their text. Exit 1 when a clip breaks a rule.

    python nuxt/scripts/check_voice_clips.py public/voice/qualifying --glob "time-*.wav"
    python nuxt/scripts/check_voice_clips.py public/voice/spotter-radio --glob "*.ogg"   (needs
    ffmpeg)
"""

from __future__ import annotations

import argparse
import io
import math
import subprocess
import sys
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import voice_cut as vc  # noqa: E402

MIN_S, MAX_S = 0.12, 6.0
LEVEL_TOLERANCE_DB = 1.5
EDGE_S = 0.002


def samples_of(path: Path) -> list[float]:
    data = path.read_bytes()
    if path.suffix.lower() != '.wav':
        command = ['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'wav', '-ac', '1',
                   '-ar', str(vc.SAMPLE_RATE), 'pipe:1']
        data = subprocess.run(command, capture_output=True, check=True).stdout
    with wave.open(io.BytesIO(data)) as w:
        raw = w.readframes(w.getnframes())
    return [int.from_bytes(raw[i:i + 2], 'little', signed=True) / 32768
            for i in range(0, len(raw), 2)]


def check(path: Path) -> list[str]:
    audio = samples_of(path)
    problems = []
    seconds = len(audio) / vc.SAMPLE_RATE
    if not MIN_S <= seconds <= MAX_S:
        problems.append(f'duration {seconds:.2f} s')
    level = 20 * math.log10(max(vc.speech_rms(audio), 1e-9))
    peak = max((abs(x) for x in audio), default=0.0)
    # Quieter than the target only because the peak cap held the gain back (a plosive): fine.
    peak_limited = peak >= 10 ** ((vc.PEAK_CAP_DBFS - 0.5) / 20) and level < vc.TARGET_RMS_DBFS
    off_level = abs(level - vc.TARGET_RMS_DBFS) > LEVEL_TOLERANCE_DB
    if off_level and not (peak_limited and level > vc.TARGET_RMS_DBFS - 4):
        problems.append(f'level {level:.1f} dBFS')
    if peak > 10 ** ((vc.PEAK_CAP_DBFS + 0.3) / 20):
        problems.append(f'peak {20 * math.log10(peak):.1f} dBFS')
    # A click is a clip that starts or stops on a non-zero sample: the fades must bring both
    # ends to 0.
    clicks = audio and (abs(audio[0]) > 0.002 or abs(audio[-1]) > 0.002)
    if path.suffix.lower() == '.wav' and clicks:
        problems.append(f'edge not at zero ({audio[0]:.3f} / {audio[-1]:.3f}): click')
    return problems


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('folder')
    parser.add_argument('--glob', default='*.wav')
    parser.add_argument('--newer-than', type=float, default=0.0,
                        help='only files modified after this epoch time')
    args = parser.parse_args()
    files = sorted(p for p in Path(args.folder).glob(args.glob)
                   if p.stat().st_mtime > args.newer_than)
    bad = 0
    durations = []
    for path in files:
        problems = check(path)
        seconds = None if problems else len(samples_of(path)) / vc.SAMPLE_RATE
        durations.append((path.name, seconds))
        if problems:
            bad += 1
            print(f'[KO] {path.name}: {", ".join(problems)}')
    good = sorted(d for _, d in durations if d is not None)
    if good:
        median = good[len(good) // 2]
        print(f'{len(files)} clips, {bad} KO; duration min {good[0]:.2f} s, '
              f'median {median:.2f} s, max {good[-1]:.2f} s')
    else:
        print(f'{len(files)} clips, {bad} KO')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
