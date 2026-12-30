// The token a machine presents to the lists service (#6104), as the worker's to core (docs/SERVER.md#the-worker-token):
// a set ENCORE_LISTS_TOKEN wins, else `auth/lists-token`, made on first boot from 32 random bytes. Bearer header
// only, compared in constant time, never logged.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/** As the worker token's floor: a shorter one is one a LAN device could guess. */
export const LISTS_TOKEN_MIN = 24;

type Env = Record<string, string | undefined>;

/** Control and format characters dropped and the ends trimmed, as core cleans its secrets. */
const clean = (raw: string | null | undefined) => (raw ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
const length = (s: string) => [...s].length;

/** ENCORE_LISTS_TOKEN_FILE, else `auth/lists-token` beside the service's data directory. */
export function tokenFile(env: Env): string {
	return resolve(
		env.ENCORE_LISTS_TOKEN_FILE?.trim() || resolve(env.ENCORE_LISTS_DATA ?? './data', '..', 'auth', 'lists-token')
	);
}

/**
 * The token every request must present, and a note for the boot log that names the file, never the token. Throws
 * when ENCORE_LISTS_TOKEN is set but too short or invisible: the service refuses to start rather than run on it.
 * The file is 0600 in a 0700 directory, readable by this user only: core reads it as the same user (compose runs both
 * from one image as `bun`; dev.sh runs both as you).
 */
export function resolveToken(env: Env): { token: string; note: string | null } {
	const raw = env.ENCORE_LISTS_TOKEN;
	const fromEnv = clean(raw);
	if (raw?.trim() && length(fromEnv) < LISTS_TOKEN_MIN)
		throw new Error(
			`ENCORE_LISTS_TOKEN is ${length(fromEnv)} characters; it must be at least ${LISTS_TOKEN_MIN}. Make one with \`openssl rand -base64 24\`.`
		);
	if (fromEnv) return { token: fromEnv, note: null };
	const file = tokenFile(env);
	mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
	let saved: string | null = null;
	try {
		saved = clean(readFileSync(file, 'utf8'));
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
	}
	if (saved !== null && length(saved) >= LISTS_TOKEN_MIN) return { token: saved, note: `lists token: ${file}` };
	// Missing, or empty or short (a hand edit): make one, whole or not at all.
	const token = randomBytes(32).toString('base64url');
	const tmp = `${file}.tmp-${process.pid}`;
	try {
		writeFileSync(tmp, `${token}\n`, { mode: 0o600 });
		if (saved === null) linkSync(tmp, file);
		else renameSync(tmp, file);
	} finally {
		try {
			unlinkSync(tmp);
		} catch {
			// renamed into place, or never written
		}
	}
	return { token, note: `lists token: made ${file}` };
}

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Whether a request carries the token as `Authorization: Bearer <token>`. A query string would land in a log. */
export function presents(headers: Headers, expected: string): boolean {
	const presented = headers.get('authorization')?.match(/^Bearer +(.+)$/i)?.[1];
	return presented !== undefined && timingSafeEqual(digest(presented), digest(expected));
}
