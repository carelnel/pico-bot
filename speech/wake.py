"""Wake word listening for the Pico-Bot speech service.

Robots stream their microphone (16 kHz, 16-bit mono) to the portal, which passes it to the
websocket at /wake. Two ways to spot the wake word:

  openwakeword  A small neural model per wake word (openWakeWord). Cheap enough to run all day on
                a few percent of one CPU core. Built-in words: "hey jarvis", "alexa", "hey mycroft",
                "hey rhasspy"; other words need a model trained for them (see the portal).
  whisper       Any phrase you type. Each short burst of speech is transcribed by Whisper and
                compared with the phrase. Nothing to train, but it costs a Whisper run per burst of
                talking in the room, and reacts about half a second later.

After the wake word, the command is recorded until the speaker stops (Silero voice detection),
transcribed by Whisper, and sent back as text.
"""
import asyncio
import difflib
import json
import logging
import re
import time
from pathlib import Path
from typing import Callable

import numpy as np

log = logging.getLogger("pico-bot-speech")

RATE = 16000
FRAME = 1280  # 80 ms, what openWakeWord works in
# Frames after the wake word fired in which it may still sound clearer: its real strength is only
# known then, and the portal uses it to tell false wake-ups from real ones.
PEAK_FRAMES = 6
# Seconds without a voice that end a command. Measured on real recordings in noisy rooms: at 0.8 s
# some sentences lose their last words to a pause for breath; at 1.2 s none did.
QUIET_ENDS = 1.0

PRESETS = {
    "hey_jarvis": "Hey Jarvis",
    "alexa": "Alexa",
    "hey_mycroft": "Hey Mycroft",
    "hey_rhasspy": "Hey Rhasspy",
}


class WakeModels:
    """Where openWakeWord's models live, and downloading the built-in ones."""

    def __init__(self, folder: Path):
        self.dir = folder
        self.dir.mkdir(parents=True, exist_ok=True)

    def feature_paths(self):
        return self.dir / "melspectrogram.onnx", self.dir / "embedding_model.onnx", self.dir / "silero_vad.onnx"

    def ensure(self, names=()):
        """Downloads the shared feature models and the named built-in wake words (a few MB, once)."""
        from openwakeword.utils import download_models

        wanted = [n for n in names if n in PRESETS and not self.preset_path(n).exists()]
        if wanted or not all(p.exists() for p in self.feature_paths()):
            log.info("Downloading openWakeWord models %s", wanted or "(shared parts)")
            download_models(wanted or ["hey_jarvis"], target_directory=str(self.dir))

    def preset_path(self, name: str) -> Path:
        return self.dir / f"{name}_v0.1.onnx"

    def custom_path(self, file: str) -> Path:
        safe = re.sub(r"[^a-zA-Z0-9_.-]", "_", Path(file).name)
        return self.dir / "custom" / safe

    def path_for(self, model: str) -> Path:
        if model.startswith("custom:"):
            return self.custom_path(model[len("custom:"):])
        self.ensure([model])
        return self.preset_path(model)

    def listing(self):
        out = [{"key": k, "label": v, "builtIn": True, "installed": self.preset_path(k).exists()} for k, v in PRESETS.items()]
        custom = self.dir / "custom"
        if custom.exists():
            for p in sorted(custom.glob("*.onnx")):
                out.append({"key": f"custom:{p.name}", "label": p.stem.replace("_", " ").title(), "builtIn": False, "installed": True, "sizeKb": round(p.stat().st_size / 1024)})
        return out

    def save_custom(self, file: str, data: bytes) -> str:
        if not file.lower().endswith(".onnx"):
            raise ValueError("Upload the .onnx version of the model (openWakeWord's training makes both .onnx and .tflite).")
        path = self.custom_path(file)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        try:
            self.load_detector(f"custom:{path.name}")
        except Exception as error:
            path.unlink(missing_ok=True)
            raise ValueError(f"That file isn't an openWakeWord model: {error}")
        return f"custom:{path.name}"

    def load_detector(self, model: str):
        from openwakeword.model import Model

        self.ensure([])
        mel, emb, _ = self.feature_paths()
        path = self.path_for(model)
        if not path.exists():
            raise FileNotFoundError(f"No wake word model called {model}")
        return Model(wakeword_models=[str(path)], inference_framework="onnx", melspec_model_path=str(mel), embedding_model_path=str(emb))

    def load_vad(self):
        from openwakeword.vad import VAD

        self.ensure([])
        return VAD(model_path=str(self.feature_paths()[2]))


