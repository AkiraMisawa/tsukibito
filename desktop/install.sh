#!/bin/sh
# Installs tsukibito on a Mac, or replaces it with the build that is there now. README.md has the command.
# Takes the address of the folder with the builds.
set -eu
builds=${1%/}
apps="$HOME/Applications"
app="$apps/tsukibito.app"
program="$app/Contents/MacOS/tsukibito"
mkdir -p "$apps"
# In the same folder, because the app is moved from there in one step.
work=$(mktemp -d "$apps/.tsukibito.XXXXXX")
trap 'rm -rf "$work"' EXIT

if [ "$(uname -sm)" != "Darwin arm64" ]; then
  echo "This is for Macs with Apple chips only." >&2
  exit 1
fi
echo "Downloading tsukibito"
curl -fsSL "$builds/tsukibito-darwin-arm64.zip" -o "$work/tsukibito.zip"
unzip -q "$work/tsukibito.zip" -d "$work"

if [ -e "$program" ]; then
  echo "Waiting until tsukibito has closed"
  # An app that can't start has nothing to close.
  "$program" --quit || true
  while pgrep -f "^$app/" >/dev/null; do sleep 0.2; done
  mv "$app" "$work/old.app"
fi
mv "$work/tsukibito.app" "$app"
# Without -n, macOS may take the app that has just closed for one that still runs, and start nothing.
open -n "$app"
echo "tsukibito is in $apps"
