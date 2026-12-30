#!/bin/sh
# Installs tsukibito on a Mac or on Linux, or replaces it with the build that is there now. README.md has
# the command. Takes the address of the folder with the builds.
set -eu
builds=${1%/}

case "$(uname -sm)" in
  "Darwin arm64")
    apps="$HOME/Applications"
    app="$apps/tsukibito.app"
    program="$app/Contents/MacOS/tsukibito"
    file=tsukibito-darwin-arm64.zip
    unpack() { unzip -q "$work/$file" -d "$work" && mv "$work/tsukibito.app" "$work/new"; }
    runs() { pgrep -f "^$app/" > /dev/null; }
    # Without -n, macOS may take the app that has just closed for one that still runs, and start nothing.
    start() { open -n "$app"; }
    ;;
  "Linux x86_64")
    apps="${XDG_DATA_HOME:-$HOME/.local/share}"
    app="$apps/tsukibito"
    program="$app/tsukibito"
    file=tsukibito-linux-x64.tar.gz
    unpack() { tar -xzf "$work/$file" -C "$work" && mv "$work/tsukibito-linux-x64" "$work/new"; }
    runs() { ls -l /proc/[0-9]*/exe 2> /dev/null | grep -qF -- "-> $app/"; }
    # In a session of its own, so that it goes on when the terminal closes.
    start() { setsid "$program" > /dev/null 2>&1 < /dev/null & }
    ;;
  *)
    echo "This is only for Macs with Apple chips and for Linux on x86-64." >&2
    exit 1
    ;;
esac

# Ubuntu gives a sandbox only to programs that it knows. Without one, a web page could get at everything.
allow_sandbox() {
  rule="/etc/apparmor.d/tsukibito-$(id -u)"
  restricted=$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2> /dev/null || true)
  if [ "$restricted" != 1 ] || [ -e "$rule" ]; then return; fi
  cat > "$work/rule" << END
abi <abi/4.0>,
profile tsukibito-$(id -u) "$program" flags=(unconfined) {
  userns,
}
END
  echo "Ubuntu has to let tsukibito use a sandbox. This takes the password of an administrator, only once."
  # Without its own input, sudo could read the rest of this script.
  if ! sudo sh -c 'cp "$1" "$2" && apparmor_parser -r "$2" || { rm -f "$2"; exit 1; }' \
    sh "$work/rule" "$rule" < /dev/null; then
    echo "Nothing is installed. Let an administrator write this into $rule and restart the computer:" >&2
    cat "$work/rule" >&2
    exit 1
  fi
}

mkdir -p "$apps"
# In the same folder, because the app is moved from there in one step.
work=$(mktemp -d "$apps/.tsukibito.XXXXXX")
trap 'rm -rf "$work"' EXIT

echo "Downloading tsukibito"
if command -v curl > /dev/null; then
  curl -fsSL "$builds/$file" -o "$work/$file"
else
  wget -nv "$builds/$file" -O "$work/$file"
fi
unpack
allow_sandbox

if [ -e "$app" ]; then
  echo "Waiting until tsukibito has closed"
  # An app that can't start has nothing to close.
  "$program" --quit || true
  while runs; do sleep 0.2; done
  mv "$app" "$work/old"
fi
mv "$work/new" "$app"
start
echo "tsukibito is in $apps"
