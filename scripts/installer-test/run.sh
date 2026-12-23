#!/usr/bin/env bash
# Tests scripts/install.sh for real: in a container with systemd (as close to a fresh Proxmox
# container as Docker gets), against a pretend GitHub that serves old releases and this working
# tree as the "next" one, and that can be told to drop or damage a download.
#
#   scripts/installer-test/run.sh                 # every scenario
#   scripts/installer-test/run.sh fresh upgrade   # only these
#
# Scenarios: fresh, upgrade, downloads, broken, disk, interrupted, choices, button, sandbox.
# Needs Docker, Node.js and pnpm. Takes about fifteen minutes for everything.
#
# Settings:
#   BASE=debian:12       the system to test on (default ubuntu:24.04; debian:12 and debian:13 work too)
#   OLD="0.1.0 0.9.0"    releases to upgrade from (default: a spread from the first to the newest)
#   RELEASES=<folder>    where downloaded releases are kept between runs (default: ~/.cache/pico-bot-releases)
#   KEEP=1               leave the last container running, to look around in it (docker exec -it pbtest-... bash)
#   IMAGE_BARE / IMAGE_READY   use these images instead of building scripts/installer-test/Dockerfile
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

BASE="${BASE:-ubuntu:24.04}"
OLD="${OLD:-0.1.0 0.3.0 0.5.2 0.8.0 0.10.0}"
RELEASES="${RELEASES:-$HOME/.cache/pico-bot-releases}"
REPO="${PICO_BOT_REPO:-carelnel/pico-bot}"
API_PORT="${API_PORT:-8765}"
PORT="${PORT:-8195}"
NEXT=99.0.0      # this working tree, dressed up as a release newer than any real one
NEWER=99.0.1     # the same again, one version on
BROKEN=99.0.9    # a release whose portal exits at once
API="http://127.0.0.1:$API_PORT"
NAME="pbtest-$$"
PASSED=0
FAILED=()

say() { printf '\n\033[1;34m== %s\033[0m\n' "$*"; }
pass() {
  PASSED=$((PASSED + 1))
  printf '  \033[32mok\033[0m    %s\n' "$1"
}
fail() {
  FAILED+=("$SCENARIO: $1")
  printf '  \033[31mFAIL\033[0m  %s\n' "$1"
  [ -z "${2:-}" ] || printf '%s\n' "$2" | tail -n 25 | sed 's/^/        /'
}

# --- the machine -----------------------------------------------------------------

# Settings a proxy needs, handed on to the container when the host has them.
PASS_ENV=()
for var in HTTPS_PROXY https_proxy CURL_CA_BUNDLE SSL_CERT_FILE PIP_CERT REQUESTS_CA_BUNDLE NODE_EXTRA_CA_CERTS; do
  [ -n "${!var:-}" ] && PASS_ENV+=(-e "$var")
done

# Runs a command line as root in the container, with the installer pointed at the pretend GitHub.
in_box() {
  docker exec "${PASS_ENV[@]}" -e PICO_BOT_API_URL="$API" -e PICO_BOT_UNATTENDED=1 -e PICO_BOT_PORT="$PORT" \
    -e PICO_BOT_START_WAIT="${START_WAIT:-40}" -e PICO_BOT_NO_SPEECH="${NO_SPEECH-1}" "$NAME" bash -c "$1" 2>&1
}

new_box() {
  local image="${1:-$IMAGE_READY}" state=""
  docker rm -f "$NAME" > /dev/null 2>&1
  docker run -d --name "$NAME" --network host --privileged --cgroupns=host -v /sys/fs/cgroup:/sys/fs/cgroup:rw \
    --tmpfs /run --tmpfs /run/lock --tmpfs /tmp:exec "$image" > /dev/null || exit 1
  for _ in $(seq 1 40); do
    state=$(docker exec "$NAME" systemctl is-system-running 2> /dev/null)
    [ "$state" = running ] || [ "$state" = degraded ] && return 0
    sleep 1
  done
  echo "systemd didn't come up in the container (state: $state)" >&2
  docker logs "$NAME" 2>&1 | tail -n 20 >&2
  exit 1
}

