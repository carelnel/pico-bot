"""The speech service's own checks, without Whisper or Piper: names that become file names,
links it will download from, and the numbers it is handed. Run: pytest tests/speech"""
import os
import sys
import types
from pathlib import Path

import pytest

# Piper is big and not needed for these: a stand-in with the names server.py imports.
piper = types.ModuleType("piper_tts")
piper.PiperVoice = type("PiperVoice", (), {"load": staticmethod(lambda path: (_ for _ in ()).throw(AssertionError(f"tried to load {path}")))})
piper.SynthesisConfig = type("SynthesisConfig", (), {})
downloads = types.ModuleType("piper_tts.download_voices")
downloads.download_voice = lambda key, folder: (_ for _ in ()).throw(AssertionError(f"tried to download {key}"))
downloads.get_voices = lambda: {}
sys.modules.setdefault("piper_tts", piper)
sys.modules.setdefault("piper_tts.download_voices", downloads)

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "speech"))


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    os.environ["SPEECH_DATA_DIR"] = str(tmp_path_factory.mktemp("speech"))
    for name in ("HTTPS_PROXY", "https_proxy"):
        os.environ.pop(name, None)
    import server as module

    return module


@pytest.fixture()
def client(server):
    from fastapi.testclient import TestClient

    return TestClient(server.app)


BAD_NAMES = ["../../etc/passwd", "..", "a/b", "/abs/path", "x" * 200, "", "name with spaces", "..\\windows"]


@pytest.mark.parametrize("name", BAD_NAMES)
def test_a_voice_name_cannot_be_a_path(server, name):
    with pytest.raises(server.HTTPException) as refused:
        server.voice(name)
    assert refused.value.status_code == 400


@pytest.mark.parametrize("name", BAD_NAMES + ["someone/their-model"])
def test_a_whisper_model_name_cannot_be_a_path_or_a_repository(server, name):
    with pytest.raises(server.HTTPException) as refused:
        server.whisper(name)
    assert refused.value.status_code == 400


def test_the_endpoints_answer_400_for_such_names(client):
    assert client.post("/tts", json={"text": "hello", "voice": "../../x"}).status_code == 400
    assert client.post("/stt/preload", params={"model": "../x"}).status_code == 400
    assert client.post("/stt", params={"model": "/etc"}, content=b"RIFF").status_code == 400
    assert client.delete("/tts/voices/..%2f..%2fx").status_code in (400, 404)
    assert client.put("/tts/voices/custom/..%2fevil.onnx", content=b"x").status_code in (400, 404)


def test_speech_requests_are_kept_within_reason(client):
    assert client.post("/tts", json={"text": "  "}).status_code == 400
    assert client.post("/tts", json={"text": "x" * 5000}).status_code == 400
    assert client.post("/tts", json={"text": "hi", "sample_rate": 10_000_000}).status_code == 400
    assert client.post("/tts", json={"text": "hi", "length_scale": 500}).status_code == 400


def test_an_uploaded_voice_has_to_look_like_one(client, server):
    assert client.put("/tts/voices/custom/mine.onnx.json", content=b"{}").status_code == 400
    assert client.put("/tts/voices/custom/mine.onnx", content=b"tiny").status_code == 400
    assert client.put("/tts/voices/custom/mine.exe", content=b"x").status_code == 400
    # Nothing half-written is left behind.
    assert list(server.VOICES_DIR.iterdir()) == []


def addresses(table):
    def lookup(host, port, *args, **kwargs):
        if host not in table:
            raise OSError("unknown host")
        return [(2, 1, 6, "", (table[host], port))]

    return lookup


def test_links_have_to_be_public_https(server, monkeypatch):
    monkeypatch.setattr(server.socket, "getaddrinfo", addresses({"voices.example": "93.184.216.34", "router.lan": "192.168.1.1", "me.example": "127.0.0.1", "meta.example": "169.254.169.254"}))
    assert server.public_https("https://voices.example/v.onnx") == "https://voices.example/v.onnx"
    for url in ["http://voices.example/v.onnx", "file:///etc/passwd", "ftp://voices.example/v.onnx", "https://router.lan/v.onnx", "https://me.example/v.onnx", "https://meta.example/v.onnx", "https://nowhere.example/v.onnx", "https:///v.onnx"]:
        with pytest.raises(server.HTTPException):
            server.public_https(url)


