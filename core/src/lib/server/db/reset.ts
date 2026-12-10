// `bun run db:reset` (03 §3): delete the dev database and build it again from the one baseline. No data is kept.
import { existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { OP_LEDGER_FILE, defaultDbPath, openDb } from './index';
import { runMigrations } from './migrate';

/** Why a reset of `target` is refused, or null when it may go ahead. */
function resetRefusal(target: string): string | null {
	if (process.env.NODE_ENV === 'production') return 'NODE_ENV is production';
	// The image sets DATA_DIR and not NODE_ENV, so its real database would pass as the dev one. Not /.dockerenv: CI runs in a container.
	if (process.env.ENCORE_IMAGE) return 'running inside the Encore image';
	if (resolve(target) !== resolve(defaultDbPath())) return `${target} is not the dev database (${defaultDbPath()})`;
	return null;
}

/** Deletes the dev database file and its WAL and SHM files, then applies the baseline. Throws, touching nothing, when refused. */
export function resetDevDb(target = defaultDbPath()): string {
	const refusal = resetRefusal(target);
	if (refusal) throw new Error(`db:reset refused: ${refusal}`);
	const path = resolve(target);
	// The op ledger's sidecar too: its ops belong to the database being thrown away.
	const sidecar = join(dirname(path), OP_LEDGER_FILE);
	for (const base of [path, sidecar])
		for (const file of [base, `${base}-wal`, `${base}-shm`]) if (existsSync(file)) rmSync(file);
	const { db, sqlite } = openDb(path);
	try {
		runMigrations(db);
	} finally {
		sqlite.close();
	}
	return path;
}
