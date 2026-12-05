import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Guild, GuildMember, Message } from 'discord.js';
import type { I18N } from '../../src/core/I18N.js';
import type { GuildSettings } from '../../src/models/GuildSettings.js';
import type { LevelRewardRow } from '../../src/models/LevelReward.js';
import type { GuildSettingsService } from '../../src/services/GuildSettingsService.js';
import { LevelingService } from '../../src/services/LevelingService.js';
import {
	LEVELING_CHAT_COOLDOWN_MS,
	LEVELING_CHAT_XP_MAX,
	LEVELING_CHAT_XP_MIN,
	LEVELING_CHAT_VERIFY_INTERVAL_MS,
	LEVELING_CONVERSATION_WINDOW_MS,
	LEVELING_VOICE_MUTED_XP_PER_TICK,
	LEVELING_VOICE_XP_PER_TICK,
} from '../../src/utils/constants.js';
import { echoTranslator, silentLogger } from '../helpers.js';

interface Xp {
	chatXp: number;
	voiceXp: number;
}

let totals: Map<string, Xp>;
let writes: { ids: string[]; chat: number[]; voice: number[]; seconds: number[] }[];
let rewards: LevelRewardRow[];
let settings: Partial<GuildSettings>;
let sent: { channel: string; content: string; allowedMentions: unknown }[];
let roleChanges: { added: string[]; removed: string[] };
let roleLimit: number;
let published: unknown[][];
let service: LevelingService;
let verifyCalls: string[];
let detection: { reliable: boolean } | null;
let confidence: number | null | Error;

/** A LibreTranslate stub: the local detector's answer and the instance's confidence are set per test. */
const translate = {
	detect: () => detection,
	detectConfidence: async (text: string) => {
		verifyCalls.push(text);
		if (confidence instanceof Error) throw confidence;
		return confidence;
	},
} as never;

/** An ordinary message long enough to earn its full gain. */
const SENTENCE =
	'I think the new release fixed most of the crashes we saw last week, but the voice channels still lag a bit when more than five people join at once.';

beforeEach(() => {
	totals = new Map();
	writes = [];
	rewards = [];
	settings = {
		levelingEnabled: true,
		levelUpMode: 'active',
		levelUpChannelId: null,
		levelRewardsStack: false,
		lang: 'en',
	};
	sent = [];
	published = [];
	verifyCalls = [];
	detection = { reliable: true };
	confidence = 90;
	roleChanges = { added: [], removed: [] };
	roleLimit = 100;
	// A fresh service per test, because chat cooldowns live in the instance.
	service = new LevelingService(
		pool as never,
		{
			createOrGetGuildSettings: async () => settings,
			getGuildSettingsById: async () => settings,
		} as unknown as GuildSettingsService,
		{ getTranslator: () => echoTranslator } as unknown as I18N,
		{ publish: async (...args: unknown[]) => void published.push(args) },
		translate,
		silentLogger,
	);
});

/** A pool that applies the increments of the one write query the service issues and serves the reward list. */
const pool = {
	query: async (sql: string, params: unknown[]) => {
		if (sql.includes('INSERT INTO "memberLevel"')) {
			const [, ids, chat, voice, seconds] = params as [string, string[], number[], number[], number[]];
			writes.push({ ids, chat, voice, seconds });
			return {
				rows: ids.map((userId, index) => {
					const current = totals.get(userId) ?? { chatXp: 0, voiceXp: 0 };
					const next = {
						chatXp: current.chatXp + (chat[index] ?? 0),
						voiceXp: current.voiceXp + (voice[index] ?? 0),
					};
					totals.set(userId, next);
					return { userId, ...next };
				}),
			};
		}
		if (sql.includes('FROM "levelReward"')) return { rows: rewards };
		throw new Error(`Unexpected query: ${sql}`);
	},
};

