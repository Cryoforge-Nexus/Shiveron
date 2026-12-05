import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection } from 'discord.js';
import type { ClientEvents } from 'discord.js';
import type { ShiveronClient } from '../../src/core/ShiveronClient.js';
import MessageDeleteBulkEvent from '../../src/events/MessageDeleteBulkEvent.js';
import MessageDeleteEvent from '../../src/events/MessageDeleteEvent.js';
import MessageUpdateEvent from '../../src/events/MessageUpdateEvent.js';
import type { ActivityLogService } from '../../src/services/ActivityLogService.js';
import { echoTranslator } from '../helpers.js';

const guild = { id: 'guild' };
const message = {
	id: 'message',
	guild,
	channelId: 'source',
	author: { id: 'author' },
	editedTimestamp: 1,
	content: 'before',
};

function fixture() {
	const entries: { event: string; detail: string; source: string | undefined; author: unknown }[] = [];
	const publish: ActivityLogService['publish'] = async (_guild, category, event, describe, options) => {
		assert.equal(category, 'messages');
		await Promise.resolve();
		entries.push({
			event,
			detail: describe(echoTranslator),
			source: options?.sourceChannelId,
			author: options?.author,
		});
	};
	const client = { user: { id: 'bot' }, activityLogService: { publish } } as unknown as ShiveronClient;
	return { client, entries };
}

test('an uncached deletion logs its source and ID without fetching the deleted message', async () => {
	const { client, entries } = fixture();
	const partial = { ...message, content: null, author: null } as unknown as ClientEvents['messageDelete'][0];
	await new MessageDeleteEvent().execute(client, partial);
	assert.equal(entries[0]?.source, 'source');
	assert.match(entries[0]?.detail ?? '', /"message":"message".*activity_log.detail.unavailable/);
});

test('message edits capture their text before another update can replace it', async () => {
	const { client, entries } = fixture();
	const updated = { ...message, content: 'after' };
	const publish = new MessageUpdateEvent().execute(
		client,
		...([message, updated] as unknown as ClientEvents['messageUpdate']),
	);
	updated.content = 'later';
	await publish;
	const detail = entries[0]?.detail ?? '';
	assert.ok(detail.includes(JSON.stringify('```\nbefore\n```')));
	assert.ok(detail.includes(JSON.stringify('```\nafter\n```')));
	assert.doesNotMatch(entries[0]?.detail ?? '', /later/);
});

test('embed-only updates, direct messages and Shiveron messages produce no log', async () => {
	const { client, entries } = fixture();
	await new MessageUpdateEvent().execute(client, ...([message, message] as unknown as ClientEvents['messageUpdate']));
	for (const base of [{ guild: null }, { author: { id: 'bot' } }]) {
		await new MessageDeleteEvent().execute(client, {
			...message,
			...base,
		} as unknown as ClientEvents['messageDelete'][0]);
	}
	assert.deepEqual(entries, []);
});

test('bulk deletions produce one entry with the retained IDs and count', async () => {
	const { client, entries } = fixture();
	const messages = new Collection([
		['message', message],
		['other', { ...message, id: 'other' }],
		['bot-message', { ...message, id: 'bot-message', author: { id: 'bot' } }],
	]);
	await new MessageDeleteBulkEvent().execute(
		client,
		...([messages, { id: 'source', guild }] as unknown as ClientEvents['messageDeleteBulk']),
	);
	assert.equal(entries.length, 1);
	assert.equal(entries[0]?.event, 'message_delete_bulk');
	assert.match(entries[0]?.detail ?? '', /"count":2,"messages":"message, other"/);
});

test('deleted text is fenced even when it contains its own code fences', async () => {
	const { client, entries } = fixture();
	const member = { displayName: 'Member', displayAvatarURL: () => 'https://example.com/avatar.png' };
	const content = 'line one\n``````\n**verbatim**';
	await new MessageDeleteEvent().execute(client, {
		...message,
		member,
		content,
	} as unknown as ClientEvents['messageDelete'][0]);
	const entry = entries[0];
	assert.equal(entry?.author, member);
	const codeBlock = '```\nline one\n`\u200B`\u200B`\u200B`\u200B`\u200B`\n**verbatim**\n```';
	assert.ok(entry?.detail.includes(JSON.stringify(codeBlock)));
});
