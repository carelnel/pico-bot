"""Robot effects for a Piper voice.

Piper's voices are recordings of people. These effects turn one into a small machine: a higher
pitch, a wobble, a flat robot note, a metallic ring, a crunch, and chirps before and after it talks.
The knobs and presets live in shared/effects.ts (the portal shows them); this file makes the sound.

Everything works on float samples between -1 and 1 at the voice's own sample rate.
"""
import zlib

import numpy as np

AMOUNTS = ("warble", "robot", "ring", "shimmer", "crush", "echo", "reverb", "tiny")
DEFAULTS = {"pitch": 0.0, "robotHz": 140.0, "ringHz": 60.0, "chirps": "off", "chirpStyle": "chirp", **{k: 0.0 for k in AMOUNTS}}


def clean(effects: dict | None) -> dict:
    """The effects with every knob present and inside its range."""
    e = dict(DEFAULTS)
    for key, value in (effects or {}).items():
        if key in e and value is not None:
            e[key] = value
    for key in AMOUNTS:
        e[key] = float(min(1.0, max(0.0, float(e[key]))))
    e["pitch"] = float(min(12.0, max(-12.0, float(e["pitch"]))))
    e["robotHz"] = float(min(400.0, max(60.0, float(e["robotHz"]))))
    e["ringHz"] = float(min(600.0, max(20.0, float(e["ringHz"]))))
    if e["chirps"] not in ("off", "start", "end", "both"):
        e["chirps"] = "off"
    if e["chirpStyle"] not in ("chirp", "beep", "droid"):
        e["chirpStyle"] = "chirp"
    return e


def is_off(effects: dict | None) -> bool:
    e = clean(effects)
    return e["pitch"] == 0 and e["chirps"] == "off" and not any(e[k] for k in AMOUNTS)


def pitch_factor(effects: dict | None) -> float:
    """How much faster the samples are played to raise the pitch. Piper is asked to speak this much
    slower first, so the sentence takes as long as before."""
    return float(2.0 ** (clean(effects)["pitch"] / 12.0))


def _read(samples: np.ndarray, positions: np.ndarray) -> np.ndarray:
    """The samples at fractional positions (straight-line interpolation)."""
    return np.interp(positions, np.arange(len(samples)), samples, left=0.0, right=0.0).astype(np.float32)


def repitch(samples: np.ndarray, factor: float) -> np.ndarray:
    if abs(factor - 1.0) < 1e-3 or len(samples) < 2:
        return samples
    try:
        from scipy.signal import resample

        return resample(samples, max(2, int(len(samples) / factor))).astype(np.float32)
    except ImportError:
        return _read(samples, np.arange(0, len(samples) - 1, factor))


def warble(samples: np.ndarray, rate: int, amount: float) -> np.ndarray:
    """A wobbly pitch: the read position swings back and forth, two speeds at once so it never
    sounds like a machine doing it."""
    t = np.arange(len(samples)) / rate
    swing = 0.0022 * amount * np.sin(2 * np.pi * 5.3 * t) + 0.0014 * amount * np.sin(2 * np.pi * 2.1 * t + 1.0)
    return _read(samples, np.arange(len(samples)) - swing * rate)


def robotize(samples: np.ndarray, rate: int, amount: float, hz: float) -> np.ndarray:
    """The classic robot. The voice is cut into overlapping slices and each slice loses its phase,
    which leaves the vowels and consonants but puts all of it on one note: the slice rate."""
    hop = max(16, int(round(rate / hz)))
    size = 1 << int(np.ceil(np.log2(max(4 * hop, 512))))
    window = np.hanning(size).astype(np.float32)
    padded = np.concatenate([np.zeros(size, np.float32), samples, np.zeros(size, np.float32)])
    out = np.zeros(len(padded), np.float32)
    weight = np.zeros(len(padded), np.float32)
    for start in range(0, len(padded) - size, hop):
        spectrum = np.abs(np.fft.rfft(padded[start:start + size] * window))
        pulse = np.fft.fftshift(np.fft.irfft(spectrum, size)).astype(np.float32) * window
        out[start:start + size] += pulse
        weight[start:start + size] += window * window
    wet = (out / np.maximum(weight, 1e-3))[size:size + len(samples)]
    # The flat version comes out quieter or louder than the voice: bring it to the same level.
    level = np.sqrt(np.mean(samples ** 2) + 1e-9) / np.sqrt(np.mean(wet ** 2) + 1e-9)
    return (1 - amount) * samples + amount * wet * min(level, 4.0)


