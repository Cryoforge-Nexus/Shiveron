import { activityLogCodeBlock } from '../../utils/discord/activityLogCodeBlock.js';
import type { Translator } from '../../core/I18N.js';

/**
 * Describes changed settings and shows the old and new names when an object was renamed.
 * @param t - Guild translator.
 * @param fields - Locale key suffixes for the changed properties.
 * @param oldName - Name before the update.
 * @param newName - Name after the update.
 * @returns Localized lines describing the update.
 */
export function describeSettingsChange(t: Translator, fields: string[], oldName: string, newName: string): string {
	const details = [
		t('activity_log.detail.changed', {
			fields: fields.map((field) => t(`activity_log.field.${field}`)).join(', '),
		}),
	];
	if (oldName !== newName) {
		details.push(
			t('activity_log.detail.before', { value: activityLogCodeBlock(oldName) }),
			t('activity_log.detail.after', { value: activityLogCodeBlock(newName) }),
		);
	}
	return details.join('\n');
}
