import { activityLogCodeBlock } from '../utils/discord/activityLogCodeBlock.js';
import type { Role } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';
import { describeSettingsChange } from './activity/describeSettingsChange.js';

/** Records changes to a role's settings. */
export default class RoleUpdateEvent extends BaseEvent<'roleUpdate'> {
	public readonly name = 'roleUpdate';
	public once = false;

	/**
	 * Publishes the changed role settings indicated by Discord's snapshots.
	 * @param client - Bot client providing activity log delivery.
	 * @param oldRole - Role before the update.
	 * @param role - Role after the update.
	 */
	public override async execute(client: ShiveronClient, oldRole: Role, role: Role): Promise<void> {
		const { name, colors } = role;
		const oldColors = oldRole.colors;
		const changed = [
			['name', oldRole.name !== name],
			[
				'color',
				oldColors.primaryColor !== colors.primaryColor ||
					oldColors.secondaryColor !== colors.secondaryColor ||
					oldColors.tertiaryColor !== colors.tertiaryColor,
			],
			['permissions', oldRole.permissions.bitfield !== role.permissions.bitfield],
			['mentionable', oldRole.mentionable !== role.mentionable],
			['hoist', oldRole.hoist !== role.hoist],
			['position', oldRole.rawPosition !== role.rawPosition],
			['icon', oldRole.icon !== role.icon || oldRole.unicodeEmoji !== role.unicodeEmoji],
		] as const;
		const fields = changed.filter(([, value]) => value).map(([field]) => field);
		if (!fields.length) return;

		await client.activityLogService.publish(role.guild, 'roles', 'role_update', (t) =>
			[
				t('activity_log.detail.role', { name: activityLogCodeBlock(name), role: role.id }),
				describeSettingsChange(t, fields, oldRole.name, name),
			].join('\n'),
		);
	}
}
