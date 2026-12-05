import { PermissionFlagsBits, TextChannel } from 'discord.js';
import type { ClientEvents, GuildMember } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import { ShiveronClient } from '../core/ShiveronClient.js';
import { activityLogCodeBlock } from '../utils/discord/activityLogCodeBlock.js';
import { interpolate } from '../utils/formatters.js';

/** Fires when a guild member's properties are updated. Sends a configured boost message when a member starts boosting. */
export default class GuildMemberUpdateEvent extends BaseEvent<'guildMemberUpdate'> {
	public readonly name = 'guildMemberUpdate';
	public once = false;

	/**
	 * Records nickname, role, timeout and boost changes before processing the boost announcement.
	 * @param client - Bot client providing log delivery and guild settings.
	 * @param oldMember - Member snapshot before the update, possibly partial.
	 * @param newMember - Member snapshot after the update.
	 */
	public async execute(
		client: ShiveronClient,
		...[oldMember, newMember]: ClientEvents['guildMemberUpdate']
	): Promise<void> {
		if (!oldMember.partial) {
			this.logChanges(client, oldMember, newMember);
		}
		try {
			if (oldMember.premiumSince !== null || newMember.premiumSince === null) return;

			const guildSettings = await client.guildSettingsService.createOrGetGuildSettings(newMember.guild.id);

			if (guildSettings.boostChannelId && guildSettings.boostMessage) {
				const boostChannel = (await newMember.guild.channels.fetch(
					guildSettings.boostChannelId,
				)) as TextChannel;

				boostChannel.send(
					interpolate(guildSettings.boostMessage, {
						user: newMember,
						server: newMember.guild,
					}),
				);

				client.logger.debug(`Processed boost by ${newMember.id} in ${newMember.guild.id}`);
			}
		} catch (error) {
			client.logger.error(`Failed to process ${this.name} : ${error}`);
		}
	}

	/** Delivers nickname and boost changes, with snapshot fallback for timeouts and roles when audit access is unavailable. */
	private logChanges(client: ShiveronClient, oldMember: GuildMember, member: GuildMember): void {
		const { guild, id, nickname, premiumSinceTimestamp } = member;
		const author = { author: member };
		if (oldMember.nickname !== nickname) {
			void client.activityLogService.publish(
				guild,
				'members',
				'nickname_change',
				(t) =>
					[
						t('activity_log.detail.user', { user: id }),
						t('activity_log.detail.before', {
							value: oldMember.nickname
								? activityLogCodeBlock(oldMember.nickname)
								: t('activity_log.detail.none'),
						}),
						t('activity_log.detail.after', {
							value: nickname ? activityLogCodeBlock(nickname) : t('activity_log.detail.none'),
						}),
					].join('\n'),
				author,
			);
		}
		if (Boolean(oldMember.premiumSinceTimestamp) !== Boolean(premiumSinceTimestamp)) {
			void client.activityLogService.publish(
				guild,
				'members',
				'member_update',
				(t) =>
					[
						t('activity_log.detail.user', { user: id }),
						t(
							premiumSinceTimestamp
								? 'activity_log.detail.boost_started'
								: 'activity_log.detail.boost_ended',
						),
					].join('\n'),
				author,
			);
		}

		if (guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return;

		if (oldMember.communicationDisabledUntilTimestamp !== member.communicationDisabledUntilTimestamp) {
			void client.activityLogService.timeout(guild, id, member.communicationDisabledUntil, author);
		}
		const oldRoles = oldMember.roles.cache;
		const newRoles = member.roles.cache;
		const changes = [
			['member_roles_added', 'roles_added', newRoles.filter((role) => !oldRoles.has(role.id))],
			['member_roles_removed', 'roles_removed', oldRoles.filter((role) => !newRoles.has(role.id))],
		] as const;
		for (const [event, detail, roles] of changes) {
			if (!roles.size) continue;
			void client.activityLogService.publish(
				guild,
				'members',
				event,
				(t) =>
					[
						t('activity_log.detail.user', { user: id }),
						t(`activity_log.detail.${detail}`, { roles: roles.map(String).join(', ') }),
					].join('\n'),
				author,
			);
		}
	}
}
