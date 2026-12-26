#!/usr/bin/env bash
# Installs Pico-Bot on Debian or Ubuntu (a Proxmox LXC, a VM or bare metal), and afterwards stays
# on the machine as the `pico-bot` command that updates it.
#
# First install, as root inside the container:
#   bash install.sh                                  # newest release; asks for the port
#   bash install.sh --tarball pico-bot-0.1.0.tar.gz  # offline install from a downloaded release
#   bash install.sh --help                           # every command and setting
#
# What it sets up:
#   - the portal (Node.js 22, a private copy in /opt/pico-bot/node), systemd unit pico-bot
#   - the speech service (Python venv with faster-whisper, Piper and openWakeWord), systemd unit pico-bot-speech
#   - the default Whisper model, Piper voice and wake word models, downloaded ahead of time
#
# Ports robots use: 8095 (portal, HTTP), 8097 (wake word microphone stream, TCP; WAKE_PORT in the
# env file), 8098 (the robots' encrypted door, HTTPS; DOOR_PORT) and 41234 (UDP, finding the
# server on the network).
#
# After that:
#   update                          # same as `pico-bot update`
#   pico-bot update [version]       # install the newest (or a given) release
#   pico-bot rollback               # back to the version before the last update
#   pico-bot status                 # versions, address, services
#   pico-bot doctor                 # checks everything and says how to fix what is wrong
#   pico-bot logs [speech|update]   # follow the portal (or speech) log; the log of updates
#   pico-bot backup                 # back up robots and settings now
#   pico-bot restore [file]         # put a backup back (lists them when no file is named)
#   pico-bot models                 # download the speech models again (after a failed download)
#   pico-bot voice <name>           # download another Piper voice, e.g. en_GB-alba-medium
#   pico-bot sim [name] [--quick]   # start a pretend robot, to try the portal without hardware
#   pico-bot password-reset         # forget the portal's password (if you set one and lost it)
#   pico-bot token                  # save a GitHub token (only while the repository is private)
#   pico-bot uninstall [--purge]    # remove Pico-Bot, keeping its data (--purge: data too)
#
# Environment:
#   PICO_BOT_PORT          portal port (default 8095, kept on update)
#   PICO_BOT_VERSION       release to install, e.g. v0.1.0 (default: latest)
#   PICO_BOT_GITHUB_TOKEN  token for a private repository; saved root-only for later updates
#   PICO_BOT_WHISPER       Whisper model to download at install (default base; tiny is faster)
#   PICO_BOT_VOICE         Piper voice to download at install (default en_US-lessac-medium)
#   PICO_BOT_NO_SPEECH     set to 1 to skip the speech service (no talking, everything else works);
#                          remembered for updates. Set to 0 with 'pico-bot update --force' to add it later
#   PICO_BOT_KEEP_BACKUPS  how many data backups to keep (default 5)
#   PICO_BOT_SANDBOX       off: run the services without systemd's sandboxing, for a container that
#                          doesn't allow it (the installer notices and does this itself); on: with it again
#   PICO_BOT_UNATTENDED    set to 1 to never ask a question (the defaults are used)
set -euo pipefail
# Whatever the shell was told, new files are for root to write and others to read at most.
umask 022

REPO="${PICO_BOT_REPO:-carelnel/pico-bot}"
API="${PICO_BOT_API_URL:-https://api.github.com}"
NODE_MAJOR=22
PREFIX=/opt/pico-bot
APP="$PREFIX/app"
PREVIOUS="$PREFIX/app.previous"
PREVIOUS_BACKUP="$PREFIX/app.previous.backup"
NODE="$PREFIX/node/bin/node"
VENV="$PREFIX/venv"
DATA_DIR=/var/lib/pico-bot
SPEECH_DIR="$DATA_DIR/speech"
# Spotify's own player and its sign-in, when somebody switched it on in the portal.
SPOTIFY_DIR="$DATA_DIR/spotify"
CONF_DIR=/etc/pico-bot
ENV_FILE="$CONF_DIR/pico-bot.env"
TOKEN_FILE="$CONF_DIR/github-token"
BACKUP_DIR=/var/backups/pico-bot
KEEP_BACKUPS="${PICO_BOT_KEEP_BACKUPS:-5}"
START_WAIT="${PICO_BOT_START_WAIT:-60}"
UNIT=/etc/systemd/system/pico-bot.service
SPEECH_UNIT=/etc/systemd/system/pico-bot-speech.service
# "Update the server now" in the portal: the portal leaves a note in its data folder, and this
# pair of units (run as root) sees it and runs "pico-bot update".
UPDATE_PATH_UNIT=/etc/systemd/system/pico-bot-update.path
UPDATE_UNIT=/etc/systemd/system/pico-bot-update.service
# Root's own log of updates started from the portal. Root never writes into the data folder (it
# belongs to the service's user); a copy for the portal to show is made as that user instead.
LOG_DIR=/var/log/pico-bot
UPDATE_LOG="$LOG_DIR/update.log"
# Present when this machine doesn't allow systemd's sandboxing (see start_and_wait).
NO_SANDBOX="$CONF_DIR/no-sandbox"
# Present when the speech service was left out at install, so that updates leave it out too.
NO_SPEECH="$CONF_DIR/no-speech"
PRELOAD_LOG="$PREFIX/models.log"
CLI=/usr/local/bin/pico-bot
SHORTCUT=/usr/local/bin/update
SHORTCUT_MARK="pico-bot-update-shortcut"
SERVICE_USER=pico-bot
SPEECH_PORT=8096

if [ -t 1 ]; then BLUE='\033[1;34m' YELLOW='\033[1;33m' RED='\033[1;31m' OFF='\033[0m'; else BLUE='' YELLOW='' RED='' OFF=''; fi
info() { printf '%b==>%b %s\n' "$BLUE" "$OFF" "$*"; }
warn() { printf '%bwarning:%b %s\n' "$YELLOW" "$OFF" "$*" >&2; }
die() { printf '%berror:%b %s\n' "$RED" "$OFF" "$*" >&2; exit 1; }
interactive() { [ -t 0 ] && [ "${PICO_BOT_UNATTENDED:-0}" != 1 ]; }

# Temporary files and folders, removed however the script ends.
CLEANUP=()
cleanup() {
  local item
  for item in "${CLEANUP[@]:-}"; do
    [ -n "$item" ] && rm -rf "$item"
  done
  return 0
}
trap cleanup EXIT

# Runs a download up to four times, from the start each time: with_retries <file> <command...>.
# Home connections drop now and then, and a half-arrived file is worse than none.
with_retries() {
  local out="$1" try
  shift
  for try in 1 2 3 4; do
    rm -f "$out"
    "$@" -o "$out" && return 0
    [ "$try" -lt 4 ] || break
    warn "The download stopped early. Trying again ($try of 3)."
    sleep $((try * 2))
  done
  rm -f "$out"
  return 1
}

# Free space in MB on the disk that holds (or will hold) $1.
free_mb() {
  local dir="$1"
  while [ ! -d "$dir" ]; do dir=$(dirname "$dir"); done
  df -Pm "$dir" 2> /dev/null | awk 'NR == 2 { print $4 }'
}

# Which disk $1 is on, to tell whether two folders share their space.
disk_of() {
  local dir="$1"
  while [ ! -d "$dir" ]; do dir=$(dirname "$dir"); done
  df -P "$dir" 2> /dev/null | awk 'NR == 2 { print $6 }'
}

# need_space <folder> <MB> <what it is for>: stops before anything is half-installed.
need_space() {
  local have
  have=$(free_mb "$1")
  [ -n "$have" ] || return 0
  [ "$have" -ge "$2" ] && return 0
  die "Not enough disk space for $3: $(disk_of "$1") has $have MB free and about $2 MB is needed. Free some space (old backups are in $BACKUP_DIR) or give the container a bigger disk, then run this again. Nothing was changed."
}

# Choices made at install time hold for later updates, unless the setting is given again.
if [ -z "${PICO_BOT_NO_SPEECH+set}" ] && [ -f "$NO_SPEECH" ]; then PICO_BOT_NO_SPEECH=1; fi

case "$(uname -m)" in
  x86_64) ARCH=x64 ;;
  aarch64 | arm64) ARCH=arm64 ;;
  *) die "Unsupported architecture: $(uname -m)" ;;
esac

