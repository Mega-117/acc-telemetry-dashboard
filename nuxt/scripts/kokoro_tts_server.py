from __future__ import annotations

import argparse
import io
import json
import os
import sys
import tempfile
import threading
import time
import traceback
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse


ROOT = Path(
    os.environ.get("ACC_KOKORO_ROOT", Path(__file__).resolve().parents[1])
).resolve()
WORKSPACE_ROOT = ROOT.parent
VOICE_DIR = Path(
    os.environ.get(
        "ACC_KOKORO_VOICE_DIR",
        ROOT / "node_modules" / "kokoro-js" / "voices",
    )
).resolve()
LOCAL_MODEL_DIR = Path(
    os.environ.get(
        "ACC_KOKORO_MODEL_DIR",
        WORKSPACE_ROOT / "vendor" / "kokoro" / "Kokoro-82M",
    )
).resolve()
ONNX_MODEL_PATH = Path(
    os.environ.get("ACC_KOKORO_ONNX_MODEL", ROOT / "model" / "kokoro-v1.0.onnx")
).resolve()
ONNX_VOICES_PATH = Path(
    os.environ.get("ACC_KOKORO_ONNX_VOICES", ROOT / "model" / "voices-v1.0.bin")
).resolve()
ENGINE = os.environ.get(
    "ACC_KOKORO_ENGINE",
    "onnx" if ONNX_MODEL_PATH.exists() and ONNX_VOICES_PATH.exists() else "legacy",
).strip().lower()
DEFAULT_REPO_ID = "hexgrad/Kokoro-82M"
SAMPLE_RATE = 24_000
WARMUP_TEXT = "prova."

LANGUAGE_BY_PREFIX = {
    "a": ("en-US", "American English"),
    "b": ("en-GB", "British English"),
    "e": ("es-ES", "Spanish"),
    "f": ("fr-FR", "French"),
    "h": ("hi-IN", "Hindi"),
    "i": ("it-IT", "Italian"),
    "j": ("ja-JP", "Japanese"),
    "p": ("pt-BR", "Portuguese"),
    "z": ("zh-CN", "Mandarin Chinese"),
}

ONNX_LANGUAGE_BY_PREFIX = {
    "a": "en-us",
    "b": "en-gb",
    "e": "es",
    "f": "fr-fr",
    "h": "hi",
    "i": "it",
    "j": "ja",
    "p": "pt-br",
    "z": "zh",
}

VOICE_LABELS = {
    "af_heart": "Heart",
    "af_alloy": "Alloy",
    "af_aoede": "Aoede",
    "af_bella": "Bella",
    "af_jessica": "Jessica",
    "af_kore": "Kore",
    "af_nicole": "Nicole",
    "af_nova": "Nova",
    "af_river": "River",
    "af_sarah": "Sarah",
    "af_sky": "Sky",
    "am_adam": "Adam",
    "am_echo": "Echo",
    "am_eric": "Eric",
    "am_fenrir": "Fenrir",
    "am_liam": "Liam",
    "am_michael": "Michael",
    "am_onyx": "Onyx",
    "am_puck": "Puck",
    "am_santa": "Santa",
    "bf_alice": "Alice",
    "bf_emma": "Emma",
    "bf_isabella": "Isabella",
    "bf_lily": "Lily",
    "bm_daniel": "Daniel",
    "bm_fable": "Fable",
    "bm_george": "George",
    "bm_lewis": "Lewis",
    "ef_dora": "Dora",
    "em_alex": "Alex",
    "em_santa": "Santa",
    "ff_siwis": "Siwis",
    "hf_alpha": "Alpha",
    "hf_beta": "Beta",
    "hm_omega": "Omega",
    "hm_psi": "Psi",
    "if_sara": "Sara",
    "im_nicola": "Nicola",
    "jf_alpha": "Alpha",
    "jf_gongitsune": "Gongitsune",
    "jf_nezumi": "Nezumi",
    "jf_tebukuro": "Tebukuro",
    "jm_kumo": "Kumo",
    "pf_dora": "Dora",
    "pm_alex": "Alex",
    "pm_santa": "Santa",
    "zf_xiaobei": "Xiaobei",
    "zf_xiaoni": "Xiaoni",
    "zf_xiaoxiao": "Xiaoxiao",
    "zf_xiaoyi": "Xiaoyi",
    "zm_yunjian": "Yunjian",
    "zm_yunxi": "Yunxi",
    "zm_yunxia": "Yunxia",
    "zm_yunyang": "Yunyang",
}

