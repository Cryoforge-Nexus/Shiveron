import { Guild } from 'discord.js';
import type { Invite } from 'discord.js';
import { BaseEvent } from '../core/BaseEvent.js';
import type { ShiveronClient } from '../core/ShiveronClient.js';
import { inviteDetails } from './activity/inviteDetails.js';

/** Publishes server invite delete activity. */
export default class InviteDeleteEvent extends BaseEvent<'inviteDelete'> {
	public readonly name = 'inviteDelete';
	public once = false;

	/**
	 * Publishes the invite reference and channel.
	 * @param client - Bot client providing activity log delivery.
	 * @param invite - Invite supplied by Discord's gateway.
	 */
	public override async execute(client: ShiveronClient, invite: Invite): Promise<void> {
		if (!(invite.guild instanceof Guild)) return;
		await client.activityLogService.publish(invite.guild, 'server', 'invite_delete', (t) =>
			inviteDetails(t, invite.code, invite.channelId),
		);
	}
}
