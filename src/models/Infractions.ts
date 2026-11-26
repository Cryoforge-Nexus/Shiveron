/** Persisted Infraction row returned by PostgreSQL. */
export interface Infraction {
	id: number;
	userId: string;
	guildId: string;
	enforcerId: string;
	type: string;
	reason: string | null;
	endDate: Date | null;
	ended: boolean | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}
