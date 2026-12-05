import { ChannelType, Guild, GuildChannelManager, VoiceChannel, VoiceState } from 'discord.js';
import { ShiveronClient } from '../../core/ShiveronClient.js';
import type { GuildSettings } from '../../models/GuildSettings.js';
import { createChannelControlMessage } from './controlMessage.js';
import { buildUserVoicePermissions } from './permissions.js';
import { attachControlCollector, createAutoMessageDeletion } from './controls.js';

/**
 * Handles a member joining a voice channel. Creates a new temp channel if they joined the trigger channel, or adds them to the successor list if they joined an existing temp channel.
 * @param client - The bot client instance.
 * @param newState - The member's new voice state (channel they joined).
 * @param guildSettings - The guild settings, used to identify the temp channel trigger.
 */
export async function handleVoiceChannelJoin(
	client: ShiveronClient,
	newState: VoiceState,
	guildSettings: GuildSettings,
): Promise<void> {
	if (!newState.member || !newState.channelId) {
		return;
	}

	if (newState.channelId == guildSettings.tempChannelId) {
		try {
			const newChannelId = await createTempChannel(client, newState, guildSettings.lang);
			client.logger.debug(
				`Created a new temporary voice channel ${newChannelId} in guild ${newState.guild.id} for user ${newState.member.id}`,
			);
		} catch (error) {
			client.logger.error('An error occured while creating a new temporary voice channel');
			throw error;
		}

		return;
	}

	const tempVoice = await client.voiceService.findTempVoiceInGuild(newState.guild.id, newState.channelId);

	if (tempVoice && newState.member.id != tempVoice.ownerId) {
		tempVoice.successorIds.push(newState.member.id);
		client.voiceService.updateTempVoice({
			guildId: tempVoice.guildId,
			ownerId: tempVoice.ownerId,
			successorIds: tempVoice.successorIds,
		});
		client.logger.debug(
			`Added user ${newState.member.id} to the successor list of channel ${newState.channelId} in guild ${newState.guild.id}`,
		);
	}
}

/**
 * Handles a member leaving a voice channel. Deletes the temp channel if empty, transfers ownership if the owner left while others remain, or removes the member from the successor list.
 * @param client - The bot client instance.
 * @param oldState - The member's old voice state (channel they left).
 * @param guildSettings - The guild settings for the guild of the channel that was left.
 */
export async function handleVoiceChannelLeave(
	client: ShiveronClient,
	oldState: VoiceState,
	guildSettings: GuildSettings,
): Promise<void> {
	const triggerChannelId = guildSettings.tempChannelId;
	if (!oldState.member || !(oldState.channel instanceof VoiceChannel) || !triggerChannelId) {
		return;
	}

	const tempVoice = await client.voiceService.getTempVoiceByChannelId(oldState.channel.id);
	if (!tempVoice) {
		return;
	}

	if (oldState.channel.members.size == 0) {
		try {
			const deleted = await oldState.channel.delete();
			await handleDeletedTempVoiceChannel(client, deleted.guild, deleted.id);
			client.logger.debug(`Deleted a temporary voice channel ${deleted.id} in guild ${deleted.guild.id}`);
		} catch (error) {
			client.logger.error('An error occured while deleting a temporary voice channel');
			throw error;
		}
		return;
	}
	if (oldState.member.id === tempVoice.ownerId) {
		if (!tempVoice.channelControlMessageId) {
			throw new Error('Temporary voice channel is missing its control message ID.');
		}
		try {
			const newOwnerId = await changeTempChannelOwner(
				client,
				oldState.guild,
				guildSettings.lang,
				tempVoice.ownerId,
				tempVoice.successorIds,
				triggerChannelId,
				oldState.channel,
				tempVoice.channelControlMessageId,
			);
			client.logger.debug(
				`Transferred ownership of a temporary voice channel ${oldState.channel.id} in guild ${oldState.guild.id} from ${tempVoice.ownerId} to ${newOwnerId}`,
			);
		} catch (error) {
			client.logger.error('An error occured while transfering ownership of a temporary voice channel');
			throw error;
		}
		return;
	}
	const index = tempVoice.successorIds.indexOf(oldState.member.id);
	if (index != -1) {
		tempVoice.successorIds.splice(index, 1);
		client.voiceService.updateTempVoice({
			guildId: tempVoice.guildId,
			ownerId: tempVoice.ownerId,
			successorIds: tempVoice.successorIds,
		});
		client.logger.debug(
			`Removed user ${oldState.member.id} from the successor list of channel ${oldState.channelId} in guild ${oldState.guild.id}`,
		);
	}
}

