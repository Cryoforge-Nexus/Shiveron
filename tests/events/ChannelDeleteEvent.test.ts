import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChannelType } from 'discord.js';
import type { ClientEvents } from 'discord.js';
import type { ShiveronClient } from '../../src/core/ShiveronClient.js';
import ChannelDeleteEvent from '../../src/events/ChannelDeleteEvent.js';
import { handleDeletedTempVoiceChannel } from '../../src/events/voice/lifecycle.js';
import type { ActivityLogService } from '../../src/services/ActivityLogService.js';

test('manual and automatic deletion paths share the temporary channel record', async () => {
	const guild = { id: 'guild', members: { cache: new Map() } };
	const voice = { type: ChannelType.GuildVoice, isDMBased: () => false, guild, id: 'channel', name: 'Voice' };
	const channel = voice as unknown as Extract<ClientEvents['channelDelete'][0], { type: ChannelType.GuildVoice }>;
	const logs: string[] = [];
	let ownerId: string | null = 'owner';
	const publish: ActivityLogService['publish'] = async (_guild, _category, event) => {
		logs.push(event);
	};
	const client = {
		voiceService: {
			clearDeletedTempChannel: async (guildId: string, channelId: string) => {
				assert.equal(guildId, 'guild');
				assert.equal(channelId, 'channel');
				const owner = ownerId;
				ownerId = null;
				return owner;
			},
		},
		guildSettingsService: { getGuildSettingsById: async () => null },
		activityLogService: { publish },
	} as unknown as ShiveronClient;

	await Promise.all([
		new ChannelDeleteEvent().execute(client, channel),
		handleDeletedTempVoiceChannel(client, channel.guild, channel.id),
	]);
	assert.deepEqual(logs, ['channel_delete', 'temp_voice_delete']);
});
