/** Persisted VoiceACL row returned by PostgreSQL. */
export interface VoiceACL {
	guildId: string;
	ownerId: string;
	memberId: string;
	hasAccess: boolean;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}
