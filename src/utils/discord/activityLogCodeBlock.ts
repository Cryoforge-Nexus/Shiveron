import { ACTIVITY_LOG_MESSAGE_EXCERPT_MAX_LENGTH } from '../constants.js';

/**
 * Wraps a bounded excerpt in a Discord code block. Adjacent backticks in the excerpt are separated so user text cannot close the fence.
 * @param text - User-provided text to display.
 * @returns A complete code block containing the excerpt.
 */
export function activityLogCodeBlock(text: string): string {
	const escaped = text.replace(/`(?=`)/g, '`\u200B');
	const excerpt =
		escaped.length > ACTIVITY_LOG_MESSAGE_EXCERPT_MAX_LENGTH
			? escaped.slice(0, ACTIVITY_LOG_MESSAGE_EXCERPT_MAX_LENGTH - 1).replace(/[\uD800-\uDBFF]$/u, '') + '…'
			: escaped;
	return '```\n' + excerpt + '\n```';
}
