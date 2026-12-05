import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AnyThreadChannel } from 'discord.js';
import type { ShiveronClient } from '../../src/core/ShiveronClient.js';
import ThreadCreateEvent from '../../src/events/ThreadCreateEvent.js';
import ThreadDeleteEvent from '../../src/events/ThreadDeleteEvent.js';
import ThreadUpdateEvent from '../../src/events/ThreadUpdateEvent.js';
import type { ActivityLogService } from '../../src/services/ActivityLogService.js';
import { echoTranslator } from '../helpers.js';

test('logs thread creation, setting changes and deletions without treating visibility or counters as changes', async () => {
	const thread = {
		guild: { id: 'guild' },
		id: 'thread',
		name: 'Topic',
		ownerId: null,
		archived: false,
		locked: false,
		appliedTags: ['one'],
		flags: { bitfield: 0 },
		messageCount: 1,
	};
	const records: { event: string; description: string }[] = [];
	const publish: ActivityLogService['publish'] = async (_guild, category, event, describe) => {
		assert.equal(category, 'server');
		records.push({ event, description: describe(echoTranslator) });
	};
	const client = { activityLogService: { publish } } as unknown as ShiveronClient;
	const original = thread as unknown as AnyThreadChannel;

	await new ThreadCreateEvent().execute(client, original, false);
	await new ThreadCreateEvent().execute(client, original, true);
	await new ThreadUpdateEvent().execute(client, original, {
		...thread,
		messageCount: 2,
	} as unknown as AnyThreadChannel);
	await new ThreadUpdateEvent().execute(client, original, {
		...thread,
		archived: true,
	} as unknown as AnyThreadChannel);
	await new ThreadDeleteEvent().execute(client, original);
	assert.deepEqual(
		records.map(({ event }) => event),
		['thread_create', 'thread_update', 'thread_delete'],
	);
	assert.match(records[1]?.description ?? '', /activity_log.field.archived/);
});