# --- matching a typed phrase -----------------------------------------------------------------------

def words(text: str):
    return re.sub(r"[^a-z0-9' ]", " ", text.lower()).split()


FILLERS = {"hey", "hi", "hello", "ok", "okay", "oi", "yo", "a", "eh", "hay", "hej", "the"}


def sounds(word: str) -> str:
    """A rough "sounds like" spelling, so Whisper's guesses at a name still match ("peeko" = "pico")."""
    w = word.lower()
    for a, b in (("ph", "f"), ("ck", "k"), ("q", "k"), ("x", "ks"), ("wh", "w"), ("z", "s"), ("ee", "i"), ("ea", "i"),
                 ("ie", "i"), ("ey", "i"), ("y", "i"), ("oo", "u"), ("ou", "u"), ("oa", "o"), ("ow", "o"), ("'", "")):
        w = w.replace(a, b)
    w = re.sub(r"c(?=[eiy])", "s", w).replace("c", "k")
    w = re.sub(r"(?<=[^aeiou])h", "", w)
    return re.sub(r"(.)\1+", r"\1", w)


def phrase_score(heard: str, phrase: str):
    """How much the start of what Whisper heard sounds like the wake phrase (0 to 1), and the words
    after it. Greetings ("hey", "okay") are optional and names are compared by sound, since Whisper
    often spells an unusual name differently ("Hey Peeko", "a Pico", or just "Pico")."""
    h, p = words(heard), words(phrase)
    if not h or not p:
        return 0.0, ""
    core = [sounds(w) for w in p if w not in FILLERS] or [sounds(w) for w in p]
    target = " ".join(core)
    useful = [(i, sounds(w)) for i, w in enumerate(h) if w not in FILLERS]
    best, best_end = 0.0, 0
    for start in range(0, min(len(useful), 3)):
        for size in {max(1, len(core) - 1), len(core), len(core) + 1}:
            if start + size > len(useful):
                continue
            window = " ".join(s for _, s in useful[start:start + size])
            score = difflib.SequenceMatcher(None, window, target).ratio()
            if score > best:
                best, best_end = score, useful[start + size - 1][0] + 1
    return best, " ".join(h[best_end:])


def find_phrase(heard: str, phrase: str, sensitivity: float):
    """Whether what Whisper heard starts with the wake phrase, and the words after it."""
    best, rest = phrase_score(heard, phrase)
    need = 0.78 + 0.2 * (1 - sensitivity)  # sensitivity 0.5 -> 0.88, 0.9 -> 0.80, 0.1 -> 0.96
    return (True, rest) if best >= need else (False, "")


def strip_wake(text: str, phrase: str) -> str:
    """Takes the tail of the wake word off the front of a command ("Jarvis, what time is it")."""
    h = text.strip()
    found, rest = find_phrase(h, phrase, 0.5)
    if found and len(words(h)) > len(words(rest)):
        return rest
    tokens = words(phrase)
    if tokens:
        last = tokens[-1]
        hw = words(h)
        if hw and difflib.SequenceMatcher(None, hw[0], last).ratio() > 0.75:
            return " ".join(hw[1:])
    return h


# --- one robot's stream ----------------------------------------------------------------------------

