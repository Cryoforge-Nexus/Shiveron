import { activityLogCodeBlock } from '../utils/discord/activityLogCodeBlock.js';
import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';

/** Publishes the corresponding guild activity record. */
export default class RoleDeleteEvent extends BaseEvent<'roleDelete'> {
	public readonly name = 'roleDelete';
	public once = false;

	/**
	 * Delivers the event with the affected object's identity.
	 * @param client - Bot client providing activity log delivery.
	 * @param role - Affected role supplied by Discord.
	 */
	public override async execute(client: ShiveronClient, role: ClientEvents['roleDelete'][0]): Promise<void> {
		await client.activityLogService.publish(role.guild, 'roles', 'role_delete', (t) =>
			t('activity_log.detail.role', { role: role.id, name: activityLogCodeBlock(role.name) }),
		);
	}
}
