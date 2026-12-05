import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ComponentType, MessageFlags, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import type { ChatInputCommandInteraction, InteractionEditReplyOptions, StringSelectMenuInteraction } from 'discord.js';
import SetupCommand from '../../../src/commands/setup/SetupCommand.js';
import type { ShiveronClient } from '../../../src/core/ShiveronClient.js';
import { ACTIVITY_LOG_CHANNEL_SETTINGS, type ActivityLogCategory } from '../../../src/utils/constants.js';
import { echoTranslator, silentLogger } from '../../helpers.js';

const permissions = new PermissionsBitField(PermissionFlagsBits.Administrator);
const user = { id: 'staff' };

async function configure(
	destinationId: string | null,
	categories: ActivityLogCategory[],
	invalidCategory?: ActivityLogCategory,
) {
	const guild = {
		id: 'guild',
		createdAt: new Date(0),
		fetchOwner: async () => user,
		channels: { cache: new Map([['log', { id: 'log' }]]) },
	};
	const updates: unknown[] = [];
	const replies: InteractionEditReplyOptions[] = [];
	const mainReplies: InteractionEditReplyOptions[] = [];
	const deferrals: unknown[] = [];
	const settings = { messageLogChannelId: 'old', lang: 'en' };
	const client = {
		logger: silentLogger,
		guildSettingsService: {
			createOrGetGuildSettings: async () => settings,
			updateGuildSettings: async (update: object) => {
				updates.push(update);
				return settings;
			},
		},
		levelingService: { getRewards: async () => [] },
		getUserTranslator: async () => echoTranslator,
		activityLogService: {
			canSendTo: (_channel: unknown, category: ActivityLogCategory) => category !== invalidCategory,
		},
	} as unknown as ShiveronClient;
	let collect: ((interaction: StringSelectMenuInteraction<'cached'>) => Promise<void>) | undefined;
	const collector = {
		on: (event: string, callback: typeof collect) => {
			if (event === 'collect') collect = callback;
		},
		stop: () => undefined,
	};
	const main = {
		inCachedGuild: () => true,
		guildId: guild.id,
		guild,
		member: user,
		deferReply: async () => undefined,
		editReply: async (reply: InteractionEditReplyOptions) => {
			mainReplies.push(reply);
			return { createMessageComponentCollector: () => collector };
		},
	} as unknown as ChatInputCommandInteraction;
	await new SetupCommand().execute(client, main, echoTranslator);
	assert.ok(collect);

	const actions = [
		{ customId: 'activity_log_category', values: categories },
		destinationId
			? { customId: 'activity_log_destination', values: [destinationId] }
			: { customId: 'activity_log_disable' },
	];
	const panel = {
		awaitMessageComponent: async ({ filter }: { filter: (component: unknown) => boolean }) => {
			const component = {
				...actions.shift(),
				user,
				memberPermissions: permissions,
				deferUpdate: async () => undefined,
				isChannelSelectMenu: () => Boolean(destinationId),
			};
			assert.ok(filter(component));
			assert.ok(!filter({ ...component, user: { id: 'outsider' } }));
			return component;
		},
	};
	await collect({
		inCachedGuild: () => true,
		user,
		guildId: guild.id,
		guild,
		values: ['activity_logs'],
		memberPermissions: permissions,
		deferReply: async (options: unknown) => {
			deferrals.push(options);
		},
		editReply: async (reply: InteractionEditReplyOptions) => {
			replies.push(reply);
			return panel;
		},
	} as unknown as StringSelectMenuInteraction<'cached'>);

	return { updates, replies, deferrals, mainReplies };
}

