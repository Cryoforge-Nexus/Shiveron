import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';

/** Publishes the corresponding guild activity record and removes the banned member's XP. */
export default class GuildBanAddEvent extends BaseEvent<'guildBanAdd'> {
	public readonly name = 'guildBanAdd';
	public once = false;

	/**
	 * Delivers the event with the affected object's identity.
	 * @param client - Bot client providing activity log delivery.
	 * @param ban - Affected ban supplied by Discord.
	 */
	public override async execute(client: ShiveronClient, ban: ClientEvents['guildBanAdd'][0]): Promise<void> {
		await client.activityLogService.publish(
			ban.guild,
			'moderation',
			'member_ban',
			(t) => t('activity_log.detail.user', { user: ban.user.id }),
			{ author: ban.user },
		);
		await client.levelingService
			.deleteMember(ban.guild.id, ban.user.id)
			.catch((error) => client.logger.error(`Failed to delete the XP of banned member ${ban.user.id}: ${error}`));
	}
}
