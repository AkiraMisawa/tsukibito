grep PRETTY /etc/os-release; uname -r; sysctl kernel.apparmor_restrict_unprivileged_userns; which curl wget sudo unzip bwrap
app=$HOME/.local/share/tsukibito
echo "=== without the rule"
mkdir -p "$app" && tar -xzf out/tsukibito-linux-x64.tar.gz -C "$app" --strip-components 1
xvfb-run timeout 20 "$app/tsukibito" 2>&1 | grep -v dbus | tail -8; echo "exit ${PIPESTATUS[0]}"
rm -rf "$app" ~/.tsukibito ~/.config/autostart
echo "=== bwrap from the terminal"
sudo apt-get install -yq bubblewrap socat > /dev/null 2>&1
bwrap --ro-bind / / --dev /dev --proc /proc --unshare-net echo bwrap works; echo "exit $?"
echo "=== installed.ts"
xvfb-run node test/installed.ts 2>&1 | grep -v "ERROR:"; echo "exit ${PIPESTATUS[0]}"
sudo cat /etc/apparmor.d/tsukibito-*; sudo aa-status | grep -n tsukibito
echo "=== from the app"
(cd out && python3 -m http.server 8099 --bind 127.0.0.1 > /dev/null 2>&1 &) ; sleep 1
cat > /tmp/start.sh <<'S'
curl -fsSL http://127.0.0.1:8099/install.sh | sh -s http://127.0.0.1:8099
sleep 5
"$HOME/.local/share/tsukibito/tsukibito" --quit; sleep 3
node .github/trial.mts
S
xvfb-run bash /tmp/start.sh 2>&1 | grep -v "ERROR:"