test('the main setup panel displays configured and disabled activity log destinations', async () => {
	const { mainReplies } = await configure('log', ['messages']);
	const embed = mainReplies[0]?.embeds?.[0];
	assert.ok(embed && 'toJSON' in embed);
	const field = embed.toJSON().fields?.find(({ name }) => name === 'activity_log.setup.title');
	assert.ok(field);
	assert.match(field.value, /activity_log.category.messages","destination":"<#old>"/);
	assert.match(field.value, /activity_log.category.voice","destination":"activity_log.setup.disabled"/);
	assert.equal(field.value.split('\n').length, Object.keys(ACTIVITY_LOG_CHANNEL_SETTINGS).length);
});

test('the setup panel can save every activity route to one channel in one update', async () => {
	const categories = Object.keys(ACTIVITY_LOG_CHANNEL_SETTINGS) as ActivityLogCategory[];
	const enabled = await configure('log', categories);
	assert.deepEqual(enabled.deferrals, [{ flags: MessageFlags.Ephemeral }]);
	assert.deepEqual(enabled.updates, [
		{
			guildId: 'guild',
			...Object.fromEntries(Object.values(ACTIVITY_LOG_CHANNEL_SETTINGS).map((key) => [key, 'log'])),
		},
	]);
	const row = enabled.replies[0]?.components?.[0];
	assert.ok(row && 'toJSON' in row);
	const actionRow = row.toJSON();
	assert.equal(actionRow.type, ComponentType.ActionRow);
	const menu = actionRow.components[0];
	assert.ok(menu && 'max_values' in menu);
	assert.equal(menu.max_values, categories.length);
});

test('turning off activity logs clears only the selected routes', async () => {
	const disabled = await configure(null, ['messages', 'voice']);
	assert.deepEqual(disabled.updates, [{ guildId: 'guild', messageLogChannelId: null, voiceLogChannelId: null }]);
});

test('an unsuitable message log destination prevents the entire update', async () => {
	const result = await configure('log', ['messages', 'voice'], 'messages');
	assert.deepEqual(result.updates, []);
	assert.deepEqual(result.replies.at(-1), { content: 'activity_log.setup.invalid_message_channel', components: [] });
});

interface LevelingSetupOptions {
	action: string;
	levelText?: string;
	rewards?: { guildId: string; level: number; roleId: string }[];
	roleAboveBot?: boolean;
}

/** Drives the leveling branch of the setup panel with one action and the component interactions it asks for. */
async function setupLeveling({ action, levelText = '7', rewards = [], roleAboveBot = false }: LevelingSetupOptions) {
	const role = {
		id: 'reward-role',
		managed: false,
		comparePositionTo: () => (roleAboveBot ? 1 : -1),
		toString: () => '<@&reward-role>',
	};
	const guild = {
		id: 'guild',
		createdAt: new Date(0),
		fetchOwner: async () => user,
		channels: { cache: new Map() },
		roles: { cache: new Map([[role.id, role]]) },
		members: { me: { roles: { highest: {} } } },
	};
	const updates: unknown[] = [];
	const storedRewards: unknown[][] = [];
	const removedRewards: unknown[][] = [];
	const replies: InteractionEditReplyOptions[] = [];
	const settings = {
		levelingEnabled: false,
		levelRewardsStack: false,
		levelUpMode: 'active',
		levelUpChannelId: null,
		lang: 'en',
	};
	const client = {
		logger: silentLogger,
		guildSettingsService: {
			createOrGetGuildSettings: async () => settings,
			updateGuildSettings: async (update: object) => {
				updates.push(update);
				return { ...settings, ...update };
			},
		},
		levelingService: {
			getRewards: async () => rewards,
			setReward: async (...args: unknown[]) => void storedRewards.push(args),
			removeReward: async (...args: unknown[]) => {
				removedRewards.push(args);
				return true;
			},
		},
		getUserTranslator: async () => echoTranslator,
		activityLogService: { canSendTo: () => true },
	} as unknown as ShiveronClient;
	let collect: ((interaction: StringSelectMenuInteraction<'cached'>) => Promise<void>) | undefined;
	const collector = {
		on: (event: string, callback: typeof collect) => {
			if (event === 'collect') collect = callback;
		},
		stop: () => undefined,
	};
	await new SetupCommand().execute(
		client,
		{
			inCachedGuild: () => true,
			guildId: guild.id,
			guild,
			member: user,
			deferReply: async () => undefined,
			editReply: async () => ({ createMessageComponentCollector: () => collector }),
		} as unknown as ChatInputCommandInteraction,
		echoTranslator,
	);
	assert.ok(collect);

	const component = (extra: object) => ({
		user,
		memberPermissions: permissions,
		deferUpdate: async () => undefined,
		...extra,
	});
	const modal = component({
		customId: 'leveling_reward_level',
		fields: { getTextInputValue: () => levelText },
	});
	const roleChoice = component({
		customId: 'leveling_reward_role',
		values: [role.id],
		showModal: async () => undefined,
		awaitModalSubmit: async ({ filter }: { filter: (submission: unknown) => boolean }) => {
			assert.ok(filter(modal));
			assert.ok(!filter({ ...modal, user: { id: 'outsider' } }));
			return modal;
		},
	});
	const rewardMenuChoice = component({ customId: 'leveling_reward_remove', values: ['5'] });
	const actionChoice = component({ customId: 'leveling_action', values: [action], update: async () => undefined });
	const followUps = action === 'add_reward' ? [roleChoice] : action === 'remove_reward' ? [rewardMenuChoice] : [];
	const queue = [actionChoice, ...followUps];
	const panel = {
		awaitMessageComponent: async ({ filter }: { filter: (component: unknown) => boolean }) => {
			const choice = queue.shift();
			assert.ok(choice);
			assert.ok(filter(choice));
			assert.ok(!filter({ ...choice, user: { id: 'outsider' } }));
			return choice;
		},
	};
	await collect({
		inCachedGuild: () => true,
		user,
		guildId: guild.id,
		guild,
		values: ['leveling'],
		memberPermissions: permissions,
		deferReply: async () => undefined,
		fetchReply: async () => panel,
		editReply: async (reply: InteractionEditReplyOptions) => {
			replies.push(reply);
			return panel;
		},
	} as unknown as StringSelectMenuInteraction<'cached'>);
	return { updates, storedRewards, removedRewards, replies };
}

test('the main setup panel summarises leveling and offers it in the menu', async () => {
	const { replies } = await setupLeveling({ action: 'toggle' });
	assert.match(String(replies[0]?.content), /leveling\.setup\.status/);
});

test('the leveling panel switches leveling on and off', async () => {
	const { updates } = await setupLeveling({ action: 'toggle' });
	assert.deepEqual(updates, [{ guildId: 'guild', levelingEnabled: true }]);
});

test('the leveling panel switches between stacking and replacing rewards', async () => {
	const { updates } = await setupLeveling({ action: 'stacking' });
	assert.deepEqual(updates, [{ guildId: 'guild', levelRewardsStack: true }]);
});

test('a reward is stored from a role and a level typed in the modal', async () => {
	const { storedRewards, replies } = await setupLeveling({ action: 'add_reward' });
	assert.deepEqual(storedRewards, [['guild', 7, 'reward-role']]);
	assert.match(String(replies.at(-1)?.content), /leveling\.setup\.reward_saved/);
});

test('a level that is not a positive whole number within the column range is refused', async () => {
	for (const levelText of ['0', '2147483648', '3.5', 'abc', '']) {
		const { storedRewards, replies } = await setupLeveling({ action: 'add_reward', levelText });
		assert.deepEqual(storedRewards, [], levelText);
		assert.match(String(replies.at(-1)?.content), /leveling\.setup\.invalid_level/);
	}
});

test('a reward can be set at any level, not only the first hundred', async () => {
	const { storedRewards } = await setupLeveling({ action: 'add_reward', levelText: '250' });
	assert.deepEqual(storedRewards, [['guild', 250, 'reward-role']]);
});

test('a role the bot cannot assign is refused', async () => {
	const { storedRewards, replies } = await setupLeveling({ action: 'add_reward', roleAboveBot: true });
	assert.deepEqual(storedRewards, []);
	assert.match(String(replies.at(-1)?.content), /leveling\.setup\.role_too_high/);
});

test('a reward is removed by the level picked in the menu', async () => {
	const { removedRewards } = await setupLeveling({
		action: 'remove_reward',
		rewards: [{ guildId: 'guild', level: 5, roleId: 'reward-role' }],
	});
	assert.deepEqual(removedRewards, [['guild', 5]]);
});