need_root() { [ "$(id -u)" -eq 0 ] || die "Run this as root (or: sudo $*)."; }

take_lock() {
  [ "${PICO_BOT_LOCKED:-0}" = 1 ] && return
  mkdir -p /run/lock
  exec 9> /run/lock/pico-bot-install.lock
  if command -v flock > /dev/null && ! flock -n 9; then die "Another Pico-Bot install or update is running."; fi
  export PICO_BOT_LOCKED=1
}

# --- GitHub ------------------------------------------------------------------

load_token() {
  if [ -z "${PICO_BOT_GITHUB_TOKEN:-}" ] && [ -r "$TOKEN_FILE" ]; then
    PICO_BOT_GITHUB_TOKEN=$(tr -d '[:space:]' < "$TOKEN_FILE")
  fi
}

# The token reaches curl through a pipe, so it never shows in the process list.
github() {
  if [ -n "${PICO_BOT_GITHUB_TOKEN:-}" ]; then
    curl -fsSL -H @<(printf 'Authorization: Bearer %s\n' "$PICO_BOT_GITHUB_TOKEN") "$@"
  else
    curl -fsSL "$@"
  fi
}

save_token() {
  [ -n "${PICO_BOT_GITHUB_TOKEN:-}" ] || return 0
  if [ -r "$TOKEN_FILE" ] && [ "$(tr -d '[:space:]' < "$TOKEN_FILE")" = "$PICO_BOT_GITHUB_TOKEN" ]; then return 0; fi
  mkdir -p "$CONF_DIR"
  (umask 077 && printf '%s\n' "$PICO_BOT_GITHUB_TOKEN" > "$TOKEN_FILE.new")
  mv "$TOKEN_FILE.new" "$TOKEN_FILE"
  info "GitHub token saved for updates in $TOKEN_FILE (root only)"
}

ask_token() {
  local token=""
  read -rsp "GitHub token (input is hidden): " token < /dev/tty
  echo
  PICO_BOT_GITHUB_TOKEN=$(printf '%s' "$token" | tr -d '[:space:]')
  [ -n "$PICO_BOT_GITHUB_TOKEN" ] || die "No token entered."
}

# Asks GitHub's API for $1. Leaves the answer in the file $ANSWER and its status in HTTP
# (000 when GitHub couldn't be reached at all).
ask_github() {
  if [ -z "${ANSWER:-}" ]; then
    ANSWER=$(mktemp)
    CLEANUP+=("$ANSWER")
  fi
  HTTP=$(github -H "Accept: application/vnd.github+json" --retry 2 --retry-delay 2 --connect-timeout 20 -o "$ANSWER" -w '%{http_code}' "$1" 2> /dev/null) || true
  HTTP="${HTTP:-000}"
}

# Sets TAG, ASSET_URL, DIGEST and INSTALLER_URL for the release named by $1 (default: latest).
read_release() {
  local tag="${1:-}" url json
  if [ -n "$tag" ]; then
    [[ "$tag" == v* ]] || tag="v$tag"
    url="$API/repos/$REPO/releases/tags/$tag"
  else
    url="$API/repos/$REPO/releases/latest"
  fi
  ask_github "$url"
  if [ "$HTTP" != 200 ] && [ -z "${PICO_BOT_GITHUB_TOKEN:-}" ] && [[ "$HTTP" == 40[14] ]] && [ -z "$tag" ] && interactive; then
    info "GitHub has no public releases of $REPO (is the repository private?). Paste a token that can read it."
    ask_token
    ask_github "$url"
    [ "$HTTP" = 200 ] || die "That token can't read releases of $REPO. It needs Contents: Read-only on that repository."
  fi
  case "$HTTP" in
    200) ;;
    000) die "Couldn't reach GitHub (${API#https://}). Check that this machine is online and can look up names: try 'curl -I https://github.com'. Nothing was changed." ;;
    401) die "GitHub refused the saved token (it may have expired). Save a new one with: pico-bot token" ;;
    403 | 429) die "GitHub is limiting requests from this address for now. Try again in an hour, or save a token so it stops happening: pico-bot token" ;;
    404)
      [ -n "$tag" ] && die "There is no release $tag of $REPO. See the list at https://github.com/$REPO/releases"
      die "Couldn't read releases of $REPO from GitHub. If the repository is private, set PICO_BOT_GITHUB_TOKEN or run: pico-bot token"
      ;;
    5*) die "GitHub is having trouble right now (it answered $HTTP). Try again in a few minutes. Nothing was changed." ;;
    *) die "GitHub gave an unexpected answer ($HTTP) about releases of $REPO. Try again in a few minutes." ;;
  esac
  json=$(cat "$ANSWER")
  local fields
  # shellcheck disable=SC2016 # JavaScript, meant to stay unexpanded
  fields=$(printf '%s' "$json" | "$NODE" -e '
    let data = ""
    process.stdin.on("data", (c) => (data += c)).on("end", () => {
      const release = JSON.parse(data)
      const assets = release.assets || []
      const app = assets.find((a) => /^pico-bot-.*\.tar\.gz$/.test(a.name))
      const installer = assets.find((a) => a.name === "install.sh")
      console.log([release.tag_name || "", app ? app.url : "", (app && app.digest) || "", installer ? installer.url : ""].join("|"))
    })')
  IFS='|' read -r TAG ASSET_URL DIGEST INSTALLER_URL <<< "$fields"
  [ -n "$TAG" ] || die "GitHub sent an unexpected answer about releases of $REPO."
}

download_release() {
  read_release "${PICO_BOT_VERSION:-}"
  [ -n "$ASSET_URL" ] || die "Release $TAG has no pico-bot tarball attached."
  TARBALL=$(mktemp --suffix=.tar.gz)
  DOWNLOADED=$TARBALL
  CLEANUP+=("$TARBALL")
  info "Downloading Pico-Bot ${TAG#v}"
  local try
  for try in 1 2; do
    with_retries "$TARBALL" github -H "Accept: application/octet-stream" --connect-timeout 20 "$ASSET_URL" ||
      die "The download of Pico-Bot ${TAG#v} kept stopping early. Check the internet connection and run this again. Nothing was changed."
    [[ "$DIGEST" == sha256:* ]] || return 0
    [ "$(sha256sum "$TARBALL" | cut -d' ' -f1)" = "${DIGEST#sha256:}" ] && return 0
    [ "$try" = 1 ] && warn "The download arrived damaged (its checksum is wrong). Fetching it once more."
  done
  die "The download of Pico-Bot ${TAG#v} arrived damaged twice (its checksum is wrong). Try again later. Nothing was changed."
}

# --- System pieces -----------------------------------------------------------

