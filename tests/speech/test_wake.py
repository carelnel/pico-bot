"""The wake word's own bookkeeping: how sure it was, and what it hands on after waking."""

import asyncio
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parents[2] / "speech"))
import wake  # noqa: E402


class Detector:
    """Answers with the scores it was given, one per frame."""

    def __init__(self, scores):
        self.scores = list(scores)
        self.resets = 0

    def predict(self, frame):
        return {"word": self.scores.pop(0) if self.scores else 0.0}

    def reset(self):
        self.resets += 1


def listener(scores, sensitivity=0.5):
    it = wake.Listener.__new__(wake.Listener)
    it.engine, it.sensitivity, it.detector = "openwakeword", sensitivity, Detector(scores)
    it.reset()
    it._is_speech = lambda frame: False
    it._capture = lambda frame: []
    return it


FRAME = np.zeros(wake.FRAME, dtype=np.int16)


def test_the_clearest_moment_after_waking_is_reported_once():
    it = listener([0.1, 0.55, 0.7, 0.93, 0.8, 0.2, 0.1, 0.1, 0.99])
    events = [e for _ in range(9) for e in it._frame(FRAME)]
    assert events == [("wake", 0.55), ("peak", 0.93)]


def test_the_detector_is_not_reset_in_the_middle_of_the_word():
    it = listener([0.6, 0.9])
    before = it.detector.resets
    it._frame(FRAME)
    assert it.detector.resets == before


def test_a_phrase_says_how_much_it_sounded_like_it():
    exact, rest = wake.phrase_score("Hey Pico, what time is it?", "hey pico")
    near, _ = wake.phrase_score("Hey Pinko", "hey pico")
    assert exact == 1.0 and rest == "what time is it"
    assert 0 < near < exact
    assert wake.phrase_score("", "hey pico") == (0.0, "")
    assert wake.find_phrase("Hey Pico, what time is it?", "hey pico", 0.5) == (True, "what time is it")
    assert wake.find_phrase("the weather is nice", "hey pico", 0.5) == (False, "")


class Socket:
    """A robot's end of the connection: sends what it is given, keeps what it is told."""

    def __init__(self, messages):
        self.messages = list(messages)
        self.told = []

    async def receive(self):
        await asyncio.sleep(0)
        return self.messages.pop(0) if self.messages else {"type": "websocket.disconnect"}

    async def send_text(self, text):
        self.told.append(json.loads(text))

    async def close(self):
        pass


class Voice:
    """Takes any frame that isn't silent for speech."""

    def predict(self, frame, frame_size=640):
        return 1.0 if np.abs(frame).max() > 0 else 0.0


class Models:
    def load_vad(self):
        return Voice()

    def load_detector(self, name):
        return Detector([1.0])


QUIET = {"bytes": np.zeros(wake.FRAME, dtype=np.int16).tobytes()}
LOUD = {"bytes": np.full(wake.FRAME, 900, dtype=np.int16).tobytes()}


def hear(messages, words, **opts):
    socket = Socket(messages)
    asyncio.run(wake.hear(socket, Models(), lambda *a, **k: words, opts))
    return [m for m in socket.told if m["event"] != "ready"]


def test_a_recording_says_when_a_voice_begins_and_whether_there_was_one():
    told = hear([QUIET] * 3 + [LOUD] * 5 + [QUIET] * 30, "hello", start=2, quiet=0.8)
    assert [(m["event"], m.get("speech")) for m in told] == [("speech", None), ("end", True), ("text", True)]
    told = hear([QUIET] * 60, "", start=2)
    assert [(m["event"], m.get("speech")) for m in told] == [("end", False), ("text", False)]
    # Ended by hand, in the middle of a word.
    told = hear([LOUD] * 5 + [{"text": '{"type": "end"}'}], "hel", start=2)
    assert [(m["event"], m.get("speech")) for m in told] == [("speech", None), ("text", True)]


def test_after_the_wake_word_it_says_that_it_heard_you_before_the_words_are_read():
    socket = Socket([QUIET] + [LOUD] * 5 + [QUIET] * 30)
    # (The tasks that read the words outlive the last message by a moment.)
    asyncio.run(wake.serve(socket, Models(), lambda *a, **k: "what time is it", {"engine": "openwakeword", "model": "hey_jarvis", "quiet": 0.8}))
    events = [m["event"] for m in socket.told]
    assert events[:2] == ["ready", "wake"]
    assert "end" in events and next(m for m in socket.told if m["event"] == "end")["speech"] is True
