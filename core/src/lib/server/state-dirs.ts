// The folders core must be able to write before it boots: its database's and, on the local store, the media
// ones. Checked up front because the failures they cause read as something else: an unwritable data folder is a
// bare `SQLITE_CANTOPEN`, and an unwritable media folder boots fine and fails every song later (#1438).
// Relative imports only: server.ts loads this outside SvelteKit.
import { accessSync, constants, existsSync, mkdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { DB_FILE, dataDir } from './db/index';
import { audioDir, derivedDir, mediaRoot, metaDir } from './media/paths';
import { resolveMediaStoreConfig } from './media/store';

type Env = Record<string, string | undefined>;
type Who = { uid: number; gid: number; inContainer: boolean };

/** Why this process cannot write `dir` (or one of `files` already in it), as an errno code, or null when it can. */
export function unwritable(dir: string, files: string[] = []): string | null {
	try {
		mkdirSync(dir, { recursive: true });
		accessSync(dir, constants.W_OK | constants.X_OK);
		for (const f of files) {
			const path = join(dir, f);
			if (existsSync(path)) accessSync(path, constants.R_OK | constants.W_OK);
		}
		return null;
	} catch (e) {
		return (e as NodeJS.ErrnoException).code ?? 'EACCES';
	}
}

/** One line naming the folder, who core runs as, and the command that fixes it. */
export function unwritableMessage(what: 'data' | 'media', dir: string, code: string, who: Who): string {
	const head = `cannot write its ${what} folder ${dir} (${code}): core runs as uid ${who.uid}, gid ${who.gid}.`;
	if (!who.inContainer) return `${head} Fix: sudo chown -R ${who.uid}:${who.gid} ${dir}`;
	const volume = what === 'data' ? 'ENCORE_DATA_VOLUME' : 'ENCORE_MEDIA_VOLUME';
	return (
		`${head} It is a bind mount, so fix the HOST folder: sudo chown -R ${who.uid}:${who.gid} <folder> ` +
		`(the ${what} path ./dev.sh compose prints: .encore/${what} in the repo unless ENCORE_HOME or ${volume} ` +
		`in docker/.env says otherwise), then start again.`
	);
}

/** Every folder core needs and cannot write, one message each; empty when all is well. */
export function stateDirProblems(env: Env, who: Who): string[] {
	const dirs: ['data' | 'media', string, string[]][] = [];
	if (env.ENCORE_EPHEMERAL !== '1') {
		dirs.push(['data', resolve(dataDir()), [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`]]);
	}
	if (resolveMediaStoreConfig(env).kind === 'local') {
		for (const dir of new Set([mediaRoot(), audioDir(), derivedDir(), metaDir()])) dirs.push(['media', dir, []]);
	}
	const problems: string[] = [];
	const failed: string[] = [];
	for (const [what, dir, files] of dirs) {
		// A class folder under one already named fails for the same reason, and the same chown -R fixes it.
		if (failed.some((f) => dir.startsWith(f + sep))) continue;
		const code = unwritable(dir, files);
		if (!code) continue;
		failed.push(dir);
		problems.push(unwritableMessage(what, dir, code, who));
	}
	return problems;
}
