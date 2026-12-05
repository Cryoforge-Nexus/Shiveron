/** Persisted per-member XP row. Level and rank are derived from these totals, never stored. */
export interface MemberLevel {
	guildId: string;
	userId: string;
	chatXp: number;
	voiceXp: number;
	/** Eligible time in voice, muted time included, in seconds. */
	voiceSeconds: number;
}