READINESS_LOCK = threading.Lock()
READINESS = {
    "state": "warming",
    "message": "Kokoro warmup in corso.",
    "error": "",
    "startedAt": None,
    "readyAt": None,
}


def configure_temp_dir() -> None:
    temp_dir = Path(os.environ.get("ACC_KOKORO_TEMP_DIR", WORKSPACE_ROOT / ".codex-tmp")).resolve()
    temp_dir.mkdir(exist_ok=True)
    os.environ.setdefault("TMP", str(temp_dir))
    os.environ.setdefault("TEMP", str(temp_dir))
    tempfile.tempdir = str(temp_dir)


def find_cached_model_dir() -> Path | None:
    if (
        (LOCAL_MODEL_DIR / "config.json").exists()
        and (LOCAL_MODEL_DIR / "kokoro-v1_0.pth").exists()
    ):
        return LOCAL_MODEL_DIR

    cache_root = (
        Path.home()
        / ".cache"
        / "huggingface"
        / "hub"
        / "models--hexgrad--Kokoro-82M"
        / "snapshots"
    )
    if not cache_root.exists():
        return None

    for candidate in sorted(cache_root.iterdir(), reverse=True):
        if (candidate / "config.json").exists() and (candidate / "kokoro-v1_0.pth").exists():
            return candidate
    return None


class KokoroOnnxRuntime:
    def __init__(self) -> None:
        self.model = None
        self.np = None
        self.Kokoro = None

    def ensure_imports(self) -> None:
        if self.Kokoro is not None:
            return

        import numpy as np
        from kokoro_onnx import Kokoro

        self.np = np
        self.Kokoro = Kokoro

    def get_model(self):
        if self.model is not None:
            return self.model

        self.ensure_imports()
        if not ONNX_MODEL_PATH.exists():
            raise RuntimeError(f"Kokoro ONNX model not found: {ONNX_MODEL_PATH}")
        if not ONNX_VOICES_PATH.exists():
            raise RuntimeError(f"Kokoro ONNX voices not found: {ONNX_VOICES_PATH}")

        # Iniziativa 29/11 (Codex): the spotter now asks for whole sentences while ACC runs;
        # ONNX's default
        # uses every core and could steal frames from the game. A small fixed pool:
        # ~0.5 s per sentence on
        # an i7 with 2 threads; ACC_KOKORO_THREADS overrides it.
        import onnxruntime as rt
        options = rt.SessionOptions()
        options.intra_op_num_threads = max(1, int(os.environ.get("ACC_KOKORO_THREADS", "2")))
        options.inter_op_num_threads = 1
        session = rt.InferenceSession(str(ONNX_MODEL_PATH), sess_options=options,
                                      providers=["CPUExecutionProvider"])
        self.model = self.Kokoro.from_session(session, str(ONNX_VOICES_PATH))
        return self.model

    def synthesize(self, text: str, voice: str, speed: float) -> bytes:
        lang_code = ONNX_LANGUAGE_BY_PREFIX.get(voice[0].lower(), "en-us")
        audio, sample_rate = self.get_model().create(text, voice=voice, speed=speed, lang=lang_code)
        audio_array = self.np.asarray(audio, dtype=self.np.float32)
        if audio_array.size == 0:
            raise RuntimeError("Kokoro did not return audio.")
        return to_wav(audio_array, int(sample_rate or SAMPLE_RATE))


