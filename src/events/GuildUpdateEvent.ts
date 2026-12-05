import type { Guild } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';
import { inviteDetails } from './activity/inviteDetails.js';
import { describeSettingsChange } from './activity/describeSettingsChange.js';

/** Records changes to the server's identity and moderation settings. */
export default class GuildUpdateEvent extends BaseEvent<'guildUpdate'> {
	public readonly name = 'guildUpdate';
	public once = false;

	/**
	 * Publishes changes to selected guild-level properties.
	 * @param client - Bot client providing activity log delivery.
	 * @param oldGuild - Guild snapshot before the update.
	 * @param guild - Guild snapshot after the update.
	 */
	public override async execute(client: ShiveronClient, oldGuild: Guild, guild: Guild): Promise<void> {
		const { name, vanityURLCode } = guild;
		if (oldGuild.vanityURLCode !== vanityURLCode) {
			const event = vanityURLCode
				? oldGuild.vanityURLCode
					? 'invite_update'
					: 'invite_create'
				: 'invite_delete';
			await client.activityLogService.publish(
				guild,
				'server',
				event,
				(t) =>
					t('activity_log.detail.vanity_invite') +
					'\n' +
					inviteDetails(t, vanityURLCode ?? oldGuild.vanityURLCode, null),
			);
		}
		const changed = [
			['name', oldGuild.name !== name],
			['icon', oldGuild.icon !== guild.icon],
			['owner', oldGuild.ownerId !== guild.ownerId],
			['verification', oldGuild.verificationLevel !== guild.verificationLevel],
			['content_filter', oldGuild.explicitContentFilter !== guild.explicitContentFilter],
		] as const;
		const fields = changed.filter(([, value]) => value).map(([field]) => field);
		if (!fields.length) return;

		await client.activityLogService.publish(guild, 'server', 'guild_update', (t) =>
			describeSettingsChange(t, fields, oldGuild.name, name),
		);
	}
}
