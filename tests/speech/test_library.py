"""The voice library, without Hugging Face: a pretend one hands out the files. What is checked is
what the library refuses (it downloads files that strangers published), and that a refused or
failed download leaves nothing behind. Run: pytest tests/speech"""
import hashlib
import json
import time

import pytest

from test_server import server  # noqa: F401  (the speech service with Piper stubbed out)


# --- a model file, written by hand ---------------------------------------------------------------
# ONNX is protocol buffers. These few helpers write just enough of it to make a file that has the
# outline of a Piper voice, and files that differ from one in exactly one way.

def varint(n: int) -> bytes:
    out = b""
    while True:
        byte, n = n & 0x7F, n >> 7
        out += bytes([byte | (0x80 if n else 0)])
        if not n:
            return out


def field(number: int, value) -> bytes:
    if isinstance(value, int):
        return varint(number << 3) + varint(value)
    value = value.encode() if isinstance(value, str) else value
    return varint(number << 3 | 2) + varint(len(value)) + value


def tensor(external: bool = False, location: bool = False) -> bytes:
    data = field(1, 4) + field(2, 1) + field(8, "w") + field(9, b"\0" * 16)
    if external:
        data += field(13, field(1, "location") + field(2, "/etc/passwd"))
    if location:
        data += field(14, 1)
    return data


def node(op: str = "Add", domain: str = "", attribute: bytes = b"") -> bytes:
    return field(1, "a") + field(2, "b") + field(4, op) + (field(7, domain) if domain else b"") + (field(5, attribute) if attribute else b"")


def graph(nodes=None, inputs=("input", "input_lengths", "scales"), initializers=(tensor(),)) -> bytes:
    body = b"".join(field(1, n) for n in (nodes if nodes is not None else [node()]))
    body += b"".join(field(5, t) for t in initializers)
    body += b"".join(field(11, field(1, name)) for name in inputs)
    return body


def model(graph_bytes=None, opsets=("",), extra: bytes = b"") -> bytes:
    body = field(1, 8) + field(7, graph_bytes if graph_bytes is not None else graph())
    body += b"".join(field(8, field(1, domain) + field(2, 15)) for domain in opsets)
    return body + extra + b"\0" * 0


def padded(data: bytes) -> bytes:
    """As big as the smallest real voice, so the size checks pass: a large block of weights."""
    return field(1, 8) + field(7, graph(initializers=(tensor(), field(1, 4) + field(9, b"\1" * 120_000)))) + data


CONFIG = {"audio": {"sample_rate": 22050, "quality": "medium"}, "espeak": {"voice": "en-us"}, "phoneme_type": "espeak", "num_speakers": 1, "speaker_id_map": {}, "phoneme_id_map": {"_": [0], "a": [1]}}


@pytest.fixture()
def library(server, tmp_path):  # noqa: F811
    import library as module

    lib = module.Library(tmp_path, tmp_path / "piper", lambda: server._catalog["voices"] or {}, lambda: sorted(p.name[:-5] for p in (tmp_path / "piper").glob("*.onnx") if (tmp_path / "piper" / (p.name + ".json")).exists()), lambda key: None)
    (tmp_path / "piper").mkdir()
    return lib


def inspect(tmp_path, data: bytes):
    import library as module

    path = tmp_path / "m.onnx"
    path.write_bytes(data)
    return module.inspect_onnx(path)


def test_a_plain_voice_is_read_through_and_accepted(tmp_path):
    seen = inspect(tmp_path, model())
    assert seen["nodes"] == 1 and "scales" in seen["inputs"]
    # A voice with several speakers is asked one thing more.
    assert "sid" in inspect(tmp_path, model(graph(inputs=("input", "input_lengths", "scales", "sid"))))["inputs"]


