import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';

/** Publishes the corresponding guild activity record. */
export default class GuildBanRemoveEvent extends BaseEvent<'guildBanRemove'> {
	public readonly name = 'guildBanRemove';
	public once = false;

	/**
	 * Delivers the event with the affected object's identity.
	 * @param client - Bot client providing activity log delivery.
	 * @param ban - Affected ban supplied by Discord.
	 */
	public override async execute(client: ShiveronClient, ban: ClientEvents['guildBanRemove'][0]): Promise<void> {
		await client.activityLogService.publish(
			ban.guild,
			'moderation',
			'member_unban',
			(t) => t('activity_log.detail.user', { user: ban.user.id }),
			{ author: ban.user },
		);
	}
}
