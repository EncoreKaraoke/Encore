// Who is asking, resolved once per request from its cookies, never from the URL or body (#5427). The hook puts it on
// `event.locals.caller`. Each field reads the same cookies and rows as the cookie reader it replaced, only when first
// read: a static or asset request reads none, and a field the route never asks for runs no lookup (a device lookup
// can end a rotated token's grace, so it must not run where it ran before only on demand).
import type { Cookies } from '@sveltejs/kit';
import { getApp, type EncoreApp } from '../app';
import type { HistoryOwner } from '../nights/repository';
import { hostByTokens } from '../host-check';
import { ADMIN_COOKIE } from '../host-key';
import { readDevice } from '../people/keep';
import type { KeptDevice, Person } from '../people/repository';
import { DEVICE_COOKIE, DEVICE_COOKIE_SECURE } from '../people/device-cookie';
import { nightEndedFor } from '../singers/leave';
import type { StoredSinger } from '../singers/repository';
import { readSessionToken, SESSION_COOKIE } from '../singers/session-token';
import type { PeopleDeps } from '../people/deps';
import type { SingersDeps } from '../singers/deps';

/** What resolving a caller reads (#5430): the session, device and admin cookies' rows, and the clock. */
export type CallerDeps = SingersDeps & PeopleDeps & Pick<EncoreApp, 'hostKey'>;

export interface Caller {
	/** A session cookie came with the request, live or not: Leave clears a stale one. */
	readonly sessionCookie: boolean;
	/** The singer the session cookie names, in any room and any night (Leave, /ended and history read this one). */
	readonly session: StoredSinger | undefined;
	/** {@link session}, only when joined to the room on now and from after its last End the night (#4740): the
	 *  singer the room's locks and its host are judged against (API-07). */
	readonly singer: StoredSinger | undefined;
	/** The session's seat is from before its room's last End the night. */
	readonly nightEnded: boolean;
	/** This phone's kept device, from the device cookie the origin's scheme names (`readDevice`). */
	readonly device: KeptDevice | undefined;
	/** The kept device from either device cookie, whatever the scheme, and never a cookie re-sent: for the reads that
	 *  only look (a cold /ended, the admin's own-phone mark). {@link device} is the one that keeps a phone signed in. */
	readonly anyDevice: KeptDevice | undefined;
	/** The kept person, only when the device names the session singer's own person (#1232): a copied session cookie
	 *  without the device is not the person. What the kept-only routes need (`keptCallerOf`). */
	readonly person: Person | undefined;
	/** An admin: the admin key's live session, or a device kept by a login with the admin flag (`hostByTokens`). */
	readonly isAdmin: boolean;
	/** How this browser is an admin (D-03 `via`); the key's own session wins. */
	readonly adminVia: 'key' | 'login' | null;
}

type Req = { cookies: Pick<Cookies, 'get' | 'set'>; request: Request; url: URL };

/** One request's caller. Each field is looked up on first read and kept for the rest of the request, so it is who was
 *  asking as the request arrived: a route that signs someone in reads its own result, not this. */
class RequestCaller implements Caller {
	readonly #app: CallerDeps;
	readonly #req: Req;
	readonly #memo = new Map<keyof Caller, unknown>();

	constructor(app: CallerDeps, req: Req) {
		this.#app = app;
		this.#req = req;
	}

	#once<K extends keyof Caller>(key: K, read: () => Caller[K]): Caller[K] {
		if (!this.#memo.has(key)) this.#memo.set(key, read());
		return this.#memo.get(key) as Caller[K];
	}

	get sessionCookie() {
		return this.#once('sessionCookie', () => !!this.#req.cookies.get(SESSION_COOKIE));
	}

	get session() {
		return this.#once(
			'session',
			() => this.#app.singers.bySessionToken(this.#req.cookies.get(SESSION_COOKIE)) ?? undefined
		);
	}

	get nightEnded() {
		return this.#once('nightEnded', () => !!this.session && nightEndedFor(this.#app, this.session));
	}

	get singer() {
		return this.#once('singer', () => {
			const me = this.session;
			return me && me.roomId === this.#app.activeRoomId && !this.nightEnded ? me : undefined;
		});
	}

	get device() {
		return this.#once('device', () => readDevice(this.#app, this.#req.cookies, this.#req) ?? undefined);
	}

	get anyDevice() {
		return this.#once(
			'anyDevice',
			() => this.#app.people.byDevice(this.#anyDeviceToken(), this.#app.now()) ?? undefined
		);
	}

	#anyDeviceToken(): string | undefined {
		const { cookies } = this.#req;
		return cookies.get(DEVICE_COOKIE_SECURE) ?? cookies.get(DEVICE_COOKIE);
	}

	get person() {
		// Both read, whichever is missing, so the device's grace is ended or re-sent on every kept-only call.
		return this.#once('person', () => {
			const me = this.session;
			const device = this.device;
			return me && device && me.personId === device.person.id ? device.person : undefined;
		});
	}

	get isAdmin() {
		// Either device cookie, whatever the scheme, as the admin gate always read it: this only ever adds a check.
		return this.#once('isAdmin', () =>
			hostByTokens(this.#app, this.#req.cookies.get(ADMIN_COOKIE), this.#anyDeviceToken())
		);
	}

	get adminVia() {
		return this.#once('adminVia', () => {
			if (this.#app.hostKey.isHost(this.#req.cookies.get(ADMIN_COOKIE), this.#app.now())) return 'key';
			return this.isAdmin ? 'login' : null;
		});
	}
}

export function resolveCaller(app: CallerDeps, req: Req): Caller {
	return new RequestCaller(app, req);
}

/** The socket upgrade's caller: {@link resolveCaller} over the upgrade's Cookie header, so a socket's singer is read
 *  by the same rule as a request's, and the session token the socket keeps (a Leave closes its sockets by it). Only the
 *  session cookie is visible: the socket's caller sees neither the device nor the admin cookie (API-07), and sets none. */
export function socketCaller(app: CallerDeps, request: Request, url: URL) {
	const sessionToken = readSessionToken(request.headers.get('cookie'));
	const cookies = { get: (name: string) => (name === SESSION_COOKIE ? sessionToken : undefined), set: () => {} };
	return { caller: resolveCaller(app, { cookies, request, url }), sessionToken };
}

/** Puts {@link resolveCaller} on `event.locals.caller` behind a lazy getter, so a request that never reads it (an
 *  asset, a static page) does not even start the app. The hook's one call; tests build their events with it too. */
export function attachCaller(event: Req & { locals: App.Locals }): void {
	let caller: Caller | undefined;
	Object.defineProperty(event.locals, 'caller', {
		get: () => (caller ??= resolveCaller(getApp(), event)),
		enumerable: true,
		configurable: true
	});
}

/** The session's singer and whose history they act for: their kept person only when this phone's device proves it
 *  (#1232). The device is read only when the singer is kept. */
export function historyOwnerOf(c: Caller): { me: StoredSinger; owner: HistoryOwner } | null {
	const me = c.session;
	if (!me) return null;
	const personId = me.personId ? (c.person?.id ?? null) : null;
	return { me, owner: { singerId: me.id, personId } };
}

/** {@link historyOwnerOf}, only for tonight's singer in the room on now (#4740, #5033). */
export function roomCallerOf(c: Caller): { me: StoredSinger; owner: HistoryOwner } | null {
	const h = historyOwnerOf(c);
	return h && c.singer ? h : null;
}