class KokoroLegacyRuntime:
    def __init__(self) -> None:
        self.model = None
        self.pipelines = {}
        self.torch = None
        self.np = None
        self.KModel = None
        self.KPipeline = None

    def ensure_imports(self) -> None:
        if self.torch is not None:
            return

        import numpy as np
        import torch
        from kokoro import KModel, KPipeline

        self.np = np
        self.torch = torch
        self.KModel = KModel
        self.KPipeline = KPipeline

    def make_pipeline_class(self):
        self.ensure_imports()
        runtime = self

        class LocalVoicePipeline(runtime.KPipeline):
            def load_single_voice(self, voice: str):
                if voice in self.voices:
                    return self.voices[voice]

                voice_path = VOICE_DIR / f"{voice}.bin"
                if not voice_path.exists():
                    raise FileNotFoundError(f"Voice file not found: {voice_path}")

                values = runtime.np.fromfile(voice_path, dtype=runtime.np.float32)
                if values.size != 510 * 256:
                    raise ValueError(f"Unexpected voice pack shape for {voice}: {values.size}")

                pack = runtime.torch.from_numpy(values.reshape(510, 1, 256))
                self.voices[voice] = pack
                return pack

        return LocalVoicePipeline

    def get_model(self):
        if self.model is not None:
            return self.model

        self.ensure_imports()
        model_dir = find_cached_model_dir()
        if model_dir is None:
            raise RuntimeError(
                "Kokoro model not found locally. Put config.json and kokoro-v1_0.pth in "
                f"{LOCAL_MODEL_DIR} or warm the Hugging Face cache once."
            )

        self.model = self.KModel(
            repo_id=DEFAULT_REPO_ID,
            config=str(model_dir / "config.json"),
            model=str(model_dir / "kokoro-v1_0.pth"),
        ).to("cpu").eval()
        return self.model

    def get_pipeline(self, lang_code: str):
        if lang_code not in self.pipelines:
            pipeline_class = self.make_pipeline_class()
            self.pipelines[lang_code] = pipeline_class(
                lang_code=lang_code,
                repo_id=DEFAULT_REPO_ID,
                model=self.get_model(),
                device="cpu",
            )
        return self.pipelines[lang_code]

    def synthesize(self, text: str, voice: str, speed: float) -> bytes:
        lang_code = voice[0].lower()
        pipeline = self.get_pipeline(lang_code)
        chunks = []

        with self.torch.inference_mode():
            for result in pipeline(text, voice=voice, speed=speed):
                if result.output is not None:
                    chunks.append(result.output.audio.detach().cpu().numpy())

        if not chunks:
            raise RuntimeError("Kokoro did not return audio.")

        audio = self.np.concatenate(chunks).astype(self.np.float32)
        return to_wav(audio)


class KokoroRuntime:
    def __init__(self) -> None:
        self.engine = ENGINE
        self.runtime = KokoroOnnxRuntime() if self.engine == "onnx" else KokoroLegacyRuntime()

    def synthesize(self, text: str, voice: str, speed: float) -> bytes:
        return self.runtime.synthesize(text, voice, speed)


def to_wav(audio, sample_rate: int = SAMPLE_RATE) -> bytes:
    import numpy as np

    pcm = np.clip(audio, -1.0, 1.0)
    pcm = (pcm * 32767).astype(np.int16)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(pcm.tobytes())
    return buffer.getvalue()


def voice_is_available(voice: str) -> bool:
    if ENGINE == "onnx":
        return (
            voice in VOICE_LABELS
            and ONNX_MODEL_PATH.exists()
            and ONNX_VOICES_PATH.exists()
        )
    return (VOICE_DIR / f"{voice}.bin").exists()


def list_voices() -> list[dict[str, str]]:
    voices = []
    voice_ids = (
        sorted(VOICE_LABELS)
        if ENGINE == "onnx"
        else [path.stem for path in sorted(VOICE_DIR.glob("*.bin"))]
    )
    for voice_id in voice_ids:
        lang, language_name = LANGUAGE_BY_PREFIX.get(voice_id[0], ("unknown", "Unknown"))
        gender = "Female" if len(voice_id) > 1 and voice_id[1] == "f" else "Male"
        label = VOICE_LABELS.get(voice_id, voice_id)
        voices.append({
            "id": voice_id,
            "name": f"Kokoro {label}",
            "engine": "Kokoro TTS",
            "lang": lang,
            "language": lang,
            "gender": gender,
            "quality": "neural offline",
            "description": f"{language_name}, {gender.lower()}, voice pack locale",
        })
    return voices


RUNTIME = KokoroRuntime()


def set_readiness(state: str, message: str, error: str = "") -> None:
    with READINESS_LOCK:
        READINESS["state"] = state
        READINESS["message"] = message
        READINESS["error"] = error
        if READINESS["startedAt"] is None:
            READINESS["startedAt"] = time.time()
        if state == "ready":
            READINESS["readyAt"] = time.time()


def readiness_payload() -> dict:
    with READINESS_LOCK:
        payload = dict(READINESS)
    if payload.get("startedAt"):
        payload["elapsedSeconds"] = round(time.time() - float(payload["startedAt"]), 1)
    return payload


