import { activityLogCodeBlock } from '../utils/discord/activityLogCodeBlock.js';
import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';

/** Publishes the corresponding guild activity record. */
export default class RoleCreateEvent extends BaseEvent<'roleCreate'> {
	public readonly name = 'roleCreate';
	public once = false;

	/**
	 * Delivers the event with the affected object's identity.
	 * @param client - Bot client providing activity log delivery.
	 * @param role - Affected role supplied by Discord.
	 */
	public override async execute(client: ShiveronClient, role: ClientEvents['roleCreate'][0]): Promise<void> {
		await client.activityLogService.publish(role.guild, 'roles', 'role_create', (t) =>
			t('activity_log.detail.role', { role: role.id, name: activityLogCodeBlock(role.name) }),
		);
	}
}
