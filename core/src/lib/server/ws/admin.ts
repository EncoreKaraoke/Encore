// role=admin sockets (D-45): the admin channel. The session is checked at the upgrade (no session, no upgrade) and
// on every window after; one that ends or is revoked closes the socket with 4401. `hello` and `resync` get the whole
// AdminSnapshot; after it, each 250 ms window sends the parts that changed as AdminDeltas, so at most 4 frames a second.
// shortcut: the snapshot is derived state, so the channel re-reads it each window while an admin is connected rather
// than hooking every mutation point (API-002's room path); one admin browser, a few rows, every 250 ms.
// Relative imports only: server.ts loads this. See docs/SERVER.md#the-admin-channel.

import { ADMIN_REFUSED_CLOSE_CODE, type AdminFrame } from '../../contract/socket';
import type { AdminDelta, AdminSnapshot, Worker } from '../../contract/state';
import type { EncoreApp } from '../app';
import { adminSnapshot, type AdminSession } from '../admin/snapshot';
import { adminSessionOf, type AdminTokens } from '../admin/session';
import { ADMIN_SESSION_MS } from '../host-key';
import type { Ws } from './socket-data';

export const ADMIN_WINDOW_MS = 250;

/** What one socket was last sent, part by part, so a window sends only what moved. */
export interface Seen {
	rev: number;
	workers: Map<string, string>;
	queue: string;
	needsYou: string;
	tvExtras: string;
	rest: Map<string, string>;
}

const PATCHED = ['session', 'box', 'blocked', 'hidden', 'storage', 'failedToday', 'openReports', 'room'] as const;

export function seenOf(s: AdminSnapshot, rev: number): Seen {
	return {
		rev,
		workers: new Map(s.workers.map((w) => [w.id, JSON.stringify(w)])),
		queue: JSON.stringify(s.queue),
		needsYou: JSON.stringify(s.needsYou),
		tvExtras: JSON.stringify(s.tvExtras),
		rest: new Map(PATCHED.map((k) => [k, JSON.stringify(s[k])]))
	};
}

/** The deltas from what was seen to `s`, in apply order, and the new baseline. Pure, so it is tested alone. */
export function adminDeltas(seen: Seen, s: AdminSnapshot): { d: AdminDelta[]; next: Seen } {
	const next = seenOf(s, seen.rev);
	const d: AdminDelta[] = [];
	const byId = new Map<string, Worker>(s.workers.map((w) => [w.id, w]));
	for (const [id, json] of next.workers)
		if (seen.workers.get(id) !== json) d.push({ type: 'admin.worker', worker: byId.get(id)! });
	for (const id of seen.workers.keys()) if (!next.workers.has(id)) d.push({ type: 'admin.worker-remove', id });
	if (next.queue !== seen.queue) d.push({ type: 'admin.queue', queue: s.queue });
	if (next.needsYou !== seen.needsYou) d.push({ type: 'admin.needs-you', items: s.needsYou });
	// D-48: an admin write or a screen's auto-off; the catalogue rides along so A-25 needs no second read.
	if (next.tvExtras !== seen.tvExtras) d.push({ type: 'admin.tv-extras', ...s.tvExtras });
	const patch: Record<string, unknown> = {};
	for (const k of PATCHED) if (next.rest.get(k) !== seen.rest.get(k)) patch[k] = s[k];
	if (Object.keys(patch).length) d.push({ type: 'admin.patch', patch: patch as Partial<AdminSnapshot> });
	return { d, next };
}

export function createAdminChannel(
	app: EncoreApp,
	opts: {
		every?: (ms: number, run: () => void) => unknown;
		stop?: (handle: unknown) => void;
	} = {}
) {
	const every = opts.every ?? ((ms, run) => setInterval(run, ms));
	const stop = opts.stop ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>));
	const epoch = crypto.randomUUID();
	// `session` is as it was at open, so its `until` holds still; each window re-checks only that it is still good.
	const sockets = new Map<Ws, { tokens: AdminTokens; session: AdminSession; seen: Seen | null }>();
	let timer: unknown = null;

	const send = (ws: Ws, frame: AdminFrame) => ws.send(JSON.stringify(frame));
	const ended = (ws: Ws) => {
		sockets.delete(ws);
		ws.close(ADMIN_REFUSED_CLOSE_CODE, 'session ended');
	};

	function snapshot(ws: Ws): void {
		const s = sockets.get(ws);
		if (!s) return;
		if (!adminSessionOf(app, s.tokens)) return ended(ws);
		const snap = adminSnapshot(app, s.session);
		const rev = s.seen?.rev ?? 0;
		s.seen = seenOf(snap, rev);
		send(ws, { t: 'snapshot', epoch, rev, room: snap });
	}

	/** One window: every socket whose session ended is closed; the rest get what changed. */
	function tick(): void {
		for (const [ws, s] of sockets) {
			if (!adminSessionOf(app, s.tokens)) {
				ended(ws);
				continue;
			}
			if (!s.seen) continue; // nothing to diff against before its snapshot
			const { d, next } = adminDeltas(s.seen, adminSnapshot(app, s.session));
			if (!d.length) continue;
			const rev = s.seen.rev + 1;
			next.rev = rev;
			s.seen = next;
			send(ws, { t: 'delta', epoch, from: rev, rev, d });
		}
		if (!sockets.size && timer !== null) {
			stop(timer);
			timer = null;
		}
	}

	return {
		epoch,
		/** At open, with the tokens the upgrade checked. */
		open(ws: Ws, tokens: AdminTokens): void {
			const session = adminSessionOf(app, tokens);
			// Ended between the upgrade and the open.
			if (!session) return void ws.close(ADMIN_REFUSED_CLOSE_CODE, 'session ended');
			// A login session has no end of its own: one session-length from this open.
			sockets.set(ws, {
				tokens,
				session: { ...session, until: session.until ?? app.now() + ADMIN_SESSION_MS },
				seen: null
			});
			timer ??= every(ADMIN_WINDOW_MS, tick);
		},
		message(ws: Ws, raw: string | Buffer): void {
			let frame: unknown;
			try {
				frame = JSON.parse(String(raw));
			} catch {
				return;
			}
			const s = sockets.get(ws);
			if (!s || frame === null || typeof frame !== 'object') return;
			const f = frame as { t?: unknown; epoch?: unknown; rev?: unknown };
			if (f.t === 'resync') return snapshot(ws);
			if (f.t !== 'hello') return; // `hb` is not answered; anything else is not this channel's
			// Up to date already: nothing to send (API-04).
			if (s.seen && f.epoch === epoch && f.rev === s.seen.rev) return;
			snapshot(ws);
		},
		close(ws: Ws): void {
			sockets.delete(ws);
		},
		/** For tests: one window now. */
		tick
	};
}
