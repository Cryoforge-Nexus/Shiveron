import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChannelType, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import type { Guild, MessageCreateOptions } from 'discord.js';
import type { I18N } from '../../src/core/I18N.js';
import { ActivityLogService } from '../../src/services/ActivityLogService.js';
import type { GuildSettingsService } from '../../src/services/GuildSettingsService.js';
import { echoTranslator, silentLogger } from '../helpers.js';

function fixture() {
	const settings = {
		lang: 'fr',
		messageLogChannelId: 'messages',
		voiceLogChannelId: 'voice',
		moderationLogChannelId: 'messages',
	};
	const everyone = { id: 'everyone' };
	const bot = { id: 'bot' };
	const sent: MessageCreateOptions[] = [];
	const warnings: string[] = [];
	const botPermissions = new PermissionsBitField([
		PermissionFlagsBits.ViewChannel,
		PermissionFlagsBits.SendMessages,
		PermissionFlagsBits.EmbedLinks,
	]);
	const everyonePermissions = new PermissionsBitField();
	const guildStub = {
		id: 'guild',
		name: 'Test Server',
		roles: { everyone },
		members: { me: bot },
		channels: { cache: new Map() },
	};
	const channel = {
		type: ChannelType.GuildText,
		guild: guildStub,
		permissionsFor: (entity: { id: string }) => (entity === bot ? botPermissions : everyonePermissions),
		send: async (payload: MessageCreateOptions) => {
			sent.push(payload);
		},
	};
	guildStub.channels.cache.set('messages', channel);
	const service = new ActivityLogService(
		{ getGuildSettingsById: async () => settings } as unknown as GuildSettingsService,
		{
			getTranslator: (locale: string) => {
				assert.equal(locale, settings.lang);
				return echoTranslator;
			},
		} as unknown as I18N,
		{
			debug: silentLogger.debug,
			warn: (message: string) => {
				warnings.push(message);
			},
		},
	);
	return {
		service,
		guild: guildStub as unknown as Guild,
		channel,
		sent,
		warnings,
		botPermissions,
		everyonePermissions,
	};
}

test('publishes an embed in the configured guild locale with mentions disabled', async () => {
	const { service, guild, sent } = fixture();
	const author = { displayName: 'Guild nickname', displayAvatarURL: () => 'https://example.com/avatar.png' };
	await service.publish(guild, 'messages', 'message_delete', () => '@everyone', {
		sourceChannelId: 'source',
		author,
	});
	assert.equal(sent.length, 1);
	assert.deepEqual(sent[0]?.allowedMentions, { parse: [] });
	const embed = sent[0]?.embeds?.[0];
	assert.ok(embed && 'toJSON' in embed);
	const payload = embed.toJSON();
	assert.equal(payload.title, '🗑️ activity_log.event.message_delete');
	assert.equal(payload.description, '@everyone');
	assert.deepEqual(payload.author, { name: author.displayName, icon_url: author.displayAvatarURL(), url: undefined });
	assert.equal(payload.footer?.text, 'Test Server');
	assert.ok(payload.timestamp && Number.isFinite(Date.parse(payload.timestamp)));
});

test('skips disabled routes, deleted destinations and messages from configured log channels', async () => {
	const { service, guild, sent } = fixture();
	const unexpected = () => assert.fail('Built a log entry without an eligible destination');
	await service.publish(guild, 'roles', 'role_delete', unexpected);
	await service.publish(guild, 'voice', 'voice_join', unexpected);
	await service.publish(guild, 'messages', 'message_delete', unexpected, { sourceChannelId: 'voice' });
	assert.equal(sent.length, 0);
});

test('rechecks the privacy and bot permissions of the message log destination on delivery', async () => {
	const { service, guild, sent, botPermissions, everyonePermissions } = fixture();
	everyonePermissions.add(PermissionFlagsBits.ViewChannel);
	await service.publish(guild, 'messages', 'message_delete', () => 'private text');
	everyonePermissions.remove(PermissionFlagsBits.ViewChannel);
	botPermissions.remove(PermissionFlagsBits.EmbedLinks);
	await service.publish(guild, 'messages', 'message_delete', () => 'private text');
	assert.equal(sent.length, 0);
});

test('a Discord failure does not expose the outbound body to the operational logger', async () => {
	const { service, guild, channel, warnings } = fixture();
	channel.send = async () => {
		throw new Error('Discord error with private text');
	};
	await service.publish(guild, 'messages', 'message_delete', () => 'private text');
	assert.equal(warnings.length, 1);
	assert.doesNotMatch(warnings.join(), /private text/);
});

test('severity colors differ and moderation reasons are included as fenced text', async () => {
	const { service, guild, sent } = fixture();
	const moderator = {
		id: 'moderator',
		displayName: 'Moderator',
		displayAvatarURL: () => 'https://example.com/avatar.png',
	};
	await service.publish(guild, 'messages', 'message_edit', () => 'edit');
	await service.moderation(guild, 'warn', moderator, 'member', '**a reason**');
	await service.moderation(guild, 'ban', moderator, 'member', null);
	const payloads = sent
		.flatMap((message) => message.embeds ?? [])
		.map((embed) => ('toJSON' in embed ? embed.toJSON() : embed));
	assert.equal(new Set(payloads.map((embed) => embed.color)).size, 3);
	assert.ok(payloads[1]?.description?.includes(JSON.stringify('```\n**a reason**\n```')));
});
