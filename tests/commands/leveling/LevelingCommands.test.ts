import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MessageFlags, type ChatInputCommandInteraction, type EmbedBuilder } from 'discord.js';
import LeaderboardCommand from '../../../src/commands/leveling/LeaderboardCommand.js';
import RankCommand from '../../../src/commands/leveling/RankCommand.js';
import type { ShiveronClient } from '../../../src/core/ShiveronClient.js';
import { LEVELING_LEADERBOARD_PAGE_SIZE } from '../../../src/utils/constants.js';
import { echoTranslator, silentLogger } from '../../helpers.js';

interface Invocation {
	enabled?: boolean;
	target?: { id: string; bot: boolean; username: string; displayAvatarURL: () => string } | null;
	type?: string;
	stats?: object;
	board?: { userId: string; chatXp: number; voiceXp: number }[];
}

const self = { id: 'me', bot: false, username: 'me', displayAvatarURL: () => 'https://cdn.example/avatar.png' };

function invoke({ enabled = true, target = null, type = 'chat', stats = {}, board = [] }: Invocation) {
	const replies: Record<string, unknown>[] = [];
	const client = {
		logger: silentLogger,
		guildSettingsService: { createOrGetGuildSettings: async () => ({ levelingEnabled: enabled }) },
		levelingService: {
			getMemberStats: async (_guildId: string, userId: string) => ({
				guildId: 'guild',
				userId,
				chatXp: 130,
				voiceXp: 0,
				voiceSeconds: 7260,
				rank: 4,
				...stats,
			}),
			getLeaderboard: async () => board,
		},
	} as unknown as ShiveronClient;
	const interaction = {
		inCachedGuild: () => true,
		guildId: 'guild',
		user: self,
		member: { displayName: 'Me' },
		options: {
			getUser: () => target,
			getMember: () => (target ? { displayName: 'Them' } : null),
			getString: () => type,
		},
		reply: async (reply: Record<string, unknown>) => void replies.push(reply),
		deferReply: async () => undefined,
		editReply: async (reply: Record<string, unknown>) => {
			replies.push(reply);
			return { createMessageComponentCollector: () => ({ on: () => undefined }) };
		},
	} as unknown as ChatInputCommandInteraction;
	return { client, interaction, replies };
}

test('rank and leaderboard tell members when leveling is off', async () => {
	for (const command of [new RankCommand(), new LeaderboardCommand()]) {
		const { client, interaction, replies } = invoke({ enabled: false });
		await command.execute(client, interaction, echoTranslator);
		assert.deepEqual(replies, [{ content: 'leveling.disabled', flags: MessageFlags.Ephemeral }]);
	}
});

test('rank shows the shared level, both XP sources and the derived hours', async () => {
	const { client, interaction, replies } = invoke({});
	await new RankCommand().execute(client, interaction, echoTranslator);
	const embed = (replies[0]?.['embeds'] as EmbedBuilder[])[0]?.toJSON();
	assert.ok(embed);
	assert.match(embed.description ?? '', /"level":1,"rank":4/);
	assert.match(embed.description ?? '', /"current":30,"required":155/);
	const [chat, voice, total] = embed.fields ?? [];
	assert.match(chat?.value ?? '', /"xp":130,"time":"leveling.duration {\\"hours\\":0,\\"minutes\\":7}"/);
	assert.match(voice?.value ?? '', /hours\\":2,\\"minutes\\":1/);
	assert.match(total?.value ?? '', /"xp":130/);
	assert.equal(embed.author?.name, 'Me');
});

test('rank can look at another member but not at a bot', async () => {
	const other = { id: 'them', bot: false, username: 'them', displayAvatarURL: () => 'https://cdn.example/other.png' };
	const viewed = invoke({ target: other });
	await new RankCommand().execute(viewed.client, viewed.interaction, echoTranslator);
	const embed = (viewed.replies[0]?.['embeds'] as EmbedBuilder[])[0]?.toJSON();
	assert.equal(embed?.author?.name, 'Them');

	const bot = invoke({ target: { ...other, bot: true } });
	await new RankCommand().execute(bot.client, bot.interaction, echoTranslator);
	assert.deepEqual(bot.replies, [{ content: 'command.rank.bot', flags: MessageFlags.Ephemeral }]);
});

test('the leaderboard shows the first page of ranked members with their shared level', async () => {
	const board = Array.from({ length: 25 }, (_, index) => ({
		userId: `u${index}`,
		chatXp: 1000 - index,
		voiceXp: 0,
	}));
	const { client, interaction, replies } = invoke({ board });
	await new LeaderboardCommand().execute(client, interaction, echoTranslator);
	const embed = (replies[0]?.['embeds'] as EmbedBuilder[])[0]?.toJSON();
	assert.equal(embed?.title, 'command.leaderboard.title.chat');
	assert.equal(embed?.description?.split('\n').length, LEVELING_LEADERBOARD_PAGE_SIZE);
	assert.match(embed?.description ?? '', /"position":1,"user":"<@u0>","level":\d+,"xp":1000/);
});

test('an empty leaderboard says so', async () => {
	const { client, interaction, replies } = invoke({ board: [] });
	await new LeaderboardCommand().execute(client, interaction, echoTranslator);
	assert.deepEqual(replies, [{ content: 'command.leaderboard.empty' }]);
});
