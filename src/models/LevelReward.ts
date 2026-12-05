/** Persisted reward role granted at a level. A server holds at most one reward per level. */
export interface LevelRewardRow {
	guildId: string;
	level: number;
	roleId: string;
}
