import { randomInt } from 'node:crypto';
import { PermissionFlagsBits, type Guild, type GuildBasedChannel, type GuildMember, type Message } from 'discord.js';
import type { Pool } from 'pg';
import type { I18N } from '../core/I18N.js';
import type { ShiveronLogger } from '../core/ShiveronLogger.js';
import type { GuildSettings } from '../models/GuildSettings.js';
import type { LevelRewardRow } from '../models/LevelReward.js';
import type { MemberLevel } from '../models/MemberLevel.js';
import {
	LEVELING_CHAT_COOLDOWN_MS,
	LEVELING_CHAT_XP_MAX,
	LEVELING_CHAT_XP_MIN,
	LEVELING_VOICE_TICK_MS,
	MS_PER_SECOND,
} from '../utils/constants.js';
import { levelFromXp, planRewardRoles, voiceXpAwards, type VoiceParticipant } from '../utils/leveling.js';
import type { ActivityLogService } from './ActivityLogService.js';
import type { GuildSettingsService } from './GuildSettingsService.js';

/** XP to add to one member in one write. */
export interface XpGain {
	userId: string;
	chatXp: number;
	voiceXp: number;
	voiceSeconds: number;
}

/** Total XP of a member around a write, used to detect level-ups. */
export interface XpResult {
	userId: string;
	before: number;
	after: number;
}

/** A member's XP with their position in the server ranking. */
export interface MemberStats extends MemberLevel {
	/** One more than the number of members holding more total XP. */
	rank: number;
}

/** Which XP column a leaderboard orders by. */
export type LeaderboardKind = 'chat' | 'voice';

/** One leaderboard line. */
export type LeaderboardEntry = Pick<MemberLevel, 'userId' | 'chatXp' | 'voiceXp'>;

const leaderboardColumns = { chat: '"chatXp"', voice: '"voiceXp"' } as const satisfies Record<LeaderboardKind, string>;

/**
 * Owns member XP, reward roles and level-up announcements.
 *
 * Only total XP is stored; levels are derived on read. Chat XP is granted per message behind an in-memory cooldown, which a restart merely resets. Voice XP is granted by a periodic tick over the voice states discord.js already caches, so nothing about who is in voice needs rebuilding after a restart. Every write is an atomic increment, so concurrent grants cannot lose updates.
 */
export class LevelingService {
	private readonly chatCooldowns = new Map<string, number>();
	private ticking = false;

	/**
	 * @param pool - PostgreSQL connection pool.
	 * @param guildSettingsService - Source of the cached per-guild leveling configuration.
	 * @param i18n - Locale bundles for announcements and audit log reasons.
	 * @param activityLog - Destination for the level-up activity records.
	 * @param logger - Logger instance used to report operations and errors.
	 */
	public constructor(
		private readonly pool: Pool,
		private readonly guildSettingsService: GuildSettingsService,
		private readonly i18n: I18N,
		private readonly activityLog: Pick<ActivityLogService, 'publish'>,
		private readonly logger: ShiveronLogger,
	) {}

	/**
	 * Credits chat XP for a message when leveling is enabled, the author is off cooldown and the message came from a person in a server. Failures are logged and never propagate, so leveling cannot disturb the handlers that call it.
	 * @param message - The newly created message.
	 */
	public async awardMessageXp(message: Message): Promise<void> {
		if (!message.inGuild() || message.author.bot || message.webhookId || message.system) return;
		try {
			const settings = await this.guildSettingsService.createOrGetGuildSettings(message.guildId);
			if (!settings.levelingEnabled) return;

			// The cooldown is claimed before the write so two simultaneous messages cannot both be paid.
			const key = `${message.guildId}:${message.author.id}`;
			const now = Date.now();
			const last = this.chatCooldowns.get(key);
			if (last !== undefined && now - last < LEVELING_CHAT_COOLDOWN_MS) return;
			this.chatCooldowns.set(key, now);

			const gain = {
				userId: message.author.id,
				chatXp: randomInt(LEVELING_CHAT_XP_MIN, LEVELING_CHAT_XP_MAX + 1),
			};
			await this.awardXp(
				message.guild,
				settings,
				[{ ...gain, voiceXp: 0, voiceSeconds: 0 }],
				() => message.channel,
			);
		} catch (error) {
			this.logger.error(`Failed to award chat XP for message ${message.id}: ${error}`);
		}
	}

