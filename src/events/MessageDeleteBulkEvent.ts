import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';

/** Records bulk deletions in one entry per Discord batch. */
export default class MessageDeleteBulkEvent extends BaseEvent<'messageDeleteBulk'> {
	public readonly name = 'messageDeleteBulk';
	public once = false;

	/**
	 * Publishes the number of deleted messages and their identifiers.
	 * @param client - Bot client providing activity log delivery.
	 * @param messages - Messages represented in the deletion batch.
	 * @param channel - Channel where the messages were removed.
	 */
	public override async execute(
		client: ShiveronClient,
		...[messages, channel]: ClientEvents['messageDeleteBulk']
	): Promise<void> {
		const ids = messages.filter((message) => !message.author || message.author.id !== client.user?.id);
		if (!ids.size) {
			return;
		}
		await client.activityLogService.publish(
			channel.guild,
			'messages',
			'message_delete_bulk',
			(t) =>
				t('activity_log.detail.bulk', {
					channel: channel.id,
					count: ids.size,
					messages: [...ids.keys()].join(', '),
				}),
			{ sourceChannelId: channel.id },
		);
	}
}
