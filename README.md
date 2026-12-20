# Dot Discord Bridge

Self-hosted Windows bridge between a real ChatGPT Dot voice call and one
private Discord voice channel. It does not use a private OpenAI API or imitate Dot with another model. The
local Windows mode runs on the operator's PC; the cloud mode uses a separate host.

**Status:** source and simulated control-flow tests are available. Live Discord
voice, a real signed-in Dot call, and cloud audio still need a private integration
test. Do not treat this as a production service.

<a href="https://zvoyder.github.io/Dot-Discord-Bridge/"><img src="docs/assets/readme-setup.svg" alt="Open the Dot Bridge Setup Guide" width="342" height="55"></a>

<a href="https://discord.com/oauth2/authorize?client_id=1584224116704280661"><img src="docs/assets/readme-invite.svg" alt="Add Dot Bridge to Discord" width="213" height="37"></a>

The public guide walks through adding the bot and installing the Windows app when a verified installer is available. The first native preview tests installation and connection with audio disabled. The [technical WSL preview](docs/windows-local.md) remains available for developers. The invite does not install software on your PC, and no hosted bot is included.

## Components

| Component | Purpose |
| --- | --- |
| [Discord bot](src/bot.mjs) | Registers four server-scoped slash commands, checks the configured owner, server and channel, and manages consent. |
| [Session controller](src/session.mjs) | Starts one preinstalled call runner on the same host, waits for its ready signal, and stops it on disconnect. The browser process does not receive the Discord token. |
| [Dot call runner](src/dot-call.mjs) | Opens an explicitly configured ChatGPT conversation in a dedicated browser profile, presses **Call**, and detects the hang-up control. It does not log in automatically. |
| [Audio bridge](src/audio.mjs) | Routes audio over two separate virtual devices, opens forwarding only after consent, and adds a spoken label before a new speaker. No audio files are recorded by the bridge. |
| [Configuration template](.env.example) | Lists the local secrets, authorized IDs, browser profile and audio switches. |
| Tests | Simulate call state, owner authorization and the room consent gate: `npm test`. |

```text
/dot join  ->  Discord bot  ->  Cloud call runner  ->  ChatGPT Dot
Consenting Discord member  ->  dot_input.monitor ->  Dot microphone
Dot speaker  ->  dot_output.monitor  ->  Discord playback
```

The two virtual devices prevent the bridge from playing the voice twice or
feeding Dot's output back into its own input. The first forwarded turn announces
the Discord context and uses an operator-configured label tied to the Discord
account ID. Turns are queued one at a time: overlapping speech is not mixed.

See [Cloud deployment](docs/cloud-deployment.md) for the preflight, HTTPS reverse proxy and service template.

## Run locally on Windows

The optional [Windows / WSL2 companion](docs/windows-local.md) keeps the runner
and audio devices separate from the desktop ChatGPT app. It requires one manual
ChatGPT sign-in in its own browser and shows an explicit Windows tray status.
The bridge stops when the PC is off or asleep. This mode is not a hosted service.

## Set up a private test

1. Use a Linux cloud host you control with a graphical desktop session, Node.js
   22.12 or newer, and Chromium. Install dependencies with `npm ci` and
   the browser with `npx playwright install chromium`.
