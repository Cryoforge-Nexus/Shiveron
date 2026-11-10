import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { ShiveronClient } from '../../src/core/ShiveronClient.js';
import MessageReactionAddEvent from '../../src/events/MessageReactionAddEvent.js';
import { FLAG_TRANSLATION_FALLBACK_TTL_MS } from '../../src/utils/constants.js';
import { echoTranslator, silentLogger } from '../helpers.js';

let sent: { content?: string; embeds?: unknown[] }[];
let replies: { content: string; allowedMentions: unknown; embeds: unknown[] }[];
let deleted: number;
let dmsOpen: boolean;
let supported: string[];

beforeEach(() => {
	mock.timers.enable({ apis: ['setTimeout'] });
	sent = [];
	replies = [];
	deleted = 0;
	dmsOpen = true;
	supported = ['fr'];
});

afterEach(() => {
	mock.timers.reset();
});

const client = {
	logger: silentLogger,
	i18n: { getTranslator: () => echoTranslator },
	guildSettingsService: { createOrGetGuildSettings: async () => ({ lang: 'en' }) },
	libreTranslate: {
		resolveLanguage: async (code: string) => (supported.includes(code) ? code : null),
		translate: async () => ({ translatedText: 'Bonjour', sourceLanguage: 'en' }),
	},
} as unknown as ShiveronClient;

function fakeMessage(overrides: Record<string, unknown> = {}) {
	return {
		partial: false,
		id: 'm1',
		guildId: 'g1',
		content: 'Hello everyone',
		url: 'https://discord.com/channels/g1/c1/m1',
		reply: async (options: (typeof replies)[number]) => {
			replies.push(options);
			return {
				id: 'r1',
				delete: async () => {
					deleted++;
				},
			};
		},
		...overrides,
	};
}

const reactionTo = (emoji: string, messageOverrides?: Record<string, unknown>) =>
	({ emoji: { name: emoji }, message: fakeMessage(messageOverrides) }) as never;

const reactor = {
	partial: false,
	bot: false,
	id: 'u1',
	displayName: 'Ada',
	displayAvatarURL: () => 'https://cdn.example/a.png',
	toString: () => '<@u1>',
	send: async (payload: (typeof sent)[number]) => {
		if (!dmsOpen) {
			throw new Error('Cannot send messages to this user');
		}
		sent.push(payload);
	},
} as never;

const react = (emoji: string, messageOverrides?: Record<string, unknown>) =>
	new MessageReactionAddEvent().execute(client, reactionTo(emoji, messageOverrides), reactor, {} as never);

test('a flag reaction sends the translation by DM, linked to the original', async () => {
	await react('🇫🇷');

	assert.equal(sent.length, 1);
	assert.equal(replies.length, 0);
	const embed = (sent[0]?.embeds?.[0] as { toJSON: () => { url?: string; description?: string } }).toJSON();
	assert.equal(embed.url, 'https://discord.com/channels/g1/c1/m1');
	assert.equal(embed.description, 'Bonjour');
});

test('a reaction that is not a flag is ignored', async () => {
	await react('👍');

	assert.equal(sent.length + replies.length, 0);
});

test('a bot reacting is ignored', async () => {
	await new MessageReactionAddEvent().execute(
		client,
		reactionTo('🇫🇷'),
		{ partial: false, bot: true } as never,
		{} as never,
	);

	assert.equal(sent.length + replies.length, 0);
});

test('closed DMs fall back to a reply that pings only the reactor and deletes itself', async () => {
	dmsOpen = false;

	await react('🇫🇷');

	assert.equal(replies.length, 1);
	assert.deepEqual(replies[0]?.allowedMentions, { users: ['u1'], repliedUser: false });
	assert.equal(deleted, 0);

	mock.timers.tick(FLAG_TRANSLATION_FALLBACK_TTL_MS);
	await Promise.resolve();
	assert.equal(deleted, 1);
});

test('a flag the instance cannot translate into gets a notice instead of a translation', async () => {
	await react('🇩🇪');

	assert.equal(sent.length, 1);
	assert.match(sent[0]?.content ?? '', /translation\.unsupported_language.*"lang":"DE"/);
	assert.equal(sent[0]?.embeds, undefined);
});

test('a message sent before the bot started is fetched first', async () => {
	let fetched = 0;

	await react('🇫🇷', {
		partial: true,
		fetch: async () => {
			fetched++;
			return fakeMessage();
		},
	});

	assert.equal(fetched, 1);
	assert.equal(sent.length, 1);
});

test('messages outside a guild and messages with no text are ignored', async () => {
	await react('🇫🇷', { guildId: null });
	await react('🇫🇷', { content: '<@1> 🎉' });

	assert.equal(sent.length + replies.length, 0);
});
