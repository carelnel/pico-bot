"""Pico-Bot speech service: Whisper turns speech into text, Piper turns text into speech.

Runs next to the Pico-Bot portal (which is the only thing that talks to it) and keeps its models in
SPEECH_DATA_DIR. Models are downloaded the first time they are used:
  - Whisper models from Hugging Face (through faster-whisper), 75 MB (tiny) to 3 GB (large-v3)
  - Piper voices from Hugging Face (rhasspy/piper-voices), 20-110 MB each; your own Piper voices
    (a .onnx file and its .onnx.json) can be uploaded or fetched from a link
  - openWakeWord models from GitHub (dscripka/openWakeWord releases), a few MB

Start: uvicorn server:app --host 127.0.0.1 --port 8096
"""
import io
import ipaddress
import json
import logging
import os
import re
import socket
import threading
import time
import wave
from collections import OrderedDict
from math import gcd
from pathlib import Path
from urllib.parse import urlparse

import numpy as np
from fastapi import FastAPI, HTTPException, Query, Request, WebSocket
from fastapi.responses import Response
from pydantic import BaseModel, Field

import effects as fx
import library as voice_library
import pronounce

try:
    from piper_tts import PiperVoice, SynthesisConfig
    from piper_tts.download_voices import download_voice
except ImportError:  # piper-tts before 1.9 called its package "piper"
    from piper import PiperVoice, SynthesisConfig
    from piper.download_voices import download_voice

log = logging.getLogger("pico-bot-speech")
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")

DATA = Path(os.environ.get("SPEECH_DATA_DIR", Path(__file__).parent / ".models"))
WHISPER_DIR = DATA / "whisper"
VOICES_DIR = DATA / "piper"
WHISPER_DIR.mkdir(parents=True, exist_ok=True)
VOICES_DIR.mkdir(parents=True, exist_ok=True)
THREADS = int(os.environ.get("SPEECH_THREADS", "0")) or max(1, (os.cpu_count() or 2))

app = FastAPI(title="Pico-Bot speech")
WAKE_DIR = DATA / "wakeword"

_whisper = {}
_whisper_lock = threading.Lock()
_voices = {}
_voices_lock = threading.Lock()
_catalog = {"at": 0.0, "voices": None}


# --- Whisper -----------------------------------------------------------------------------------

MODEL_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")


def whisper(name: str):
    # A model is one of Whisper's sizes by name: never a path on this machine or somebody's repository.
    if not MODEL_NAME.match(name or ""):
        raise HTTPException(400, "That isn't a Whisper model name.")
    with _whisper_lock:
        if name not in _whisper:
            from faster_whisper import WhisperModel

            log.info("Loading Whisper model %s (downloads the first time)", name)
            # One model in memory at a time: a container rarely has room for two.
            _whisper.clear()
            _whisper[name] = WhisperModel(name, device="cpu", compute_type="int8", download_root=str(WHISPER_DIR), cpu_threads=THREADS)
        return _whisper[name]


# Things Whisper writes when it is given silence or noise: lines it learned from video subtitles.
# A recording that is only one of these was nobody talking.
NOT_SPEECH = {
    "thanks for watching", "thank you for watching", "thanks for watching!", "please subscribe", "subscribe",
    "subtitles by the amara.org community", ".", "[music]", "(music)", "[applause]", "(applause)",
    "[silence]", "(silence)", "[blank_audio]", "blank_audio",
}
# Whisper's guesses for noise that are also things people say to a robot ("music" plays music,
# "silence" stops it): dropped only when Whisper itself doubted there was speech.
MAYBE_NOT_SPEECH = {"you", "music", "applause", "silence", "so", "the", "thank you", "thanks", "i", "okay", "bye"}

# How Whisper is asked, the same wherever a recording comes from (talk button, wake word, portal).
# Measured on real recordings (docs/speech-measurements.md): weighing five readings of a sentence
# instead of one, and not asking for timestamps, gets more words right in the same time.
WHISPER_OPTIONS = dict(beam_size=5, without_timestamps=True, condition_on_previous_text=False)