	/**
	 * Credits one tick of voice XP to every eligible member of every leveling-enabled server, then drops expired chat cooldowns. A tick that starts while the previous one is still running is skipped.
	 * @param guilds - The servers the bot is in.
	 */
	public async tickVoice(guilds: Iterable<Guild>): Promise<void> {
		if (this.ticking) return;
		this.ticking = true;
		try {
			this.pruneChatCooldowns();
			for (const guild of guilds) {
				try {
					await this.awardVoiceXp(guild);
				} catch (error) {
					this.logger.error(`Failed to award voice XP in guild ${guild.id}: ${error}`);
				}
			}
		} finally {
			this.ticking = false;
		}
	}

	/**
	 * Re-applies reward roles to a returning member, so leaving never costs a role. Does nothing when leveling is off or the member has no level.
	 * @param member - The member who just joined.
	 */
	public async restoreRewards(member: GuildMember): Promise<void> {
		if (member.user.bot) return;
		try {
			const settings = await this.guildSettingsService.createOrGetGuildSettings(member.guild.id);
			if (!settings.levelingEnabled) return;
			const { chatXp, voiceXp } = await this.getMemberStats(member.guild.id, member.id);
			const level = levelFromXp(chatXp + voiceXp);
			if (level > 0) await this.syncRewardRoles(member, level, settings);
		} catch (error) {
			this.logger.error(`Failed to restore level rewards for member ${member.id}: ${error}`);
		}
	}