class Answer:
    def __init__(self, status, location=None, body=b""):
        self.status_code = status
        self.headers = {"location": location} if location else {}
        self.body = body

    def close(self):
        pass

    def iter_content(self, size):
        yield self.body

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()


def test_a_public_link_cannot_redirect_into_the_home_network(server, monkeypatch, tmp_path):
    import requests

    monkeypatch.setattr(server.socket, "getaddrinfo", addresses({"voices.example": "93.184.216.34", "cdn.example": "93.184.216.35", "router.lan": "192.168.1.1"}))
    asked = []
    pages = {
        "https://voices.example/ok.onnx": Answer(302, "https://cdn.example/file.onnx"),
        "https://cdn.example/file.onnx": Answer(200, body=b"voice"),
        "https://voices.example/inside.onnx": Answer(302, "https://router.lan/admin"),
        "https://voices.example/plain.onnx": Answer(301, "http://cdn.example/file.onnx"),
        "https://voices.example/loop.onnx": Answer(302, "https://voices.example/loop.onnx"),
    }

    def get(url, **kwargs):
        assert kwargs.get("allow_redirects") is False
        asked.append(url)
        return pages[url]

    monkeypatch.setattr(requests, "get", get)
    target = tmp_path / "v.onnx"
    assert server.download("https://voices.example/ok.onnx", target, 1000) == 5
    assert target.read_bytes() == b"voice"
    for url in ["https://voices.example/inside.onnx", "https://voices.example/plain.onnx", "https://voices.example/loop.onnx"]:
        with pytest.raises(server.HTTPException):
            server.download(url, tmp_path / "no.onnx", 1000)
    # The address inside the network was never asked for.
    assert "https://router.lan/admin" not in asked
    assert not (tmp_path / "no.onnx").exists()
    # And a file bigger than allowed is dropped.
    with pytest.raises(server.HTTPException):
        server.download("https://voices.example/ok.onnx", tmp_path / "big.onnx", 3)
    assert not (tmp_path / "big.onnx").exists()


def test_wake_word_numbers_fall_back_instead_of_failing(server):
    assert server.wake_options({"sensitivity": "abc", "max_seconds": "nan"})["sensitivity"] == 0.5
    assert server.wake_options({"sensitivity": "abc", "max_seconds": "nan"})["max_seconds"] == 8
    # The pause that ends a sentence: the service's own unless the portal names one, kept sane.
    assert "quiet" not in server.wake_options({})
    assert server.wake_options({"quiet": "2.2"})["quiet"] == 2.2
    assert server.wake_options({"quiet": "99"})["quiet"] == 4
    assert server.wake_options({"sensitivity": "7", "max_seconds": "9999"}) | {} == {**server.wake_options({}), "sensitivity": 1.0, "max_seconds": 180}


def test_noise_is_dropped_but_a_one_word_command_is_kept(server):
    seg = lambda text, doubt=0.05: types.SimpleNamespace(text=text, no_speech_prob=doubt)
    # What Whisper writes for a quiet room.
    assert server.heard_text([seg(" Thanks for watching!")]) == ""
    assert server.heard_text([seg(" [BLANK_AUDIO]")]) == ""
    assert server.heard_text([seg(" you", 0.45)]) == ""
    # The same words said clearly are things people tell a robot.
    assert server.heard_text([seg(" Music.")]) == "Music."
    assert server.heard_text([seg(" Silence!")]) == "Silence!"
    assert server.heard_text([seg(" What time is it?")]) == "What time is it?"
    # A part Whisper itself took for no speech is left out.
    assert server.heard_text([seg(" Hello there."), seg(" Thank you.", 0.9)]) == "Hello there."


