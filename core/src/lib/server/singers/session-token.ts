// A singer's session token: minted on join, kept in a cookie, stored hashed. Its own module, so other domains read it
// without reaching into the singer repository (#5852).

import { createHash, randomBytes } from 'node:crypto';

export const SESSION_COOKIE = 'encore_singer';

/** Cryptographically-strong, URL-safe session token (NOT the ulid helper — that's for entry ids). */
export function mintSessionToken(): string {
	return randomBytes(24).toString('base64url');
}

/** What the DB holds for a token. A lookup by this hash leaks nothing a timing attack could use: the input is 192 random bits. */
export function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

/** Parse our session token out of a Cookie header. */
export function readSessionToken(cookieHeader: string | null): string | undefined {
	if (!cookieHeader) return undefined;
	for (const part of cookieHeader.split(';')) {
		const [k, v] = part.trim().split('=');
		if (k === SESSION_COOKIE) return v;
	}
	return undefined;
}
