import { AuditLogEvent, roleMention } from 'discord.js';
import type { ClientEvents, Guild, GuildAuditLogsEntry } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';
import { activityLogCodeBlock } from '../utils/discord/activityLogCodeBlock.js';
import { inviteDetails } from './activity/inviteDetails.js';

/** Records activity for which Discord's audit events provide the action or moderator. */
export default class GuildAuditLogEntryCreateEvent extends BaseEvent<'guildAuditLogEntryCreate'> {
	public readonly name = 'guildAuditLogEntryCreate';
	public once = false;

	/**
	 * Publishes audited moderation, invite and voice events without looking up historical entries.
	 * @param client - Bot client providing activity log delivery.
	 * @param entry - Audit entry delivered by Discord as the action occurs.
	 * @param guild - Server where the action occurred.
	 */
	public override async execute(
		client: ShiveronClient,
		...[entry, guild]: ClientEvents['guildAuditLogEntryCreate']
	): Promise<void> {
		const author =
			(entry.executorId ? guild.members.cache.get(entry.executorId) : undefined) ??
			(entry.executor && !entry.executor.partial ? entry.executor : null);
		const { targetId, executorId, reason, extra } = entry;

		switch (entry.action) {
			case AuditLogEvent.MemberKick:
				// Shiveron's kick command records its successful action directly.
				if (!targetId || (executorId && executorId === client.user?.id)) return;
				await client.activityLogService.publish(
					guild,
					'moderation',
					'member_kick',
					(t) => {
						const identity = executorId
							? t('activity_log.detail.moderation', { moderator: executorId, user: targetId })
							: t('activity_log.detail.user', { user: targetId });
						return reason
							? identity +
									'\n' +
									t('activity_log.detail.reason', { reason: activityLogCodeBlock(reason) })
							: identity;
					},
					{ author },
				);
				return;
			case AuditLogEvent.MemberUpdate: {
				const timeout = entry.changes.find(({ key }) => key === 'communication_disabled_until');
				if (!targetId || !timeout) return;
				const expiry = typeof timeout.new === 'string' ? Date.parse(timeout.new) : null;
				if (expiry !== null && !Number.isFinite(expiry)) return;
				await client.activityLogService.timeout(guild, targetId, expiry === null ? null : new Date(expiry), {
					author,
					moderatorId: executorId,
					reason,
				});
				return;
			}
			case AuditLogEvent.MemberRoleUpdate:
				if (targetId) await this.logRoleChanges(client, guild, entry, targetId);
				return;
			case AuditLogEvent.MemberMove:
				if (!extra || !('channel' in extra) || !('count' in extra) || !extra.channel.id) return;
				await client.activityLogService.publish(
					guild,
					'voice',
					'voice_moderator_move',
					(t) =>
						t('activity_log.detail.voice_moderator_move', {
							channel: extra.channel.id,
							count: extra.count,
						}),
					{ author },
				);
				return;
			case AuditLogEvent.InviteUpdate: {
				const code = entry.changes.find(({ key }) => key === 'code');
				const channel = entry.changes.find(({ key }) => key === 'channel_id');
				const inviteCode = code?.new ?? code?.old;
				const channelId = channel?.new ?? channel?.old;
				await client.activityLogService.publish(
					guild,
					'server',
					'invite_update',
					(t) =>
						inviteDetails(
							t,
							typeof inviteCode === 'string' ? inviteCode : null,
							typeof channelId === 'string' ? channelId : null,
						),
					{ author },
				);
				return;
			}
		}
	}

	/** Publishes audit role grants and removals using the affected member as the embed author. */
	private async logRoleChanges(
		client: ShiveronClient,
		guild: Guild,
		entry: GuildAuditLogsEntry,
		targetId: string,
	): Promise<void> {
		const author = guild.members.cache.get(targetId) ?? client.users.cache.get(targetId) ?? null;
		for (const change of entry.changes) {
			if ((change.key !== '$add' && change.key !== '$remove') || !change.new?.length) continue;
			const added = change.key === '$add';
			const roles = change.new.map((role) => roleMention(role.id)).join(', ');
			await client.activityLogService.publish(
				guild,
				'members',
				added ? 'member_roles_added' : 'member_roles_removed',
				(t) =>
					[
						t('activity_log.detail.user', { user: targetId }),
						t(added ? 'activity_log.detail.roles_added' : 'activity_log.detail.roles_removed', { roles }),
					].join('\n'),
				{ author },
			);
		}
	}
}
