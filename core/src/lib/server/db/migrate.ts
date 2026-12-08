// Apply migrations programmatically at boot (no separate migrate step in the container).
// Also exposes hydrate(): the boot-time read that seeds in-memory authoritative state.

import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DB } from './index';
import { IN_CONTAINER } from '../in-container';
import { eq } from 'drizzle-orm';
import { queueEntries, playbackState, modelProfile } from './schema';
import { DEFAULT_MODEL_PROFILE } from '../../contract';

/** This module's own directory, derived the one way that holds in BOTH runtimes it loads under. `import.meta.dir` is BUN-ONLY and undefined under vite's SSR transform (the `bun run dev` / --ui path), which broke every DB-backed route when this used it. `import.meta.url` is present in both, so it is what this derives from — a second Bun-only `import.meta` field here would reintroduce the bug. */
function moduleDir(): string {
	return dirname(fileURLToPath(import.meta.url));
}

/** Locate drizzle without depending on the CWD — a hardcoded './drizzle' only worked when launched from `.`, breaking `bun test` from the repo root. Walks up from this module until it finds the journal; ENCORE_MIGRATIONS_DIR overrides for a relocated folder. */
function findMigrationsDir(): string {
	const override = process.env.ENCORE_MIGRATIONS_DIR;
	if (override) return override;
	let dir = moduleDir();
	for (let i = 0; i < 8; i++) {
		const candidate = join(dir, 'drizzle');
		if (existsSync(join(candidate, 'meta', '_journal.json'))) return candidate;
		const parent = dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	return resolve('./drizzle'); // last resort: the old CWD-relative behaviour
}

/** Thrown at boot for a database made from another schema baseline; it is left exactly as it was. */
export class PreResetDatabaseError extends Error {}

/** The refusal, naming a folder the reader can act on: inside a container the database's own path is the container's,
 *  so it names the host side of the bind mount instead (docker/compose.yaml). */
export function preResetMessage(dbFile: string | null, inContainer: boolean): string {
	const folder = inContainer
		? 'the data path ./dev.sh compose prints (.encore/data in your Encore checkout, or $ENCORE_DATA_VOLUME if you set it)'
		: dbFile
			? dirname(dbFile)
			: 'the data folder';
	return (
		`This database was made from an older Encore schema, so this version can't open it. ` +
		`Delete the data folder (${folder}) and start Encore again to begin fresh. ` +
		'From a dev checkout, run `bun run db:reset` in core/ instead.'
	);
}

/**
 * Only a database with no tables at all is fresh. One whose first applied migration is not this `0000_baseline`, or
 * that has tables but no migration record, was made from another baseline (docs/SERVER.md#schema-and-migrations). Refuse it
 * before writing anything: drizzle orders by timestamp alone, so it would otherwise replay `CREATE TABLE`s over its
 * tables. Nothing is deleted; the message says how to start fresh.
 */
function refusePreResetDatabase(db: DB, migrationsFolder: string): void {
	const sqlite = db.$client;
	const tables = (
		sqlite.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as {
			name: string;
		}[]
	).map((t) => t.name);
	const first = tables.includes('__drizzle_migrations')
		? (sqlite.query('SELECT hash FROM __drizzle_migrations ORDER BY created_at, id LIMIT 1').get() as {
				hash: string;
			} | null)
		: null;
	if (
		first
			? first.hash === readMigrationFiles({ migrationsFolder })[0]?.hash
			: tables.every((t) => t === '__drizzle_migrations')
	)
		return;
	const main = (sqlite.query('PRAGMA database_list').all() as { name: string; file: string }[]).find(
		(d) => d.name === 'main'
	);
	throw new PreResetDatabaseError(preResetMessage(main?.file || null, IN_CONTAINER));
}

/** Run pending migrations, then seed the model profile row (D-15 B2) from DEFAULT_MODEL_PROFILE when it is missing.
 *  Idempotent: drizzle tracks applied migrations and the seed never overwrites a saved profile. */
/** Additive indexes made at boot, outside the baseline, so adding one refuses no existing database
 *  (docs/SERVER.md#schema-and-migrations). */
export const BOOT_INDEXES = [
	// Whole-table, as `lastChainJob` must see failed jobs and so cannot use the partial live-job index (#3907).
	'CREATE INDEX IF NOT EXISTS jobs_media_type_updated_idx ON jobs (media_id, job_type, updated_at)'
];

export function runMigrations(db: DB, migrationsFolder = findMigrationsDir()): void {
	refusePreResetDatabase(db, migrationsFolder);
	migrate(db, { migrationsFolder });
	for (const statement of BOOT_INDEXES) db.$client.run(statement);
	db.insert(modelProfile)
		.values({ id: 'default', profile: JSON.stringify(DEFAULT_MODEL_PROFILE) })
		.onConflictDoNothing()
		.run();
}

/** Boot-hydrate: read durable queue + playback rows back on startup for the state module to seed the
 *  authoritative in-memory representation. */
export function hydrate(
	db: DB,
	roomId: string
): {
	entries: (typeof queueEntries.$inferSelect)[];
	playback: typeof playbackState.$inferSelect | null;
} {
	// Queue is keyed by room: read only THIS room's entries, or boot would hydrate every room's queue
	// into one room's authoritative store.
	const entries = db.select().from(queueEntries).where(eq(queueEntries.roomId, roomId)).all();
	// Playback is keyed by room: read THIS room's row. A room that has never played has no row yet, so
	// null (the caller seeds boot defaults) is normal.
	const playback = db.select().from(playbackState).where(eq(playbackState.roomId, roomId)).all()[0] ?? null;
	return { entries, playback };
}