/** A role whose position is its number; the bot's highest role sits at `roleLimit`. */
function guild(heldRoleIds: string[] = [], voice: Record<string, unknown>[] = []): Guild {
	const member = {
		id: 'u1',
		user: { bot: false },
		roles: {
			cache: new Map(heldRoleIds.map((id) => [id, {}])),
			add: async (ids: string[]) => void roleChanges.added.push(...ids),
			remove: async (ids: string[]) => void roleChanges.removed.push(...ids),
		},
	};
	const roles = new Map(
		['five', 'ten', 'managed', 'high'].map((id) => [
			id,
			{
				id,
				managed: id === 'managed',
				comparePositionTo: () => (id === 'high' ? 1 : -1),
			},
		]),
	);
	const announce = {
		id: 'announce',
		isSendable: () => true,
		permissionsFor: () => ({ has: () => true }),
		send: async (options: { content: string; allowedMentions: unknown }) =>
			void sent.push({ channel: 'announce', ...options }),
	};
	const target = {
		id: 'g1',
		afkChannelId: 'afk',
		members: {
			cache: new Map([['u1', member]]),
			fetch: async () => null,
			me: { permissions: { has: () => roleLimit > 0 }, roles: { highest: {} } },
		},
		roles: { cache: roles },
		channels: { cache: new Map([['announce', announce]]) },
		voiceStates: { cache: new Map(voice.map((state, index) => [String(index), state])) },
	} as unknown as Guild;
	Object.assign(member, { guild: target });
	return target;
}

function message(channelSends = sent, overrides: Record<string, unknown> = {}, target = guild()): Message {
	return {
		id: 'm1',
		guildId: 'g1',
		guild: target,
		channelId: 'chat',
		content: SENTENCE,
		author: { id: 'u1', bot: false },
		webhookId: null,
		system: false,
		inGuild: () => true,
		channel: {
			id: 'chat',
			isSendable: () => true,
			permissionsFor: () => ({ has: () => true }),
			send: async (options: { content: string; allowedMentions: unknown }) =>
				void channelSends.push({ channel: 'chat', ...options }),
		},
		...overrides,
	} as unknown as Message;
}

test('a chat message earns between the minimum and maximum XP', async () => {
	await service.awardMessageXp(message(sent, { guildId: 'range', author: { id: 'range', bot: false } }));
	const gained = totals.get('range')?.chatXp ?? 0;
	assert.ok(gained >= LEVELING_CHAT_XP_MIN && gained <= LEVELING_CHAT_XP_MAX);
	assert.equal(totals.get('range')?.voiceXp, 0);
});

test('messages inside the cooldown are not paid, and the next window is', async (t) => {
	t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
	const from = (content: string) => message(sent, { author: { id: 'cool', bot: false }, content });
	await service.awardMessageXp(from('The first message is about the weather in Poitiers today.'));
	await service.awardMessageXp(from('A second and quite different message about my homework.'));
	assert.equal(writes.length, 1);

	t.mock.timers.tick(LEVELING_CHAT_COOLDOWN_MS);
	await service.awardMessageXp(from('Finally a third one, this time about dinner plans tonight.'));
	assert.equal(writes.length, 2);
});

test('nothing is earned while leveling is off, or by bots, webhooks and system messages', async () => {
	settings.levelingEnabled = false;
	await service.awardMessageXp(message(sent, { author: { id: 'off', bot: false } }));
	settings.levelingEnabled = true;
	await service.awardMessageXp(message(sent, { author: { id: 'bot', bot: true } }));
	await service.awardMessageXp(message(sent, { author: { id: 'hook', bot: false }, webhookId: 'w' }));
	await service.awardMessageXp(message(sent, { author: { id: 'sys', bot: false }, system: true }));
	await service.awardMessageXp(message(sent, { author: { id: 'dm', bot: false }, inGuild: () => false }));
	assert.equal(writes.length, 0);
});

test('a failing write is logged and never reaches the caller', async () => {
	const failing = new LevelingService(
		{ query: async () => Promise.reject(new Error('database down')) } as never,
		{ createOrGetGuildSettings: async () => settings } as unknown as GuildSettingsService,
		{ getTranslator: () => echoTranslator } as unknown as I18N,
		{ publish: async (...args: unknown[]) => void published.push(args) },
		translate,
		silentLogger,
	);
	await failing.awardMessageXp(message(sent, { author: { id: 'fail', bot: false } }));
});

