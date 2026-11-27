import { GuildMember, type PartialGuildMember, ChannelType } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import { ShiveronClient } from '../core/ShiveronClient.js';
import { interpolate } from '../utils/formatters.js';

/** Fires when a member leaves or is removed from a guild. Sends a configured leave message if one is set. */
export default class GuildMemberRemoveEvent extends BaseEvent<'guildMemberRemove'> {
	public readonly name = 'guildMemberRemove';
	public once = false;

	/**
	 * Sends an interpolated leave message to the configured leave channel, if configured for the guild.
	 * @param client - The bot client instance.
	 * @param member - The GuildMember (or PartialGuildMember) who left the server.
	 */
	public async execute(client: ShiveronClient, member: GuildMember | PartialGuildMember): Promise<void> {
		void client.activityLogService.publish(
			member.guild,
			'members',
			'member_leave',
			(t) => t('activity_log.detail.user', { user: member.id }),
			{ author: member },
		);
		try {
			const currentGuild = await client.guildSettingsService.createOrGetGuildSettings(member.guild.id);
			if (!currentGuild.banChannelId && !currentGuild.leaveChannelId) {
				return;
			}
			const isBanned = await member.guild.bans
				.fetch({ user: member.id, force: true })
				.then(() => true)
				.catch(() => false);

			const channelId = isBanned ? currentGuild.banChannelId : currentGuild.leaveChannelId;
			const message = isBanned ? currentGuild.banMessage : currentGuild.leaveMessage;
			if (!channelId || !message) {
				return;
			}
			const channel = await member.guild.channels.fetch(channelId);
			if (channel?.type !== ChannelType.GuildText) {
				return;
			}
			const vars = isBanned
				? { user: member, server: member.guild }
				: { user: member, server: member.guild, memberCount: member.guild.memberCount };
			await channel.send(interpolate(message, vars));
			client.logger.debug(
				`Processed ${isBanned ? 'ban' : 'departure'} message for ${member.id} in ${member.guild.id}`,
			);
		} catch (error) {
			client.logger.error(`Failed to process ${this.name} : ${error}`);
		}
	}
}
