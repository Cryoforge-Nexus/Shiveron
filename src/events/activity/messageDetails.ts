import type { Message, PartialMessage } from 'discord.js';
import type { Translator } from '../../core/I18N.js';
import { activityLogCodeBlock } from '../../utils/discord/activityLogCodeBlock.js';

/**
 * Formats a text excerpt while preserving space for a second excerpt and event metadata.
 * @param content - Text from the Discord snapshot.
 * @param t - Guild translator.
 * @returns Fenced text or the localized fallback for a missing snapshot or empty text.
 */
export function messageExcerpt(content: string | null, t: Translator): string {
	if (content == null) {
		return t('activity_log.detail.unavailable');
	}
	if (!content.trim()) {
		return t('activity_log.detail.no_text');
	}
	return activityLogCodeBlock(content);
}

/**
 * Includes stable identifiers when the Discord cache contains only a partial message.
 * @param message - Message snapshot supplied by Discord.
 * @param t - Guild translator.
 * @returns Localized source channel, message ID and author.
 */
export function messageIdentity(message: Message | PartialMessage, t: Translator): string {
	return t('activity_log.detail.message', {
		message: message.id,
		channel: message.channelId,
		author: message.author ? `<@${message.author.id}>` : t('activity_log.detail.unavailable'),
	});
}
