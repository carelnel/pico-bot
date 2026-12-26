"""Words the robot should say in another way than the voice would by itself: names, mostly.

Piper turns a sentence into sounds (phonemes, with espeak-ng) before the voice speaks it, and reads a
name the way its own language would: an English voice makes "pie-ter" of Pieter. A word in the list is
either written differently for the voice ("Peeter"), read the way another language reads it, or given
as exact sounds in the phonetic alphabet (IPA).

Piper takes sounds between [[double brackets]] in the middle of a text, but then loses the comma or the
full stop behind them and reads "!" out loud. So the whole sentence is turned into sounds here, with a
made-up word standing in for the name, and the name's sounds are put in its place.
"""
import copy
import logging
import re
import unicodedata

log = logging.getLogger("pico-bot-speech")

# Made-up words nobody says. A second one, for a language that reads the first differently each time.
STAND_INS = ("Zuzavo", "Bomimo")
LANGUAGE = re.compile(r"^[a-z]{2,3}(-[a-z0-9]{1,8}){0,3}$")
STRESS = "ˈˌ"

# An English voice has never spoken the sounds of other languages, and makes a mess of them. These are
# the nearest ones it knows. In order: the longer ones first. O stands for the "o" of "go", which
# American and British voices write differently.
ENGLISH = [
    ("ɑ̃", "ɑːn"), ("ɔ̃", "ɔːn"), ("ɛ̃", "æn"), ("œ̃", "æn"),
    ("[øœ]y", "eɪ"), ("ɛɪ", "eɪ"), ("əʊ|oʊ|oː|o", "O"),
    ("yː?", "uː"), ("øː?|œː", "ɜː"), ("œ", "ə"), ("ɜ(?!ː)", "ə"),
    ("æː", "æ"), ("a(?![ɪʊ])ː?", "ɑː"), (f"(?<=[{STRESS}])ɐ", "ʌ"), ("ɑ(?!ː)", "ɑː"),
    ("eː|e(?![ɪə])", None), ("u(?!ː)", "uː"), (f"(?<=[{STRESS}])i(?!ː)", "iː"),
    ("[ʏɵ]", "ʊ"), ("ɨ", "ɪ"), ("ɯː?", "uː"),
    ("[rʁʀ]", "ɹ"), ("ɣ", "ɡ"), (f"[xχç](?=[{STRESS}]?[aɑæɐʌɛeəɜɪiɔɒOuʊ])", "h"), ("[xχçcq]", "k"),
    ("[ʂɕ]", "ʃ"), ("[ʐʑ]", "ʒ"), ("ɲ", "nj"), ("ʎ", "lj"), ("[βʋ]", "v"), ("ɫ", "l"), ("[ʈƭ]", "t"),
    ("[ɖɗ]", "d"), ("ɓ", "b"), ("ɦ", "h"), ("ɬ", "ʃl"), ("[ǀǁǂǃ]", "k"), ("ɱ", "m"),
]


def nfd(text: str) -> str:
    return unicodedata.normalize("NFD", text)


def for_english(sounds: str, american: bool, typed: bool) -> str:
    """The nearest sounds an English voice knows. `typed`: somebody wrote them, so a tapped r is meant."""
    for pattern, near in ENGLISH:
        if near is None:  # a long e is the one of "day", a short one the one of "bed"
            sounds = re.sub(pattern, lambda m: "eɪ" if m.group().endswith("ː") else "ɛ", sounds)
        else:
            sounds = re.sub(nfd(pattern), near, sounds)
    if not (typed and american):
        sounds = sounds.replace("ɾ", "ɹ")
    if american:
        return re.sub("ɔ(?![ɪː])", "ɔː", sounds).replace("ɒ", "ɑː").replace("O", "oʊ")
    return re.sub("ɔ(?![ɪː])", "ɒ", sounds).replace("ɚ", "ə").replace("O", "əʊ")


def phonemes(voice, text: str, language: str | None = None) -> list[str]:
    """The sounds of a text, a sentence at a time, as this voice or as another language reads it."""
    if language:
        reader = copy.copy(voice)
        reader.config = copy.copy(voice.config)
        reader.config.espeak_voice = language
        reader.config.vowel_clusters = None
        voice = reader
    return ["".join(sentence) for sentence in voice.phonemize(text)]


