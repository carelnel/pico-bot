"""Pico-Bot speech service: Whisper turns speech into text, Piper turns text into speech.

Runs next to the Pico-Bot portal (which is the only thing that talks to it) and keeps its models in
SPEECH_DATA_DIR. Models are downloaded the first time they are used:
  - Whisper models from Hugging Face (through faster-whisper), 75 MB (tiny) to 3 GB (large-v3)
  - Piper voices from Hugging Face (rhasspy/piper-voices), 20-110 MB each

Start: uvicorn server:app --host 127.0.0.1 --port 8096
"""
import io
import json
import logging
import os
import threading
import time
import wave
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel

try:
    from piper_tts import PiperVoice, SynthesisConfig
    from piper_tts.download_voices import download_voice, get_voices
except ImportError:  # piper-tts before 1.9 called its package "piper"
    from piper import PiperVoice, SynthesisConfig
    from piper.download_voices import download_voice, get_voices

log = logging.getLogger("pico-bot-speech")
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")

DATA = Path(os.environ.get("SPEECH_DATA_DIR", Path(__file__).parent / ".models"))
WHISPER_DIR = DATA / "whisper"
VOICES_DIR = DATA / "piper"
WHISPER_DIR.mkdir(parents=True, exist_ok=True)
VOICES_DIR.mkdir(parents=True, exist_ok=True)
THREADS = int(os.environ.get("SPEECH_THREADS", "0")) or max(1, (os.cpu_count() or 2))

app = FastAPI(title="Pico-Bot speech")

_whisper = {}
_whisper_lock = threading.Lock()
_voices = {}
_voices_lock = threading.Lock()
_catalog = {"at": 0.0, "voices": None}


# --- Whisper -----------------------------------------------------------------------------------

def whisper(name: str):
    with _whisper_lock:
        if name not in _whisper:
            from faster_whisper import WhisperModel

            log.info("Loading Whisper model %s (downloads the first time)", name)
            # One model in memory at a time: a container rarely has room for two.
            _whisper.clear()
            _whisper[name] = WhisperModel(name, device="cpu", compute_type="int8", download_root=str(WHISPER_DIR), cpu_threads=THREADS)
        return _whisper[name]


@app.post("/stt")
async def stt(request: Request, model: str = Query("base"), language: str = Query("en")):
    audio = await request.body()
    if not audio:
        raise HTTPException(400, "No audio arrived.")
    started = time.time()
    try:
        segments, info = whisper(model).transcribe(
            io.BytesIO(audio),
            language=None if language in ("", "auto") else language,
            beam_size=1,
            vad_filter=True,
            condition_on_previous_text=False,
        )
        text = " ".join(s.text.strip() for s in segments).strip()
    except Exception as error:  # a broken or unknown model, an audio format Whisper can't read
        log.exception("Transcription failed")
        raise HTTPException(500, f"Whisper couldn't transcribe that: {error}")
    return {"text": text, "language": info.language, "seconds": round(time.time() - started, 2)}


@app.post("/stt/preload")
def stt_preload(model: str = Query("base")):
    started = time.time()
    try:
        whisper(model)
    except Exception as error:
        raise HTTPException(500, f"Couldn't load Whisper model {model}: {error}")
    return {"model": model, "seconds": round(time.time() - started, 1)}


# --- Piper -------------------------------------------------------------------------------------

def installed_voices():
    return sorted(p.name[: -len(".onnx")] for p in VOICES_DIR.glob("*.onnx") if Path(str(p) + ".json").exists())


def voice(key: str):
    with _voices_lock:
        if key not in _voices:
            model = VOICES_DIR / f"{key}.onnx"
            if not model.exists():
                log.info("Downloading Piper voice %s", key)
                key_now = download_voice(key, VOICES_DIR)
                model = VOICES_DIR / f"{key_now}.onnx"
            _voices[key] = PiperVoice.load(model)
        return _voices[key]


