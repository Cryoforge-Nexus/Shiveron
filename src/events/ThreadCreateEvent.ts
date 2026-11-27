import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';
import { activityLogCodeBlock } from '../utils/discord/activityLogCodeBlock.js';

/** Records thread create activity, including forum posts. */
export default class ThreadCreateEvent extends BaseEvent<'threadCreate'> {
	public readonly name = 'threadCreate';
	public once = false;

	/**
	 * Sends a record with the thread name and ID.
	 * @param client - Bot client providing activity log delivery.
	 * @param thread - Thread supplied by Discord.
	 * @param newlyCreated - Whether Discord created the thread during this event.
	 */
	public override async execute(
		client: ShiveronClient,
		...[thread, newlyCreated]: ClientEvents['threadCreate']
	): Promise<void> {
		if (!newlyCreated) return;
		await client.activityLogService.publish(
			thread.guild,
			'server',
			'thread_create',
			(t) => t('activity_log.detail.thread', { thread: thread.id, name: activityLogCodeBlock(thread.name) }),
			{
				author: thread.ownerId
					? (thread.guild.members.cache.get(thread.ownerId) ??
						thread.client.users.cache.get(thread.ownerId) ??
						null)
					: null,
			},
		);
	}
}