install_packages() {
  local missing=() pkg
  local wanted=(curl ca-certificates xz-utils tar ffmpeg)  # ffmpeg: radio and your own music on the robot
  [ "${PICO_BOT_NO_SPEECH:-0}" = 1 ] || wanted+=(python3 python3-venv python3-pip)
  for pkg in "${wanted[@]}"; do
    dpkg -s "$pkg" > /dev/null 2>&1 || missing+=("$pkg")
  done
  if [ ${#missing[@]} -gt 0 ]; then
    info "Installing ${missing[*]}"
    # A fresh machine is often busy with its own first updates: wait for that instead of failing.
    local apt=(apt-get -o DPkg::Lock::Timeout=300)
    "${apt[@]}" update -qq || warn "'apt-get update' reported a problem; trying to install anyway."
    DEBIAN_FRONTEND=noninteractive "${apt[@]}" install -y -qq --no-install-recommends "${missing[@]}" > /dev/null ||
      die "Couldn't install ${missing[*]}. Run 'apt-get update && apt-get install ${missing[*]}' to see why, fix that, then run this again."
  fi
}

# For copying backups to a network drive. Nothing else needs it, so going without is fine.
install_smbclient() {
  dpkg -s smbclient > /dev/null 2>&1 && return 0
  info "Installing smbclient (for backups on a network drive)"
  DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=300 install -y -qq --no-install-recommends smbclient > /dev/null 2>&1 ||
    warn "Couldn't install smbclient. Everything works without it, except copying backups to a network drive. Later: apt-get update && apt-get install smbclient"
}

# For Spotify on the robot's own speaker: Spotify's player needs a sound card, and PulseAudio stands
# in for one. The portal starts it only when that is switched on. Nothing else needs it.
install_pulseaudio() {
  dpkg -s pulseaudio libatomic1 > /dev/null 2>&1 && return 0
  info "Installing PulseAudio (for Spotify on the robot's own speaker)"
  DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=300 install -y -qq --no-install-recommends pulseaudio libatomic1 > /dev/null 2>&1 ||
    warn "Couldn't install PulseAudio. Everything works without it, except Spotify on the robot's own speaker. Later: apt-get update && apt-get install pulseaudio libatomic1"
}

# A private Node.js, so Pico-Bot never fights with whatever else is on the machine.
install_node() {
  if [ -x "$NODE" ] && [[ "$("$NODE" -v 2> /dev/null)" == "v$NODE_MAJOR."* ]]; then return; fi
  info "Installing Node.js $NODE_MAJOR"
  local version tmp file
  version=$(curl -fsSL --retry 2 --retry-delay 2 --connect-timeout 20 https://nodejs.org/dist/index.json | grep -o "\"version\":\"v$NODE_MAJOR\.[0-9.]*\"" | head -1 | cut -d'"' -f4) || true
  [ -n "$version" ] || die "Couldn't reach nodejs.org to find Node.js $NODE_MAJOR. Check that this machine is online ('curl -I https://nodejs.org'), then run this again."
  tmp=$(mktemp -d)
  CLEANUP+=("$tmp")
  file="node-$version-linux-$ARCH.tar.xz"
  with_retries "$tmp/$file" curl -fsSL --connect-timeout 20 "https://nodejs.org/dist/$version/$file" ||
    die "The download of Node.js kept stopping early. Check the internet connection and run this again."
  # Checked against nodejs.org's own list, so a damaged download never gets unpacked.
  if curl -fsSL --retry 2 --connect-timeout 20 "https://nodejs.org/dist/$version/SHASUMS256.txt" -o "$tmp/sums" 2> /dev/null; then
    (cd "$tmp" && grep " $file\$" sums | sha256sum -c --status) || die "The Node.js download arrived damaged (its checksum is wrong). Run this again."
  fi
  rm -rf "$PREFIX/node.new"
  mkdir -p "$PREFIX/node.new"
  tar -xJf "$tmp/$file" -C "$PREFIX/node.new" --strip-components=1 || die "Couldn't unpack Node.js (is the disk full? 'df -h' shows it)."
  "$PREFIX/node.new/bin/node" -v > /dev/null 2>&1 || die "The downloaded Node.js doesn't run on this machine. Pico-Bot needs a 64-bit Debian 11 or Ubuntu 20.04, or newer."
  rm -rf "$PREFIX/node"
  mv "$PREFIX/node.new" "$PREFIX/node"
}

# The speech service's Python packages (faster-whisper, Piper, openWakeWord). Reinstalled only when a
# release changes the requirements files; the venv lives outside the app folder so updates stay quick.
install_speech() {
  [ "${PICO_BOT_NO_SPEECH:-0}" = 1 ] && return 0
  local req="$1/speech/requirements.txt" nodeps="$1/speech/requirements-nodeps.txt" want have
  [ -f "$req" ] || return 0
  want=$(cat "$req" "$nodeps" 2> /dev/null | sha256sum | cut -d' ' -f1)
  have=$(cat "$VENV/.requirements" 2> /dev/null || true)
  [ "$want" = "$have" ] && [ -x "$VENV/bin/python" ] && return 0
  info "Installing the speech service (Whisper and Piper; a few minutes the first time)"
  [ -x "$VENV/bin/python" ] || python3 -m venv "$VENV" || die "Couldn't create a Python environment (is python3-venv installed?)."
  "$VENV/bin/pip" install -q --upgrade pip > /dev/null
  if ! "$VENV/bin/pip" install -q -r "$req"; then
    warn "The speech packages didn't install. The portal works, but robots can't talk yet. Run 'update --force' to try again."
    return 0
  fi
  # openWakeWord asks for tflite-runtime, which has no builds for current Python; it runs on onnxruntime instead.
  if [ -f "$nodeps" ] && ! "$VENV/bin/pip" install -q --no-deps -r "$nodeps"; then
    warn "openWakeWord didn't install, so the wake word won't work yet. Run 'update --force' to try again."
  fi
  echo "$want" > "$VENV/.requirements"
}

# Downloads the default Whisper model and Piper voice now, so the first conversation isn't slow.
preload_models() {
  [ "${PICO_BOT_NO_SPEECH:-0}" = 1 ] && return 0
  [ -x "$VENV/bin/python" ] || return 0
  local whisper="${PICO_BOT_WHISPER:-base}" voice="${PICO_BOT_VOICE:-en_US-lessac-medium}"
  info "Downloading the Whisper model '$whisper', the Piper voice '$voice' and the wake word models"
  if ! speech_run --preload wakeword "$whisper" "$voice" > "$PRELOAD_LOG" 2>&1; then
    warn "Couldn't download the speech models now (huggingface.co or github.com didn't answer; details in $PRELOAD_LOG). Everything else is installed. The models download by themselves the first time the robot listens or talks, which makes that first answer slow; to fetch them ahead of time, run: pico-bot models"
    return 1
  fi
}

speech_run() {
  (cd "$APP/speech" && runuser -u "$SERVICE_USER" -- env SPEECH_DATA_DIR="$SPEECH_DIR" HF_HOME="$SPEECH_DIR/hf" "$VENV/bin/python" server.py "$@")
}

ensure_user() {
  id "$SERVICE_USER" > /dev/null 2>&1 || useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
  mkdir -p "$DATA_DIR" "$SPEECH_DIR" "$CONF_DIR"
  chown "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR" "$SPEECH_DIR"
  chmod 750 "$DATA_DIR"
}

remember_choices() {
  if [ "${PICO_BOT_NO_SPEECH:-0}" = 1 ]; then touch "$NO_SPEECH"; else rm -f "$NO_SPEECH"; fi
  case "${PICO_BOT_SANDBOX:-}" in
    off) touch "$NO_SANDBOX" ;;
    on) rm -f "$NO_SANDBOX" ;;
  esac
}

write_config() {
  [ -f "$ENV_FILE" ] && return
  local port="${PICO_BOT_PORT:-}"
  if [ -z "$port" ] && interactive; then read -r -p "Port for the Pico-Bot portal [8095] (press Enter to keep it): " port; fi
  port="${port:-8095}"
  [[ "$port" =~ ^[0-9]+$ ]] && [ "$port" -ge 1 ] && [ "$port" -le 65535 ] || die "Invalid port: $port (a number from 1 to 65535; 8095 is the usual one)."
  if port_busy "$port"; then
    die "Port $port is already used by another program on this machine. Pick another one: PICO_BOT_PORT=8195 bash install.sh"
  fi
  cat > "$ENV_FILE" << CONF
# Pico-Bot settings. After a change: systemctl restart pico-bot
PORT=$port
HOST=0.0.0.0
DATA_DIR=$DATA_DIR
SPEECH_URL=http://127.0.0.1:$SPEECH_PORT
NODE_ENV=production
# Robots stream their microphone here when the wake word is on (TCP):
# WAKE_PORT=8097
# The robots' encrypted door, for robots away from home and encryption at home (TCP, HTTPS):
# DOOR_PORT=8098
# The portal's secure address (TCP, HTTPS), opened from the Virtual robot page so a browser allows
# the microphone there. PICO_BOT_SECURE_PORTAL=off means it can't be switched on:
# SECURE_PORT=8099
# The address robots use to reach this server, if the automatic guess is wrong (e.g. behind NAT):
# PUBLIC_URL=http://192.168.1.50:$port
# Only behind a reverse proxy that changes the address the browser sees: the portal addresses
# that may change settings, separated by commas.
# PICO_BOT_ALLOWED_ORIGINS=https://pico.example.com
# API keys can also go here instead of the portal's Brain page:
# ANTHROPIC_API_KEY=
# OPENAI_API_KEY=
CONF
  chmod 640 "$ENV_FILE"
  chgrp "$SERVICE_USER" "$ENV_FILE"
}

# Something is already listening on TCP port $1.
port_busy() {
  command -v ss > /dev/null || return 1
  ss -Hltn 2> /dev/null | awk -v port=":$1" '$4 ~ port "$" { found = 1 } END { exit !found }'
}

# systemd's sandboxing for the two services. Left out on a machine that doesn't allow it.
sandbox() {
  if [ "${PICO_BOT_SANDBOX:-}" = off ] || [ -f "$NO_SANDBOX" ]; then return 0; fi
  printf 'NoNewPrivileges=true\nProtectSystem=strict\nProtectHome=true\nPrivateTmp=true\nReadWritePaths=%s\n' "$*"
}

write_units() {
  cat > "$UNIT" << UNITFILE
[Unit]
Description=Pico-Bot portal
After=network-online.target pico-bot-speech.service
Wants=network-online.target

[Service]
Type=simple
User=$SERVICE_USER
EnvironmentFile=$ENV_FILE
Environment=PICO_BOT_SELF_UPDATE=1
WorkingDirectory=$APP
ExecStart=$NODE --disable-warning=ExperimentalWarning $APP/server/index.mjs
Restart=on-failure
RestartSec=5
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
$(sandbox "$DATA_DIR" -/mnt -/media)

[Install]
WantedBy=multi-user.target
UNITFILE

  cat > "$UPDATE_PATH_UNIT" << UNITFILE
[Unit]
Description=Pico-Bot: an update asked for from the portal

[Path]
PathExists=$DATA_DIR/update-requested
Unit=pico-bot-update.service

[Install]
WantedBy=multi-user.target
UNITFILE
  cat > "$UPDATE_UNIT" << UNITFILE
[Unit]
Description=Pico-Bot update (asked for from the portal)

[Service]
Type=oneshot
# The note is removed first, so a failed update isn't tried again and again.
ExecStartPre=/bin/rm -f $DATA_DIR/update-requested
ExecStart=$CLI update
# However it ended, the portal gets a copy of the log to show, written as its own user.
ExecStopPost=-/bin/sh -c 'tail -n 300 $UPDATE_LOG | runuser -u $SERVICE_USER -- sh -c "rm -f $DATA_DIR/update.log && cat > $DATA_DIR/update.log"'
StandardOutput=append:$UPDATE_LOG
StandardError=append:$UPDATE_LOG
UNITFILE
  mkdir -p "$LOG_DIR"
  chmod 755 "$LOG_DIR"

  if [ "${PICO_BOT_NO_SPEECH:-0}" = 1 ] || [ ! -x "$VENV/bin/python" ]; then
    rm -f "$SPEECH_UNIT"
    return
  fi
  cat > "$SPEECH_UNIT" << UNITFILE
[Unit]
Description=Pico-Bot speech (Whisper + Piper)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$SERVICE_USER
Environment=SPEECH_DATA_DIR=$SPEECH_DIR
Environment=HF_HOME=$SPEECH_DIR/hf
Environment=SPEECH_HOST=127.0.0.1
Environment=SPEECH_PORT=$SPEECH_PORT
WorkingDirectory=$APP/speech
ExecStart=$VENV/bin/python server.py
Restart=on-failure
RestartSec=5
$(sandbox "$SPEECH_DIR")

[Install]
WantedBy=multi-user.target
UNITFILE
}

install_commands() {
  if grep -q '^apply_update()' "$APP/install.sh" 2> /dev/null; then
    install -m 755 "$APP/install.sh" "$CLI"
  elif [ ! -x "$CLI" ]; then
    return 0
  fi
  local other
  other=$(command -v update 2> /dev/null || true)
  if [ -n "$other" ] && [ "$other" != "$SHORTCUT" ] && ! grep -q "$SHORTCUT_MARK" "$other" 2> /dev/null; then
    warn "Another 'update' command exists ($other), so use 'pico-bot update'."
    return
  fi
  if [ -e "$SHORTCUT" ] && ! grep -q "$SHORTCUT_MARK" "$SHORTCUT" 2> /dev/null; then
    warn "$SHORTCUT belongs to something else, so use 'pico-bot update'."
    return
  fi
  cat > "$SHORTCUT" << SCRIPT
#!/bin/sh
# $SHORTCUT_MARK
exec $CLI update "\$@"
SCRIPT
  chmod 755 "$SHORTCUT"
}

port() { grep '^PORT=' "$ENV_FILE" 2> /dev/null | cut -d= -f2 || echo 8095; }
installed_version() { cat "$1/VERSION" 2> /dev/null || echo unknown; }
address() {
  local ip
  ip=$(hostname -I 2> /dev/null | awk '{print $1}')
  echo "http://${ip:-<this-machine>}:$(port)"
}

wait_until_up() {
  local version="$1"
  for _ in $(seq 1 "$START_WAIT"); do
    [[ "$(curl -fsS --max-time 5 "http://127.0.0.1:$(port)/api/health" 2> /dev/null)" == *"\"version\":\"$version\""* ]] && return 0
    sleep 1
  done
  return 1
}

show_log() { journalctl -u pico-bot -n 20 --no-pager 2> /dev/null || true; }

# The services were stopped by systemd before they ran: it couldn't build their sandbox.
sandbox_refused() {
  [ "$(systemctl show pico-bot -p ExecMainStatus --value 2> /dev/null)" = 226 ] && return 0
  [ -f "$SPEECH_UNIT" ] && [ "$(systemctl show pico-bot-speech -p ExecMainStatus --value 2> /dev/null)" = 226 ]
}

# Writes the units, starts the services and waits for the portal to answer as version $1.
# An unprivileged Proxmox container without "nesting" doesn't let systemd sandbox a service
# (it ends with status 226/NAMESPACE before it runs), so the services are then started without.
start_and_wait() {
  write_units
  start_services
  wait_until_up "$1" && return 0
  if sandbox_refused && [ ! -f "$NO_SANDBOX" ]; then
    warn "This machine doesn't let systemd sandbox the services (in Proxmox: the container's Options, Features, 'nesting' is off). Starting them without the sandbox instead."
    touch "$NO_SANDBOX"
    write_units
    start_services
    wait_until_up "$1" && return 0
  fi
  return 1
}

# An update or rollback that was cut short (power, a closed terminal) can leave the app folder
# moved aside. Puts it back, so the next command starts from something that works.
recover_interrupted() {
  if [ ! -d "$APP" ] && [ -d "$PREFIX/app.swap" ]; then
    warn "An earlier rollback was interrupted. Putting the version from before it back."
    mv "$PREFIX/app.swap" "$APP"
  elif [ ! -d "$APP" ] && [ -d "$PREVIOUS" ]; then
    warn "An earlier update was interrupted. Putting the version from before it back."
    mv "$PREVIOUS" "$APP"
    rm -f "$PREVIOUS_BACKUP"
    if [ -d "$PREFIX/app.older" ]; then mv "$PREFIX/app.older" "$PREVIOUS"; fi
    if [ -f "$PREFIX/app.older.backup" ]; then mv "$PREFIX/app.older.backup" "$PREVIOUS_BACKUP"; fi
  fi
  rm -rf "$PREFIX/app.new" "$PREFIX/node.new"
}

# The size of the data that a backup holds (everything but the speech models and Spotify's player), in MB.
data_mb() {
  local all speech spotify
  all=$(du -sm "$DATA_DIR" 2> /dev/null | cut -f1)
  speech=$(du -sm "$SPEECH_DIR" 2> /dev/null | cut -f1)
  spotify=$(du -sm "$SPOTIFY_DIR" 2> /dev/null | cut -f1)
  echo $((${all:-0} - ${speech:-0} - ${spotify:-0}))
}

# Stops early, with nothing changed, when the disk is too full to finish.
check_space() {
  local updating="$1" app=60 data=20 backup=0
  if ! $updating; then
    app=400
    if [ "${PICO_BOT_NO_SPEECH:-0}" != 1 ]; then
      app=1900   # Node.js, the Python packages (about 700 MB) and room for pip to unpack them
      data=700   # the Whisper model, a voice and the wake word models
    fi
  else
    backup=$(($(data_mb) + 20))
  fi
  local root_app root_data root_backup
  root_app=$(disk_of "$PREFIX")
  root_data=$(disk_of "$DATA_DIR")
  root_backup=$(disk_of "$BACKUP_DIR")
  [ "$root_data" = "$root_app" ] && app=$((app + data)) && data=0
  [ "$root_backup" = "$root_app" ] && app=$((app + backup)) && backup=0
  [ "$root_backup" = "$root_data" ] && [ "$backup" -gt 0 ] && data=$((data + backup)) && backup=0
  need_space "$PREFIX" "$app" "Pico-Bot"
  [ "$data" -gt 0 ] && need_space "$DATA_DIR" "$data" "Pico-Bot's data"
  [ "$backup" -gt 0 ] && need_space "$BACKUP_DIR" "$backup" "the backup made before an update"
  return 0
}

# Things worth saying before a first install, none of which stop it.
check_machine() {
  [ -d /run/systemd/system ] || die "This machine doesn't run systemd, which starts Pico-Bot's services. A normal Debian or Ubuntu container or VM has it; a Docker container usually doesn't."
  local id="" version="" ram
  if [ -r /etc/os-release ]; then
    # shellcheck disable=SC1091
    id=$(. /etc/os-release && echo "${ID:-}")
    # shellcheck disable=SC1091
    version=$(. /etc/os-release && echo "${VERSION_ID:-}")
  fi
  case "$id:${version%%.*}" in
    debian:9 | debian:10 | ubuntu:16 | ubuntu:18) warn "This is an old $id ($version). Pico-Bot is tested on Debian 12 and 13 and Ubuntu 24.04; the speech service may not install here." ;;
  esac
  ram=$(awk '/^MemTotal:/ { print int($2 / 1024) }' /proc/meminfo 2> /dev/null || echo 0)
  if [ "${PICO_BOT_NO_SPEECH:-0}" != 1 ] && [ "${ram:-0}" -gt 0 ] && [ "$ram" -lt 900 ]; then
    warn "This machine has $ram MB of memory. Whisper needs about 1 GB to understand speech, so give the container 2 GB if you can (it can be changed later, without reinstalling)."
  fi
}

make_backup() {
  local label="$1" file
  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"
  file="$BACKUP_DIR/pico-bot-$(date +%Y%m%d-%H%M%S)-$label.tar.gz"
  # The speech models are big and download again by themselves, so they stay out of backups.
  # So does Spotify's player: it downloads again too, and its sign-in belongs on this machine only.
  tar -czf "$file.partial" --exclude="$(basename "$DATA_DIR")/speech" --exclude="$(basename "$DATA_DIR")/spotify" -C "$(dirname "$DATA_DIR")" "$(basename "$DATA_DIR")" || {
    rm -f "$file.partial"
    return 1
  }
  mv "$file.partial" "$file"
  echo "$file"
}

# Puts the database and settings back from a backup; the speech models and Spotify's player are left where they are.
restore_backup() {
  local file="$1" tmp name
  name=$(basename "$DATA_DIR")
  tmp=$(mktemp -d "$(dirname "$DATA_DIR")/.pico-bot-restore.XXXXXX")
  tar -xzf "$file" -C "$tmp"
  [ -d "$tmp/$name" ] || {
    rm -rf "$tmp"
    die "$file isn't a Pico-Bot backup."
  }
  find "$DATA_DIR" -mindepth 1 -maxdepth 1 ! -name speech ! -name spotify -exec rm -rf {} +
  find "$tmp/$name" -mindepth 1 -maxdepth 1 ! -name speech ! -name spotify -exec mv -t "$DATA_DIR" {} +
  rm -rf "$tmp"
}

prune_backups() {
  local keep_also="" file
  [ -f "$PREVIOUS_BACKUP" ] && keep_also=$(cat "$PREVIOUS_BACKUP")
  # shellcheck disable=SC2012 # the names are our own: pico-bot-<date>-<label>.tar.gz
  ls -1t "$BACKUP_DIR"/pico-bot-*.tar.gz 2> /dev/null | tail -n +$((KEEP_BACKUPS + 1)) | while read -r file; do
    [ "$file" = "$keep_also" ] || rm -f "$file"
  done
}

unpack() {
  local tmp
  tmp=$(mktemp -d)
  tar -xzf "$TARBALL" -C "$tmp"
  [ -f "$tmp/pico-bot/server/index.mjs" ] && [ -f "$tmp/pico-bot/VERSION" ] || {
    rm -rf "$tmp"
    die "That file isn't a Pico-Bot release."
  }
  rm -rf "$PREFIX/app.new"
  mv "$tmp/pico-bot" "$PREFIX/app.new"
  rm -rf "$tmp"
  chown -R root:root "$PREFIX/app.new"
}

start_services() {
  systemctl daemon-reload
  # systemd refuses a sixth start within ten seconds; several commands in a row (backup, restore,
  # install again) are deliberate starts, not a service that keeps falling over.
  systemctl reset-failed pico-bot pico-bot-speech 2> /dev/null || true
  if [ -f "$SPEECH_UNIT" ]; then
    systemctl enable pico-bot-speech > /dev/null 2>&1 || true
    systemctl restart pico-bot-speech
  else
    systemctl disable --now pico-bot-speech > /dev/null 2>&1 || true
  fi
  systemctl enable pico-bot > /dev/null 2>&1 || true
  systemctl restart pico-bot
  rm -f "$DATA_DIR/update-requested"
  systemctl enable --now pico-bot-update.path > /dev/null 2>&1 || true
}

stop_services() { systemctl stop pico-bot pico-bot-speech 2> /dev/null || true; }

# --- Commands ----------------------------------------------------------------

cmd_install() {
  need_root "bash install.sh"
  command -v apt-get > /dev/null || die "This installer supports Debian and Ubuntu only."
  take_lock
  recover_interrupted
  local updating=false
  [ -d "$APP" ] && updating=true
  $updating || check_machine
  check_space $updating

  install_packages
  install_smbclient
  install_pulseaudio
  mkdir -p "$PREFIX"
  install_node
  load_token
  [ -n "${TARBALL:-}" ] || download_release
  ensure_user
  write_config
  remember_choices
  save_token
  unpack
  install_speech "$PREFIX/app.new"

  if $updating; then apply_update; else first_install; fi
  rm -f "${DOWNLOADED:-}"
  install_commands

  if ! $updating; then
    local how="pico-bot update"
    [ "$(command -v update 2> /dev/null)" = "$SHORTCUT" ] && how="update"
    cat << DONE

  Pico-Bot is running. Open this in a browser on your own computer:

      $(address)

  What to do there, in order:
    1. Voice:          check that a voice is installed and press Try.
    2. Brain (AI):     paste a Claude or OpenAI key (optional: the built-in commands work without).
    3. Build & flash:  make your robot's files and follow the steps to put them on the board.
    4. Add a robot:    type the 4-digit code from its face.

  Later:   $how             install the newest version
           pico-bot doctor    check that everything works, and how to fix what doesn't
           pico-bot help      every command

  This address must stay the same for robots to find the server: in your router, give this
  machine a fixed (reserved) address.
DONE
  else
    info "Open $(address)"
  fi
}

first_install() {
  mv "$PREFIX/app.new" "$APP"
  preload_models || true
  local version
  version=$(installed_version "$APP")
  if ! start_and_wait "$version"; then
    show_log
    die "Pico-Bot is installed but isn't answering on port $(port). The log above usually says why (full log: journalctl -u pico-bot -n 100). 'pico-bot doctor' checks the usual causes; running this installer again is safe."
  fi
  info "Installed Pico-Bot $version"
}

apply_update() {
  local old new backup
  old=$(installed_version "$APP")
  new=$(installed_version "$PREFIX/app.new")
  info "Updating Pico-Bot $old to $new"
  stop_services
  if ! backup=$(make_backup "v$old"); then
    start_services
    die "Couldn't back up $DATA_DIR (is the disk full?). Nothing was changed."
  fi
  info "Data backed up to $backup"
  rm -rf "$PREFIX/app.older" "$PREFIX/app.older.backup"
  [ -d "$PREVIOUS" ] && mv "$PREVIOUS" "$PREFIX/app.older"
  [ -f "$PREVIOUS_BACKUP" ] && mv "$PREVIOUS_BACKUP" "$PREFIX/app.older.backup"
  mv "$APP" "$PREVIOUS"
  mv "$PREFIX/app.new" "$APP"
  echo "$backup" > "$PREVIOUS_BACKUP"
  if start_and_wait "$new"; then
    rm -rf "$PREFIX/app.older" "$PREFIX/app.older.backup"
    prune_backups
    info "Updated Pico-Bot $old to $new"
    return
  fi

  show_log
  warn "Pico-Bot $new didn't start. Going back to $old and the data from before the update."
  stop_services
  rm -rf "$APP"
  mv "$PREVIOUS" "$APP"
  rm -f "$PREVIOUS_BACKUP"
  [ -d "$PREFIX/app.older" ] && mv "$PREFIX/app.older" "$PREVIOUS"
  [ -f "$PREFIX/app.older.backup" ] && mv "$PREFIX/app.older.backup" "$PREVIOUS_BACKUP"
  restore_backup "$backup"
  start_and_wait "$old" || warn "$old isn't answering either; see: journalctl -u pico-bot -n 100, and run: pico-bot doctor"
  die "The update to $new failed, so Pico-Bot is back on $old with the robots and settings from before. Nothing was lost. The lines above say why $new didn't start; please report them at https://github.com/$REPO/issues"
}

require_installed() {
  if [ ! -d "$APP" ] && [ "$(id -u)" -eq 0 ] && { [ -d "$PREVIOUS" ] || [ -d "$PREFIX/app.swap" ]; }; then recover_interrupted; fi
  [ -d "$APP" ] || die "Pico-Bot isn't installed here. Install it first: bash install.sh"
}

# Keeps the log of updates started from the portal from growing for ever.
trim_update_log() {
  [ -f "$UPDATE_LOG" ] && [ "$(stat -c %s "$UPDATE_LOG" 2> /dev/null || echo 0)" -gt 262144 ] || return 0
  local keep
  keep=$(tail -n 300 "$UPDATE_LOG")
  printf '%s\n' "$keep" > "$UPDATE_LOG"
}

cmd_update() {
  need_root "pico-bot update"
  require_installed
  local force=false tag=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --force) force=true ;;
      -h | --help)
        echo "Usage: pico-bot update [version] [--force]"
        return
        ;;
      -*) die "Unknown option: $1" ;;
      *) tag="$1" ;;
    esac
    shift
  done
  take_lock
  trim_update_log
  load_token
  info "Checking for a new release ($(date '+%Y-%m-%d %H:%M'))"
  read_release "$tag"
  local current latest
  current=$(installed_version "$APP")
  latest="${TAG#v}"
  if [ "$current" = "$latest" ] && ! $force; then
    info "Pico-Bot $current is up to date."
    return
  fi
  # The new release's own installer does the update, so fixes to the installer arrive with it.
  local script=("$CLI" install) tmp=""
  if [ -n "$INSTALLER_URL" ]; then
    tmp=$(mktemp --suffix=-pico-bot-install.sh)
    CLEANUP+=("$tmp")
    if ! with_retries "$tmp" github -H "Accept: application/octet-stream" --connect-timeout 20 "$INSTALLER_URL" 2> /dev/null; then
      warn "Couldn't download the new installer; updating with the installed one."
    elif grep -q '^apply_update()' "$tmp"; then
      script=("$tmp" install)
    fi
  fi
  local status=0
  PICO_BOT_VERSION="$TAG" PICO_BOT_GITHUB_TOKEN="${PICO_BOT_GITHUB_TOKEN:-}" bash "${script[@]}" || status=$?
  return $status
}

