import type { GuildSettings } from '../models/GuildSettings.js';
import type { Pool } from 'pg';
import { updateRow } from '../core/Database.js';
import type { ShiveronLogger } from '../core/ShiveronLogger.js';
import { ACTIVITY_LOG_CHANNEL_SETTINGS } from '../utils/constants.js';

/** Guild settings fields accepted by an update. */
export interface CreateGuildSettingsData extends Partial<Omit<GuildSettings, 'guildId' | 'createdAt' | 'updatedAt'>> {
	guildId: string;
}

const writableSettings = [
	'joinChannelId',
	'joinMessage',
	'leaveChannelId',
	'leaveMessage',
	'logsChannelId',
	...Object.values(ACTIVITY_LOG_CHANNEL_SETTINGS),
	'tempChannelId',
	'maxWarnings',
	'lang',
	'autoTranslate',
	'autoTranslateBlacklist',
	'autoTranslateUserBlacklist',
	'autoTranslateRoleBlacklist',
	'boostChannelId',
	'boostMessage',
	'banChannelId',
	'banMessage',
	'levelingEnabled',
	'levelUpMode',
	'levelUpChannelId',
	'levelRewardsStack',
] as const;

/**
 * Handles all database operations related to per-guild settings.
 *
 * Settings are read on nearly every message and voice state change, so rows are cached in memory after the first read. This service is the only writer, so the cache is invalidated from the update and delete paths and cannot go stale on its own. The cache is per-process: running more than one bot instance against the same database would need it replaced with a shared store.
 */
export class GuildSettingsService {
	private logger: ShiveronLogger;
	private cache = new Map<string, GuildSettings>();

	/**
	 * @param pool - PostgreSQL connection pool.
	 * @param logger - Logger instance used to report operations and errors.
	 */
	public constructor(
		private readonly pool: Pool,
		logger: ShiveronLogger,
	) {
		this.logger = logger;
	}

	/**
	 * Retrieves the settings for a guild, or creates a new row with defaults if none exist. Served from the in-memory cache when the guild has already been read.
	 * @param guildId - The Discord guild ID to look up or create settings for.
	 * @returns The GuildSettings instance for the guild.
	 */
	public async createOrGetGuildSettings(guildId: string): Promise<GuildSettings> {
		const cached = this.cache.get(guildId);
		if (cached) {
			return cached;
		}

		try {
			for (;;) {
				const { rows } = await this.pool.query<GuildSettings>(
					'INSERT INTO "guildSettings" ("guildId", "createdAt", "updatedAt") VALUES ($1, now(), now()) ON CONFLICT ("guildId") DO NOTHING RETURNING *',
					[guildId],
				);
				const created = rows[0];
				if (created) {
					this.logger.debug(`Created settings for guild ${guildId}.`);
					this.cache.set(guildId, created);
					return created;
				}
				const existing = await this.getGuildSettingsById(guildId);
				if (existing) return existing;
			}
		} catch (error) {
			this.logger.error(`Failed to create / get settings for guild ${guildId}.`);
			throw error;
		}
	}

	/**
	 * Returns `true` if either a join or leave channel is configured for the guild (i.e. the departure message feature is on).
	 * @param guildId - The Discord guild ID to check.
	 */
	public async isDepartureOn(guildId: string): Promise<boolean> {
		const guild = await this.getGuildSettingsById(guildId);
		return guild?.joinChannelId != null || guild?.leaveChannelId != null || guild?.banChannelId != null;
	}

	/**
	 * Returns `true` if a temp voice creation channel is configured for the guild.
	 * @param guildId - The Discord guild ID to check.
	 */
	public async isTempVoiceOn(guildId: string): Promise<boolean> {
		const guild = await this.getGuildSettingsById(guildId);
		return guild?.tempChannelId != null;
	}

	/**
	 * Returns `true` if a max warnings threshold is configured for the guild.
	 * @param guildId - The Discord guild ID to check.
	 */
	public async isMaxWarningsOn(guildId: string): Promise<boolean> {
		const guild = await this.getGuildSettingsById(guildId);
		return guild?.maxWarnings != null;
	}

	/**
	 * Returns `true` if a boost message channel is configured for the guild.
	 * @param guildId - The Discord guild ID to check.
	 */
	public async isBoostOn(guildId: string): Promise<boolean> {
		const guild = await this.getGuildSettingsById(guildId);
		return guild?.boostChannelId != null;
	}

	/**
	 * Returns `true` if a ban message channel is configured for the guild.
	 * @param guildId - The Discord guild ID to check.
	 */
	public async isBanMessageOn(guildId: string): Promise<boolean> {
		const guild = await this.getGuildSettingsById(guildId);
		return guild?.banChannelId != null;
	}

	/**
	 * Returns `true` if auto-translation is enabled for the guild.
	 * @param guildId - The Discord guild ID to check.
	 */
	public async isAutoTranslateOn(guildId: string): Promise<boolean> {
		const guild = await this.getGuildSettingsById(guildId);
		return guild?.autoTranslate === true;
	}

	/**
	 * Fetches the settings row for a specific guild, from the in-memory cache when available. A guild with no row is not cached, so a later creation is picked up immediately.
	 * @param guildId - The Discord guild ID to query.
	 * @returns The GuildSettings instance, or `null` if not found.
	 */
	public async getGuildSettingsById(guildId: string): Promise<GuildSettings | null> {
		const cached = this.cache.get(guildId);
		if (cached) {
			return cached;
		}

		const { rows } = await this.pool.query<GuildSettings>('SELECT * FROM "guildSettings" WHERE "guildId" = $1', [
			guildId,
		]);
		const settings = rows[0] ?? null;
		if (settings) {
			this.cache.set(guildId, settings);
		}

		return settings;
	}

	/**
	 * Deletes the settings row for a guild (e.g. when the bot is removed from the guild).
	 * @param guildId - The Discord guild ID whose settings should be deleted.
	 * @returns `true` if a row was deleted, `false` if nothing was found.
	 */
	public async deleteGuildSettings(guildId: string): Promise<boolean> {
		const { rowCount } = await this.pool.query('DELETE FROM "guildSettings" WHERE "guildId" = $1', [guildId]);
		this.cache.delete(guildId);
		return Boolean(rowCount);
	}

	/**
	 * Updates one or more fields in a guild's settings row, then refreshes the cached copy.
	 * @param updates - An object containing `guildId` and any fields to update.
	 * @returns The updated GuildSettings instance, or `null` if the guild was not found.
	 */
	public async updateGuildSettings(updates: CreateGuildSettingsData): Promise<GuildSettings | null> {
		try {
			const settings = await updateRow<GuildSettings, CreateGuildSettingsData>(
				this.pool,
				'guildSettings',
				{ guildId: updates.guildId },
				writableSettings,
				updates,
			);
			this.cache.delete(updates.guildId);
			if (settings) this.cache.set(updates.guildId, settings);
			return settings;
		} catch (error) {
			this.logger.error(`Failed to update guild settings for guild ${updates.guildId}.`);
			throw error;
		}
	}
}