def loud_enough(samples: np.ndarray) -> np.ndarray:
    """A faint recording (a soft voice, somebody across the room, a microphone set low) brought up
    to the level Whisper is used to. Left alone, Whisper hears nothing at all in some of them."""
    peak = float(np.abs(samples).max()) if len(samples) else 0.0
    if 0.002 < peak < 0.25:
        return samples * min(0.5 / peak, 30.0)
    return samples


def heard_text(segments) -> str:
    """The words of a recording, without the parts Whisper itself thinks were not speech."""
    kept = [s for s in segments if getattr(s, "no_speech_prob", 0.0) < 0.6]
    text = " ".join(t for t in (s.text.strip() for s in kept) if t).strip()
    bare = text.lower().strip(" .!?,")
    if bare in NOT_SPEECH or text.lower() in NOT_SPEECH:
        return ""
    if bare in MAYBE_NOT_SPEECH and max((getattr(s, "no_speech_prob", 0.0) for s in kept), default=0.0) >= 0.3:
        return ""
    return text


def resample(samples: np.ndarray, rate: int, target: int) -> np.ndarray:
    """The same sound at another sample rate. Going down (Piper's 22 kHz to the robot's 16 kHz), what
    the lower rate cannot carry is filtered out first: left in, it comes back as a harsh edge on
    every "s"."""
    if not target or target == rate or not len(samples):
        return samples
    try:
        from scipy.signal import resample_poly

        g = gcd(int(rate), int(target))
        out = resample_poly(samples.astype(np.float32), int(target) // g, int(rate) // g)
    except ImportError:  # no scipy: straight lines between the samples
        n = int(len(samples) * target / rate)
        out = np.interp(np.linspace(0, len(samples) - 1, n), np.arange(len(samples)), samples.astype(np.float32))
    if samples.dtype == np.int16:
        return np.clip(np.rint(out), -32768, 32767).astype(np.int16)
    return out.astype(np.float32)


def wav_samples(audio: bytes):
    """A plain WAV recording (what robots and the portal send) as 16 kHz samples between -1 and 1,
    read right here. None for anything else, which is left to Whisper's own decoder (ffmpeg)."""
    if audio[:4] != b"RIFF" or audio[8:12] != b"WAVE":
        return None
    try:
        with wave.open(io.BytesIO(audio)) as w:
            if w.getsampwidth() != 2 or w.getcomptype() != "NONE" or not 4000 <= w.getframerate() <= 96000:
                return None
            rate, channels = w.getframerate(), w.getnchannels()
            pcm = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2")
    except (wave.Error, EOFError, ValueError):
        return None
    if channels > 1:
        pcm = pcm[: len(pcm) - len(pcm) % channels].reshape(-1, channels).mean(axis=1)
    return resample(pcm.astype(np.float32) / 32768.0, rate, 16000)


def recognise(audio, model: str, language: str, hotwords: str | None = None, trim: bool = True):
    """Whisper on a recording: 16 kHz samples, or a file's bytes. Returns the words and the language.
    `trim` drops the stretches without a voice first (a robot's recording is mostly room)."""
    # The English-only models know no other language, whatever the setting says.
    if model.endswith(".en"):
        language = "en"
    options = dict(language=None if language in ("", "auto") else language, vad_filter=trim, **WHISPER_OPTIONS)
    if isinstance(audio, np.ndarray):
        audio = loud_enough(audio)
    source = audio if isinstance(audio, np.ndarray) else io.BytesIO(audio)
    try:
        segments, info = whisper(model).transcribe(source, hotwords=(hotwords or "").strip() or None, **options)
        segments = list(segments)
    except TypeError:  # faster-whisper without hotwords
        source = audio if isinstance(audio, np.ndarray) else io.BytesIO(audio)
        segments, info = whisper(model).transcribe(source, **options)
        segments = list(segments)
    return heard_text(segments), info.language


@app.post("/stt")
async def stt(request: Request, model: str = Query("base"), language: str = Query("en"), hotwords: str = Query("")):
    """`hotwords` are names worth listening for (the robot's, the owner's, the personalities'):
    Whisper then spells them right more often."""
    audio = await request.body()
    if not audio:
        raise HTTPException(400, "No audio arrived.")
    started = time.time()
    samples = wav_samples(audio)
    try:
        text, spoken = recognise(audio if samples is None else samples, model, language, hotwords)
    except HTTPException:
        raise
    except Exception as error:  # a broken or unknown model, an audio format Whisper can't read
        log.exception("Transcription failed")
        raise HTTPException(500, f"Whisper couldn't transcribe that: {error}")
    return {"text": text, "language": spoken, "seconds": round(time.time() - started, 2)}


@app.post("/stt/preload")
def stt_preload(model: str = Query("base")):
    started = time.time()
    try:
        whisper(model)
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(500, f"Couldn't load Whisper model {model}: {error}")
    return {"model": model, "seconds": round(time.time() - started, 1)}


# --- Piper -------------------------------------------------------------------------------------

def installed_voices():
    return sorted(p.name[: -len(".onnx")] for p in VOICES_DIR.glob("*.onnx") if Path(str(p) + ".json").exists())


VOICE_KEY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_+\-.]{0,79}$")


