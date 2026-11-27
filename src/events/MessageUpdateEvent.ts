import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';
import { messageExcerpt, messageIdentity } from './activity/messageDetails.js';

/** Records guild message text edits. */
export default class MessageUpdateEvent extends BaseEvent<'messageUpdate'> {
	public readonly name = 'messageUpdate';
	public once = false;

	/**
	 * Publishes before and after snapshots for edits that include new text.
	 * @param client - Bot client providing activity log delivery.
	 * @param oldMessage - Cached snapshot or partial from before the edit.
	 * @param message - Updated message snapshot.
	 */
	public override async execute(
		client: ShiveronClient,
		...[oldMessage, message]: ClientEvents['messageUpdate']
	): Promise<void> {
		const { content } = message;
		if (
			!message.guild ||
			(message.author && message.author.id === client.user?.id) ||
			typeof content !== 'string' ||
			!message.editedTimestamp ||
			oldMessage.content === content
		) {
			return;
		}
		await client.activityLogService.publish(
			message.guild,
			'messages',
			'message_edit',
			(t) =>
				[
					messageIdentity(message, t),
					t('activity_log.detail.before', { value: messageExcerpt(oldMessage.content, t) }),
					t('activity_log.detail.after', { value: messageExcerpt(content, t) }),
				].join('\n'),
			{ sourceChannelId: message.channelId, author: message.member ?? message.author },
		);
	}
}
