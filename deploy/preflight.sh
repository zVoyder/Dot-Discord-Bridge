#!/usr/bin/env bash
# Readiness check only. Never installs packages, starts services or prints secrets.
set -u
cd -- "$(dirname -- "$0")/.."
fail=0
check() { if "$@" >/dev/null 2>&1; then printf 'OK: %s\n' "$label"; else printf 'MISSING: %s\n' "$label"; fail=1; fi; }
label='Node.js 22.12 or newer'
check node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||a===22&&b>=12?0:1)'
label='Installed Node dependencies'
check node --input-type=module -e 'await Promise.all([import("discord.js"),import("@discordjs/voice"),import("playwright")])'
label='Private .env file owned by the service user, mode 0600'
check bash -c 'test -f .env && test ! -L .env && test "$(stat -c "%a:%u" .env)" = "600:$(id -u)"'
label='Local configuration defined (credentials not displayed)'
check node --env-file=.env --input-type=module -e '
const e=process.env; const id=/^\d{16,22}$/;
if(!e.DISCORD_TOKEN||!id.test(e.DISCORD_OWNER_ID??"")||!id.test(e.DISCORD_GUILD_ID??"")) process.exit(1);
if(e.DOT_PORTAL_ORIGIN) {
  const x=new URL(e.DOT_PORTAL_ORIGIN); if(x.protocol!=="https:"||x.href!==x.origin+"/"||!e.DISCORD_CLIENT_SECRET||!id.test(e.DISCORD_APPLICATION_ID??""))process.exit(1);
} else if(!id.test(e.DISCORD_CHANNEL_ID??"")||new URL(e.DOT_URL).origin!=="https://chatgpt.com")process.exit(1);
'
label='Graphical desktop session available in this shell'
check bash -c 'test -n "$DISPLAY$WAYLAND_DISPLAY"'
label='PulseAudio or PipeWire Pulse session'
check pactl info
for tool in parec paplay espeak-ng; do label="$tool"; check command -v "$tool"; done
exit "$fail"
