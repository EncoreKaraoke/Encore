// The body-parse step the POST/PATCH routes share: parse the JSON, refuse a malformed body, coerce a field to a
// string or treat it as absent. One definition, so the rule cannot drift between the routes.

import { error } from '@sveltejs/kit';
import { isJsonBody } from './same-origin';

/** Refuse (415) a body that is not `application/json`, a missing Content-Type included, so a route never depends
 *  on hooks.server.ts alone to keep a cross-site form or no-cors post out. */
export function requireJsonType(request: Request): void {
	if (!request.headers.get('content-type') || !isJsonBody(request)) error(415, 'send application/json');
}

/**
 * A JSON request body as a bag of fields; an empty one reads as `{}`. Null for an UNPARSEABLE body, or valid JSON
 * that is not an object (`null`, `[]`, `4`), which the route refuses `400 bad_request` (XR-API-05). It used to
 * degrade to `{}`, so a route that accepts `{}` (POST /api/room/host) answered a malformed request with a success.
 */
export async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
	requireJsonType(request);
	const text = await request.text();
	if (!text.trim()) return {};
	try {
		const body: unknown = JSON.parse(text);
		return body !== null && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

/** A PATCH-style body, where `{}` is a valid no-op: null for an unparseable or non-object body, so the route can
 *  refuse it with a 400 rather than answer a typo with "saved". */
export async function readJsonPatch(request: Request): Promise<Record<string, unknown> | null> {
	requireJsonType(request);
	const body: unknown = await request.json().catch(() => null);
	return body !== null && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

/** A body that may be left out (read as `{}`): null for one sent that is not a JSON object, so the route can 400 it.
 *  A body that is sent must be `application/json`. */
export async function readOptionalJson(request: Request): Promise<Record<string, unknown> | null> {
	const text = await request.text();
	if (!text.trim()) return {};
	requireJsonType(request);
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return null;
	}
	return body !== null && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

/** A string field, or `''` when absent or of another type — the shape a required-field 400 check wants. */
export function requiredString(body: Record<string, unknown>, field: string): string {
	const value = body[field];
	return typeof value === 'string' ? value : '';
}
