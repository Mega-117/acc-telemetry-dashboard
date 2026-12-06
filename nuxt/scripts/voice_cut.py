"""
voice_cut.py  (user 28/11: spotter and every voice clip, cleaner audio)
=========================================================================
One way to make every pre-generated voice clip, instead of "synthesize the text and trim the
silence":

1. Carrier phrase. The clip's text is spoken inside a sentence ("Ok. <text>", "davanti ora c'è
   <text>.",
   "<text> dodici."), so its first word has a natural onset and a fragment that continues into
   another
   clip keeps a continuing intonation instead of a sentence-final fall.
2. Word timings. Kokoro (PyTorch KPipeline) returns the duration of every phoneme (`pred_dur`, 600
   samples = 25 ms each at 24 kHz); the phoneme string separates words with spaces, so the start and
   end
   of every word are known. The clip is cut from the start of its first word to the start of the
   word
   after it (keeps the natural pause before what follows) or, for a sentence end, to its last word's
   end
   plus a short natural tail.
3. Each cut is moved to the quietest 5 ms within +-30 ms (never inside a syllable), loudness is set
   to the
   same speech level for every clip (RMS of the voiced part, peak capped at -1 dBFS), 6 ms fade in
   and
   20 ms fade out remove clicks.

Pure functions (word spans, cut refinement, normalisation, WAV bytes) are separate from the
synthesis so
they are tested without Kokoro (test_voice_cut.py in the main repository).
"""

from __future__ import annotations

import io
import math
import wave
from dataclasses import dataclass

SAMPLE_RATE = 24000
SAMPLES_PER_FRAME = 600          # Kokoro: one pred_dur unit
# User 29/11 after the Monza race: the sentences sounded cut at the end and the voice too low.
# - level +4 dB (-20 -> -16 dBFS speech RMS, peak still capped at -1 dBFS);
# - a sentence end keeps the voice until it really dies away (RELEASE_*), not a fixed 90 ms after
#   Kokoro's word end (its durations end the word before the final vowel has decayed);
# - no audible fade: only 5 ms at the end against clicks, at a point that is already near silence.
TARGET_RMS_DBFS = -16.0          # speech level of every clip
PEAK_CAP_DBFS = -1.0
FADE_IN_S = 0.006
FADE_OUT_S = 0.005
# User 02/12: fragment ends sounded cut (190 of 2,376 Sara clips at full voice in their
# last 40 ms). Kokoro makes no pause between a fragment and the carrier word after it
# (measured: no punctuation helps), so the voice is still on where the fragment must end:
# it dies away over FRAGMENT_FADE_OUT_S instead of stopping in 5 ms. Every clip also gets
# EDGE_PAD_S of silence at both ends ("lo spazio di 8 ms all'inizio e alla fine").
FRAGMENT_FADE_OUT_S = 0.040
EDGE_PAD_S = 0.010
SEARCH_S = 0.030                 # cut moved to the quietest point within +-30 ms
WINDOW_S = 0.005
END_TAIL_S = 0.090               # minimum release after the last word of a sentence
RELEASE_MAX_S = 0.350            # a sentence end may keep up to this much after the word's end...
# ...until the voice falls this far under the loudest 10 ms of the clip
RELEASE_FLOOR_DB = -40.0
RELEASE_WINDOW_S = 0.010
# Iniziativa 29/11: Kokoro's word boundary sits after the real onset in connected speech:
# 526 of 2,179
# spotter clips lost their first syllable for Whisper ("centootto" -> "18",
# "il nove" -> silence). On 40
# failing clips, starting 40-80 ms earlier made 25-27 exact (8 before); 120 ms let the carrier in.
ONSET_LEAD_S = 0.060
MAX_GAP_S = 0.140               # pause kept before the next clip of a composed sentence


@dataclass(frozen=True)
class Word:
    text: str          # phonemes of the word, as Kokoro wrote them
    start: int         # sample index
    end: int           # sample index (exclusive)