def voice(key: str):
    # The name becomes a file name in the voices folder, so it may not climb out of it.
    if not VOICE_KEY.match(key or "") or ".." in key:
        raise HTTPException(400, "That isn't a voice name.")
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
    if _catalog["voices"] is None or time.time() > _catalog["at"]:
        cache = DATA / "voices.json"
        try:
            voices = voice_library.hf_json(f"/{voice_library.OFFICIAL}/resolve/main/voices.json", 20_000_000)
            if not isinstance(voices, dict) or not voices:
                raise ValueError("empty")
            cache.write_text(json.dumps(voices))
            again = 86400
        except Exception:
            try:
                voices = json.loads(cache.read_text())
            except Exception:
                voices = {}
            again = 300  # offline just now: the list on the disk will do, and it is asked for again soon
        _catalog.update(at=time.time() + again, voices=voices)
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
        out.append(custom_voice_info(key))
    out.sort(key=lambda v: (v.get("languageName") or "", v.get("region") or "", v["name"]))
    return {"voices": out, "installed": sorted(installed)}


# --- Your own voices ---------------------------------------------------------------------------
# A Piper voice is two files: the model (name.onnx) and its settings (name.onnx.json). Voices from
# the catalog are downloaded by name; any other Piper voice (one you trained, or one somebody
# shares) can be uploaded here, or fetched from a link to its .onnx file.

VOICE_FILE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_+\-.]{0,79}\.onnx(\.json)?$")
MAX_VOICE_BYTES = 400_000_000


def custom_voice_info(key: str) -> dict:
    """What an installed voice that isn't in Piper's catalog says about itself."""
    info = {"key": key, "name": key, "installed": True, "custom": True, "speakers": 1, "speakerNames": []}
    source = LIBRARY.source_of(key)
    if source.get("source") == "community":
        info.update(source="community", repo=source.get("repo"), licence=source.get("licence"), title=voice_library.voice_title(str(source.get("repo") or ""), str(source.get("path") or ""), key))
    try:
        config = json.loads((VOICES_DIR / f"{key}.onnx.json").read_text())
        lang = config.get("language") or {}
        speakers = config.get("speaker_id_map") or {}
        info.update(
            name=config.get("dataset") or key,
            quality=(config.get("audio") or {}).get("quality"),
            sampleRate=(config.get("audio") or {}).get("sample_rate"),
            language=lang.get("code") or (config.get("espeak") or {}).get("voice"),
            languageName=lang.get("name_english") or "Your own voices",
            region=lang.get("country_english"),
            speakers=int(config.get("num_speakers") or 1),
            speakerNames=sorted(speakers, key=lambda s: speakers[s]),
            sizeMb=round((VOICES_DIR / f"{key}.onnx").stat().st_size / 1e6),
        )
    except Exception:
        info["languageName"] = "Your own voices"
    return info


