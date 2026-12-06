// What a probe's raw socket hears (D-01): snapshots and deltas, and the old `queue:command` arm's own answers.
import type { Page } from '@playwright/test';
import { WebSocket as NodeWebSocket } from 'ws';
import type {
	AdminDelta,
	AdminSnapshot,
	Delta,
	Now,
	Person,
	RoomSnapshot,
	RoomView,
	Song,
	Turn,
	TvScreenState
} from '$lib/contract';
import { TEST_HOST_KEY } from './core';

/** The connection's first frame: no epoch, so the server answers with a whole snapshot. */
export const HELLO = JSON.stringify({ t: 'hello' });

const parse = (raw: unknown) => (typeof raw === 'string' || Buffer.isBuffer(raw) ? JSON.parse(String(raw)) : raw);

/** A delta frame's deltas; none for any other message. */
export function deltasIn(raw: unknown): Delta[] {
	const f = parse(raw);
	return f?.t === 'delta' ? (f.d as Delta[]) : [];
}

/** A snapshot frame's room; undefined for any other message. */
export function snapshotIn(raw: unknown): RoomSnapshot | undefined {
	const f = parse(raw);
	return f?.t === 'snapshot' ? (f.room as RoomSnapshot) : undefined;
}

/** The room as the server holds it, from a probe socket's hello, so an assertion reads what the hub committed, not a
 *  phone's guess. `turns` are the queued ones in line order; the one on stage is `now`. */
export function serverRoom(baseURL: string, timeoutMs = 5_000): Promise<RoomSnapshot> {
	return new Promise((resolve, reject) => {
		const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=probe`);
		const timer = setTimeout(() => {
			ws.close();
			reject(new Error(`no snapshot from ${baseURL} within ${timeoutMs} ms`));
		}, timeoutMs);
		ws.onopen = () => ws.send(HELLO);
		ws.onmessage = (ev: MessageEvent) => {
			const room = snapshotIn(ev.data);
			if (!room) return;
			clearTimeout(timer);
			ws.close();
			resolve(room);
		};
		ws.onerror = () => {
			clearTimeout(timer);
			reject(new Error(`websocket error against ${baseURL}`));
		};
	});
}

/**
 * The admin channel (D-45), signed in with the test host key: every job queue it is sent, oldest first. The worker's
 * own figures (each running job's `stage` and `pct`) ride only here; a window sends at most 4 a second.
 */
export async function adminQueues(baseURL: string): Promise<{ queues: AdminSnapshot['queue'][]; close: () => void }> {
	const res = await fetch(`${baseURL}/api/admin/session`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ key: TEST_HOST_KEY })
	});
	if (!res.ok) throw new Error(`POST /api/admin/session answered ${res.status}`);
	const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]!;
	// `ws`, not the global WebSocket, which ignores a headers option (see world/presence.ts).
	const ws = new NodeWebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=admin`, { headers: { cookie } });
	const queues: AdminSnapshot['queue'][] = [];
	ws.on('message', (raw) => {
		const f = JSON.parse(String(raw));
		if (f.t === 'snapshot') queues.push(f.room.queue);
		if (f.t === 'delta') for (const d of f.d as AdminDelta[]) if (d.type === 'admin.queue') queues.push(d.queue);
	});
	await new Promise((resolve, reject) => (ws.once('open', resolve), ws.once('error', reject)));
	ws.send(HELLO);
	return { queues, close: () => ws.close() };
}

/** A song's state as a joined phone reads it (D-36 `GET /api/songs/{id}`): `prep` while it is being made, `ready`, or
 *  `cant` once making it failed with nothing queued again. */
export async function songState(page: Page, songId: string): Promise<Song['state']> {
	const r = await page.request.get(`/api/songs/${songId}`);
	if (!r.ok()) throw new Error(`GET /api/songs/${songId} answered ${r.status()}`);
	return ((await r.json()) as { data: { song: Song } }).data.song.state;
}

/** The snapshot a fresh socket from this page is sent: the room as this phone's viewer sees it. */
export function helloRoom(page: Page): Promise<RoomSnapshot> {
	return page.evaluate(
		() =>
			new Promise<RoomSnapshot>((resolve, reject) => {
				const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`);
				ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
				ws.onerror = () => reject(new Error('the probe socket would not open'));
				ws.onmessage = (e: MessageEvent<string>) => {
					const f = JSON.parse(e.data);
					if (f.t !== 'snapshot') return;
					ws.close();
					resolve(f.room);
				};
			})
	);
}

/** What the old `queue:command` arm answers with (`op:reject`, ...): a frame with no `t`. Undefined for a D-01 frame. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each probe types the answer it reads
export function bareEvent(raw: unknown): any {
	const f = parse(raw);
	return f && !f.t ? f : undefined;
}

/**
 * The room as one socket's frames build it, the way the client's store folds them: a snapshot replaces it, each delta
 * changes it. `line` is the queued turns in line order (a stepped-out turn is in `turns` only). A phone or probe
 * socket's frames; a TV socket's leave it empty.
 */
export class RoomFold {
	room: RoomView | null = null;
	people = new Map<string, Person>();
	songs = new Map<string, Song>();
	turns = new Map<string, Turn>();
	order: string[] = [];
	now: Now | null = null;

	get line(): Turn[] {
		return this.order.map((id) => this.turns.get(id)).filter((t): t is Turn => !!t);
	}

	/** Folds one socket message in; hands back its deltas (none for a snapshot or any other frame). */
	push(raw: unknown): Delta[] {
		const s = snapshotIn(raw);
		// A TV's snapshot (TvSnapshot) is not a room this folds; only its screen is read, by `tvScreenIn`.
		if (s && !Array.isArray(s.people)) return [];
		if (s) {
			this.room = s.room;
			this.people = new Map(s.people.map((p) => [p.singerId, p]));
			this.songs = new Map(s.songs.map((x) => [x.id, x]));
			this.turns = new Map(s.turns.map((t) => [t.id, t]));
			this.order = s.turns.filter((t) => !t.out).map((t) => t.id);
			this.now = s.now;
			return [];
		}
		const ds = deltasIn(raw);
		for (const d of ds) this.#apply(d);
		return ds;
	}

	#apply(d: Delta) {
		switch (d.type) {
			case 'turn.upsert':
				this.turns.set(d.turn.id, d.turn);
				return;
			case 'turn.remove':
				this.turns.delete(d.id);
				this.order = this.order.filter((id) => id !== d.id);
				return;
			case 'line.order':
				this.order = d.ids;
				return;
			case 'person.upsert':
				this.people.set(d.person.singerId, d.person);
				return;
			case 'person.remove':
				this.people.delete(d.id);
				return;
			case 'song.upsert':
				this.songs.set(d.song.id, d.song);
				return;
			case 'playback':
				this.now = d.now;
				return;
			case 'room.patch':
				if (this.room) this.room = { ...this.room, ...d.patch };
				return;
		}
	}
}

/** A TV socket's own screen in one message, as the new TV reads it: a snapshot's `room.screen`, or the last
 *  `tv.status` delta's. Undefined when the message says nothing about it. */
export function tvScreenIn(raw: unknown): TvScreenState | undefined {
	const f = parse(raw);
	if (f?.t === 'snapshot') return f.room?.screen;
	if (f?.t !== 'delta') return undefined;
	const d = (f.d as Delta[]).findLast((x) => x.type === 'tv.status' && 'screen' in x);
	return d && 'screen' in d ? d.screen : undefined;
}

/** The seat, as TvApp reads it: the main stage, not a copy. */
export const isSeat = (s: TvScreenState | undefined): boolean => s?.role === 'main' && !s.copy;