latest() { echo "v$1" > "$RELEASES/latest"; }
fault() { echo "${1:-}" > "$RELEASES/fault"; }
version_now() { in_box "curl -fsS --max-time 5 http://127.0.0.1:$PORT/api/health" | grep -o '"version":"[^"]*"' | cut -d'"' -f4; }
set_name() { in_box "curl -fsS -X PUT -H 'content-type: application/json' -d '{\"robotName\":\"$1\"}' http://127.0.0.1:$PORT/api/settings/ai > /dev/null"; }
name_now() { in_box "curl -fsS http://127.0.0.1:$PORT/api/settings" | grep -o '"robotName":"[^"]*"' | head -1 | cut -d'"' -f4; }

# expect <what> <wanted> <got> [output to show when it differs]
expect() {
  if [ "$2" = "$3" ]; then pass "$1"; else fail "$1 (wanted '$2', got '$3')" "${4:-}"; fi
}
# expect_in <what> <text that must be there> <output>
expect_in() {
  if grep -qF -- "$2" <<< "$3"; then pass "$1"; else fail "$1 (no '$2' in the output)" "$3"; fi
}

install_release() {
  local v="$1"
  latest "$v"
  in_box "cd /root && curl -fsS $API/assets/v$v/install.sh -o install-$v.sh && PICO_BOT_VERSION=v$v bash install-$v.sh"
}

# --- setting up -------------------------------------------------------------------

prepare() {
  say "Preparing"
  mkdir -p "$RELEASES"
  local v
  for v in $OLD; do
    [ -s "$RELEASES/v$v/pico-bot-$v.tar.gz" ] && [ -s "$RELEASES/v$v/install.sh" ] && continue
    echo "  downloading release $v"
    mkdir -p "$RELEASES/v$v"
    if ! curl -fsSL --retry 3 "https://github.com/$REPO/releases/download/v$v/pico-bot-$v.tar.gz" -o "$RELEASES/v$v/pico-bot-$v.tar.gz" ||
      ! curl -fsSL --retry 3 "https://github.com/$REPO/releases/download/v$v/install.sh" -o "$RELEASES/v$v/install.sh"; then
      echo "couldn't download release $v" >&2
      exit 1
    fi
  done

  echo "  building this working tree as release $NEXT"
  local stage
  stage=$(mktemp -d)
  git ls-files -co --exclude-standard | tar -cf - -T - | tar -xf - -C "$stage"
  (
    cd "$stage" || exit 1
    current=$(node -p "require('./package.json').version")
    sed -i "s/\"version\": \"$current\"/\"version\": \"$NEXT\"/" package.json
    sed -i "s/FIRMWARE_VERSION = '$current'/FIRMWARE_VERSION = '$NEXT'/" server/utils/firmware.ts
    CI=true bash scripts/package.sh
  ) > "$RELEASES/build.log" 2>&1 || {
    tail -n 30 "$RELEASES/build.log" >&2
    echo "the build failed (full log: $RELEASES/build.log)" >&2
    exit 1
  }
  rm -rf "$RELEASES/v$NEXT" "$RELEASES/v$NEWER" "$RELEASES/v$BROKEN"
  mkdir -p "$RELEASES/v$NEXT" "$RELEASES/v$NEWER" "$RELEASES/v$BROKEN"
  cp "$stage/dist/pico-bot-$NEXT.tar.gz" scripts/install.sh "$RELEASES/v$NEXT/"

  # One version on: the same build with its version number rewritten.
  mkdir "$stage/newer"
  tar -xzf "$RELEASES/v$NEXT/pico-bot-$NEXT.tar.gz" -C "$stage/newer"
  grep -rlF "$NEXT" "$stage/newer" | xargs sed -i "s/${NEXT//./\\.}/$NEWER/g"
  tar -czf "$RELEASES/v$NEWER/pico-bot-$NEWER.tar.gz" -C "$stage/newer" pico-bot
  cp scripts/install.sh "$RELEASES/v$NEWER/"

  # The broken one: the same files, but the portal gives up as soon as it starts.
  tar -xzf "$RELEASES/v$NEXT/pico-bot-$NEXT.tar.gz" -C "$stage/dist"
  echo "$BROKEN" > "$stage/dist/pico-bot/VERSION"
  echo 'console.error("this build is broken on purpose"); process.exit(1)' > "$stage/dist/pico-bot/server/index.mjs"
  tar -czf "$RELEASES/v$BROKEN/pico-bot-$BROKEN.tar.gz" -C "$stage/dist" pico-bot
  cp scripts/install.sh "$RELEASES/v$BROKEN/"
  rm -rf "$stage"

  if [ -z "${IMAGE_BARE:-}" ] || [ -z "${IMAGE_READY:-}" ]; then
    echo "  building the test machine from $BASE"
    IMAGE_BARE=pico-bot-installer-test:bare
    IMAGE_READY=pico-bot-installer-test:ready
    docker build -q --network host --build-arg BASE="$BASE" --target bare -t "$IMAGE_BARE" scripts/installer-test > /dev/null &&
      docker build -q --network host --build-arg BASE="$BASE" --target ready -t "$IMAGE_READY" scripts/installer-test > /dev/null || exit 1
  fi

  fault ""
  node scripts/installer-test/fake-github.mjs "$RELEASES" "$API_PORT" > "$RELEASES/fake-github.log" 2>&1 &
  FAKE_PID=$!
  sleep 1
  curl -fsS "$API/repos/$REPO/releases/latest" > /dev/null || {
    echo "the pretend GitHub didn't start (see $RELEASES/fake-github.log)" >&2
    exit 1
  }
}

