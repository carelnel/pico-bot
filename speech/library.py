"""The voice library: Piper voices on Hugging Face, to look through, listen to and download.

Two shelves:
  - Piper's own collection (rhasspy/piper-voices): the list, each voice's model card (who recorded
    it, the data's licence, how it was trained) and a recorded sample for every speaker.
  - Voices other people have published on Hugging Face under the "piper" tag. Anybody can upload
    there, so everything about them is treated as untrusted: their text is only ever handed on as
    plain text, only the two voice files are ever fetched, the settings file is checked line by
    line, and the model file is read through (inspect_onnx) before it is put with the voices.

Nothing here talks to any address but huggingface.co and the hosts it stores its files on.
"""
import hashlib
import json
import logging
import mmap
import os
import re
import shutil
import threading
import time
import uuid
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote, urljoin, urlparse

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel

log = logging.getLogger("pico-bot-speech")

HF = "https://huggingface.co"
OFFICIAL = "rhasspy/piper-voices"
MAX_VOICE_BYTES = 400_000_000
MAX_SAMPLE_BYTES = 4_000_000
MAX_CONFIG_BYTES = 1_000_000
# Room that is left on the disk after a download: Whisper models and recordings need some too.
KEEP_FREE_BYTES = 300_000_000

REPO = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.\-]{0,95}/[A-Za-z0-9_][A-Za-z0-9_.\-]{0,95}$")
REVISION = re.compile(r"^[0-9a-f]{40}$")
REPO_PATH = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_+\-.=() ]*(/[A-Za-z0-9_][A-Za-z0-9_+\-.=() ]*){0,7}$")
AUDIO = {"mp3": "audio/mpeg", "wav": "audio/wav", "ogg": "audio/ogg", "opus": "audio/ogg", "flac": "audio/flac", "m4a": "audio/mp4"}
VOICE_KEY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_+\-.]{0,79}$")


def repo_id(value: str) -> str:
    if not REPO.match(value or "") or ".." in value:
        raise HTTPException(400, "That isn't the name of a Hugging Face repository.")
    return value


def repo_path(value: str) -> str:
    if not REPO_PATH.match(value or "") or ".." in value or len(value) > 300:
        raise HTTPException(400, "That isn't a file in the repository.")
    return value


# --- Talking to Hugging Face -------------------------------------------------------------------

def hf_host(host: str | None) -> bool:
    """Hugging Face itself, or one of the hosts it keeps its big files on."""
    host = (host or "").lower()
    return host == "huggingface.co" or host.endswith((".huggingface.co", ".hf.co"))


def hf_open(url: str, timeout: float = 30):
    """A GET to Hugging Face that follows redirects itself, and only to Hugging Face's own hosts."""
    import requests

    for _ in range(6):
        parsed = urlparse(url)
        if parsed.scheme != "https" or not hf_host(parsed.hostname):
            raise HTTPException(502, "Hugging Face sent the download somewhere unexpected, so it was stopped.")
        try:
            response = requests.get(url, stream=True, timeout=timeout, allow_redirects=False, headers={"user-agent": "pico-bot-speech"})
        except requests.RequestException:
            raise HTTPException(503, "Couldn't reach huggingface.co. Is the server online?")
        if response.status_code not in (301, 302, 303, 307, 308):
            return response
        target = response.headers.get("location")
        response.close()
        if not target:
            break
        url = urljoin(url, target)
    raise HTTPException(502, "Hugging Face redirected too many times.")


def hf_bytes(url: str, limit: int) -> bytes:
    """A small file or an answer of Hugging Face's API, never more than `limit` bytes of it."""
    import requests

    with hf_open(url) as response:
        if response.status_code == 404:
            raise HTTPException(404, "Hugging Face doesn't have that (any more).")
        if response.status_code in (401, 403):
            raise HTTPException(400, "Hugging Face wants a login for that, so it can't be fetched from here.")
        if response.status_code == 429:
            raise HTTPException(503, "Hugging Face is asking for a pause. Try again in a minute.")
        if response.status_code != 200:
            raise HTTPException(502, f"Hugging Face answered {response.status_code}.")
        data = b""
        try:
            for chunk in response.iter_content(1 << 16):
                data += chunk
                if len(data) > limit:
                    raise HTTPException(400, "That file is bigger than it should be.")
        except requests.RequestException:
            raise HTTPException(503, "The connection to huggingface.co dropped.")
        return data


def hf_json(path: str, limit: int = 8_000_000):
    try:
        return json.loads(hf_bytes(f"{HF}{path}", limit))
    except ValueError:
        raise HTTPException(502, "Hugging Face answered with something unreadable.")


def resolve_url(repo: str, revision: str, path: str) -> str:
    return f"{HF}/{repo}/resolve/{quote(revision)}/{quote(path)}"


# --- Reading a model file before trusting it ---------------------------------------------------
# A Piper voice is an ONNX file: a list of sums for the computer to do, with the numbers to do them
# on. It is data, not a program, but two things in the format reach outside the file: numbers kept
# in another file (the model then names a path on this machine), and operations from add-on
# libraries. A Piper voice needs neither, so a file that has either is refused. The format is
# protocol buffers; what is read here is only its outline, never the numbers.

STANDARD_DOMAINS = {"", "ai.onnx", "ai.onnx.ml"}


def _varint(buf, at: int, end: int):
    value = shift = 0
    while True:
        if at >= end or shift > 63:
            raise ValueError("cut short")
        byte = buf[at]
        at += 1
        value |= (byte & 0x7F) << shift
        if not byte & 0x80:
            return value, at
        shift += 7