def warmup_runtime() -> None:
    set_readiness("warming", "Carico modello Kokoro e verifico una sintesi reale.")
    try:
        RUNTIME.synthesize(WARMUP_TEXT, "if_sara", 1.0)
    except Exception as exc:
        traceback.print_exc()
        set_readiness("error", "Warmup Kokoro fallito.", str(exc))
        return
    set_readiness("ready", "Kokoro pronto: sintesi verificata.")


class KokoroHandler(BaseHTTPRequestHandler):
    def end_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        try:
            if parsed.path == "/health":
                self.write_json({
                    "ok": True,
                    "engine": "kokoro",
                    "runtime": ENGINE,
                    "protocolVersion": 1,
                    "serviceIdentity": os.environ.get("ACC_KOKORO_SERVICE_ID"),
                    "isolated": bool(sys.flags.isolated and sys.flags.no_user_site),
                    "readiness": readiness_payload(),
                })
            elif parsed.path == "/ready":
                readiness = readiness_payload()
                state = readiness.get("state")
                status = 200 if state == "ready" else 500 if state == "error" else 503
                self.write_json({
                    "ok": state == "ready",
                    "engine": "kokoro",
                    "runtime": ENGINE,
                    "readiness": readiness,
                    "voices": list_voices() if state == "ready" else [],
                }, status=status)
            elif parsed.path == "/voices":
                self.write_json({"engine": "kokoro", "runtime": ENGINE, "voices": list_voices()})
            elif parsed.path == "/speak":
                self.handle_speak(parsed.query)
            else:
                self.write_json({"error": "Not found"}, status=404)
        except Exception as exc:
            traceback.print_exc()
            self.write_json({"error": str(exc)}, status=500)

    def handle_speak(self, query: str) -> None:
        params = parse_qs(query)
        text = params.get("text", [""])[0].strip()
        voice = params.get("voice", ["if_sara"])[0].strip()
        speed = float(params.get("speed", ["1.0"])[0])

        if not text:
            self.write_json({"error": "Missing text"}, status=400)
            return
        if not voice_is_available(voice):
            self.write_json({"error": f"Unknown voice: {voice}"}, status=404)
            return
        if speed < 0.5 or speed > 2:
            self.write_json({"error": "Speed must be between 0.5 and 2"}, status=400)
            return

        wav_bytes = RUNTIME.synthesize(text[:600], voice, speed)
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(wav_bytes)))
        self.end_headers()
        self.wfile.write(wav_bytes)

    def write_json(self, payload: dict, status: int = 200) -> None:
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, format: str, *args) -> None:
        return


def main() -> None:
    configure_temp_dir()
    parser = argparse.ArgumentParser(description="Local Kokoro TTS server for the Nuxt voice lab.")
    parser.add_argument("--host", default="localhost")
    parser.add_argument("--port", default=5111, type=int)
    args = parser.parse_args()

    if ENGINE == "onnx":
        if not ONNX_MODEL_PATH.exists():
            raise RuntimeError(f"Kokoro ONNX model not found: {ONNX_MODEL_PATH}")
        if not ONNX_VOICES_PATH.exists():
            raise RuntimeError(f"Kokoro ONNX voices not found: {ONNX_VOICES_PATH}")
    elif not VOICE_DIR.exists():
        raise RuntimeError(f"Kokoro voice directory not found: {VOICE_DIR}")

    # Niente istanze duplicate sulla stessa porta (PIP-138): su Windows
    # SO_REUSEADDR lascerebbe convivere piu' server su :5111 e le richieste
    # verrebbero instradate a caso -> il voice lab flappa online/offline. Con
    # reuse disattivato, una seconda istanza fallisce il bind ed esce subito:
    # resta un solo server sano.
    ThreadingHTTPServer.allow_reuse_address = False
    try:
        server = ThreadingHTTPServer((args.host, args.port), KokoroHandler)
    except OSError as exc:
        print(f"Kokoro: porta {args.port} gia' in uso (un'altra istanza e' attiva). Esco. [{exc}]")
        return

    print(f"Kokoro TTS server listening on http://{args.host}:{args.port}")
    print(f"Runtime: {ENGINE}")
    print(f"Voices: {len(list_voices())}")
    threading.Thread(target=warmup_runtime, daemon=True).start()
    server.serve_forever()


if __name__ == "__main__":
    main()