finish() {
  [ -n "${FAKE_PID:-}" ] && kill "$FAKE_PID" 2> /dev/null
  [ "${KEEP:-0}" = 1 ] || docker rm -f "$NAME" > /dev/null 2>&1
}
trap finish EXIT

# --- scenarios --------------------------------------------------------------------

# A brand-new machine with nothing on it, following the README word for word.
scenario_fresh() {
  new_box "$IMAGE_BARE"
  latest "$NEXT"
  local out
  out=$(in_box "command -v curl > /dev/null && echo has-curl || echo no-curl")
  [ "$out" = no-curl ] && pass "a fresh machine has no curl (the README installs it first)"
  out=$(in_box "apt-get update -qq && apt-get install -y -qq curl > /dev/null 2>&1; cd /root && curl -fsSL $API/assets/v$NEXT/install.sh -o install.sh && bash install.sh")
  expect "fresh install answers as $NEXT" "$NEXT" "$(version_now)" "$out"
  expect_in "it says where to open the portal" "http://" "$out"
  expect_in "it says what to do next" "Build & flash" "$out"
  expect "services start with the machine" "enabled enabled" "$(in_box "systemctl is-enabled pico-bot pico-bot-update.path" | tr '\n' ' ' | sed 's/ $//')"
  expect "the 'update' shortcut is there" "/usr/local/bin/update" "$(in_box "command -v update")"
  out=$(in_box "pico-bot doctor; echo exit=\$?")
  expect_in "doctor finds nothing broken" "exit=0" "$out"
  expect_in "doctor says the portal answers" "The portal answers on port $PORT" "$out"
  out=$(in_box "pico-bot status")
  expect_in "status shows the version" "Installed:      $NEXT" "$out"
  expect_in "help lists the commands" "pico-bot doctor" "$(in_box "pico-bot help")"
  expect "nothing is left in /tmp" "" "$(in_box "ls /tmp | grep -v systemd-private" | tr '\n' ' ')"
  expect "the program folders are root's alone to write" "755 755 755" "$(in_box "umask 000; cd /root && bash install.sh > /dev/null 2>&1; stat -c %a /opt/pico-bot /opt/pico-bot/node /etc/pico-bot" | tr '\n' ' ' | sed 's/ $//')"

  # Installing over itself must be harmless.
  out=$(in_box "cd /root && bash install.sh")
  expect "running the installer again keeps it working" "$NEXT" "$(version_now)" "$out"

  set_name Keeper
  out=$(in_box "pico-bot backup")
  expect_in "backup writes a file" "backed up to" "$out"
  local file
  file=$(grep -o '/var/backups/pico-bot/[^ ]*manual.tar.gz' <<< "$out" | head -1)
  set_name Changed
  out=$(in_box "pico-bot restore $file")
  expect "restore puts the old setting back" "Keeper" "$(name_now)" "$out"
  expect_in "restore without a file lists backups" "manual.tar.gz" "$(in_box "pico-bot restore")"
  # Some other archive handed to restore: refused before anything is stopped.
  out=$(in_box "tar -czf /tmp/not-a-backup.tar.gz -C /etc hostname; pico-bot restore /tmp/not-a-backup.tar.gz; systemctl is-active pico-bot; rm -f /tmp/not-a-backup.tar.gz")
  expect_in "restore refuses a file that is not a backup" "isn't a Pico-Bot backup" "$out"
  expect "and leaves the portal running" "active" "$(tail -n 1 <<< "$out")" "$out"

  # Seven starts in a row use up systemd's allowance (five in ten seconds); the next command must
  # still be able to start the portal.
  out=$(in_box "for n in 1 2 3 4 5 6 7; do systemctl restart pico-bot 2> /dev/null; done; pico-bot backup > /dev/null; for n in \$(seq 1 20); do curl -fsS --max-time 2 http://127.0.0.1:$PORT/api/health > /dev/null 2>&1 && break; sleep 1; done; systemctl is-active pico-bot")
  expect "many starts in a row don't leave systemd refusing to start it" "active" "$out"
  expect "and the portal answers" "$NEXT" "$(version_now)"

  out=$(in_box "pico-bot uninstall && ls /var/lib/pico-bot | head -3")
  expect_in "uninstall keeps the data" "pico-bot.db" "$out"
  out=$(in_box "cd /root && bash install.sh")
  expect "installing again finds the old data" "Keeper" "$(name_now)" "$out"
  out=$(in_box "pico-bot uninstall --purge; ls -d /var/lib/pico-bot /etc/pico-bot /opt/pico-bot 2>&1 | grep -c 'No such'")
  expect_in "uninstall --purge removes everything" "3" "$out"
}

