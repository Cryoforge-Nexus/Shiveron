import type { LevelUpAnnouncementMode } from '../utils/constants.js';

/** Persisted GuildSettings row returned by PostgreSQL. */
export interface GuildSettings {
	guildId: string;
	joinChannelId: string | null;
	joinMessage: string | null;
	leaveChannelId: string | null;
	leaveMessage: string | null;
	logsChannelId: string | null;
	messageLogChannelId: string | null;
	voiceLogChannelId: string | null;
	memberLogChannelId: string | null;
	roleLogChannelId: string | null;
	moderationLogChannelId: string | null;
	serverLogChannelId: string | null;
	levelingLogChannelId: string | null;
	tempChannelId: string | null;
	maxWarnings: number | null;
	lang: string;
	autoTranslate: boolean;
	autoTranslateBlacklist: string[] | null;
	autoTranslateUserBlacklist: string[] | null;
	autoTranslateRoleBlacklist: string[] | null;
	boostChannelId: string | null;
	boostMessage: string | null;
	banChannelId: string | null;
	banMessage: string | null;
	levelingEnabled: boolean;
	levelUpMode: LevelUpAnnouncementMode;
	levelUpChannelId: string | null;
	levelRewardsStack: boolean;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}