def check_voice_config(data: bytes) -> dict:
    try:
        config = json.loads(data)
        rate = int(config["audio"]["sample_rate"])
    except Exception:
        raise HTTPException(400, "That .onnx.json isn't a Piper voice's settings file (it has no audio sample rate).")
    if not 8000 <= rate <= 48000 or "phoneme_id_map" not in config:
        raise HTTPException(400, "That .onnx.json isn't a Piper voice's settings file.")
    return config


def forget_voice(key: str):
    with _voices_lock:
        _voices.pop(key, None)
    _raw.clear()


def note_source(key: str, source: dict):
    """Leaves a note next to a voice saying where it came from, for the voice library's lists."""
    (VOICES_DIR / f"{key}.source.json").write_text(json.dumps({**source, "addedAt": int(time.time())}))


def read_through(model: Path):
    """A model file that came from somewhere else is read through before it is kept (library.py)."""
    try:
        voice_library.inspect_onnx(model)
    except ValueError as reason:
        raise HTTPException(400, f"That .onnx file was not kept: {reason}.")


# The voice library (library.py): Piper's collection and other people's voices on Hugging Face.
LIBRARY = voice_library.Library(DATA, VOICES_DIR, catalog, installed_voices, forget_voice)
app.include_router(voice_library.router(LIBRARY))


@app.put("/tts/voices/custom/{file}")
async def tts_voice_upload(file: str, request: Request):
    """One of a voice's two files. Send both; the voice appears once both are there."""
    if not VOICE_FILE.match(file):
        raise HTTPException(400, "A Piper voice is a .onnx file and a .onnx.json file. Use letters, numbers, dashes and underscores in the name.")
    target = VOICES_DIR / file
    part = VOICES_DIR / (file + ".part")
    size = 0
    try:
        with open(part, "wb") as out:
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_VOICE_BYTES:
                    raise HTTPException(400, "That file is too big to be a Piper voice (over 400 MB).")
                out.write(chunk)
        if file.endswith(".json"):
            check_voice_config(part.read_bytes())
        elif size < 100_000:
            raise HTTPException(400, "That .onnx file is too small to be a voice.")
        else:
            read_through(part)
        part.replace(target)
    finally:
        part.unlink(missing_ok=True)
    key = file[: -len(".onnx.json")] if file.endswith(".json") else file[: -len(".onnx")]
    note_source(key, {"source": "upload"})
    forget_voice(key)
    return {"key": key, "file": file, "bytes": size, "ready": key in installed_voices()}


class FetchRequest(BaseModel):
    url: str
    name: str | None = None


def public_https(url: str) -> str:
    """Only real web addresses: not this machine, not the home network."""
    parsed = urlparse(url.strip())
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(400, "The link has to start with https://")
    if os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy"):
        return parsed.geturl()  # the proxy does the connecting
    try:
        addresses = {info[4][0] for info in socket.getaddrinfo(parsed.hostname, 443)}
    except OSError:
        raise HTTPException(400, f"Couldn't find {parsed.hostname}.")
    for address in addresses:
        ip = ipaddress.ip_address(address)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            raise HTTPException(400, "That link points at a private address.")
    return parsed.geturl()


def open_public(url: str):
    """A GET that follows redirects itself, so each address on the way is checked like the first one:
    a public site must not be able to send this server to an address inside the home network."""
    import requests
    from urllib.parse import urljoin

    for _ in range(6):
        response = requests.get(public_https(url), stream=True, timeout=30, allow_redirects=False)
        if response.status_code not in (301, 302, 303, 307, 308):
            return response
        target = response.headers.get("location")
        response.close()
        if not target:
            break
        url = urljoin(url, target)
    raise HTTPException(400, "That link redirects too many times.")