# --- recordings ----------------------------------------------------------------------------------

def wav_bytes(samples, rate=16000, channels=1):
    import io
    import wave

    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(samples.astype("<i2").tobytes())
    return out.getvalue()


def tone(hz, rate, seconds=1.0, level=8000):
    import numpy as np

    return (level * np.sin(2 * np.pi * hz * np.arange(int(rate * seconds)) / rate)).astype("int16")


def test_a_wav_recording_is_read_without_ffmpeg(server):
    import numpy as np

    plain = server.wav_samples(wav_bytes(tone(440, 16000)))
    assert plain.dtype == np.float32 and len(plain) == 16000 and 0.2 < abs(plain).max() < 0.3
    # Another rate and two channels come out as 16 kHz mono of the same length in time.
    stereo = np.repeat(tone(440, 8000), 2)
    assert abs(len(server.wav_samples(wav_bytes(stereo, 8000, 2))) - 16000) <= 1
    assert abs(len(server.wav_samples(wav_bytes(tone(440, 44100), 44100))) - 16000) <= 1
    # Anything that isn't a plain WAV is left to Whisper's own decoder.
    assert server.wav_samples(b"OggS" + b"\0" * 100) is None
    assert server.wav_samples(b"RIFF\x10\0\0\0WAVEjunk") is None
    assert server.wav_samples(b"") is None


def test_what_16_khz_cannot_carry_is_filtered_out_first(server):
    import numpy as np

    pytest.importorskip("scipy")
    # A 10 kHz whistle in a 22 kHz voice: sampled down carelessly it turns into a loud 6 kHz one.
    out = server.resample(tone(10000, 22050), 22050, 16000)
    assert out.dtype == np.int16 and abs(len(out) - 16000) <= 1
    assert np.abs(out[2000:-2000]).max() < 400
    # A voice's own pitch comes through as loud as it went in.
    kept = server.resample(tone(300, 22050), 22050, 16000)
    assert 7600 < np.abs(kept[2000:-2000]).max() < 8400
    assert server.resample(tone(300, 16000), 16000, 16000).tolist() == tone(300, 16000).tolist()


class FakeWhisper:
    def __init__(self):
        self.calls = []

    def transcribe(self, source, **options):
        self.calls.append((source, options))
        return iter([types.SimpleNamespace(text=" What time is it?", no_speech_prob=0.02)]), types.SimpleNamespace(language="en")


def test_a_robots_recording_reaches_whisper_as_samples(server, client, monkeypatch):
    import numpy as np

    fake = FakeWhisper()
    monkeypatch.setattr(server, "whisper", lambda name: fake)
    answer = client.post("/stt", params={"model": "base", "hotwords": "Pico"}, content=wav_bytes(tone(440, 16000)))
    assert answer.status_code == 200 and answer.json()["text"] == "What time is it?"
    source, options = fake.calls[0]
    assert isinstance(source, np.ndarray) and len(source) == 16000
    assert options["hotwords"] == "Pico" and options["language"] == "en" and options["vad_filter"] is True
    # A browser's recording (not a WAV) still goes to Whisper's decoder as a file.
    client.post("/stt", params={"model": "base"}, content=b"\x1aE\xdf\xa3 webm from the portal")
    assert hasattr(fake.calls[1][0], "read")


# --- a recording heard while it is made ----------------------------------------------------------

class FakeListener:
    """Stands in for the voice detection: "speech" is any loud 80 ms, and half a second of quiet after it ends the sentence."""

    def __init__(self, models, transcribe, opts):
        import numpy as np

        self.np = np
        self.stt_model, self.language = opts.get("stt_model", "base"), opts.get("language", "en")
        self.capture, self.pending, self.heard_speech, self.quiet_frames, self.quiet_limit = [], np.zeros(0, dtype=np.int16), False, 0, 6

    def listen(self, timeout):
        pass

    def feed(self, pcm):
        np = self.np
        self.pending = np.concatenate([self.pending, np.frombuffer(pcm, dtype=np.int16)])
        events = []
        while len(self.pending) >= 1280:
            frame, self.pending = self.pending[:1280], self.pending[1280:]
            self.capture.append(frame)
            if abs(frame).max() > 1000:
                self.heard_speech, self.quiet_frames = True, 0
            elif self.heard_speech:
                self.quiet_frames += 1
                if self.quiet_frames == self.quiet_limit:
                    events.append(("audio", np.concatenate(self.capture)))
        return events


