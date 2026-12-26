#!/usr/bin/env bash
# Builds the release tarball the installer downloads: dist/pico-bot-<version>.tar.gz
# It holds the built portal (no compiled add-ons, so one tarball runs on x64 and arm64),
# the speech service's Python source, the robot simulator and the installer itself.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(node -p "require('./package.json').version")

pnpm install --frozen-lockfile
pnpm build

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/pico-bot"
mkdir -p "$app/speech" "$app/scripts"
cp -R .output/server .output/public .output/nitro.json "$app/"
cp speech/server.py speech/wake.py speech/effects.py speech/library.py speech/pronounce.py speech/requirements.txt speech/requirements-nodeps.txt "$app/speech/"
cp scripts/sim-robot.mjs "$app/scripts/"
cp scripts/install.sh "$app/install.sh"
echo "$version" > "$app/VERSION"

mkdir -p dist
out="dist/pico-bot-$version.tar.gz"
tar -C "$stage" -czf "$out" pico-bot
echo "$out"