def download(url: str, target: Path, limit: int) -> int:
    import requests
    size = 0
    part = target.with_name(target.name + ".part")
    try:
        with open_public(url) as response:
            if response.status_code != 200:
                raise HTTPException(400, f"{urlparse(url).hostname} answered {response.status_code} for {url.rsplit('/', 1)[-1].split('?')[0]}.")
            with open(part, "wb") as out:
                for chunk in response.iter_content(1 << 16):
                    size += len(chunk)
                    if size > limit:
                        raise HTTPException(400, "That file is too big to be a Piper voice.")
                    out.write(chunk)
        part.replace(target)
    except requests.RequestException as error:
        raise HTTPException(400, f"Couldn't download it: {error}")
    finally:
        part.unlink(missing_ok=True)
    return size


@app.post("/tts/voice-from-link")
def tts_voice_fetch(req: FetchRequest):
    """Fetches a voice from a link to its .onnx file; the .onnx.json is expected next to it."""
    url = public_https(req.url)
    path = urlparse(url).path
    if path.endswith(".onnx.json"):
        url = url.replace(".onnx.json", ".onnx")
        path = path[: -len(".json")]
    if not path.endswith(".onnx"):
        raise HTTPException(400, "Paste the link to the voice's .onnx file.")
    name = (req.name or path.rsplit("/", 1)[-1][: -len(".onnx")]).strip()
    name = re.sub(r"[^A-Za-z0-9_+\-.]", "_", name)[:80] or "my-voice"
    config_url = url.replace(".onnx", ".onnx.json", 1) if "?" in url else url + ".json"
    started = time.time()
    config = VOICES_DIR / f"{name}.onnx.json"
    download(config_url, config, 5_000_000)
    try:
        voice_library.strict_voice_config(config.read_bytes())
        size = download(url, VOICES_DIR / f"{name}.onnx", MAX_VOICE_BYTES)
        if size < 100_000:
            raise HTTPException(400, "That .onnx file is too small to be a voice.")
        read_through(VOICES_DIR / f"{name}.onnx")
        note_source(name, {"source": "link", "host": urlparse(url).hostname})
    except HTTPException:
        config.unlink(missing_ok=True)
        (VOICES_DIR / f"{name}.onnx").unlink(missing_ok=True)
        raise
    forget_voice(name)
    return {"key": name, "bytes": size, "seconds": round(time.time() - started, 1)}


@app.delete("/tts/voices/{key}")
def tts_voice_delete(key: str):
    """Removes an installed voice from the disk (one from the catalog can be downloaded again)."""
    if not VOICE_FILE.match(key + ".onnx"):
        raise HTTPException(400, "Not a voice name.")
    removed = False
    for path in (VOICES_DIR / f"{key}.onnx.json", VOICES_DIR / f"{key}.onnx", VOICES_DIR / f"{key}.source.json"):
        if path.exists():
            path.unlink()
            removed = True
    if not removed:
        raise HTTPException(404, "No such voice.")
    forget_voice(key)
    return {"ok": True}


@app.post("/tts/voices/{key}")
def tts_download(key: str):
    started = time.time()
    try:
        voice(key)
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(500, f"Couldn't get voice {key}: {error}")
    return {"key": key, "seconds": round(time.time() - started, 1)}


class Word(BaseModel):
    """A word to say differently (pronounce.py). `read`: "voice" (just as `say` is written), "ipa", or a
    language whose way of reading to use, such as "af"."""
    word: str = Field(max_length=100)
    say: str = Field("", max_length=200)
    read: str = Field("voice", max_length=20)


class SayRequest(BaseModel):
    text: str
    voice: str = "en_US-lessac-medium"
    speaker: int = 0
    length_scale: float = 1.0
    sample_rate: int | None = None
    # Robot effects (see effects.py and shared/effects.ts). None: the voice as it is.
    effects: dict | None = None
    words: list[Word] = Field(default_factory=list, max_length=200)


# The last few sentences as Piper made them, so that trying another effect on the same sentence
# (the sliders on the Voice page) doesn't have to wait for Piper again.
_raw: "OrderedDict[tuple, np.ndarray]" = OrderedDict()
_raw_lock = threading.Lock()


