import assert from 'node:assert/strict';
import { ChannelType } from 'discord.js';
import { beforeEach, test } from 'node:test';
import type { ShiveronClient } from '../../src/core/ShiveronClient.js';
import MessageCreateEvent from '../../src/events/MessageCreateEvent.js';
import { echoTranslator, silentLogger } from '../helpers.js';

const CONTENT = "Bonjour tout le monde, comment allez-vous aujourd'hui ?";

interface Settings {
	autoTranslate: boolean;
	lang: string;
	autoTranslateBlacklist: string[] | null;
	autoTranslateUserBlacklist: string[] | null;
	autoTranslateRoleBlacklist: string[] | null;
}

let settings: Settings;
let translateCalls: unknown[][];
let replies: unknown[];
let xpAwards: unknown[];
let channelOwner: string | null;
let ownerLocale: string | null;
let unsupportedLocale: string | null;

beforeEach(() => {
	settings = {
		autoTranslate: true,
		lang: 'en',
		autoTranslateBlacklist: null,
		autoTranslateUserBlacklist: null,
		autoTranslateRoleBlacklist: null,
	};
	translateCalls = [];
	replies = [];
	xpAwards = [];
	channelOwner = null;
	ownerLocale = null;
	unsupportedLocale = null;
});

const client = {
	logger: silentLogger,
	i18n: { getTranslator: () => echoTranslator },
	voiceService: { findTempVoiceInGuild: async () => (channelOwner ? { ownerId: channelOwner } : null) },
	getPreferredLocale: async (userId: string) => {
		assert.equal(userId, channelOwner);
		return ownerLocale;
	},
	guildSettingsService: { createOrGetGuildSettings: async () => settings },
	levelingService: { awardMessageXp: async (received: unknown) => void xpAwards.push(received) },
	libreTranslate: {
		resolveLanguage: async (locale: string) => (locale === unsupportedLocale ? null : locale),
		detectForeignLanguage: () => ({ language: 'fr', reliable: true, scores: {} }),
		translate: async (...args: unknown[]) => {
			translateCalls.push(args);
			return { translatedText: 'Hello everyone', sourceLanguage: 'fr' };
		},
	},
} as unknown as ShiveronClient;

/** A message by user `u1` in channel `c1`, whose author holds the roles listed. */
function message(overrides: Record<string, unknown> = {}, roleIds: string[] = []) {
	return {
		id: 'm1',
		content: CONTENT,
		guildId: 'g1',
		channelId: 'c1',
		channel: { type: ChannelType.GuildText },
		webhookId: null,
		author: { id: 'u1', bot: false },
		member: { roles: { cache: { hasAny: (...ids: string[]) => ids.some((id) => roleIds.includes(id)) } } },
		reply: async (options: unknown) => {
			replies.push(options);
		},
		...overrides,
	} as never;
}

const run = (msg: never) => new MessageCreateEvent().execute(client, msg);

test('a foreign message gets a translation reply that pings nobody', async () => {
	await run(message());

	assert.deepEqual(translateCalls, [[CONTENT, 'en', 'fr']]);
	assert.equal(replies.length, 1);
	assert.deepEqual((replies[0] as { allowedMentions: unknown }).allowedMentions, { repliedUser: false });
});

test('bots, webhooks, direct messages and short messages are ignored', async () => {
	await run(message({ author: { id: 'b', bot: true } }));
	await run(message({ webhookId: 'w1' }));
	await run(message({ guildId: null }));
	await run(message({ content: 'salut' }));

	assert.equal(replies.length, 0);
});

test('nothing happens while auto-translation is off', async () => {
	settings.autoTranslate = false;

	await run(message());

	assert.equal(replies.length, 0);
});

test('a blacklisted channel, user or role is skipped', async () => {
	settings.autoTranslateBlacklist = ['c1'];
	await run(message());

	settings.autoTranslateBlacklist = null;
	settings.autoTranslateUserBlacklist = ['u1'];
	await run(message());

	settings.autoTranslateUserBlacklist = null;
	settings.autoTranslateRoleBlacklist = ['r1'];
	await run(message({}, ['r1']));

	assert.equal(replies.length, 0);
	assert.equal(translateCalls.length, 0);
});

test('a blacklist that names someone else changes nothing', async () => {
	settings.autoTranslateBlacklist = ['c2'];
	settings.autoTranslateUserBlacklist = ['u2'];
	settings.autoTranslateRoleBlacklist = ['r2'];

	await run(message({}, ['r1']));

	assert.equal(replies.length, 1);
});

test('a message the detector does not flag as foreign is left alone', async () => {
	const quiet = {
		...client,
		libreTranslate: { ...client.libreTranslate, detectForeignLanguage: () => null },
	} as unknown as ShiveronClient;

	await new MessageCreateEvent().execute(quiet, message());

	assert.equal(translateCalls.length, 0);
	assert.equal(replies.length, 0);
});

test('a failure is logged and does not escape the handler', async () => {
	await run(message({ reply: async () => Promise.reject(new Error('missing permissions')) }));

	assert.equal(replies.length, 0);
});

test('temporary voice chat uses the current owner preference for the translation target', async () => {
	channelOwner = 'owner';
	ownerLocale = 'de';
	await run(message({ channel: { type: ChannelType.GuildVoice } }));
	assert.deepEqual(translateCalls, [[CONTENT, 'de', 'fr']]);
});

test('voice chat falls back to the server language without a supported owner preference', async () => {
	const voiceMessage = message({ channel: { type: ChannelType.GuildVoice } });
	await run(voiceMessage);
	channelOwner = 'owner';
	await run(voiceMessage);
	ownerLocale = 'de';
	unsupportedLocale = 'de';
	await run(voiceMessage);
	assert.deepEqual(
		translateCalls,
		Array.from({ length: 3 }, () => [CONTENT, 'en', 'fr']),
	);
});

test('temporary voice chat still respects the automatic-translation exclusions', async () => {
	channelOwner = 'owner';
	ownerLocale = 'de';
	settings.autoTranslateBlacklist = ['c1'];
	await run(message({ channel: { type: ChannelType.GuildVoice } }));
	assert.equal(translateCalls.length, 0);
});

test('messages from people are offered to leveling even when too short to translate or when translation fails', async () => {
	settings.autoTranslate = false;
	const short = message({ content: 'hi' });
	await run(short);
	const failing = {
		...client,
		libreTranslate: {
			...client.libreTranslate,
			translate: async () => {
				throw new Error('backend down');
			},
		},
	} as unknown as ShiveronClient;
	settings.autoTranslate = true;
	const long = message();
	await new MessageCreateEvent().execute(failing, long);

	assert.deepEqual(xpAwards, [short, long]);
});

test('bot, webhook and direct messages are never offered to leveling', async () => {
	await run(message({ author: { id: 'b', bot: true } }));
	await run(message({ webhookId: 'w1' }));
	await run(message({ guildId: null }));

	assert.equal(xpAwards.length, 0);
});