@pytest.mark.parametrize("name,data,reason", [
    ("numbers kept in another file", model(graph(initializers=(tensor(external=True),))), "another file"),
    ("the flag that says so", model(graph(initializers=(tensor(location=True),))), "another file"),
    ("the same, inside a node", model(graph([node(attribute=field(5, tensor(external=True)))])), "another file"),
    ("the same, in a list of tensors", model(graph([node(attribute=field(10, tensor(external=True)))])), "another file"),
    ("the same, in a branch of an if", model(graph([node("If", attribute=field(6, graph([node()], inputs=(), initializers=(tensor(external=True),))))])), "another file"),
    ("the same, in a sparse tensor", model(graph([node(attribute=field(22, field(1, tensor(external=True))))])), "another file"),
    ("an operation from an add-on library", model(graph([node("Evil", "com.example.ops")])), "add-on library"),
    ("an add-on library declared up front", model(opsets=("", "com.example.ops")), "add-on library"),
    ("operations of its own", model(extra=field(25, field(1, "f"))), "its own operations"),
    ("a model that is not a voice", model(graph(inputs=("pixel_values",))), "not a Piper voice"),
    ("nothing but zeros", b"\0" * 4096, "not a model file"),
    ("text", b"<html>not found</html>" * 50, "not a model file"),
    ("a file cut short", model()[:-7], "cut short"),
    ("an empty file", b"", "could not be read"),
])
def test_a_file_that_is_not_a_plain_voice_is_refused(tmp_path, name, data, reason):
    with pytest.raises(ValueError) as refused:
        inspect(tmp_path, data)
    assert reason in str(refused.value) or "not a model file" in str(refused.value), name


def test_branches_nested_without_end_are_refused_not_followed(tmp_path):
    inner = graph([node()], inputs=())
    for _ in range(40):
        inner = graph([node("If", attribute=field(6, inner))], inputs=())
    with pytest.raises(ValueError):
        inspect(tmp_path, model(graph([node("If", attribute=field(6, inner))])))


@pytest.mark.parametrize("change", [
    {"espeak": {"voice": "../../../etc/passwd"}},
    {"espeak": {"voice": "en us; rm"}},
    {"phoneme_type": "something-new"},
    {"num_speakers": "many"},
    {"num_speakers": 10**9},
    {"lexicon_path": "/etc/passwd"},
    {"phoneme_id_map": {}},
    {"phoneme_id_map": [1, 2]},
    {"audio": {"sample_rate": 1}},
    {"audio": None},
])
def test_a_strangers_settings_file_may_not_name_paths_or_surprises(server, change):  # noqa: F811
    import library as module

    with pytest.raises(server.HTTPException) as refused:
        module.strict_voice_config(json.dumps({**CONFIG, **change}).encode())
    assert refused.value.status_code == 400
    assert module.strict_voice_config(json.dumps(CONFIG).encode())["audio"]["sample_rate"] == 22050


def test_names_from_outside_are_checked_before_anything_is_fetched(server):  # noqa: F811
    import library as module

    for bad in ["", "nobody", "a/b/c", "../x/y", "a/..", "a b/c", "https://evil.example/x", "a/b?x=1", "a/b#c"]:
        with pytest.raises(server.HTTPException):
            module.repo_id(bad)
    for bad in ["", "/etc/passwd", "../x.onnx", "a/../b.onnx", "a//b.onnx", "x.onnx?download=1", "a\\b.onnx", ".git/config"]:
        with pytest.raises(server.HTTPException):
            module.repo_path(bad)
    assert module.repo_id("Some-One/piper-voice_1.0") and module.repo_path("en/en_GB/alba/medium/en_GB-alba-medium.onnx")


def test_a_strangers_readme_is_reduced_to_text():
    import library as module

    text = module.readme_text("---\nlicense: mit\n---\n# My voice\n<script>alert(1)</script>\n<img src=x onerror=alert(2)>\n[a link](javascript:alert(3)) ![pic](http://x/y.png)\n```sh\nrm -rf /\n```\n<table><tr><td>cell</td></tr></table>\nIt sounds <b>nice</b>.\x00\x1b[31m")
    assert "My voice" in text and "It sounds nice." in text and "a link" in text
    for gone in ["<", ">", "javascript:", "alert", "rm -rf", "license: mit", "\x00", "\x1b", "cell"]:
        assert gone not in text
    assert len(module.readme_text("word " * 10_000)) < 6100
    assert module.plain("a\nb\tc\x00" + "x" * 500, 20) == "a b c " + "x" * 14


