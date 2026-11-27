import { activityLogCodeBlock } from '../utils/discord/activityLogCodeBlock.js';
import type { ClientEvents } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';
import { describeSettingsChange } from './activity/describeSettingsChange.js';

/** Records updates to guild channels and their permission overwrites. */
export default class ChannelUpdateEvent extends BaseEvent<'channelUpdate'> {
	public readonly name = 'channelUpdate';
	public once = false;

	/**
	 * Compares the channel properties shared by guild channels.
	 * @param client - Bot client providing activity log delivery.
	 * @param oldChannel - Channel before the update.
	 * @param channel - Channel after the update.
	 */
	public override async execute(
		client: ShiveronClient,
		...[oldChannel, channel]: ClientEvents['channelUpdate']
	): Promise<void> {
		if (oldChannel.isDMBased() || channel.isDMBased()) return;
		const oldOverwrites = oldChannel.permissionOverwrites.cache;
		const overwrites = channel.permissionOverwrites.cache;
		const overwritesChanged =
			oldOverwrites.size !== overwrites.size ||
			overwrites.some((overwrite) => {
				const previous = oldOverwrites.get(overwrite.id);
				return (
					!previous ||
					previous.type !== overwrite.type ||
					previous.allow.bitfield !== overwrite.allow.bitfield ||
					previous.deny.bitfield !== overwrite.deny.bitfield
				);
			});
		const { name } = channel;
		const changed = [
			['name', oldChannel.name !== name],
			['parent', oldChannel.parentId !== channel.parentId],
			['type', oldChannel.type !== channel.type],
			['permissions', overwritesChanged],
			['topic', 'topic' in oldChannel && 'topic' in channel && oldChannel.topic !== channel.topic],
			['position', oldChannel.rawPosition !== channel.rawPosition],
			['nsfw', 'nsfw' in oldChannel && 'nsfw' in channel && oldChannel.nsfw !== channel.nsfw],
			[
				'slowmode',
				'rateLimitPerUser' in oldChannel &&
					'rateLimitPerUser' in channel &&
					oldChannel.rateLimitPerUser !== channel.rateLimitPerUser,
			],
			['bitrate', 'bitrate' in oldChannel && 'bitrate' in channel && oldChannel.bitrate !== channel.bitrate],
			[
				'user_limit',
				'userLimit' in oldChannel && 'userLimit' in channel && oldChannel.userLimit !== channel.userLimit,
			],
			[
				'voice_region',
				'rtcRegion' in oldChannel && 'rtcRegion' in channel && oldChannel.rtcRegion !== channel.rtcRegion,
			],
			[
				'video_quality',
				'videoQualityMode' in oldChannel &&
					'videoQualityMode' in channel &&
					oldChannel.videoQualityMode !== channel.videoQualityMode,
			],
			['flags', oldChannel.flags?.bitfield !== channel.flags?.bitfield],
		] as const;
		const fields = changed.filter(([, value]) => value).map(([field]) => field);
		if (!fields.length) return;

		await client.activityLogService.publish(channel.guild, 'server', 'channel_update', (t) =>
			[
				t('activity_log.detail.channel', { name: activityLogCodeBlock(name), channel: channel.id }),
				describeSettingsChange(t, fields, oldChannel.name, name),
			].join('\n'),
		);
	}
}