cmd_rollback() {
  need_root "pico-bot rollback"
  require_installed
  local keep_data=false
  case "${1:-}" in
    --keep-data) keep_data=true ;;
    "") ;;
    *) die "Usage: pico-bot rollback [--keep-data]" ;;
  esac
  [ -d "$PREVIOUS" ] || die "There's no previous version to go back to."
  take_lock
  local current previous backup="" current_backup
  current=$(installed_version "$APP")
  previous=$(installed_version "$PREVIOUS")
  [ -f "$PREVIOUS_BACKUP" ] && backup=$(cat "$PREVIOUS_BACKUP")
  [ -n "$backup" ] && [ ! -f "$backup" ] && backup=""
  info "Going back from Pico-Bot $current to $previous"
  stop_services
  current_backup=$(make_backup "v$current") || {
    start_services
    die "Couldn't back up $DATA_DIR (is the disk full?). Nothing was changed."
  }
  info "Current data backed up to $current_backup"
  rm -rf "$PREFIX/app.swap"
  mv "$APP" "$PREFIX/app.swap"
  mv "$PREVIOUS" "$APP"
  mv "$PREFIX/app.swap" "$PREVIOUS"
  if [ -n "$backup" ] && ! $keep_data; then
    restore_backup "$backup"
    info "Robots and settings put back from $backup"
  fi
  echo "$current_backup" > "$PREVIOUS_BACKUP"
  install_speech "$APP"
  start_and_wait "$previous" || {
    show_log
    die "Pico-Bot $previous isn't answering. 'pico-bot rollback' again returns to $current."
  }
  install_commands
  prune_backups
  info "Pico-Bot is back on $previous. 'pico-bot rollback' again returns to $current."
}

