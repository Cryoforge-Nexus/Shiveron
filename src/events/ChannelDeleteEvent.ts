import { activityLogCodeBlock } from '../utils/discord/activityLogCodeBlock.js';
import { ChannelType } from 'discord.js';
import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';
import { handleDeletedTempVoiceChannel } from './voice/lifecycle.js';

/** Publishes the corresponding guild activity record. */
export default class ChannelDeleteEvent extends BaseEvent<'channelDelete'> {
	public readonly name = 'channelDelete';
	public once = false;

	/**
	 * Delivers the event with the affected object's identity.
	 * @param client - Bot client providing activity log delivery.
	 * @param channel - Affected channel supplied by Discord.
	 */
	public override async execute(client: ShiveronClient, channel: ClientEvents['channelDelete'][0]): Promise<void> {
		if (channel.isDMBased()) {
			return;
		}
		await Promise.all([
			client.activityLogService.publish(channel.guild, 'server', 'channel_delete', (t) =>
				t('activity_log.detail.channel', { channel: channel.id, name: activityLogCodeBlock(channel.name) }),
			),
			channel.type === ChannelType.GuildVoice
				? handleDeletedTempVoiceChannel(client, channel.guild, channel.id).catch(() =>
						client.logger.warn(`Could not clear temporary voice state for deleted channel ${channel.id}.`),
					)
				: undefined,
		]);
	}
}