class Listener:
    """Follows one robot's microphone: waits for the wake word, then records the command."""

    def __init__(self, models: WakeModels, transcribe: Callable[[np.ndarray, str, str, str | None], str], opts: dict):
        self.models = models
        self.transcribe = transcribe
        self.engine = opts.get("engine", "openwakeword")
        self.model_name = opts.get("model", "hey_jarvis")
        self.phrase = opts.get("phrase") or PRESETS.get(self.model_name, "hey pico")
        self.sensitivity = float(opts.get("sensitivity", 0.5))
        self.stt_model = opts.get("stt_model", "base")
        self.language = opts.get("language", "en")
        self.max_seconds = float(opts.get("max_seconds", 8))
        # How long a quiet moment ends the command.
        self.quiet_limit = max(1, round(float(opts.get("quiet", QUIET_ENDS)) * RATE / FRAME))
        self.detector = self.models.load_detector(self.model_name) if self.engine == "openwakeword" else None
        self.vad = self.models.load_vad()
        self.pending = np.zeros(0, dtype=np.int16)
        self.reset()

    def reset(self, keep_detector: bool = False):
        self.peak = 0.0
        self.peak_left = 0
        self.state = "waiting"  # waiting -> capturing -> (busy) -> waiting
        self.capture = []
        self.heard_speech = False
        self.spoke = False  # a voice since it began to listen (heard_speech also counts what came with the wake phrase)
        self.quiet_frames = 0
        self.capture_frames = 0
        self.start_timeout = 0
        self.burst = []
        self.burst_quiet = 0
        self.preroll = []
        if self.detector and not keep_detector:
            self.detector.reset()

    def listen(self, timeout_s: float = 5.0, keep_burst: bool = False):
        """Starts recording a command without the wake word (a follow-up, the talk button, or right
        after a Whisper-matched wake phrase, keeping whatever was said since)."""
        burst = self.burst if keep_burst else []
        self.reset()
        self.state = "capturing"
        self.start_timeout = int(timeout_s * RATE / FRAME)
        if burst:
            self.capture = list(burst)
            self.capture_frames = len(burst)
            self.heard_speech = True

    def feed(self, pcm: bytes):
        """Takes more microphone sound; returns events: ("wake", score), ("peak", score), ("audio", samples), ("nothing", samples)."""
        samples = np.frombuffer(pcm[: len(pcm) - len(pcm) % 2], dtype=np.int16)
        self.pending = np.concatenate([self.pending, samples])
        events = []
        while len(self.pending) >= FRAME:
            frame, self.pending = self.pending[:FRAME], self.pending[FRAME:]
            events.extend(self._frame(frame))
        return events

    def _is_speech(self, frame) -> bool:
        return float(self.vad.predict(frame, frame_size=640)) > 0.5

    def _frame(self, frame):
        if self.state == "busy":
            return []
        if self.state == "capturing":
            return self._peak(frame) + self._capture(frame)
        if self.engine == "openwakeword":
            scores = self.detector.predict(frame)
            score = float(max(scores.values())) if scores else 0.0
            if score >= 1 - self.sensitivity:
                self.reset(keep_detector=True)
                self.state = "capturing"
                self.start_timeout = int(3.0 * RATE / FRAME)
                self.peak, self.peak_left = score, PEAK_FRAMES
                return [("wake", float(score))]
            return []
        return self._whisper_wait(frame)

    def _peak(self, frame):
        """Follows the wake word a little further, to its clearest moment."""
        if not self.peak_left:
            return []
        self.peak_left -= 1
        scores = self.detector.predict(frame)
        self.peak = max(self.peak, float(max(scores.values())) if scores else 0.0)
        return [] if self.peak_left else [("peak", self.peak)]

    def _whisper_wait(self, frame):
        speech = self._is_speech(frame)
        if not self.burst:
            self.preroll = (self.preroll + [frame])[-4:]
            if speech:
                self.burst = list(self.preroll)
                self.burst_quiet = 0
            return []
        self.burst.append(frame)
        self.burst_quiet = 0 if speech else self.burst_quiet + 1
        seconds = len(self.burst) * FRAME / RATE
        if seconds > 6:  # a long stretch of talking: not someone calling the robot
            self.burst, self.preroll = [], []
            return []
        if self.burst_quiet < 6:  # 0.5 s of quiet ends a burst
            return []
        audio = np.concatenate(self.burst)
        self.burst, self.preroll = [], []
        if seconds < 1.0:  # a click or a cough (the burst includes 0.8 s of lead-in and quiet)
            return []
        return [("check", audio)]

    def _capture(self, frame):
        self.capture.append(frame)
        self.capture_frames += 1
        if self._is_speech(frame):
            self.heard_speech = self.spoke = True
            self.quiet_frames = 0
        else:
            self.quiet_frames += 1
        seconds = self.capture_frames * FRAME / RATE
        if not self.heard_speech and self.capture_frames >= self.start_timeout:
            audio = np.concatenate(self.capture)
            self.reset()
            return [("nothing", audio)]
        if (self.heard_speech and self.quiet_frames >= self.quiet_limit) or seconds >= self.max_seconds:
            audio = np.concatenate(self.capture)
            self.state = "busy"
            return [("audio", audio)]
        return []