def catalog():
    """Piper's voice list (voices.json), kept for a day; offline, just the installed voices."""
    if _catalog["voices"] is None or time.time() - _catalog["at"] > 86400:
        cache = DATA / "voices.json"
        try:
            voices = get_voices()
            cache.write_text(json.dumps(voices))
        except Exception:
            voices = json.loads(cache.read_text()) if cache.exists() else {}
        _catalog.update(at=time.time(), voices=voices)
    return _catalog["voices"]


@app.get("/tts/voices")
def tts_voices():
    installed = set(installed_voices())
    out = []
    for key, v in (catalog() or {}).items():
        lang = v.get("language", {})
        size = sum(f.get("size_bytes", 0) for name, f in v.get("files", {}).items() if name.endswith(".onnx"))
        out.append({
            "key": key,
            "name": v.get("name", key),
            "quality": v.get("quality"),
            "language": lang.get("code"),
            "languageName": lang.get("name_english"),
            "region": lang.get("country_english"),
            "speakers": v.get("num_speakers", 1),
            "speakerNames": sorted(v.get("speaker_id_map", {}), key=lambda s: v["speaker_id_map"][s]) if v.get("speaker_id_map") else [],
            "sizeMb": round(size / 1e6),
            "installed": key in installed,
        })
    for key in installed - {v["key"] for v in out}:
        out.append({"key": key, "name": key, "installed": True, "speakers": 1, "speakerNames": []})
    out.sort(key=lambda v: (v.get("languageName") or "", v.get("region") or "", v["name"]))
    return {"voices": out, "installed": sorted(installed)}


@app.post("/tts/voices/{key}")
def tts_download(key: str):
    started = time.time()
    try:
        voice(key)
    except Exception as error:
        raise HTTPException(500, f"Couldn't get voice {key}: {error}")
    return {"key": key, "seconds": round(time.time() - started, 1)}


class SayRequest(BaseModel):
    text: str
    voice: str = "en_US-lessac-medium"
    speaker: int = 0
    length_scale: float = 1.0
    sample_rate: int | None = None


def resample(samples: np.ndarray, rate: int, target: int) -> np.ndarray:
    if not target or target == rate:
        return samples
    n = int(len(samples) * target / rate)
    x = np.linspace(0, len(samples) - 1, n)
    return np.interp(x, np.arange(len(samples)), samples.astype(np.float32)).astype(np.int16)


@app.post("/tts")
def tts(req: SayRequest):
    text = req.text.strip()
    if not text:
        raise HTTPException(400, "Nothing to say.")
    try:
        v = voice(req.voice)
    except Exception as error:
        raise HTTPException(500, f"Couldn't load voice {req.voice}: {error}")
    speaker = req.speaker if v.config.num_speakers > 1 and req.speaker < v.config.num_speakers else None
    config = SynthesisConfig(speaker_id=speaker, length_scale=req.length_scale)
    chunks = [c.audio_int16_array for c in v.synthesize(text, syn_config=config)]
    samples = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.int16)
    rate = v.config.sample_rate
    samples = resample(samples, rate, req.sample_rate or rate)
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(req.sample_rate or rate)
        w.writeframes(samples.astype("<i2").tobytes())
    return Response(out.getvalue(), media_type="audio/wav")


@app.get("/health")
def health():
    return {
        "ok": True,
        "whisperLoaded": list(_whisper),
        "voicesInstalled": installed_voices(),
        "dataDir": str(DATA),
        "threads": THREADS,
    }


if __name__ == "__main__":
    # `python server.py --preload base en_US-lessac-medium` downloads models ahead of time (the installer does this).
    import sys

    if len(sys.argv) > 1 and sys.argv[1] == "--preload":
        for name in sys.argv[2:]:
            if "-" in name and "_" in name:
                voice(name)
                print(f"Piper voice {name} ready")
            else:
                whisper(name)
                print(f"Whisper model {name} ready")
    else:
        import uvicorn

        uvicorn.run(app, host=os.environ.get("SPEECH_HOST", "127.0.0.1"), port=int(os.environ.get("SPEECH_PORT", "8096")))