cmd_token() {
  need_root "pico-bot token"
  case "${1:-}" in
    --remove)
      rm -f "$TOKEN_FILE"
      info "Saved GitHub token removed."
      return
      ;;
    "") ;;
    *) die "Usage: pico-bot token [--remove]" ;;
  esac
  [ -x "$NODE" ] || die "Pico-Bot isn't installed here."
  echo "Paste a GitHub token with Contents: Read-only access to $REPO."
  ask_token
  read_release ""
  rm -f "$TOKEN_FILE"
  save_token
  info "The newest release is ${TAG#v}."
}

cmd_status() {
  require_installed
  local current latest=""
  current=$(installed_version "$APP")
  echo "Installed:      $current"
  echo "Address:        $(address)"
  echo "Portal:         $(systemctl is-active pico-bot 2> /dev/null || true)$(curl -fsS --max-time 3 "http://127.0.0.1:$(port)/api/health" > /dev/null 2>&1 && echo ", answering" || echo ", NOT answering (see: pico-bot doctor)")"
  if [ -f "$SPEECH_UNIT" ]; then
    echo "Speech:         $(systemctl is-active pico-bot-speech 2> /dev/null || true)"
  else
    echo "Speech:         not installed"
  fi
  [ -d "$PREVIOUS" ] && echo "Previous:       $(installed_version "$PREVIOUS") (pico-bot rollback goes back to it)"
  if [ "$(id -u)" -eq 0 ]; then
    load_token
    # Made here, not inside the bracket below, so that it is tidied away when this command ends.
    ANSWER=$(mktemp)
    CLEANUP+=("$ANSWER")
    latest=$( (PICO_BOT_UNATTENDED=1 read_release "" && echo "${TAG#v}") 2> /dev/null || true)
    if [ -z "$latest" ]; then latest="couldn't check"; elif [ "$latest" = "$current" ]; then latest="$latest (up to date)"; else latest="$latest (install with: update)"; fi
    echo "Newest release: $latest"
  fi
  echo "Data:           $DATA_DIR ($(du -sh "$DATA_DIR" 2> /dev/null | cut -f1))"
  echo "Backups:        $(find "$BACKUP_DIR" -maxdepth 1 -name 'pico-bot-*.tar.gz' 2> /dev/null | wc -l) in $BACKUP_DIR"
  echo "Disk free:      $(free_mb "$DATA_DIR") MB"
}

