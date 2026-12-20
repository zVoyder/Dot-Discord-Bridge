# Cloud deployment checklist

This is a self-hosted pilot, not a hosted service. The voice path requires a
persistent Linux desktop session, not only an HTTP application or static
hosting. Keep the browser profile and audio session under a dedicated,
non-root account. Keep audio disabled until the private test is ready.

1. Choose a cloud VM you control with a private graphical desktop session and
   an HTTPS hostname. Do not expose its remote desktop, browser debugging
   ports or the Node port to the public Internet. The VM, TLS proxy and
   Chromium run in your infrastructure.
2. Install Node.js 22.12+, Chromium/Playwright dependencies, PulseAudio tools
   (or PipeWire Pulse compatibility) and espeak-ng. Clone the repo to
   ~/Dot-Discord-Bridge under the service account. Run npm ci and
   npx playwright install chromium.
3. Copy .env.example to .env and run chmod 600 .env. Set the server and owner IDs.
   Enter the bot token and Discord client secret directly in that protected
   file on the host. Don't send them by chat or commit them. For the official
   Dot Bridge application, use the public Application ID 1584224116704280661
   only if you control that app and its credentials.
4. Configure HTTPS with the example Caddyfile or a trusted reverse proxy.
   Set DOT_PORTAL_ORIGIN to its exact HTTPS origin and register the same
   origin plus /discord/callback in the Discord Developer Portal. Keep the
   Node service on loopback. Do not send OAuth callback parameters to access logs.
5. On the private cloud desktop run npm run setup:dot. The owner signs into
   ChatGPT directly and closes setup without deleting the profile. Do not
   automate passwords or use the profile from multiple service processes.
6. Run bash deploy/preflight.sh from the desktop session. Create the two
   virtual sinks as shown in the README and confirm the site's input/output
   settings match. Start the bridge manually first (npm start with
   DOT_ENABLE_AUDIO=0). Verify the bot appears online and /dot setup opens
   only for the configured Discord owner. Use /dot join to check that the
   real call opens and /dot leave closes it.
7. Only then enable audio and check that all opted-in speakers are heard
   exactly once and that the bot stops relaying when someone revokes consent.
   For persistence after the private pilot, install the example user service.
   Adjust its working directory and Node PATH first. Start it inside the same
   persistent desktop/audio session; a service alone does not provide a
   graphical session or create audio devices.

Keep the VM off public directories until a live private test passes. An
invite working in Discord does not mean the bot is online or that the
ChatGPT call is paired. No cloud provider, billing or DNS is provisioned
by these templates.