/**
 * Creates a new temporary voice channel for the joining member, applying their saved settings and ACL. Sends the channel control message and sets up the message deletion and control collectors.
 * @param client - The bot client instance.
 * @param newState - The member's new voice state, used to get the guild and member.
 * @param guildLocale - The server's fallback locale.
 * @returns The ID of the newly created voice channel.
 */
async function createTempChannel(client: ShiveronClient, newState: VoiceState, guildLocale: string): Promise<string> {
	const { member, channel } = newState;
	if (!member || !channel) {
		throw new Error('Temporary voice channel creation requires a member in a voice channel.');
	}
	const t = await client.getUserTranslator(member.id, guildLocale);
	const { tempVoice, voiceACL, created } = await client.voiceService.createOrGetTempVoice(newState.guild.id, member);

	const newChannel = await newState.guild.channels.create({
		name: tempVoice.channelName,
		parent: channel.parentId,
		type: ChannelType.GuildVoice,
		permissionOverwrites: buildUserVoicePermissions(
			member.id,
			newState.guild.roles.everyone.id,
			tempVoice,
			voiceACL,
		),
	});

	void client.activityLogService.publish(
		newState.guild,
		'voice',
		'temp_voice_create',
		(translate) => translate('activity_log.detail.temp_voice', { user: member.id, channel: newChannel.id }),
		{ author: member },
	);

	newState.channel?.permissionOverwrites.create(member, {
		Connect: false,
	});

	newState.setChannel(newChannel);

	const { menuText, menuEmbed, menuRow } = createChannelControlMessage(
		t,
		member,
		newState.guild,
		created,
		tempVoice,
		voiceACL,
		newChannel,
	);

	const channelControlMessage = await newChannel.send({
		content: menuText,
		embeds: [menuEmbed],
		components: [menuRow],
	});

	client.voiceService.updateTempVoice({
		guildId: newState.guild.id,
		ownerId: member.id,
		channelId: newChannel.id,
		channelControlMessageId: channelControlMessage.id,
	});

	createAutoMessageDeletion(client, newChannel, channelControlMessage.id, tempVoice.messagesToKeep);
	attachControlCollector(client, t, channelControlMessage, member, newChannel);

	return newChannel.id;
}

/**
 * Clears the deleted temporary channel's state and publishes a single lifecycle record.
 * @param client - Bot client providing settings, voice records and activity log delivery.
 * @param guild - Guild where the channel was deleted.
 * @param channelId - Deleted voice channel ID.
 */
export async function handleDeletedTempVoiceChannel(
	client: ShiveronClient,
	guild: Guild,
	channelId: string,
): Promise<void> {
	const ownerId = await client.voiceService.clearDeletedTempChannel(guild.id, channelId);
	if (!ownerId) return;

	void client.activityLogService.publish(
		guild,
		'voice',
		'temp_voice_delete',
		(t) => t('activity_log.detail.temp_voice', { user: ownerId, channel: channelId }),
		{ author: guild.members.cache.get(ownerId) ?? null },
	);

	const settings = await client.guildSettingsService.getGuildSettingsById(guild.id);
	const triggerChannel = settings?.tempChannelId ? guild.channels.cache.get(settings.tempChannelId) : null;
	if (triggerChannel instanceof VoiceChannel) {
		await triggerChannel.permissionOverwrites.delete(ownerId);
	}
}

