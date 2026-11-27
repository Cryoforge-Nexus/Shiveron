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
