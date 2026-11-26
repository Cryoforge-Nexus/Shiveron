import { Pool, type QueryResultRow } from 'pg';
import type { ShiveronLogger } from './ShiveronLogger.js';
import { getConfig } from '../utils/config.js';
import { migrations } from './migrations.js';

/** Owns the PostgreSQL connection pool and applies schema migrations at startup. */
export class Database {
	public readonly pool = new Pool({
		database: getConfig('DB_NAME'),
		user: getConfig('DB_USER'),
		password: getConfig('DB_PASS'),
		host: getConfig('DB_HOST'),
		port: Number(getConfig('DB_PORT')) || 5432,
		connectionTimeoutMillis: 5000,
	});

	/** @param logger - Receives database startup and pool errors. */
	public constructor(private readonly logger: ShiveronLogger) {
		this.pool.on('error', (error) => this.logger.error(`Database pool error: ${error.message}`));
	}

	/** Waits for PostgreSQL to accept connections, then applies pending schema migrations atomically. */
	public async connect(): Promise<void> {
		const client = await this.connectWithRetry();
		try {
			await client.query('BEGIN');
			await client.query('SELECT pg_advisory_xact_lock(2071173037)');
			await client.query('CREATE TABLE IF NOT EXISTS shiveron_migrations (version integer PRIMARY KEY)');
			const { rows } = await client.query<{ version: number }>('SELECT version FROM shiveron_migrations');
			const applied = new Set(rows.map(({ version }) => version));
			for (const [index, sql] of migrations.entries()) {
				const version = index + 1;
				if (applied.has(version)) continue;
				await client.query(sql);
				await client.query('INSERT INTO shiveron_migrations (version) VALUES ($1)', [version]);
			}
			await client.query('COMMIT');
			this.logger.info('Database connected and migrations checked.');
		} catch (error) {
			await client.query('ROLLBACK').catch(() => undefined);
			throw error;
		} finally {
			client.release();
		}
	}

	private async connectWithRetry() {
		for (;;) {
			try {
				return await this.pool.connect();
			} catch (error) {
				this.logger.warn(`Database connection failed. Retrying in 5s ... \n${error}`);
				await new Promise((resolve) => setTimeout(resolve, 5000));
			}
		}
	}
}

/**
 * Updates a row through an explicit allowlist of writable fields and returns its persisted state.
 * @param pool - The database connection pool.
 * @param table - The fixed application table name.
 * @param key - Fixed key columns and their parameterized values.
 * @param columns - The fixed set of writable column names.
 * @param patch - Values to update. Undefined fields are omitted and null fields are written as SQL NULL.
 * @returns The row after the update, or null if the key does not exist.
 */
export async function updateRow<Row extends QueryResultRow, Patch extends object>(
	pool: Pool,
	table: 'guildSettings' | 'infraction' | 'tempVoice',
	key: Readonly<Record<string, string | number>>,
	columns: readonly (keyof Patch & string)[],
	patch: Patch,
): Promise<Row | null> {
	const keys = Object.entries(key);
	const values: unknown[] = keys.map(([, value]) => value);
	const where = keys.map(([column], index) => `"${column}" = $${index + 1}`).join(' AND ');
	const assignments = columns.flatMap((column) => {
		const value = patch[column];
		return value === undefined ? [] : [`"${column}" = $${values.push(value)}`];
	});
	const sql = assignments.length
		? `UPDATE "${table}" SET ${assignments.join(', ')}, "updatedAt" = now() WHERE ${where} RETURNING *`
		: `SELECT * FROM "${table}" WHERE ${where} LIMIT 1`;
	const { rows } = await pool.query<Row>(sql, values);
	return rows[0] ?? null;
}