def takes_sounds(voice) -> bool:
    """Most voices are fed by espeak-ng. The few others (Chinese, Japanese…) take only written words."""
    kind = getattr(voice.config, "phoneme_type", None)
    return getattr(kind, "value", kind) == "espeak"


def sounds_of(voice, say: str, read: str) -> str:
    """What to put in the word's place, or nothing when that can't be worked out."""
    if read == "ipa":
        sounds = re.sub(r"[/\[\]\s]+", " ", say).strip()
        for plain, real in (("'", "ˈ"), ("’", "ˈ"), (":", "ː"), ("g", "ɡ")):
            sounds = sounds.replace(plain, real)
    elif LANGUAGE.match(read):
        try:
            sounds = " ".join(phonemes(voice, say, read))
        except Exception as error:  # a language this espeak-ng doesn't have
            log.warning("Can't read a word as %s: %s", read, error)
            return ""
    else:
        return ""
    sounds = nfd(sounds)
    own = str(voice.config.espeak_voice or "")
    if own.startswith("en"):
        sounds = for_english(sounds, own == "en-us", read == "ipa")
    known = voice.config.phoneme_id_map
    return "".join(s for s in sounds if s in known and s not in ".,:;!?_^$").strip()


def english_s(sounds: str) -> str:
    """The 's behind a name, as English says it: Kate's, Pieter's, Alex's."""
    last = sounds.rstrip("ː")[-1:]
    return "ɪz" if last in "szʃʒ" else "s" if last in "ptkfθ" else "z"


def key(word: str) -> str:
    return " ".join(unicodedata.normalize("NFC", word).replace("’", "'").lower().split())


def respell(voice, text: str, words: list[dict]) -> list[str]:
    """The text in the pieces to hand to Piper, with every word in the list said the way it asks for."""
    entries = {}
    for w in words:
        word, read = key(w.get("word") or ""), w.get("read") or "voice"
        say = re.sub(r"\[\[|\]\]", " ", w.get("say") or "").strip() or ("" if read in ("voice", "ipa") else word)
        if word and say:
            entries.setdefault(word, (say, read))
    if not entries:
        return [text]
    text = unicodedata.normalize("NFC", text)
    # The longest first: "Anna Marie" before "Anna".
    names = "|".join(re.escape(w).replace(r"\ ", r"\s+").replace("'", "['’]") for w in sorted(entries, key=len, reverse=True))
    pattern = re.compile(rf"(?<!\w)({names})(['’]s)?(?!\w)", re.IGNORECASE)
    if not pattern.search(text):
        return [text]
    sounded = takes_sounds(voice)
    english = str(voice.config.espeak_voice or "").startswith("en")

    for stand_in in STAND_INS:
        put_back = []

        def swap(found):
            say, read = entries[key(found.group(1))]
            ending = found.group(2) or ""
            if read == "voice":
                return say + ending
            sounds = sounds_of(voice, say, read) if sounded else ""
            if not sounds:
                return found.group()
            if ending and english:
                sounds, ending = sounds + english_s(sounds), ""
            put_back.append(sounds)
            return stand_in + ending

        written = pattern.sub(swap, text)
        if not put_back:
            return [written]
        shape = [c for c in "".join(phonemes(voice, stand_in)) if c not in STRESS + "ː .,"]
        look = re.compile(f"[{STRESS}]?" + f"[{STRESS}ː]*".join(map(re.escape, shape)) + "ː?")
        sentences = phonemes(voice, written)
        if shape and sum(len(look.findall(s)) for s in sentences) == len(put_back):
            waiting = iter(put_back)
            sentences = [look.sub(lambda _: next(waiting), s).strip() for s in sentences]
            return [f"[[{s}]]" for s in sentences if s]
    log.warning("Couldn't find the place of a word among the sounds; the voice reads it its own way")
    return [pattern.sub(lambda m: entries[key(m.group(1))][0] + (m.group(2) or "") if entries[key(m.group(1))][1] == "voice" else m.group(), text)]