@pytest.fixture()
def hearing(server, monkeypatch):
    import wake

    heard = []

    def transcribe(samples, model, language, hotwords=None, trim=False):
        heard.append((len(samples), model, hotwords, trim))
        return " Set a timer. "

    monkeypatch.setattr(wake, "Listener", FakeListener)
    monkeypatch.setattr(server, "transcribe_samples", transcribe)
    monkeypatch.setattr(server, "wake_models", lambda: None)
    return heard


def test_it_says_when_the_speaker_has_stopped_and_then_what_was_said(client, hearing):
    import numpy as np

    loud, quiet = tone(300, 16000, 0.08).tobytes(), np.zeros(1280, dtype="int16").tobytes()
    with client.websocket_connect("/hear?stt_model=small&hotwords=Pico") as ws:
        assert ws.receive_json()["event"] == "ready"
        for chunk in [quiet] * 3 + [loud] * 10 + [quiet] * 6:
            ws.send_bytes(chunk)
        assert ws.receive_json() == {"event": "speech"}
        assert ws.receive_json() == {"event": "end", "speech": True, "seconds": 1.52}
        ws.send_bytes(quiet)  # the robot is still sending: it does no harm
        answer = ws.receive_json()
        assert answer["event"] == "text" and answer["text"] == "Set a timer." and answer["heard"] == 1.52
    # Whisper was given its head start: it read the sentence half-way through the closing pause.
    assert hearing == [(16 * 1280, "small", "Pico", False)]


def test_a_reading_begun_in_a_pause_is_dropped_when_the_speaker_goes_on(client, hearing):
    import numpy as np

    loud, quiet = tone(300, 16000, 0.08).tobytes(), np.zeros(1280, dtype="int16").tobytes()
    with client.websocket_connect("/hear") as ws:
        ws.receive_json()
        for chunk in [loud] * 5 + [quiet] * 4 + [loud] * 5 + [quiet] * 6:
            ws.send_bytes(chunk)
        assert [ws.receive_json()["event"] for _ in range(2)] == ["speech", "end"]
        assert ws.receive_json()["text"] == "Set a timer."
    # Two readings were begun; the answer came from the one that had the whole sentence.
    assert [n for n, *_ in hearing] == [8 * 1280, 17 * 1280]


def test_a_recording_that_ends_first_is_transcribed_as_far_as_it_got(client, hearing):
    loud = tone(300, 16000, 0.08).tobytes()
    with client.websocket_connect("/hear") as ws:
        ws.receive_json()
        for _ in range(10):
            ws.send_bytes(loud)
        ws.send_bytes(loud[:1000])  # a last piece that isn't a whole 80 ms
        ws.send_text('{"type": "end"}')
        assert ws.receive_json()["event"] == "speech"
        assert ws.receive_json()["text"] == "Set a timer."
    assert hearing == [(10 * 1280 + 500, "base", None, False)]


def test_a_recording_without_a_clear_voice_is_read_with_the_voiceless_parts_taken_out(client, hearing):
    with client.websocket_connect("/hear") as ws:
        ws.receive_json()
        ws.send_bytes(b"\0" * 32000)
        ws.send_text('{"type": "end"}')
        ws.receive_json()
    assert hearing == [(16000, "base", None, True)]


def test_next_to_nothing_is_not_sent_to_whisper(client, hearing):
    with client.websocket_connect("/hear") as ws:
        ws.receive_json()
        ws.send_bytes(b"\0" * 640)
        ws.send_text('{"type": "end"}')
        assert ws.receive_json()["text"] == ""
    assert hearing == []