def to_float(samples: np.ndarray) -> np.ndarray:
    return samples.astype(np.float32) / 32768.0


async def serve(ws, models: WakeModels, transcribe, opts: dict):
    """The /wake websocket: binary messages are sound, text messages are {"type": "listen"|"reset"}."""
    loop = asyncio.get_running_loop()
    try:
        listener = await loop.run_in_executor(None, lambda: Listener(models, transcribe, opts))
    except Exception as error:
        log.exception("Wake word setup failed")
        await ws.send_text(json.dumps({"event": "error", "message": f"Couldn't start wake word listening: {error}"}))
        await ws.close()
        return
    await ws.send_text(json.dumps({"event": "ready", "engine": listener.engine, "phrase": listener.phrase}))
    log.info("Wake word listening: %s (%s)", listener.phrase, listener.engine)
    tasks: set[asyncio.Task] = set()

    async def handle(kind, payload):
        if kind == "wake":
            await ws.send_text(json.dumps({"event": "wake", "score": round(payload, 3)}))
        elif kind == "peak":
            await ws.send_text(json.dumps({"event": "peak", "score": round(payload, 3)}))
        elif kind == "nothing":
            await ws.send_text(json.dumps({"event": "nothing"}))
        elif kind == "check":
            # Whisper engine: is this burst the wake phrase?
            started = time.time()
            text = await loop.run_in_executor(None, transcribe, to_float(payload), listener.stt_model, listener.language, listener.phrase)
            found, rest = find_phrase(text, listener.phrase, listener.sensitivity)
            log.info("Heard %r (%.2fs): %s", text, time.time() - started, "wake" if found else "no")
            if not found:
                return
            await ws.send_text(json.dumps({"event": "wake", "score": round(phrase_score(text, listener.phrase)[0], 3), "heard": text}))
            if len(words(rest)) >= 2:  # "hey pico what time is it" in one breath
                listener.state = "busy"
                await ws.send_text(json.dumps({"event": "command", "text": rest, "seconds": round(time.time() - started, 2)}))
            else:
                listener.listen(4.0, keep_burst=True)
        elif kind == "audio":
            # At once, before Whisper has read it: the robot shows (and sounds) that it stopped listening.
            await ws.send_text(json.dumps({"event": "end", "speech": listener.spoke}))
            started = time.time()
            text = await loop.run_in_executor(None, transcribe, to_float(payload), listener.stt_model, listener.language, None)
            text = strip_wake(text, listener.phrase) if listener.engine == "openwakeword" or listener.phrase else text
            await ws.send_text(json.dumps({"event": "command", "text": text.strip(), "seconds": round(time.time() - started, 2)}))

    try:
        while True:
            message = await ws.receive()
            if message.get("type") == "websocket.disconnect":
                break
            if message.get("text"):
                control = json.loads(message["text"])
                if control.get("type") == "listen":
                    listener.listen(float(control.get("timeout", 5)))
                elif control.get("type") == "reset":
                    listener.reset()
                continue
            data = message.get("bytes")
            if not data:
                continue
            # A few milliseconds per 80 ms of sound, so it runs right here; Whisper runs in a thread.
            for kind, payload in listener.feed(data):
                tasks.add(asyncio.create_task(handle(kind, payload)))
            tasks = {t for t in tasks if not t.done()}
    finally:
        for t in tasks:
            t.cancel()
        log.info("Wake word stream closed")