cmd_voice() {
  need_root "pico-bot voice <name>"
  require_installed
  [ -n "${1:-}" ] || die "Usage: pico-bot voice <name>   e.g. en_GB-alba-medium (the portal's Voice page lists them all)"
  [ -x "$VENV/bin/python" ] || die "The speech service isn't installed."
  speech_run --preload "$1"
}

cmd_models() {
  need_root "pico-bot models"
  require_installed
  [ -x "$VENV/bin/python" ] || die "The speech service isn't installed here (it was skipped with PICO_BOT_NO_SPEECH). Run 'PICO_BOT_NO_SPEECH=0 pico-bot update --force' to add it."
  if preload_models; then info "The speech models are in place."; else exit 1; fi
}

cmd_backup() {
  need_root "pico-bot backup"
  require_installed
  take_lock
  need_space "$BACKUP_DIR" $(($(data_mb) + 20)) "a backup"
  local file
  # Stopped for the few seconds it takes, so the database is copied in one piece.
  stop_services
  file=$(make_backup manual) || {
    start_services
    die "Couldn't write the backup (is the disk full? 'df -h' shows it)."
  }
  start_services
  info "Robots and settings backed up to $file"
  info "Put it back with: pico-bot restore $file"
}

list_backups() {
  local file found=false
  while read -r file; do
    [ -n "$file" ] || continue
    found=true
    printf '  %s  (%s, %s)\n' "$file" "$(date -r "$file" '+%Y-%m-%d %H:%M')" "$(du -h "$file" | cut -f1)"
  done < <(ls -1t "$BACKUP_DIR"/pico-bot-*.tar.gz 2> /dev/null || true)
  $found
}

