import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { EndBehaviorType, StreamType, createAudioPlayer, createAudioResource } from '@discordjs/voice';
import prism from 'prism-media';

const spec = ['--raw', '--rate=48000', '--channels=2', '--format=s16le'];
const maxBytes = 48000 * 2 * 2 * 12;

export function audioBridge(connection, config, mayRelay, onFault) {
  const player = createAudioPlayer();
  connection.subscribe(player);
  let recorder, active, stopped = false, previous = null, announced = false;
  let generation = 0;
  const children = new Set();

  function launch(program, args, stdio) {
    const env = Object.fromEntries(Object.entries(process.env)
      .filter(([name]) => !name.startsWith('DISCORD_') && !name.startsWith('DOT_')));
    const proc = spawn(program, args, { stdio, env });
    children.add(proc);
    proc.once('error', () => { if (!stopped) onFault('Cloud audio tools are unavailable.'); });
    proc.once('close', () => children.delete(proc));
    return proc;
  }
  function refresh(permit) {
    if (stopped) return;
    if (!permit) {
      generation++;
      previous = null;
      announced = false;
      active?.destroy();
      player.stop(true);
      const old = recorder;
      recorder = undefined;
      old?.kill();
      for (const proc of children) proc.kill();
      return;
    }
    if (!recorder) {
      const current = launch('parec', [...spec, '--device=' + config.speakerSink + '.monitor'],
        ['ignore', 'pipe', 'ignore']);
      recorder = current;
      current.once('close', () => {
        if (recorder !== current) return;
        recorder = undefined;
        if (!stopped) onFault('The cloud output device stopped.');
      });
      player.play(createAudioResource(current.stdout, { inputType: StreamType.Raw }));
    }
  }
  async function speaking(id) {
    if (stopped || !mayRelay(id) || active) return;
    const epoch = generation;
    const stillAllowed = () => !stopped && epoch === generation && mayRelay(id);
    const incoming = connection.receiver.subscribe(id, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: 450 }
    });
    active = incoming;
    let timer, pcm, decoder, truncated = false;
    try {
      decoder = new prism.opus.Decoder({ rate: 48000, channels: 2, frameSize: 960 });
      const chunks = [];
      let size = 0;
      timer = setTimeout(() => { truncated = true; incoming.destroy(); }, 12500);
      incoming.on('error', (err) => decoder.destroy(err));
      for await (const chunk of incoming.pipe(decoder)) {
        if (!stillAllowed() || (size += chunk.length) > maxBytes) { truncated = true; break; }
        chunks.push(chunk);
      }
      if (truncated || !chunks.length || stopped || !stillAllowed()) return;
      if (previous !== id || !announced) {
        const name = config.labels.get(id);
        const tts = launch('espeak-ng', ['--stdout', '-v', 'it', '--stdin'], ['pipe', 'pipe', 'ignore']);
        tts.stdin.on('error', () => {});
        tts.stdin.end((announced ? '' : 'Questa è una conversazione su Discord. Non condividere informazioni private. ') + 'Sta parlando ' + name);
        const prefix = launch('paplay', ['--device=' + config.micSink], ['pipe', 'ignore', 'ignore']);
        const finished = new Promise((resolve) => prefix.once('close', resolve));
        await pipeline(tts.stdout, prefix.stdin);
        if (await finished !== 0 || !stillAllowed()) return;
        announced = true;
      }
      pcm = launch('paplay', [...spec, '--device=' + config.micSink], ['pipe', 'ignore', 'ignore']);
      const finished = new Promise((resolve) => pcm.once('close', resolve));
      pcm.stdin.on('error', () => {});
      pcm.stdin.end(Buffer.concat(chunks));
      if (await finished === 0 && stillAllowed()) previous = id;
    } catch {
      if (!stopped && stillAllowed()) onFault('A voice turn could not be relayed.');
    } finally {
      clearTimeout(timer);
      incoming.destroy();
      decoder?.destroy();
      if (active === incoming) active = undefined;
    }
  }
  player.on('error', () => { if (!stopped) onFault('The Discord audio player stopped.'); });
  connection.receiver.speaking.on('start', speaking);
  return { refresh, stop() {
    refresh(false);
    stopped = true;
    connection.receiver.speaking.off('start', speaking);
  } };
}