def ring(samples: np.ndarray, rate: int, amount: float, hz: float) -> np.ndarray:
    t = np.arange(len(samples)) / rate
    return (samples * ((1 - amount) + amount * np.sin(2 * np.pi * hz * t))).astype(np.float32)


def shimmer(samples: np.ndarray, rate: int, amount: float) -> np.ndarray:
    """Two copies a few thousandths of a second behind, drifting: a swirl around the voice."""
    n = np.arange(len(samples))
    t = n / rate
    a = _read(samples, n - (0.007 + 0.003 * np.sin(2 * np.pi * 0.9 * t)) * rate)
    b = _read(samples, n - (0.013 + 0.004 * np.sin(2 * np.pi * 0.6 * t + 2.0)) * rate)
    return samples + amount * 0.6 * (a + b * 0.7)


def crush(samples: np.ndarray, amount: float) -> np.ndarray:
    """Fewer steps of loudness and fewer samples a second, like an 8-bit console."""
    levels = 2.0 ** (15 - 11 * amount)
    out = np.round(samples * levels) / levels
    hold = 1 + int(round(amount * 5))
    if hold > 1:
        out = np.repeat(out[::hold], hold)[: len(samples)]
        if len(out) < len(samples):
            out = np.concatenate([out, np.zeros(len(samples) - len(out), np.float32)])
    return out.astype(np.float32)


def tiny(samples: np.ndarray, rate: int, amount: float) -> np.ndarray:
    """A narrow band with a nasal bump, pushed a little too hard: a very small loudspeaker."""
    from scipy.signal import butter, sosfilt

    low = 250 + 450 * amount
    high = min(rate / 2 - 200, 4200 - 1200 * amount)
    band = sosfilt(butter(2, [low, high], btype="bandpass", fs=rate, output="sos"), samples)
    bump = sosfilt(butter(1, [1100, 2100], btype="bandpass", fs=rate, output="sos"), samples)
    wet = np.tanh((band + 0.6 * bump) * (1.6 + amount)) / np.tanh(1.6 + amount)
    return ((1 - amount) * samples + amount * wet).astype(np.float32)


def echo(samples: np.ndarray, rate: int, amount: float) -> np.ndarray:
    delay = int(0.17 * rate)
    out = np.concatenate([samples, np.zeros(delay * 3, np.float32)])
    for i, gain in enumerate((0.55, 0.28, 0.12), start=1):
        out[delay * i: delay * i + len(samples)] += samples * gain * amount
    return out


def reverb(samples: np.ndarray, rate: int, amount: float) -> np.ndarray:
    """A small room: the voice smeared with a short burst of fading noise."""
    from scipy.signal import fftconvolve

    length = int((0.12 + 0.45 * amount) * rate)
    noise = np.random.default_rng(7).standard_normal(length).astype(np.float32)
    room = noise * np.exp(-np.linspace(0, 6.5, length)).astype(np.float32)
    room /= np.sqrt(np.sum(room ** 2)) + 1e-9
    wet = fftconvolve(samples, room).astype(np.float32)
    dry = np.concatenate([samples, np.zeros(len(wet) - len(samples), np.float32)])
    return dry + wet * (0.5 * amount)


