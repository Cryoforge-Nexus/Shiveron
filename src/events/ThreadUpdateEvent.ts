import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';
import { activityLogCodeBlock } from '../utils/discord/activityLogCodeBlock.js';
import { describeSettingsChange } from './activity/describeSettingsChange.js';

/** Records changes to thread and forum post settings. */
export default class ThreadUpdateEvent extends BaseEvent<'threadUpdate'> {
	public readonly name = 'threadUpdate';
	public once = false;

	/**
	 * Compares thread settings while ignoring message counters and activity timestamps.
	 * @param client - Bot client providing activity log delivery.
	 * @param oldThread - Thread snapshot before the update.
	 * @param thread - Thread snapshot after the update.
	 */
	public override async execute(
		client: ShiveronClient,
		...[oldThread, thread]: ClientEvents['threadUpdate']
	): Promise<void> {
		const { name, id } = thread;
		const changed = [
			['name', oldThread.name !== name],
			['archived', oldThread.archived !== thread.archived],
			['locked', oldThread.locked !== thread.locked],
			['archive_duration', oldThread.autoArchiveDuration !== thread.autoArchiveDuration],
			['invitable', oldThread.invitable !== thread.invitable],
			['slowmode', oldThread.rateLimitPerUser !== thread.rateLimitPerUser],
			['flags', oldThread.flags.bitfield !== thread.flags.bitfield],
			[
				'tags',
				oldThread.appliedTags.length !== thread.appliedTags.length ||
					oldThread.appliedTags.some((tag) => !thread.appliedTags.includes(tag)),
			],
		] as const;
		const fields = changed.filter(([, differs]) => differs).map(([field]) => field);
		if (!fields.length) return;

		await client.activityLogService.publish(thread.guild, 'server', 'thread_update', (t) =>
			[
				t('activity_log.detail.thread', { thread: id, name: activityLogCodeBlock(name) }),
				describeSettingsChange(t, fields, oldThread.name, name),
			].join('\n'),
		);
	}
}