def _fields(buf, at: int, end: int):
    """Every field of one message: (number, wire type, value or (start, end) of its bytes)."""
    while at < end:
        tag, at = _varint(buf, at, end)
        number, wire = tag >> 3, tag & 7
        if wire == 0:
            value, at = _varint(buf, at, end)
            yield number, wire, value
        elif wire == 1:
            at += 8
            yield number, wire, None
        elif wire == 5:
            at += 4
            yield number, wire, None
        elif wire == 2:
            size, at = _varint(buf, at, end)
            if at + size > end:
                raise ValueError("cut short")
            yield number, wire, (at, at + size)
            at += size
        else:
            raise ValueError("not a model file")
        if at > end:
            raise ValueError("cut short")


def _text(buf, span) -> str:
    return bytes(buf[span[0] : span[1]]).decode("utf-8", "replace")


class _Seen:
    def __init__(self):
        self.nodes = 0
        self.inputs = []
        self.ops = set()


def _tensor(buf, span):
    for number, wire, value in _fields(buf, *span):
        if number == 13 and wire == 2:
            raise ValueError("it keeps its numbers in another file")
        if number == 14 and wire == 0 and value != 0:
            raise ValueError("it keeps its numbers in another file")


def _attribute(buf, span, seen, depth):
    for number, wire, value in _fields(buf, *span):
        if wire != 2:
            continue
        if number in (5, 10):
            _tensor(buf, value)
        elif number in (6, 11):
            _graph(buf, value, seen, depth + 1)
        elif number in (22, 23):  # a sparse tensor: its values and where they go
            for n, w, v in _fields(buf, *value):
                if w == 2 and n in (1, 2):
                    _tensor(buf, v)


def _node(buf, span, seen, depth):
    seen.nodes += 1
    if seen.nodes > 500_000:
        raise ValueError("it is far bigger than a voice")
    for number, wire, value in _fields(buf, *span):
        if wire != 2:
            continue
        if number == 7:
            domain = _text(buf, value)
            if domain not in STANDARD_DOMAINS:
                raise ValueError(f"it needs an add-on library ({domain[:40]})")
        elif number == 4:
            seen.ops.add(_text(buf, value)[:40])
        elif number == 5:
            _attribute(buf, value, seen, depth)


def _graph(buf, span, seen, depth=0):
    if depth > 16:
        raise ValueError("it is nested too deeply")
    for number, wire, value in _fields(buf, *span):
        if wire != 2:
            continue
        if number == 1:
            _node(buf, value, seen, depth)
        elif number == 5:
            _tensor(buf, value)
        elif number == 15:
            for n, w, v in _fields(buf, *value):
                if w == 2 and n in (1, 2):
                    _tensor(buf, v)
        elif number == 11 and depth == 0:
            for n, w, v in _fields(buf, *value):
                if n == 1 and w == 2:
                    seen.inputs.append(_text(buf, v)[:60])


def inspect_onnx(path: Path) -> dict:
    """Reads a model file's outline. Raises ValueError, with the reason in plain words, when it is
    not a Piper voice or reaches outside itself."""
    seen = _Seen()
    graphs = 0
    try:
        with open(path, "rb") as handle, mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as buf:
            for number, wire, value in _fields(buf, 0, len(buf)):
                if wire != 2:
                    continue
                if number == 7:
                    graphs += 1
                    _graph(buf, value, seen)
                elif number == 8:  # which sets of operations it uses
                    for n, w, v in _fields(buf, *value):
                        if n == 1 and w == 2 and _text(buf, v) not in STANDARD_DOMAINS:
                            raise ValueError(f"it needs an add-on library ({_text(buf, v)[:40]})")
                elif number == 25:
                    raise ValueError("it brings its own operations")
    except (IndexError, OverflowError, RecursionError):
        raise ValueError("it is not a model file")
    except ValueError as reason:
        # An empty file cannot be opened this way at all.
        raise ValueError("it is not a model file" if "mmap" in str(reason) else str(reason))
    except OSError as error:
        raise ValueError(f"it could not be read ({error})")
    if graphs != 1 or not seen.nodes:
        raise ValueError("it is not a model file")
    # Every Piper voice is asked the same way: the sounds to say, how many, and how to say them.
    if not {"input", "input_lengths", "scales"} <= set(seen.inputs):
        raise ValueError("it is a model, but not a Piper voice")
    return {"nodes": seen.nodes, "inputs": seen.inputs}


ESPEAK_VOICE = re.compile(r"^[A-Za-z][A-Za-z0-9_+\-]{0,39}$")


def strict_voice_config(data: bytes) -> dict:
    """A settings file (.onnx.json) from a stranger. Besides being a Piper voice's settings at all,
    nothing in it may be usable as a path: Piper looks things up by some of these names."""
    try:
        config = json.loads(data)
        rate = int(config["audio"]["sample_rate"])
        ids = config["phoneme_id_map"]
    except Exception:
        raise HTTPException(400, "Its .onnx.json isn't a Piper voice's settings file.")
    if not isinstance(config, dict) or not isinstance(ids, dict) or not 8000 <= rate <= 48000 or not 1 <= len(ids) <= 5000:
        raise HTTPException(400, "Its .onnx.json isn't a Piper voice's settings file.")
    espeak = config.get("espeak") or {}
    if not isinstance(espeak, dict) or not ESPEAK_VOICE.match(str(espeak.get("voice", "en"))):
        raise HTTPException(400, "Its settings name a language in a way Piper's own voices never do, so it was refused.")
    if str(config.get("phoneme_type", "espeak")) not in ("espeak", "text", "pinyin", "hebrew", "japanese", "thai", "lithuanian", "rules"):
        raise HTTPException(400, "It needs a kind of pronunciation this Piper doesn't have.")
    speakers = config.get("num_speakers", 1)
    if not isinstance(speakers, int) or not 1 <= speakers <= 5000 or not isinstance(config.get("speaker_id_map") or {}, dict):
        raise HTTPException(400, "Its .onnx.json isn't a Piper voice's settings file.")
    for name in ("lexicon_path", "espeak_data_dir", "model_path"):
        if name in config:
            raise HTTPException(400, "Its settings point at files on this server, so it was refused.")
    return config