test('crossing a level announces it in the channel where the member was active, without pinging', async () => {
	totals.set('u1', { chatXp: 95, voiceXp: 0 });
	await service.awardMessageXp(message());
	assert.equal(sent.length, 1);
	assert.equal(sent[0]?.channel, 'chat');
	assert.match(sent[0]?.content ?? '', /^leveling\.announce\.level_up .*"level":1/);
	assert.deepEqual(sent[0]?.allowedMentions, { parse: [] });
});

test('a level-up is recorded in the leveling activity log even when announcements are off', async () => {
	settings.levelUpMode = 'off';
	totals.set('u1', { chatXp: 95, voiceXp: 0 });
	await service.awardMessageXp(message());
	assert.equal(sent.length, 0);
	assert.equal(published.length, 1);
	assert.equal(published[0]?.[1], 'leveling');
	assert.equal(published[0]?.[2], 'level_up');
});

test('a level-up below the next level is not recorded', async () => {
	totals.set('quiet', { chatXp: 0, voiceXp: 0 });
	await service.awardMessageXp(message(sent, { author: { id: 'quiet', bot: false } }));
	assert.equal(published.length, 0);
});

test('a level-up inside a level is silent', async () => {
	totals.set('quiet', { chatXp: 0, voiceXp: 0 });
	await service.awardMessageXp(message(sent, { author: { id: 'quiet', bot: false } }));
	assert.equal(sent.length, 0);
});

test('announcements can go to a fixed channel or be turned off', async () => {
	settings.levelUpMode = 'channel';
	settings.levelUpChannelId = 'announce';
	totals.set('u1', { chatXp: 95, voiceXp: 0 });
	await service.awardMessageXp(message());
	assert.equal(sent[0]?.channel, 'announce');

	sent = [];
	settings.levelUpMode = 'off';
	totals.set('u1', { chatXp: 95, voiceXp: 0 });
	await service.awardMessageXp(message(sent, {}, guild()));
	assert.equal(sent.length, 0);
});

test('reaching a reward level grants the role and announces it', async () => {
	rewards = [{ guildId: 'g1', level: 1, roleId: 'five' }];
	totals.set('u1', { chatXp: 95, voiceXp: 0 });
	await service.awardMessageXp(message());
	assert.deepEqual(roleChanges, { added: ['five'], removed: [] });
	assert.match(sent[0]?.content ?? '', /^leveling\.announce\.reward .*<@&five>/);
});

test('replacing removes the previous reward role the member holds', async () => {
	rewards = [
		{ guildId: 'g1', level: 1, roleId: 'five' },
		{ guildId: 'g1', level: 0, roleId: 'ten' },
	];
	totals.set('u1', { chatXp: 95, voiceXp: 0 });
	const target = guild(['ten']);
	await service.awardMessageXp(message(sent, {}, target));
	assert.deepEqual(roleChanges, { added: ['five'], removed: ['ten'] });
});

test('roles the bot cannot assign are skipped but the level-up is still announced', async () => {
	rewards = [
		{ guildId: 'g1', level: 1, roleId: 'managed' },
		{ guildId: 'g1', level: 1, roleId: 'high' },
		{ guildId: 'g1', level: 1, roleId: 'deleted' },
	];
	totals.set('u1', { chatXp: 95, voiceXp: 0 });
	await service.awardMessageXp(message());
	assert.deepEqual(roleChanges, { added: [], removed: [] });
	assert.match(sent[0]?.content ?? '', /^leveling\.announce\.level_up/);
});

const voiceState = (id: string, channelId: string | null, flags: Record<string, unknown> = {}) => ({
	id,
	channelId,
	member: { user: { bot: false } },
	deaf: false,
	mute: false,
	...flags,
});