/**
 * Transfers ownership of a temp channel to the next person in the successor list (or the first member in the channel). Applies the new owner's saved settings, updates the control message, and sets up fresh collectors.
 * @param client - The bot client instance.
 * @param guild - The guild the channel belongs to.
 * @param guildLocale - The server's fallback locale.
 * @param oldOwnerId - The Discord user ID of the departing owner.
 * @param successorIds - The ordered list of successor user IDs; first entry becomes the new owner.
 * @param triggerChannelId - The ID of the trigger channel, used to update the new owner's Connect override.
 * @param channel - The live VoiceChannel instance being transferred.
 * @param channelControlMessageId - The ID of the pinned control message to update.
 * @returns The Discord user ID of the new owner.
 */
async function changeTempChannelOwner(
	client: ShiveronClient,
	guild: Guild,
	guildLocale: string,
	oldOwnerId: string,
	successorIds: string[],
	triggerChannelId: string,
	channel: VoiceChannel,
	channelControlMessageId: string,
): Promise<string> {
	const successorId = successorIds[0];
	const newOwner = successorId ? await guild.members.fetch(successorId) : channel.members.first();
	if (!newOwner) {
		throw new Error('Temporary voice channel ownership transfer requires a successor.');
	}
	const newOwnerId = newOwner.id;
	await cleanupTempChannel(client, guild.id, oldOwnerId, guild.channels, triggerChannelId);

	const t = await client.getUserTranslator(newOwnerId, guildLocale);
	const { tempVoice, voiceACL, created } = await client.voiceService.createOrGetTempVoice(guild.id, newOwner);

	channel.setName(tempVoice.channelName).catch(() => {
		client.logger.warn("Couldn't change the name of a voice channel");
	});
	await channel.permissionOverwrites.set(
		buildUserVoicePermissions(newOwnerId, guild.roles.everyone.id, tempVoice, voiceACL),
	);

	const triggerChannel = await guild.channels.fetch(triggerChannelId);

	if (triggerChannel instanceof VoiceChannel) {
		triggerChannel.permissionOverwrites.create(newOwner, {
			Connect: false,
		});
	}

	const { menuText, menuEmbed, menuRow } = createChannelControlMessage(
		t,
		newOwner,
		guild,
		created,
		tempVoice,
		voiceACL,
		channel,
	);

	const channelControlMessage = await channel.messages.fetch(channelControlMessageId);

	channelControlMessage.edit({
		content: menuText,
		embeds: [menuEmbed],
		components: [menuRow],
	});

	client.voiceService.updateTempVoice({
		guildId: guild.id,
		ownerId: newOwnerId,
		channelId: channel.id,
		channelControlMessageId: channelControlMessageId,
		successorIds: successorIds.slice(1),
	});

	createAutoMessageDeletion(client, channel, channelControlMessage.id, tempVoice.messagesToKeep);
	attachControlCollector(client, t, channelControlMessage, newOwner, channel);

	channel.send({ content: t('temp_voice.owner_change', { user: newOwner }) });

	void client.activityLogService.publish(
		guild,
		'voice',
		'temp_voice_transfer',
		(translate) =>
			translate('activity_log.detail.temp_voice_transfer', {
				from: oldOwnerId,
				to: newOwnerId,
				channel: channel.id,
			}),
		{ author: newOwner },
	);
	return newOwnerId;
}

/**
 * Resets the database state for a temp channel (clears channelId, successor list, etc.) and removes the owner's Connect deny override from the trigger channel.
 * @param client - The bot client instance.
 * @param guildId - The Discord guild ID.
 * @param ownerId - The Discord user ID of the channel owner whose state should be cleared.
 * @param channels - The guild's channel manager, used to fetch and modify the trigger channel.
 * @param triggerChannelId - The ID of the trigger channel, used to remove the owner's permission override.
 */
async function cleanupTempChannel(
	client: ShiveronClient,
	guildId: string,
	ownerId: string,
	channels: GuildChannelManager,
	triggerChannelId: string,
): Promise<void> {
	await client.voiceService.updateTempVoice({
		guildId,
		ownerId,
		channelId: null,
		channelControlMessageId: null,
		successorIds: [],
	});

	const triggerChannel = await channels.fetch(triggerChannelId);

	if (triggerChannel instanceof VoiceChannel) {
		triggerChannel.permissionOverwrites.delete(ownerId);
	}
}