# Every old release, installed with its own installer, then updated with its own `update`.
scenario_upgrade() {
  local v out
  for v in $OLD; do
    new_box
    out=$(install_release "$v")
    expect "$v installs" "$v" "$(version_now)" "$out"
    set_name "From-$v"
    latest "$NEXT"
    out=$(in_box "update")
    expect "$v updates to $NEXT" "$NEXT" "$(version_now)" "$out"
    expect "$v: settings survive the update" "From-$v" "$(name_now)"
    expect "$v: the portal's update button gets connected" "active" "$(in_box "systemctl is-active pico-bot-update.path")"
    expect_in "$v: the command is the new one" "pico-bot doctor" "$(in_box "pico-bot help")"
    out=$(in_box "pico-bot doctor; echo exit=\$?")
    expect_in "$v: doctor is happy afterwards" "exit=0" "$out"
    out=$(in_box "pico-bot rollback")
    expect "$v: rollback goes back" "$v" "$(version_now)" "$out"
    out=$(in_box "pico-bot rollback")
    expect "$v: rollback again returns to $NEXT" "$NEXT" "$(version_now)" "$out"
  done
}

# GitHub down, a download cut off, a damaged download: nothing may change, nothing may be left behind.
scenario_downloads() {
  new_box
  local out first="$NEXT"
  install_release "$first" > /dev/null
  latest "$NEWER"
  for kind in api-down truncate corrupt; do
    fault "$kind"
    out=$(in_box "update; echo exit=\$?")
    expect_in "$kind: update says it failed" "exit=1" "$out"
    expect_in "$kind: it says nothing was changed" "Nothing was changed" "$out"
    expect "$kind: the old version still runs" "$first" "$(version_now)" "$out"
    expect "$kind: nothing is left in /tmp" "" "$(in_box "ls /tmp | grep -v systemd-private" | tr '\n' ' ')"
  done
  fault flaky
  out=$(in_box "update; echo exit=\$?")
  expect "a download that drops once is tried again" "$NEWER" "$(version_now)" "$out"
  fault ""
  out=$(in_box "pico-bot update 0.0.1; echo exit=\$?")
  expect_in "a release that doesn't exist is named" "There is no release v0.0.1" "$out"
}