def speak(v, key: str, pieces: list[str], speaker, length_scale: float) -> np.ndarray:
    cache_key = (key, speaker, round(length_scale, 3), tuple(pieces))
    with _raw_lock:
        if cache_key in _raw:
            _raw.move_to_end(cache_key)
            return _raw[cache_key]
    config = SynthesisConfig(speaker_id=speaker, length_scale=length_scale)
    chunks = [c.audio_int16_array for piece in pieces for c in v.synthesize(piece, syn_config=config)]
    samples = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.int16)
    with _raw_lock:
        _raw[cache_key] = samples
        while len(_raw) > 6:
            _raw.popitem(last=False)
    return samples


@app.post("/tts")
def tts(req: SayRequest):
    text = req.text.strip()
    if not text:
        raise HTTPException(400, "Nothing to say.")
    if len(text) > 4000:
        raise HTTPException(400, "That is too much to say in one go.")
    if req.sample_rate is not None and not 8000 <= req.sample_rate <= 48000:
        raise HTTPException(400, "The sample rate has to be between 8000 and 48000.")
    if not 0.3 <= req.length_scale <= 3:
        raise HTTPException(400, "The speed has to be between 0.3 and 3.")
    try:
        v = voice(req.voice)
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(500, f"Couldn't load voice {req.voice}: {error}")
    speaker = req.speaker if v.config.num_speakers > 1 and req.speaker < v.config.num_speakers else None
    rate = v.config.sample_rate
    robot = None if fx.is_off(req.effects) else req.effects
    pieces = [text]
    try:
        pieces = pronounce.respell(v, text, [w.model_dump() for w in req.words])
    except Exception:  # a name said wrongly is better than a robot that says nothing
        log.exception("The word list failed; the voice reads the words its own way")
    # A higher pitch is the same recording played faster, so Piper speaks that much slower first.
    samples = speak(v, req.voice, pieces, speaker, req.length_scale * (fx.pitch_factor(robot) if robot else 1.0))
    if robot:
        try:
            samples = fx.apply(samples, rate, robot, text)
        except Exception:  # a voice with an odd sample rate, a missing library: the plain voice still speaks
            log.exception("Voice effects failed; using the plain voice")
            samples = speak(v, req.voice, pieces, speaker, req.length_scale)
    samples = resample(samples, rate, req.sample_rate or rate)
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(req.sample_rate or rate)
        w.writeframes(samples.astype("<i2").tobytes())
    return Response(out.getvalue(), media_type="audio/wav")


# --- Wake word ---------------------------------------------------------------------------------

_wake_models = None


def wake_models():
    global _wake_models
    if _wake_models is None:
        import wake

        _wake_models = wake.WakeModels(WAKE_DIR)
    return _wake_models


def transcribe_samples(samples: np.ndarray, model: str, language: str, hotwords: str | None = None, trim: bool = False) -> str:
    """Whisper on raw 16 kHz float samples (the wake word stream and a robot's live recording)."""
    return recognise(samples, model, language, hotwords, trim=trim)[0]


def _number(value, fallback: float, low: float, high: float) -> float:
    try:
        n = float(value)
    except (TypeError, ValueError):
        return fallback
    return min(high, max(low, n)) if n == n else fallback


def wake_options(params) -> dict:
    return {
        "engine": params.get("engine", "openwakeword"),
        "model": params.get("model", "hey_jarvis"),
        "phrase": params.get("phrase", ""),
        "sensitivity": _number(params.get("sensitivity"), 0.5, 0.0, 1.0),
        "stt_model": params.get("stt_model", "base"),
        "language": params.get("language", "en"),
        "max_seconds": _number(params.get("max_seconds"), 8, 1, 180),
        # How long a silence ends the sentence: the owner's setting, for people who pause to think.
        **({"quiet": _number(params.get("quiet"), 1.0, 0.4, 4)} if params.get("quiet") else {}),
        # How long /hear waits for somebody to begin speaking before it calls it nothing.
        **({"start": _number(params.get("start"), 8, 2, 60)} if params.get("start") else {}),
        "hotwords": (params.get("hotwords") or "")[:300],
    }


