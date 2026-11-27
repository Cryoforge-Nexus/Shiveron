import { GuildMember } from 'discord.js';
import type { TempVoice } from '../models/TempVoice.js';
import type { VoiceACL } from '../models/VoiceACL.js';
import type { Pool } from 'pg';
import { updateRow } from '../core/Database.js';
import type { ShiveronLogger } from '../core/ShiveronLogger.js';

/** Record key and fields accepted by temporary voice updates. */
export interface CreateTempVoiceData {
	guildId: string;
	ownerId: string;
	channelId?: string | null;
	channelControlMessageId?: string | null;
	channelName?: string;
	soundBoardEnabled?: boolean;
	streamsEnabled?: boolean;
	activitiesEnabled?: boolean;
	privateChannel?: boolean;
	messagesToKeep?: number | null;
	successorIds?: string[];
}

const writableVoiceFields = [
	'channelId',
	'channelControlMessageId',
	'channelName',
	'soundBoardEnabled',
	'streamsEnabled',
	'activitiesEnabled',
	'privateChannel',
	'messagesToKeep',
	'successorIds',
] as const;

/** Handles all database operations for temporary voice channels and their access control lists. */
export class VoiceService {
	private logger: ShiveronLogger;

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
	 * Retrieves an existing TempVoice record for the given owner, or creates one with defaults. Also fetches all VoiceACL entries associated with the owner in that guild.
	 * @param guildId - The Discord guild ID.
	 * @param owner - The GuildMember who owns (or will own) the temp channel.
	 * @returns An object with `tempVoice`, `voiceACL`, and `created` (`true` if the record was just created).
	 */
	public async createOrGetTempVoice(
		guildId: string,
		owner: GuildMember,
	): Promise<{ tempVoice: TempVoice; voiceACL: VoiceACL[]; created: boolean }> {
		try {
			for (;;) {
				const { rows } = await this.pool.query<TempVoice>(
					`INSERT INTO "tempVoice"
						("guildId", "ownerId", "channelName", "soundBoardEnabled", "streamsEnabled", "activitiesEnabled", "createdAt", "updatedAt")
					VALUES ($1, $2, $3, true, true, true, now(), now())
					ON CONFLICT ("guildId", "ownerId") DO NOTHING RETURNING *`,
					[guildId, owner.id, owner.displayName],
				);
				const inserted = rows[0];
				const tempVoice = inserted ?? (await this.getTempVoiceByPK(guildId, owner.id));
				if (!tempVoice) continue;
				const voiceACL = await this.getVoiceACLForTempVoice(guildId, owner.id);
				if (inserted)
					this.logger.debug(`Created settings temp voice for guild ${guildId} and user ${owner.id}.`);
				return { tempVoice, voiceACL, created: inserted !== undefined };
			}
		} catch (error) {
			this.logger.error(`Failed to create / get temp voice for guild ${guildId} and user ${owner.id}.`);
			throw error;
		}
	}

	/**
	 * Looks up a TempVoice record by its active Discord channel ID within a guild.
	 * @param guildId - The Discord guild ID.
	 * @param channelId - The ID of the active voice channel.
	 * @returns The TempVoice instance, or `null` if not found.
	 */
	public async findTempVoiceInGuild(guildId: string, channelId: string): Promise<TempVoice | null> {
		const { rows } = await this.pool.query<TempVoice>(
			'SELECT * FROM "tempVoice" WHERE "guildId" = $1 AND "channelId" = $2 LIMIT 1',
			[guildId, channelId],
		);
		return rows[0] ?? null;
	}

	/**
	 * Fetches a TempVoice record by its composite primary key (guild + owner).
	 * @param guildId - The Discord guild ID.
	 * @param ownerId - The Discord user ID of the channel owner.
	 * @returns The TempVoice instance, or `null` if not found.
	 */
	public async getTempVoiceByPK(guildId: string, ownerId: string): Promise<TempVoice | null> {
		const { rows } = await this.pool.query<TempVoice>(
			'SELECT * FROM "tempVoice" WHERE "guildId" = $1 AND "ownerId" = $2 LIMIT 1',
			[guildId, ownerId],
		);
		return rows[0] ?? null;
	}

	/**
	 * Fetches a TempVoice record by its active Discord channel ID alone.
	 * @param channelId - The ID of the active voice channel.
	 * @returns The TempVoice instance, or `null` if not found.
	 */
	public async getTempVoiceByChannelId(channelId: string): Promise<TempVoice | null> {
		const { rows } = await this.pool.query<TempVoice>('SELECT * FROM "tempVoice" WHERE "channelId" = $1 LIMIT 1', [
			channelId,
		]);
		return rows[0] ?? null;
	}

	/**
	 * Atomically clears the active channel link while preserving its owner's saved preferences.
	 * @param guildId - Guild where the voice channel was deleted.
	 * @param channelId - ID of the deleted voice channel.
	 * @returns The owner whose active link was cleared, or null when no link remains.
	 */
	public async clearDeletedTempChannel(guildId: string, channelId: string): Promise<string | null> {
		const { rows } = await this.pool.query<Pick<TempVoice, 'ownerId'>>(
			`UPDATE "tempVoice"
			SET "channelId" = NULL, "channelControlMessageId" = NULL, "successorIds" = '{}', "updatedAt" = now()
			WHERE "guildId" = $1 AND "channelId" = $2
			RETURNING "ownerId"`,
			[guildId, channelId],
		);
		return rows[0]?.ownerId ?? null;
	}

