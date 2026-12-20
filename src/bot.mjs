import { ChannelType, Client, GatewayIntentBits, SlashCommandBuilder, MessageFlags } from 'discord.js';
import { joinVoiceChannel, entersState, VoiceConnectionStatus } from '@discordjs/voice';
import { authorize, listenTo, startCall } from './session.mjs';
import { audioBridge } from './audio.mjs';
import { dotURL } from './dot-call.mjs';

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
if (![config.ownerId, config.guildId, config.channelId].every(value => id.test(value ?? ''))
    || !env.DISCORD_TOKEN) throw Error('Set a bot token and the three Discord IDs in .env.');
if (!device.test(config.micSink) || !device.test(config.speakerSink)
    || config.micSink === config.speakerSink) throw Error('Set two distinct local audio devices.');
if (!config.labels.has(config.ownerId)) config.labels.set(config.ownerId, 'proprietario');
for (const [member, name] of config.labels) {
  if (!id.test(member) || typeof name !== 'string' || !label.test(name)) throw Error('Invalid configured speaker label.');
}
dotURL(env.DOT_URL ?? '');

const command = new SlashCommandBuilder().setName('dot').setDescription('Control a private Dot voice bridge')
  .addSubcommand(x => x.setName('join').setDescription('Start the configured cloud call'))
  .addSubcommand(x => x.setName('leave').setDescription('Stop the cloud call and disconnect'))
  .addSubcommand(x => x.setName('consent').setDescription('Allow your voice to be sent to ChatGPT for this session'))
  .addSubcommand(x => x.setName('mute').setDescription('Revoke consent and stop relaying audio'));
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
let session = null;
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
}

client.once('clientReady', async () => {
  try {
    const guild = await client.guilds.fetch(config.guildId);
    await guild.commands.create(command.toJSON());
    console.log('Registered /dot for the configured server.');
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
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'dot') return;
  const say = content => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  const action = interaction.options.getSubcommand();
  const member = interaction.guild?.members.cache.get(interaction.user.id);
  const channel = member?.voice?.channel;
  if (action === 'consent' || action === 'mute') {
    const s = session;
    if (!s || interaction.guildId !== config.guildId || channel?.id !== config.channelId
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
    channelId: action === 'leave' ? config.channelId : channel?.id}, config);
  if (!allowed) return say('Only the configured owner can control the bridge from the authorized location.');
  if (action === 'leave') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await close(session);
    return interaction.editReply('Cloud call stopped.');
  }
  if (session) return say('A session is already running.');
  if (channel?.type !== ChannelType.GuildVoice) return say('Join the configured voice channel.');
  if (channel.permissionsFor(interaction.guild.roles.everyone)?.has('ViewChannel')) {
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
    s.call = startCall(config, () => { void close(s); });
    await s.call.ready;
    if (session !== s) throw new Error('Session was closed.');
    if (config.audio) {
      s.audio = audioBridge(connection, config, speaker => allReady(s) && permit(s, speaker),
        message => { console.error(message); void close(s); });
      s.audio.refresh(allReady(s));
    }
    await interaction.editReply(config.audio
      ? 'Dot call UI is active on the cloud. Audio stays off until members run /dot consent.'
      : 'Dot call UI is active on the cloud. Audio is disabled for this test.');
  } catch (error) {
    await close(s);
    console.error('The voice session could not be started.');
    if (interaction.deferred) await interaction.editReply('Could not start the session. Check the browser and cloud host.');
  }
});
for (const signal of ['SIGINT','SIGTERM']) {
  process.once(signal, () => { void close(session).finally(() => client.destroy()); });
}
await client.login(env.DISCORD_TOKEN);