test('a voice tick pays eligible members once each and records the elapsed time', async () => {
	const target = guild(
		[],
		[
			voiceState('a', 'v1'),
			voiceState('b', 'v1', { mute: true }),
			voiceState('c', 'v1', { deaf: true }),
			voiceState('d', 'afk'),
			voiceState('e', 'afk'),
			voiceState('solo', 'v2'),
			voiceState('gone', null),
		],
	);
	await service.tickVoice([target]);
	assert.equal(writes.length, 1);
	assert.deepEqual(writes[0]?.ids, ['a', 'b']);
	assert.deepEqual(writes[0]?.voice, [LEVELING_VOICE_XP_PER_TICK, LEVELING_VOICE_MUTED_XP_PER_TICK]);
	assert.deepEqual(writes[0]?.chat, [0, 0]);
	assert.deepEqual(writes[0]?.seconds, [60, 60]);
});

test('a voice tick does nothing in a server with leveling off', async () => {
	settings.levelingEnabled = false;
	await service.tickVoice([guild([], [voiceState('a', 'v1'), voiceState('b', 'v1')])]);
	assert.equal(writes.length, 0);
});

test('a voice level-up is announced in the voice channel the member is in', async () => {
	const voiceChannel = {
		id: 'v1',
		isSendable: () => true,
		permissionsFor: () => ({ has: () => true }),
		send: async (options: { content: string; allowedMentions: unknown }) =>
			void sent.push({ channel: 'v1', ...options }),
	};
	const target = guild([], [voiceState('u1', 'v1'), voiceState('b', 'v1')]);
	(target.channels.cache as unknown as Map<string, unknown>).set('v1', voiceChannel);
	totals.set('u1', { chatXp: 0, voiceXp: 95 });
	await service.tickVoice([target]);
	assert.equal(sent.length, 1);
	assert.equal(sent[0]?.channel, 'v1');
});

test('restoring rewards re-grants the role a returning member earned', async () => {
	rewards = [{ guildId: 'g1', level: 1, roleId: 'five' }];
	const restoring = new LevelingService(
		{
			query: async (sql: string) => {
				if (sql.includes('FROM "levelReward"')) return { rows: rewards };
				if (sql.includes('FROM "memberLevel"')) return { rows: [{ chatXp: 500, voiceXp: 0, voiceSeconds: 0 }] };
				return { rows: [{ rank: 1 }] };
			},
		} as never,
		{ createOrGetGuildSettings: async () => settings } as unknown as GuildSettingsService,
		{ getTranslator: () => echoTranslator } as unknown as I18N,
		{ publish: async (...args: unknown[]) => void published.push(args) },
		translate,
		silentLogger,
	);
	const target = guild();
	const member = target.members.cache.get('u1') as GuildMember;
	await restoring.restoreRewards(member);
	assert.deepEqual(roleChanges.added, ['five']);
});

test('without Manage Roles no reward is granted but the level-up is announced', async () => {
	roleLimit = 0;
	rewards = [{ guildId: 'g1', level: 1, roleId: 'five' }];
	totals.set('u1', { chatXp: 95, voiceXp: 0 });
	await service.awardMessageXp(message());
	assert.deepEqual(roleChanges, { added: [], removed: [] });
	assert.match(sent[0]?.content ?? '', /^leveling\.announce\.level_up/);
});

test('replacing never removes the lower reward when the higher one cannot be granted', async () => {
	rewards = [
		{ guildId: 'g1', level: 0, roleId: 'five' },
		{ guildId: 'g1', level: 1, roleId: 'high' },
	];
	totals.set('u1', { chatXp: 95, voiceXp: 0 });
	await service.awardMessageXp(message(sent, {}, guild(['five'])));
	assert.deepEqual(roleChanges, { added: [], removed: [] });
});

const chat = (userId: string, content: string, channelId = 'chat') =>
	message(sent, { author: { id: userId, bot: false }, content, channelId });

test('short, empty and gibberish messages earn nothing and leave the cooldown free', async () => {
	for (const content of ['ok', '', 'lol', 'aaaaaaaaaaaaaaaa', 'qsdfqsdfqsdf wxcvbnwxcvbn']) {
		await service.awardMessageXp(chat('quality', content));
	}
	assert.equal(writes.length, 0);
	await service.awardMessageXp(chat('quality', SENTENCE));
	assert.equal(writes.length, 1);
});