# --- Words from strangers ----------------------------------------------------------------------

def plain(text, limit: int = 200) -> str:
    """One line of somebody else's text: no control characters, no markup, not too long."""
    text = re.sub(r"[\x00-\x1f\x7f]+", " ", str(text or ""))
    return re.sub(r"\s+", " ", text).strip()[:limit]


def readme_text(markdown: str, limit: int = 6000) -> str:
    """A repository's README as plain text: no front matter, no HTML, no pictures, no code blocks.
    Whatever is left is shown as text, never as a page."""
    text = markdown.replace("\r\n", "\n")
    text = re.sub(r"\A---\n.*?\n---\n", "", text, count=1, flags=re.S)
    text = re.sub(r"```.*?```", "", text, flags=re.S)
    text = re.sub(r"<(script|style|table)\b.*?</\1>", "", text, flags=re.S | re.I)
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", text)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>\n]{0,300}>", "", text)
    text = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", "", text)
    text = re.sub(r"^\s*\|?[\s:|-]{3,}\|?\s*$", "", text, flags=re.M)  # table rules
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text if len(text) <= limit else text[:limit].rsplit(" ", 1)[0] + " …"


LICENCES = {
    "cc0-1.0": "CC0 (public domain)", "cc-by-4.0": "CC BY 4.0", "cc-by-3.0": "CC BY 3.0", "cc-by-sa-4.0": "CC BY-SA 4.0", "cc-by-sa-3.0": "CC BY-SA 3.0",
    "cc-by-nc-4.0": "CC BY-NC 4.0", "cc-by-nc-sa-4.0": "CC BY-NC-SA 4.0", "cc-by-nc-nd-4.0": "CC BY-NC-ND 4.0", "cc-by-nd-4.0": "CC BY-ND 4.0",
    "mit": "MIT", "apache-2.0": "Apache 2.0", "gpl-3.0": "GPL 3.0", "agpl-3.0": "AGPL 3.0", "lgpl-3.0": "LGPL 3.0", "bsd-3-clause": "BSD", "unlicense": "Unlicense",
    "openrail": "OpenRAIL", "cc": "Creative Commons", "other": "Its own terms",
}


# Language codes a repository's tags may carry (those of Piper's own collection are added to these).
COMMON_LANGUAGES = {"en", "de", "fr", "es", "it", "pt", "nl", "af", "pl", "ru", "uk", "tr", "ar", "hi", "zh", "ja", "ko", "sv", "da", "no", "fi", "el", "he", "cs", "hu", "ro", "id", "vi", "th", "sw", "zu", "xh", "st", "tn", "yo", "ha", "ig", "am", "so", "ms", "tl", "km", "my", "lo", "mn", "uz", "az", "be", "bs", "hr", "mk", "mt", "ga", "gd", "gl", "pa", "or", "as", "ps", "ckb"}


def short_licence(text: str) -> str:
    """The same licence under one name, however its card spells it."""
    t = re.sub(r"[\s_]+", " ", (text or "").lower().replace("-", " "))
    if re.search(r"cc0|public domain", t):
        return "Public domain"
    m = re.search(r"(?:cc |creative commons |^)(?:by|attribution)((?: ?(?:nc|sa|nd|noncommercial|sharealike|noderivs))*)(?: (\d\.\d))?", t)
    if m and ("cc" in t or "creative" in t or "attribution" in t):
        parts = "".join("-" + {"noncommercial": "NC", "sharealike": "SA", "noderivs": "ND"}.get(p, p.upper()) for p in m.group(1).split())
        return f"CC BY{parts}{' ' + m.group(2) if m.group(2) else ''}"
    if "apache" in t:
        return "Apache 2.0"
    return text if len(text) <= 28 else text[:27].rstrip() + "…"


# Where a voice that is not from Piper's collection can have come from: somebody's page on Hugging
# Face (through the library), a link the person pasted, or files the person uploaded.
OUTSIDE = ("community", "link", "upload")
# File names that say nothing about the voice in them.
NAMELESS = ("model", "voice", "output", "final", "checkpoint", "export", "tts", "piper", "onnx")


def voice_title(repo: str, path: str, fallback: str) -> str:
    """What to call a published voice: its file's name, or its repository's when the file is
    only called "model"."""
    stem = path.rsplit("/", 1)[-1]
    stem = stem[: -len(".onnx")] if stem.endswith(".onnx") else stem
    if not stem or stem.lower() in NAMELESS:
        stem = repo.split("/")[-1] if "/" in repo else ""
    return plain(stem, 80) or fallback


def licence_use(text: str) -> str:
    """What a licence line allows, as far as its wording tells: "open" (anything, perhaps with
    credit), "noncommercial" (not for business), or "unclear"."""
    t = (text or "").lower()
    if not t.strip():
        return "unclear"
    if re.search(r"non-?commercial|by-nc|\bnc\b|not licensed for commercial|all rights reserved", t):
        return "noncommercial"
    if re.search(r"\bnone\b|unknown|without a licen|no licen|^see |other|its own terms", t):
        return "unclear"
    if re.search(r"cc0|public domain|creativecommons|cc[ -]by|attribution|apache|\bmit\b|unlicense|gpl|bsd|openrail|open rail|unrestricted", t):
        return "open"
    return "unclear"


