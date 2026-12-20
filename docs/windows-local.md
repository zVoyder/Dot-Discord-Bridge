# Private local bridge on Windows 11

This mode uses WSL2 and Ubuntu so it can reuse the tested Discord command
controller. **It does not attach to, read or automate the Windows ChatGPT app
or its profile.** The bridge starts only when you choose Start. A tray
notification shows that a call is active, and the menu offers Stop. No
automatic start or microphone forwarding is enabled by the launcher.
The PC must remain turned on and awake; this is not a cloud deployment.

## Guided setup

1. Download the [project source ZIP](https://github.com/zVoyder/Dot-Discord-Bridge/archive/refs/heads/main.zip)
   and extract it to a local Windows drive. Review the source before running it.
2. Install and initialize [Ubuntu in WSL 2](https://learn.microsoft.com/windows/wsl/install)
   if it is not already available. This step may need administrator approval and
   a reboot; it is not triggered by the Discord website.
3. From PowerShell in the extracted folder, run:

   ```powershell
   powershell.exe -NoProfile -File .\deploy\windows\Install-Windows.ps1
   ```

   It opens the official Discord invite, asks you to authorize the server,
   prepares the Linux dependencies and opens the dedicated ChatGPT setup
   browser. It then opens the tray controls; starting the bot is explicit.
   For a different Discord application, pass `-ApplicationId YOUR_APPLICATION_ID`.

4. Keep your Discord bot token on this PC. Enter it only in the installer’s
   hidden input, never in the browser or a Discord message. The wizard also
   asks for your Discord user/server/private voice-channel IDs and the Dot
   conversation URL. To copy the IDs, enable Discord Developer Mode and use
   the Copy ID commands. The installer does not obtain a bot token from the
   invitation and cannot transfer the desktop ChatGPT login.
5. The first call is configured with audio disabled. Use **Start Dot Bridge**
   from the tray, then test `/dot join` and `/dot leave` in the private channel.

The wizard requires your approval for Linux package installation. It will
not overwrite an existing `.env` or checkout or modify PowerShell policy.
If setup stops partway through, do not delete an existing profile or its
configuration: see the manual steps below. Never paste passwords or tokens
into chat.

## Manual prerequisites and pairing

1. Install WSL2 with WSLg using the [Microsoft instructions](https://learn.microsoft.com/windows/wsl/tutorials/gui-apps).
   Use your own Windows administrator authorization if an installation prompts
   for it. No Windows audio driver is needed for this design.
2. In your Ubuntu distribution, install Node.js 22.12 or newer plus Git,
   PulseAudio, pulse utilities, Xvfb, xauth, espeak-ng and Playwright's browser
   dependencies. Clone in the **Linux home**, not under /mnt/c. From the
   repository run npm ci and npx playwright install --with-deps chromium.
3. Copy .env.example to .env and run chmod 600 .env. Set the private bot token,
   Discord owner, guild and voice channel IDs, the Dot conversation URL, and
   DOT_PROFILE_DIR=.dot-call-profile. Keep portal config unset in this mode.
   Leave DOT_ENABLE_AUDIO=0 for the first check. Do not copy tokens or browser
   profiles from the Windows ChatGPT app or browser.
4. In WSL launch `bash deploy/windows/wsl-local.sh setup`. This opens a
   visible browser via WSLg only for setup. Sign into ChatGPT directly with
   the desired account, and verify that the intended Dot and Call control are
   visible. Exit setup with Ctrl+C. The private profile is remembered, so
   normal calls do not require a separate sign-in. If it expires, repeat
   setup. There is no official login hand-off from the Windows ChatGPT app.
5. In Windows PowerShell, run the launcher from a trusted copy of the
   repository, specifying the Linux path from step 2:

   ```powershell
   powershell.exe -STA -NoProfile -File .\deploy\windows\DotBridgeTray.ps1 -Distribution Ubuntu -ProjectPath /home/yourname/Dot-Discord-Bridge
   ```

   Use a script copied from the version you reviewed. If Windows policy
   blocks running the script, keep that policy in place and use the explicit
   WSL commands below instead.

## Start, stop and audio

- Right-click the tray icon: **Start Dot Bridge**, **Stop Dot Bridge** or
  **Stop and exit**. In WSL the equivalent commands are
  `bash deploy/windows/wsl-local.sh start`, `status`, and `stop`.
- After the bot is online, enter the configured private channel and run
  `/dot join`. Browser windows for normal calls are rendered in a separate
  Xvfb display, not on the Windows desktop. A new per-run PulseAudio daemon
  creates two virtual devices inside WSL, with no speakers or physical mic
  mapped into it.
- First verify the call can start and stop with audio disabled. For the
  private audio pilot, then set DOT_ENABLE_AUDIO=1 and restart. Audio is
  forwarded only after the participants explicitly consent in Discord.
- The tray reports that the bot is online or that the call UI is active.
  It does not silently record. End the call with `/dot leave` or stop from
  the tray. Development logs are local under .dot-state/windows; never share
  the .env file, browser profile or raw logs.
- The bridge does not change Windows defaults or launch the desktop app.
  Avoid starting two calls to the same Dot at the same time: account-level
  concurrency is separate from application isolation.

Current status: Windows launcher and the WSL setup are experimental and
must still be verified on a real Windows 11 installation.
