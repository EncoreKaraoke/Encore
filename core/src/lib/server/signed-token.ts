// The one signer for short-lived server tokens (03 D-08 playlist restore; D-04 line undo reuses it, ENC-API-021):
// HMAC-SHA256 over a JSON payload, with a purpose, an expiry and single use. See docs/SERVER.md#signed-tokens.
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

interface Envelope {
	/** What the token is for, so one kind can never be spent as another. */
	use: string;
	jti: string;
	exp: number;
	data: unknown;
}

export interface Signer {
	/** A token for `data` that `take(…, use)` accepts once, until `ttlMs` from now. */
	sign(use: string, data: unknown, ttlMs: number): string;
	/** The token's data if it is this signer's, for `use`, unexpired, unused and `accept`ed; it is then spent. Null
	 *  otherwise, and a refused token is not spent, so a caller it isn't for cannot burn the owner's. `rollback` is
	 *  handed the spend's undo, for a command that throws to give the token back (`state.onRollback`, #5740). */
	take<T>(token: unknown, use: string, accept?: (data: T) => boolean, rollback?: (undo: () => void) => void): T | null;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** `key` and `now` are for tests; the default key is made here and lives only in this process (never logged, never
 *  stored), so a restart voids every outstanding token, which these short lives allow. */
export function createSigner(key: Buffer = randomBytes(32), now: () => number = Date.now): Signer {
	const spent = new Map<string, number>(); // jti -> exp, dropped once expired
	const mac = (body: string) => createHmac('sha256', key).update(body).digest();
	return {
		sign(use, data, ttlMs) {
			const body = b64(JSON.stringify({ use, jti: randomUUID(), exp: now() + ttlMs, data } satisfies Envelope));
			return `${body}.${b64(mac(body))}`;
		},
		take<T>(
			token: unknown,
			use: string,
			accept?: (data: T) => boolean,
			rollback?: (undo: () => void) => void
		): T | null {
			const t = now();
			for (const [jti, exp] of spent) if (exp <= t) spent.delete(jti);
			if (typeof token !== 'string' || token.length > 4096) return null;
			const [body, sig, extra] = token.split('.');
			if (!body || !sig || extra !== undefined) return null;
			const want = mac(body);
			const got = Buffer.from(sig, 'base64url');
			if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
			let env: Envelope;
			try {
				env = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Envelope;
			} catch {
				return null;
			}
			if (env.use !== use || !(env.exp > t) || spent.has(env.jti)) return null;
			if (accept && !accept(env.data as T)) return null;
			spent.set(env.jti, env.exp);
			rollback?.(() => spent.delete(env.jti));
			return env.data as T;
		}
	};
}
