import { existsSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { ChannelType, PermissionFlagsBits, Client, GatewayIntentBits, SlashCommandBuilder, MessageFlags } from 'discord.js';
import { joinVoiceChannel, entersState, VoiceConnectionStatus } from '@discordjs/voice';
import { authorize, listenTo, startCall } from './session.mjs';
import { audioBridge } from './audio.mjs';
import { dotURL } from './dot-call.mjs';
import { bindingStore } from './pairing.mjs';
import { makePortal } from './portal.mjs';

const env = process.env;
const id = /^\d{16,22}$/;
const device = /^[a-zA-Z0-9._-]{1,48}$/;
const label = /^[\p{L}\p{M}\p{N} .'-]{1,40}$/u;
const config = {
  ownerId: env.DISCORD_OWNER_ID,
  guildId: env.DISCORD_GUILD_ID,
  channelId: env.DISCORD_CHANNEL_ID,
  micSink: env.DOT_MIC_SINK ?? 'dot_input',
  speakerSink: env.DOT_SPEAKER_SINK ?? 'dot_output',
  audio: env.DOT_ENABLE_AUDIO === '1',
  shared: env.DOT_ALLOW_SHARED_AUDIO === '1',
  labels: new Map(Object.entries(JSON.parse(env.DOT_SPEAKER_LABELS || '{}')))
};
const portalMode = Boolean(env.DOT_PORTAL_ORIGIN);
if (![config.ownerId, config.guildId, ...(portalMode ? [] : [config.channelId])].every(value => id.test(value ?? ''))
    || !env.DISCORD_TOKEN) throw Error('Set a bot token and the three Discord IDs in .env.');
if (!device.test(config.micSink) || !device.test(config.speakerSink)
    || config.micSink === config.speakerSink) throw Error('Set two distinct local audio devices.');
if (!config.labels.has(config.ownerId)) config.labels.set(config.ownerId, 'proprietario');
for (const [member, name] of config.labels) {
  if (!id.test(member) || typeof name !== 'string' || !label.test(name)) throw Error('Invalid configured speaker label.');
}
if (!portalMode) dotURL(env.DOT_URL ?? '');

const command = new SlashCommandBuilder().setName('dot').setDescription('Control a private Dot voice bridge')
  .addSubcommand(x => x.setName('setup').setDescription('Get a one-time link to pair the cloud Dot'))
  .addSubcommand(x => x.setName('join').setDescription('Start the configured cloud call'))
  .addSubcommand(x => x.setName('leave').setDescription('Stop the cloud call and disconnect'))
  .addSubcommand(x => x.setName('consent').setDescription('Allow your voice to be sent to ChatGPT for this session'))
  .addSubcommand(x => x.setName('mute').setDescription('Revoke consent and stop relaying audio'));
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
let session = null, stopping = false, stopTimer;
const lifecycle = env.DOT_BRIDGE_LIFECYCLE_DIR;
function writeState(value) {
  if (!lifecycle) return;
  const tmp = join(lifecycle, 'status.tmp');
  writeFileSync(tmp, value + '\n', { mode: 0o600 });
  renameSync(tmp, join(lifecycle, 'status'));
}
const pairing = portalMode ? bindingStore(env.DOT_BINDING_FILE ?? '.dot-state/binding.json', config.ownerId, config.guildId) : null;
const isPrivate = (ch) => ch.type === ChannelType.GuildVoice
  && !ch.permissionsFor(ch.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel);
const portal = portalMode ? makePortal({
  ...config, clientId: env.DISCORD_APPLICATION_ID, clientSecret: env.DISCORD_CLIENT_SECRET,
  publicOrigin: env.DOT_PORTAL_ORIGIN
}, {
  async inspect(binding) {
    if (binding.ownerId !== config.ownerId || binding.guildId !== config.guildId) return null;
    const guild = await client.guilds.fetch(config.guildId);
    const owner = await guild.members.fetch({ user: config.ownerId, force: true });
    if (!owner.permissions.has(PermissionFlagsBits.ManageGuild)) return null;
    const bot = await guild.members.fetchMe();
    const flags = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak];
    return Array.from((await guild.channels.fetch()).values()).filter(ch => ch && isPrivate(ch)
      && ch.permissionsFor(bot)?.has(flags) && ch.permissionsFor(owner)?.has(flags))
      .map(ch => ({ id: ch.id, name: ch.name }));
  },
  save(binding) {
    if (session) throw new Error('Stop the ongoing call before changing the binding.');
    pairing.write(binding);
  }
}) : null;
if (portal) {
  const port = Number(env.DOT_PORTAL_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid portal port.');
  portal.server.listen(port, '127.0.0.1');
}
const present = (channel) => Array.from(channel.members.values()).filter(m => !m.user.bot).map(m => m.id);
const permit = (s, speaker) => session === s && listenTo(speaker, config.labels, s.optedIn, present(s.channel), config.shared);
const allReady = (s) => present(s.channel).some(speaker => permit(s, speaker))
  && !Array.from(s.channel.members.values()).some(m => m.user.bot && m.id !== client.user.id);

async function close(s) {
  if (!s || session !== s) return;
  session = null;
  s.audio?.stop();
  if (s.connection.state.status !== VoiceConnectionStatus.Destroyed) s.connection.destroy();
  await s.call?.stop();
  if (!stopping && !session) writeState('online');
}

client.once('clientReady', async () => {
  try {
    if (env.DISCORD_APPLICATION_ID && client.application.id !== env.DISCORD_APPLICATION_ID) {
      throw new Error('Configured Discord application and token do not match.');
    }
    const guild = await client.guilds.fetch(config.guildId);
    await guild.commands.create(command.toJSON());
    console.log('Registered /dot for the configured server.');
    if (!stopping) writeState('online');
  } catch {
    console.error('Could not register /dot. Check the bot installation and server configuration.');
    client.destroy();
    process.exitCode = 1;
  }
});
client.on('voiceStateUpdate', (old, next) => {
  const s = session;
  if (!s || (old.channelId !== s.channel.id && next.channelId !== s.channel.id)) return;
  if (next.channelId !== s.channel.id) s.optedIn.delete(next.id);
  if (next.id === config.ownerId && next.channelId !== s.channel.id) void close(s);
  else s.audio?.refresh(allReady(s));
});

client.on('interactionCreate', async interaction => {
  if (stopping || !interaction.isChatInputCommand() || interaction.commandName !== 'dot') return;
  const say = content => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  const action = interaction.options.getSubcommand();
  if (action === 'setup') {
    if (!portal) return say('The operator has not enabled the setup portal.');
    if (interaction.guildId !== config.guildId || interaction.user.id !== config.ownerId ||
        !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return say('Only the configured owner with Manage Server can request a setup link.');
    }
    try {
      const link = portal.issue({ guildId: config.guildId, ownerId: config.ownerId });
      return say('Open your private setup link within five minutes: <' + link + '>');
    } catch { return say('Setup is temporarily unavailable. Try again later.'); }
  }
  let bound;
  try { bound = pairing?.read(); } catch { return say('The saved pairing could not be loaded.'); }
  const activeChannelId = portalMode ? bound?.channelId : config.channelId;
  const member = interaction.guild?.members.cache.get(interaction.user.id);
  const channel = member?.voice?.channel;
  if (action === 'consent' || action === 'mute') {
    const s = session;
    if (!s || interaction.guildId !== config.guildId || channel?.id !== s.channel.id
        || !config.labels.has(interaction.user.id)) {
      return say('There is no configured session you can join.');
    }
    if (action === 'consent') {
      s.optedIn.add(interaction.user.id);
      s.audio?.refresh(allReady(s));
      return say('You opted in for this session. Your voice may be sent to ChatGPT. Use /dot mute to stop.');
    }
    s.optedIn.delete(interaction.user.id);
    s.audio?.refresh(false);
    return say('Consent revoked. Audio forwarding stopped.');
  }
  // The owner can always stop a session from the configured server.
  const allowed = authorize({guildId: interaction.guildId, userId: interaction.user.id,
    channelId: action === 'leave' ? activeChannelId : channel?.id}, { ...config, channelId: activeChannelId });
  if (portalMode && !bound) return say('Run /dot setup first to pair your Dot.');
  if (!allowed) return say('Only the configured owner can control the bridge from the authorized location.');
  if (action === 'leave') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await close(session);
    return interaction.editReply('Cloud call stopped.');
  }
  if (session) return say('A session is already running.');
  if (channel?.type !== ChannelType.GuildVoice) return say('Join the configured voice channel.');
  if (!isPrivate(channel)) {
    return say('Use a private voice channel not visible to @everyone.');
  }
  const connection = joinVoiceChannel({ channelId: channel.id, guildId: channel.guild.id,
    adapterCreator: channel.guild.voiceAdapterCreator, selfDeaf: false, selfMute: !config.audio });
  const s = { channel, connection, optedIn: new Set() };
  session = s;
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    connection.on(VoiceConnectionStatus.Disconnected, () => { void close(s); });
    connection.on('error', () => { void close(s); });
    await entersState(connection, VoiceConnectionStatus.Ready, 15000);
    if (session !== s) throw new Error('Session was closed.');
    s.call = startCall({ ...config, dotUrl: bound?.dotUrl ?? env.DOT_URL }, () => { void close(s); });
    await s.call.ready;
    if (session !== s) throw new Error('Session was closed.');
    if (config.audio) {
      s.audio = audioBridge(connection, config, speaker => allReady(s) && permit(s, speaker),
        message => { console.error(message); void close(s); });
      s.audio.refresh(allReady(s));
    }
    writeState('in-call');
    await interaction.editReply(config.audio
      ? 'Dot call UI is active on the cloud. Audio stays off until members run /dot consent.'
      : 'Dot call UI is active on the cloud. Audio is disabled for this test.');
  } catch (error) {
    await close(s);
    console.error('The voice session could not be started.');
    if (interaction.deferred) await interaction.editReply('Could not start the session. Check the browser and cloud host.');
  }
});
function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(stopTimer);
  void close(session).finally(() => { portal?.server.close(); client.destroy(); writeState('stopped'); });
}
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, stop);
if (lifecycle) {
  stopTimer = setInterval(() => { if (existsSync(join(lifecycle, 'stop'))) stop(); }, 500);
  stopTimer.unref();
}
await client.login(env.DISCORD_TOKEN);