def _tone(rate: int, seconds: float, start_hz: float, end_hz: float, square: float = 0.0) -> np.ndarray:
    n = max(8, int(seconds * rate))
    hz = np.linspace(start_hz, end_hz, n)
    phase = 2 * np.pi * np.cumsum(hz) / rate
    wave = np.sin(phase)
    if square:
        wave = (1 - square) * wave + square * np.sign(wave) * 0.6
    fade = max(2, min(n // 2, int(0.006 * rate)))
    envelope = np.ones(n)
    envelope[:fade] = np.linspace(0, 1, fade)
    envelope[-fade:] = np.linspace(1, 0, fade)
    return (wave * envelope).astype(np.float32)


def _gap(rate: int, seconds: float) -> np.ndarray:
    return np.zeros(int(seconds * rate), np.float32)


def chirp(rate: int, style: str, where: str, seed: int) -> np.ndarray:
    """A little sound of its own, before ("start") or after ("end") the words. The droid's is made
    from the text, so the same sentence always gets the same burble."""
    top = rate / 2 - 500
    if style == "beep":
        notes = [(0.07, 880, 880), (0.03, 0, 0), (0.09, 1320, 1320)] if where == "start" else [(0.07, 1320, 1320), (0.03, 0, 0), (0.1, 880, 880)]
        parts = [_gap(rate, s) if not a else _tone(rate, s, min(a, top), min(b, top), 0.5) for s, a, b in notes]
    elif style == "droid":
        rng = np.random.default_rng(seed + (0 if where == "start" else 1))
        parts = []
        for _ in range(int(rng.integers(3, 6))):
            a = float(rng.uniform(700, 2600))
            b = a * float(rng.choice([0.6, 0.8, 1.0, 1.3, 1.7]))
            parts.append(_tone(rate, float(rng.uniform(0.04, 0.11)), min(a, top), min(b, top), 0.15))
            parts.append(_gap(rate, float(rng.uniform(0.01, 0.035))))
    else:
        parts = [_tone(rate, 0.11, 900, 1700)] if where == "start" else [_tone(rate, 0.07, 1500, 1100), _gap(rate, 0.025), _tone(rate, 0.12, 1300, 2100)]
    return np.concatenate(parts) * 0.22


def apply(samples: np.ndarray, rate: int, effects: dict | None, text: str = "") -> np.ndarray:
    """Runs int16 samples through the effects and hands int16 samples back. The pitch is expected to
    be compensated already (see pitch_factor): this plays the samples faster or slower."""
    e = clean(effects)
    x = samples.astype(np.float32) / 32768.0
    if len(x) == 0:
        return samples
    x = repitch(x, pitch_factor(e))
    if e["warble"]:
        x = warble(x, rate, e["warble"])
    if e["robot"]:
        x = robotize(x, rate, e["robot"], e["robotHz"])
    if e["shimmer"]:
        x = shimmer(x, rate, e["shimmer"])
    if e["ring"]:
        x = ring(x, rate, e["ring"], e["ringHz"])
    if e["chirps"] != "off":
        seed = zlib.crc32(text.encode("utf-8"))
        pause = _gap(rate, 0.09)
        before = [chirp(rate, e["chirpStyle"], "start", seed), pause] if e["chirps"] in ("start", "both") else []
        after = [pause, chirp(rate, e["chirpStyle"], "end", seed)] if e["chirps"] in ("end", "both") else []
        x = np.concatenate([*before, x, *after])
    if e["crush"]:
        x = crush(x, e["crush"])
    if e["tiny"]:
        x = tiny(x, rate, e["tiny"])
    if e["echo"]:
        x = echo(x, rate, e["echo"])
    if e["reverb"]:
        x = reverb(x, rate, e["reverb"])
    # As loud as the plain voice would be. Peaks that stick out are rounded off instead of clipped.
    loud = float(np.sqrt(np.mean((samples.astype(np.float32) / 32768.0) ** 2)))
    now = float(np.sqrt(np.mean(x ** 2)))
    if now > 1e-6 and loud > 1e-6:
        x = x * min(loud / now, 4.0)
    knee = 0.8
    over = np.abs(x) > knee
    if over.any():
        x = np.where(over, np.sign(x) * (knee + (0.98 - knee) * np.tanh((np.abs(x) - knee) / (0.98 - knee))), x)
    return np.clip(x * 32767.0, -32768, 32767).astype(np.int16)