	/**
	 * Brings a member's reward roles in line with their level and the server's stacking mode. A role that no longer exists, is managed by an integration or sits at or above the bot's highest role is skipped, and a failed edit is logged and left for the member's next level-up.
	 * @param member - The member to update.
	 * @param level - The member's current level.
	 * @param settings - The server's leveling configuration.
	 * @returns The roles that were granted.
	 */
	public async syncRewardRoles(member: GuildMember, level: number, settings: GuildSettings): Promise<string[]> {
		const rewards = await this.getRewards(member.guild.id);
		if (!rewards.length) return [];
		const me = member.guild.members.me;
		if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
			this.logger.warn(`Cannot grant level rewards in guild ${member.guild.id}: Manage Roles is missing.`);
			return [];
		}
		const plan = planRewardRoles(rewards, level, settings.levelRewardsStack, new Set(member.roles.cache.keys()));
		const assignable = (roleId: string): boolean => {
			const role = member.guild.roles.cache.get(roleId);
			return role !== undefined && !role.managed && role.comparePositionTo(me.roles.highest) < 0;
		};
		const add = plan.add.filter(assignable);
		// Never strip the lower reward when the new one cannot be granted, or the member would end up with neither.
		const remove = add.length < plan.add.length ? [] : plan.remove.filter(assignable);
		if (add.length < plan.add.length) {
			this.logger.warn(
				`Some level reward roles in guild ${member.guild.id} are missing or above the bot's role.`,
			);
		}
		const reason = this.i18n.getTranslator(settings.lang)('leveling.audit_reason', { level });
		try {
			if (add.length) await member.roles.add(add, reason);
			if (remove.length) await member.roles.remove(remove, reason);
			return add;
		} catch (error) {
			this.logger.warn(`Failed to update level reward roles for member ${member.id}: ${error}`);
			return [];
		}
	}

	/**
	 * Atomically adds XP, creating rows for members seen for the first time.
	 * @param guildId - The server the XP belongs to.
	 * @param gains - XP per member. Repeated members are merged.
	 * @returns Each member's total XP before and after the write.
	 */
	public async addXp(guildId: string, gains: readonly XpGain[]): Promise<XpResult[]> {
		const merged = new Map<string, XpGain>();
		for (const gain of gains) {
			const existing = merged.get(gain.userId);
			merged.set(gain.userId, {
				userId: gain.userId,
				chatXp: (existing?.chatXp ?? 0) + gain.chatXp,
				voiceXp: (existing?.voiceXp ?? 0) + gain.voiceXp,
				voiceSeconds: (existing?.voiceSeconds ?? 0) + gain.voiceSeconds,
			});
		}
		const list = [...merged.values()];
		if (!list.length) return [];
		const { rows } = await this.pool.query<Pick<MemberLevel, 'userId' | 'chatXp' | 'voiceXp'>>(
			`INSERT INTO "memberLevel" ("guildId", "userId", "chatXp", "voiceXp", "voiceSeconds")
			SELECT $1::varchar, gain.id, gain.chat, gain.voice, gain.seconds
			FROM unnest($2::varchar[], $3::int[], $4::int[], $5::int[]) AS gain(id, chat, voice, seconds)
			ON CONFLICT ("guildId", "userId") DO UPDATE SET
				"chatXp" = "memberLevel"."chatXp" + EXCLUDED."chatXp",
				"voiceXp" = "memberLevel"."voiceXp" + EXCLUDED."voiceXp",
				"voiceSeconds" = "memberLevel"."voiceSeconds" + EXCLUDED."voiceSeconds"
			RETURNING "userId", "chatXp", "voiceXp"`,
			[
				guildId,
				list.map((gain) => gain.userId),
				list.map((gain) => gain.chatXp),
				list.map((gain) => gain.voiceXp),
				list.map((gain) => gain.voiceSeconds),
			],
		);
		return rows.flatMap(({ userId, chatXp, voiceXp }) => {
			const gain = merged.get(userId);
			return gain
				? [{ userId, before: chatXp + voiceXp - gain.chatXp - gain.voiceXp, after: chatXp + voiceXp }]
				: [];
		});
	}

	/**
	 * Reads a member's XP and ranking. A member with no row has zero XP.
	 * @param guildId - The server to look in.
	 * @param userId - The member to look up.
	 * @returns The member's XP and one-based rank by total XP.
	 */
	public async getMemberStats(guildId: string, userId: string): Promise<MemberStats> {
		const { rows } = await this.pool.query<MemberLevel>(
			'SELECT * FROM "memberLevel" WHERE "guildId" = $1 AND "userId" = $2',
			[guildId, userId],
		);
		const row = rows[0] ?? { guildId, userId, chatXp: 0, voiceXp: 0, voiceSeconds: 0 };
		const { rows: ranks } = await this.pool.query<{ rank: number }>(
			'SELECT count(*)::int + 1 AS rank FROM "memberLevel" WHERE "guildId" = $1 AND "chatXp" + "voiceXp" > $2',
			[guildId, row.chatXp + row.voiceXp],
		);
		return { ...row, rank: ranks[0]?.rank ?? 1 };
	}

	/**
	 * Lists the members with the most XP of one kind.
	 * @param guildId - The server to rank.
	 * @param kind - Which XP column to order by.
	 * @param limit - Maximum entries to return.
	 * @returns Members with more than zero of that XP, highest first.
	 */
	public async getLeaderboard(guildId: string, kind: LeaderboardKind, limit: number): Promise<LeaderboardEntry[]> {
		const column = leaderboardColumns[kind];
		const { rows } = await this.pool.query<LeaderboardEntry>(
			`SELECT "userId", "chatXp", "voiceXp" FROM "memberLevel" WHERE "guildId" = $1 AND ${column} > 0 ORDER BY ${column} DESC, "userId" LIMIT $2`,
			[guildId, limit],
		);
		return rows;
	}

	/**
	 * Deletes a member's XP, for example after a ban.
	 * @param guildId - The server the member belongs to.
	 * @param userId - The member whose XP is removed.
	 */
	public async deleteMember(guildId: string, userId: string): Promise<void> {
		await this.pool.query('DELETE FROM "memberLevel" WHERE "guildId" = $1 AND "userId" = $2', [guildId, userId]);
		this.chatCooldowns.delete(`${guildId}:${userId}`);
	}

	/**
	 * Deletes all XP and rewards of a server the bot has left.
	 * @param guildId - The server being removed.
	 */
	public async deleteGuild(guildId: string): Promise<void> {
		await this.pool.query('DELETE FROM "memberLevel" WHERE "guildId" = $1', [guildId]);
		await this.pool.query('DELETE FROM "levelReward" WHERE "guildId" = $1', [guildId]);
	}

	/**
	 * Lists a server's reward roles.
	 * @param guildId - The server to read.
	 * @returns Rewards ordered from the lowest level to the highest.
	 */
	public async getRewards(guildId: string): Promise<LevelRewardRow[]> {
		const { rows } = await this.pool.query<LevelRewardRow>(
			'SELECT "guildId", level, "roleId" FROM "levelReward" WHERE "guildId" = $1 ORDER BY level',
			[guildId],
		);
		return rows;
	}

	/**
	 * Sets the reward role for a level, replacing any reward already there.
	 * @param guildId - The server being configured.
	 * @param level - The level that grants the role.
	 * @param roleId - The role granted.
	 */
	public async setReward(guildId: string, level: number, roleId: string): Promise<void> {
		await this.pool.query(
			'INSERT INTO "levelReward" ("guildId", level, "roleId") VALUES ($1, $2, $3) ON CONFLICT ("guildId", level) DO UPDATE SET "roleId" = EXCLUDED."roleId"',
			[guildId, level, roleId],
		);
	}

	/**
	 * Removes the reward at a level. Members keep roles they already hold.
	 * @param guildId - The server being configured.
	 * @param level - The level whose reward is removed.
	 * @returns Whether a reward existed.
	 */
	public async removeReward(guildId: string, level: number): Promise<boolean> {
		const { rowCount } = await this.pool.query('DELETE FROM "levelReward" WHERE "guildId" = $1 AND level = $2', [
			guildId,
			level,
		]);
		return Boolean(rowCount);
	}

	/**
	 * Removes every reward that grants a role, for use when Discord deletes that role.
	 * @param guildId - The server the role belonged to.
	 * @param roleId - The deleted role.
	 */
	public async removeRewardsForRole(guildId: string, roleId: string): Promise<void> {
		await this.pool.query('DELETE FROM "levelReward" WHERE "guildId" = $1 AND "roleId" = $2', [guildId, roleId]);
	}

	private pruneChatCooldowns(): void {
		const cutoff = Date.now() - LEVELING_CHAT_COOLDOWN_MS;
		for (const [key, grantedAt] of this.chatCooldowns) {
			if (grantedAt <= cutoff) this.chatCooldowns.delete(key);
		}
	}

	private async awardVoiceXp(guild: Guild): Promise<void> {
		const settings = await this.guildSettingsService.getGuildSettingsById(guild.id);
		if (!settings?.levelingEnabled) return;
		const participants: VoiceParticipant[] = [];
		for (const state of guild.voiceStates.cache.values()) {
			if (!state.channelId || !state.member) continue;
			participants.push({
				userId: state.id,
				channelId: state.channelId,
				bot: state.member.user.bot,
				deafened: state.deaf === true,
				muted: state.mute === true,
			});
		}
		const awards = voiceXpAwards(participants, guild.afkChannelId);
		const channelIds = new Map(awards.map((award) => [award.userId, award.channelId]));
		await this.awardXp(
			guild,
			settings,
			awards.map((award) => ({
				userId: award.userId,
				chatXp: 0,
				voiceXp: award.xp,
				voiceSeconds: LEVELING_VOICE_TICK_MS / MS_PER_SECOND,
			})),
			(userId) => {
				const channelId = channelIds.get(userId);
				return channelId ? guild.channels.cache.get(channelId) : undefined;
			},
		);
	}

	private async awardXp(
		guild: Guild,
		settings: GuildSettings,
		gains: readonly XpGain[],
		activeChannel: (userId: string) => GuildBasedChannel | undefined,
	): Promise<void> {
		for (const { userId, before, after } of await this.addXp(guild.id, gains)) {
			const level = levelFromXp(after);
			if (level <= levelFromXp(before)) continue;
			try {
				await this.handleLevelUp(guild, settings, userId, level, activeChannel(userId));
			} catch (error) {
				this.logger.error(`Failed to process the level-up of member ${userId} in guild ${guild.id}: ${error}`);
			}
		}
	}

	private async handleLevelUp(
		guild: Guild,
		settings: GuildSettings,
		userId: string,
		level: number,
		activeChannel: GuildBasedChannel | undefined,
	): Promise<void> {
		const member = guild.members.cache.get(userId) ?? (await guild.members.fetch(userId).catch(() => null));
		const granted = member ? await this.syncRewardRoles(member, level, settings) : [];
		await this.activityLog.publish(
			guild,
			'leveling',
			'level_up',
			(t) =>
				[
					t('activity_log.detail.level_up', { user: userId, level }),
					...(granted.length
						? [
								t('activity_log.detail.level_rewards', {
									roles: granted.map((id) => `<@&${id}>`).join(', '),
								}),
							]
						: []),
				].join('\n'),
			{ author: member?.user ?? null },
		);

		const channel =
			settings.levelUpMode === 'active'
				? activeChannel
				: settings.levelUpMode === 'channel' && settings.levelUpChannelId
					? guild.channels.cache.get(settings.levelUpChannelId)
					: undefined;
		const me = guild.members.me;
		if (!channel?.isSendable() || !me) return;
		if (!channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
			this.logger.debug(`Cannot announce a level-up in channel ${channel.id} of guild ${guild.id}.`);
			return;
		}
		const t = this.i18n.getTranslator(settings.lang);
		const vars = { user: `<@${userId}>`, level, roles: granted.map((roleId) => `<@&${roleId}>`).join(', ') };
		await channel.send({
			content: t(granted.length ? 'leveling.announce.reward' : 'leveling.announce.level_up', vars),
			allowedMentions: { parse: [] },
		});
	}
}
