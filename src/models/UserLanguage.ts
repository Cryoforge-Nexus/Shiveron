import { DataTypes, Model, type Sequelize } from 'sequelize';

interface UserLanguageAttributes {
	userId: string;
	locale: string;
}

/** Persists each user's preferred language for bot replies. */
export class UserLanguage extends Model<UserLanguageAttributes> implements UserLanguageAttributes {
	declare userId: string;
	declare locale: string;

	/**
	 * Defines the user language table.
	 * @param sequelize - The connection that owns the table.
	 */
	public static initialize(sequelize: Sequelize): void {
		UserLanguage.init(
			{
				userId: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
				locale: { type: DataTypes.STRING, allowNull: false },
			},
			{ sequelize, tableName: 'userLanguages', timestamps: false },
		);
	}
}