cmd_restore() {
  need_root "pico-bot restore"
  require_installed
  local file="${1:-}"
  if [ -z "$file" ]; then
    echo "Backups, newest first:"
    list_backups || echo "  (none yet: an update makes one, and so does 'pico-bot backup')"
    echo
    echo "Put one back with: pico-bot restore <file>"
    echo "The portal's own daily backups are on its System page."
    return
  fi
  [ -f "$file" ] || die "No such file: $file ('pico-bot restore' lists the backups)."
  tar -tzf "$file" > /dev/null 2>&1 || die "$file can't be read as a backup (it may be damaged or cut short)."
  # Looked at before anything is stopped: a file that is some other archive changes nothing.
  tar -tzf "$file" 2> /dev/null | grep "^\(\./\)\?$(basename "$DATA_DIR")/" > /dev/null || die "$file isn't a Pico-Bot backup. Nothing was changed."
  if interactive; then
    local answer
    read -r -p "Replace the robots, settings and history with the ones in $(basename "$file")? [y/N] " answer
    [[ "$answer" == [yY]* ]] || die "Nothing was changed."
  fi
  take_lock
  local before
  stop_services
  before=$(make_backup before-restore) || {
    start_services
    die "Couldn't back up the current data first (is the disk full?). Nothing was changed."
  }
  restore_backup "$file"
  start_services
  if wait_until_up "$(installed_version "$APP")"; then
    info "Restored $file"
    info "What was there before is in $before"
  else
    show_log
    die "The portal isn't answering with that backup. Put the data from before back with: pico-bot restore $before"
  fi
}

# One line of the doctor's report: ok / warn / bad, what was checked, and what to do about it.
DOCTOR_BAD=0
DOCTOR_WARN=0
report() {
  local state="$1" what="$2" fix="${3:-}"
  case "$state" in
    ok) printf '  [ ok ]  %s\n' "$what" ;;
    warn)
      DOCTOR_WARN=$((DOCTOR_WARN + 1))
      printf '  [ !! ]  %s\n' "$what"
      ;;
    bad)
      DOCTOR_BAD=$((DOCTOR_BAD + 1))
      printf '  [FAIL]  %s\n' "$what"
      ;;
  esac
  [ -z "$fix" ] || printf '          -> %s\n' "$fix"
}

service_report() {
  local unit="$1" name="$2" state code
  state=$(systemctl is-active "$unit" 2> /dev/null || true)
  if [ "$state" = active ]; then
    report ok "$name is running"
    return 0
  fi
  code=$(systemctl show "$unit" -p ExecMainStatus --value 2> /dev/null || true)
  if [ "$code" = 226 ]; then
    report bad "$name can't start: this machine doesn't allow systemd's sandboxing (status 226)" "In Proxmox: container, Options, Features, tick 'nesting', then restart the container. Or run: PICO_BOT_SANDBOX=off pico-bot update --force"
  else
    report bad "$name is not running (it is '$state')" "See why: journalctl -u $unit -n 40 --no-pager. Start it: systemctl restart $unit"
  fi
  return 1
}

cmd_doctor() {
  require_installed
  local p health free ram ip
  p=$(port)
  echo "Pico-Bot $(installed_version "$APP") on $(hostname)"
  echo

  echo "Services"
  if service_report pico-bot "The portal"; then
    health=$(curl -fsS --max-time 5 "http://127.0.0.1:$p/api/health" 2> /dev/null || true)
    if [ -n "$health" ]; then
      report ok "The portal answers on port $p"
    else
      report bad "The portal runs but doesn't answer on port $p" "Look at its log: pico-bot logs. PORT in $ENV_FILE must be $p; restart with: systemctl restart pico-bot"
    fi
  fi
  if [ -f "$SPEECH_UNIT" ]; then
    if service_report pico-bot-speech "The speech service"; then
      if curl -fsS --max-time 5 "http://127.0.0.1:$SPEECH_PORT/health" > /dev/null 2>&1; then
        report ok "The speech service answers"
      else
        report warn "The speech service runs but doesn't answer yet" "It can take half a minute after a start. If it stays like this: pico-bot logs speech"
      fi
    fi
  else
    report warn "The speech service isn't installed, so robots can't listen or talk" "Add it with: PICO_BOT_NO_SPEECH=0 pico-bot update --force"
  fi
  if [ "$(systemctl is-enabled pico-bot 2> /dev/null || true)" = enabled ]; then
    report ok "Pico-Bot starts by itself when the machine starts"
  else
    report bad "Pico-Bot won't start by itself after a restart of the machine" "systemctl enable pico-bot pico-bot-speech"
  fi
  if [ "$(systemctl is-active pico-bot-update.path 2> /dev/null || true)" = active ]; then
    report ok "The portal's 'Update the server' button is connected"
  else
    report warn "The portal's 'Update the server' button isn't connected" "Run once: pico-bot update --force"
  fi
  [ -f "$NO_SANDBOX" ] && report warn "The services run without systemd's sandbox, because this machine didn't allow it" "Fine at home. To have it back: in Proxmox tick the container's 'nesting' feature, then: PICO_BOT_SANDBOX=on pico-bot update --force"

  echo
  echo "Network"
  ip=$(hostname -I 2> /dev/null | awk '{ print $1 }')
  if [ -n "$ip" ]; then
    report ok "This machine's address is $ip, so the portal is at http://$ip:$p"
  else
    report bad "This machine has no network address" "Check the container's network settings (in Proxmox: Network, a bridge such as vmbr0, and DHCP or a fixed address)."
  fi
  if grep -q '^HOST=127\.' "$ENV_FILE" 2> /dev/null; then
    report bad "The portal only listens to this machine itself (HOST in $ENV_FILE)" "Set HOST=0.0.0.0 there, then: systemctl restart pico-bot"
  fi
  if command -v ss > /dev/null; then
    if ss -Hlun 2> /dev/null | awk '$4 ~ /:41234$/ { found = 1 } END { exit !found }'; then
      report ok "Robots can find this server on the network (UDP port 41234 is open here)"
    else
      report warn "Nothing listens on UDP port 41234, so robots can't search for this server" "It opens when the portal starts: systemctl restart pico-bot. A robot still works with the server address it was built with."
    fi
  fi
  local firewall=""
  command -v ufw > /dev/null && firewall=$(ufw status 2> /dev/null || true)
  if [[ "$firewall" == "Status: active"* ]]; then
    if grep -q "^$p" <<< "$firewall"; then
      report ok "The firewall (ufw) lets port $p through"
    else
      report bad "The firewall (ufw) is on and doesn't mention port $p, so robots and browsers are shut out" "ufw allow $p/tcp && ufw allow 8097/tcp && ufw allow 8098/tcp && ufw allow 41234/udp"
    fi
  fi
  if curl -fsS --max-time 8 -o /dev/null https://github.com 2> /dev/null; then
    report ok "github.com is reachable (updates)"
  else
    report warn "github.com isn't reachable from here, so updates can't be fetched" "Check the internet connection and DNS of this machine: cat /etc/resolv.conf"
  fi
  if [ -f "$SPEECH_UNIT" ]; then
    if curl -sS --max-time 8 -o /dev/null https://huggingface.co 2> /dev/null; then
      report ok "huggingface.co is reachable (speech models and voices)"
    else
      report warn "huggingface.co isn't reachable from here, so new voices and Whisper models can't be downloaded" "Models that are already downloaded keep working."
    fi
  fi

  echo
  echo "Speech models"
  if [ -f "$SPEECH_UNIT" ]; then
    if [ -n "$(find "$SPEECH_DIR" -name 'model.bin' -print -quit 2> /dev/null)" ]; then
      report ok "A Whisper model is downloaded (understanding speech)"
    else
      report warn "No Whisper model is downloaded yet, so the first thing you say takes a minute or fails" "pico-bot models"
    fi
    if [ -n "$(find "$SPEECH_DIR" -name '*.onnx' -size +5M -print -quit 2> /dev/null)" ]; then
      report ok "A voice is downloaded (talking)"
    else
      report warn "No voice is downloaded yet, so the robot can't talk" "pico-bot models   (or pick one on the portal's Voice page)"
    fi
  else
    report warn "Skipped: the speech service isn't installed"
  fi
  if command -v ffmpeg > /dev/null; then
    report ok "ffmpeg is installed (radio and your own music)"
  else
    report warn "ffmpeg is missing, so radio and music files can't play on the robot" "apt-get install -y ffmpeg"
  fi
  if command -v pulseaudio > /dev/null; then
    report ok "PulseAudio is installed (for Spotify on the robot's own speaker, if you switch that on)"
  else
    report warn "PulseAudio is missing, so Spotify can't play on the robot's own speaker" "apt-get install -y pulseaudio libatomic1"
  fi

  echo
  echo "This machine"
  free=$(free_mb "$DATA_DIR")
  if [ "${free:-0}" -lt 200 ]; then
    report bad "The disk is nearly full: $free MB free" "Delete old backups in $BACKUP_DIR, or give the container a bigger disk. A full disk stops history, backups and updates."
  elif [ "$free" -lt 1000 ]; then
    report warn "The disk is getting full: $free MB free" "Old backups are in $BACKUP_DIR."
  else
    report ok "Disk: $free MB free"
  fi
  ram=$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo 2> /dev/null || echo 0)
  if [ -f "$SPEECH_UNIT" ] && [ "${ram:-0}" -gt 0 ] && [ "$ram" -lt 300 ]; then
    report warn "Little memory is free: $ram MB" "Whisper needs about 1 GB while it listens. Give the container 2 GB, or pick the 'tiny' model on the Voice page."
  else
    report ok "Memory: $ram MB free"
  fi
  if [ -w "$DATA_DIR" ] && [ "$(stat -c %U "$DATA_DIR" 2> /dev/null)" = "$SERVICE_USER" ]; then
    report ok "The data folder $DATA_DIR belongs to the portal"
  elif [ "$(id -u)" -eq 0 ]; then
    report bad "The data folder $DATA_DIR doesn't belong to the '$SERVICE_USER' user, so nothing can be saved" "chown -R $SERVICE_USER:$SERVICE_USER $DATA_DIR && systemctl restart pico-bot"
  fi
  if [ -f "$UPDATE_LOG" ] && grep -q '^error:' <<< "$(tail -n 5 "$UPDATE_LOG")"; then
    report warn "The last update started from the portal failed" "Read why: pico-bot logs update"
  fi

  echo
  if [ "$DOCTOR_BAD" -gt 0 ]; then
    echo "$DOCTOR_BAD thing(s) need fixing (marked FAIL above)."
    exit 1
  elif [ "$DOCTOR_WARN" -gt 0 ]; then
    echo "Working, with $DOCTOR_WARN thing(s) worth a look (marked !! above)."
  else
    echo "Everything checks out. A robot that still can't connect is checked from its own side: the portal's Help page."
  fi
}

