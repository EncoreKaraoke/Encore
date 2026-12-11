// D-33 joins for probes that join over HTTP rather than through the join screen: the `JoinRequest` body, and the
// active room's code for a probe that has only a core URL (03 §D-33).
import { randomUUID } from 'node:crypto';
import { TEST_HOST_KEY } from './core';

/** A first-time join as `name`, with its own `opId`. */
export function joinData(code: string, name: string, slot = 1): Record<string, unknown> {
	return { code, opId: randomUUID(), name, slot };
}

/** A returning join: no name, no slot; the phone's cookies prove who it is. */
export function returningData(code: string): Record<string, unknown> {
	return { code, opId: randomUUID(), returning: true };
}

/** Join the active room over HTTP as `name`: the singer's id and the `encore_singer` cookie as a browser sends it.
 *  Then Start the party (D-39), as the room's first guest would on H-03: a box on the new screens holds every song
 *  until someone does. `start: false` leaves the party unstarted. */
export async function joinOverHttp(
	baseURL: string,
	name: string,
	slot = 1,
	{ start = true }: { start?: boolean } = {}
): Promise<{ id: string; cookie: string }> {
	const r = await fetch(`${baseURL}/api/join`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(joinData(await activeRoomCode(baseURL), name, slot))
	});
	if (!r.ok) throw new Error(`join failed for ${name}: ${r.status} ${await r.text()}`);
	const body = (await r.json()) as { data: { me: { singerId: string } } };
	const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0]!;
	if (start) await startParty(baseURL, cookie);
	return { id: body.data.me.singerId, cookie };
}

/** `POST /api/room/start` as this singer. Once a night: after the first, the answer is `409 stale`, which is fine.
 *  The first Start also turns the night-phase clock off (PIN_PHASE). */
export async function startParty(baseURL: string, cookie: string): Promise<void> {
	const r = await fetch(`${baseURL}/api/room/start`, { method: 'POST', headers: { cookie } });
	if (!r.ok && r.status !== 409) throw new Error(`Start the party failed: ${r.status} ${await r.text()}`);
	if (!r.ok) return;
	const p = await fetch(`${baseURL}/api/room/phase`, {
		method: 'PUT',
		headers: { cookie, 'content-type': 'application/json' },
		body: JSON.stringify(PIN_PHASE)
	});
	if (!p.ok) throw new Error(`Pinning the phase clock failed: ${p.status} ${await p.text()}`);
}

/** The phase clock off, as flow/01-join does. On auto, a core's clock reads the wall time (UTC on CI), so from 22:00
 *  the first song end switches the phase and holds the room on T-09's card before the next turn: every probe that
 *  skips or ends a song then fails for the night. A spec about the clock sets `mode: 'auto'` itself. */
export const PIN_PHASE = { mode: 'manual' } as const;

/** The active room's join code. First as the TV serves it, which signs nobody in: the new TV's first paint (a
 *  previewed core), else the old TV's QR address (`…/join/CODE`, D-33), where `?ui=next` redirects. When neither
 *  paints one (the gallery's `vite dev` core has no TV snapshot wired, so its `/tv` shows no code), the host's
 *  D-45 snapshot is read with the test key, which `startCore` and `startGallery` both set. */
export async function activeRoomCode(baseURL: string): Promise<string> {
	for (const path of ['/tv?ui=next', '/tv']) {
		const html = await (await fetch(`${baseURL}${path}`)).text();
		const code = html
			.match(/\/join\/([A-Z]{4}[0-9]{2})|data-tv-code="([A-Z]{4}[0-9]{2})"/)
			?.slice(1)
			.find(Boolean);
		if (code) return code;
	}
	const code = await snapshotRoomCode(baseURL);
	if (code) return code;
	throw new Error(`no room code in ${baseURL}/tv?ui=next, ${baseURL}/tv or ${baseURL}/api/admin/snapshot`);
}

/** `GET /api/admin/snapshot`'s `room.code`, signed in with the test key; null when that key is refused. */
async function snapshotRoomCode(baseURL: string): Promise<string | null> {
	const session = await fetch(`${baseURL}/api/admin/session`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ key: TEST_HOST_KEY })
	});
	if (!session.ok) return null;
	const cookie = (session.headers.get('set-cookie') ?? '').split(';')[0]!;
	const r = await fetch(`${baseURL}/api/admin/snapshot`, { headers: { cookie } });
	if (!r.ok) return null;
	const body = (await r.json()) as { data?: { room?: { code?: string } | null } };
	// D-19's shape (#2502): 4 letters then 2 digits.
	return /^[A-Z]{4}[0-9]{2}$/.test(body.data?.room?.code ?? '') ? body.data!.room!.code! : null;
}
