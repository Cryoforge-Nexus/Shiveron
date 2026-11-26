/** Persisted TempVoice row returned by PostgreSQL. */
export interface TempVoice {
	guildId: string;
	ownerId: string;
	channelId: string | null;
	channelControlMessageId: string | null;
	channelName: string;
	soundBoardEnabled: boolean;
	streamsEnabled: boolean;
	activitiesEnabled: boolean;
	privateChannel: boolean;
	messagesToKeep: number | null;
	successorIds: string[];
	readonly createdAt: Date;
	readonly updatedAt: Date;
}