def parse_card(card: str) -> dict:
    """What a model card of Piper's collection says, pulled apart: the data it was trained on, that
    data's licence, and the notes."""
    text = card.replace("\r\n", "\n")
    licence = dataset = ""
    licence_url = ""
    for line in text.split("\n"):
        m = re.match(r"^\s*[*-]\s*(URL|Licen[sc]e)\s*:\s*(.+)$", line, re.I)
        if not m:
            continue
        value = m.group(2).strip()
        if m.group(1).lower() == "url":
            if not dataset and re.match(r"^https?://\S+$", value):
                dataset = value
            elif licence and not licence_url and re.match(r"^https?://\S+$", value):
                licence_url = value
        elif not licence:
            licence = value
    shown = re.sub(r"\*\*|`", "", licence)
    link = re.match(r"^(https?://\S+|www\.\S+)$", shown)
    if link:
        licence_url = shown if shown.startswith("http") else f"https://{shown}"
        m = re.search(r"creativecommons\.org/licenses/([a-z-]+)/([\d.]+)", shown)
        shown = f"CC {m.group(1).upper()} {m.group(2)}" if m else ("Apache 2.0" if "apache.org" in shown else ("Unlicense" if "unlicense" in shown else "See the licence page"))
    if shown.lower() in ("see url", "see dataset url", "see license file", "unknown", ""):
        use, shown = "unclear", ("Not stated" if not shown or shown.lower() == "unknown" else "See the dataset's page")
    else:
        use = licence_use(licence if not link else shown + " " + licence)
    notes = ""
    m = re.search(r"^##\s*Training\s*\n(.*?)(?=^##\s|\Z)", text, re.M | re.S)
    if m:
        notes = re.sub(r"\s+", " ", re.sub(r"[*`]", "", m.group(1))).strip()[:600]
    return {"licence": plain(shown, 300), "short": short_licence(plain(shown, 300)), "licenceUrl": plain(licence_url, 300), "use": use, "datasetUrl": plain(dataset, 300), "notes": notes, "text": readme_text(text, 12000)}


# --- The library itself ------------------------------------------------------------------------