# A release that doesn't start: back to the old one, with the old data, by itself.
scenario_broken() {
  new_box
  local out
  install_release "$NEXT" > /dev/null
  set_name Precious
  latest "$BROKEN"
  out=$(START_WAIT=12 in_box "update; echo exit=\$?")
  expect_in "the failed update says so" "exit=1" "$out"
  expect_in "it says nothing was lost" "Nothing was lost" "$out"
  expect "the old version runs again" "$NEXT" "$(version_now)" "$out"
  expect "the settings are still there" "Precious" "$(name_now)"
}

scenario_disk() {
  new_box
  local out
  install_release "$NEXT" > /dev/null
  latest "$BROKEN"   # anything newer: it must not get as far as installing it
  out=$(in_box "mkdir -p /var/backups/pico-bot && mount -t tmpfs -o size=64k tmpfs /var/backups/pico-bot && dd if=/dev/zero of=/var/lib/pico-bot/filler bs=1M count=3 2> /dev/null; update; echo exit=\$?")
  expect_in "an update without room for its backup refuses" "Not enough disk space" "$out"
  expect "and leaves the running version alone" "$NEXT" "$(version_now)" "$out"

  new_box
  latest "$NEXT"
  out=$(in_box "mkdir -p /opt/pico-bot && mount -t tmpfs -o size=20m tmpfs /opt/pico-bot; cd /root && curl -fsS $API/assets/v$NEXT/install.sh -o install.sh && bash install.sh; echo exit=\$?; ls /opt/pico-bot | wc -l")
  expect_in "a first install on a full disk refuses before starting" "Not enough disk space" "$out"
  expect_in "and has installed nothing" "exit=1" "$out"
}

# The power goes while an update is swapping folders.
scenario_interrupted() {
  new_box
  local out first="${OLD##* }"
  install_release "$first" > /dev/null
  latest "$NEXT"
  in_box "update" > /dev/null
  out=$(in_box "systemctl stop pico-bot; rm -rf /opt/pico-bot/app; pico-bot status")
  expect_in "a half-done update is noticed" "interrupted" "$out"
  expect_in "the version from before is back" "Installed:      $first" "$out"
  out=$(in_box "update")
  expect "and the update then goes through" "$NEXT" "$(version_now)" "$out"
}

# What was chosen at install time holds for later updates.
scenario_choices() {
  new_box
  local out first="${OLD##* }"
  install_release "$NEXT" > /dev/null
  expect "no speech service when it was left out" "no" "$(in_box "[ -d /opt/pico-bot/venv ] && echo yes || echo no")"
  latest "$BROKEN"
  out=$(NO_SPEECH='' START_WAIT=10 in_box "unset PICO_BOT_NO_SPEECH; update > /dev/null 2>&1; [ -d /opt/pico-bot/venv ] && echo yes || echo no")
  expect "an update doesn't add the speech service by itself" "no" "$out"
  expect "the port chosen at install is kept" "$PORT" "$(in_box "grep '^PORT=' /etc/pico-bot/pico-bot.env | cut -d= -f2")"
  out=$(in_box "PICO_BOT_PORT=99999 bash /root/install-$NEXT.sh > /dev/null 2>&1; grep '^PORT=' /etc/pico-bot/pico-bot.env | cut -d= -f2")
  expect "a later run doesn't rewrite the settings file" "$PORT" "$out"
}

