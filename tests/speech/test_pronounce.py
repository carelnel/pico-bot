"""The list of words to say differently, with a pretend voice: its "sounds" are the letters themselves.
Run: pytest tests/speech"""
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "speech"))
import pronounce  # noqa: E402

SYMBOLS = {c: [i] for i, c in enumerate("_^$ abcdefghijklmnopqrstuvwxyzɑæɐəɛɜɪɔʊʌɒɹɾɡŋðθʃʒˈˌː.,!?'")}


class Voice:
    """Reads letter by letter, a sentence at a time. In "af" every "e" is a "ə", so it can be told apart."""

    def __init__(self, language="en-us", kind="espeak"):
        self.config = SimpleNamespace(espeak_voice=language, vowel_clusters=None, phoneme_type=kind, phoneme_id_map=SYMBOLS)

    def phonemize(self, text):
        if self.config.espeak_voice == "nowhere":
            raise ValueError("Failed to set voice")
        sounds = text.lower().replace("’", "'").replace("'", "")
        if self.config.espeak_voice == "af":
            sounds = sounds.replace("e", "ə")
        out, sentence = [], []
        for c in sounds:
            sentence.append(c)
            if c in ".!?":
                out.append(sentence)
                sentence = []
        return out + ([sentence] if sentence else [])


def said(text, *words, voice=None):
    return pronounce.respell(voice or Voice(), text, [dict(zip(("word", "say", "read"), w)) for w in words])


def test_a_spelling_takes_the_place_of_the_word_only():
    word = ("Pieter", "Peeter", "voice")
    assert said("Hi Pieter, PIETER's here. Pieters, McPieter!", word) == ["Hi Peeter, Peeter's here. Pieters, McPieter!"]
    assert said("Nothing to do here.", word) == ["Nothing to do here."]
    assert said("Hi Pieter.") == ["Hi Pieter."]


def test_sounds_go_in_with_the_comma_and_the_end_of_the_sentence_still_there():
    assert said("Hi Pieter, you! Is it Pieter?", ("pieter", "ˈpitər", "ipa")) == ["[[hi ˈpitəɹ, you!]]", "[[is it ˈpitəɹ?]]"]


def test_a_language_reads_the_word_itself_or_another_spelling():
    assert said("Hi Peter.", ("Peter", "", "af")) == ["[[hi pətəɹ.]]"]
    assert said("Hi Peter.", ("Peter", "Pet", "af")) == ["[[hi pət.]]"]


def test_whose_it_is():
    assert said("Anna's cup", ("Anna", "ænə", "ipa")) == ["[[ænəz cup]]"]
    assert said("Kate’s cup", ("Kate", "keɪt", "ipa")) == ["[[keɪts cup]]"]
    assert pronounce.english_s("mæks") == "ɪz" and pronounce.english_s("keɪt") == "s" and pronounce.english_s("juː") == "z"


def test_several_words_the_longest_first_and_accents_however_they_were_typed():
    assert said("Pieter Nel and Pieter", ("Pieter", "A", "voice"), ("Pieter  Nel", "B", "voice")) == ["B and A"]
    assert said("Hi Zoe\u0308!", ("Zo\u00eb", "Zowy", "voice")) == ["Hi Zowy!"]
    assert said("Ann met Bob", ("Bob", "bɔb", "ipa"), ("Ann", "æn", "ipa")) == ["[[æn met bɔːb]]"]


@pytest.mark.parametrize("word", [("Pieter", "", "voice"), ("Pieter", "", "ipa"), ("Pieter", "", "nowhere"), ("Pieter", "x", "../../etc"), ("", "x", "voice"), ("Pieter", "漢字", "ipa")])
def test_what_makes_no_sense_leaves_the_word_as_it_was(word):
    assert said("Hi Pieter!", word) == ["Hi Pieter!"]


def test_a_voice_that_takes_no_sounds_still_takes_spellings():
    voice = Voice("cmn", "pinyin")
    assert said("Hi Pieter!", ("Pieter", "ˈpitər", "ipa"), voice=voice) == ["Hi Pieter!"]
    assert said("Hi Pieter!", ("Pieter", "Peeter", "voice"), voice=voice) == ["Hi Peeter!"]


def test_a_word_cannot_bring_sound_brackets_or_a_pattern_of_its_own():
    assert said("Hi Pieter!", ("Pieter", "[[x]] y", "voice")) == ["Hi x  y!"]
    assert said("Hi Pieter!", (".*", "x", "voice")) == ["Hi Pieter!"]


@pytest.mark.parametrize("american, sounds", [(True, "xˈært"), (False, "xˈært")])
def test_sounds_english_does_not_have_become_the_nearest_it_does(american, sounds):
    assert pronounce.for_english(sounds, american, False) == "hˈæɹt"
    assert pronounce.for_english("xˈəʊt", american, False) == ("hˈoʊt" if american else "hˈəʊt")
    assert pronounce.for_english("hˈɛɪnrəx", american, False) == "hˈeɪnɹək"
