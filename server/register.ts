import 'dotenv/config';
import { REST, Routes, SlashCommandBuilder } from 'discord.js';
const { DISCORD_TOKEN: token, DISCORD_CLIENT_ID: clientId, DISCORD_GUILD_ID: guildId } = process.env;
if (!token || !clientId || !guildId) throw new Error('Set DISCORD_TOKEN, DISCORD_CLIENT_ID and DISCORD_GUILD_ID in .env.');
const command = new SlashCommandBuilder().setName('zog').setDescription('Your AI dungeon master');
for (const action of ['join', 'start', 'pause', 'recap', 'leave']) command.addSubcommand(sub => sub.setName(action).setDescription(`${action} Zog’s session`));
await new REST({ version: '10' }).setToken(token).put(Routes.applicationGuildCommands(clientId, guildId), { body: [command.toJSON()] });
console.log('Registered /zog commands for the configured server.');