	/**
	 * Deletes a TempVoice record and all associated VoiceACL entries for the given owner in a guild.
	 * @param guildId - The Discord guild ID.
	 * @param ownerId - The Discord user ID of the channel owner.
	 * @returns `true` if the TempVoice record was deleted, `false` if it was not found.
	 */
	public async deleteTempVoice(guildId: string, ownerId: string): Promise<boolean> {
		const { rowCount } = await this.pool.query(
			`WITH removed_access AS (DELETE FROM "voiceACL" WHERE "guildId" = $1 AND "ownerId" = $2)
			DELETE FROM "tempVoice" WHERE "guildId" = $1 AND "ownerId" = $2`,
			[guildId, ownerId],
		);
		return Boolean(rowCount);
	}

	/**
	 * Updates specific fields of an existing TempVoice record.
	 * @param updates - An object containing `guildId` and `ownerId` (used to locate the record) plus any fields to update.
	 * @returns The updated TempVoice instance, or `null` if the record was not found.
	 */
	public async updateTempVoice(updates: CreateTempVoiceData): Promise<TempVoice | null> {
		try {
			return await updateRow<TempVoice, CreateTempVoiceData>(
				this.pool,
				'tempVoice',
				{ guildId: updates.guildId, ownerId: updates.ownerId },
				writableVoiceFields,
				updates,
			);
		} catch (error) {
			this.logger.error(
				`Failed to update temp voice with guild id ${updates.guildId} and owner id ${updates.ownerId}.`,
			);
			throw error;
		}
	}

	/**
	 * Creates a new VoiceACL entry for a member, or updates their access if an entry already exists.
	 * @param guildId - The Discord guild ID.
	 * @param ownerId - The Discord user ID of the channel owner.
	 * @param memberId - The Discord user ID of the member whose access is being set.
	 * @param hasAccess - `true` to whitelist the member, `false` to blacklist them.
	 * @returns The created or updated VoiceACL instance, or `null` on failure.
	 */
	public async createOrUpdateVoiceACL(
		guildId: string,
		ownerId: string,
		memberId: string,
		hasAccess: boolean,
	): Promise<VoiceACL | null> {
		try {
			const { rows } = await this.pool.query<VoiceACL>(
				`INSERT INTO "voiceACL" ("guildId", "ownerId", "memberId", "hasAccess", "createdAt", "updatedAt")
				VALUES ($1, $2, $3, $4, now(), now())
				ON CONFLICT ("guildId", "ownerId", "memberId") DO UPDATE SET "hasAccess" = excluded."hasAccess", "updatedAt" = now()
				RETURNING *`,
				[guildId, ownerId, memberId, hasAccess],
			);
			return rows[0] ?? null;
		} catch (error) {
			this.logger.error('Failed to create new VoiceACL');
			throw error;
		}
	}

	/**
	 * Returns all VoiceACL entries for a given owner's temp channel in a guild.
	 * @param guildId - The Discord guild ID.
	 * @param ownerId - The Discord user ID of the channel owner.
	 */
	public async getVoiceACLForTempVoice(guildId: string, ownerId: string): Promise<VoiceACL[]> {
		const { rows } = await this.pool.query<VoiceACL>(
			'SELECT * FROM "voiceACL" WHERE "guildId" = $1 AND "ownerId" = $2',
			[guildId, ownerId],
		);
		return rows;
	}

	/**
	 * Fetches a single VoiceACL entry for a specific member in an owner's channel.
	 * @param guildId - The Discord guild ID.
	 * @param ownerId - The Discord user ID of the channel owner.
	 * @param memberId - The Discord user ID of the member.
	 * @returns The VoiceACL instance, or `null` if not found.
	 */
	public async getVoiceACL(guildId: string, ownerId: string, memberId: string): Promise<VoiceACL | null> {
		const { rows } = await this.pool.query<VoiceACL>(
			'SELECT * FROM "voiceACL" WHERE "guildId" = $1 AND "ownerId" = $2 AND "memberId" = $3',
			[guildId, ownerId, memberId],
		);
		return rows[0] ?? null;
	}

	/**
	 * Updates the `hasAccess` value for an existing VoiceACL entry.
	 * @param guildId - The Discord guild ID.
	 * @param ownerId - The Discord user ID of the channel owner.
	 * @param memberId - The Discord user ID of the member.
	 * @param hasAccess - The new access value to set.
	 * @returns The updated VoiceACL instance, or `null` if not found.
	 */
	public async updateVoiceACL(
		guildId: string,
		ownerId: string,
		memberId: string,
		hasAccess: boolean,
	): Promise<VoiceACL | null> {
		try {
			const { rows } = await this.pool.query<VoiceACL>(
				'UPDATE "voiceACL" SET "hasAccess" = $4, "updatedAt" = now() WHERE "guildId" = $1 AND "ownerId" = $2 AND "memberId" = $3 RETURNING *',
				[guildId, ownerId, memberId, hasAccess],
			);
			return rows[0] ?? null;
		} catch (error) {
			this.logger.error(
				`Failed to update voice access list with guild id ${guildId}, owner id ${ownerId} and member id ${memberId}.`,
			);
			throw error;
		}
	}

	/**
	 * Removes a VoiceACL entry for a specific member from an owner's channel.
	 * @param guildId - The Discord guild ID.
	 * @param ownerId - The Discord user ID of the channel owner.
	 * @param memberId - The Discord user ID of the member to remove.
	 * @returns `true` if the entry was deleted, `false` if it was not found.
	 */
	public async deleteVoiceACL(guildId: string, ownerId: string, memberId: string): Promise<boolean> {
		const { rowCount } = await this.pool.query(
			'DELETE FROM "voiceACL" WHERE "guildId" = $1 AND "ownerId" = $2 AND "memberId" = $3',
			[guildId, ownerId, memberId],
		);
		return Boolean(rowCount);
	}
}