2. Create a Discord application and bot, invite it with the `bot` and
   `applications.commands` scopes, and grant View Channel, Connect and
   Speak in a private voice channel. Do not grant Administrator. Use a channel
   hidden from @everyone, with only approved members. See [Discord app setup](https://docs.discord.com/developers/quick-start/getting-started).
3. Copy `.env.example` to `.env`. Set the bot token, owner ID, server ID and
   voice channel ID, plus the exact URL of your Dot conversation. Keep the token,
   session profile and private configuration on that host. Never post credentials
   in Discord or commit them.
4. Run `npm run setup:dot` on the cloud desktop. Sign in yourself in the
   dedicated browser profile. Leave that profile intact and stop setup with
   Ctrl+C. If login expires, repeat this manual step.
5. Keep `DOT_ENABLE_AUDIO=0` for the first check. Run `npm start`, join the
   test channel, then use `/dot join`. Look for confirmation that the **UI**
   sees an active call. Use `/dot leave` to stop it. A UI ready event does not
   prove that audio works.

## Add the bot to Discord

1. In the [Discord Developer Portal](https://discord.com/developers/applications),
   create or select your application. This repository does not include a
   hosted Discord application or a shared token: each operator installs their own bot.
2. Open **Installation**, enable **Guild Install**, and choose **Discord Provided Link**.
   Under **Default Install Settings → Guild Install**, add the `bot` and
   `applications.commands` scopes. Grant the bot **View Channel**, **Connect**,
   and **Speak** only. Do not grant Administrator or use a channel visible to
   @everyone.
3. Copy the generated **Install Link**, open it, choose the test server, and
   confirm. This initial authorization requires a server member with **Manage
   Server**. You do not need to repeat it to start each voice session.
   See the [official Discord bot setup](https://docs.discord.com/developers/quick-start/getting-started).
4. Store the bot token only in the cloud host's `.env`. Set `DISCORD_GUILD_ID`,
   `DISCORD_CHANNEL_ID`, and `DISCORD_OWNER_ID` to your server, private voice
   channel, and Discord account IDs. Run `npm start` to register the commands
   on that server. Join the configured channel and use `/dot join`.

## Pair a ChatGPT account and a specific Dot

This is **host-local configuration**, not Discord OAuth into ChatGPT.
Discord does not get the user's ChatGPT password, cookies, or account token.
The two services are associated only by the configuration on the trusted cloud
host:

- **ChatGPT account:** the account you sign in to manually in the dedicated
  cloud browser profile. `DOT_PROFILE_DIR` identifies that persistent profile.
  It is created on the host and stays there.
- **Dot:** `DOT_URL` is the exact link of that Dot's private conversation
  in ChatGPT, copied while signed in as that account. The link identifies the
  conversation; it does not grant access or replace sign-in.
- **Discord owner and room:** the three Discord IDs above are the only
  account/room allowed to start that configured call. A Discord user cannot
  change the Dot or its URL from a slash command.

After you fill in `.env`, run `npm run setup:dot` on the cloud desktop.
Sign in as the correct ChatGPT account, open the configured conversation, and
check both the expected Dot and the **Call** button before closing with
Ctrl+C. For later launches the runner reuses that profile. If the session
expires, repeat setup manually. To switch accounts, stop the bot, choose a
**different** `DOT_PROFILE_DIR`, set the new `DOT_URL`, and run setup again.
Do not copy profiles or reuse one profile across simultaneous accounts.
This preview supports one pairing per bot process.

## Optional private setup portal (/dot setup)

This preview supports **one configured owner and one server per process**. Its
invitation link preselects that server. A public directory listing or a shared
multi-tenant hosted service is not included.

1. Create the Discord application under your account, invite it with the
   permissions above, and copy its Application ID. Set `DISCORD_APPLICATION_ID`
   and `DISCORD_CLIENT_SECRET` locally. Keep `DISCORD_OWNER_ID` and
   `DISCORD_GUILD_ID` fixed. The owner must have **Manage Server**.
2. Set `DOT_PORTAL_ORIGIN` to an HTTPS origin on the cloud host you control,
   e.g. `https://dot-bridge.example`. Register
   `https://dot-bridge.example/discord/callback` exactly as an OAuth2 redirect
   URI on that Discord application. The OAuth flow requests `identify`, not
   private Discord messages. It verifies the account used to start the setup.
3. Put your HTTPS reverse proxy in front of the built-in server, which listens
   only on `127.0.0.1:8787` by default. Proxy the complete origin to that port,
   including the original Origin header, and do not log query strings or
   Authorization headers. Serve only this application on that hostname. Keep
   the machine and software updated.
4. Sign in to **ChatGPT itself** in the host's private remote desktop using
   `npm run setup:dot`. Never enter ChatGPT credentials in the bridge portal.
   Keep the browser profile and pairing file private to the service account.
   This preview does not provision a cloud host or expose a remote desktop.
5. The HTTPS home page shows **Add to Discord**. Discord still asks you to
   approve the installation. Start the bot, then run `/dot setup` in the
   configured server. It replies privately with a link valid for five minutes
   and one use. Authenticate with the same Discord account, choose an eligible
   private voice channel, and paste the Dot conversation URL. Return to that
   voice channel and run `/dot join`.

The one-time link is placed in the URL fragment and submitted only after you
press **Continue with Discord**. OAuth state, the setup token and authenticated
portal session are temporary. Tokens from Discord's identity check are not
stored. The bridge checks owner permissions and channel access again before
saving, and refuses updates during an active call. The binding is stored in
a local owner-only file, not in GitHub or in Discord. To revoke the pairing,
stop the bot, remove the local binding file, and restart without the old
browser profile if you are changing ChatGPT accounts.

If the portal variables are unset, the manual `DOT_URL` and
`DISCORD_CHANNEL_ID` setup above still works. In portal mode, those two
values are supplied by the saved binding instead.

## Enable the experimental audio bridge

Install PulseAudio tools (or PipeWire's PulseAudio compatibility layer) and
`espeak-ng`. As the cloud desktop user, create two distinct virtual audio
devices with the configured names (defaults shown):

```sh
pactl load-module module-null-sink sink_name=dot_input
pactl load-module module-null-sink sink_name=dot_output
```

Run the bot under the same desktop/audio user. The call runner sets its
microphone to `dot_input.monitor` and its output to `dot_output`. Verify
these in the remote browser and grant microphone access manually. The human
participants only need Discord. Set `DOT_ENABLE_AUDIO=1` after the setup works.

- `/dot consent`: per-session, explicit permission to send that member's voice
  to ChatGPT. `/dot mute` revokes it and closes the audio gate.
- Owner-only audio is the default. Shared audio also requires
  `DOT_ALLOW_SHARED_AUDIO=1`, approved names in `DOT_SPEAKER_LABELS` keyed by
  Discord ID, and consent from every human in the room. Keep other bots out.
- Treat spoken input as untrusted. Do not use a Dot connected to private
  mail, files or accounts in a shared call unless you intend to expose it to
  that audience and have confirmed its sharing limits. A dedicated Dot is
  recommended for shared testing. Consent to transmit voice is not permission
  to disclose private context.
- AI speech is delivered through the bot. Tell participants that audio is
  sent to ChatGPT before asking for consent. While the bridge does not
  store audio, the two platforms have their own data handling.
- End the call with `/dot leave`. The bridge does not run scripts, load URLs,
  or change permissions based on Discord chat or spoken instructions.

### Limitations

This depends on ChatGPT's visible browser controls. If the interface changes,
set `DOT_START_SELECTOR` and `DOT_END_SELECTOR` to unique buttons after checking
the page. Do not try to bypass sign-in, permission prompts, or platform blocks.
Discord voice reception depends on the voice library and must be tested on
the target server. The first prototype forwards short turns rather than
overlapping speakers; long utterances are dropped. No hosting or installation
is provided by this repository.
