#!/usr/bin/env bash
# Installs Pico-Bot on Debian or Ubuntu (a Proxmox LXC, a VM or bare metal), and afterwards stays
# on the machine as the `pico-bot` command that updates it.
#
# First install, as root inside the container:
#   bash install.sh                                  # newest release; asks for the port
#   bash install.sh --tarball pico-bot-0.1.0.tar.gz  # offline install from a downloaded release
#
# What it sets up:
#   - the portal (Node.js 22, a private copy in /opt/pico-bot/node), systemd unit pico-bot
#   - the speech service (Python venv with faster-whisper, Piper and openWakeWord), systemd unit pico-bot-speech
#   - the default Whisper model, Piper voice and wake word models, downloaded ahead of time
#
# Ports robots use: 8095 (portal, HTTP), 8097 (wake word microphone stream, TCP; WAKE_PORT in the
# env file) and 41234 (UDP, finding the server on the network).
#
# After that:
#   update                          # same as `pico-bot update`
#   pico-bot update [version]       # install the newest (or a given) release
#   pico-bot rollback               # back to the version before the last update
#   pico-bot status                 # versions, address, services
#   pico-bot logs [speech]          # follow the portal (or speech) log
#   pico-bot voice <name>           # download another Piper voice, e.g. en_GB-alba-medium
#   pico-bot sim [name] [--quick]   # start a pretend robot, to try the portal without hardware
#   pico-bot password-reset         # forget the portal's password (if you set one and lost it)
#   pico-bot token                  # save a GitHub token (only while the repository is private)
#   pico-bot uninstall              # remove Pico-Bot, keeping its data
#
# Environment:
#   PICO_BOT_PORT          portal port (default 8095, kept on update)
#   PICO_BOT_VERSION       release to install, e.g. v0.1.0 (default: latest)
#   PICO_BOT_GITHUB_TOKEN  token for a private repository; saved root-only for later updates
#   PICO_BOT_WHISPER       Whisper model to download at install (default base; tiny is faster)
#   PICO_BOT_VOICE         Piper voice to download at install (default en_US-lessac-medium)
#   PICO_BOT_NO_SPEECH     set to 1 to skip the speech service (no talking, everything else works)
#   PICO_BOT_KEEP_BACKUPS  how many data backups to keep (default 5)
set -euo pipefail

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

# Sets TAG, ASSET_URL, DIGEST and INSTALLER_URL for the release named by $1 (default: latest).
read_release() {
  local tag="${1:-}" url json
  if [ -n "$tag" ]; then
    [[ "$tag" == v* ]] || tag="v$tag"
    url="$API/repos/$REPO/releases/tags/$tag"
  else
    url="$API/repos/$REPO/releases/latest"
  fi
  if ! json=$(github -H "Accept: application/vnd.github+json" "$url"); then
    if [ -z "${PICO_BOT_GITHUB_TOKEN:-}" ] && interactive; then
      info "GitHub didn't answer without a token (is the repository private?). Paste a token that can read $REPO."
      ask_token
      json=$(github -H "Accept: application/vnd.github+json" "$url") ||
        die "That token can't read releases of $REPO. It needs Contents: Read-only on that repository."
    elif [ -n "$tag" ]; then
      die "Couldn't find release $tag of $REPO."
    else
      die "Couldn't read releases of $REPO from GitHub. If the repository is private, set PICO_BOT_GITHUB_TOKEN or run: pico-bot token"
    fi
  fi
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
  info "Downloading Pico-Bot ${TAG#v}"
  github -H "Accept: application/octet-stream" "$ASSET_URL" -o "$TARBALL" || die "The download of $TAG failed."
  if [[ "$DIGEST" == sha256:* ]]; then
    [ "$(sha256sum "$TARBALL" | cut -d' ' -f1)" = "${DIGEST#sha256:}" ] || die "The download doesn't match its checksum. Try again."
  fi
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
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "${missing[@]}" > /dev/null
  fi
}