async def hear(ws, models: WakeModels, transcribe, opts: dict):
    """The /hear websocket: one recording, sent while it is made (binary messages, 16 kHz 16-bit).
    Answers {"event": "speech"} once somebody begins to speak, {"event": "end"} the moment the
    speaker has stopped, so whoever is recording can stop too, and then {"event": "text"} with the
    words. The last two say in "speech" whether there was a voice at all. {"type": "end"} from the sender means that was
    all of it."""
    loop = asyncio.get_running_loop()
    try:
        listener = await loop.run_in_executor(None, lambda: Listener(models, transcribe, dict(opts, engine="none")))
    except Exception as error:
        log.exception("Listening setup failed")
        await ws.send_text(json.dumps({"event": "error", "message": f"Couldn't start listening: {error}"}))
        await ws.close()
        return
    # How long it waits for somebody to begin. Unless the sender says, that is the sender's call:
    # it knows how long it records.
    listener.listen(float(opts.get("start", 3600)))
    await ws.send_text(json.dumps({"event": "ready"}))
    hotwords = opts.get("hotwords") or None

    def read(samples, unsure=False):
        return loop.run_in_executor(None, lambda: transcribe(to_float(samples), listener.stt_model, listener.language, hotwords, trim=unsure))

    audio = None
    # Whisper starts reading after half the quiet that ends a sentence, so that its answer is ready
    # the moment the sentence is known to be over. If the speaker goes on, that reading is dropped.
    # (One such reading at a time: someone who pauses often would otherwise queue up a reading per
    # pause, and the one that counts would wait behind them all.)
    head_start = max(1, listener.quiet_limit // 2)
    early = None
    reading = None
    told = False  # (that somebody speaks)
    try:
        while audio is None:
            message = await ws.receive()
            if message.get("type") == "websocket.disconnect":
                return
            if message.get("text"):
                if json.loads(message["text"]).get("type") == "end":
                    audio = np.concatenate(listener.capture + [listener.pending]) if listener.capture else listener.pending
                    early = early if early and listener.quiet_frames >= head_start else None
                continue
            events = listener.feed(message.get("bytes") or b"")
            if listener.heard_speech and not told:
                told = True
                await ws.send_text(json.dumps({"event": "speech"}))
            for kind, payload in events:
                if kind in ("audio", "nothing"):  # (nothing: nobody began to speak)
                    audio = payload
                    await ws.send_text(json.dumps({"event": "end", "speech": told, "seconds": round(len(audio) / RATE, 2)}))
            if audio is None and listener.heard_speech:
                if listener.quiet_frames == 0:
                    early = None
                elif early is None and listener.quiet_frames >= head_start and (reading is None or reading.done()):
                    early = reading = read(np.concatenate(listener.capture))
        started = time.time()
        text = ""
        if early is not None:
            text = await early
        elif len(audio) >= RATE // 5:
            # A recording in which no voice was noticed is still read, but carefully: with the
            # voiceless stretches taken out first, or Whisper makes words out of the room's noise.
            text = await read(audio, unsure=not listener.heard_speech)
        await ws.send_text(json.dumps({"event": "text", "text": text.strip(), "speech": told, "seconds": round(time.time() - started, 2), "heard": round(len(audio) / RATE, 2)}))
        await ws.close()
    except Exception as error:  # the sender went away, or Whisper failed: the sender falls back
        log.info("Live recording ended early: %s", error)


def test_clip(models: WakeModels, transcribe, opts: dict, samples: np.ndarray) -> dict:
    """Runs a recording through the wake word detector, for the portal's "try it" button."""
    listener = Listener(models, transcribe, opts)
    pcm = (np.clip(samples, -1, 1) * 32767).astype(np.int16)
    pcm = np.concatenate([np.zeros(RATE // 2, dtype=np.int16), pcm, np.zeros(RATE, dtype=np.int16)])
    if listener.engine == "openwakeword":
        best = 0.0
        for i in range(0, len(pcm) - FRAME + 1, FRAME):
            scores = listener.detector.predict(pcm[i:i + FRAME])
            best = max(best, max(scores.values()) if scores else 0.0)
        return {"engine": "openwakeword", "score": round(float(best), 3), "threshold": round(1 - listener.sensitivity, 2), "detected": bool(best >= 1 - listener.sensitivity)}
    text = transcribe(to_float(pcm), listener.stt_model, listener.language, listener.phrase)
    found, rest = find_phrase(text, listener.phrase, listener.sensitivity)
    return {"engine": "whisper", "heard": text, "detected": bool(found), "rest": rest}
