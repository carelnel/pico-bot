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
    assert server.wake_options({"sensitivity": "7", "max_seconds": "9999"}) | {} == {**server.wake_options({}), "sensitivity": 1.0, "max_seconds": 30}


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
