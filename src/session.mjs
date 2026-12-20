import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export function authorize({ guildId, channelId, userId }, config) {
  return guildId === config.guildId && channelId === config.channelId && userId === config.ownerId;
}

export function startCall(config, onExit) {
  const script = fileURLToPath(new URL('./dot-call.mjs', import.meta.url));
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !name.startsWith('DISCORD_') && name !== 'DOT_SPEAKER_LABELS'));
  env.DOT_URL = config.dotUrl;
  env.PULSE_SINK = config.speakerSink;
  env.PULSE_SOURCE = config.micSink + '.monitor';
  const child = spawn(process.execPath, [script, '--call'],
    { env, stdio: ['ignore', 'pipe', 'ignore'] });
  const reader = createInterface({ input: child.stdout });
  let timeout;
  const exited = new Promise((resolve) => {
    child.once('close', () => { reader.close(); resolve(); });
  });
  const ready = new Promise((resolve, reject) => {
    timeout = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('The active call was not confirmed in time.'));
    }, 65000);
    reader.on('line', (line) => {
      try {
        if (JSON.parse(line).event === 'dot-call-ui-active') {
          clearTimeout(timeout);
          resolve();
        }
      } catch { /* ignore non-protocol output */ }
    });
    child.once('error', () => reject(new Error('The cloud call runner could not start.')));
    child.once('close', () => {
      clearTimeout(timeout);
      reject(new Error('The cloud call runner stopped before confirming a call.'));
      onExit();
    });
  });
  return { ready, async stop() {
    clearTimeout(timeout);
    if (child.exitCode !== null || child.signalCode !== null) return exited;
    child.kill('SIGTERM');
    const failSafe = setTimeout(() => child.kill('SIGKILL'), 7000);
    failSafe.unref();
    try { await exited; } finally { clearTimeout(failSafe); }
  } };
}

export function listenTo(id, allowedLabels, optedIn, presentIds, allowShared) {
  if (!allowedLabels.has(id) || !optedIn.has(id) || !presentIds.includes(id)) return false;
  return allowShared
    ? presentIds.every(member => allowedLabels.has(member) && optedIn.has(member))
    : presentIds.length === 1;
}
