import { VoiceState } from 'discord.js';
import AsyncLock from 'async-lock';
import { BaseEvent } from '../core/BaseEvent.js';
import { ShiveronClient } from '../core/ShiveronClient.js';
import { handleVoiceChannelJoin, handleVoiceChannelLeave } from './voice/lifecycle.js';

/**
 * Handles all voice state changes (joins, leaves, channel switches) to manage temporary voice channels. The work itself lives in `./voice/`: channel creation, deletion and ownership transfer in `lifecycle`, and the owner's control panel in `controls`.
 */
export default class VoiceStateUpdateEvent extends BaseEvent<'voiceStateUpdate'> {
	public readonly name = 'voiceStateUpdate';
	public once = false;
	private lock = new AsyncLock();

	/**
	 * Entry point for voice state changes. Acquires a per-channel lock to prevent race conditions, then delegates to join/leave handlers if the member actually changed channels.
	 * @param client - The bot client instance.
	 * @param oldState - The member's voice state before the change.
	 * @param newState - The member's voice state after the change.
	 */
	public async execute(client: ShiveronClient, oldState: VoiceState, newState: VoiceState): Promise<void> {
		const from = oldState.channelId;
		const to = newState.channelId;
		const channelId = to ?? from;

		if (!channelId) return;

		const stateChanges = [
			['self_muted', 'self_unmuted', oldState.selfMute, newState.selfMute],
			['self_deafened', 'self_undeafened', oldState.selfDeaf, newState.selfDeaf],
			['server_muted', 'server_unmuted', oldState.serverMute, newState.serverMute],
			['server_deafened', 'server_undeafened', oldState.serverDeaf, newState.serverDeaf],
		] as const;
		const changes = stateChanges
			.filter(
				([, , before, after]) =>
					typeof after === 'boolean' && before !== after && (typeof before === 'boolean' || after),
			)
			.map(([enabled, disabled, , after]) => (after ? enabled : disabled));
		if (to && changes.length) {
			void client.activityLogService.publish(
				newState.guild,
				'voice',
				'voice_state',
				(t) =>
					t('activity_log.detail.voice_state', {
						user: newState.id,
						channel: to,
						changes: changes.map((change) => t(`activity_log.voice_state.${change}`)).join(', '),
					}),
				{ author: newState.member },
			);
		}

		if (from === to) return;
		const event = !from ? 'voice_join' : !to ? 'voice_leave' : 'voice_move';
		void client.activityLogService.publish(
			newState.guild,
			'voice',
			event,
			(t) => t(`activity_log.detail.${event}`, { user: newState.id, from, to }),
			{ author: newState.member },
		);

		await this.lock
			.acquire(channelId, async () => {
				try {
					const settings = await client.guildSettingsService.createOrGetGuildSettings(newState.guild.id);
					if (settings.tempChannelId) {
						await handleVoiceChannelJoin(client, newState, settings);
						await handleVoiceChannelLeave(client, oldState, settings);
					}
				} catch (error) {
					client.logger.error(`Failed to process ${this.name} : ${error}`);
				}
			})
			.catch((error) => client.logger.error(`Lock Error : ${error}`));
	}
}