def test_licences_are_read_cautiously():
    import library as module

    assert module.licence_use("CC0") == "open" and module.licence_use("CC BY-NC-SA 4.0") == "noncommercial"
    assert module.licence_use("Not licensed for commercial use") == "noncommercial"
    for unclear in ["", "See URL", "Unknown", "other", "**None.** The dataset has no license", "who knows"]:
        assert module.licence_use(unclear) == "unclear"
    card = module.parse_card("# Model card for x\n\n## Dataset\n\n* URL: https://example.org/data\n* License: https://creativecommons.org/licenses/by-nc/4.0/\n\n## Training\n\nTrained from scratch.\n")
    assert card["use"] == "noncommercial" and card["short"] == "CC BY-NC 4.0" and card["datasetUrl"] == "https://example.org/data" and card["notes"] == "Trained from scratch."
    # A card may not smuggle in a link that isn't one.
    assert module.parse_card("* URL: javascript:alert(1)\n* License: MIT")["datasetUrl"] == ""


# --- a pretend Hugging Face ----------------------------------------------------------------------

class Answer:
    def __init__(self, body: bytes = b"", status: int = 200, headers=None):
        self.body, self.status_code, self.headers = body, status, headers or {}

    def iter_content(self, size):
        for at in range(0, len(self.body), size):
            yield self.body[at : at + size]

    def close(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


REVISION = "a" * 40
REPO = "someone/their-voice"


@pytest.fixture()
def hub(monkeypatch):
    """Files by URL. Anything not listed is a 404; every URL asked for is noted."""
    import library as module

    files: dict = {}
    asked: list = []

    def fake_open(url, timeout=30):
        asked.append(url)
        if url not in files:
            return Answer(b"", 404)
        value = files[url]
        return Answer(json.dumps(value).encode() if isinstance(value, (dict, list)) else value)

    monkeypatch.setattr(module, "hf_open", fake_open)
    files["asked"] = asked
    return files


def publish(hub, onnx: bytes, config=None, flagged=(), revision=REVISION, sha=True, gated=False, size=None, name="their-voice.onnx"):
    config_bytes = json.dumps(config if config is not None else CONFIG).encode()
    hub[f"https://huggingface.co/api/models/{REPO}?blobs=true&securityStatus=true"] = {
        "id": REPO, "sha": revision, "gated": gated, "cardData": {"license": "cc-by-4.0", "language": ["en"]}, "downloads": 12, "likes": 3,
        "securityRepoStatus": {"scansDone": True, "filesWithIssues": [{"path": p} for p in flagged]},
        "siblings": [
            {"rfilename": name, "size": size or len(onnx), "lfs": {"sha256": hashlib.sha256(onnx).hexdigest()} if sha else None},
            {"rfilename": f"{name}.json", "size": len(config_bytes)},
            {"rfilename": "README.md", "size": 20},
            {"rfilename": "sample.wav", "size": 1000},
            {"rfilename": "run_me.py", "size": 10},
        ],
    }
    hub[f"https://huggingface.co/{REPO}/resolve/{revision}/{name}"] = onnx
    hub[f"https://huggingface.co/{REPO}/resolve/{revision}/{name}.json"] = config_bytes
    hub[f"https://huggingface.co/{REPO}/resolve/{revision}/README.md"] = b"# Theirs\n<script>x</script>"


def finish(library, job):
    for _ in range(400):
        now = next(j for j in library.job_list() if j["id"] == job["id"])
        if now["state"] in ("done", "failed", "stopped"):
            return now
        time.sleep(0.01)
    raise AssertionError("the download never ended")


def left_behind(library):
    return sorted(p.name for p in library.voices_dir.iterdir())


def test_a_published_voice_is_fetched_checked_and_put_with_the_voices(library, hub):
    publish(hub, padded(b""))
    detail = library.repo(REPO)
    assert detail["licence"] == "CC BY 4.0" and detail["description"] == "# Theirs" and [s["path"] for s in detail["sampleList"]] == ["sample.wav"]
    assert [v["file"] for v in detail["voiceList"]] == ["their-voice.onnx"] and detail["voiceList"][0]["speakers"] == 1
    job = finish(library, library.start("community", repo=REPO, file="their-voice.onnx"))
    assert job["state"] == "done", job
    assert left_behind(library) == ["their-voice.onnx", "their-voice.onnx.json", "their-voice.source.json"]
    source = library.source_of("their-voice")
    assert source["repo"] == REPO and source["revision"] == REVISION and source["source"] == "community"
    # Only the two voice files were fetched, at the version that was looked at; nothing else in the repository.
    fetched = [u for u in hub["asked"] if "/resolve/" in u and not u.endswith("README.md")]
    assert fetched and all(f"/resolve/{REVISION}/their-voice.onnx" in u for u in fetched)
    assert not any("run_me.py" in u or "/resolve/main/" in u for u in hub["asked"])
    assert library.repo(REPO)["voiceList"][0]["installed"] is True


@pytest.mark.parametrize("why,kwargs,onnx,says", [
    ("Hugging Face's scan flagged it", {"flagged": ["their-voice.onnx"]}, padded(b""), "flagged"),
    ("it reaches for another file", {}, padded(field(7, graph(initializers=(tensor(external=True),)))), "thrown away"),
    ("it needs an add-on library", {}, padded(field(8, field(1, "com.example") + field(2, 1))), "thrown away"),
    ("it is not a model at all", {}, b"<html>" * 30_000, "thrown away"),
    ("its settings name a path", {"config": {**CONFIG, "espeak": {"voice": "../../x"}}}, padded(b""), "refused"),
    ("its settings are not a voice's", {"config": {"hello": 1}}, padded(b""), "settings file"),
    ("it is not what Hugging Face says it is", {"sha": True, "size": None}, None, "doesn't match"),
    ("it is far too small to be a voice", {}, model(), "not the size"),
    ("it claims to be enormous", {"size": 10**10}, padded(b""), "not the size"),
])
def test_a_published_voice_that_fails_a_check_leaves_nothing_behind(library, hub, why, kwargs, onnx, says):
    if onnx is None:  # the listing promises one file, the download is another of the same length
        good = padded(b"")
        publish(hub, good, **kwargs)
        hub[f"https://huggingface.co/{REPO}/resolve/{REVISION}/their-voice.onnx"] = good[:-1] + b"\x7f"
    else:
        publish(hub, onnx, **kwargs)
    job = finish(library, library.start("community", repo=REPO, file="their-voice.onnx"))
    assert job["state"] == "failed" and says in job["error"], (why, job)
    assert left_behind(library) == [], why


def test_a_closed_repository_and_a_file_it_does_not_list_are_refused(library, hub, server):  # noqa: F811
    publish(hub, padded(b""), gated="auto")
    assert finish(library, library.start("community", repo=REPO, file="their-voice.onnx"))["state"] == "failed"
    publish(hub, padded(b""))
    job = finish(library, library.start("community", repo=REPO, file="some/other.onnx"))
    assert job["state"] == "failed" and "no such voice" in job["error"]
    for bad in [{"repo": "../x", "file": "a.onnx"}, {"repo": REPO, "file": "../a.onnx"}, {"repo": REPO, "file": "README.md"}]:
        with pytest.raises(server.HTTPException):
            library.start("community", **bad)
    assert left_behind(library) == []


def test_a_voice_cannot_take_the_name_of_one_of_pipers(library, hub, server, monkeypatch):  # noqa: F811
    monkeypatch.setitem(server._catalog, "voices", {"en_US-lessac-medium": {}})
    assert library.key_for("someone/x", "en_US-lessac-medium.onnx") == "en_US-lessac-medium-by-someone"
    assert library.key_for("someone/x", "sub dir/My Voice (v2).onnx") == "My_Voice__v2"
    # A file that is only called "model" is named after its repository.
    assert library.key_for("some.one/orksay", "model.onnx") == "orksay"
    assert library.key_for("some.one/voice", "sub/Model.onnx") == "voice-by-some_one"
    # Nor replace a voice that came from somebody else.
    publish(hub, padded(b""))
    assert finish(library, library.start("community", repo=REPO, file="their-voice.onnx"))["state"] == "done"
    assert library.key_for(REPO, "their-voice.onnx") == "their-voice"
    assert library.key_for("another/repo", "their-voice.onnx") == "their-voice-by-another"


def official(server, monkeypatch, onnx: bytes, config: bytes, md5=None):
    files = {
        "en/en_GB/alba/medium/en_GB-alba-medium.onnx": {"size_bytes": len(onnx), "md5_digest": md5 or hashlib.md5(onnx).hexdigest()},
        "en/en_GB/alba/medium/en_GB-alba-medium.onnx.json": {"size_bytes": len(config), "md5_digest": hashlib.md5(config).hexdigest()},
        "en/en_GB/alba/medium/MODEL_CARD": {"size_bytes": 10, "md5_digest": "c1"},
    }
    voice = {"key": "en_GB-alba-medium", "name": "alba", "quality": "medium", "num_speakers": 2, "speaker_id_map": {"b": 1, "a": 0}, "language": {"code": "en_GB", "family": "en", "name_english": "English", "country_english": "Great Britain"}, "files": files}
    monkeypatch.setitem(server._catalog, "voices", {"en_GB-alba-medium": voice})
    monkeypatch.setitem(server._catalog, "at", time.time() + 3600)


def test_a_voice_of_pipers_is_checked_against_its_list(library, hub, server, monkeypatch):  # noqa: F811
    onnx, config = padded(b""), json.dumps(CONFIG).encode()
    base = "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium"
    hub[f"{base}/en_GB-alba-medium.onnx"] = onnx
    hub[f"{base}/en_GB-alba-medium.onnx.json"] = config
    hub[f"{base}/MODEL_CARD"] = b"# Model card\n\n## Dataset\n\n* URL: https://example.org\n* License: CC0\n"
    hub[f"{base}/samples/speaker_1.mp3"] = b"ID3 pretend sound"
    official(server, monkeypatch, onnx, config, md5="0" * 32)
    job = finish(library, library.start("official", key="en_GB-alba-medium"))
    assert job["state"] == "failed" and "doesn't match" in job["error"] and left_behind(library) == []
    official(server, monkeypatch, onnx, config)
    library.filling = True  # the cards are not fetched in the background in this test
    listed = library.official()
    assert listed["voices"][0]["speakerNames"] == ["a", "b"] and listed["voices"][0]["installed"] is False and listed["voices"][0]["licence"] is None
    assert library.card("en_GB-alba-medium")["short"] == "Public domain"
    assert library.official()["voices"][0]["use"] == "open"
    job = finish(library, library.start("official", key="en_GB-alba-medium"))
    assert job["state"] == "done" and job["bytes"] == len(onnx)
    assert library.official()["voices"][0]["installed"] is True and library.source_of("en_GB-alba-medium")["licence"] == "CC0"
    # Samples: only for a speaker the voice has.
    assert library.sample("en_GB-alba-medium", 1) == b"ID3 pretend sound"
    for speaker in (-1, 2, 9999):
        with pytest.raises(server.HTTPException):
            library.sample("en_GB-alba-medium", speaker)
    with pytest.raises(server.HTTPException):
        library.start("official", key="no_SUCH-voice-medium")


def test_a_full_disk_stops_a_download_before_it_starts(library, hub, monkeypatch):
    import library as module

    publish(hub, padded(b""))
    monkeypatch.setattr(module.shutil, "disk_usage", lambda path: type("Usage", (), {"free": 50_000_000})())
    job = finish(library, library.start("community", repo=REPO, file="their-voice.onnx"))
    assert job["state"] == "failed" and "not enough" in job["error"] and left_behind(library) == []


def test_the_search_lists_only_open_repositories_that_hold_a_voice(library, hub):
    pair = [{"rfilename": "v.onnx"}, {"rfilename": "v.onnx.json"}]
    hub["https://huggingface.co/api/models?filter=piper&sort=downloads&direction=-1&limit=100&full=true&filter=en&search=nice%20voice"] = [
        {"id": "good/voice", "tags": ["piper", "en", "license:cc0-1.0"], "downloads": 5, "siblings": pair + [{"rfilename": "s.wav"}]},
        {"id": "gated/voice", "gated": "manual", "siblings": pair},
        {"id": "private/voice", "private": True, "siblings": pair},
        {"id": "training/only", "siblings": [{"rfilename": "last.ckpt"}, {"rfilename": "model.onnx"}]},
        {"id": "rhasspy/piper-voices", "siblings": pair},
        {"id": "<script>/x", "siblings": pair},
        "nonsense",
    ]
    found = library.search("nice voice", "en", "downloads")
    assert [r["repo"] for r in found["results"]] == ["good/voice"]
    assert found["results"][0] | {"licence": "CC0 (public domain)", "use": "open", "languages": ["en"], "voices": 1, "samples": 1} == found["results"][0]
    # A language or an order that isn't one is not passed on.
    hub["https://huggingface.co/api/models?filter=piper&sort=downloads&direction=-1&limit=100&full=true"] = []
    assert library.search("", "en&filter=x", "rm -rf")["results"] == []


def test_a_sample_is_a_sound_file_of_the_version_that_was_shown(library, hub, server):  # noqa: F811
    hub[f"https://huggingface.co/{REPO}/resolve/{REVISION}/samples/hello%20there.wav"] = b"RIFF"
    assert library.community_sample(REPO, "samples/hello there.wav", REVISION) == (b"RIFF", "audio/wav")
    for repo, path, revision in [(REPO, "run_me.py", REVISION), (REPO, "../x.wav", REVISION), (REPO, "a.wav", "main"), ("x", "a.wav", REVISION)]:
        with pytest.raises(server.HTTPException):
            library.community_sample(repo, path, revision)


def test_downloads_only_ever_come_from_hugging_face(server, monkeypatch):  # noqa: F811
    import library as module
    import requests

    assert module.hf_host("huggingface.co") and module.hf_host("cdn-lfs.hf.co") and module.hf_host("cas-bridge.xethub.hf.co")
    for other in ["evil.example", "huggingface.co.evil.example", "hf.co.evil.example", "127.0.0.1", "", None, "nothuggingface.co"]:
        assert not module.hf_host(other)
    hops = []

    def fake_get(url, **kwargs):
        hops.append(url)
        assert kwargs.get("allow_redirects") is False
        return Answer(b"", 302, {"location": "https://192.168.1.1/admin" if len(hops) == 1 else "https://huggingface.co/again"})

    monkeypatch.setattr(requests, "get", fake_get)
    with pytest.raises(server.HTTPException) as refused:
        module.hf_open("https://huggingface.co/x/y/resolve/main/v.onnx")
    assert refused.value.status_code == 502 and hops == ["https://huggingface.co/x/y/resolve/main/v.onnx"]
    for bad in ["http://huggingface.co/x", "https://evil.example/x", "file:///etc/passwd"]:
        with pytest.raises(server.HTTPException):
            module.hf_open(bad)


def test_the_library_answers_over_http(server, hub, monkeypatch):  # noqa: F811
    from fastapi.testclient import TestClient

    client = TestClient(server.app)
    monkeypatch.setitem(server._catalog, "voices", {})
    monkeypatch.setitem(server._catalog, "at", time.time() + 3600)
    listing = client.get("/library").json()
    assert listing["voices"] == [] and listing["online"] is False and "freeMb" in listing["disk"]
    assert client.get("/library/card", params={"key": "../x"}).status_code == 400
    assert client.get("/library/card", params={"key": "no_SUCH-voice-medium"}).status_code == 404
    assert client.get("/library/community/repo", params={"repo": "../../etc"}).status_code == 400
    assert client.post("/library/download", json={"source": "torrent", "key": "x"}).status_code == 400
    assert client.post("/library/download", json={"source": "community", "repo": "a/b", "file": "x.exe"}).status_code == 400
    assert client.delete("/library/jobs/nope").status_code == 404
    assert client.get("/library/jobs").json()["jobs"] == []


def test_what_is_on_the_server_is_sorted_by_where_it_came_from(library, hub, server, monkeypatch):  # noqa: F811
    onnx, config = padded(b""), json.dumps({**CONFIG, "num_speakers": 2, "speaker_id_map": {"b": 1, "a": 0}, "language": {"code": "en_GB"}}).encode()
    official(server, monkeypatch, onnx, config)
    library.filling = True
    folder = library.voices_dir

    def put(key, source=None):
        (folder / f"{key}.onnx").write_bytes(onnx)
        (folder / f"{key}.onnx.json").write_bytes(config)
        if source:
            (folder / f"{key}.source.json").write_text(json.dumps(source))

    # A voice downloaded before names were taken from the repository: it keeps its name on the
    # disk, is shown under its repository's name, and is not offered for download a second time.
    put("model-by-hhkoosha", {"source": "community", "repo": "hhkoosha/orksay", "path": "model.onnx", "author": "hhkoosha", "licence": "MIT", "use": "open", "addedAt": 5})
    put("uploaded", {"source": "upload", "addedAt": 6})
    put("linked", {"source": "link", "host": "voices.example", "addedAt": 7})
    put("from-before")  # no note: added by hand, or before notes were kept
    put("en_GB-alba-medium")  # one of Piper's, fetched by the installer
    listed = library.official()
    assert [v["key"] for v in listed["voices"] if v["installed"]] == ["en_GB-alba-medium"]
    others = {v["key"]: v for v in listed["others"]}
    assert {k: v["source"] for k, v in others.items()} == {"model-by-hhkoosha": "community", "uploaded": "upload", "linked": "link", "from-before": "yours"}
    theirs = others["model-by-hhkoosha"]
    assert theirs["title"] == "orksay" and theirs["author"] == "hhkoosha" and theirs["speakers"] == 2 and theirs["language"] == "en_GB" and theirs["addedAt"] == 5
    assert others["linked"]["host"] == "voices.example" and others["uploaded"]["title"] == "uploaded"
    assert library.key_for("hhkoosha/orksay", "model.onnx") == "model-by-hhkoosha"
    assert library.key_for("another/orksay", "model.onnx") == "orksay"
    # Somebody's voice with the name of one of Piper's stays on their shelf, and Piper's is not shown as downloaded.
    put("en_GB-alba-medium", {"source": "community", "repo": "some/one", "path": "en_GB-alba-medium.onnx"})
    listed = library.official()
    assert listed["voices"][0]["installed"] is False and "en_GB-alba-medium" in {v["key"] for v in listed["others"]}
    # Text in a note is somebody else's: a broken one is not a crash.
    (folder / "linked.source.json").write_text("{not json")
    (folder / "uploaded.source.json").write_text(json.dumps({"source": "<script>", "addedAt": "soon"}))
    others = {v["key"]: v for v in library.official()["others"]}
    assert others["linked"]["source"] == "yours" and others["uploaded"]["source"] == "yours" and others["uploaded"]["addedAt"] is None


def test_an_upload_and_a_removal_keep_the_notes_in_step(server):  # noqa: F811
    from fastapi.testclient import TestClient

    client = TestClient(server.app)
    assert client.put("/tts/voices/custom/mine.onnx.json", content=json.dumps(CONFIG).encode()).status_code == 200
    assert client.put("/tts/voices/custom/mine.onnx", content=padded(b"")).json()["ready"] is True
    assert server.LIBRARY.source_of("mine")["source"] == "upload"
    assert client.delete("/tts/voices/mine").status_code == 200
    assert not list(server.VOICES_DIR.glob("mine*"))
