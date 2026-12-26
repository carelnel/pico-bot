# How well it hears and how fast it answers: the measurements

In December 2026 the speech service was run for real (Whisper, Piper and the wake word, not
stand-ins) on recordings of real people, on a four-core CPU without a graphics card, which is what
a Proxmox container gives it. This page says what was measured, on what, what was changed because
of it, and what is still unknown.

**Read this first.** Nothing here was measured on the robot itself. The recordings come from other
people's microphones, not from the robot's INMP441 in its printed body, and the robot's side of
the early stop ran only on the firmware bench (MicroPython on a PC). The numbers show what the
server does with a recording once it has one.

## What it was tested on

| Set | What it is | Real or made up | Licence |
| --- | --- | --- | --- |
| SLURP, headset (150 clips) | People giving a home assistant commands ("set an alarm for seven") | Real | CC BY 4.0 |
| SLURP, far microphone (150) | The same sentences, recorded from across a room | Real | CC BY 4.0 |
| NCHLT English (200) | South African English, short read phrases, 8 speakers | Real | CC BY 3.0 |
| EdAcc (210) | Conversation in seven accents (Indian, US, Southern British, Chinese, Spanish, Italian, Japanese) | Real | CC BY-SA 4.0 |
| DEMAND (17 rooms) | Room noise: kitchen, living room, office, cafeteria and others | Real | CC BY 4.0 |
| "Hey Jarvis" and "Hey Pico" | 189 Piper voices saying the wake word, 4 of them South African | **Made up** | - |

Also made up: the noise was *mixed into* the recordings by the computer at a chosen loudness (the
speech and the noise are real, their meeting is not), "a quiet or distant speaker" was partly the
real far microphone and partly the same recording turned down by 20 and 40 dB, and the echo in the
wake word test is simulated. EdAcc is conversation, which is harder than what one says to a robot,
so its scores are low for every model.

None of the audio is in the repository. The sets are on Hugging Face (`marcel-gohsen/slurp`,
`danielshaps/nchlt_speech_eng`, `edinburghcstr/edacc`, `philgzl/demand`).

## What was found and changed

1. **A fresh install could not hear at all.** faster-whisper 1.2.1 with PyAV 19 fails to open any
   recording. `speech/requirements.txt` now holds PyAV below 19, and recordings from the robot are
   read without PyAV. If the robot answers every question as if it heard nothing, run
   `pico-bot update`.
2. **Most of the wait was the recording itself.** The robot recorded a fixed five seconds however
   short the question. The server now listens while the recording arrives, starts on the answer
   when the speaker stops, and tells the robot to stop recording (new firmware, plain connection
   only; over an encrypted connection the robot records to the end but the answer is still started
   early).
3. **Whisper's settings.** Weighing five readings instead of one, and not asking for time stamps,
   got more words right in the same time. Very faint recordings are turned up first: Whisper
   returned nothing for one in six South African clips at 40 dB quieter.
4. **English-only models** were added to the list on the Voice page. For English they hear South
   African English noticeably better at the same speed.
5. **Whisper and the voice are loaded before the first question**, so the first answer of the day
   is not seconds slower than the rest.

## From the last word to the first sound

Seventeen real recordings through the whole chain: the firmware's request, the real speech service
with Whisper "base", a stand-in AI that takes 0.35 s, real Piper. Time from the end of the last
word to the first sound of the answer, median:

| | Seconds |
| --- | --- |
| Before | 4.1 |
| New server, robot not yet updated | 2.7 |
| New server and new firmware | 1.8 |

A real AI takes longer than 0.35 s to start answering, and that comes on top in every row. Of the
1.8 s, one second is the pause that tells it the speaker has finished (`QUIET_ENDS` in
`speech/wake.py`). Stopping after 0.8 s of quiet lost words at the end of sentences and 1.2 s did
not, so it is 1.0 s. Whisper starts reading half-way through that pause and the reading is thrown
away if the speaker carries on; on 600 recordings that cost no words (table at the end).

Since 0.18.0 that pause is a setting for each robot (**Voice**, *Waits … s of silence before it
answers*, 0.6 to 3 s), for people who stop to think mid-sentence, and the recording has no fixed
length any more: silence ends it, and the longest it listens (30 s, up to 2 minutes) is a safety net.
The robot also stops at silence over the encrypted connection and through Tailscale Funnel now.
Checked with the real speech service: two sentences with 1.4 s between them are cut after the
first at a 1.0 s wait and heard whole at 2.0 s; a press with nobody speaking is given up on after
8 s; seventeen sentences half a second apart run to a 30 s maximum and are read in about 2.5 s.