test('repeating a message, even reformatted, is not paid after the cooldown', async (t) => {
	t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
	await service.awardMessageXp(chat('repeat', 'Does anyone want to play something tonight?'));
	t.mock.timers.tick(LEVELING_CHAT_COOLDOWN_MS);
	await service.awardMessageXp(chat('repeat', 'does anyone want to PLAY something tonight'));
	assert.equal(writes.length, 1);
	t.mock.timers.tick(LEVELING_CHAT_COOLDOWN_MS);
	await service.awardMessageXp(chat('repeat', 'A different thought entirely about the upcoming exams.'));
	assert.equal(writes.length, 2);
});

test('a longer message earns more than a short one', async (t) => {
	t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
	// Each short message sits alone in its channel, so only its length sets the gain, which stays below the minimum base XP.
	let short = 0;
	let long = 0;
	for (let i = 0; i < 30; i++) {
		totals.clear();
		await service.awardMessageXp(chat(`s${i}`, 'see you later folks', `short${i}`));
		short = Math.max(short, totals.get(`s${i}`)?.chatXp ?? 0);
		await service.awardMessageXp(chat(`l${i}`, SENTENCE));
		long = Math.max(long, totals.get(`l${i}`)?.chatXp ?? 0);
	}
	assert.ok(short < LEVELING_CHAT_XP_MIN, `short messages peaked at ${short}`);
	assert.ok(long >= LEVELING_CHAT_XP_MIN);
});

test('talking with others in the same channel earns a bonus, other channels do not count', async (t) => {
	t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
	await service.awardMessageXp(chat('a', SENTENCE));
	await service.awardMessageXp(
		chat('b', 'Honestly the lag only happens for me when the stream is running at the same time.'),
	);
	await service.awardMessageXp(
		chat('lonely', 'I am writing in another channel entirely, nobody here but me today.', 'other'),
	);
	let best = 0;
	for (let i = 0; i < 40; i++) {
		await service.awardMessageXp(
			chat(`c${i}`, `Message number ${i}: I also noticed the lag during the evening session yesterday.`),
		);
		best = Math.max(best, totals.get(`c${i}`)?.chatXp ?? 0);
	}
	assert.ok(best > LEVELING_CHAT_XP_MAX, `best gain ${best} never exceeded the plain maximum`);
	assert.ok((totals.get('lonely')?.chatXp ?? 0) <= LEVELING_CHAT_XP_MAX);

	t.mock.timers.tick(LEVELING_CONVERSATION_WINDOW_MS);
	await service.awardMessageXp(chat('late', 'Much later and the channel has been quiet for a good while now.'));
	assert.ok((totals.get('late')?.chatXp ?? 0) <= LEVELING_CHAT_XP_MAX);
});

test('an unclear long message is checked once, and gibberish confidence blocks the XP', async (t) => {
	t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
	detection = { reliable: false };
	confidence = 3;
	await service.awardMessageXp(chat('nonsense', SENTENCE));
	assert.equal(verifyCalls.length, 1);
	assert.equal(writes.length, 0);

	// Throttled: a second check inside the interval is skipped and the message passes.
	await service.awardMessageXp(
		chat('nonsense', 'Another long and perfectly readable message about tomorrow morning.'),
	);
	assert.equal(verifyCalls.length, 1);
	assert.equal(writes.length, 1);

	t.mock.timers.tick(LEVELING_CHAT_VERIFY_INTERVAL_MS + LEVELING_CHAT_COOLDOWN_MS);
	confidence = 85;
	await service.awardMessageXp(chat('nonsense', 'And one more readable message once the throttle has expired.'));
	assert.equal(verifyCalls.length, 2);
	assert.equal(writes.length, 2);
});

test('a reliable local detection or a failed check never blocks XP', async () => {
	await service.awardMessageXp(chat('reliable', SENTENCE));
	assert.equal(verifyCalls.length, 0);
	assert.equal(writes.length, 1);

	detection = null;
	confidence = new Error('LibreTranslate is down');
	await service.awardMessageXp(chat('down', SENTENCE));
	assert.equal(verifyCalls.length, 1);
	assert.equal(writes.length, 2);
});
