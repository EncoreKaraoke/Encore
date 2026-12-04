// D-33 joins for probes that join over HTTP rather than through the join screen: the `JoinRequest` body, and the
// active room's code for a probe that has only a core URL (03 §D-33).
import { randomUUID } from 'node:crypto';

/** A first-time join as `name`, with its own `opId`. */
export function joinData(code: string, name: string, slot = 1): Record<string, unknown> {
	return { code, opId: randomUUID(), name, slot };
}

/** A returning join: no name, no slot; the phone's cookies prove who it is. */
export function returningData(code: string): Record<string, unknown> {
	return { code, opId: randomUUID(), returning: true };
}

/** Join the active room over HTTP as `name`: the singer's id and the `encore_singer` cookie as a browser sends it.
 *  Then Start the party (D-39), as both phone apps do as they connect until H-03's screen; a second is `409 stale`. */
export async function joinOverHttp(baseURL: string, name: string, slot = 1): Promise<{ id: string; cookie: string }> {
	const r = await fetch(`${baseURL}/api/join`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(joinData(await activeRoomCode(baseURL), name, slot))
	});
	if (!r.ok) throw new Error(`join failed for ${name}: ${r.status} ${await r.text()}`);
	const body = (await r.json()) as { data: { me: { singerId: string } } };
	const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0]!;
	const started = await fetch(`${baseURL}/api/room/start`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', cookie },
		body: '{}'
	});
	if (!started.ok && started.status !== 409) throw new Error(`start failed for ${name}: ${started.status}`);
	return { id: body.data.me.singerId, cookie };
}

/** The active room's join code, read from the QR address `/tv` serves (`…/?room=CODE`). */
export async function activeRoomCode(baseURL: string): Promise<string> {
	const html = await (await fetch(`${baseURL}/tv`)).text();
	// D-19's shape (#2502): 4 letters then 2 digits.
	const code = html.match(/[?&]room=([A-Z]{4}[0-9]{2})/)?.[1];
	if (!code) throw new Error(`no room code in ${baseURL}/tv`);
	return code;
}