## Words heard right

Percent of words right, model "base", whole recordings through `/stt`:

| | Before | After |
| --- | --- | --- |
| Home commands, headset | 78 | 82 |
| Home commands, far microphone | 54 | 59 |
| South African English | 83 | 85 |
| Seven accents, conversation | 63 | 66 |
| Headset, kitchen noise | 73 | 77 |
| South African, kitchen noise | 78 | 82 |
| Headset, loud cafeteria | 53 | 56 |
| South African, loud cafeteria | 58 | 65 |
| Headset, 40 dB quieter | 69 | 80 |
| South African, 40 dB quieter | 63 | 76 |

Better in 15 of 16 conditions measured, at the same half a second per recording. The far
microphone stays the weak spot: four words in ten wrong with "base".

### Which model

Percent of words **wrong** on 100 clips each (lower is better) and seconds per recording. Whisper
on a CPU takes the same time for a short question as for a long one.

| Model | Headset | South African | Far microphone | Seconds |
| --- | --- | --- | --- | --- |
| tiny | 24 | 26 | | 0.35 |
| tiny.en | 22 | 23 | | 0.35 |
| base | 16 | 15 | 38 | 0.5 |
| base.en | 18 | 10 | 36 | 0.55 |
| small | 11 | 10 | 27 | 1.2 |
| small.en | 12 | 7 | | 1.1 |

For a household that speaks English to it, **base.en** is the pick: as quick as base, a third
fewer mistakes on South African English. **small** or **small.en** when it sits far from the
speaker and 0.6 s more is acceptable. The plain models are needed for any other language.

By accent (EdAcc, percent right, base then small): Indian 62 / 67, US 63 / 68, Southern British
59 / 66, Chinese 68 / 77, Spanish 53 / 65, Italian 75 / 80, Japanese 78 / 79.

## Silence

234 five-second clips of room noise with nobody talking to it. Whisper "heard" words in 10 of them
before and 16 after (some of those rooms have real people talking in the background). Without the
silence filter it was 40, so a recording in which no voice was noticed is still read with the
filter on, and a few more of Whisper's favourite inventions ("thank you", "okay", "bye") are
treated as nothing heard.

## The voice

Piper is not what one waits for. Time until the first sound for a sentence of 3, 12 and 30 words:
medium voices 0.05, 0.12 and 0.20 s; low voices a little less; a "high" voice 0.2, 0.9 and 1.35 s.
Loading a voice takes 0.4 to 2.9 s once.

## The wake word

- **"Hey Jarvis" (openWakeWord), false alarms:** one in about 0.6 hours of real speech, none in
  1.4 hours of real room noise, at the default sensitivity.
- **Does it catch the word:** all 189 made-up voices in a quiet room, with room noise and 20 dB
  quieter; 98 to 99.5 % with simulated echo. The four South African voices all scored the maximum.
  This is an easy test, because openWakeWord was itself taught with made-up voices. How it catches
  real people across a real room is not known.
- **A typed phrase ("hey pico", read by Whisper):** caught 40 of 40 made-up voices in quiet, living
  room and kitchen noise, and did not wake once in 12 minutes of real people talking.

## Not measured

- The robot's own microphone, speaker and body, and the early stop on a real board.
- Real people saying the wake word, and anyone at more than headset or one-room distance.
- Children's voices, Afrikaans and the other languages.
- A graphics card. With one, the larger models would be the obvious choice.

## Measuring it again

With a real speech service running, `scripts/speech-check.mjs` times the whole chain on your own
recordings (16 kHz mono WAV; after the colon, the second at which the last word ends):

```sh
pnpm build
SPEECH_URL=http://127.0.0.1:8096 node scripts/speech-check.mjs question.wav:2.4 other.wav:1.9
```

`EARLY=0` plays a robot that has not been updated, `STT_MODEL` and `TTS_VOICE` pick the model and
the voice, `THINK_MS` is how long the stand-in AI takes.

## Reading early in the closing pause

Percent of words wrong, 100 recordings per row, model "base":

| | Read at the end of the pause | Read half-way through |
| --- | --- | --- |
| South African, living room | 16.8 | 16.4 |
| South African, kitchen | 19.8 | 20.5 |
| Headset, living room | 24.9 | 24.7 |
| Headset, kitchen | 26.4 | 26.9 |
| Far microphone, living room | 44.6 | 44.0 |
| Far microphone, kitchen | 49.9 | 49.3 |