@app.websocket("/wake")
async def wake_stream(ws: WebSocket):
    import wake

    await ws.accept()
    await wake.serve(ws, wake_models(), transcribe_samples, wake_options(ws.query_params))


@app.websocket("/hear")
async def hear_stream(ws: WebSocket):
    """A robot's recording while it is being made: says when the speaker has finished, then what was said."""
    import wake

    await ws.accept()
    await wake.hear(ws, wake_models(), transcribe_samples, wake_options(ws.query_params))


@app.get("/wake/models")
def wake_model_list():
    try:
        return {"models": wake_models().listing(), "available": True}
    except ImportError:
        return {"models": [], "available": False}


@app.post("/wake/models/{key}")
def wake_model_download(key: str):
    try:
        wake_models().ensure([key])
    except ImportError:
        raise HTTPException(500, "openWakeWord isn't installed. Run 'update --force' on the server.")
    except Exception as error:
        raise HTTPException(500, f"Couldn't download {key}: {error}")
    return {"key": key}


@app.put("/wake/models/custom/{file}")
async def wake_model_upload(file: str, request: Request):
    data = await request.body()
    if not data or len(data) > 20_000_000:
        raise HTTPException(400, "Upload a wake word model (.onnx, usually under 2 MB).")
    try:
        key = wake_models().save_custom(file, data)
    except ValueError as error:
        raise HTTPException(400, str(error))
    return {"key": key}


@app.delete("/wake/models/custom/{file}")
def wake_model_delete(file: str):
    path = wake_models().custom_path(file)
    if not path.exists():
        raise HTTPException(404, "No such model.")
    path.unlink()
    return {"ok": True}


@app.post("/wake/test")
async def wake_test(request: Request):
    """Runs a recording (any format) or a phrase spoken by Piper through the wake word settings in the query."""
    import wake
    from faster_whisper import decode_audio

    opts = wake_options(request.query_params)
    say = request.query_params.get("say")
    if say:
        v = voice(request.query_params.get("voice", "en_US-lessac-medium"))
        chunks = [c.audio_int16_array for c in v.synthesize(say)]
        samples = resample(np.concatenate(chunks), v.config.sample_rate, 16000).astype(np.float32) / 32768.0
    else:
        body = await request.body()
        if not body:
            raise HTTPException(400, "No recording arrived.")
        samples = decode_audio(io.BytesIO(body), sampling_rate=16000)
    try:
        return wake.test_clip(wake_models(), transcribe_samples, opts, samples)
    except Exception as error:
        log.exception("Wake word test failed")
        raise HTTPException(500, f"Couldn't test the wake word: {error}")


@app.get("/health")
def health():
    return {
        "ok": True,
        "whisperLoaded": list(_whisper),
        "voicesInstalled": installed_voices(),
        "dataDir": str(DATA),
        "threads": THREADS,
        "wakeWord": wake_available(),
    }


def wake_available() -> bool:
    try:
        import openwakeword  # noqa: F401

        return True
    except ImportError:
        return False


if __name__ == "__main__":
    # `python server.py --preload base en_US-lessac-medium` downloads models ahead of time (the installer does this).
    import sys

    if len(sys.argv) > 1 and sys.argv[1] == "--preload":
        for name in sys.argv[2:]:
            if name == "wakeword":
                wake_models().ensure(["hey_jarvis"])
                print("openWakeWord models ready")
            elif "-" in name and "_" in name:
                voice(name)
                print(f"Piper voice {name} ready")
            else:
                whisper(name)
                print(f"Whisper model {name} ready")
    else:
        import uvicorn

        uvicorn.run(app, host=os.environ.get("SPEECH_HOST", "127.0.0.1"), port=int(os.environ.get("SPEECH_PORT", "8096")))
