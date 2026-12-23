# Contributing

Changes are welcome: a fix, a board, a face, a personality, a clearer sentence in the docs.
[How it works](docs/development.md) explains the layout and how to run everything on your own
computer.

## Before you send a change

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
node scripts/check-firmware-zip.mjs          # the built server hands out real firmware and board tests
python3 -m py_compile firmware/*.py speech/*.py boardtests/*.py
python3 tests/boardtests_sim.py              # the board tests against a simulated board
pnpm test:api                                # the built server over HTTP
node scripts/talk-check.mjs                  # conversation, with a stand-in AI and a pretend robot
node scripts/robot-check.mjs                 # the real firmware (under MicroPython) against the built server
shellcheck scripts/*.sh scripts/installer-test/run.sh
```

CI runs the same on every pull request. Don't skip or disable a test to get it green; if a test
is wrong, fix the test and say why.

## Conventions

- **Words.** Everything a person reads (portal, installer messages, robot speech, docs) is in
  plain, full sentences for someone who has never built a robot. Say what to do next, not only
  what went wrong.
- **TypeScript and Vue.** No semicolons, single quotes; ESLint decides. Components are found by
  file name alone, so give each file a unique name.
- **Shell.** `scripts/install.sh` must pass `shellcheck` and run on a bare Debian or Ubuntu with
  only `bash`, `curl` and coreutils to start with. Every failure message says whether anything
  was changed.
- **Firmware.** MicroPython 1.22 or newer, on the Pico W (RP2040, little memory) as well as the
  ESP32-S3. No libraries beyond what is in `firmware/`. A new command needs a version gate on
  the server so older robots are not sent it.
- **Generated files.** `docs/troubleshooting.md`, `docs/wiring.md` and `docs/things-to-say.md` are
  written from `shared/help.ts`, `shared/boards.ts` and `shared/commands.ts`. Change the data,
  then run `UPDATE_DOCS=1 pnpm test docs`. A test fails when they are out of date.

## Adding things

| To add | Change |
| --- | --- |
| A voice command | `shared/commands.ts` (the entry and its pattern), its replies in `shared/replies.ts` and in every file in `personalities/`, the handler in `server/utils/respond.ts`. Then regenerate the docs |
| A face expression or chest animation | `shared/face.ts` or `shared/chest.ts`, and a line in `shared/usage.ts` saying when it appears (a test insists) |
| A board | `shared/boards.ts`: pins, labels, power pin, notes. The wiring page, the firmware zip, the board tests and the docs follow from it |
| A part | `shared/boards.ts` (its pins and a `partGuides` entry), the driver in `firmware/`, a board test or a step in one, a help entry in `shared/help.ts` |
| A help entry | `shared/help.ts`. Write the symptom as the person would say it, and the steps most likely first |
| A personality | A Markdown file in `personalities/`, with a line for every command key (a test lists what is missing) |

## The board tests

`boardtests/*.py` are stand-alone on purpose: each is pasted into Thonny on a board that may have
nothing else on it, so they share no module. The opening lines (the board block and the helpers
under it) are identical in every file, and a test keeps them so. The block between `# --- board`
and `# --- end board ---` is replaced by the portal with the chosen board's pins.

`tests/boardtests_sim.py` runs them against a simulated board with pretend parts and a pretend
person answering, including each wiring mistake the tests claim to find. It runs under ordinary
Python in a few seconds. It also runs under the MicroPython unix port
(`micropython tests/boardtests_sim.py`), which takes about seven minutes because the waits are
real, so CI doesn't do that.

Nothing here replaces trying a test on a real board. If you change one, say in the pull request
which board and part you ran it on.

## The installer

`scripts/installer-test/run.sh` installs and updates Pico-Bot for real, under systemd, in
throwaway containers. It needs Docker and about 15 minutes for everything.

```bash
scripts/installer-test/run.sh                 # every scenario
scripts/installer-test/run.sh fresh upgrade   # only these
BASE=debian:12 scripts/installer-test/run.sh  # on another system (default ubuntu:24.04)
OLD="0.8.0 0.10.0" scripts/installer-test/run.sh upgrade   # which old releases to upgrade from
KEEP=1 scripts/installer-test/run.sh broken   # leave the container running to look around
```

It builds the working tree as pretend releases 99.0.0 and 99.0.1, serves them from a pretend
GitHub (`fake-github.mjs`) that can also fail on demand, and downloads the real old releases to
upgrade from. Scenarios: `fresh`, `upgrade`, `downloads` (GitHub down, a download cut short, a
damaged file, a flaky connection), `broken` (a release that doesn't start), `disk` (full),
`interrupted` (killed halfway), `choices` (no speech, another port), `button` (the portal's
update button), `sandbox`.

CI runs it when the installer, the packaging or the test itself changes. Speech models are not
downloaded in the test.

## Releases

A release is made by merging a change to `version` in `package.json` into `main`. The release
workflow then builds `pico-bot-<version>.tar.gz` and publishes it with `install.sh`, and servers
pick it up with `update`.

When changing the version, three places must agree, and tests check them: `package.json`,
`FIRMWARE_VERSION` in `server/utils/firmware.ts`, and the first entry of `shared/whatsnew.ts`.
Add what changed to `CHANGELOG.md`. A pull request that is not a release leaves the version
alone and adds its lines under "Not released yet".

An installed server updates with the `install.sh` of the **new** release, so a change to the
installer must work when run over every older install. The `upgrade` scenario checks that.
