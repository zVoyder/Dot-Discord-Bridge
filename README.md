# Dot Discord Bridge

Experimental project for relaying a real ChatGPT Dot voice call into a Discord voice channel from a dedicated cloud host. This is not an official integration.

## Current status

The first prototype starts a call using the visible ChatGPT browser controls and reports when the hang-up control appears. It does not expose a server, install a Discord bot, or relay audio. Five simulated tests cover the call-start state machine. Live authentication, audio routing, and Discord voice are not yet verified.

## Run the call starter

On a cloud host you control, use Node.js and a graphical desktop session.

```sh
npm install playwright
npx playwright install chromium
export DOT_URL='<your exact ChatGPT Dot conversation URL>'
node dot-call.mjs --setup
# Sign in interactively and grant the browser access to the intended virtual mic.
# Stop setup with Ctrl+C, then:
node dot-call.mjs --call
```

The `--call` process stays open while the call is active and closes on Ctrl+C or SIGTERM. `dot-call-ui-active` confirms only the browser UI, not working audio. The private browser profile persists locally; never commit it. An expired login must be renewed interactively.

## Planned Discord flow

1. The owner pairs a private test server/channel with one preconfigured Dot on the cloud host.
2. An authorized `/dot join` starts the preinstalled script. Discord messages must never supply a script, a shell command, or a destination URL.
3. After the call is ready, the bridge forwards only audio from participants who opted in. It identifies speakers by Discord account ID and announces name changes to Dot.
4. Dot audio is published only to Discord, not played on the user's PC or fed back into Dot. Context from private chats is not authorized for disclosure by joining a call.
5. On disconnect, the bridge closes the call, stops forwarding audio and clears its transient state.

## Test

```sh
node --test dot-call.test.mjs
```

Do not commit Discord tokens, provider credentials, browser profiles, conversation URLs, recordings, or real account identifiers.
