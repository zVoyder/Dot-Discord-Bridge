#!/usr/bin/env bash
# Runs only after the user approves the visible Windows setup prompt.
set -euo pipefail
umask 077
source_dir=${1:?Missing trusted extracted repository path}
app=${2:?Missing Discord application ID}
[[ "$app" =~ ^[0-9]{16,22}$ ]] || { echo 'Invalid application ID.' >&2; exit 64; }
target="$HOME/Dot-Discord-Bridge"
mkdir -p -m 700 -- "$target"
if test -L "$target" || ! test -O "$target"; then
  echo 'The selected installation directory is not a private local directory.' >&2; exit 77
fi
if test -e "$target/.env"; then
  echo 'Existing configuration preserved. Use the existing tray launcher or follow the update guide.' >&2
  exit 73
fi
if find "$target" -mindepth 1 -maxdepth 1 -print -quit | grep -q .; then
  echo 'The installation directory is not empty. Refusing to overwrite an existing checkout.' >&2
  exit 73
fi
cd -- "$target"
cp -- "$source_dir/package.json" "$source_dir/package-lock.json" "$source_dir/.gitignore" .
cp -R -- "$source_dir/src" "$source_dir/deploy" "$source_dir/docs" .
sudo apt-get update
sudo apt-get install -y -- ca-certificates curl xz-utils xvfb xauth pulseaudio pulseaudio-utils espeak-ng
node_home="$HOME/.local/share/dot-bridge/node"
export PATH="$node_home/bin:$PATH"
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||a===22&&b>=12?0:1)' 2>/dev/null; then
  case "$(uname -m)" in x86_64) arch=x64 ;; aarch64|arm64) arch=arm64 ;; *) echo 'Unsupported CPU'; exit 69 ;; esac
  version=v24.24.0
  archive="node-$version-linux-$arch.tar.xz"
  stage="$(mktemp -d)"
  trap 'rm -rf -- "$stage"' EXIT
  for f in "$archive" SHASUMS256.txt; do
    curl -fS --proto '=https' --tlsv1.2 --connect-timeout 15 --max-time 180 \
      "https://nodejs.org/dist/$version/$f" -o "$stage/$f"
  done
  (cd "$stage"; awk -v file="$archive" '$2==file {print; found++} END{if(found!=1)exit 1}' SHASUMS256.txt > check; sha256sum --check check)
  mkdir -p -- "$node_home"
  tar --extract --xz --file="$stage/$archive" --directory="$node_home" --strip-components=1 --no-same-owner
fi
npm ci --ignore-scripts
npx --no-install playwright install --with-deps chromium

printf '%s\n' 'Open the Bot tab of your Discord application to get its token. Paste it only here.'
IFS= read -rs -p 'Discord bot token: ' token
printf '\n'
[[ "$token" =~ ^[A-Za-z0-9._-]{30,256}$ ]] || { echo 'Token format rejected.' >&2; exit 65; }
IFS= read -r -p 'Your Discord user ID (Developer Mode → Copy User ID): ' owner
IFS= read -r -p 'Discord server ID (Copy Server ID): ' guild
IFS= read -r -p 'Private voice channel ID (Copy Channel ID): ' channel
for id in "$owner" "$guild" "$channel"; do [[ "$id" =~ ^[0-9]{16,22}$ ]] || { echo 'Invalid Discord ID.' >&2; exit 65; }; done
printf '%s\n' 'Log into ChatGPT in the dedicated browser, open your Dot and copy its direct URL. Close the setup with Ctrl+C.'
# Explicit setup is visible and uses a separate Linux-side profile.
export DOT_PROFILE_DIR="$target/.dot-call-profile"
node src/dot-call.mjs --setup || { result=$?; test "$result" = 130; }
IFS= read -r -p 'Direct ChatGPT Dot URL: ' url
if ! node --input-type=module -e 'import {dotURL} from "./src/dot-call.mjs";const s=process.argv[1];const u=dotURL(s); if(u.href!==s || /["'"'"'\\]/.test(s))process.exit(1)' "$url"; then
  echo 'Use a direct HTTPS ChatGPT conversation link.' >&2; exit 65;
fi
set -o noclobber
{
  printf 'DISCORD_APPLICATION_ID=%s\nDISCORD_TOKEN=%s\n' "$app" "$token"
  printf 'DISCORD_OWNER_ID=%s\nDISCORD_GUILD_ID=%s\nDISCORD_CHANNEL_ID=%s\n' "$owner" "$guild" "$channel"
  printf 'DOT_URL="%s"\nDOT_PROFILE_DIR=.dot-call-profile\nDOT_ENABLE_AUDIO=0\n' "$url"
} > .env
unset token
printf '%s\n' 'Private setup is ready. Start the tray companion and test /dot join with audio disabled.'
