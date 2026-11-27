import { createHash } from 'node:crypto';
import type { Translator } from '../../core/I18N.js';
import { ACTIVITY_LOG_INVITE_REFERENCE_LENGTH } from '../../utils/constants.js';

/**
 * Formats invite metadata with a stable reference instead of exposing the usable invite code.
 * @param t - Guild translator.
 * @param code - Invite code supplied by Discord, if available.
 * @param channelId - Channel linked by the invite, if available.
 * @returns Localized invite reference and optional channel.
 */
export function inviteDetails(t: Translator, code: string | null, channelId: string | null): string {
	const reference = code
		? createHash('sha256').update(code).digest('hex').slice(0, ACTIVITY_LOG_INVITE_REFERENCE_LENGTH)
		: t('activity_log.detail.unavailable');
	const details = t('activity_log.detail.invite', { reference });
	return channelId ? details + '\n' + t('activity_log.detail.invite_channel', { channel: channelId }) : details;
}
