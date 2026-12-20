#!/usr/bin/env bash
# User-launched companion only. Does not read the Windows ChatGPT app/profile.
set -euo pipefail
umask 077
export PATH="$HOME/.local/share/dot-bridge/node/bin:$PATH"
cd -- "$(dirname -- "$0")/../.."
state="$PWD/.dot-state/windows"
mkdir -p -m 700 -- "$state"
case "$1" in
  status)
    if flock -n "$state/lock" true; then printf '%s\n' stopped
    else cat -- "$state/status" 2>/dev/null || echo starting
    fi
    exit 0 ;;
  stop) touch -- "$state/stop"; exit 0 ;;
  setup)
    flock -n "$state/lock" node --env-file=.env src/dot-call.mjs --setup
    exit ;;
  start) ;;
  *) echo 'Usage: wsl-local.sh {setup|start|status|stop}' >&2; exit 64 ;;
esac
test -f .env && test ! -L .env && test "$(stat -c '%a:%u' .env)" = "600:$(id -u)" || {
  echo 'Create a private Linux-side .env file (chmod 600).' >&2; exit 78;
}
exec 9>"$state/lock"
flock -n 9 || { echo 'Dot Bridge is already running or in setup.' >&2; exit 75; }
printf '%s\n' starting > "$state/status"
rm -f -- "$state/stop"
tmp="$(mktemp -d)"
pulse=
child=
cleanup() {
  test -z "$child" || kill "$child" 2>/dev/null || true
  test -z "$pulse" || kill "$pulse" 2>/dev/null || true
  printf '%s\n' stopped > "$state/status"
  rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'if [[ -n "$child" ]]; then touch -- "$state/stop"; else exit 130; fi' INT TERM
for bin in flock xvfb-run pulseaudio pactl parec paplay espeak-ng node; do command -v "$bin" >/dev/null; done
mkdir -m 700 -- "$tmp/runtime" "$tmp/config"
export PULSE_SERVER="unix:$tmp/native"
export PULSE_COOKIE="$tmp/cookie"
head -c 256 /dev/urandom > "$PULSE_COOKIE"
cat > "$tmp/pulse.pa" <<PULSE
load-module module-native-protocol-unix socket=$tmp/native auth-cookie=$tmp/cookie
load-module module-null-sink sink_name=dot_input rate=48000 channels=2
load-module module-null-sink sink_name=dot_output rate=48000 channels=2
PULSE
# No WSLg audio forwarding: this daemon exposes only private virtual devices.
XDG_RUNTIME_DIR="$tmp/runtime" XDG_CONFIG_HOME="$tmp/config" pulseaudio -n \
  --file="$tmp/pulse.pa" --daemonize=no --exit-idle-time=-1 \
  --log-target="file:$state/pulse.log" 9>&- &
pulse=$!
for _ in {1..25}; do
  if pactl list short sinks | grep -qw dot_output; then break; fi
  kill -0 "$pulse" 2>/dev/null || break
  sleep .2
done
pactl list short sources | grep -qw dot_input.monitor
pactl list short sources | grep -qw dot_output.monitor
export DOT_MIC_SINK=dot_input DOT_SPEAKER_SINK=dot_output DOT_PORTAL_ORIGIN=''
export DOT_BRIDGE_LIFECYCLE_DIR="$state"
: > "$state/bridge.log"
# Xvfb has no Windows desktop window. The explicit setup command above uses WSLg.
env -u WAYLAND_DISPLAY xvfb-run -a node --env-file=.env src/bot.mjs >"$state/bridge.log" 2>&1 9>&- &
child=$!
wait "$child"
