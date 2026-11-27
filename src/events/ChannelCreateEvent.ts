import { activityLogCodeBlock } from '../utils/discord/activityLogCodeBlock.js';
import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';

/** Publishes the corresponding guild activity record. */
export default class ChannelCreateEvent extends BaseEvent<'channelCreate'> {
	public readonly name = 'channelCreate';
	public once = false;

	/**
	 * Delivers the event with the affected object's identity.
	 * @param client - Bot client providing activity log delivery.
	 * @param channel - Affected channel supplied by Discord.
	 */
	public override async execute(client: ShiveronClient, channel: ClientEvents['channelCreate'][0]): Promise<void> {
		await client.activityLogService.publish(channel.guild, 'server', 'channel_create', (t) =>
			t('activity_log.detail.channel', { channel: channel.id, name: activityLogCodeBlock(channel.name) }),
		);
	}
}
