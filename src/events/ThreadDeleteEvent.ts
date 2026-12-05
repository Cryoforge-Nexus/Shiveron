import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';
import { activityLogCodeBlock } from '../utils/discord/activityLogCodeBlock.js';

/** Records thread delete activity, including forum posts. */
export default class ThreadDeleteEvent extends BaseEvent<'threadDelete'> {
	public readonly name = 'threadDelete';
	public once = false;

	/**
	 * Sends a record with the thread name and ID.
	 * @param client - Bot client providing activity log delivery.
	 * @param thread - Thread supplied by Discord.
	 */
	public override async execute(client: ShiveronClient, thread: ClientEvents['threadDelete'][0]): Promise<void> {
		await client.activityLogService.publish(thread.guild, 'server', 'thread_delete', (t) =>
			t('activity_log.detail.thread', { thread: thread.id, name: activityLogCodeBlock(thread.name) }),
		);
	}
}