cmd_sim() {
  require_installed
  local name="${1:-Sim Bot}"
  [ $# -gt 0 ] && shift
  # Anything after the name goes to the simulator (--quick: rest timers in seconds, not minutes).
  exec "$NODE" "$APP/scripts/sim-robot.mjs" "http://127.0.0.1:$(port)" --name "$name" "$@"
}

cmd_uninstall() {
  need_root "pico-bot uninstall"
  local purge=false
  case "${1:-}" in
    --purge) purge=true ;;
    "") ;;
    *) die "Usage: pico-bot uninstall [--purge]" ;;
  esac
  if $purge && interactive; then
    local answer
    read -r -p "Remove Pico-Bot AND every robot, setting, voice and backup on this machine? [y/N] " answer
    [[ "$answer" == [yY]* ]] || die "Nothing was removed."
  fi
  systemctl disable --now pico-bot pico-bot-speech pico-bot-update.path 2> /dev/null || true
  rm -f "$UPDATE_PATH_UNIT" "$UPDATE_UNIT"
  rm -f "$UNIT" "$SPEECH_UNIT" "$TOKEN_FILE"
  systemctl daemon-reload 2> /dev/null || true
  rm -rf "$PREFIX" "$LOG_DIR"
  grep -q "$SHORTCUT_MARK" "$SHORTCUT" 2> /dev/null && rm -f "$SHORTCUT"
  rm -f "$CLI"
  if $purge; then
    rm -rf "$DATA_DIR" "$BACKUP_DIR" "$CONF_DIR"
    userdel "$SERVICE_USER" 2> /dev/null || true
    info "Pico-Bot and all of its data are removed."
    return
  fi
  info "Pico-Bot removed. Your data is still in $DATA_DIR, backups in $BACKUP_DIR and settings in $CONF_DIR."
  info "Installing again picks them up. To remove them too: rm -rf $DATA_DIR $BACKUP_DIR $CONF_DIR"
}

usage() {
  cat << 'HELP'
Pico-Bot commands (run as root):

  update                             install the newest release (same as: pico-bot update)
  pico-bot update [version]          install the newest release, or a given one such as 0.2.0
  pico-bot rollback [--keep-data]    go back to the version before the last update
  pico-bot status                    versions, address and services
  pico-bot doctor                    check everything, and say how to fix what is wrong
  pico-bot logs [speech|update]      follow the portal log (or the speech service's, or updates)
  pico-bot backup                    back up robots and settings now
  pico-bot restore [file]            put a backup back (without a file: list them)
  pico-bot models                    download the speech models again
  pico-bot voice <name>              download a Piper voice, e.g. en_GB-alba-medium
  pico-bot sim [name] [--quick]      start a pretend robot (--quick: rests after seconds, not minutes)
  pico-bot password-reset            forget the portal's password
  pico-bot token [--remove]          save or replace the GitHub token used for downloads
  pico-bot uninstall [--purge]       remove Pico-Bot, keeping its data and backups (--purge: those too)

Every update backs up the robots and settings in /var/backups/pico-bot first, and puts
the old version back by itself if the new one doesn't start.

Installing (as root, on Debian or Ubuntu):
  bash install.sh                    the newest release
  bash install.sh --tarball <file>   from a release file you downloaded yourself
  PICO_BOT_PORT=8195 bash install.sh           another port than 8095
  PICO_BOT_NO_SPEECH=1 bash install.sh         without Whisper and Piper (small and quick)
  PICO_BOT_WHISPER=tiny bash install.sh        a smaller, faster Whisper model
  PICO_BOT_VERSION=v0.9.0 bash install.sh      a given release
Guide: https://github.com/carelnel/pico-bot/blob/main/docs/install.md
HELP
}

TARBALL=""
DOWNLOADED=""
called_as=$(basename "$0")
case "${1:-}" in
  "") if [ "$called_as" = pico-bot ]; then usage; else cmd_install; fi ;;
  install) cmd_install ;;
  --tarball)
    TARBALL="${2:?--tarball needs a file}"
    [ -f "$TARBALL" ] || die "No such file: $TARBALL"
    cmd_install
    ;;
  update) shift && cmd_update "$@" ;;
  rollback) shift && cmd_rollback "$@" ;;
  status) cmd_status ;;
  doctor | check) cmd_doctor ;;
  backup) cmd_backup ;;
  restore) shift && cmd_restore "$@" ;;
  models) cmd_models ;;
  token) shift && cmd_token "$@" ;;
  voice) shift && cmd_voice "$@" ;;
  sim) shift && cmd_sim "$@" ;;
  password-reset)
    # The portal looks for this file and, when it is there, forgets its password.
    need_root "pico-bot password-reset"
    require_installed
    runuser -u "$SERVICE_USER" -- touch "$DATA_DIR/reset-password"
    echo "Done: the portal's password is gone. Open the portal and set a new one under System."
    ;;
  logs)
    case "${2:-}" in
      speech) exec journalctl -u pico-bot-speech -f -n 50 ;;
      update)
        [ -f "$UPDATE_LOG" ] || die "No update has been started from the portal yet, so there is no log."
        exec tail -n 60 "$UPDATE_LOG"
        ;;
      "") exec journalctl -u pico-bot -f -n 50 ;;
      *) die "Usage: pico-bot logs [speech|update]" ;;
    esac
    ;;
  uninstall | --uninstall) shift && cmd_uninstall "$@" ;;
  help | -h | --help) usage ;;
  *) die "Unknown command: $1 (see: pico-bot help)" ;;
esac
