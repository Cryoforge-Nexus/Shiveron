/** Persisted GuildSettings row returned by PostgreSQL. */
export interface GuildSettings {
	guildId: string;
	joinChannelId: string | null;
	joinMessage: string | null;
	leaveChannelId: string | null;
	leaveMessage: string | null;
	logsChannelId: string | null;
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
	readonly createdAt: Date;
	readonly updatedAt: Date;
}