# "Update the server now" in the portal: the portal leaves a note, systemd runs the update as root.
scenario_button() {
  new_box
  local out first="${OLD##* }" v=""
  install_release "$first" > /dev/null
  latest "$NEXT"
  in_box "update" > /dev/null
  in_box "pico-bot rollback --keep-data" > /dev/null
  expect "back on $first, ready to press the button" "$first" "$(version_now)"
  # The update the button starts runs without this test's settings, so they go in a drop-in.
  in_box "mkdir -p /etc/systemd/system/pico-bot-update.service.d && printf '[Service]\nEnvironment=PICO_BOT_API_URL=$API PICO_BOT_UNATTENDED=1 PICO_BOT_NO_SPEECH=1\n' > /etc/systemd/system/pico-bot-update.service.d/test.conf && systemctl daemon-reload && systemctl restart pico-bot-update.path && runuser -u pico-bot -- touch /var/lib/pico-bot/update-requested" > /dev/null
  for _ in $(seq 1 60); do
    v=$(version_now)
    [ "$v" = "$NEXT" ] && break
    sleep 1
  done
  expect "the note in the data folder starts an update" "$NEXT" "$v" "$(in_box "cat /var/log/pico-bot/update.log; systemctl status pico-bot-update.service --no-pager | tail -n 8")"
  for _ in $(seq 1 30); do
    [ "$(in_box "systemctl is-active pico-bot-update.service")" = inactive ] && break
    sleep 1
  done
  expect_in "the portal gets its copy of the log" "Updated Pico-Bot" "$(in_box "cat /var/lib/pico-bot/update.log")"
  expect "and that copy is the service user's own file" "pico-bot" "$(in_box "stat -c %U /var/lib/pico-bot/update.log")"
  expect_in "its output lands in the update log" "Updated Pico-Bot" "$(in_box "pico-bot logs update")"
  expect "the note is gone, so it doesn't run twice" "no" "$(in_box "[ -e /var/lib/pico-bot/update-requested ] && echo yes || echo no")"
}

# A machine that refuses systemd's sandboxing (status 226): doctor must name it.
scenario_sandbox() {
  new_box
  local out
  install_release "$NEXT" > /dev/null
  out=$(in_box "mkdir -p /etc/systemd/system/pico-bot.service.d && printf '[Service]\nReadWritePaths=/no/such/folder\n' > /etc/systemd/system/pico-bot.service.d/test.conf && systemctl daemon-reload && systemctl restart pico-bot; sleep 2; pico-bot doctor; echo exit=\$?")
  expect_in "doctor names the refused sandbox" "status 226" "$out"
  expect_in "doctor fails when the portal is down" "exit=1" "$out"
  out=$(in_box "rm -rf /etc/systemd/system/pico-bot.service.d; PICO_BOT_SANDBOX=off bash /root/install-$NEXT.sh > /dev/null 2>&1; grep -c ProtectSystem /etc/systemd/system/pico-bot.service; pico-bot doctor")
  expect_in "PICO_BOT_SANDBOX=off writes units without the sandbox" "run without systemd's sandbox" "$out"
  expect "and the portal runs that way" "$NEXT" "$(version_now)" "$out"
}

# --- run --------------------------------------------------------------------------

ALL="fresh upgrade downloads broken disk interrupted choices button sandbox"
WANTED="${*:-$ALL}"
prepare
for SCENARIO in $WANTED; do
  if ! declare -F "scenario_$SCENARIO" > /dev/null; then
    echo "unknown scenario: $SCENARIO (there are: $ALL)" >&2
    exit 2
  fi
  say "$SCENARIO"
  fault ""
  "scenario_$SCENARIO"
done

echo
if [ ${#FAILED[@]} -eq 0 ]; then
  echo "All $PASSED checks passed on $BASE."
else
  echo "$PASSED passed, ${#FAILED[@]} FAILED on $BASE:"
  printf '  %s\n' "${FAILED[@]}"
  exit 1
fi