class Library:
    def __init__(self, data: Path, voices_dir: Path, catalog, installed, forget):
        self.dir = data / "library"
        self.dir.mkdir(parents=True, exist_ok=True)
        self.voices_dir = voices_dir
        self.catalog = catalog  # Piper's voices.json, as server.py already keeps it
        self.installed = installed
        self.forget = forget
        self.lock = threading.Lock()
        self.cards = self._load_cards()
        self.filling = False
        self.samples: "OrderedDict[str, bytes]" = OrderedDict()
        self.searches: dict = {}
        self.jobs: "OrderedDict[str, dict]" = OrderedDict()
        self.worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="voice-download")

    # Model cards, kept on the disk: they only change when the voice does.
    def _load_cards(self) -> dict:
        try:
            cards = json.loads((self.dir / "cards.json").read_text())
            return cards if isinstance(cards, dict) else {}
        except Exception:
            return {}

    def _save_cards(self):
        part = self.dir / "cards.json.part"
        part.write_text(json.dumps(self.cards))
        part.replace(self.dir / "cards.json")

    @staticmethod
    def _file(voice: dict, ending: str):
        return next(((path, f) for path, f in (voice.get("files") or {}).items() if path.endswith(ending)), (None, {}))

    def card(self, key: str, fetch: bool = True):
        voice = (self.catalog() or {}).get(key)
        if not voice:
            return None
        path, info = self._file(voice, "MODEL_CARD")
        stamp = info.get("md5_digest") or "none"
        with self.lock:
            kept = self.cards.get(key)
        if kept and kept.get("stamp") == stamp:
            return kept
        if not fetch:
            return None
        card = {"licence": "Not stated", "short": "Not stated", "licenceUrl": "", "use": "unclear", "datasetUrl": "", "notes": "", "text": ""}
        if path:
            card = parse_card(hf_bytes(resolve_url(OFFICIAL, "main", path), 200_000).decode("utf-8", "replace"))
        card["stamp"] = stamp
        with self.lock:
            self.cards[key] = card
        return card

    def fill_cards(self):
        """Fetches the cards nobody has opened yet, a few at a time, so the list can show every
        voice's licence. About two hundred small files, once."""
        with self.lock:
            if self.filling:
                return
            self.filling = True

        def run():
            try:
                missing = [key for key in (self.catalog() or {}) if not self.card(key, fetch=False)]
                if not missing:
                    return
                failed = 0

                def one(key):
                    nonlocal failed
                    if failed > 5:
                        return
                    try:
                        self.card(key)
                    except Exception:
                        failed += 1

                with ThreadPoolExecutor(max_workers=4) as pool:
                    list(pool.map(one, missing))
                with self.lock:
                    self._save_cards()
            except Exception:
                log.exception("Fetching the voices' model cards failed")
            finally:
                # Asked again at the next look, but not more than once a minute when offline.
                time.sleep(60 if any(not self.card(k, fetch=False) for k in (self.catalog() or {})) else 0)
                with self.lock:
                    self.filling = False

        threading.Thread(target=run, daemon=True, name="voice-cards").start()

    def source_of(self, key: str) -> dict:
        try:
            source = json.loads((self.voices_dir / f"{key}.source.json").read_text())
            return source if isinstance(source, dict) else {}
        except Exception:
            return {}

    def disk(self) -> dict:
        used = sum(p.stat().st_size for p in self.voices_dir.glob("*.onnx"))
        return {"freeMb": round(shutil.disk_usage(self.voices_dir).free / 1e6), "voicesMb": round(used / 1e6)}

    def official(self) -> dict:
        catalog = self.catalog() or {}
        installed = set(self.installed())
        out = []
        for key, v in catalog.items():
            lang = v.get("language") or {}
            _, model = self._file(v, ".onnx")
            card = self.card(key, fetch=False)
            speakers = v.get("speaker_id_map") or {}
            out.append({
                "key": key,
                "name": v.get("name", key),
                "quality": v.get("quality"),
                "language": lang.get("code"),
                "family": lang.get("family"),
                "languageName": lang.get("name_english"),
                "nativeName": lang.get("name_native"),
                "region": lang.get("country_english"),
                "speakers": v.get("num_speakers", 1),
                "speakerNames": sorted(speakers, key=lambda s: speakers[s]),
                "sizeMb": round(model.get("size_bytes", 0) / 1e6),
                "installed": key in installed,
                "licence": card.get("short", card["licence"]) if card else None,
                "use": card["use"] if card else None,
            })
        out.sort(key=lambda v: (v.get("languageName") or "", v.get("region") or "", v["name"], v.get("quality") or ""))
        if catalog:
            self.fill_cards()
        # Where a voice came from is what its note on the disk says, not what its name looks like:
        # a voice somebody published stays theirs even when Piper's collection has one of that name.
        sources = {key: self.source_of(key) for key in installed}
        elsewhere = {key for key, source in sources.items() if source.get("source") in OUTSIDE}
        for v in out:
            v["installed"] = v["key"] in installed and v["key"] not in elsewhere
            if v["installed"]:
                v["addedAt"] = sources[v["key"]].get("addedAt")
        mine = [self._other(key, sources[key]) for key in sorted((installed - set(catalog)) | elsewhere)]
        return {"voices": out, "others": mine, "disk": self.disk(), "online": bool(catalog), "cardsReady": all(v["licence"] is not None for v in out)}

    def _other(self, key: str, source: dict) -> dict:
        """A voice on the server that is not from Piper's collection: where it came from, and what
        its own settings file says it is."""
        kind = source.get("source") if source.get("source") in OUTSIDE else "yours"
        repo = plain(source.get("repo"), 200) if kind == "community" else ""
        info = {
            "key": key,
            "title": voice_title(repo, str(source.get("path") or ""), key) if repo else key,
            "sizeMb": round((self.voices_dir / f"{key}.onnx").stat().st_size / 1e6),
            "source": kind,
            "repo": repo or None,
            "author": plain(source.get("author") or repo.split("/")[0], 96) if repo else None,
            "host": plain(source.get("host"), 100) if kind == "link" else None,
            "licence": plain(source.get("licence"), 80) or None,
            "use": source.get("use") if source.get("use") in ("open", "noncommercial", "unclear") else None,
            "addedAt": source.get("addedAt") if isinstance(source.get("addedAt"), int) else None,
            "speakers": 1,
            "speakerNames": [],
        }
        try:
            config = json.loads((self.voices_dir / f"{key}.onnx.json").read_text())
            lang = config.get("language") if isinstance(config.get("language"), dict) else {}
            speakers = config.get("speaker_id_map") if isinstance(config.get("speaker_id_map"), dict) else {}
            info.update(
                language=plain(lang.get("code") or (config.get("espeak") or {}).get("voice"), 20) or None,
                quality=plain((config.get("audio") or {}).get("quality"), 20) or None,
                speakers=max(1, int(config.get("num_speakers") or 1)),
                speakerNames=[plain(name, 40) for name in sorted(speakers, key=lambda n: speakers[n])][:300],
            )
        except Exception:
            pass
        return info

    def sample(self, key: str, speaker: int) -> bytes:
        voice = (self.catalog() or {}).get(key)
        if not voice:
            raise HTTPException(404, "No such voice in Piper's collection.")
        if not 0 <= speaker < max(1, int(voice.get("num_speakers", 1))):
            raise HTTPException(400, "This voice has no such speaker.")
        path, _ = self._file(voice, ".onnx")
        return self._sample(f"{OFFICIAL}@main/{path.rsplit('/', 1)[0]}/samples/speaker_{speaker}.mp3", resolve_url(OFFICIAL, "main", f"{path.rsplit('/', 1)[0]}/samples/speaker_{speaker}.mp3"))

    def _sample(self, cache_key: str, url: str) -> bytes:
        with self.lock:
            if cache_key in self.samples:
                self.samples.move_to_end(cache_key)
                return self.samples[cache_key]
        data = hf_bytes(url, MAX_SAMPLE_BYTES)
        with self.lock:
            self.samples[cache_key] = data
            while len(self.samples) > 40:
                self.samples.popitem(last=False)
        return data

    # --- voices other people published ---------------------------------------------------------

    @staticmethod
    def _pairs(siblings) -> list:
        """The voices in a list of files: every .onnx with its .onnx.json next to it."""
        names = {s.get("rfilename"): s for s in siblings or [] if isinstance(s.get("rfilename"), str)}
        return sorted(name for name in names if name.endswith(".onnx") and f"{name}.json" in names and REPO_PATH.match(name) and ".." not in name)

    @staticmethod
    def _licence(card: dict, tags: list) -> tuple:
        """The licence its publisher chose on Hugging Face. Nobody checks that choice."""
        raw = card.get("license") if isinstance(card, dict) else None
        raw = raw[0] if isinstance(raw, list) and raw else raw
        if not raw:  # a search result has no card, only the tags made from it
            raw = next((t[len("license:"):] for t in tags if t.startswith("license:")), "")
        raw = plain(raw, 60).lower()
        name = plain(card.get("license_name"), 80) if isinstance(card, dict) and raw == "other" else ""
        shown = name or LICENCES.get(raw, raw.upper() if raw else "")
        return shown or "Not stated", licence_use(raw if raw != "other" else "other")

    def _summary(self, model: dict) -> dict:
        card = model.get("cardData") if isinstance(model.get("cardData"), dict) else {}
        tags = [t for t in model.get("tags") or [] if isinstance(t, str)]
        licence, use = self._licence(card, tags)
        languages = card.get("language") or []
        languages = [languages] if isinstance(languages, str) else languages
        if not languages:
            known = {str((v.get("language") or {}).get("family")) for v in (self.catalog() or {}).values()} | COMMON_LANGUAGES
            languages = [t for t in tags if t in known]
        repo = str(model.get("id", ""))
        return {
            "repo": repo,
            "author": plain(repo.split("/")[0], 96),
            "name": plain(repo.split("/")[-1], 96),
            "licence": licence,
            "use": use,
            "languages": [plain(code, 12) for code in languages if isinstance(code, str)][:8],
            "downloads": int(model.get("downloads") or 0),
            "likes": int(model.get("likes") or 0),
            "updated": plain(model.get("lastModified"), 30),
            "voices": len(self._pairs(model.get("siblings"))),
            "samples": sum(1 for s in model.get("siblings") or [] if str(s.get("rfilename", "")).rsplit(".", 1)[-1].lower() in AUDIO),
        }

    def search(self, q: str, language: str, sort: str) -> dict:
        q = plain(q, 80)
        language = language if re.match(r"^[a-z]{2,3}$", language or "") else ""
        sort = sort if sort in ("downloads", "likes", "lastModified") else "downloads"
        cache_key = (q.lower(), language, sort)
        kept = self.searches.get(cache_key)
        if kept and time.time() - kept[0] < 600:
            return kept[1]
        query = f"filter=piper&sort={sort}&direction=-1&limit=100&full=true"
        if language:
            query += f"&filter={language}"
        if q:
            query += f"&search={quote(q)}"
        found = hf_json(f"/api/models?{query}", 30_000_000)
        out = []
        for model in found if isinstance(found, list) else []:
            if not isinstance(model, dict) or model.get("private") or model.get("disabled") or model.get("gated") or model.get("id") == OFFICIAL:
                continue
            if not REPO.match(str(model.get("id", ""))):
                continue
            summary = self._summary(model)
            # Without a .onnx and its .onnx.json it is training material or another program's format.
            if summary["voices"]:
                out.append(summary)
        result = {"results": out, "skipped": (len(found) if isinstance(found, list) else 0) - len(out)}
        if len(self.searches) > 60:
            self.searches.clear()
        self.searches[cache_key] = (time.time(), result)
        return result

    def key_for(self, repo: str, path: str) -> str:
        """The name a published voice gets on this server. One that would take the name of a voice
        from Piper's own collection (or of somebody else's voice) gets its publisher's name added.
        A file with a name that says nothing ("model.onnx") is called after its repository."""
        # A voice that is here already keeps the name it was given, whatever the rule is today.
        for note in self.voices_dir.glob("*.source.json"):
            key = note.name[: -len(".source.json")]
            source = self.source_of(key)
            if source.get("repo") == repo and source.get("path") == path and source.get("source") == "community" and (self.voices_dir / f"{key}.onnx").exists():
                return key
        stem = re.sub(r"[^A-Za-z0-9_+\-.]", "_", voice_title(repo, path, "voice")).strip("._")[:60] or "voice"
        owner = re.sub(r"[^A-Za-z0-9_\-]", "_", repo.split("/")[0])[:18]
        taken = stem in (self.catalog() or {}) or stem.lower() in NAMELESS
        if not taken and (self.voices_dir / f"{stem}.onnx").exists():
            taken = self.source_of(stem).get("repo") != repo
        return f"{stem}-by-{owner}" if taken else stem

    def repo(self, repo: str, configs: bool = True) -> dict:
        repo_id(repo)
        model = hf_json(f"/api/models/{repo}?blobs=true&securityStatus=true")
        if not isinstance(model, dict) or model.get("id") != repo:
            raise HTTPException(404, "Hugging Face doesn't have that repository.")
        revision = str(model.get("sha", ""))
        if not REVISION.match(revision):
            raise HTTPException(502, "Hugging Face didn't say which version of the repository this is.")
        if model.get("private") or model.get("disabled") or model.get("gated"):
            raise HTTPException(400, "That repository is closed or asks for a login, so nothing can be fetched from it.")
        siblings = [s for s in model.get("siblings") or [] if isinstance(s, dict)]
        sizes = {s.get("rfilename"): s for s in siblings}
        status = model.get("securityRepoStatus") if isinstance(model.get("securityRepoStatus"), dict) else {}
        flagged = {plain(f.get("path") if isinstance(f, dict) else f, 300) for f in status.get("filesWithIssues") or []}
        installed = set(self.installed())
        voices = []
        for path in self._pairs(siblings)[:60]:
            key = self.key_for(repo, path)
            lfs = sizes[path].get("lfs") if isinstance(sizes[path].get("lfs"), dict) else {}
            voices.append({
                "file": path,
                "key": key,
                "bytes": int(sizes[path].get("size") or 0),
                "sizeMb": round(int(sizes[path].get("size") or 0) / 1e6),
                "sha256": lfs.get("sha256") if re.match(r"^[0-9a-f]{64}$", str(lfs.get("sha256", ""))) else None,
                "configBytes": int(sizes[f"{path}.json"].get("size") or 0),
                "installed": key in installed and self.source_of(key).get("repo") == repo,
                "flagged": path in flagged or f"{path}.json" in flagged,
            })
        if configs:
            def peek(voice):
                try:
                    if voice["configBytes"] > MAX_CONFIG_BYTES:
                        return
                    config = strict_voice_config(hf_bytes(resolve_url(repo, revision, f"{voice['file']}.json"), MAX_CONFIG_BYTES))
                    lang = config.get("language") if isinstance(config.get("language"), dict) else {}
                    speakers = config.get("speaker_id_map") or {}
                    voice.update(
                        language=plain(lang.get("code") or (config.get("espeak") or {}).get("voice"), 20),
                        quality=plain((config.get("audio") or {}).get("quality"), 20),
                        sampleRate=int(config["audio"]["sample_rate"]),
                        speakers=int(config.get("num_speakers") or 1),
                        speakerNames=[plain(name, 40) for name in sorted(speakers, key=lambda s: speakers[s])][:300],
                    )
                except HTTPException as error:
                    voice["problem"] = str(error.detail)
                except Exception:
                    voice["problem"] = "Its settings file couldn't be read."

            with ThreadPoolExecutor(max_workers=4) as pool:
                list(pool.map(peek, voices[:12]))
        samples = []
        for s in siblings:
            path = str(s.get("rfilename", ""))
            if path.rsplit(".", 1)[-1].lower() in AUDIO and REPO_PATH.match(path) and ".." not in path and 0 < int(s.get("size") or 0) <= MAX_SAMPLE_BYTES:
                samples.append({"path": path, "name": plain(path.rsplit("/", 1)[-1].rsplit(".", 1)[0].replace("_", " "), 60)})
        description = ""
        if "README.md" in sizes and int(sizes["README.md"].get("size") or 0) <= 400_000:
            try:
                description = readme_text(hf_bytes(resolve_url(repo, revision, "README.md"), 400_000).decode("utf-8", "replace"))
            except HTTPException:
                description = ""
        card = model.get("cardData") if isinstance(model.get("cardData"), dict) else {}
        datasets = card.get("datasets") or []
        base = card.get("base_model")
        return {
            **self._summary(model),
            "revision": revision,
            "url": f"{HF}/{repo}",
            "voiceList": voices,
            "moreVoices": max(0, len(self._pairs(siblings)) - len(voices)),
            "sampleList": samples[:24],
            "description": description,
            "tags": [plain(t, 40) for t in card.get("tags") or [] if isinstance(t, str)][:16],
            "datasets": [plain(d, 100) for d in ([datasets] if isinstance(datasets, str) else datasets) if isinstance(d, str)][:6],
            "baseModel": plain(base[0] if isinstance(base, list) and base else base, 100),
            "scanned": bool(status.get("scansDone")),
            "flagged": bool(flagged),
        }

    def community_sample(self, repo: str, path: str, revision: str):
        repo_id(repo)
        repo_path(path)
        ending = path.rsplit(".", 1)[-1].lower()
        if ending not in AUDIO or not REVISION.match(revision or ""):
            raise HTTPException(400, "That isn't a sound sample.")
        return self._sample(f"{repo}@{revision}/{path}", resolve_url(repo, revision, path)), AUDIO[ending]

    # --- downloads -----------------------------------------------------------------------------

    def job_list(self) -> list:
        with self.lock:
            return [dict(job) for job in self.jobs.values()]

    def _room(self, size: int):
        free = shutil.disk_usage(self.voices_dir).free
        if free < size + KEEP_FREE_BYTES:
            raise HTTPException(400, f"The server's disk has {round(free / 1e6)} MB free, which is not enough for this voice ({round(size / 1e6)} MB). Remove a voice you don't use first.")

    def start(self, source: str, key: str = "", repo: str = "", file: str = "") -> dict:
        if source == "official":
            voice = (self.catalog() or {}).get(key)
            if not voice:
                raise HTTPException(404, "No such voice in Piper's collection.")
            _, model = self._file(voice, ".onnx")
            label, total, ident = key, int(model.get("size_bytes") or 0), f"official:{key}"
        elif source == "community":
            repo_id(repo)
            repo_path(file)
            if not file.endswith(".onnx"):
                raise HTTPException(400, "Choose the voice's .onnx file.")
            key, label, total, ident = self.key_for(repo, file), file.rsplit("/", 1)[-1][: -len(".onnx")], 0, f"community:{repo}:{file}"
        else:
            raise HTTPException(400, "Unknown kind of voice.")
        with self.lock:
            for job in self.jobs.values():
                if job["ident"] == ident and job["state"] in ("waiting", "downloading", "checking"):
                    return dict(job)
            job = {"id": uuid.uuid4().hex[:12], "ident": ident, "source": source, "key": key, "label": label, "repo": repo or None, "state": "waiting", "bytes": 0, "total": total, "error": None, "at": time.time()}
            self.jobs[job["id"]] = job
            # Finished ones are kept for a while so the page can say how they ended.
            done = [j for j, other in self.jobs.items() if other["state"] in ("done", "failed", "stopped")]
            for old in done[:-12]:
                del self.jobs[old]
        self.worker.submit(self._run, job, file)
        return dict(job)

    def stop(self, job_id: str) -> dict:
        with self.lock:
            job = self.jobs.get(job_id)
            if not job:
                raise HTTPException(404, "No such download.")
            if job["state"] in ("waiting", "downloading", "checking"):
                job["stop"] = True
            return dict(job)

    def _run(self, job: dict, file: str):
        parts: list = []
        try:
            if job.get("stop"):
                raise InterruptedError()
            job["state"] = "downloading"
            if job["source"] == "official":
                self._get_official(job, parts)
            else:
                self._get_community(job, file, parts)
            self.forget(job["key"])
            job["state"] = "done"
        except InterruptedError:
            job["state"] = "stopped"
        except HTTPException as error:
            job.update(state="failed", error=str(error.detail))
        except Exception as error:  # a full disk, a dropped line
            log.exception("Downloading voice %s failed", job["key"])
            job.update(state="failed", error=f"It didn't work: {error}")
        finally:
            for part in parts:
                part.unlink(missing_ok=True)

    def _fetch(self, job: dict, url: str, target: Path, limit: int, expect: int = 0, md5: str = "", sha256: str = "", count: bool = True) -> int:
        """One file onto the disk, next to where it will live, counted as it comes in."""
        import requests

        digest = hashlib.md5() if md5 else (hashlib.sha256() if sha256 else None)
        size = 0
        try:
            with hf_open(url, timeout=60) as response:
                if response.status_code != 200:
                    raise HTTPException(502, f"Hugging Face answered {response.status_code} for {target.name.removesuffix('.part')}.")
                with open(target, "wb") as out:
                    for chunk in response.iter_content(1 << 18):
                        if job.get("stop"):
                            raise InterruptedError()
                        size += len(chunk)
                        if size > limit:
                            raise HTTPException(400, "That file is bigger than Hugging Face said it would be, so it was stopped.")
                        out.write(chunk)
                        if digest:
                            digest.update(chunk)
                        if count:
                            job["bytes"] += len(chunk)
        except requests.RequestException:
            raise HTTPException(503, "The connection to huggingface.co dropped. Try again.")
        if expect and size != expect:
            raise HTTPException(502, "The download arrived incomplete. Try again.")
        if digest and digest.hexdigest() != (md5 or sha256):
            raise HTTPException(502, "The download doesn't match what Hugging Face says the file is. Try again.")
        return size

    def _place(self, job: dict, model: Path, config: Path, source: dict):
        key = job["key"]
        # The settings file last: a voice counts as there once both files are.
        (self.voices_dir / f"{key}.onnx.json").unlink(missing_ok=True)
        model.replace(self.voices_dir / f"{key}.onnx")
        (self.voices_dir / f"{key}.source.json").write_text(json.dumps({**source, "addedAt": int(time.time())}))
        config.replace(self.voices_dir / f"{key}.onnx.json")

    def _get_official(self, job: dict, parts: list):
        key = job["key"]
        voice = (self.catalog() or {}).get(key) or {}
        model_path, model = self._file(voice, ".onnx")
        config_path, config = self._file(voice, ".onnx.json")
        if not model_path or not config_path:
            raise HTTPException(404, "Piper's list has no files for that voice.")
        self._room(int(model.get("size_bytes") or 0))
        model_part, config_part = self.voices_dir / f"{key}.onnx.part", self.voices_dir / f"{key}.onnx.json.part"
        parts += [model_part, config_part]
        self._fetch(job, resolve_url(OFFICIAL, "main", config_path), config_part, MAX_CONFIG_BYTES, md5=config.get("md5_digest", ""), count=False)
        strict_voice_config(config_part.read_bytes())
        self._fetch(job, resolve_url(OFFICIAL, "main", model_path), model_part, MAX_VOICE_BYTES, expect=int(model.get("size_bytes") or 0), md5=model.get("md5_digest", ""))
        card = self.card(key, fetch=False) or {}
        self._place(job, model_part, config_part, {"source": "official", "repo": OFFICIAL, "path": model_path, "licence": card.get("licence"), "licenceUrl": card.get("licenceUrl"), "datasetUrl": card.get("datasetUrl")})

    def _get_community(self, job: dict, file: str, parts: list):
        repo, key = job["repo"], job["key"]
        info = self.repo(repo, configs=False)
        voice = next((v for v in info["voiceList"] if v["file"] == file), None)
        if not voice:
            raise HTTPException(404, "That repository has no such voice (any more).")
        if voice["flagged"]:
            raise HTTPException(400, "Hugging Face's own scan has flagged this file, so it was not downloaded.")
        if not 100_000 <= voice["bytes"] <= MAX_VOICE_BYTES:
            raise HTTPException(400, "That file is not the size of a Piper voice (they are 5 to 400 MB).")
        if voice["configBytes"] > MAX_CONFIG_BYTES:
            raise HTTPException(400, "Its settings file is too big to be a Piper voice's.")
        job["total"] = voice["bytes"]
        self._room(voice["bytes"])
        model_part, config_part = self.voices_dir / f"{key}.onnx.part", self.voices_dir / f"{key}.onnx.json.part"
        parts += [model_part, config_part]
        # The exact version that was just looked at, not whatever the repository holds a minute later.
        self._fetch(job, resolve_url(repo, info["revision"], f"{file}.json"), config_part, MAX_CONFIG_BYTES, count=False)
        strict_voice_config(config_part.read_bytes())
        self._fetch(job, resolve_url(repo, info["revision"], file), model_part, voice["bytes"], expect=voice["bytes"], sha256=voice["sha256"] or "")
        job["state"] = "checking"
        try:
            inspect_onnx(model_part)
        except ValueError as reason:
            raise HTTPException(400, f"The file was downloaded, read through and thrown away: {reason}.")
        self._place(job, model_part, config_part, {"source": "community", "repo": repo, "path": file, "revision": info["revision"], "author": info["author"], "licence": info["licence"], "use": info["use"]})