# A private Node.js, so Pico-Bot never fights with whatever else is on the machine.
install_node() {
  if [ -x "$NODE" ] && "$NODE" -v | grep -q "^v$NODE_MAJOR\."; then return; fi
  info "Installing Node.js $NODE_MAJOR"
  local version tmp
  version=$(curl -fsSL https://nodejs.org/dist/index.json | grep -o "\"version\":\"v$NODE_MAJOR\.[0-9.]*\"" | head -1 | cut -d'"' -f4)
  [ -n "$version" ] || die "Couldn't find a Node.js $NODE_MAJOR release."
  tmp=$(mktemp -d)
  curl -fsSL "https://nodejs.org/dist/$version/node-$version-linux-$ARCH.tar.xz" -o "$tmp/node.tar.xz"
  rm -rf "$PREFIX/node"
  mkdir -p "$PREFIX/node"
  tar -xJf "$tmp/node.tar.xz" -C "$PREFIX/node" --strip-components=1
  rm -rf "$tmp"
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
  local log
  log=$(mktemp)
  if ! speech_run --preload wakeword "$whisper" "$voice" > "$log" 2>&1; then
    tail -n 2 "$log" >&2
    warn "Couldn't download the speech models now (is huggingface.co reachable?). They download on first use instead."
  fi
  rm -f "$log"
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

write_config() {
  [ -f "$ENV_FILE" ] && return
  local port="${PICO_BOT_PORT:-}"
  if [ -z "$port" ] && interactive; then read -r -p "Port for the Pico-Bot portal [8095]: " port; fi
  port="${port:-8095}"
  [[ "$port" =~ ^[0-9]+$ ]] && [ "$port" -ge 1 ] && [ "$port" -le 65535 ] || die "Invalid port: $port"
  cat > "$ENV_FILE" << CONF
# Pico-Bot settings. After a change: systemctl restart pico-bot
PORT=$port
HOST=0.0.0.0
DATA_DIR=$DATA_DIR
SPEECH_URL=http://127.0.0.1:$SPEECH_PORT
NODE_ENV=production
# Robots stream their microphone here when the wake word is on (TCP):
# WAKE_PORT=8097
# The address robots use to reach this server, if the automatic guess is wrong (e.g. behind NAT):
# PUBLIC_URL=http://192.168.1.50:$port
# API keys can also go here instead of the portal's Brain page:
# ANTHROPIC_API_KEY=
# OPENAI_API_KEY=
CONF
  chmod 640 "$ENV_FILE"
  chgrp "$SERVICE_USER" "$ENV_FILE"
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
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA_DIR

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
StandardOutput=append:$DATA_DIR/update.log
StandardError=append:$DATA_DIR/update.log
UNITFILE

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
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$SPEECH_DIR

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
    curl -fsS "http://127.0.0.1:$(port)/api/health" 2> /dev/null | grep -q "\"version\":\"$version\"" && return 0
    sleep 1
  done
  return 1
}

show_log() { journalctl -u pico-bot -n 20 --no-pager 2> /dev/null || true; }

make_backup() {
  local label="$1" file
  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"
  file="$BACKUP_DIR/pico-bot-$(date +%Y%m%d-%H%M%S)-$label.tar.gz"
  # The speech models are big and download again by themselves, so they stay out of backups.
  tar -czf "$file.partial" --exclude="$(basename "$DATA_DIR")/speech" -C "$(dirname "$DATA_DIR")" "$(basename "$DATA_DIR")" || {
    rm -f "$file.partial"
    return 1
  }
  mv "$file.partial" "$file"
  echo "$file"
}

# Puts the database and settings back from a backup; the speech models are left where they are.
restore_backup() {
  local file="$1" tmp name
  name=$(basename "$DATA_DIR")
  tmp=$(mktemp -d "$(dirname "$DATA_DIR")/.pico-bot-restore.XXXXXX")
  tar -xzf "$file" -C "$tmp"
  [ -d "$tmp/$name" ] || {
    rm -rf "$tmp"
    die "$file isn't a Pico-Bot backup."
  }
  find "$DATA_DIR" -mindepth 1 -maxdepth 1 ! -name speech -exec rm -rf {} +
  find "$tmp/$name" -mindepth 1 -maxdepth 1 ! -name speech -exec mv -t "$DATA_DIR" {} +
  rm -rf "$tmp"
}

prune_backups() {
  local keep_also="" file
  [ -f "$PREVIOUS_BACKUP" ] && keep_also=$(cat "$PREVIOUS_BACKUP")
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
  local updating=false
  [ -d "$APP" ] && updating=true

  install_packages
  mkdir -p "$PREFIX"
  install_node
  load_token
  [ -n "${TARBALL:-}" ] || download_release
  ensure_user
  write_config
  save_token
  unpack
  install_speech "$PREFIX/app.new"

  if $updating; then apply_update; else first_install; fi
  rm -f "${DOWNLOADED:-}"
  install_commands

  info "Open $(address)"
  if ! $updating; then
    info "Next: open the portal, put your Claude or OpenAI key on the Brain page, then Build & flash a robot."
    if [ "$(command -v update 2> /dev/null)" = "$SHORTCUT" ]; then
      info "Update later with: update   (more: pico-bot help)"
    else
      info "Update later with: pico-bot update   (more: pico-bot help)"
    fi
  fi
}

first_install() {
  mv "$PREFIX/app.new" "$APP"
  preload_models
  write_units
  start_services
  local version
  version=$(installed_version "$APP")
  if ! wait_until_up "$version"; then
    show_log
    die "Pico-Bot isn't answering on port $(port). The log above usually says why (full log: journalctl -u pico-bot -n 100)."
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
  write_units
  start_services
  if wait_until_up "$new"; then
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
  write_units
  start_services
  wait_until_up "$old" || warn "$old isn't answering either; see: journalctl -u pico-bot -n 100"
  die "The update to $new failed, so Pico-Bot is back on $old."
}

require_installed() { [ -d "$APP" ] || die "Pico-Bot isn't installed here. Install it first: bash install.sh"; }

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
  load_token
  info "Checking for a new release"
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
    if ! github -H "Accept: application/octet-stream" "$INSTALLER_URL" -o "$tmp"; then
      warn "Couldn't download the new installer; updating with the installed one."
    elif grep -q '^apply_update()' "$tmp"; then
      script=("$tmp" install)
    fi
  fi
  local status=0
  PICO_BOT_VERSION="$TAG" PICO_BOT_GITHUB_TOKEN="${PICO_BOT_GITHUB_TOKEN:-}" bash "${script[@]}" || status=$?
  [ -n "$tmp" ] && rm -f "$tmp"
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
  write_units
  start_services
  wait_until_up "$previous" || {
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
  echo "Portal:         $(systemctl is-active pico-bot 2> /dev/null || true)"
  if [ -f "$SPEECH_UNIT" ]; then
    echo "Speech:         $(systemctl is-active pico-bot-speech 2> /dev/null || true)"
  else
    echo "Speech:         not installed"
  fi
  [ -d "$PREVIOUS" ] && echo "Previous:       $(installed_version "$PREVIOUS") (pico-bot rollback goes back to it)"
  if [ "$(id -u)" -eq 0 ]; then
    load_token
    latest=$( (PICO_BOT_UNATTENDED=1 read_release "" && echo "${TAG#v}") 2> /dev/null || true)
    if [ -z "$latest" ]; then latest="couldn't check"; elif [ "$latest" = "$current" ]; then latest="$latest (up to date)"; else latest="$latest (install with: update)"; fi
    echo "Newest release: $latest"
  fi
  echo "Data:           $DATA_DIR ($(du -sh "$DATA_DIR" 2> /dev/null | cut -f1))"
  echo "Backups:        $(find "$BACKUP_DIR" -maxdepth 1 -name 'pico-bot-*.tar.gz' 2> /dev/null | wc -l) in $BACKUP_DIR"
}

cmd_voice() {
  need_root "pico-bot voice <name>"
  require_installed
  [ -n "${1:-}" ] || die "Usage: pico-bot voice <name>   e.g. en_GB-alba-medium (the portal's Voice page lists them all)"
  [ -x "$VENV/bin/python" ] || die "The speech service isn't installed."
  speech_run --preload "$1"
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
  systemctl disable --now pico-bot pico-bot-speech pico-bot-update.path 2> /dev/null || true
  rm -f "$UPDATE_PATH_UNIT" "$UPDATE_UNIT"
  rm -f "$UNIT" "$SPEECH_UNIT" "$TOKEN_FILE"
  systemctl daemon-reload 2> /dev/null || true
  rm -rf "$PREFIX"
  grep -q "$SHORTCUT_MARK" "$SHORTCUT" 2> /dev/null && rm -f "$SHORTCUT"
  rm -f "$CLI"
  info "Pico-Bot removed. Your data is still in $DATA_DIR, backups in $BACKUP_DIR and settings in $CONF_DIR."
}

usage() {
  cat << 'HELP'
Pico-Bot commands (run as root):

  update                             install the newest release (same as: pico-bot update)
  pico-bot update [version]          install the newest release, or a given one such as 0.2.0
  pico-bot rollback [--keep-data]    go back to the version before the last update
  pico-bot status                    versions, address and services
  pico-bot logs [speech]             follow the portal log (or the speech service's)
  pico-bot voice <name>              download a Piper voice, e.g. en_GB-alba-medium
  pico-bot sim [name] [--quick]      start a pretend robot (--quick: rests after seconds, not minutes)
  pico-bot password-reset            forget the portal's password
  pico-bot token [--remove]          save or replace the GitHub token used for downloads
  pico-bot uninstall                 remove Pico-Bot, keeping its data and backups

Every update backs up the robots and settings in /var/backups/pico-bot first, and puts
the old version back by itself if the new one doesn't start.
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
  token) shift && cmd_token "$@" ;;
  voice) shift && cmd_voice "$@" ;;
  sim) shift && cmd_sim "$@" ;;
  password-reset)
    # The portal looks for this file and, when it is there, forgets its password.
    touch "$DATA_DIR/reset-password" && chown "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR/reset-password"
    echo "Done: the portal's password is gone. Open the portal and set a new one under System."
    ;;
  logs)
    if [ "${2:-}" = speech ]; then exec journalctl -u pico-bot-speech -f -n 50; fi
    exec journalctl -u pico-bot -f -n 50
    ;;
  uninstall | --uninstall) cmd_uninstall ;;
  help | -h | --help) usage ;;
  *) die "Unknown command: $1 (see: pico-bot help)" ;;
esac
