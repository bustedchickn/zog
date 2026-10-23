import { ChannelType, Client, Events, GatewayIntentBits, PermissionFlagsBits, type ChatInputCommandInteraction, type VoiceBasedChannel } from 'discord.js';
import { AudioPlayerStatus, EndBehaviorType, NoSubscriberBehavior, VoiceConnectionStatus, createAudioPlayer, createAudioResource, entersState, joinVoiceChannel, StreamType, type VoiceConnection, type AudioReceiveStream } from '@discordjs/voice';
import OpusScript from 'opusscript';
import { hasSpeech } from './voice.js';
import type { Session } from './session.js';
export type CommandAction = 'join' | 'start' | 'pause' | 'recap' | 'leave';
export class DiscordGateway {
  client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
  connection?: VoiceConnection;
  channel?: VoiceBasedChannel;
  private player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
  private captures = new Map<string, { stream: AudioReceiveStream; timer: NodeJS.Timeout }>();
  private transcriptions = new Set<AbortController>();
  private epoch = 0;
  private joining = false;
  constructor(private session: Session) {
    this.player.on('error', error => this.session.log('system', 'Discord audio', error.message));
    this.client.on(Events.Error, error => this.session.log('system', 'Discord', error.message));
    this.client.on(Events.InteractionCreate, interaction => {
      if (!interaction.isChatInputCommand() || interaction.commandName !== 'zog') return;
      void this.handle(interaction).catch(error => this.session.log('system', 'Command error', String(error)));
    });
    this.client.on(Events.VoiceStateUpdate, (old, next) => {
      if (old.channelId === this.channel?.id || next.channelId === this.channel?.id) this.session.emit('change');
      if (next.id === this.client.user?.id && !next.channelId && this.connection) void this.leave();
    });
    this.session.on('change', () => {
      if (this.session.state.status !== 'running') this.cancelReceive();
    });
  }
  async login(token: string) { await this.client.login(token); }
  snapshot() {
    return { enabled: !!process.env.DISCORD_TOKEN, ready: this.client.isReady(), channel: this.channel?.name ?? null, connection: this.connection?.state.status ?? 'disconnected',
      players: [...(this.channel?.members.values() ?? [])].filter(m => !m.user.bot).map(m => ({ id: m.id, name: m.displayName })) };
  }
  private async handle(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ flags: 64 });
    try {
      if (!interaction.guild) throw new Error('Use Zog in a server voice channel.');
      const member = await interaction.guild.members.fetch(interaction.user.id);
      const channel = member.voice.channel;
      const action = interaction.options.getSubcommand() as CommandAction;
      if (!channel || channel.type === ChannelType.GuildStageVoice) throw new Error('Join a regular voice channel first.');
      if (this.channel && this.channel.id !== channel.id) throw new Error('Zog is running in another channel. Join that channel to control it.');
      let result: string;
      if (action === 'join') {
        await this.join(channel); result = await this.session.command('start');
        result += ' Voice is transcribed and saved locally; hosted providers receive audio/text when enabled. Zog’s voice is AI-generated. All participants must agree before play.';
      } else if (action === 'leave') { await this.leave(); result = 'Disconnected and saved.'; }
      else {
        if (!this.connection) throw new Error('Use /zog join first.');
        result = await this.session.command(action);
      }
      await interaction.editReply(result.slice(0, 1950));
    } catch (error) { await interaction.editReply(error instanceof Error ? error.message : 'Command failed.'); }
  }
  async join(channel: VoiceBasedChannel) {
    if (this.channel?.id === channel.id && this.connection?.state.status === VoiceConnectionStatus.Ready) return;
    if (this.joining || this.connection) throw new Error('Zog already has a voice connection or a join in progress.');
    const bot = channel.guild.members.me ?? await channel.guild.members.fetchMe();
    if (!channel.permissionsFor(bot).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) throw new Error('Zog needs View Channel, Connect and Speak permissions.');
    this.joining = true;
    try {
      const connection = joinVoiceChannel({ channelId: channel.id, guildId: channel.guild.id, adapterCreator: channel.guild.voiceAdapterCreator, selfDeaf: false, selfMute: false, daveEncryption: true });
      this.connection = connection; this.channel = channel;
      connection.on('error', error => this.session.log('system', 'Voice connection', error.message));
      connection.on(VoiceConnectionStatus.Disconnected, () => {
        void Promise.race([entersState(connection, VoiceConnectionStatus.Signalling, 5000), entersState(connection, VoiceConnectionStatus.Connecting, 5000)]).catch(() => this.leave());
      });
      await entersState(connection, VoiceConnectionStatus.Ready, 20000);
      connection.subscribe(this.player);
      this.player.play(createAudioResource(this.session.audio.output(), { inputType: StreamType.Raw }));
      connection.receiver.speaking.on('start', userId => this.capture(userId));
      this.session.emit('change');
    } catch (error) { await this.leave(); throw error; }
    finally { this.joining = false; }
  }
  private capture(userId: string) {
    const connection = this.connection, member = this.channel?.members.get(userId);
    if (!connection || !member || member.user.bot || userId === this.client.user?.id || this.session.state.status !== 'running' || this.captures.has(userId)) return;
    if (this.captures.size >= 8) return;
    if (this.session.busy || this.session.audio.speaking) this.session.interrupt();
    const epoch = this.epoch;
    const stream = connection.receiver.subscribe(userId, { end: { behavior: EndBehaviorType.AfterSilence, duration: 850 } });
    const decoder = new OpusScript(48000, 2, OpusScript.Application.VOIP), chunks: Buffer[] = [];
    let bytes = 0, failed = false, truncated = false;
    const timer = setTimeout(() => { truncated = true; stream.destroy(); }, 15000);
    this.captures.set(userId, { stream, timer });
    stream.on('data', (packet: Buffer) => {
      try {
        if (this.session.state.status !== 'running') return;
        const pcm = Buffer.from(decoder.decode(packet));
        bytes += pcm.length;
        if (bytes <= 48000 * 4 * 15) chunks.push(pcm);
        else { truncated = true; stream.destroy(); }
      } catch { failed = true; stream.destroy(); }
    });
    stream.on('error', () => { failed = true; });
    stream.once('close', () => {
      clearTimeout(timer); this.captures.delete(userId); decoder.delete();
      if (failed) this.session.log('system', 'Voice receive', `Could not decode audio for ${member.displayName}; check voice:doctor and DAVE support.`);
      if (epoch !== this.epoch || failed || this.session.state.status !== 'running') return;
      if (truncated) this.session.log('system', 'Voice receive', `${member.displayName}'s utterance exceeded 15 seconds; please speak in shorter turns.`);
      const pcm = Buffer.concat(chunks);
      if (!hasSpeech(pcm) || this.transcriptions.size >= 4) return;
      const abort = new AbortController(); this.transcriptions.add(abort);
      void this.session.voice.transcriber.transcribe(pcm, abort.signal).then(async text => {
        if (!abort.signal.aborted && epoch === this.epoch && this.channel?.members.has(userId)) await this.session.input(userId, member.displayName, text);
      }).catch(error => { if (!abort.signal.aborted) this.session.log('system', 'Transcription', String(error)); }).finally(() => this.transcriptions.delete(abort));
    });
    stream.once('end', () => stream.destroy());
  }
  private cancelReceive() {
    this.epoch++;
    for (const { stream, timer } of this.captures.values()) { clearTimeout(timer); stream.destroy(); }
    this.captures.clear();
    for (const abort of this.transcriptions) abort.abort();
    this.transcriptions.clear();
  }
  async leave() {
    this.cancelReceive(); const connection = this.connection; this.connection = undefined; this.channel = undefined;
    this.player.stop(true); this.session.audio.closeOutput();
    if (connection && connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
    await this.session.command('leave');
  }
  async close() { await this.leave(); this.client.destroy(); }
}
