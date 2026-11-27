import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuditLogEvent } from 'discord.js';
import type { ClientEvents, GuildAuditLogsEntry } from 'discord.js';
import type { ShiveronClient } from '../../src/core/ShiveronClient.js';
import GuildAuditLogEntryCreateEvent from '../../src/events/GuildAuditLogEntryCreateEvent.js';
import type { ActivityLogService } from '../../src/services/ActivityLogService.js';
import { echoTranslator } from '../helpers.js';

function fixture() {
	const entries: { event: string; category: string; description: string }[] = [];
	const timeouts: { target: string; until: Date | null; moderator: string | null | undefined }[] = [];
	const guild = { id: 'guild', members: { cache: new Map() } } as ClientEvents['guildAuditLogEntryCreate'][1];
	const publish: ActivityLogService['publish'] = async (_guild, category, event, describe) => {
		entries.push({ event, category, description: describe(echoTranslator) });
	};
	const timeout: ActivityLogService['timeout'] = async (_guild, target, until, options) => {
		timeouts.push({ target, until, moderator: options.moderatorId });
	};
	const client = {
		user: { id: 'shiveron' },
		users: { cache: new Map() },
		activityLogService: { publish, timeout },
	} as unknown as ShiveronClient;
	const handler = new GuildAuditLogEntryCreateEvent();
	const dispatch = (
		action: AuditLogEvent,
		changes: GuildAuditLogsEntry['changes'] = [],
		executorId = 'moderator',
		extra: unknown = null,
	) =>
		handler.execute(
			client,
			{
				action,
				changes,
				executorId,
				targetId: 'member',
				executor: null,
				reason: null,
				extra,
			} as GuildAuditLogsEntry,
			guild,
		);

	return { entries, timeouts, dispatch };
}

test('external kicks are logged and Shiveron kicks remain covered by the command result', async () => {
	const { entries, dispatch } = fixture();
	await dispatch(AuditLogEvent.MemberKick);
	await dispatch(AuditLogEvent.MemberKick, [], 'shiveron');
	assert.deepEqual(
		entries.map(({ event, category }) => [event, category]),
		[['member_kick', 'moderation']],
	);
	assert.match(entries[0]?.description ?? '', /"moderator":"moderator","user":"member"/);
});

test('audited timeouts log valid deadlines and explicit clears', async () => {
	const { timeouts, dispatch } = fixture();
	const until = '2026-12-01T12:34:00.000Z';
	await dispatch(AuditLogEvent.MemberUpdate, [{ key: 'communication_disabled_until', new: until }], 'shiveron');
	await dispatch(AuditLogEvent.MemberUpdate, [{ key: 'communication_disabled_until', old: until }]);
	await dispatch(AuditLogEvent.MemberUpdate, [{ key: 'nick', new: 'nickname' }]);
	await dispatch(AuditLogEvent.MemberUpdate, [{ key: 'communication_disabled_until', new: 'invalid' }]);
	assert.deepEqual(timeouts, [
		{ target: 'member', until: new Date(until), moderator: 'shiveron' },
		{ target: 'member', until: null, moderator: 'moderator' },
	]);
});

test('audit entries distinguish grants from removals', async () => {
	const { entries, dispatch } = fixture();
	await dispatch(AuditLogEvent.MemberRoleUpdate, [
		{ key: '$add', new: [{ id: '123', name: 'New' }] },
		{ key: '$remove', new: [{ id: '456', name: 'Old' }] },
	]);
	assert.deepEqual(
		entries.map(({ event }) => event),
		['member_roles_added', 'member_roles_removed'],
	);
	assert.match(entries[0]?.description ?? '', /<@&123>/);
	assert.match(entries[1]?.description ?? '', /<@&456>/);
});

test('invite updates and moderator voice moves use their audit metadata', async () => {
	const { entries, dispatch } = fixture();
	await dispatch(AuditLogEvent.InviteUpdate, [
		{ key: 'code', new: 'usable-code' },
		{ key: 'channel_id', new: '123' },
	]);
	await dispatch(AuditLogEvent.MemberMove, [], 'moderator', { channel: { id: 'voice' }, count: 2 });
	assert.deepEqual(
		entries.map(({ event }) => event),
		['invite_update', 'voice_moderator_move'],
	);
	assert.match(entries[0]?.description ?? '', /"reference":"[a-f0-9]{12}"/);
	assert.doesNotMatch(entries[0]?.description ?? '', /usable-code/);
	assert.match(entries[1]?.description ?? '', /"channel":"voice","count":2/);
});