def word_spans(phonemes: str, durations: list[int],
               samples_per_frame: float = SAMPLES_PER_FRAME) -> list[Word]:
    """Words and their sample spans from Kokoro's phoneme string and per-token durations.

    `durations` has one entry per phoneme character plus the start and end boundary tokens."""
    if len(durations) != len(phonemes) + 2:
        raise ValueError(
            f'durations ({len(durations)}) do not match phonemes ({len(phonemes)}) + 2')
    words: list[Word] = []
    t = durations[0]
    current, start = '', t

    def span(name, a, b):
        return Word(name, round(a * samples_per_frame), round(b * samples_per_frame))
    for char, d in zip(phonemes, durations[1:-1]):
        if char == ' ':
            if current:
                words.append(span(current, start, t))
            current = ''
            t += d
            start = t
            continue
        if not current:
            start = t
        current += char
        t += d
    if current:
        words.append(span(current, start, t))
    return words


def _energy(audio, start: int, length: int) -> float:
    chunk = audio[max(0, start):max(0, start) + length]
    if len(chunk) == 0:
        return 0.0
    return float(sum(float(x) * float(x) for x in chunk) / len(chunk))


def quietest_point(audio, around: int, search: int = round(SEARCH_S * SAMPLE_RATE),
                   window: int = round(WINDOW_S * SAMPLE_RATE), direction: int = 0) -> int:
    """The middle of the quietest `window` near `around` (stays in the audio). direction -1: only
    before `around` (a clip start never moves into its first word); +1: only after (an end never
    moves into its last word); 0: both sides."""
    best, best_energy = around, None
    lo = max(0, around - (search if direction <= 0 else 0) - window // 2)
    hi = min(len(audio) - window, around + (search if direction >= 0 else 0) - window // 2)
    step = max(1, window // 2)
    for position in range(lo, max(lo, hi) + 1, step):
        energy = _energy(audio, position, window)
        if best_energy is None or energy < best_energy:
            best, best_energy = position, energy
    return max(0, min(len(audio), best + window // 2))


def cut(audio, start: int, end: int, *, lo: int = 0, hi: int | None = None, refine: bool = True):
    """Samples [start, end) moved to nearby quiet points; never empty, never outside the audio,
    and never outside [lo, hi] (the end of the carrier word before, the start of the carrier word
    after)."""
    hi = len(audio) if hi is None else min(hi, len(audio))
    start = max(lo, 0, min(hi, start))
    end = max(start + 1, min(hi, end))
    if refine:
        start = max(lo, min(start, quietest_point(audio, start, direction=-1)))
        end = min(hi, max(end, quietest_point(audio, end, direction=+1)))
    return audio[start:max(start + 1, end)]


def release_end(audio, end: int, hi: int | None = None, start: int = 0) -> int:
    """Where a sentence really ends: the first 10 ms window after `end` whose level is
    RELEASE_FLOOR_DB under the loudest 10 ms of the clip's own words [start, end), searched up to
    RELEASE_MAX_S; never before `end` + END_TAIL_S, never past `hi`."""
    hi = len(audio) if hi is None else min(hi, len(audio))
    win = round(RELEASE_WINDOW_S * SAMPLE_RATE)
    starts = range(max(0, start), max(start + 1, end - win + 1), win)
    loud = max((_energy(audio, p, win) for p in starts), default=0.0)
    floor = loud * 10 ** (RELEASE_FLOOR_DB / 10)          # energy ratio
    minimum = min(hi, end + round(END_TAIL_S * SAMPLE_RATE))
    limit = min(hi, end + round(RELEASE_MAX_S * SAMPLE_RATE))
    position = end
    while position + win <= limit:
        if _energy(audio, position, win) <= floor:
            return max(minimum, position + win)
        position += win
    return max(minimum, limit)


def _db(value: float) -> float:
    return 20.0 * math.log10(max(value, 1e-9))


def speech_rms(audio, frame: int = round(0.02 * SAMPLE_RATE)) -> float:
    """RMS of the voiced frames only (above -45 dB of the loudest frame): pauses do not count."""
    frames = [audio[i:i + frame] for i in range(0, len(audio), frame)]
    levels = [math.sqrt(_energy(f, 0, len(f))) for f in frames if len(f)]
    if not levels:
        return 0.0
    floor = max(levels) * 10 ** (-45 / 20)
    voiced = [lv for lv in levels if lv > floor]
    return math.sqrt(sum(lv * lv for lv in voiced) / len(voiced)) if voiced else 0.0


LIMIT_KNEE = 0.7                 # soft limiter starts at 70 % of the cap
OPUS_HEADROOM_DB = 0.5           # Opus overshoots the peaks a little when decoding


def _soft_limit(x: float, cap: float) -> float:
    knee = cap * LIMIT_KNEE
    a = abs(x)
    if a <= knee:
        return x
    return math.copysign(knee + (cap - knee) * math.tanh((a - knee) / (cap - knee)), x)


def normalise(audio, target_rms_dbfs: float = TARGET_RMS_DBFS,
              peak_cap_dbfs: float = PEAK_CAP_DBFS - OPUS_HEADROOM_DB):
    """Same speech level for every clip. User 29/11: the few peaks above the cap are softly
    limited instead
    of lowering the whole clip (a plosive digit - "tre", "sei" of a lap time - came out 4 dB
    quieter than
    the rest of the time); the cap keeps room for Opus's decoding overshoot."""
    rms = speech_rms(audio)
    if rms <= 0:
        return list(audio)
    gain = 10 ** ((target_rms_dbfs - _db(rms)) / 20)
    cap = 10 ** (peak_cap_dbfs / 20)
    return [_soft_limit(float(x) * gain, cap) for x in audio]


def fade(audio, fade_in_s: float = FADE_IN_S, fade_out_s: float = FADE_OUT_S):
    out = [float(x) for x in audio]
    n_in = min(len(out), round(fade_in_s * SAMPLE_RATE))
    n_out = min(len(out), round(fade_out_s * SAMPLE_RATE))
    for i in range(n_in):
        out[i] *= i / n_in
    for i in range(n_out):
        out[len(out) - 1 - i] *= i / n_out
    return out


def wav_bytes(audio, sample_rate: int = SAMPLE_RATE) -> bytes:
    """16-bit mono PCM WAV (the composed lap times concatenate these bytes in the app)."""
    pcm = bytearray()
    for x in audio:
        v = int(round(max(-1.0, min(1.0, float(x))) * 32767))
        pcm += v.to_bytes(2, 'little', signed=True)
    buffer = io.BytesIO()
    with wave.open(buffer, 'wb') as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(sample_rate)
        out.writeframes(bytes(pcm))
    return buffer.getvalue()


def finish(audio, fade_out_s: float = FADE_OUT_S, pad_s: float = 0.0):
    """Fade then level: the cut a clip is stored as. Levelling last keeps every clip at the same
    speech level even when a fade takes a bite out of a short word (scaling keeps the faded ends at
    zero). pad_s: silence added at both ends after levelling."""
    out = normalise(fade(audio, fade_out_s=fade_out_s))
    pad = [0.0] * round(pad_s * SAMPLE_RATE)
    return pad + list(out) + pad


# ---------------------------------------------------------------- carrier phrases
def select_words(words: list[Word], lead: int, own: int) -> tuple[int, int, int | None]:
    """(start, end, next_start) of the clip's own words: after `lead` carrier words, `own` words."""
    if lead + own > len(words) or own <= 0:
        raise ValueError(f'carrier has {len(words)} words, clip needs {lead}+{own}')
    first, last = words[lead], words[lead + own - 1]
    following = words[lead + own].start if lead + own < len(words) else None
    return first.start, last.end, following


def clip_span(words: list[Word], lead: int, own: int, *, ends_sentence: bool,
              total: int) -> tuple[int, int, int, int]:
    """(start, end, lo, hi) of the cut. A sentence end keeps a short natural tail; a fragment keeps
    the pause (max 140 ms) up to the start of the word that follows it in the carrier. lo/hi: the
    carrier words around the clip, which a refined cut may never enter."""
    start, end, following = select_words(words, lead, own)
    # The cut may reach back into the carrier word before, up to its middle (never its first half).
    lo = (words[lead - 1].start + words[lead - 1].end) // 2 if lead > 0 else 0
    start = max(lo, start - round(ONSET_LEAD_S * SAMPLE_RATE))
    # User 02/12: Kokoro's boundary of the carrier word after the clip sits after its real
    # onset (as at the start, ONSET_LEAD_S): the cut at that boundary carried the 'd' of
    # "dodici" (the voice rose again in the last 10 ms of "sedici", "gara di"). The clip
    # ends that much earlier, never inside its own last word.
    hi = max(end, following - round(ONSET_LEAD_S * SAMPLE_RATE)) if following is not None else total
    if ends_sentence or following is None:
        # The release itself is measured on the audio (release_end) by the caller that has it.
        return start, min(hi, end + round(END_TAIL_S * SAMPLE_RATE)), lo, hi
    return start, min(hi, end + round(MAX_GAP_S * SAMPLE_RATE)), lo, hi


def carrier(text: str, english: bool, lead: str | None = None) -> tuple[str, str]:
    """(lead, tail) for a clip. A sentence (ends with . ! ?) follows "Ok." and keeps its final
    fall; a fragment that continues into another clip ("davanti ora c'è", "se rientri ora,",
    "aggiornamento pista:") is followed by a word, so it keeps a continuing intonation and its
    pause. `lead` overrides the default lead (e.g. the spotter's numbers, said after "davanti ora
    c'è")."""
    t = text.strip()
    default_lead = 'Okay.' if english else 'Ok.'
    if t and t[-1] in '.!?':
        return (lead if lead is not None else default_lead), ''
    if lead is not None:
        return lead, ''
    return default_lead, (' twelve.' if english else ' dodici.')


class CleanRuntime:
    """Drop-in for kokoro_tts_server.KokoroRuntime in the generators: synthesize(text, voice,
    speed) returns the carrier-cut, levelled, faded WAV. `leads` maps a clip-id prefix to its
    carrier lead."""

    def __init__(self, leads: dict[str, str] | None = None):
        self.synth = Synthesizer()
        self.leads = leads or {}
        self.fallbacks = 0

    def whole(self, text: str, voice: str, speed: float) -> bytes:
        """Owner 04/12: a whole sentence as Kokoro says it (as in the Voice Lab): its own start and
        end, only levelled like every clip and with the usual few-millisecond fades against
        clicks."""
        audio, _ = self.synth.words(text, voice, speed)
        return wav_bytes(fade(normalise(audio)))

    def synthesize(self, text: str, voice: str, speed: float, clip_id: str = '') -> bytes:
        from voice_language import is_english
        lead_override = next(
            (lead for prefix, lead in self.leads.items() if clip_id.startswith(prefix)), None)
        lead, tail = carrier(text, is_english(voice), lead_override)
        try:
            return self.synth.clip(text, voice, speed, lead=lead, tail=tail, pad_s=EDGE_PAD_S)
        except RuntimeError:
            # Word counts that do not line up (rare phonemizer splits): the text alone, still cut at
            # its own words, levelled and faded. Counted, so a generator can report it.
            self.fallbacks += 1
            audio, words = self.synth.words(text, voice, speed)
            start = words[0].start if words else 0
            last = words[-1].end if words else len(audio)
            end = release_end(audio, last, len(audio), start)
            # (Codex 02/12: the same edges as a carrier cut; a fragment still dies away)
            return wav_bytes(finish(cut(audio, start, end), pad_s=EDGE_PAD_S,
                                    fade_out_s=FRAGMENT_FADE_OUT_S if tail.strip() else FADE_OUT_S))


class Synthesizer:
    """Kokoro (PyTorch) with phonemes and durations. Lazily loaded: tests never import it."""

    def __init__(self):
        from kokoro_tts_server import KokoroLegacyRuntime
        self.runtime = KokoroLegacyRuntime()
        self.runtime.ensure_imports()

    def words(self, text: str, voice: str, speed: float):
        """(audio as floats, words) of `text`. Several Kokoro chunks are joined in order."""
        pipeline = self.runtime.get_pipeline(voice[0].lower())
        audio, words, offset = [], [], 0
        with self.runtime.torch.inference_mode():
            for result in pipeline(text, voice=voice, speed=speed):
                if result.output is None or result.output.pred_dur is None:
                    raise RuntimeError('Kokoro returned no durations')
                chunk = result.output.audio.detach().cpu().numpy().tolist()
                durations = result.output.pred_dur.detach().cpu().numpy().tolist()
                spf = len(chunk) / max(1, sum(durations))
                for w in word_spans(result.phonemes, durations, spf):
                    words.append(Word(w.text, w.start + offset, w.end + offset))
                audio.extend(chunk)
                offset += len(chunk)
        if not audio:
            raise RuntimeError('Kokoro did not return audio')
        return audio, words

    def count_words(self, text: str, voice: str) -> int:
        """How many phoneme words Kokoro makes of `text` (no audio): the carrier's lead length."""
        pipeline = self.runtime.get_pipeline(voice[0].lower())
        # Italian: (phonemes, None); English: (phonemes, tokens)
        phonemes, _tokens = pipeline.g2p(text)
        return len([w for w in str(phonemes or '').split(' ') if w])

    def clip(self, text: str, voice: str, speed: float, *, lead: str = '', tail: str = '',
             pad_s: float = 0.0) -> bytes:
        """The WAV of `text` spoken inside `lead text tail`, cut, levelled and faded."""
        lead_words = self.count_words(lead, voice) if lead.strip() else 0
        own_words = self.count_words(text, voice)
        carrier = ' '.join(part for part in (lead.strip(), text.strip()) if part)
        if tail.strip():
            # ", ventitré, punto quattro." follows the clip without a space before its comma
            carrier += tail.strip() if tail.strip()[0] in ',.;:' else ' ' + tail.strip()
        audio, words = self.words(carrier, voice, speed)
        # A tail's leading comma belongs to the clip's last word in the carrier: not a
        # word of its own.
        tail_words = self.count_words(tail.strip().lstrip(',.;: '), voice) if tail.strip() else 0
        if len(words) != lead_words + own_words + tail_words:
            raise RuntimeError(
                f'word count mismatch for {text!r}: {len(words)} words in {carrier!r}')
        ends_sentence = not tail.strip()
        start, end, lo, hi = clip_span(words, lead_words, own_words,
                                       ends_sentence=ends_sentence, total=len(audio))
        # User 02/12: a fragment, too, keeps its voice until it dies away (within the pause
        # before the next carrier word), never a fixed point inside the last syllable.
        last_end = words[lead_words + own_words - 1].end
        end = release_end(audio, last_end, hi, start)
        if not ends_sentence:
            # Codex 02/12: a fragment keeps at most the old 140 ms after its word
            gap_end = last_end + round(MAX_GAP_S * SAMPLE_RATE)
            end = min(end, max(last_end + 1, min(hi, gap_end)))
        fade = FADE_OUT_S if ends_sentence else FRAGMENT_FADE_OUT_S
        return wav_bytes(finish(cut(audio, start, end, lo=lo, hi=hi),
                                fade_out_s=fade, pad_s=pad_s))
