import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { VoiceState } from 'discord.js';
import type { ShiveronClient } from '../../src/core/ShiveronClient.js';
import VoiceStateUpdateEvent from '../../src/events/VoiceStateUpdateEvent.js';
import type { ActivityLogService } from '../../src/services/ActivityLogService.js';
import { echoTranslator, silentLogger } from '../helpers.js';

test('voice logs classify channel transitions even when temporary voice is off', async () => {
	const guild = { id: 'guild' };
	const state = (channelId: string | null) => ({ guild, id: 'member', channelId }) as VoiceState;
	const records: string[] = [];
	const publish: ActivityLogService['publish'] = async (_guild, category, event, describe) => {
		assert.equal(category, 'voice');
		assert.match(describe(echoTranslator), /"user":"member"/);
		records.push(event);
	};
	const client = {
		activityLogService: { publish },
		guildSettingsService: { createOrGetGuildSettings: async () => ({ tempChannelId: null }) },
		logger: silentLogger,
	} as unknown as ShiveronClient;

	const handler = new VoiceStateUpdateEvent();
	await handler.execute(client, state(null), state('first'));
	await handler.execute(client, state('first'), state('second'));
	await handler.execute(client, state('second'), state('second'));
	await handler.execute(client, state('second'), state(null));
	assert.deepEqual(records, ['voice_join', 'voice_move', 'voice_leave']);
});

test('self and server mute or deafen changes are recorded without a channel move', async () => {
	const guild = { id: 'guild' };
	const state = (flags: object) =>
		({
			guild,
			id: 'member',
			channelId: 'voice',
			selfMute: false,
			selfDeaf: false,
			serverMute: false,
			serverDeaf: false,
			...flags,
		}) as VoiceState;
	const records: string[] = [];
	const publish: ActivityLogService['publish'] = async (_guild, category, event, describe) => {
		assert.equal(category, 'voice');
		assert.equal(event, 'voice_state');
		records.push(describe(echoTranslator));
	};
	const client = { activityLogService: { publish } } as unknown as ShiveronClient;
	const handler = new VoiceStateUpdateEvent();
	const muted = state({ selfMute: true, serverDeaf: true });
	await handler.execute(client, state({}), muted);
	await handler.execute(client, muted, state({}));
	await handler.execute(client, state({}), state({ streaming: true }));
	assert.equal(records.length, 2);
	assert.match(records[0] ?? '', /self_muted.*server_deafened/);
	assert.match(records[1] ?? '', /self_unmuted.*server_undeafened/);
});
