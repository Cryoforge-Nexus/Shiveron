import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection } from 'discord.js';
import type { ChatInputCommandInteraction } from 'discord.js';
import PurgeCommand from '../../../src/commands/moderation/PurgeCommand.js';
import type { ShiveronClient } from '../../../src/core/ShiveronClient.js';
import type { ActivityLogService } from '../../../src/services/ActivityLogService.js';
import { echoTranslator } from '../../helpers.js';

test('a partially failed purge logs only confirmed deletions', async () => {
	const guild = { id: 'guild' };
	const newer = { bulkDeletable: true };
	const older = {
		bulkDeletable: false,
		delete: async () => {
			throw new Error('Could not delete old message');
		},
	};
	const messages = new Collection([
		['newer', newer],
		['older', older],
	]);
	const channel = {
		id: 'channel',
		messages: { fetch: async () => messages },
		bulkDelete: async () => new Collection([['newer', newer]]),
	};
	const interaction = {
		inCachedGuild: () => true,
		deferReply: async () => undefined,
		options: { getInteger: () => 2, getChannel: () => channel, getUser: () => null },
		user: { id: 'moderator' },
		guild,
	} as unknown as ChatInputCommandInteraction;
	const records: string[] = [];
	const publish: ActivityLogService['publish'] = async (_guild, category, event, describe) => {
		assert.equal(category, 'moderation');
		assert.equal(event, 'purge');
		records.push(describe(echoTranslator));
	};
	const client = { activityLogService: { publish } } as unknown as ShiveronClient;

	await assert.rejects(
		new PurgeCommand().execute(client, interaction, echoTranslator),
		/Could not delete old message/,
	);
	assert.deepEqual(records, ['activity_log.detail.purge {"moderator":"moderator","channel":"channel","count":1}']);
});
