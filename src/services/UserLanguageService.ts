import type { Pool } from 'pg';
import type { UserLanguage } from '../models/UserLanguage.js';

/** Reads and updates global language preferences. */
export class UserLanguageService {
	/** @param pool - PostgreSQL connection pool. */
	public constructor(private readonly pool: Pool) {}

	/**
	 * Retrieves a preferred language without creating a row.
	 * @param userId - Discord ID of the member.
	 * @returns The preferred locale, or null if the member uses server defaults.
	 */
	public async getLocale(userId: string): Promise<string | null> {
		const { rows } = await this.pool.query<Pick<UserLanguage, 'locale'>>(
			'SELECT locale FROM "userLanguages" WHERE "userId" = $1',
			[userId],
		);
		return rows[0]?.locale ?? null;
	}

	/**
	 * Replaces the preference, or removes it to restore server defaults.
	 * @param userId - Discord ID of the member.
	 * @param locale - Supported locale code, or null to clear the preference.
	 */
	public async setLocale(userId: string, locale: string | null): Promise<void> {
		if (locale === null) {
			await this.pool.query('DELETE FROM "userLanguages" WHERE "userId" = $1', [userId]);
			return;
		}
		await this.pool.query(
			'INSERT INTO "userLanguages" ("userId", locale) VALUES ($1, $2) ON CONFLICT ("userId") DO UPDATE SET locale = excluded.locale',
			[userId, locale],
		);
	}
}
