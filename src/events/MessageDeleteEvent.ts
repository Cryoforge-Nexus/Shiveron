import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';
import { messageExcerpt, messageIdentity } from './activity/messageDetails.js';

/** Records individual guild message deletions with the identifiers supplied by Discord. */
export default class MessageDeleteEvent extends BaseEvent<'messageDelete'> {
	public readonly name = 'messageDelete';
	public once = false;

	/**
	 * Publishes deleted text when present in the message cache.
	 * @param client - Bot client providing activity log delivery.
	 * @param message - Deleted message or partial containing its identifiers.
	 */
	public override async execute(client: ShiveronClient, message: ClientEvents['messageDelete'][0]): Promise<void> {
		if (!message.guild || (message.author && message.author.id === client.user?.id)) {
			return;
		}
		await client.activityLogService.publish(
			message.guild,
			'messages',
			'message_delete',
			(t) => {
				return (
					messageIdentity(message, t) +
					'\n' +
					t('activity_log.detail.content', {
						value: messageExcerpt(message.content, t),
					})
				);
			},
			{ sourceChannelId: message.channelId, author: message.member ?? message.author },
		);
	}
}