class DownloadRequest(BaseModel):
    source: str
    key: str = ""
    repo: str = ""
    file: str = ""


def router(library: Library) -> APIRouter:
    api = APIRouter(prefix="/library")

    @api.get("")
    def listing():
        return {**library.official(), "jobs": library.job_list()}

    @api.get("/card")
    def card(key: str = Query(...)):
        if not VOICE_KEY.match(key):
            raise HTTPException(400, "That isn't a voice name.")
        found = library.card(key)
        if not found:
            raise HTTPException(404, "No such voice in Piper's collection.")
        with library.lock:
            library._save_cards()
        return found

    @api.get("/sample")
    def sample(key: str = Query(...), speaker: int = Query(0)):
        return Response(library.sample(key, speaker), media_type="audio/mpeg")

    @api.get("/community")
    def community(q: str = Query(""), language: str = Query(""), sort: str = Query("downloads")):
        return library.search(q, language, sort)

    @api.get("/community/repo")
    def community_repo(repo: str = Query(...)):
        return library.repo(repo)

    @api.get("/community/sample")
    def community_sample(repo: str = Query(...), path: str = Query(...), revision: str = Query(...)):
        data, kind = library.community_sample(repo, path, revision)
        return Response(data, media_type=kind)

    @api.post("/download")
    def download(req: DownloadRequest):
        return library.start(req.source, req.key, req.repo, req.file)

    @api.get("/jobs")
    def jobs():
        return {"jobs": library.job_list(), "disk": library.disk()}

    @api.delete("/jobs/{job_id}")
    def stop(job_id: str):
        return library.stop(job_id)

    return api
