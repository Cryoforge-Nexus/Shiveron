import { UserLanguage } from '../models/UserLanguage.js';

/** Reads and updates global language preferences. */
export class UserLanguageService {
	/**
	 * Retrieves a preferred language without creating a row.
	 * @param userId - Discord ID of the member.
	 * @returns The preferred locale, or null if the member uses server defaults.
	 */
	public async getLocale(userId: string): Promise<string | null> {
		return (await UserLanguage.findByPk(userId))?.locale ?? null;
	}

	/**
	 * Replaces the preference, or removes it to restore server defaults.
	 * @param userId - Discord ID of the member.
	 * @param locale - Supported locale code, or null to clear the preference.
	 */
	public async setLocale(userId: string, locale: string | null): Promise<void> {
		if (locale === null) {
			await UserLanguage.destroy({ where: { userId } });
			return;
		}
		await UserLanguage.upsert({ userId, locale });
	}
}
